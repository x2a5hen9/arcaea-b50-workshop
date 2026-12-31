"""Synthetic two-song edit, saved review markers and literal bulk proofreading."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from browser_env import address, launch
from screening import media


def proof(tab):
    js = tab.evaluate
    tab.click('#demo')
    tab.fill('#review', '铺面**铺面**')
    tab.click('#overview')
    assert tab.is_visible('#proof')
    tab.keyboard.press('Escape')
    tab.keyboard.press('Escape')
    js("""()=>{
      tracks[49].pages=[{text:'铺面**铺面**',start:0,end:3},{text:'铺面',start:3,end:7}];
      tracks[39].pages=[{text:'铺面 <span> $&',start:2,end:8}];
      tracks[19].pages[0].text='铺面';
      go(50);
    }""")
    tab.click('#overview')
    tab.click('#proofOpen')
    tab.fill('#proofFind', '铺面')
    tab.fill('#proofWith', '谱面')
    assert '5 处' in tab.inner_text('#proofHint')
    assert tab.locator('#proofRows mark').count() == 5
    tab.uncheck('#proofRows > div:nth-child(2) input')
    assert '3 页 · 4 处' in tab.inner_text('#proofHint')
    tab.click('#proofApply')
    view = '[...tracks[49].pages,tracks[39].pages[0],tracks[19].pages[0]].map(p=>p.text)'
    new = ['谱面**谱面**', '铺面', '谱面 <span> $&', '谱面']
    assert js(view) == new
    assert tab.input_value('#review') == new[0]
    tab.click('#proofUndo')
    assert js(view) == [s.replace('谱面','铺面') for s in new]
    tab.fill('#proofWith', '谱'*950)
    assert tab.is_disabled('#proofApply') and 'B50' in tab.inner_text('#proofHint')
    tab.fill('#proofWith', '$&$1')
    tab.click('#proofAll')
    assert tab.is_disabled('#proofApply')
    tab.click('#proofAll')
    tab.click('#proofApply')
    assert js(view)[0]=='$&$1**$&$1**'
    tab.keyboard.press('Escape')
    tab.keyboard.press('Escape')
    tab.keyboard.press('Control+z')
    assert js(view)[0]=='铺面**铺面**'
    tab.keyboard.press('Control+y')
    assert js(view)[0]=='$&$1**$&$1**'
    tab.keyboard.press('Control+z')
    tab.click('#overview')
    tab.click('#proofOpen')
    tab.fill('#proofFind','<span>')
    assert tab.locator('#proofRows > div').count()==1
    tab.click('#proofRows button')
    assert js('[rank,pg,$("review").selectionStart,$("review").selectionEnd]') == [40,0,3,9]
    js('go(50)')


def marks(tab, folder):
    js, wait = tab.evaluate, tab.wait_for_function
    tab.set_input_files('#movies',[folder/'B50.mp4',folder/'B40.mp4'])
    wait('!busy && movies.size===2 && video.readyState>=2')
    tab.click('#overview')
    tab.click('#watchFilm')
    wait('screening.last>=2')
    tab.keyboard.press('m')
    assert js('screening.playing && filmMarks.length===1')
    tab.click('#markList')
    assert not js('screening.playing')
    tab.keyboard.press('Escape')
    wait('screening.playing')
    tab.click('#filmPlay')
    wait('!screening.playing && !screening.wait && !screening.seek')
    tab.click('#markList')
    tab.click('#markRows button:last-child')
    assert not js('screening.playing || filmMarks.length')
    for frame in [90,225,480]:
        js(f'screenSeek({frame})')
        wait('!screening.wait && !screening.seek')
        tab.keyboard.down('m')
        tab.keyboard.down('m')
        tab.keyboard.up('m')
    assert js('filmMarks.length')==3
    assert js('filmMarks.map(m=>m.frame)') == [90,225,180]
    tab.click('#filmMark')
    assert js('filmMarks.length')==2
    tab.click('#filmMark')
    tab.click('#screenMode')
    assert tab.locator('#markTicks i').count()==1
    tab.focus('#rangeIn')
    tab.keyboard.type('m')
    assert js('filmMarks.length')==3
    tab.keyboard.press('Escape')
    tab.click('#markList')
    tab.click('#markRows button')
    wait('screening.last===90 && !screening.seek && !screening.wait')
    assert js('!screening.playing && !screening.range')
    tab.click('#cutReview')
    wait('!!screening.review && screening.last>=62')
    tab.click('#markList')
    tab.click('#markRows > div:nth-child(3) button:first-child')
    wait('screening.last===480 && !screening.seek')
    assert js('!screening.review && !screening.playing')
    tab.keyboard.press('Escape')
    wait('!screening')
    assert '3' in tab.inner_text('#overviewMarks')
    tab.keyboard.press('Escape')
    assert js('JSON.stringify(localDraftData().marks)===JSON.stringify(filmMarks)')
    with tab.expect_download() as download:
        tab.click('#save')
    saved = folder/'proof.json'
    download.value.save_as(saved)
    data = json.loads(saved.read_text(encoding='utf-8-sig'))
    assert data['marks']==js('filmMarks')
    js("""async()=>{
      const project=projectData();
      delete project.marks;
      await openProject(project)
    }""")
    assert js('!filmMarks.length')
    tab.set_input_files('#project',saved)
    wait('filmMarks.length===3')
    assert js("""async()=>{
      const owner=tracks, old=filmMarks;
      try {await openProject({...projectData(),marks:[{scene:'clip:51',frame:-1,page:0}]})}
      catch(e) {return owner===tracks && old===filmMarks && e.message.includes('标记')}
      return false
    }""")
    # Earlier chapters change the film clock. A split and a trim move the
    # source frame to another page or remove it without silently reassigning it.
    js("""()=>{
      look.intro=true;
      tracks[49].pages=[{text:'A',start:0,end:1},{text:'B',start:1,end:3}];
      go(50)
    }""")
    tab.click('#overview')
    tab.click('#overviewMarks')
    assert tab.locator('#markRows button:disabled').count()==1
    assert '第 2 页' in tab.inner_text('#markRows button:first-child')
    tab.click('#markRows button')
    wait('screening?.last>=0 && !screening.seek')
    assert js('screening.item.clip.j===1 && screening.frame-screening.item.offset===30 && !screening.playing')
    tab.click('#markList')
    tab.click('#markRows > div:last-child button:last-child')
    assert js('filmMarks.length===2 && filmMarks[1].scene==="clip:40"')
    tab.keyboard.press('Escape')
    tab.keyboard.press('Escape')
    wait('!screening')
    tab.keyboard.press('Escape')


if __name__ == '__main__':
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        folder=Path(tmp)
        media(folder)
        browser=launch(driver)
        for entry in ('src/index.html','dist/B50模板工坊.html'):
            tab=browser.new_page(viewport={'width':1366,'height':768})
            tab.set_default_timeout(8000)
            errors=[]
            tab.on('pageerror', lambda e: errors.append(str(e)))
            tab.goto(address(entry))
            tab.context.set_offline(True)
            proof(tab)
            marks(tab,folder)
            assert not errors,errors
            print('PASS',entry,'proof, exclusions, literal, undo/redo, jump, M, range, review, JSON, split, trim')
            tab.close()
        browser.close()
