"""Play bounded film ranges without modifying the edited song or its source timestamps."""
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from browser_env import address, launch
from screening import media


def check(tab, entry, folder):
    errors = []
    tab.on('pageerror', lambda e: errors.append(str(e)))
    tab.set_default_timeout(9000)
    js, wait = tab.evaluate, tab.wait_for_function
    tab.goto(address(entry))
    tab.click('#demo')
    assert not tab.is_visible('#previewPart')
    tab.set_input_files('#movies', [folder/'B50.mp4', folder/'B40.mp4'])
    wait('!busy && movies.size===2 && video.readyState>=2')
    js("""()=>{
      const a=tracks[49], b=tracks[39], file=movies.get(40);
      a.pages=[{text:'one',start:3,end:4},{text:'two',start:4,end:5}];
      b.pages=[{text:'three',start:4,end:5}];
      b.show=readCue({name:file.name,start:1,end:2},true);
      showFiles.set(b,file);
      look.intro=look.chapters=true;
      setEnding(readEnding({enabled:true,thanks:'Thanks'}));
      go(50,1);
      window.original=JSON.stringify(projectData());
    }""")

    def settled(frame):
        wait(f'screening?.last==={frame} && !screening.seek && !screening.wait')
        assert not tab.is_visible('#screenHint'), tab.inner_text('#screenHint')

    def jump(frame):
        js("""f=>{const bar=$('filmSeek');bar.value=f;bar.dispatchEvent(new Event('input'))}""", frame)

    def bounds():
        return js('[screening.range.start,screening.range.end]')

    def drag(selector, edge, fraction):
        box = tab.locator(selector).bounding_box()
        x, y, width = box['x'] + 6, box['y'] + box['height']/2, box['width'] - 12
        tab.mouse.move(x + width * edge, y)
        tab.mouse.down()
        tab.mouse.move(x + width * fraction, y, steps=6)
        tab.mouse.up()

    tab.click('#previewPart')
    wait('screening?.last===503 && !screening.playing')
    assert bounds() == [444,504]  # the edited second page, not the first page or the intro
    assert js('screening.item.clip.j===1 && screening.pool.size===1')
    assert js('Array.from(screening.pool.values()).every(x=>x.el.paused)')
    for width,height in [(640,360),(390,660),(1366,768)]:
        tab.set_viewport_size(dict(width=width,height=height))
        assert js("""()=>{
          const d=$('screening');
          return d.scrollTop===0 && d.scrollHeight<=d.clientHeight && d.scrollWidth<=d.clientWidth &&
            $('rangeIn').getBoundingClientRect().bottom<=d.getBoundingClientRect().bottom &&
            $('screenCanvas').clientHeight>=100;
        }"""), (width,height)

    tab.select_option('#sceneFrom','2')
    tab.select_option('#sceneTo','6')
    settled(384)
    assert bounds() == [384,768]
    drag('#rangeLeft',0,.25)
    drag('#rangeRight',1,.75)
    assert all(abs(a-b)<=1 for a,b in zip(bounds(),[480,672])), bounds()
    start = bounds()[0]
    tab.select_option('#sceneTo','7')
    assert bounds()==[start,1008]
    tab.select_option('#sceneTo','6')
    assert bounds()==[start,768]
    tab.fill('#rangeIn','00:00')
    tab.press('#rangeIn','Escape')
    assert bounds()==[start,768] and js("$('screening').open")
    tab.click('#rangeReset')
    settled(384)
    assert bounds() == [384,768]
    # A continuous page boundary retains the source clock.
    jump(450)
    settled(450)
    assert js('!!screening.previous && screening.item.clip.j===1')
    assert abs(js('screening.pool.get(screening.item.audio).el.currentTime')-4.1)<.04
    jump(492)
    settled(492)
    tab.keyboard.press('i')
    jump(528)
    settled(528)
    tab.keyboard.press('o')
    settled(527)
    assert bounds()==[492,528]
    # Observe actual paints, including the first tick of each loop.
    js("""()=>{
      const paint=drawScreen;
      window.framesSeen=[];
      drawScreen=(s,...args)=>{framesSeen.push(s.frame);paint(s,...args)}
    }""")
    tab.click('#rangeLoop')
    wait('framesSeen.filter(f=>f===492).length>=3')
    tab.click('#rangeLoop')
    wait('screening.last===527 && !screening.playing')
    assert js('framesSeen.every(f=>f>=492 && f<528) && framesSeen.some(f=>f>=504)')
    assert js("screening.item.kind==='chapter' && Array.from(screening.pool.values()).every(x=>x.el.paused)")
    jump(400)
    settled(492)
    jump(750)
    settled(527)
    tab.click('#rangeReset')
    tab.fill('#rangeIn','00:11.30')
    tab.press('#rangeIn','Enter')
    settled(678)
    tab.fill('#rangeOut','12.5')
    tab.press('#rangeOut','Enter')
    settled(749)
    assert bounds()==[678,750]
    tab.click('#filmPlay')
    wait("screening.item.kind==='show' && screening.playing")
    wait('screening.last===749 && !screening.playing')
    assert js('screening.item.clip.r===40')
    tab.click('#screenMode')
    assert js('screening.range===null && screening.frame===749')
    assert not tab.is_visible('#rangeTimes')
    tab.click('#screenMode')
    assert bounds()==[708,768]
    tab.select_option('#sceneFrom','7')
    assert bounds()==[768,1008]
    jump(1007)
    settled(1007)
    tab.keyboard.press('Escape')
    wait('!screening')
    assert js('JSON.stringify(projectData())===original && !busy && video.paused')
    tab.click('#previewPart')
    tab.click('#filmPlay')
    tab.select_option('#sceneTo','6')
    assert bounds()==[444,768] and not js('screening.range.loop')
    jump(738)
    settled(738)
    tab.click('#sceneEdit')
    wait('!screening && rank===40 && video.readyState>=2 && !video.seeking')
    assert abs(js('video.currentTime')-4.5)<.04
    assert not errors, errors
    print('PASS',entry,'range, handles, frame boundaries, loop, handoff, unchanged project')


if __name__=='__main__':
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        folder=Path(tmp)
        media(folder)
        browser=launch(driver)
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            tab=browser.new_page(viewport=dict(width=1366,height=768))
            check(tab,entry,folder)
            tab.close()
        browser.close()
