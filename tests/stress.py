"""Stream a synthetic movie through the real UI. Optional psutil measures Linux PSS."""
import argparse
import subprocess
import tempfile
import time
from pathlib import Path
from playwright.sync_api import sync_playwright
from browser_env import ROOT, address, launch, use_opus
from urllib.parse import unquote, urlsplit

try:
    import psutil
except ImportError:
    psutil = None

SETUP = """async () => {
  const dir=await navigator.storage.getDirectory()
  const file=await dir.getFileHandle('stress.mp4',{create:true})
  window.report={writes:0,closed:0,aborted:0,bytes:0}
  window.showSaveFilePicker=async () => ({
    name:'stress.mp4',
    async createWritable() {
      const stream=await file.createWritable()
      return {
        async write(chunk) {
          report.writes++
          if(mode==='write') throw new DOMException('disk full','QuotaExceededError')
          if(mode==='slow') await new Promise(resolve=>setTimeout(resolve,120))
          report.bytes+=chunk.data.byteLength
          return stream.write(chunk)
        },
        async close() {
          if(mode==='close') throw new DOMException('commit failed','AbortError')
          await stream.close()
          report.closed++
        },
        async abort() {
          report.aborted++
          return stream.abort()
        }
      }
    }
  })
  window.size=async ()=>(await file.getFile()).size
  window.verifyOutput=async () => {
    const M=Mediabunny
    const input=new M.Input({formats:M.ALL_FORMATS,source:new M.BlobSource(await file.getFile())})
    try {
      const video=await input.getPrimaryVideoTrack(), audio=await input.getPrimaryAudioTrack()
      return [(await video.computePacketStats()).packetCount,await audio.computeDuration()]
    } finally {input.dispose()}
  }
}"""


def memory():
    if not psutil or not hasattr(psutil.Process(), 'memory_full_info'):
        return None
    total = 0
    for proc in psutil.Process().children(recursive=True):
        try:
            pss = getattr(proc.memory_full_info(), 'pss', None)
            if pss is None:
                return None
            total += pss
        except psutil.Error:
            pass
    return total // 1048576


def stall(page, mode):
    """Hold one read even after disposal, then deliver a late result after cancellation."""
    page.fill('#clipIn','0')
    page.fill('#clipOut','0.2')
    page.evaluate("""async kind=>{
      await audioProfile(movies.get(rank))
      window.mode=kind
      window.release=null
      window.lateClosed=0
      const M=Mediabunny
      const proto=kind==='probe'?M.Input.prototype:
        kind==='video'?M.VideoSampleSink.prototype:M.AudioBufferSink.prototype
      const method=kind==='probe'?'getPrimaryVideoTrack':kind==='video'?'samplesAtTimestamps':'buffers'
      const original=proto[method]
      const wait=()=>new Promise(resolve=>window.release=resolve)
      proto[method]=function(...args){
        proto[method]=original
        if(kind==='probe') return wait().then(()=>null)
        return (async function*(){
          await wait()
          if(kind==='video') yield {close(){lateClosed++}}
        })()
      }
    }""",mode)
    before=page.evaluate('size()')
    page.click('#export')
    page.click('#makeMovie')
    page.wait_for_function('!!release && busy',timeout=5000)
    if mode=='video':
        page.keyboard.press('Escape')
    else:
        page.click('#cancel')
    page.wait_for_timeout(350)
    state=page.evaluate("""async()=>[busy,$('job').open,report.closed,report.aborted,
                                      await size(),$('status').textContent]""")
    page.evaluate('release()')
    page.wait_for_function('!busy',timeout=3000)
    page.wait_for_timeout(100)
    closed=page.evaluate('lateClosed')
    print(mode,'[busy, dialog, commits, aborts, bytes, status]',state,'late frame closed',closed)
    page.evaluate('Object.assign(report,{writes:0,closed:0,aborted:0,bytes:0})')
    return (state[:5]==[False,False,0,int(mode!='probe'),before] and '取消' in state[5]
            and closed==int(mode=='video'))


