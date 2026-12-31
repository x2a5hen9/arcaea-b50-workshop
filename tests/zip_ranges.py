"""Catch invalid FFmpeg ranges at the last page before any PNG encoding."""
import json
from pathlib import Path
from runpy import run_path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from playwright.sync_api import sync_playwright
from browser_env import address, launch, ROOT
from continuity import batch

plan = run_path(str(ROOT / '视频合成器.py'))['plan']


def fixture(path, pages):
    rows = [dict(pages=[dict(text='test') for _ in range(pages)]) for _ in range(50)]
    rows[0]['pages'][-1].update(start=0, end=0.08)
    path.write_text(json.dumps(dict(format='b50-overlay-v1', tracks=rows)), encoding='utf8')


def check(tab, entry, root):
    project = root / 'test.json'
    fixture(project, 20)
    tab.goto(address(entry))
    tab.set_input_files('#project', project)
    tab.wait_for_function("tracks[0].pages.length===20 && !document.body.classList.contains('home')")
    tab.evaluate("""()=>{
      window.encoded=0
      // Sentinel: fail immediately if a 1000-page render starts.
      encodePage=()=>{encoded++; throw Error('unexpected encode')}
    }""")
    failures = []
    for start, end in [(0, .08), (1, 1801.02), (86399, 86401)]:
        tab.evaluate("""([start,end])=>{
          Object.assign(tracks[0].pages[19],{start,end})
          go(50)
          encoded=0
        }""", [start, end])
        batch(tab)
        state = tab.evaluate("[encoded,rank,pg+1,document.activeElement.id,$('status').textContent]")
        print(entry, start, end, '[encodes, rank, page, focus, reason]', state)
        if state[:4] != [0, 1, 20, 'clipOut'] or 'B1 第 20 页' not in state[4]:
            failures.append((entry, start, end))
    return failures


def real_zip(tab, root):
    tab.goto(address('dist/B50模板工坊.html'))
    tab.click('#demo')
    (root / 'B50.mp4').touch()  # planning only
    tab.fill('#clipIn', '0')
    tab.fill('#clipOut', '0.08')
    batch(tab)
    tab.wait_for_function('!busy')
    accepted = tab.evaluate("!$('retry').hidden")
    if accepted:
        with tab.expect_download() as download:
            tab.click('#export')
            tab.click('#otherExports summary')
            tab.click('#retry')
        tab.keyboard.press('Escape')
        with ZipFile(download.value.path()) as z:
            try:
                plan(z, root, False)
            except ValueError as e:
                print('Shipped ZIP with 5 frames rejected by fallback:', e)
    tab.fill('#clipOut', '0.092')  # exactly 6 frames after rounding
    with tab.expect_download(timeout=45000) as download:
        batch(tab)
    with ZipFile(download.value.path()) as z:
        assert z.testzip() is None
        pages, skipped = plan(z, root, False)
        print('Repaired ZIP frames / blank pages', pages[0]['n'], skipped)
        assert pages[0]['n'] == 6 and skipped == 49
    return not accepted


if __name__ == '__main__':
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        browser = launch(driver)
        errors = []
        for entry in ('src/index.html', 'dist/B50模板工坊.html'):
            tab = browser.new_page()
            tab.on('pageerror', lambda e: errors.append(str(e)))
            errors.extend(check(tab, entry, Path(tmp)))
            tab.close()
        if not real_zip(browser.new_page(), Path(tmp)):
            errors.append('invalid ZIP')
        browser.close()
        assert not errors, errors
