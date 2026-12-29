"""Fail before pixel decoding for oversize or mismatched embedded images."""
import json
import subprocess
from base64 import b64encode

from playwright.sync_api import sync_playwright
from browser_env import address,launch


def make_image(size,fmt,lossless=False):
    raw=subprocess.check_output(['ffmpeg','-v','error','-f','lavfi','-i','color=blue:s='+size,
        '-frames:v','1','-threads','1','-c:v','png' if fmt=='png' else 'libwebp',
        *(['-lossless','1'] if lossless else []),'-f','image2pipe','-'])
    return 'data:image/'+fmt+';base64,'+b64encode(raw).decode()


def check(tab,entry,images):
    tab.goto(address(entry))
    tab.on('dialog',lambda d:d.accept())
    tab.click('#demo')
    tab.fill('#review','unsaved')
    tab.evaluate("""() => {
      const read=decode, change=$('project').onchange
      window.previous=tracks
      decode=url=>{calls++;return read(url)}
      $('project').onchange=()=>{window.jobDone=change()}
    }""")
    def load(data):
        payload=json.dumps(data).encode()
        tab.evaluate("window.calls=0;window.start=performance.now();$('toast').hidden=true")
        tab.set_input_files('#project',dict(name='input.json',mimeType='application/json',buffer=payload))
        tab.evaluate('jobDone')
        return tab.evaluate("""[calls, Math.round(performance.now()-start),
            $('toast').hidden?'':$('toast').textContent,previous===tracks && dirty && $('review').value==='unsaved']""")
    large_png,large_webp,board,cover,cards=images
    base={'format':'b50-overlay-v1','cards':cards,'replay':{'items':[{'src':board}]*12},
          'tracks':[{'pages':[{'text':'saved'}],'cover':cover} for _ in range(50)]}
    failures=[]
    for case,label in [('card','成绩卡'),('history','第 12 张'),('art','B50'),('background','外观')]:
        data=json.loads(json.dumps(base))
        if case=='card':
            data['cards']=large_png
        if case=='history':
            data['replay']['items'][-1]['src']=large_webp
        if case=='art':
            data['tracks'][-1]['cover']=large_webp
        if case=='background':
            data['look']={'palette':0,'opacity':75,'Bg':large_png}
        result=load(data)
        print(entry,case,'[decodes, ms, error, preserved]',result)
        if result[0] or label not in result[2] or not result[3]:
            failures.append(case)
    print('valid PNG, VP8, VP8L',load(base))
    assert tab.evaluate("!!atlas && replay.items.length===12 && tracks.every(t=>jackets.has(t))")
    with tab.expect_download() as saved:
        tab.click('#save')
    restored=json.loads(saved.value.path().read_bytes())
    assert restored['replay']['items'][-1]['src']==board and restored['tracks'][-1]['cover']==cover
    return failures


if __name__=='__main__':
    images=[make_image('6144x4096','png'),make_image('3840x2160','webp'),
            make_image('1700x1000','webp'),make_image('768x768','webp',True),
            make_image('1700x1000','png')]
    with sync_playwright() as driver:
        browser=launch(driver)
        failures=[]
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            tab=browser.new_page()
            tab.on('pageerror',lambda err:failures.append(str(err)))
            failures.extend(check(tab,entry,images))
            tab.close()
        browser.close()
        assert not failures,failures
