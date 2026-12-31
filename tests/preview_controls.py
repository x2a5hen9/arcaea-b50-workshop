"""Check real preview clocks, transitions, fullscreen and returning from an edit."""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
from browser_env import address, launch
from screening import media


def check(tab, entry, folder):
    errors = []
    tab.on('pageerror', lambda e: errors.append(str(e)))
    tab.set_default_timeout(12000)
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
      window.original=JSON.stringify(projectData());
    }""")
    tab.click('#previewPart')
    tab.select_option('#sceneTo', '1')
    for selector, at in [('#rangeIn','5.5'), ('#rangeOut','6.5')]:
        tab.fill(selector, at)
        tab.press(selector,'Enter')
    wait('screening.last===389 && !screening.playing && !screening.wait')
    tab.click('#filmFull')
    wait("document.fullscreenElement && $('screening').clientHeight===innerHeight")
    tab.keyboard.press('Escape')
    wait('!document.fullscreenElement && screening && !screening.expanded')
    assert js("$('screening').open && JSON.stringify(projectData())===original")
    tab.click('#sceneEdit')
    wait('!screening && pg===1')
    tab.fill('#review','revised')
    tab.click('#previewPart')
    assert js('[screening.range.start,screening.range.end]') == [330,390]
    assert js("[$('sceneFrom').value,$('sceneTo').value]") == ['0','1']
    tab.keyboard.press('Escape')
    wait('!screening')
    tab.fill('#clipOut','6.9')
    tab.click('#previewPart')
    assert js('[screening.range.start,screening.range.end]') == [360,714]
    tab.keyboard.press('Escape')
    wait('!screening')
    tab.fill('#clipOut','7')
    js('window.revised=JSON.stringify(projectData())')
    tab.click('#previewPart')
    tab.click('#screenMode')
    assert tab.is_visible('#cutReview')
    tab.keyboard.press('f')
    wait("document.fullscreenElement && $('screening').classList.contains('idle')")
    assert js("$('screenCanvas').clientWidth===innerWidth && $('screenCanvas').clientHeight===innerHeight")
    tab.mouse.move(180,220)
    wait("!$('screening').classList.contains('idle')")
    tab.keyboard.press('f')
    wait('!document.fullscreenElement && !screening.expanded')
    for speed in ['0.5','1','1.5','2']:
        tab.select_option('#filmRate',speed)
        wait('screening.item && !screening.wait && !screening.seek && screening.playing')
        assert js('Array.from(screening.pool.values()).every(({el})=>el.playbackRate===screening.rate)')
    js("""()=>{
      const draw=drawScreen;
      window.seen=[];
      drawScreen=(s,...args)=>{
        if(s.review) seen.push(s.frame);
        draw(s,...args);
      };
    }""")
    tab.click('#cutReview')
    wait('screening.review && screening.last>270 && screening.last<480')
    clocks = js("""()=>{
      const s=screening, audio=s.item.audio, el=s.pool.get(audio).el;
      return [el.playbackRate, el.currentTime-audio.start-(s.frame-audio.offset)/FPS, el.paused];
    }""")
    assert clocks[0]==2 and abs(clocks[1])<.10 and not clocks[2], clocks
    wait('!screening.playing && screening.last===839')
    assert js("""seen[0]===240 && seen.includes(600) && seen.at(-1)===839 &&
      seen.every((f,i)=> (i===0 || f>=seen[i-1]) && (f<480 || f>=600)) &&
      screening.pool.get(screening.item.audio).el.playbackRate===2 &&
      Array.from(screening.pool.values()).every(({el})=>el.paused)""")
    assert js('revised===JSON.stringify(projectData())')
    tab.click('#filmPlay')
    wait('screening.last>=240 && screening.last<360')
    tab.click('#cutReview')
    assert js('!screening.review && screening.playing')
    tab.click('#cutReview')
    wait('screening.last>=365 && screening.last<470')
    tab.click('#sceneEdit')
    wait('!screening && pg===1')
    tab.click('#previewPart')
    assert js('[screening.range.start,screening.range.end]') == [240,480]
    tab.keyboard.press('f')
    wait('!!document.fullscreenElement')
    tab.click('#screening button[aria-label="关闭"]')
    wait('!screening && !document.fullscreenElement')
    assert js('video.playbackRate===1 && revised===JSON.stringify(projectData())')

    # End tolerance is the same in the editor, overview, and export preflight.
    js('go(40,0)')
    wait('video.readyState>=2 && video.duration===9')
    for value, valid in [('9.02',True),('9.03',True),('9.031',False)]:
        tab.fill('#clipOut',value)
        statuses = js("""()=>{
          const p=filmPlan();
          return [!$('audition').disabled,songProgress(40)[0]==='done',
            !p.items.at(-1).info.includes('超出视频'),
            !filmIssues(p).some(x=>x.message.includes('超出视频'))];
        }""")
        assert statuses == [valid]*4, (value,statuses)
        tab.click('#previewPart')
        js('()=>{screening.playing=false;screenSeek(screening.range.end-1)}')
        wait('!screening.wait && !screening.seek')
        assert tab.is_visible('#screenHint') != valid, value
        tab.keyboard.press('Escape')
        wait('!screening')
    assert not errors,errors
    print('PASS',entry,'range, edit, retime, fullscreen, 2 cuts, replay, clocks',clocks,'30 ms')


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
