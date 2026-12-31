"""A failed canvas snapshot must never poison the next draft or downloaded backup."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from browser_env import address, launch
from project_images import make_image


def check(tab, entry, project):
    tab.goto(address(entry))
    tab.set_default_timeout(6000)
    tab.on('dialog', lambda d: d.accept())
    downloads = []
    tab.on('download', lambda d: downloads.append(d))
    tab.set_input_files('#project', project)
    tab.wait_for_function('!!atlas && !document.body.classList.contains("home")')
    tab.evaluate("""()=>{
      window.attempts=0
      const snapshot=atlas.toDataURL.bind(atlas)
      // Canvas can report data:, on failure without throwing.
      atlas.toDataURL=()=>++attempts<=2 ? 'data:,' : snapshot()
    }""")
    tab.fill('#review', 'latest')
    tab.evaluate('flushDraft()')
    draft = tab.evaluate("""async()=>{
      const data=await shelf('get',currentDraft)
      return [draftRetry,Boolean(data),cardImages.has(atlas)]
    }""")
    tab.click('#save')
    tab.wait_for_timeout(150)
    failed = tab.evaluate("[dirty,cardImages.has(atlas),$('toast').textContent]")
    count = len(downloads)
    print(entry, 'fault [retry, stored, cached]', draft, '[dirty, cached, toast]', failed, 'downloads', count)
    with tab.expect_download() as event:
        tab.click('#save')
    result = json.loads(event.value.path().read_text('utf8'))
    assert result['tracks'][49]['pages'][0]['text'] == 'latest'
    saved = tab.evaluate("""async()=>{
      await flushDraft()
      const data=await shelf('get',currentDraft)
      return [attempts,!dirty,!draftRetry,data?.cards?.startsWith('data:image/png;base64,')]
    }""")
    valid = result['cards'].startswith('data:image/png;base64,')
    print('retry [attempts, clean, committed, draft PNG]', saved, 'download PNG', valid)
    if valid:
        tab.fill('#review','temporary')
        tab.set_input_files('#project', event.value.path())
        tab.wait_for_function("!!atlas && $('review').value==='latest'")
    return (draft == [True, False, False] and failed[:2] == [True, False] and '失败' in failed[2]
            and count == 0 and valid and saved == [3, True, True, True])


if __name__ == '__main__':
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        project = Path(tmp) / 'synthetic.json'
        project.write_text(json.dumps(dict(format='b50-overlay-v1',
            cards=make_image('1700x1000','png'), tracks=[dict(pages=[dict(text='')])]*50)))
        browser = launch(driver)
        failures = []
        for entry in ('src/index.html','dist/B50模板工坊.html'):
            tab = browser.new_page()
            tab.on('pageerror', lambda e: failures.append(str(e)))
            if not check(tab, entry, project):
                failures.append(entry)
            tab.close()
        browser.close()
        assert not failures, failures
