"""Check inline notes against actual canvas pixels, history and the original cut list."""
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from browser_env import address, launch
from screening import media


def check(tab, entry, folder):
    errors = []
    tab.on('pageerror', lambda e: errors.append(str(e)))
    tab.set_default_timeout(10000)
    js, wait = tab.evaluate, tab.wait_for_function
    tab.goto(address(entry))
    tab.context.set_offline(True)
    tab.click('#demo')
    tab.set_input_files('#movies', [folder/'B50.mp4', folder/'B40.mp4'])
    wait('!busy && movies.size===2 && video.readyState>=2')
    js("""()=>{
      tracks[49].pages=[{text:'one',start:0,end:6},{text:'two',start:1,end:7}];
      tracks[39].pages=[{text:'three',start:2,end:8}];
      go(50,0);
      window.initial=JSON.stringify(projectData());
      window.panel=()=>screening.ctx.getImageData(1254,390,580,470).data
        .reduce((a,b)=>((a*31)+b)|0, 0);
    }""")
    tab.click('#overview')
    assert not tab.is_visible('#reviewFilm')
    tab.click('#watchFilm')
    tab.click('#cutReview')
    wait("screening.review && screening.last>=240 && screening.last<360")
    assert tab.is_disabled('#cutBack')
    tab.click('#cutNext')
    wait('screening.review && screening.last>=600 && screening.last<720')
    assert tab.is_disabled('#cutNext') and '2/2' in tab.inner_text('#filmClock')
    tab.click('#cutBack')
    wait('screening.review && screening.last>=240 && screening.last<360')
    tab.click('#cutNext')
    wait('screening.review && screening.last>=600 && screening.last<720')
    tab.click('#filmPlay')
    wait('!screening.seek && !screening.playing && !screening.wait')
    original = js('[screening.frame,panel()]')
    assert original[0] < 720
    tab.keyboard.press('e')
    assert tab.input_value('#filmNoteText') == 'two'
    tab.fill('#filmNoteText', '试验\n'*13)
    wait("$('filmNoteHint').classList.contains('warn')")
    assert js('panel()') != original[1]
    assert js("initial===JSON.stringify(projectData()) && undoStack.length===0")
    tab.keyboard.press('Escape')
    wait('!screening.note && !screening.seek && !screening.wait')
    assert js('[screening.frame,panel()]') == original
    assert js('!screening.playing && !!screening.review')
    tab.click('#filmEditNote')
    tab.fill('#filmNoteText', '这里要**换手**。'*10)
    wait("$('filmNoteHint').classList.contains('quick')")
    painted = js('panel()')
    tab.keyboard.press('Control+Enter')
    wait('!screening.note && !screening.seek && !screening.wait')
    assert js('[screening.frame,panel()]') == [original[0],painted]
    assert js("""rank===50 && pg===0 && $('review').value==='one' &&
      undoStack.length===1 && tracks[49].pages[1].text.includes('换手') &&
      screening.review.index===1 && !screening.playing && dirty""")
    tab.click('#screenMode')
    assert js('[screening.range.start,screening.range.end]') == [600,840]
    assert tab.inner_text('#screenMode')=='返回连看'
    tab.click('#screenMode')
    wait('screening.review?.index===1 && screening.last>727 && screening.last<840')
    tab.click('#filmEditNote')
    assert tab.input_value('#filmNoteText') == 'three'
    assert js("!screening.playing && Array.from(screening.pool.values()).every(e=>e.el.paused)")
    tab.fill('#filmNoteText','now B40')
    tab.click('#filmNoteApply')
    wait('screening.review?.index===1 && screening.playing && !screening.seek')
    assert js("rank===50 && pg===0 && tracks[39].pages[0].text==='now B40'")
    tab.keyboard.press('Escape')
    wait('!screening')
    assert tab.is_visible('#reviewFilm') and '1' in tab.inner_text('#reviewFilm')
    tab.keyboard.press('Escape')
    tab.keyboard.press('Control+z')
    assert js("rank===40 && pg===0 && $('review').value==='three'")
    tab.keyboard.press('Control+z')
    assert js("rank===50 && pg===1 && $('review').value==='two'")
    tab.keyboard.press('Control+y')
    assert '换手' in tab.input_value('#review')

    # An overlapping pair of cuts has a shared playback window but two targets.
    js("""()=>{
      tracks[49].pages[1].end=2;
      look.intro=true;
      go(50,0);
    }""")
    tab.click('#previewPart')
    tab.click('#screenMode')
    tab.click('#cutReview')
    wait('screening.review && screening.last>=120 && screening.last<240')
    assert not tab.is_visible('#filmEditNote')
    tab.click('#cutNext')
    wait('screening.review?.index===1 && screening.last>=480 && screening.last<600')
    assert '2/3' in tab.inner_text('#filmClock')
    tab.click('#cutNext')
    wait('screening.review?.index===1 && screening.last>=540 && screening.last<630')
    assert '3/3' in tab.inner_text('#filmClock')
    tab.click('#screenMode')
    assert js('[screening.range.start,screening.range.end]') == [540,780]
    tab.click('#filmPlay')
    wait('!screening.playing && !screening.seek && !screening.wait')
    tab.click('#filmEditNote')
    tab.fill('#filmNoteText','new first page')
    tab.click('#filmNoteApply')
    wait('!screening.note && !screening.wait && !screening.seek')
    assert tab.input_value('#review')=='new first page'
    assert not errors,errors
    print('PASS',entry,'cut navigation, selection, resume, draft pixels, undo/redo, review issues')


if __name__ == '__main__':
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        folder=Path(tmp)
        media(folder)
        browser=launch(driver)
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            tab=browser.new_page(viewport=dict(width=1366,height=768))
            check(tab,entry,folder)
            tab.close()
        browser.close()
