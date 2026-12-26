"""Optional integration check with Playwright and local Chrome. Run after build.py."""
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def check(page, url, tmp):
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.on('dialog', lambda dialog: dialog.accept())
    page.set_default_timeout(12000)
    page.goto(url.as_uri())
    page.click('#demo')
    page.fill('#review', '测试 **重点**')
    page.click('#add')
    page.fill('#review', '第二页')
    with page.expect_download() as saved:
        page.click('#save')
    page.set_input_files('#project', saved.value.path())
    page.wait_for_function("tracks[49].pages[1].text==='第二页'&&!dirty")
    page.click('#export')
    page.click('#otherExports summary')
    with page.expect_download(timeout=45000) as archive:
        page.click('#batch')
    with ZipFile(archive.value.path()) as z:
        assert z.testzip() is None and len(z.namelist()) == 52
        assert z.namelist()[:2] == ['01-B50-P01.png', '01-B50-P02.png']
    # A silent video made from the demo canvas. No local media needed.
    page.evaluate("""async () => {
      const canvas = document.createElement('canvas')
      canvas.width=320; canvas.height=240
      const g=canvas.getContext('2d')
      const stream=canvas.captureStream(30)
      const recorder=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8'})
      const chunks=[]
      recorder.ondataavailable=e=>chunks.push(e.data)
      const finished=new Promise(resolve=>recorder.onstop=resolve)
      recorder.start()
      for(let i=0;i<18;i++){
        g.fillStyle=i%2 ? '#211540' : '#282340'
        g.fillRect(0,0,320,240)
        await new Promise(resolve=>setTimeout(resolve,40))
      }
      recorder.stop()
      await finished
      stream.getTracks().forEach(t=>t.stop())
      const files = new DataTransfer()
      files.items.add(new File(chunks,'B50-demo.webm',{type:'video/webm'}))
      document.querySelector('#media').files=files.files
      document.querySelector('#media').dispatchEvent(new Event('change'))
      Object.defineProperty(window,'showSaveFilePicker',{value:undefined, configurable:true})
    }""")
    page.wait_for_function('video.readyState>=2')
    page.fill('#clipIn', '0.1')
    page.fill('#clipOut', '0.4')
    page.click('#export')
    page.click('#thisClip')
    with page.expect_download(timeout=20000) as movie:
        page.click('#makeMovie')
    video_file = tmp / 'test.mp4'
    movie.value.save_as(video_file)
    assert video_file.read_bytes()[4:8] == b'ftyp'
    page.set_input_files('#media', video_file)
    page.wait_for_function('video.readyState>=2 && video.videoWidth===1920 && video.videoHeight===1080')
    assert abs(page.evaluate('video.duration') - 0.3) < 0.05
    assert not errors, errors
    print('OK:', url.name)


if __name__ == '__main__':
    with TemporaryDirectory() as dirname, sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=True)
        for entry in ['src/index.html', 'dist/B50模板工坊.html']:
            tab = browser.new_page()
            check(tab, ROOT / entry, Path(dirname))
            tab.close()
        browser.close()
