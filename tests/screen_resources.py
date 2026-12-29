"""Rapid seek with slow waveform reads. Only the editor and visible scenes own scans."""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
from playwright.sync_api import sync_playwright
from browser_env import address, launch


def check(tab, source):
    tab.click('#demo')
    tab.set_input_files('#media', source)
    tab.wait_for_function('video.readyState>=2 && audioProfiles.get(movies.get(50))?.done')
    # Simulate a disk stuck on audio metadata. Video elements still play the real files.
    tab.evaluate("""() => {
      const sample=movies.get(50)
      for(let i=1;i<51;i++){
        if(i!==50) movies.set(i,new File([sample],'B'+i+'.mp4',{type:'video/mp4'}))
        tracks[i-1].pages=[{text:'',start:0,end:.4}]
      }
      window.scans={active:0,peak:0,closed:0}
      const proto=Mediabunny.Input.prototype, dispose=proto.dispose
      proto.getPrimaryAudioTrack=function(){
        scans.peak=Math.max(scans.peak,++scans.active)
        return new Promise(resolve=>{
          this.dispose=()=>{
            scans.closed++
            scans.active--
            resolve(null)
            dispose.call(this)
          }
        })
      }
      sync()
    }""")
    tab.click('#overview')
    tab.click('#watchFilm')
    tab.wait_for_function('screening?.last>=0')
    tab.evaluate('()=>{if(screening.playing) screenToggle()}')
    for i in range(1,50):
        frame=i*24+8
        tab.locator('#filmSeek').evaluate("""(input,f)=>{
          input.value=f; input.dispatchEvent(new Event('input'))
        }""",frame)
        tab.wait_for_function(f'screening.last==={frame} && !screening.wait')
    # Simulate a temporary loss of decoded data on an already healthy video.
    # Age the media without sleeping. A fresh stall still gets the full budget.
    states=tab.evaluate("""()=>{
      const s=screening, entry=s.pool.get(s.item.picture), el=entry.el
      const real=performance.now.bind(performance)
      let now=real()
      performance.now=()=>now
      function tick(ms){
        now+=ms
        screenFrame(s,now)
        cancelAnimationFrame(s.raf)
        return [s.wait,s.problem]
      }
      try {
        tick(7000)
        Object.defineProperty(el,'readyState',{configurable:true,value:1})
        const result=[tick(1),tick(5999),tick(2)]
        delete el.readyState
        result.push(tick(1))
        Object.defineProperty(el,'readyState',{configurable:true,value:1})
        result.push(tick(3))
        return result
      } finally {
        delete el.readyState
        delete performance.now
        screenSeek(s.frame)
      }
    }""")
    print('buffering, just before timeout, real timeout, recovered, new stall',states)
    assert states==[[True,''],[True,''],[False,'读取超时'],[False,''],[True,'']]
    tab.keyboard.press('Escape')
    tab.wait_for_function('!screening')
    counts=tab.evaluate('scans')
    print('after 49 seeks and closing film',counts)
    assert counts['active']==0 and counts['peak']<=3 and counts['closed']>=49, counts
    assert tab.evaluate('audioProfiles.get(movies.get(50)).done && !audioProfiles.get(movies.get(50)).cancelled')
    tab.keyboard.press('Escape')
    # Different entry point: editor sequence playback preloads the next song.
    # Jump two ranks at a time so that each pending preload is abandoned.
    tab.evaluate('()=>{scans.peak=scans.closed=0}')
    for r in range(50,1,-2):
        tab.wait_for_function(f'video.readyState>=2 && rank==={r}')
        tab.click('#previewAll')
        tab.click('#previewAll')
        tab.click(f'#nav [data-r="{r-2 or 50}"]')
    counts=tab.evaluate('scans')
    print('after 25 stopped sequences and returning to B50',counts)
    assert counts==dict(active=0,peak=2,closed=49),counts
    # On a normal transition the prefetched scan becomes the editor waveform.
    tab.wait_for_function('video.readyState>=2')
    tab.click('#previewAll')
    tab.evaluate('window.prefetched=audioProfiles.get(movies.get(49))')
    tab.wait_for_function('rank===49 && playingAll')
    tab.click('#previewAll')
    assert tab.evaluate('prefetched===audioProfiles.get(waveFile) && !prefetched.cancelled')
    tab.click('#nav [data-r="50"]')
    assert tab.evaluate('scans.active===0')
    print('Natural handoff kept the preloaded scan, stop released only the next one')


if __name__=='__main__':
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        source=Path(tmp)/'B50.mp4'
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=blue:s=160x90:d=0.8',
                        '-f','lavfi','-i','sine=duration=0.8','-c:v','libx264','-c:a','aac',source],check=True)
        browser=launch(driver)
        failed=[]
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            print(entry)
            page=browser.new_page()
            page.set_default_timeout(7000)
            errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.goto(address(entry))
            try:
                check(page,source)
                assert not errors,errors
            except AssertionError as err:
                failed.append(entry)
                print('FAIL',err)
            finally:
                page.close()
        browser.close()
        assert not failed,failed
