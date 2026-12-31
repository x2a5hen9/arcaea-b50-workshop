"""Open a 50 × 20 page project. Track actual DOM insertions, independent of timing."""
import json
from playwright.sync_api import sync_playwright
from browser_env import address,launch


def check(tab,entry):
    tab.goto(address(entry))
    tab.context.set_offline(True)
    data={'format':'b50-overlay-v1','rank':50,'tracks':[
        {'meta':{'name':f'Case {r}'},'pages':[
            {'text':f'Test {r}-{j}','start':j*2,'end':j*2+2} for j in range(20)
        ]} for r in range(1,51)
    ]}
    tab.set_input_files('#project',dict(name='large.json',mimeType='application/json',
                        buffer=json.dumps(data).encode()))
    js=tab.evaluate
    tab.wait_for_function('tracks[49].pages.length===20 && !dirty')
    js("""()=>{
        window.initial=JSON.stringify(projectData())
        window.added=0
        const obs=new MutationObserver(events=>{
          for(const e of events) added+=e.addedNodes.length
        })
        for(const el of $('screening').querySelectorAll('select')) obs.observe(el,{childList:true})
    }""")
    tab.click('#previewPart')
    tab.click('#filmPlay')
    tab.select_option('#sceneTo','999')
    js("()=>{$('filmSeek').value=119999;$('filmSeek').dispatchEvent(new Event('input'))}")
    tab.wait_for_function('screening.last===119999')
    elapsed=js("""()=>{
      const t=performance.now()
      for(let i=0;i<5;i++){
        $('screenMode').click()
        if($('sceneList').options.length!==1000) throw Error('missing film list')
        $('screenMode').click()
        if($('sceneFrom').value!=='999' || $('sceneTo').value!=='999') throw Error('lost selection')
      }
      return Math.round(performance.now()-t)
    }""")
    tab.click('#screenMode')
    tab.select_option('#sceneList','0')
    tab.wait_for_function('screening.last===0 && screening.item.clip.r===50')
    tab.keyboard.press('Escape')
    tab.wait_for_function('!screening')
    counts=js("[added,$('sceneList').length+$('sceneFrom').length+$('sceneTo').length]")
    assert js("Array.from($('filmRate').options,o=>o.value)")==['0.5','1','1.5','2']
    print(entry,'5 round trips ms',elapsed,'[inserted, retained]',counts)
    assert js('!dirty && initial===JSON.stringify(projectData())')
    return counts==[3000,0]


if __name__=='__main__':
    with sync_playwright() as driver:
        browser=launch(driver)
        results=[]
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            tab=browser.new_page()
            tab.set_default_timeout(10000)
            results.append(check(tab,entry))
            tab.close()
        browser.close()
        assert all(results),results
