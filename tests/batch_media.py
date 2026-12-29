"""Count metadata reads and exercise cancellation via the 50-song editor."""
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
from browser_env import address, launch


def clips(root):
    first = root / 'first'
    first.mkdir()
    for rank in range(1, 51):
        dest = (first if rank <= 48 else root) / f'B{rank:02}.mp4'
        if rank <= 2:
            size = '160x90' if rank == 1 else '160x120'
            subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i',f'color=blue:s={size}:d=0.5',
                            '-c:v','libx264','-threads','1',dest],check=True)
        else:
            shutil.copyfile(first / ('B01.mp4' if rank%2 else 'B02.mp4'),dest)


def measure(tab, root):
    tab.click('#demo')
    tab.click('#multi')
    tab.evaluate("""() => {
      window.probes=0
      const create=document.createElement.bind(document)
      document.createElement=(tag,...args)=>{
        if(tag==='video') probes++
        return create(tag,...args)
      }
      for(const id of ['folder','movies']){
        const change=$(id).onchange
        $(id).onchange=()=>{window.batchTask=change()}
      }
    }""")
    results=[]
    for selector, files in [('#folder',root/'first'),('#movies',sorted(root.glob('*.mp4')))]:
        tab.evaluate("window.startedAt=performance.now();window.probes=0;delete window.batchTask")
        tab.set_input_files(selector,files)
        # Chrome can finish enumerating a directory after set_input_files returns.
        tab.wait_for_function("'batchTask' in window")
        tab.evaluate('batchTask')
        result=tab.evaluate('[movies.size,probes,Math.round(performance.now()-startedAt)]')
        print(selector,'[matched, metadata reads, ms]',result)
        results.append(result)
    assert [row[0] for row in results]==[48,50]
    assert tab.evaluate("tracks.every((t,i)=>t.ratio===(i%2?'4:3':'16:9'))")
    tab.keyboard.press('Escape')
    tab.click('#autoCut')
    tab.evaluate("window.startedAt=performance.now();probes=0")
    tab.click('#cutStart')
    tab.wait_for_function("!busy && tracks.every(t=>positioned(t.pages[0]))")
    counts=tab.evaluate('[probes,Math.round(performance.now()-startedAt)]')
    print('auto [metadata reads, ms]',counts)
    tab.keyboard.press('Control+z')
    assert tab.evaluate("autoCandidates().length===50")
    tab.keyboard.press('Control+y')
    assert tab.evaluate("tracks.every(t=>t.pages[0].start===0 && Math.abs(t.pages[0].end-.52)<.001)")
    # Same file name, new File instance and different dimensions.
    tab.set_input_files('#media',dict(name='B50.mp4',mimeType='video/mp4',
                                      buffer=(root/'first/B01.mp4').read_bytes()))
    tab.wait_for_function("video.videoHeight===90 && track().ratio==='16:9'")
    assert results[1][1]==2 and counts[0]==0, 'repeated metadata probes'


def cancel(tab, root):
    tab.click('#demo')
    tab.set_input_files('#movies',root/'first/B01.mp4')
    tab.wait_for_function('movies.size===1 && !busy')
    # Keep the audio-track request outstanding even after disposal, as with a stalled device.
    tab.evaluate("""() => {
      const original=Mediabunny.Input.prototype
      const get=original.getPrimaryAudioTrack, close=original.dispose
      window.disposals=0
      original.getPrimaryAudioTrack=function(){
        original.getPrimaryAudioTrack=get
        return new Promise(resolve=>{
          window.releaseTrack=()=>resolve(null)
          this.dispose=()=>{disposals++;close.call(this)}
        })
      }
    }""")
    tab.click('#autoCut')
    tab.click('#cutStart')
    tab.wait_for_function('!!window.releaseTrack && busy')
    tab.click('#cancel')
    tab.wait_for_timeout(180)
    state=tab.evaluate('[busy,disposals,tracks[0].pages[0].start,undoStack.length]')
    print('cancel while waiting [busy, disposals, start, history]',state)
    tab.evaluate('releaseTrack()')
    tab.wait_for_function('!busy')
    assert state==[False,1,None,0]
    tab.click('#autoCut')
    tab.click('#cutStart')
    tab.wait_for_function('!busy && positioned(tracks[0].pages[0])')
    assert tab.evaluate('undoStack.length===1')
    print('retry succeeded')


if __name__ == '__main__':
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        browser=launch(driver)
        root=Path(tmp)
        clips(root)
        failures=[]
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            for case in [measure,cancel]:
                print(entry,case.__name__)
                tab=browser.new_page(viewport={'width':1440,'height':900})
                tab.set_default_timeout(10000)
                errors=[]
                tab.on('pageerror',lambda e:errors.append(str(e)))
                tab.goto(address(entry))
                try:
                    case(tab,root)
                    assert not errors,errors
                except AssertionError as e:
                    print('FAIL',e)
                    failures.append((entry,case.__name__))
                finally:
                    tab.close()
        browser.close()
        assert not failures,failures
