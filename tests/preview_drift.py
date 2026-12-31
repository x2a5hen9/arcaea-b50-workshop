"""Check that a paused range actually shows its indicated frame after media clock lag."""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess

from playwright.sync_api import sync_playwright
from browser_env import address, launch


def check(page,entry,source):
    js, wait = page.evaluate, page.wait_for_function
    page.goto(address(entry))
    page.click('#demo')
    page.set_input_files('#media',source)
    wait('video.readyState>=2')
    page.fill('#clipIn','1')
    page.fill('#clipOut','1.2')
    page.click('#previewPart')
    wait('screening?.last===11 && !screening.playing')
    # Slow down only the media clock. Drift stays below the normal 180ms
    # playback tolerance. The last five frames are blue, earlier frames red.
    js("""()=>{
      window.el=screening.pool.get(screening.item.picture).el
      el.playbackRate=0.25
      window.px=()=>Array.from(screening.ctx.getImageData(620,560,1,1).data).slice(0,3)
    }""")
    page.click('#filmPlay')
    wait('screening.last===11 && !screening.playing && !screening.seek && !screening.wait')
    end=js('[screening.frame,el.currentTime,px(),el.paused]')
    print(entry,'last frame, media time, RGB, paused', end)
    page.click('#filmPlay')
    wait('screening.playing && screening.frame>=4')
    page.keyboard.press('Space')
    wait('!screening.playing && !screening.seek && !screening.wait')
    page.wait_for_timeout(80)
    pause=js('[screening.frame,el.currentTime,px(),el.paused]')
    print(entry,'pause', pause)
    return end[2][2]>220 and all(abs(t-(1+f/60)) < .012 and paused for f,t,_,paused in [end,pause])


if __name__=='__main__':
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        source=Path(tmp)/'B50.mp4'
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i',
            r'color=red:s=320x180:r=60:d=2,drawbox=color=blue:t=fill:enable=gte(n\,67)',
            '-c:v','libx264',source],check=True)
        browser=launch(driver)
        results=[]
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            page=browser.new_page()
            page.set_default_timeout(6500)
            results.append(check(page,entry,source))
            page.close()
        browser.close()
        assert all(results),results
