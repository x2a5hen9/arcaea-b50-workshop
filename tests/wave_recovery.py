"""Cancel automatic trimming while the editor shares its blocked audio scan."""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess

from playwright.sync_api import sync_playwright
from browser_env import address, launch


def check(tab, entry, source):
    tab.set_default_timeout(8000)
    tab.goto(address(entry))
    tab.click('#demo')
    tab.evaluate("""()=>{
      const proto=Mediabunny.Input.prototype, read=proto.getPrimaryAudioTrack
      window.scans=window.released=0
      proto.getPrimaryAudioTrack=function(){
        if (++scans>1) return read.call(this)
        const close=this.dispose
        this.dispose=()=>{released++;close.call(this)}
        return new Promise(resolve=>window.finishOld=()=>resolve(null))
      }
    }""")
    tab.set_input_files('#media', source)
    tab.wait_for_function('video.readyState>=2 && scans===1')
    tab.click('#autoCut')
    tab.click('#cutStart')
    tab.wait_for_function('busy && audioProfiles.get(waveFile)?.inJob')
    tab.click('#cancel')
    tab.wait_for_function('!busy')
    assert tab.evaluate('released===1 && !undoStack.length && track().pages[0].start==null')
    tab.click('#autoCut')
    tab.click('#cutStart')
    tab.wait_for_function('!busy && positioned(track().pages[0])')
    before = tab.evaluate("[scans, released, $('wave').hidden, video.volume, songGain(waveFile)]")
    tab.evaluate('finishOld()')
    tab.wait_for_function('!stopJobRead')
    after = tab.evaluate("[scans, released, $('wave').hidden, video.volume, songGain(waveFile)]")
    print(entry, '[scans, disposals, hidden, volume, gain]', before, 'late completion', after)
    return before == after and before[:3] == [2, 1, False] and before[3] == before[4] != 0.35


if __name__ == '__main__':
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        source = Path(tmp) / 'B50.mp4'
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=blue:s=320x180:d=3',
                        '-f','lavfi','-i','sine=duration=3','-af','volume=4',
                        '-c:v','libx264','-c:a','aac',source],check=True)
        browser = launch(driver)
        errors = []
        for entry in ('src/index.html', 'dist/B50模板工坊.html'):
            tab = browser.new_page()
            tab.on('pageerror', lambda e: errors.append(str(e)))
            if not check(tab, entry, source):
                errors.append(entry)
            tab.close()
        browser.close()
        assert not errors, errors
