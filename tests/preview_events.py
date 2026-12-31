"""Exercise native dialog close ordering and held keys on the editor's preview button."""
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from browser_env import address, launch
from screening import media


def check(tab, entry, folder):
    errors = []
    tab.on('pageerror', lambda e: errors.append(str(e)))
    tab.goto(address(entry))
    tab.click('#demo')
    tab.set_input_files('#media', folder/'B50.mp4')
    tab.wait_for_function('video.readyState>=2')
    tab.fill('#clipIn','1')
    tab.fill('#clipOut','6')
    tab.fill('#review','preserve')
    js = tab.evaluate
    js("""()=>{
      window.before=JSON.stringify(projectData())
      window.live=new Set()
      const create=URL.createObjectURL, revoke=URL.revokeObjectURL
      URL.createObjectURL=f=>{const url=create(f);live.add(url);return url}
      URL.revokeObjectURL=url=>{live.delete(url);revoke(url)}
    }""")
    tab.click('#previewPart')
    tab.wait_for_function('screening?.last>1')
    tab.click('#filmPlay')
    js("()=>{const bar=$('filmSeek');bar.value=210;bar.dispatchEvent(new Event('input'))}")
    tab.wait_for_function('screening.last===210')
    tab.keyboard.down('o')
    for _ in range(10):
        tab.keyboard.down('o')
    tab.keyboard.up('o')
    end = js('screening.range.end')
    print(entry,'held O, expected 210, observed',end)
    if end != 210:
        errors.append('repeat')
    tab.click('#rangeReset')
    # Drag past each opposite endpoint. The minimum span must be six
    # frames, including when the end is the film's exclusive upper bound.
    for left in (True, False):
        handle=tab.locator('#rangeLeft' if left else '#rangeRight').bounding_box()
        x=handle['x']+(6 if left else handle['width']-6)
        y=handle['y']+handle['height']/2
        tab.mouse.move(x,y)
        tab.mouse.down()
        tab.mouse.move(handle['x']+(handle['width']+8 if left else -8),y,steps=12)
        tab.mouse.up()
        bounds=js('[screening.range.start,screening.range.end]')
        print(entry,'drag past opposite edge',bounds)
        assert bounds==([294,300] if left else [0,6])
        tab.click('#rangeReset')
    tab.fill('#rangeIn','00:04.99')
    tab.press('#rangeIn','Enter')
    assert js('screening.range.start===0')
    tab.fill('#rangeOut','1:70')
    tab.press('#rangeOut','Enter')
    assert js('screening.range.end===300')
    tab.click('#filmPlay')
    tab.wait_for_function('screening.playing && screening.last>0')
    # Dialog close events are queued. Trigger both buttons before the next frame.
    for _ in range(8):
        js("""()=>{
          $('screening').querySelector('button[aria-label="关闭"]').click()
          $('previewPart').click()
        }""")
        tab.wait_for_function("screening?.last>0 && !screening.wait")
    tab.keyboard.press('Escape')
    tab.wait_for_function('!screening')
    print(entry,'outstanding preview URLs after 8 immediate reopens',js('live.size'))
    if js('live.size'):
        errors.append('orphan')
    assert js("before===JSON.stringify(projectData()) && video.paused && !busy")
    return errors


if __name__=='__main__':
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        folder = Path(tmp)
        media(folder)
        browser = launch(driver)
        errors = []
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            tab=browser.new_page()
            tab.set_default_timeout(6500)
            errors.extend(check(tab,entry,folder))
            tab.close()
        browser.close()
        assert not errors,errors