def export(page, mode, seconds, pages=1):
    page.evaluate('(m)=>{window.mode=m; $("status").textContent=""}', mode)
    page.fill('#clipIn','0')
    page.fill('#clipOut', str(seconds))
    if pages>1:
        page.evaluate('''pages=>{
            const first=track().pages[0]
            track().pages=Array.from({length:pages},(_,i)=>({...first,text:String(i+1)}))
            go(50,0)
        }''',pages)
    page.click('#export')
    before = page.evaluate('size()')
    start = time.monotonic()
    page.click('#makeMovie')
    peak = None
    cancelled = False
    last = -1
    while True:
        busy, frame = page.evaluate('[busy,$("progress").value]')
        if not busy:
            break
        if not cancelled and ((mode=='cancel' and frame>=30) or
                              (mode=='partial' and page.evaluate('report.writes>=2'))):
            page.click('#cancel')
            cancelled = True
        if frame//300 != last:
            last = frame//300
            pss = memory()
            if pss is not None:
                peak = max(peak or 0, pss)
            js = page.evaluate('Math.round((performance.memory?.usedJSHeapSize||0)/1048576)')
            print(mode, 'frame', frame, 'PSS MiB', pss, 'JS heap estimate MiB', js, flush=True)
        assert time.monotonic()-start < 1800, 'stalled'
        page.wait_for_timeout(100)
    result = page.evaluate("""async()=>({...report,size:await size(),status:$('status').textContent,
        dialog:$('exports').open, job:$('job').open})""")
    print(mode, 'seconds', round(time.monotonic()-start,2), 'sampled peak MiB', peak, result, flush=True)
    assert not result['job']
    if result['dialog']:
        page.keyboard.press('Escape')
    if mode in ['cancel','partial','write','close']:
        assert result['size']==before and result['aborted']==1 and not result['closed']
        assert ('取消' in result['status'] if mode in ['cancel','partial'] else result['dialog'] and result['status']), result
    else:
        assert result['closed']==1 and result['size']>0 and '已导出' in result['status']
        frames, duration = page.evaluate('verifyOutput()')
        print('Encoded video frames / audio seconds',frames,duration)
        assert frames==seconds*pages*60 and abs(duration-seconds*pages)<.05
        if pages>1:
            page.evaluate('track().pages.length=1;go(50,0)')
    page.evaluate('Object.assign(report,{writes:0,closed:0,aborted:0,bytes:0})')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--opus',action='store_true',help='test-only substitution for Chromium without AAC')
    parser.add_argument('--src',action='store_true')
    parser.add_argument('--seconds',type=int,default=185)
    parser.add_argument('--pages',type=int,choices=range(1,21),default=1)
    parser.add_argument('--silent',action='store_true')
    parser.add_argument('--uhd',action='store_true',help='4K 23.976 fps H.264/AAC input instead of 320x180 WebM')
    parser.add_argument('--disk-profile',action='store_true',
                        help='isolated temporary browser profile for disk-backed private storage')
    parser.add_argument('--modes',nargs='+',default=['ok','cancel','partial','write','close','slow'])
    args=parser.parse_args()
    entry='src/index.html' if args.src else 'dist/B50模板工坊.html'
    print(entry, 'Opus' if args.opus else 'AAC', args.seconds,'x',args.pages,'silent',args.silent)
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as driver:
        size='3840x2160:r=24000/1001' if args.uhd else '320x180:r=30'
        source=Path(tmp)/('B50.mp4' if args.uhd else 'B50.webm')
        video=(['-c:v','libx264','-threads','2','-preset','veryfast','-crf','24','-g','120']
               if args.uhd else ['-c:v','libvpx','-deadline','realtime','-cpu-used','8'])
        audio=['-an'] if args.silent else ['-c:a','aac' if args.uhd else 'libopus']
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=s='+size,
                        '-f','lavfi','-i','sine=sample_rate=48000','-t',str(args.seconds),
                        *video,*audio,source],check=True)
        print('Input',size,source.name,source.stat().st_size,'bytes')
        profile = Path(tmp)/'profile' if args.disk_profile else None
        print('Temporary disk profile:', bool(profile))
        browser = launch(driver, profile)
        tab=browser.new_page()
        errors=[]
        tab.on('pageerror',lambda error:errors.append(str(error)))
        url = address(entry)
        if url.startswith('file:'):
            # Chrome blocks origin-private files on file://. Route a loopback origin
            # in Playwright without starting a server or exposing user projects.
            def local(route):
                path = unquote(urlsplit(route.request.url).path).lstrip('/')
                file = (ROOT / path).resolve()
                if (file.is_file() and file.is_relative_to(ROOT)
                        and (path == entry or file.relative_to(ROOT).parts[0] in ('src','vendor'))):
                    route.fulfill(path=file)
                else:
                    route.abort()
            tab.route('http://127.0.0.1/**',local)
            url = 'http://127.0.0.1/' + entry
        tab.goto(url)
        tab.click('#demo')
        tab.set_input_files('#media',source)
        tab.wait_for_function('video.readyState>=2')
        if args.opus:
            use_opus(tab)
        tab.evaluate(SETUP)
        stalled=[]
        for mode in args.modes:
            if mode in ('probe','video','audio'):
                if not stall(tab,mode):
                    stalled.append(mode)
                continue
            export(tab,mode,args.seconds if mode=='slow' else min(10 if mode=='partial' else 3,args.seconds),
                   args.pages if mode=='slow' else 1)
        tab.wait_for_timeout(1200)
        print('After idle MiB',memory())
        if profile:
            files=[f.stat().st_size for f in profile.rglob('*') if f.is_file()]
            print('Largest profile file bytes:', max(files,default=0))
        assert not errors,errors
        assert not stalled,stalled
        browser.close()
