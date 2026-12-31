"""Count media opened across repeated short loops and check release after exit."""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
from browser_env import address,launch
from screening import media


def check(tab,entry,folder):
    errors=[]
    tab.on('pageerror',lambda e:errors.append(str(e)))
    js,wait=tab.evaluate,tab.wait_for_function
    tab.goto(address(entry))
    tab.click('#demo')
    tab.set_input_files('#movies',[folder/'B50.mp4',folder/'B40.mp4'])
    wait('!busy && movies.size===2 && video.readyState>=2')
    for r in (40,50):
        tab.click(f'#nav [data-r="{r}"]')
        tab.fill('#clipIn','2')
        tab.fill('#clipOut','2.5')
    wait('video.readyState>=2')
    tab.click('#previewPart')
    tab.select_option('#sceneTo','1')
    for selector,value in [('#rangeIn','0.2'),('#rangeOut','0.8')]:
        tab.fill(selector,value)
        tab.press(selector,'Enter')
    wait('screening.last===47 && !screening.wait')
    js("""()=>{
      window.log={created:0,peak:0,first:0,second:0,out:0,playing:0}
      const create=URL.createObjectURL,draw=drawScreen
      window.elements=new Set()
      URL.createObjectURL=f=>{log.created++;return create(f)}
      drawScreen=(s,...args)=>{
        draw(s,...args)
        const active=Array.from(s.pool.values(),e=>e.el)
        active.forEach(el=>elements.add(el))
        log.peak=Math.max(log.peak,s.pool.size)
        if(s.frame<12 || s.frame>=48) log.out++
        if(s.frame===12) log.first++
        if(s.frame>=30) log.second++
        log.playing=Math.max(log.playing,active.filter(el=>!el.paused).length)
      }
    }""")
    tab.click('#rangeLoop')
    wait('log.first>=6',timeout=13000)
    tab.click('#rangeLoop')
    wait('!screening.playing && screening.last===47')
    tab.keyboard.press('Escape')
    wait('!screening')
    counts=js('window.log')
    print(entry,counts)
    assert js("Array.from(elements).every(el=>el.paused && !el.hasAttribute('src'))")
    assert counts['second']>=6 and not counts['out'] and counts['peak']<=2 and counts['playing']<=1
    assert not errors,errors
    return counts['created']<=2


if __name__=='__main__':
    with TemporaryDirectory() as tmp,sync_playwright() as driver:
        folder=Path(tmp)
        media(folder)
        browser=launch(driver)
        results=[]
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            tab=browser.new_page()
            tab.set_default_timeout(8000)
            results.append(check(tab,entry,folder))
            tab.close()
        browser.close()
        assert all(results),results
