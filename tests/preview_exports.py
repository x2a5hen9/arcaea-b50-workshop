"""Compare actual offline downloads before and after a narrow cross-chapter loop."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
from subprocess import check_output
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from playwright.sync_api import sync_playwright
from browser_env import address, launch, use_opus
from screening import media


def snapshot(tab):
    with tab.expect_download() as project:
        tab.click('#save')
    data = project.value.path().read_bytes()
    assert sum(len(t['pages']) for t in json.loads(data)['tracks']) == 51
    tab.click('#export')
    tab.click('#otherExports summary')
    with tab.expect_download(timeout=40000) as bundle:
        tab.click('#batch')
    with ZipFile(bundle.value.path()) as archive:
        assert len(archive.namelist()) == 52 and archive.testzip() is None
        overlays = {name:sha256(archive.read(name)).hexdigest() for name in archive.namelist()}
    tab.click('#export')
    with tab.expect_download(timeout=60000) as video:
        tab.click('#makeMovie')
    movie = video.value.path()
    stats = json.loads(check_output(['ffprobe','-v','error','-count_packets','-show_entries',
        'stream=codec_name,nb_read_packets,duration','-of','json',movie]))['streams']
    print(stats)
    assert int(stats[0]['nb_read_packets']) == 342
    assert abs(float(stats[1]['duration']) - 5.7) < .05
    hashes = check_output(['ffmpeg','-v','error','-i',movie,'-map','0:v','-map','0:a',
        '-f','streamhash','-hash','sha256','-']).decode().strip()
    print('Project',sha256(data).hexdigest(),'overlay manifest and images',
          sha256(json.dumps(overlays,sort_keys=True).encode()).hexdigest(),hashes,sep='\n')
    return data, overlays, hashes


def check(tab,folder,entry,opus):
    errors=[]
    tab.on('pageerror',lambda e: errors.append(str(e)))
    tab.goto(address(entry))
    tab.context.set_offline(True)
    tab.click('#demo')
    tab.set_input_files('#movies',[folder/'B50.mp4',folder/'B40.mp4'])
    tab.wait_for_function('!busy && movies.size===2 && video.readyState>=2')
    tab.fill('#clipIn','1')
    tab.fill('#clipOut','1.3')
    tab.click('#add')
    tab.fill('#clipOut','1.5')
    tab.fill('#review','second')
    tab.click('#nav [data-r="40"]')
    tab.fill('#clipIn','0.5')
    tab.fill('#clipOut','0.9')
    tab.click('#lookTab')
    tab.check('#chaptersOn')
    tab.click('#editTab')
    tab.click('#nav [data-r="50"]')
    tab.evaluate("Object.defineProperty(window,'showSaveFilePicker',{value:undefined})")
    if opus:
        use_opus(tab)
    before=snapshot(tab)
    tab.click('#previewPart')
    tab.select_option('#sceneTo','4')
    for selector,value in [('#rangeIn','2.85'),('#rangeOut','2.95')]:
        tab.fill(selector,value)
        tab.press(selector,'Enter')
    tab.wait_for_function('screening.last===176 && !screening.seek')
    assert tab.evaluate('[screening.range.start,screening.range.end]')==[171,177]
    tab.evaluate("""()=>{
      const old=drawScreen
      window.seen=[]
      drawScreen=(s,...args)=>{seen.push(s.frame);old(s,...args)}
    }""")
    tab.click('#rangeLoop')
    tab.wait_for_function('seen.filter(f=>f===171).length>=4',timeout=12000)
    tab.click('#rangeLoop')
    tab.wait_for_function('!screening.playing && screening.last===176')
    frames=tab.evaluate('seen')
    print('Loop frames',frames)
    assert min(frames)==171 and max(frames)==176
    tab.keyboard.press('Escape')
    tab.wait_for_function('!screening')
    assert tab.evaluate('!dirty && rank===50 && pg===0')
    after=snapshot(tab)
    assert before[0]==after[0] and before[1]==after[1] and not errors, errors
    # Hardware encoders can differ between calls. Compare decoded hashes
    # separately from the portable assertions above.
    print('Decoded video/audio identical:',before[2]==after[2])
    print('PASS',entry,'backup, 51 overlays, CSV, frame count and duration unchanged')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--opus',action='store_true')
    parser.add_argument('--entry',choices=['src','dist'],default='dist')
    args=parser.parse_args()
    with TemporaryDirectory() as tmp,sync_playwright() as driver:
        folder=Path(tmp)
        media(folder)
        browser=launch(driver)
        page=browser.new_page()
        page.set_default_timeout(10000)
        check(page,folder,'src/index.html' if args.entry=='src' else 'dist/B50模板工坊.html',args.opus)
        browser.close()
