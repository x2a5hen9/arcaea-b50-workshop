"""Measure navigation updates from real text input on a fully matched 1000-page project."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from browser_env import address, launch
from batch_media import clips


def check(tab, entry, root):
    tab.goto(address(entry))
    tab.set_default_timeout(10000)
    tab.set_input_files('#project', root / 'synthetic.json')
    tab.wait_for_function("track().pages.length===20 && !document.body.classList.contains('home')")
    tab.click('#multi')
    files = sorted(root.rglob('*.mp4'))
    tab.set_input_files('#movies', files)
    tab.wait_for_function('movies.size===50 && !busy')
    tab.keyboard.press('Escape')
    tab.wait_for_function("video.readyState>=2 && document.querySelector('#count [data-status=done]').textContent.endsWith(' 50')")
    tab.focus('#review')
    tab.evaluate("""()=>{
      window.calls=window.mutations=0
      const progress=songProgress
      songProgress=(...args)=>{calls++; return progress(...args)}
      const observer=new MutationObserver(entries=>mutations+=entries.length)
      for(const id of ['nav','count'])
        observer.observe($(id),{attributes:true,childList:true,subtree:true})
    }""")
    tab.keyboard.press('End')
    tab.keyboard.type('abcdefghijklmnopqrst')
    counts = tab.evaluate('[calls,mutations]')
    print(entry, '20 keystrokes [songs checked, nav+count DOM mutations]', counts)
    status = """()=>[document.querySelector('#nav [data-r="50"]').dataset.status,
      ...['review','done'].map(k=>Number(document.querySelector('#count [data-status='+k+']')
        .textContent.split(' ').at(-1)))]"""
    assert tab.evaluate(status) == ['done', 0, 50]
    tab.fill('#review', '')
    assert tab.evaluate(status) == ['review', 1, 49]
    tab.click('#forward')
    tab.fill('#review', '')
    tab.click('#back')
    tab.fill('#review', 'fixed')
    assert tab.evaluate(status) == ['review', 1, 49]
    assert tab.locator('#nav [data-r="50"]').get_attribute('aria-label').endswith('第 2 页')
    tab.click('#forward')
    tab.fill('#review', 'fixed too')
    assert tab.evaluate(status) == ['done', 0, 50]
    tab.keyboard.press('Control+z')
    assert tab.evaluate(status) == ['review', 1, 49]
    tab.keyboard.press('Control+y')
    assert tab.evaluate(status) == ['done', 0, 50]
    print('Review missing / page 2 hint / done / undo / redo OK')
    return counts == [20, 0]


if __name__ == '__main__':
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        root = Path(tmp)
        clips(root)
        tracks = [dict(pages=[dict(start=0, end=.2, text='note') for _ in range(20)]) for _ in range(50)]
        (root / 'synthetic.json').write_text(json.dumps(dict(format='b50-overlay-v1',tracks=tracks)))
        browser = launch(driver)
        failures = []
        for entry in ('src/index.html','dist/B50模板工坊.html'):
            tab = browser.new_page(viewport={'width':1440,'height':900})
            tab.on('pageerror', lambda e: failures.append(str(e)))
            if not check(tab, entry, root):
                failures.append(entry)
            tab.close()
        browser.close()
        assert not failures, failures
