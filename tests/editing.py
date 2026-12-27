"""Interactive song edits and board replacement with synthetic local media."""
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from browser_env import address, launch


def check(page, entry, movie):
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.on('dialog', lambda dialog: dialog.accept())
    page.set_default_timeout(8000)
    page.goto(address(entry))
    page.click('#demo')
    page.set_input_files('#media', movie)
    wait, js, press = page.wait_for_function, page.evaluate, page.keyboard.press
    wait('video.readyState >= 2 && movies.size===1')
    js("""()=>{
        track().pages=[{text:'',start:0,end:1},{text:'',start:1,end:1.5},
            {text:'',start:1.5,end:3}];
        go(50,1);
    }""")
    lane = page.locator('#trimLane')
    lane.scroll_into_view_if_needed()
    bounds = lane.bounding_box()
    x = bounds['x'] + bounds['width'] * 1.25 / 3
    y = bounds['y'] + bounds['height'] / 2
    page.mouse.move(x, y)
    page.mouse.wheel(0, -120)
    wait('zoom===2')
    assert abs(js('viewStart') - .625) < .015
    page.keyboard.down('Shift')
    page.mouse.wheel(0, 120)
    wait('viewStart>.8')
    page.keyboard.up('Shift')
    page.click('#resetZoom')
    assert js('zoom===1 && viewStart===0')

    def move():
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + bounds['width'] * .1, y, steps=4)
        page.mouse.up()

    times = 'track().pages.map(p=>[p.start,p.end])'
    before = js(times)
    move()
    moved = js(times)
    a, b = moved[1]
    assert abs(a-1.3)<.01 and abs(b-a-.5)<1e-6 and moved == [[0,a],[a,b],[b,3]], moved
    press('Control+z')
    assert js(times) == before
    press('Control+y')
    assert js(times) == moved
    press('Control+z')
    page.keyboard.down('Alt')
    move()
    page.keyboard.up('Alt')
    assert js(times) == [before[0],[a,b],before[2]]
    press('Control+z')
    js("""()=>{
      window.seeks=0;video.addEventListener('seeked',()=>window.seeks++);
    }""")
    page.click('#loopPage')
    wait('looping && window.seeks>=3')
    assert js('pg===1 && stopAt===1.5 && !video.paused')
    page.click('#loopPage')
    assert js('video.paused && !looping && stopAt===null')
    page.fill('#review', '测试一下显示时间不足的情况。')
    assert js("$('hint').classList.contains('quick') && !$('one').disabled")
    press('Control+z')
    assert page.input_value('#review') == ''
    press('Control+Shift+z')
    assert page.input_value('#review').startswith('测试')
    page.click('#stars button:nth-child(2)')
    press('Control+z')
    assert js('track().rating===4')
    press('Control+y')
    assert js('track().rating===2')
    js('video.currentTime=1.25')
    page.click('#splitHere')
    assert js('pg===2 && track().pages.length===4')
    press('Control+z')
    assert js('pg===1') and js(times)==before
    press('Control+y')
    assert js('pg===2 && track().pages.length===4')
    page.fill('#clipOut','1.7')
    press('Control+z')
    assert js('track().pages[pg].end===1.5')
    press('Control+y')
    assert js('track().pages[pg].end===1.7')
    js("""()=>{
        const board=document.createElement('canvas');
        board.width=1920;board.height=1750;
        atlas=createAtlas(board,boardFormat(1920,1750));
        const cover=document.createElement('canvas');
        cover.width=cover.height=768;
        track().cover=cover.toDataURL('image/webp');
        jackets.set(track(),cover);
        const meta=(name,difficulty='FTR',score=9000000)=>({...emptyInfo(),name,difficulty,score});
        track().meta=meta('match');
        ['other','dup','dup','twice','missing'].forEach((name,i)=>{
          tracks[i].meta=meta(name,i===4?'':'FTR');tracks[i].rating=3;
        });
        recognize=()=>[meta('other','BYD'),meta('dup'),meta('twice'),meta('twice'),
          meta('missing',''),meta('match','FTR',9900000),...Array.from({length:44},()=>emptyInfo())];
        window.swap=()=>{window.pendingSwap=startBoard(board)};
        window.swap();
    }""")
    assert page.inner_text('#inheritBoard') == '沿用 1 首'
    press('Escape')
    js('window.pendingSwap')
    assert js('rank===50 && undoStack.length>0')
    js('window.swap()')
    page.click('#inheritBoard')
    js('window.pendingSwap')
    assert js("""tracks[5].rating===2 && tracks[5].pages.length===4 &&
        tracks[5].pages[2].end===1.7 && tracks[5].pages[1].text.startsWith('测试') &&
        tracks[5].meta.score===9900000 && jackets.has(tracks[5]) && !!tracks[5].cover &&
        tracks.slice(0,5).every(t=>!t.rating) && !undoStack.length && !redoStack.length""")
    js('window.swap()')
    page.click('#swapBoard [value="fresh"]')
    js('window.pendingSwap')
    assert js('tracks.every(t=>!t.rating && !t.cover && t.pages.length===1)')
    assert not errors, errors
    print(entry, 'OK')


if __name__ == '__main__':
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        video = Path(tmp)/'B50.mp4'
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=black:s=320x180:r=60:d=3',
                        '-c:v','libx264',video], check=True)
        browser = launch(driver)
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            tab = browser.new_page(viewport=dict(width=1440, height=900))
            check(tab, entry, video)
            tab.close()
        browser.close()
