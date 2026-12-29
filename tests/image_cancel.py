"""Hold the second image of a batch. Cancel must discard the first, too."""
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from browser_env import address,launch


def fixture(folder):
    for i,color in enumerate(('red','blue'),1):
        for prefix,size in [('B','2160x2160'),('old','3840x3500')]:
            subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color='+color+':s='+size,
                            '-threads','1','-frames:v','1',folder/f'{prefix}{i}.png'],check=True)


def check(page,folder,entry):
    page.set_default_timeout(12000)
    page.goto(address(entry))
    page.set_input_files('#board',folder/'old1.png')
    page.wait_for_function('!!atlas && !busy')
    page.fill('#review','keep')
    page.click('#lookTab')
    page.check('#endingOn')
    # Give the synthetic boards a date rather than relying on OCR.
    page.evaluate("""()=>{
      readStamp=()=>({date:'2026-12-05T01:00',ptt:'11'})
      replay.stamp.date='2026-12-06T01:00'
    }""")
    failed=[]
    for art in [True,False]:
        if not art:
            page.click('#manageReplay')
        target='#artFile' if art else '#oldBoards'
        files=sorted(folder.glob('B*.png' if art else 'old*.png'))
        page.evaluate("""art=>{
          const proto=HTMLImageElement.prototype, original=proto.decode
          let n=0
          window.resumeImage=null
          proto.decode=function(){
            if(this.src.startsWith(art?'blob:':'data:image/webp') && ++n===2){
              proto.decode=original
              window.blockedImage=this
              return new Promise(resolve=>window.resumeImage=resolve)
            }
            return original.call(this)
          }
        }""",art)
        page.set_input_files(target,files)
        page.wait_for_function('!!resumeImage && busy')
        if art:
            page.click('#cancel')
        else:
            page.keyboard.press('Escape')
        page.wait_for_timeout(300)
        state=page.evaluate("""[busy,$('job').open,blockedImage.hasAttribute('src'),
            tracks.filter(t=>jackets.has(t)).length,replay.items.length]""")
        print(entry,target,'[busy, dialog, image held, covers, history]',state)
        page.evaluate('resumeImage()')
        page.wait_for_function('!busy')
        if state!=[False,False,False,0 if art else 2,0]:
            failed.append(target)
        page.set_input_files(target,files)
        page.wait_for_function('!busy && '+('tracks.filter(t=>jackets.has(t)).length===2' if art else 'replay.items.length===2'))
        assert page.evaluate("track().pages[0].text==='keep'")
        print(target,'retry and preserved review OK')
    return failed


if __name__=='__main__':
    with TemporaryDirectory() as tmp,sync_playwright() as p:
        folder=Path(tmp)
        fixture(folder)
        browser=launch(p)
        failures=[]
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            page=browser.new_page()
            page.on('pageerror',lambda error:failures.append(str(error)))
            failures.extend(check(page,folder,entry))
            page.close()
        browser.close()
        assert not failures,failures
