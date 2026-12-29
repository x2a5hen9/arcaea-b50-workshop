"""4K fractional-rate source with consecutive and discontinuous page transitions."""
import argparse
import hashlib
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from time import monotonic

from playwright.sync_api import sync_playwright
from browser_env import address,launch,use_opus


def check(tab,entry,source,opus):
    tab.goto(address(entry))
    tab.click('#demo')
    tab.set_input_files('#media',source)
    tab.wait_for_function('video.readyState>=2')
    if opus:
        use_opus(tab)
    for index,(a,b) in enumerate([(0,2.003),(2.003,4),(0.5,1.5)]):
        if index:
            tab.click('#add')
        tab.fill('#clipIn',str(a))
        tab.fill('#clipOut',str(b))
        tab.fill('#review',f'Synthetic page {index+1}')
    tab.evaluate("""()=>{
      Object.defineProperty(window,'showSaveFilePicker',{value:undefined})
      const draw=paintFootage
      window.paints=[]
      paintFootage=(ctx,s,h)=>{
        if(s.draw) paints.push(s.timestamp)
        draw(ctx,s,h)
      }
    }""")
    tab.click('#export')
    start=monotonic()
    with tab.expect_download(timeout=90000) as movie:
        tab.click('#makeMovie')
    elapsed=round(monotonic()-start,2)
    stamps=tab.evaluate('paints')
    print(entry,'export seconds',elapsed,'4K paints',len(stamps),'first timestamps',stamps[:7])
    framehash=subprocess.check_output(['ffmpeg','-v','error','-i',movie.value.path(),'-an',
                 '-fps_mode','passthrough','-f','framehash','-']).decode()
    frames=[line.split(',')[-1].strip() for line in framehash.splitlines() if not line.startswith('#')]
    print('decoded frames',len(frames),'sequence hash',hashlib.sha256(''.join(frames).encode()).hexdigest())
    assert len(frames)==300
    assert 114<=len(stamps)<180,len(stamps)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--opus',action='store_true')
    args=parser.parse_args()
    with TemporaryDirectory() as tmp,sync_playwright() as driver:
        source=Path(tmp)/'B50.mp4'
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=s=3840x2160:r=24000/1001:d=4',
                        '-f','lavfi','-i','sine=sample_rate=44100:d=4','-c:v','libx264','-threads','2',
                        '-preset','veryfast','-crf','24','-c:a','aac',source],check=True)
        browser=launch(driver)
        failures=[]
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            tab=browser.new_page()
            tab.on('pageerror',lambda e:failures.append(str(e)))
            try:
                check(tab,entry,source,args.opus)
            except AssertionError as error:
                print('FAIL',error)
                failures.append(entry)
            tab.close()
        browser.close()
        assert not failures,failures
