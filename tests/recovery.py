"""Playwright smoke test for browsers without AAC. Requires FFmpeg with libx264."""
import json
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from playwright.sync_api import sync_playwright
from browser_env import address, launch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import 视频合成器 as composer


def check(page, url, root):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('dialog', lambda dialog: dialog.accept())
    page.set_default_timeout(10000)
    page.goto(url)
    page.click('#demo')
    # Decode a synthetic signal with a chapter lead across a two-second block.
    result = page.evaluate("""async () => {
      const buffer=new AudioBuffer({length:48000, sampleRate:48000, numberOfChannels:2})
      buffer.getChannelData(0).fill(.5)
      class AudioBufferSink {
        async *buffers() {
          yield {timestamp:0, buffer}
        }
      }
      const clip={p:{start:.6}, n:24, lead:{n:144}}
      const blocks=[]
      for await (const data of soundBlocks({AudioBufferSink},true,clip,true,true))
        blocks.push(data.getChannelData(0))
      return [blocks[0].length,blocks[1].length,blocks[0][86399],
              blocks[0][95999],blocks[1][0],blocks[1].at(-1)]
    }""")
    assert result[:3] == [96000,38400,0] and .2 < result[3] < result[4] and result[5] == 0, result
    print('PCM boundary:', result)
    page.fill('#review', '保留点评')
    page.fill('#clipIn', '0')
    page.fill('#clipOut', '0.092')
    with page.expect_download() as saved:
        page.click('#save')
    data = json.loads(saved.value.path().read_text('utf8'))
    data['tracks'][49]['pages'][0]['text'] = '损坏工程'
    for field, value in [('player', {'toString': None}), ('start', -1)]:
        bad = json.loads(json.dumps(data))
        target = bad if field == 'player' else bad['tracks'][49]['pages'][0]
        target[field] = value
        page.evaluate("$('toast').hidden=true")
        page.set_input_files('#project', dict(name='bad.json', mimeType='application/json',
                                             buffer=json.dumps(bad).encode()))
        page.wait_for_selector('#toast')
        assert page.evaluate("track().pages[0].text") == '保留点评', field
        assert page.input_value('#clipOut') == '0.092'
    page.fill('#review', '草稿最后一笔')
    page.reload()
    page.click('#restoreDraft')
    page.wait_for_function("dirty && track().pages[0].text==='草稿最后一笔'")
    page.set_input_files('#project', saved.value.path())
    page.wait_for_function("!dirty && track().pages[0].text==='保留点评'")
    page.set_input_files('#media', root/'B50.mp4')
    page.wait_for_function('video.readyState>=2')
    page.click('#export')
    assert '0.1 秒' in page.inner_text('#scope')
    if not page.evaluate("Mediabunny.canEncodeAudio('aac',{numberOfChannels:2,sampleRate:48000,bitrate:192000})"):
        page.evaluate("Object.defineProperty(window,'showSaveFilePicker',{value:undefined})")
        page.click('#makeMovie')
        page.wait_for_function("!busy && $('scope').textContent.includes('AAC')")
        page.click('#makeMovie')
        page.click('#export')
        print('Verified missing AAC recovery')
    page.click('#otherExports summary')
    with page.expect_download(timeout=45000) as archive:
        page.click('#batch')
    with ZipFile(archive.value.path()) as pack:
        assert pack.testzip() is None and len(pack.namelist()) == 51
    movie = composer.compose(archive.value.path(), root, root)
    assert movie.read_bytes()[4:8] == b'ftyp'
    # Cancel while awaiting a decoded buffer. No further decode should be requested.
    result = page.evaluate("""async () => {
      let reads=0, closed=false
      class AudioBufferSink {
        async *buffers() {
          try {
            const buffer=new AudioBuffer({length:480, sampleRate:48000, numberOfChannels:2})
            for(let i=0;i<100;i++) {
              reads++
              if(i===0) $('cancel').click()
              yield {timestamp:i/100, buffer}
            }
          } finally {closed=true}
        }
      }
      try {
        for await(const data of soundBlocks({AudioBufferSink},true,{p:{start:0},n:60},true,true)) {}
      } catch(e) {return [e.name,reads,closed]}
      finally {abort=false}
      return ['finished',reads,closed]
    }""")
    assert result == ['AbortError',1,True], result
    assert not errors, errors
    print('OK:', url)


if __name__ == '__main__':
    with sync_playwright() as driver:
        browser = launch(driver)
        for entry in ['src/index.html', 'dist/B50模板工坊.html']:
            with TemporaryDirectory() as tmp:
                root = Path(tmp)
                subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=red:s=320x180:r=60:d=1',
                                '-c:v','libx264', root/'B50.mp4'], check=True)
                page = browser.new_page()
                check(page, address(entry), root)
                page.close()
        browser.close()
