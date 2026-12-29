"""Generated proofs in a media folder must never replace or shadow an original."""
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from browser_env import address,launch


def check(tab,folder,entry):
    tab.goto(address(entry))
    tab.set_default_timeout(10000)
    tab.click('#demo')
    tab.click('#multi')
    tab.set_input_files('#folder',folder)
    tab.wait_for_function('!busy && libraryPool.size>=1')
    tab.keyboard.press('Escape')
    name=tab.evaluate("movies.get(50)?.name || matches[49].status")
    if name!='B50.mp4':
        tab.set_input_files('#media',folder/'B50.mp4')
        tab.wait_for_function("!loading.size && movies.has(50)")
    tab.fill('#clipIn','0')
    tab.fill('#clipOut','0.3')
    tab.evaluate("""()=>{
      window.showSaveFilePicker=async options=>{
        window.suggested=options.suggestedName
        throw new DOMException('test only','AbortError')
      }
    }""")
    tab.click('#export')
    tab.click('#someClips')
    tab.click('#makeMovie')
    tab.wait_for_function('!!window.suggested && !busy')
    suggested=tab.evaluate('suggested')
    print(entry,'auto-match, single-rank export suggestion',name,suggested)
    tab.keyboard.press('Escape')
    tab.set_input_files('#media',folder/'B50-逐曲分析.mp4')
    tab.wait_for_function("!loading.size && pins.get(50)?.name==='B50-逐曲分析.mp4'")
    return name=='B50.mp4' and suggested=='B50-选曲.mp4'


if __name__=='__main__':
    with TemporaryDirectory() as tmp,sync_playwright() as p:
        folder=Path(tmp)
        source=folder/'B50.mp4'
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=red:s=320x180:r=30:d=1',
                        '-c:v','libx264',source],check=True)
        for suffix in ['逐曲分析','逐曲分析 (1)','第1页','分表回溯','片尾','B49-衔接','B1','选曲',
                       '试片-20261229-070000-123456','逐曲-20261229-070000-123457']:
            shutil.copyfile(source,folder/f'B50-{suffix}.mp4')
        browser=launch(p)
        results=[]
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            tab=browser.new_page()
            results.append(check(tab,folder,entry))
            tab.close()
        browser.close()
        assert all(results),results
