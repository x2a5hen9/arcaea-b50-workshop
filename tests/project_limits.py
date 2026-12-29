"""Open the 50 x 20 page boundary and exercise damaged projects via file input."""
import json
from time import monotonic

from playwright.sync_api import sync_playwright
from browser_env import address, launch


def check(tab):
    tab.on('dialog',lambda dialog:dialog.accept())
    tab.on('pageerror',lambda err:print('Page error:',err))
    # Await the actual file picker handler, including any asynchronous decodes.
    tab.evaluate("""() => {
      const change=$('project').onchange
      $('project').onchange=()=>{ window.loaded=change();return loaded }
    }""")
    def load(data):
        payload=json.dumps(data,ensure_ascii=False).encode()
        start=monotonic()
        tab.evaluate("$('toast').hidden=true")
        tab.set_input_files('#project',dict(name='fixture.json',mimeType='application/json',buffer=payload))
        tab.evaluate("loaded")
        return round((monotonic()-start)*1000)
    minimal={'format':'b50-overlay-v1','tracks':[{'pages':[{'text':'keep'}]} for _ in range(50)]}
    invalid = [
        ('cards', {'cards':False}, '成绩卡'),
        ('meta type', {'meta':False}, 'B37'),
        ('bad numeric field', {'meta':{'score':-1}},'B37'),
        ('long page', {'pages':[{'text':'ok'},{'text':'x'*3001}]},'B37 第 2 页'),
        ('bad time', {'pages':[{'text':'ok'},{'text':'','start':-1}]},'B37 第 2 页'),
        ('missing show name', {'show':False}, 'B37'),
        ('show duration', {'show':{'name':'test.mp4','end':61}}, 'B37'),
        ('ending object', {'ending':[]}, '片尾'),
        ('cue collection', {'ending':{'cues':'corrupt'}}, '音乐'),
        ('bad ending', {'ending':{'cues':{'ending':0}}}, '片尾音乐'),
        ('bad fade', {'ending':{'cues':{'replay':{'name':'test.wav','rise':-1}}}}, '回溯音乐'),
        ('intro duration', {'ending':{'cues':{'intro':{'name':'test.wav','end':61}}}}, '片头音乐'),
        ('bad cover', {'cover':'bad'}, 'B37'),
    ]
    failures=[]
    for label, change, location in invalid:
        load(minimal)
        tab.fill('#review','unsaved')
        tab.evaluate('window.previous=tracks')
        damaged=json.loads(json.dumps(minimal))
        if 'cards' in change or 'ending' in change:
            damaged.update(change)
        else:
            damaged['tracks'][36].update(change)
        load(damaged)
        intact=tab.evaluate("previous===tracks && dirty && track().pages[0].text==='unsaved'")
        note=tab.inner_text('#toast') if tab.is_visible('#toast') else ''
        print(label,'intact',intact,'feedback',note)
        if not intact or location not in note:
            failures.append(label)
    # Old projects stored only the ending file name. Never import a draft's local handles.
    load({**minimal,'ending':{'audio':'old.wav'},'localCues':{'ending':'private'}})
    with tab.expect_download() as downloaded:
        tab.click('#save')
    old=json.loads(downloaded.value.path().read_text('utf8'))
    assert old['ending']['cues']['ending']['name']=='old.wav' and 'localCues' not in old
    print('legacy ending restored without draft handles')
    huge={**minimal,'rank':50,'pg':19,'tracks':[{'pages':[{'text':'测'*1800}]*20}]*50}
    ms=load(huge)
    assert tab.input_value('#review')=='测'*1800 and tab.is_disabled('#add')
    tab.fill('#review','last')
    start=monotonic()
    with tab.expect_download() as downloaded:
        tab.click('#save')
    result=json.loads(downloaded.value.path().read_text('utf8'))
    assert result['tracks'][49]['pages'][19]['text']=='last'
    assert sum(len(t['pages']) for t in result['tracks'])==1000
    print('1000 pages, import ms',ms,'save + readback ms',round((monotonic()-start)*1000))
    return failures


if __name__=='__main__':
    with sync_playwright() as driver:
        browser=launch(driver)
        failed=[]
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            print(entry)
            tab=browser.new_page()
            tab.goto(address(entry))
            failed.extend(check(tab))
            tab.close()
        browser.close()
        assert not failed,failed
