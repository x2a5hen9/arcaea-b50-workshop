"""Fail a real preview frame after playback starts, then retry without leaving the modal."""
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from browser_env import address,launch
from screening import media


def check(tab,entry,folder):
    errors=[]
    tab.on('pageerror',lambda error:errors.append(str(error)))
    js, wait=tab.evaluate,tab.wait_for_function
    tab.goto(address(entry))
    tab.click('#demo')
    tab.set_input_files('#media',folder/'B50.mp4')
    wait('video.readyState>=2')
    tab.fill('#clipIn','1')
    tab.fill('#clipOut','6')
    js('window.initial=JSON.stringify(projectData())')
    tab.click('#previewPart')
    wait('screening?.last>=4 && !screening.wait')
    js("""()=>{
      const ctx=screening.ctx, draw=ctx.drawImage.bind(ctx)
      window.oldVideo=screening.pool.get(screening.item.picture).el
      window.failedAt=null
      ctx.drawImage=(source,...args)=>{
        if(source===oldVideo){
          delete ctx.drawImage
          window.failedAt=screening.frame
          throw new DOMException('test decoder lost the image','InvalidStateError')
        }
        draw(source,...args)
      }
    }""")
    wait('failedAt!==null')
    tab.wait_for_timeout(200)
    state=js("[screening.playing,oldVideo.paused,oldVideo.hasAttribute('src'),screening.pool.size,$('screenHint').textContent]")
    print(entry,'[playing, paused, src held, pool, hint]',state,'page errors',errors)
    if state[:4]!=[False,True,False,0] or '重试' not in state[4]:
        return False
    tab.click('#filmPlay')
    wait('screening.last>failedAt+3 && !screening.wait && screening.playing')
    assert not tab.is_visible('#screenHint')
    assert js("""()=>{
      const ctx=screening.ctx
      // The failed draw happened inside an aperture clip. Other pixels must
      // still be writable after retry.
      ctx.fillStyle='#00ff00';ctx.fillRect(0,0,2,2)
      return ctx.getImageData(0,0,1,1).data[1]===255
    }""")
    tab.keyboard.press('Escape')
    wait('!screening')
    assert js('initial===JSON.stringify(projectData()) && !busy && video.paused')
    print(entry,'retry, canvas state, project unchanged OK')
    return not errors


if __name__=='__main__':
    with TemporaryDirectory() as tmp,sync_playwright() as driver:
        folder=Path(tmp)
        media(folder)
        browser=launch(driver)
        results=[]
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            tab=browser.new_page()
            tab.set_default_timeout(7000)
            results.append(check(tab,entry,folder))
            tab.close()
        browser.close()
        assert all(results),results
