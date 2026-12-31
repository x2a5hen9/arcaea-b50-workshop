"""Adding other files must preserve the active scan. New bindings must replace the video."""
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from browser_env import address, launch


def open_project(tab, entry, root):
    tab.goto(address(entry))
    tab.set_input_files('#project', root / 'test.json')
    tab.wait_for_function("!document.body.classList.contains('home') && track().meta.name==='Sample'")


def check(tab, entry, root):
    open_project(tab, entry, root)
    tab.evaluate("""()=>{
      const input=Mediabunny.Input.prototype, read=input.getPrimaryAudioTrack
      window.scans=window.disposals=0
      input.getPrimaryAudioTrack=function(){
        scans++
        const dispose=this.dispose
        this.dispose=()=>{disposals++;dispose.call(this)}
        if(scans===1) return new Promise(resolve=>window.unblock=()=>resolve(null))
        return read.call(this)
      }
    }""")
    tab.click('#multi')
    tab.set_input_files('#movies', [root/'B50.mp4', root/'replacement.mp4'])
    tab.wait_for_function('!busy && video.readyState>=2 && scans===1')
    tab.keyboard.press('Escape')
    tab.locator('#seek').press('End')
    tab.wait_for_function('video.currentTime>1 && !video.seeking')
    tab.evaluate("window.first=[video.src,video.currentTime]")
    tab.click('#multi')
    tab.set_input_files('#movies', root/'B49.mp4')
    tab.wait_for_function('movies.size===2 && !busy && video.readyState>=2 && !video.seeking')
    tab.keyboard.press('Escape')
    state = tab.evaluate('[video.src===first[0],video.currentTime===first[1],scans,disposals]')
    print(entry, 'unrelated import [same URL, same position, scans, disposals]', state)
    # A second tab pins another video for this named chart. Reopening the
    # library in the first tab refreshes the binding used by the exporter.
    other = tab.context.new_page()
    open_project(other, entry, root)
    other.set_input_files('#media', root/'replacement.mp4')
    other.wait_for_function('video.videoHeight===240 && pins.has(50)')
    other.close()
    tab.click('#multi')
    tab.keyboard.press('Escape')
    tab.wait_for_function("movies.get(50)?.name==='replacement.mp4' && video.readyState>=2")
    tab.evaluate('unblock()')
    result = tab.evaluate('[movies.get(50).name,waveFile?.name,video.videoHeight,video.src!==first[0]]')
    print(entry, 'rebind [export, editor, height, new URL]', result)
    return state == [True, True, 1, 0] and result == ['replacement.mp4','replacement.mp4',240,True]


if __name__ == '__main__':
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        root = Path(tmp)
        for name, height in [('B50',180),('B49',180),('replacement',240)]:
            subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i',f'color=blue:s=320x{height}:d=3',
                            '-c:v','libx264',root/(name+'.mp4')],check=True)
        tracks = [dict(pages=[dict(text='')]) for _ in range(50)]
        tracks[-1]['meta'] = dict(name='Sample',difficulty='FTR')
        (root/'test.json').write_text(json.dumps(dict(format='b50-overlay-v1',tracks=tracks)))
        browser = launch(driver)
        failures = []
        for entry in ('src/index.html','dist/B50模板工坊.html'):
            tab = browser.new_context().new_page()
            tab.set_default_timeout(7500)
            tab.on('pageerror', lambda e: failures.append(str(e)))
            if not check(tab, entry, root):
                failures.append(entry)
            tab.context.close()
        browser.close()
        assert not failures, failures
