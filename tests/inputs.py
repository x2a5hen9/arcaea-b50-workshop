"""Project format, delayed file reads and manual file selection in the actual editor."""
import json
import subprocess
from playwright.sync_api import sync_playwright
from browser_env import address, launch



def choose(page, data, name='project.json'):
    page.set_input_files('#project',dict(name=name,mimeType='application/json',
                                         buffer=('\ufeff'+json.dumps(data)).encode()))


def check(page):
    errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.on('dialog',lambda dialog:dialog.accept())
    page.click('#demo')
    page.evaluate("""async () => {
      const c=document.createElement('canvas')
      c.width=1920;c.height=1750
      const blob=await new Promise(resolve=>c.toBlob(resolve))
      await importBoard(new File([blob],'board.png',{type:'image/png'}))
    }""")
    legacy={'version':1,'songs':[{'rank':r,'rating':3,'pages':[{'text':'旧版'+str(r),'start':0,'end':.2}]}
                                  for r in range(1,51)]}
    choose(page,legacy)
    page.wait_for_function("track().pages[0].text==='旧版50' && dirty && !!atlas")
    with page.expect_download() as saved:
        page.click('#save')
    data=json.loads(saved.value.path().read_text('utf8'))
    assert data['cards'] and data['tracks'][0]['pages'][0]['text']=='旧版1'
    assert data['tracks'][49]['rating']==3
    print('Legacy import and v1 save OK')
    minimal={'format':'b50-overlay-v1','tracks':[{'pages':[{'text':'原稿'}]} for _ in range(50)]}
    choose(page,minimal)
    page.wait_for_function("track().pages[0].text==='原稿' && !atlas && !dirty")
    page.fill('#review','在编辑')
    page.evaluate('window.before=tracks')
    cases=[
      {'tracks':[]},{'tracks':[None]*50},{'tracks':[{'pages':[]}]*50},
      {'tracks':[{'pages':[None]}]*50},{'tracks':[{'pages':[{'text':''}]*21}]*50},
      {'tracks':[{'pages':[{'text':'X'*3001}]}]*50},
      {'tracks':[{'meta':{'constant':21},'pages':[{'text':''}]}]*50},
      {'tracks':[{'cover':'bad','pages':[{'text':''}]}]*50},
      {'look':{'opacity':101,'palette':0}},{'cards':'bad'},
      {'player':[]},{'format':'b50-look-v1'}]
    for change in cases:
        page.evaluate("$('toast').hidden=true")
        choose(page,{**minimal,**change})
        page.wait_for_selector('#toast')
        assert page.evaluate("before===tracks && dirty && track().pages[0].text==='在编辑'")
    print('Malformed input retained edits:',len(cases))
    # Hold the first read until after the second project has finished loading.
    page.evaluate("""() => {
      const read=File.prototype.text
      File.prototype.text=async function(){
        if(this.name==='slow.json') await new Promise(resolve=>window.resumeRead=resolve)
        return read.call(this)
      }
      const onChange=$('project').onchange
      $('project').onchange=function(){
        const slow=this.files[0].name==='slow.json'
        const task=onChange.call(this)
        if(slow) window.firstRead=task
        return task
      }
    }""")
    choose(page,data,'slow.json')
    page.wait_for_function('!!window.resumeRead')
    choose(page,minimal,'latest.json')
    page.wait_for_function("track().pages[0].text==='原稿' && !dirty")
    page.evaluate('resumeRead(); firstRead')
    assert page.input_value('#review')=='原稿','older read overwrote later file'
    print('Out-of-order reads OK')
    # An invalid preset must never change the object later serialized to JSON.
    preset={'format':'b50-look-v1','look':{'palette':2,'opacity':65}}
    page.evaluate("window.oldLook=look;$('toast').hidden=true")
    page.set_input_files('#lookJson',dict(name='bad.json',mimeType='application/json',
                                         buffer=json.dumps({**preset,'player':{'toString':None}}).encode()))
    page.wait_for_selector('#toast')
    assert page.evaluate("oldLook===look && !dirty"),'malformed preset replaced look'
    page.set_input_files('#lookJson',dict(name='preset.json',mimeType='application/json',
                                         buffer=('\ufeff'+json.dumps(preset)).encode()))
    page.wait_for_function('look.palette===2 && dirty')
    page.evaluate("""() => {
      window.resumeRead=null
      const change=$('lookJson').onchange
      $('lookJson').onchange=()=>{window.lookRead=change();return lookRead}
    }""")
    page.set_input_files('#lookJson',dict(name='slow.json',mimeType='application/json',
                                         buffer=json.dumps(preset).encode()))
    page.wait_for_function('!!window.resumeRead')
    choose(page,minimal,'other.json')
    page.wait_for_function("look.palette===-1 && !dirty")
    page.evaluate('resumeRead(); lookRead')
    assert page.evaluate("look.palette===-1 && !dirty"),'stale preset changed a new project'
    # Completing a preset must not cancel a jacket import on the same board.
    page.evaluate('''async () => {
      const c=document.createElement('canvas')
      c.width=c.height=256
      const blob=await new Promise(resolve=>c.toBlob(resolve))
      const original=decode
      decode=async url=>{
        decode=original
        await new Promise(resolve=>window.finishCover=resolve)
        return original(url)
      }
      window.artTask=changeArt(new File([blob],'square.png',{type:'image/png'}))
    }''')
    page.set_input_files('#lookJson',dict(name='palette.json',mimeType='application/json',
                                         buffer=json.dumps(preset).encode()))
    page.wait_for_function('look.palette===2')
    assert page.is_disabled('#save')
    page.evaluate('finishCover();artTask')
    assert page.evaluate('!!track().cover && jackets.has(track())')
    assert page.is_enabled('#save')
    print('Preset validation, BOM, delayed preset and pending cover OK')
    page.click('#multi')
    page.fill('#songName','Alpha')
    page.click('#applyMeta')
    media=subprocess.check_output(['ffmpeg','-v','error','-f','lavfi','-i','color=blue:s=160x90:d=0.2',
                                   '-c:v','libx264','-movflags','frag_keyframe+empty_moov','-f','mp4','-'])
    page.set_input_files('#singleFile',dict(name='Alpha.mp4',mimeType='video/mp4',buffer=media))
    page.wait_for_function('pins.has(50)')
    page.set_input_files('#singleFile',dict(name='empty.mp4',mimeType='video/mp4',buffer=b''))
    assert page.evaluate("movies.get(50)?.name==='Alpha.mp4'"),'empty replacement dropped previous file'
    page.evaluate("ingest([new File([], 'B50.mp4')],true)")
    assert page.evaluate("movies.get(50)?.name==='Alpha.mp4'"),'empty folder replaced previous pool'
    page.fill('#songName','Beta')
    page.click('#applyMeta')
    assert page.evaluate("!pins.has(50) && !movies.has(50)"),'changed song retained previous manual selection'
    print('Incomplete metadata correction OK')
    assert not errors,errors


if __name__=='__main__':
    with sync_playwright() as driver:
        browser = launch(driver)
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            tab=browser.new_page()
            tab.set_default_timeout(6000)
            print(entry)
            tab.goto(address(entry))
            check(tab)
            tab.close()
        browser.close()
