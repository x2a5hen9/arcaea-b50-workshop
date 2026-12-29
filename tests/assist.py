"""Use synthetic tones to check the editor and decoded MP4 without game files."""
import argparse
import array
import math
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from browser_env import address, launch, use_opus


def ff(*args):
    return subprocess.check_output(['ffmpeg', '-v', 'error', '-nostdin', *args])


def check(page, entry, folder, opus=False):
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.on('dialog', lambda d: d.accept())
    page.goto(address(entry))
    if opus:
        use_opus(page)
    page.click('#demo')
    page.evaluate("""()=>{
      Object.defineProperty(window,'showSaveFilePicker',{value:undefined})
      const date=achievementDate
      if (date('2024-03-01T00:10','1d')!=='2024-02-29' ||
          date('2026-01-01T00:10','12m')!=='2025-12-31' ||
          date('2026-12-23T16:47','12m')!=='2026-12-23' ||
          date('2026-12-23T16:47','18h')!=='2026-12-22' ||
          date('','12m') || readAge(new Uint8Array(56*14))) throw Error('date')
      // Compose a synthetic 3d label from reference glyphs at two ranks.
      atlas=document.createElement('canvas')
      atlas.width=1700;atlas.height=1000
      const ctx=atlas.getContext('2d')
      ctx.fillStyle='#ccc';ctx.fillRect(0,0,1700,1000)
      for(const r of [49,50]){
        const row=tracks[r-1]
        row.autoDate=true
        for(const [ch,x] of [['3',315],['d',323]]){
          const [w,glyph]=ageRefs[ch]
          for(let j=0;j<14;j++)for(let i=0;i<w;i++){
            const c=204-5*glyph[j*w+i]
            ctx.fillStyle='rgb('+c+','+c+','+c+')'
            ctx.fillRect((r-46)*340+x+i,979+j,1,1)
          }
        }
      }
      replay.stamp.date='2026-12-23T16:47'
      updateDates()
      if(track().date!=='2026-12-20') throw Error('readAge')
      $('date').value='2026-12-18'
      $('date').onchange()
      replay.stamp.date='2026-12-24T16:47'
      updateDates()
      if(track().date!=='2026-12-18'||tracks[48].date!=='2026-12-21') throw Error('override')
    }""")
    page.set_input_files('#movies', [folder / 'B50.mp4', folder / 'B49.mp4'])
    page.wait_for_function("!busy && movies.size===2 && !$('wave').hidden")
    assert page.evaluate("video.volume<.35 && video.volume>.12 && songProgress(50)[0]==='trim'")
    page.evaluate("""()=>{
      tracks[49].pages=[{start:0,end:.3,text:'A'},{start:.3,end:.6,text:''}]
      tracks[48].pages=[{start:0,end:2,text:'B'}]
      sync()
    }""")
    page.click('#count [data-status=trim]')
    assert page.evaluate('rank===49')
    page.fill('#clipOut','0.6')
    page.click('#count [data-status=review]')
    assert page.evaluate("rank===50 && pg===1")
    page.fill('#review','Next')
    assert page.evaluate("songProgress(50)[0]==='done' && songProgress(49)[0]==='done'")
    page.click('#export')
    with page.expect_download(timeout=30000) as download:
        page.click('#makeMovie')
    pcm = array.array('h', ff('-i',download.value.path(),'-vn','-ar','48000','-ac','1',
                              '-f','s16le','pipe:1'))
    def rms(t):
        i = round(t*48000)
        return math.sqrt(sum(v*v for v in pcm[i:i+4800])/4800)
    levels = [rms(t) for t in [.1,.4,.8]]
    assert min(levels)>1000 and max(levels)/min(levels)<1.08, levels
    page.click('#lookTab')
    page.uncheck('#balance')
    assert page.evaluate("video.volume===1 && !projectData().balance")
    page.evaluate('() => go(48)')
    assert page.evaluate("$('wave').hidden && video.volume===1")
    assert not errors, errors
    print(entry,'OK, decoded RMS:',[round(v) for v in levels])


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--opus', action='store_true', help='use Opus on this test page only')
    args = parser.parse_args()
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        folder = Path(tmp)
        for r, gain in [(50,.8),(49,.25)]:
            ff('-f','lavfi','-i','color=black:s=320x180:r=60:d=1',
               '-f','lavfi','-i',f'aevalsrc={gain}*sin(2*PI*440*t):s=48000:d=1',
               '-c:v','libx264','-c:a','aac',folder/f'B{r}.mp4')
        browser = launch(driver)
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            tab = browser.new_page()
            check(tab, entry, folder, args.opus)
            tab.close()
        browser.close()
