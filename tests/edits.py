"""Black-box regression checks for editing, review and reversible page deletion."""
import json
from playwright.sync_api import sync_playwright
from browser_env import address, launch


def check(tab):
    failures = []
    def verify(condition, message):
        print('OK' if condition else 'FAIL',message)
        if not condition:
            failures.append(message)
    tab.on('dialog',lambda dialog:dialog.dismiss())
    tab.evaluate("""async () => {
      const c=document.createElement('canvas')
      c.width=1920;c.height=1750
      const blob=await new Promise(resolve=>c.toBlob(resolve))
      await importBoard(new File([blob],'synthetic.png',{type:'image/png'}))
    }""")
    tab.click('#multi')
    tab.fill('#songName','Pending')
    tab.click('#goEdit')
    verify(tab.is_visible('#library') and tab.input_value('#songName')=='Pending','stay on cancelled go-edit')
    if not tab.is_visible('#library'):
        tab.click('#multi')
        tab.fill('#songName','Pending')
    tab.keyboard.press('Escape')
    verify(tab.is_visible('#library'),'Esc keeps unsaved correction on decline')
    if not tab.is_visible('#library'):
        tab.click('#multi')
        tab.fill('#songName','Pending')
    tab.click('#aiBtn')
    verify(not tab.is_visible('#aiDialog'),'AI cannot replace pending manual edits')
    if tab.is_visible('#aiDialog'):
        tab.keyboard.press('Escape')
    tab.click('#applyMeta')
    tab.click('#aiBtn')
    tab.fill('#aiValue','[{"rank":50,"score":0,"constant":0,"ptt":0}]')
    tab.click('#aiApply')
    verify(tab.inner_text('#aiNote').count('→ 0')==3,'review distinguishes zero from missing')
    tab.fill('#aiValue','[{"rank":50,"name":"edit"},{"rank":50,"name":"dup"}]')
    tab.click('#aiApply')
    verify('第 2 条' in tab.inner_text('#aiNote') and 'B50' in tab.inner_text('#aiNote'),
           'duplicate rank identified in dialog')
    verify(tab.evaluate("!reviewed && track().meta.name==='Pending'"),'changed payload invalidates confirmation')
    tab.fill('#aiValue','[{"rank":50,"name":"<img src=x>"}]')
    tab.click('#aiApply')
    verify(not tab.locator('#aiNote img').count() and '<img' in tab.inner_text('#aiNote'),
           'review treats markup as text')
    # Simulate the clipboard permission denial common with local files.
    tab.evaluate('''() => Object.defineProperty(navigator,'clipboard',{
      value:{writeText:async()=>{throw new Error('disabled')}}})''')
    tab.click('#promptCopy')
    tab.wait_for_selector('#promptText')
    verify('<img' in tab.inner_text('#aiNote') and tab.evaluate('!!reviewed'),
           'clipboard fallback preserves reviewed differences')
    tab.keyboard.press('Escape')
    tab.wait_for_selector('#aiDialog',state='hidden')
    tab.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
    verify(not tab.input_value('#aiValue') and tab.evaluate('reviewed===null'),
           'closed dialog releases pasted payload')
    # Existing pins and metadata must return even after a large correction.
    tab.evaluate('''async () => {
      const saved = new File(['fixture'],'Pending.mp4',{type:'video/mp4'})
      pinVideo(50,saved)
      refreshMatches()
      window.savedPin=saved
    }''')
    tab.click('#aiBtn')
    tab.fill('#aiValue',json.dumps([dict(rank=r,name=f'Changed {r}') for r in range(1,51)]))
    tab.click('#aiApply')
    tab.click('#aiApply')
    assert tab.evaluate("!pins.has(50) && track().meta.name==='Changed 50'")
    can_revert=tab.is_visible('#undoAI')
    verify(can_revert,'batch correction can be reverted')
    if can_revert:
        tab.click('#undoAI')
        verify(tab.evaluate("track().meta.name==='Pending' && !tracks[0].meta.name && movies.get(50)===savedPin"),
               'restore batch metadata and pin')
        verify(not tab.is_visible('#undoAI'),'undo cannot repeat')
        tab.click('#aiBtn')
        tab.fill('#aiValue','[{"rank":50,"name":"New"}]')
        tab.click('#aiApply')
        tab.click('#aiApply')
        tab.fill('#songName','Newer')
        tab.click('#applyMeta')
        verify(not tab.is_visible('#undoAI') and tab.evaluate("track().meta.name==='Newer'"),
               'manual change invalidates older undo')
    tab.keyboard.press('Escape')
    tab.fill('#review','keep this')
    tab.fill('#clipIn','0')
    tab.fill('#clipOut','0.25')
    tab.click('#add')
    tab.fill('#clipOut','0.75')
    tab.click('#del')
    can_undo=tab.is_visible('#undoDelete')
    verify(can_undo,'restore a timed page without commentary')
    if can_undo:
        tab.fill('#review','edited after deletion')
        tab.click('#next')
        verify(not tab.is_visible('#undoDelete'),'undo is scoped to song')
        tab.click('#prev')
        tab.click('#undoDelete')
        verify(tab.input_value('#clipIn')=='0.25' and tab.input_value('#clipOut')=='0.75','restored boundaries')
        with tab.expect_download() as saved:
            tab.click('#save')
        project=json.loads(saved.value.path().read_text('utf8'))
        verify(project['tracks'][49]['pages'][0]['text']=='edited after deletion','retain intervening edits')
        verify(not tab.is_visible('#undoDelete'),'consumed undo cannot duplicate page')
    return failures


if __name__=='__main__':
    with sync_playwright() as driver:
        browser=launch(driver)
        failed=[]
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            tab=browser.new_page()
            print(entry)
            tab.set_default_timeout(5000)
            tab.goto(address(entry))
            failed.extend(check(tab))
            tab.close()
        browser.close()
        assert not failed,failed
