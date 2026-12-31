"""Cancel stalled MP4 encoding, retry before late completions, verify committed bytes."""
import argparse
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from browser_env import address, launch, use_opus
from output_stall import SETUP

STALL = """()=>{
  const M=Mediabunny, adapted=Object.create(M)
  window.held=[]
  function block(object, key, mode) {
    const original=object[key]
    Object.defineProperty(object,key,{value:async function(...args){
      const job=jobState
      if (mode==='picture' && job.mode.startsWith('failed-')) throw Error('injected failure')
      const result=await original.apply(this,args)
      if (job.mode===mode && !job.blocked) {
        job.blocked=true
        await new Promise(resolve=>held.push(()=>{job.released=true;resolve()}))
      }
      return result
    }})
  }
  block(adapted,'canEncodeVideo','video-probe')
  block(adapted,'canEncodeAudio','audio-probe')
  block(M.Output.prototype,'start','start')
  block(OfflineAudioContext.prototype,'startRendering','render')
  block(M.AudioBufferSource.prototype,'add','sound')
  block(M.CanvasSource.prototype,'add','picture')
  block(M.Output.prototype,'finalize','finalize')
  block(M.Output.prototype,'cancel','failed-muxer')
  const pick=window.showSaveFilePicker
  window.showSaveFilePicker=async (...args)=>{
    const handle=await pick(...args)
    const open=handle.createWritable.bind(handle)
    handle.createWritable=async()=>{
      const writer=await open()
      block(writer,'abort','failed-writer')
      return writer
    }
    return handle
  }
  window.Mediabunny=adapted
}"""


def check(tab, entry, source, opus):
    tab.goto(address(entry))
    tab.set_default_timeout(10000)
    tab.click('#demo')
    tab.set_input_files('#media', source)
    tab.wait_for_function('video.readyState>=2 && audioProfiles.get(waveFile)?.done')
    tab.fill('#clipIn', '0')
    tab.fill('#clipOut', '0.2')
    if opus:
        use_opus(tab)
    tab.evaluate(SETUP)
    tab.evaluate(STALL)
    failures = []
    modes = ('video-probe','audio-probe','start','render','sound','picture','finalize',
             'failed-writer','failed-muxer','retry')
    for i, mode in enumerate(modes):
        tab.evaluate("""mode=>{
          window.jobState={mode,closed:0,aborted:0,writes:0}
          $('status').textContent=''
        }""", mode)
        tab.click('#export')
        tab.click('#makeMovie')
        if mode == 'retry':
            tab.wait_for_function('!busy && jobState.closed===1')
            print(entry, 'retry before releasing', tab.evaluate('held.length'), 'blocked calls')
            assert tab.evaluate('result()') == [12, 1920, 1080]
            tab.evaluate('held.splice(0).forEach(release=>release())')
            tab.wait_for_timeout(120)
            assert tab.evaluate('result()') == [12, 1920, 1080]
            assert tab.evaluate('jobState.closed===1 && !jobState.aborted && !stopJobRead && !busy')
            continue
        tab.wait_for_function('jobState.blocked')
        if i % 2:
            tab.keyboard.press('Escape')
        else:
            tab.click('#cancel')
        tab.wait_for_timeout(400)
        state = tab.evaluate("[busy,$('job').open,jobState.closed,jobState.aborted,$('status').textContent]")
        print(entry, mode, 'at 400ms [busy, dialog, commits, aborts, status]', state)
        if state[:4] != [False, False, 0, int(i>=2)] or '取消' not in state[4]:
            failures.append(mode)
            tab.evaluate('held.pop()()')
            tab.wait_for_function('!busy')
        assert tab.evaluate('originalIntact()')
    return failures


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--opus', action='store_true')
    args = parser.parse_args()
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        source = Path(tmp)/'B50.mp4'
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=blue:s=320x180:r=24:d=1',
                        '-f','lavfi','-i','sine=duration=1','-c:v','libx264','-c:a','aac',source],check=True)
        browser = launch(driver)
        errors = []
        for entry in ('src/index.html','dist/B50模板工坊.html'):
            tab = browser.new_page()
            tab.on('pageerror', lambda e: errors.append(str(e)))
            errors.extend(check(tab, entry, source, args.opus))
            tab.close()
        browser.close()
        assert not errors, errors
