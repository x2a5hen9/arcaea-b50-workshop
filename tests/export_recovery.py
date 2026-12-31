"""Real AVC + AAC, persisted progress, stale sources and failed file commit."""
import hashlib
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from browser_env import address, launch
from screening import media


SETUP = """()=>{
  Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true});
  window.encoded=window.halt=0;
  window.raw=[];
  const begin=RecoverablePictures.prototype.begin;
  RecoverablePictures.prototype.begin=async function(n) {
    window.canvas=this.ctx.canvas;
    window.base=this.position;
    return begin.call(this,n);
  };
  const original=Mediabunny.CanvasSource.prototype.add;
  Mediabunny.CanvasSource.prototype.add=function(...args) {
    const frame=window.base+Math.round(args[0]*60);
    if(frame>=195 && frame<=213) {
      const rgba=window.canvas.getContext('2d').getImageData(0,0,1920,1080).data;
      raw.push(videoDigest(rgba));
    }
    if(++window.encoded===window.halt) cancelJob();
    return original.apply(this,args);
  };
  window.savedProgress=async()=>{
    const db=await openRecoveryDB();
    try {return (await readRecovery(db,progressKey))?.frames??0}
    finally {db.close()}
  };
}"""


def prepare(tab, entry, folder, saved=None):
    tab.goto(address(entry))
    tab.context.set_offline(True)
    tab.set_default_timeout(15000)
    tab.evaluate(SETUP)
    if saved:
        tab.set_input_files('#project', saved)
        tab.wait_for_function('tracks[49].pages.length===3')
    else:
        tab.click('#demo')
    tab.set_input_files('#movies',[folder/'B50.mp4',folder/'B40.mp4'])
    tab.wait_for_function('movies.size===2 && !busy && video.readyState>=2')
    if not saved:
        tab.evaluate("""()=>{
          look.chapters=true;
          tracks[49].pages=[
            {text:'first',start:3,end:3.2},{text:'continuous',start:3.2,end:3.55},
            {text:'cut',start:4,end:4.3}];
          tracks[39].pages=[{text:'chapter 2',start:5,end:5.6}];
          tracks[39].show={name:'scene.mp4',start:0,end:0.2};
          go(50);
        }""")
    tab.evaluate("""()=>{
       const field=document.createElement('input');
       field.type='file';field.id='testShow';
       field.onchange=()=>showFiles.set(tracks[39],field.files[0]);
       document.body.append(field)
    }""")
    tab.set_input_files('#testShow', folder/'scene.mp4')


def download(tab, path):
    with tab.expect_download(timeout=120000) as item:
        tab.click('#makeMovie')
    item.value.save_as(path)
    tab.wait_for_function('!busy')
    assert tab.evaluate('savedProgress()') == 0


