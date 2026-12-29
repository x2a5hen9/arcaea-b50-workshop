"""Measure a cold 1,000-page film review and verify the actual overflow links."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from time import monotonic

from playwright.sync_api import sync_playwright
from browser_env import address, launch


def fixture(path):
    tracks=[]
    for rank in range(1,51):
        pages=[]
        for j in range(20):
            text=f'B{rank} / {j+1} — '+('很长的点评。**加粗文字**，A-123.4 🙂\n'*48)
            pages.append(dict(text=text,start=j,end=j+1))
        tracks.append(dict(pages=pages))
    path.write_text(json.dumps(dict(format='b50-overlay-v1',tracks=tracks),
                               ensure_ascii=False),encoding='utf8')


def check(tab,path):
    errors=[]
    tab.on('pageerror',lambda error:errors.append(str(error)))
    tab.set_input_files('#project',path)
    tab.wait_for_function("track().pages.length===20 && !document.body.classList.contains('home')")
    session=tab.context.new_cdp_session(tab)
    def heap():
        session.send('HeapProfiler.collectGarbage')
        return session.send('Runtime.getHeapUsage')['usedSize']
    before=heap()
    start=monotonic()
    tab.click('#overview')
    tab.wait_for_selector('#overviewDialog[open]')
    elapsed=round(1000*(monotonic()-start))
    after=heap()
    full=tab.evaluate("tracks.flatMap(t=>t.pages).filter(p=>noteCache.has(p)).length")
    print('cold review ms',elapsed,'retained JS heap delta MiB',round((after-before)/1048576,2),
          'full page layouts',full)
    tab.click('#reviewFilm')
    rows=tab.locator('#checkRows button').filter(has_text='点评超出')
    assert rows.count()==1000
    final=rows.last.inner_text()
    rows.last.click()
    assert tab.evaluate("rank===1 && pg===19 && document.activeElement.id==='review'")
    lines=tab.evaluate('layoutNote(track().pages[19]).lines.length')
    assert f'点评超出 {lines-11} 行' in final
    tab.fill('#review','short')
    tab.click('#overview')
    tab.click('#reviewFilm')
    assert rows.count()==999
    print('correct count, focus and invalidation after editing page 1000')
    assert not errors,errors
    assert full<=2,full


if __name__=='__main__':
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        path=Path(tmp)/'project.json'
        fixture(path)
        browser=launch(driver)
        failures=[]
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            print(entry)
            tab=browser.new_page()
            tab.goto(address(entry))
            try:
                check(tab,path)
            except AssertionError as exc:
                print('FAIL',exc)
                failures.append(entry)
            finally:
                tab.close()
        browser.close()
        assert not failures,failures
