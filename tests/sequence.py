"""Short real-time playbacks. Trace state at page changes and on timeout."""
import subprocess
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright
from browser_env import address, launch



def check(page, source):
    page.click('#demo')
    page.set_input_files('#media',source)
    page.wait_for_function('video.readyState>=2')
    page.evaluate("""() => {
      movies.set(48,new File([movies.get(50)],'B48.mp4',{type:'video/mp4'}))
      tracks[48].pages=[{start:0,end:.2,text:'missing'}]
      tracks[47].pages=[{start:.04,end:.24,text:'last'}]
      window.trace=[]
      window.record=(event)=>trace.push([event,rank,pg,video.currentTime,video.paused,
                                         video.readyState,stopAt,playingAll,waitingForSong])
      for(const ev of ['play','pause','ended','seeked','loadedmetadata','error'])
        video.addEventListener(ev,()=>record(ev))
      const originalSync=sync
      sync=()=>{originalSync();record('sync')}
    }""")
    for spans in [[[0,.15],[.15,.3]],[[.15,.3],[0,.12]],[[0,.1],[.19,.3]],
                  [[0,.2],[.1,.3]],[[0,.1],[.1,.2],[.2,.3]]]:
        page.evaluate("""spans=>{
          tracks[49].pages=spans.map(([start,end])=>({start,end,text:'test'}))
          go(50,1)
        }""",spans)
        page.wait_for_function('video.readyState>=2 && !video.seeking')
        page.evaluate("""() => {
          trace.length=0
          $('previewAll').click()
          $('play').click()
        }""")
        try:
            page.wait_for_function("video.paused && playingAll && stopAt!==null",timeout=2000)
            page.keyboard.press('Space')
            page.wait_for_function('rank===48 && !playingAll && video.paused && video.currentTime>=.23',
                                   timeout=3500)
            seen=page.evaluate("trace.filter(x=>x[0]==='sync').map(x=>[x[1],x[2]])")
            assert seen==[[50,i] for i in range(len(spans))]+[[48,0]],seen
            print('OK',spans,seen)
        except Exception:
            print('FAIL',spans,page.evaluate("record('timeout');trace"))
            raise

    # Simulate a throttled tab where no drawing callbacks run before EOF.
    page.evaluate('''() => {
      tracks[49].pages=[{start:0,end:.1,text:'A'},{start:.1,end:.2,text:'B'},{start:.2,end:.3,text:'C'}]
      go(50,0)
    }''')
    page.wait_for_function('video.readyState>=2 && !video.seeking')
    page.evaluate('''() => {
      trace.length=0
      const raf=window.requestAnimationFrame
      window.requestAnimationFrame=fn=>setTimeout(()=>fn(performance.now()),1000)
      $('previewAll').click()
      setTimeout(()=>window.requestAnimationFrame=raf,1000)
    }''')
    page.wait_for_function('rank===48 && !playingAll && video.paused',polling=50,timeout=3500)
    plays=page.evaluate("trace.filter(x=>x[0]==='play'&&x[1]===50)")
    print('Throttled playback',page.evaluate('trace'))
    assert len(plays)==1,plays


if __name__=='__main__':
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as driver:
        source=Path(tmp)/'B50.mp4'
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=s=640x360:r=60:d=0.3',
                        '-f','lavfi','-i','sine=sample_rate=48000:duration=0.3',
                        '-c:v','libx264','-c:a','aac',source],check=True)
        browser = launch(driver)
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            tab=browser.new_page()
            print(entry)
            tab.goto(address(entry))
            check(tab,source)
            tab.close()
        browser.close()