def decoded(path, frames):
    def run(*args):
        return subprocess.check_output(['ffmpeg','-v','error','-xerror','-i',path,*args,'-'])
    video=run('-an','-fps_mode','passthrough','-f','framehash')
    audio=run('-vn','-ar','48000','-ac','2','-f','s16le')
    assert sum(1 for line in video.splitlines() if not line.startswith(b'#'))==frames
    assert abs(len(audio)//4-frames*800)<=1024
    return [hashlib.sha256(v).hexdigest() for v in (video,audio)]


def interrupt(tab, frame, expected):
    tab.evaluate('f=>{encoded=0;halt=f}',frame)
    tab.click('#export')
    assert tab.is_visible('#resumeRow') and tab.is_checked('#resumeOn')
    tab.click('#makeMovie')
    tab.wait_for_function('!busy',timeout=90000)
    assert tab.evaluate('encoded')==frame,tab.inner_text('#status')
    assert tab.evaluate('savedProgress()')==expected,tab.inner_text('#status')
    assert '已保留' in tab.inner_text('#status')


def test_restart(ctx, entry, folder):
    errors=[]
    def start(saved=None):
        page=ctx.new_page()
        page.on('pageerror',lambda exc: errors.append(str(exc)))
        prepare(page,entry,folder,saved)
        return page
    tab=start()
    path=folder/'project.json'
    with tab.expect_download() as item:
        tab.click('#save')
    item.value.save_as(path)
    assert 'progressKey' not in json.loads(path.read_text('utf8'))
    count=tab.evaluate('filmPlan().frames')
    assert count==387,count
    tab.click('#export')
    download(tab,folder/'normal.mp4')
    assert tab.evaluate('encoded')==count
    transition=tab.evaluate('Promise.all(raw)')
    assert len(transition)==19
    # Shut down mid-export without calling Cancel or running its cleanup.
    # Leave an uncommitted packet batch next to the 195 saved frames.
    tab.evaluate("""()=>{
      const flush=RecoverablePictures.prototype.flushBatch;
      RecoverablePictures.prototype.flushBatch=async function() {
        await flush.call(this);
        if(this.start===195) {
          window.stalled=true;
          await new Promise(()=>{});
        }
      };
    }""")
    tab.click('#export')
    tab.click('#makeMovie')
    tab.wait_for_function('window.stalled',timeout=90000)
    assert tab.evaluate('savedProgress()')==195
    assert tab.evaluate('busy')
    tab.close()
    tab=start(path)
    # Flags and current selection aren't part of the rendered picture.
    tab.evaluate("()=>{filmMarks=[{scene:'clip:40',page:0,frame:310}];go(40)}")
    tab.click('#export')
    tab.wait_for_function("$('makeMovie').textContent.includes('继续')")
    download(tab,folder/'resumed.mp4')
    assert tab.evaluate('encoded')==count-195
    assert tab.evaluate('Promise.all(raw)')==transition
    reference=decoded(folder/'normal.mp4',count)
    actual=decoded(folder/'resumed.mp4',count)
    print(entry, 'full / resumed encoded',count,count-195,'decoded video and PCM',reference,actual)
    assert reference[1]==actual[1]
    # Independent hardware/software AVC encodes can quantize the same RGBA
    # differently. Check every decoded frame as well as the uncompressed fold.
    subprocess.run(['ffmpeg','-v','error','-xerror','-i','normal.mp4','-i','resumed.mp4',
                    '-filter_complex','psnr=stats_file=compare.txt','-f','null','-'],
                   cwd=folder,check=True)
    scores=[float(row.split('psnr_avg:')[1].split()[0])
            for row in (folder/'compare.txt').read_text().splitlines()]
    print('identical 19 RGBA transition frames and PCM; decoded frames, minimum PSNR',len(scores),min(scores))
    assert len(scores)==count and min(scores)>35
    assert not errors,errors
    tab.close()


def test_errors(ctx,entry,folder):
    tab=ctx.new_page()
    errors=[]
    tab.on('pageerror',lambda exc: errors.append(str(exc)))
    prepare(tab,entry,folder)
    js=tab.evaluate
    js("""()=>{
      look.chapters=false;
      delete tracks[39].show;
      tracks[49].pages=[{start:0,end:.2,text:'short'}];
      tracks[39].pages=[{start:0,end:.2,text:'next'}];
      go(50);
    }""")
    interrupt(tab,17,12)
    tab.click('#export')
    tab.wait_for_function("$('makeMovie').textContent.includes('继续')")
    tab.click('#someClips')
    assert not tab.is_visible('#resumeRow')
    tab.click('#allClips')
    tab.wait_for_function("$('makeMovie').textContent.includes('继续')")
    tab.uncheck('#resumeOn')
    assert tab.inner_text('#makeMovie')=='导出 MP4'
    # Opting out must not overwrite or clear another job's checkpoint.
    js('encoded=halt=0')
    with tab.expect_download() as item:
        tab.click('#makeMovie')
    item.value.save_as(folder/'opt-out.mp4')
    tab.wait_for_function('!busy')
    assert js('encoded')==24 and js('savedProgress()')==12
    tab.click('#export')
    tab.check('#resumeOn')
    tab.wait_for_function("$('makeMovie').textContent.includes('继续')")
    tab.keyboard.press('Escape')
    # Change bytes under the same name and lastModified.
    js("""()=>{
      const f=movies.get(50);
      movies.set(50,new File([movies.get(40)],f.name,{type:f.type,lastModified:f.lastModified}));
      encoded=halt=0
    }""")
    tab.click('#export')
    download(tab,folder/'different.mp4')
    assert js('encoded')==24
    interrupt(tab,17,12)
    tab.fill('#review','changed')
    tab.click('#export')
    tab.wait_for_function("$('resumeState').textContent.includes('替换')")
    tab.once('dialog',lambda d:d.accept())
    tab.click('#clearResume')
    tab.wait_for_function("$('clearResume').hidden")
    assert js('savedProgress()')==0
    tab.keyboard.press('Escape')
    js("""()=>{
      encoded=halt=0;
      window.failedWrites=0;
      Object.defineProperty(window,'showSaveFilePicker',{configurable:true,value:async()=>({
        name:'failed.mp4',
        async createWritable(){return {
          async write(){}, async abort(){failedWrites++},
          async close(){throw new Error('模拟保存失败')}
        }}
      })})
    }""")
    tab.click('#export')
    tab.click('#makeMovie')
    tab.wait_for_function('!busy')
    assert js('savedProgress()')==24 and js('failedWrites')==1
    tab.click('#makeMovie')
    js("""()=>{
      encoded=0;
      Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true})
    }""")
    tab.click('#export')
    download(tab,folder/'retry.mp4')
    assert js('encoded')==0
    decoded(folder/'retry.mp4',24)
    # Deny cache writes, but keep normal media output working.
    js("""()=>{
      const access=recoveryStore;
      recoveryStore=(db,write,action)=>write && String(action).includes('store.put')
        ? Promise.reject(new DOMException('full','QuotaExceededError')) : access(db,write,action);
    }""")
    tab.click('#export')
    download(tab,folder/'uncached.mp4')
    assert js('encoded')==24
    assert not errors,errors
    print(entry,'PASS opt-out, changed video, clear progress, failed save, zero-frame retry, cache quota')
    tab.close()


if __name__=='__main__':
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        root=Path(tmp)
        media(root)
        browser=launch(driver)
        for target in ['src/index.html','dist/B50模板工坊.html']:
            context=browser.new_context()
            test_restart(context,target,root)
            test_errors(context,target,root)
            context.close()
        browser.close()
