"""Exercise MP4 cancellation against delayed OPFS creation and delayed writes."""
import argparse
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from browser_env import address, launch, use_opus


SETUP="""async()=>{
  const dir=await navigator.storage.getDirectory()
  const handle=await dir.getFileHandle('retry.mp4',{create:true})
  const seed=await handle.createWritable()
  await seed.write('original bytes')
  await seed.close()
  const pause=()=>new Promise(resolve=>window.resume=resolve)
  window.originalIntact=async()=>await (await handle.getFile()).text()==='original bytes'
  window.showSaveFilePicker=async()=>({
    name:'retry.mp4',
    async createWritable(){
      const job=window.jobState
      const file=await handle.createWritable()
      if(job.mode==='create') await pause()
      // A native WritableStream queues abort behind an in-flight write.
      // Hold the sink after touching the temporary file and before settling.
      if(job.mode==='queued'){
        return new WritableStream({
          async write(chunk){await file.write(chunk);await pause()},
          async abort(){await file.abort();job.aborted++},
          async close(){await file.close();job.closed++}
        }).getWriter()
      }
      return {
        async write(chunk) {
          if(job.mode==='write' && !job.writes++) await pause()
          await file.write(chunk)
        },
        async close(){await file.close();job.closed++},
        async abort(){await file.abort();job.aborted++}
      }
    }
  })
  window.result=async()=>{
    const M=Mediabunny, file=await handle.getFile()
    const input=new M.Input({formats:M.ALL_FORMATS,source:new M.BlobSource(file)})
    try {
      const v=await input.getPrimaryVideoTrack()
      return [(await v.computePacketStats()).packetCount,v.displayWidth,v.displayHeight]
    } finally {input.dispose()}
  }
}"""


def check(tab,entry,source,opus):
    tab.goto(address(entry))
    tab.set_default_timeout(12000)
    tab.click('#demo')
    tab.set_input_files('#media',source)
    tab.wait_for_function('video.readyState>=2')
    tab.fill('#clipIn','0')
    tab.fill('#clipOut','0.2')
    if opus:
        use_opus(tab)
    tab.evaluate(SETUP)
    failures=[]
    late=False
    for mode in ('create','write','queued','retry'):
        tab.evaluate("""mode=>{
          window.jobState={mode,closed:0,aborted:0,writes:0}
          window.resume=null
          $('status').textContent=''
        }""",mode)
        tab.click('#export')
        tab.click('#makeMovie')
        if mode=='retry':
            tab.wait_for_function('!busy')
            out=tab.evaluate('result()')
            print('retry frame count, output dimensions',out)
            assert out==[12,1920,1080]
            if late:
                tab.evaluate('releaseOld()')
                tab.wait_for_function('oldJob.aborted===1')
                assert tab.evaluate('oldJob.closed===0 && jobState.closed===1')
                assert tab.evaluate('result()')==out
                print('Late abort after retry left the new file intact')
            continue
        tab.wait_for_function('!!resume')
        if mode=='create':
            tab.keyboard.press('Escape')
        else:
            tab.click('#cancel')
        tab.wait_for_timeout(400)
        state=tab.evaluate("[busy,$('job').open,jobState.closed,jobState.aborted,$('status').textContent]")
        print(entry,mode,'pending at 400ms [busy, dialog, commits, aborts, status]',state)
        if mode=='queued' and not state[0]:
            assert state[1:4]==[False,0,0] and '取消' in state[4]
            assert tab.evaluate('originalIntact()')
            tab.evaluate('()=>{window.oldJob=jobState;window.releaseOld=resume}')
            late=True
            continue
        tab.evaluate('resume()')
        tab.wait_for_function('!busy && jobState.aborted===1')
        assert tab.evaluate('originalIntact()') and tab.evaluate('jobState.closed===0')
        if state[:4]!=[False,False,0,int(mode=='write')] or '取消' not in state[4]:
            failures.append(mode)
    return failures


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--opus',action='store_true')
    args=parser.parse_args()
    with TemporaryDirectory() as tmp,sync_playwright() as driver:
        source=Path(tmp)/'B50.mp4'
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=blue:s=3840x2160:r=24:d=0.6',
                        '-f','lavfi','-i','sine=duration=0.6','-c:v','libx264','-preset','ultrafast',
                        '-c:a','aac',source],check=True)
        browser=launch(driver)
        errors=[]
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            tab=browser.new_page()
            tab.on('pageerror',lambda e:errors.append(str(e)))
            errors.extend(check(tab,entry,source,args.opus))
            tab.close()
        browser.close()
        assert not errors,errors
