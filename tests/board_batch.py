"""Real decoder, card cropping and date recognition on synthetic 3840 × 3500 boards."""
import hashlib
import json
from playwright.sync_api import sync_playwright
from browser_env import address,launch


def check(tab,entry):
    tab.goto(address(entry))
    tab.on('dialog',lambda d:d.accept())
    # Render synthetic date glyphs using the workshop's own 7x10 reference
    # profiles. Do not replace readStamp, compare or sort in this test.
    result=tab.evaluate("""async()=>{
      const c=document.createElement('canvas'), g=c.getContext('2d')
      c.width=3840;c.height=3500;g.scale(2,2)
      const files=new DataTransfer(), refs=new Map(numberRefs)
      const xs=[45,61,77,93,121,137,165,181,202,218,241,257]
      for(const day of [12,1,9,4,10,2,7,5,3,8,6,11,3]){
        g.clearRect(0,0,1920,1750)
        g.fillStyle='rgb('+day*20+',90,120)'
        for(let i=0;i<50;i++)
          g.fillRect(37+i%5*376.5,440+Math.floor(i/5)*125,30+day*5,100)
        const date='202612'+String(day).padStart(2,'0')+'1730'
        xs.forEach((x,i)=>refs.get(date[i]).forEach((p,n)=>{
          g.fillStyle='rgb('+[p*17,p*17,p*17].join(',')+')'
          g.fillRect(x-7+2*(n%7),1700+2*Math.floor(n/7),2,2)
        }))
        const blob=await new Promise(done=>c.toBlob(done))
        files.items.add(new File([blob],'board-'+day+'.png',{type:'image/png'}))
      }
      const create=document.createElement.bind(document)
      let atlases=0
      document.createElement=(tag,...rest)=>{
        const node=create(tag,...rest)
        if(tag==='canvas'){
          const context=node.getContext
          let counted=false
          node.getContext=function(...args){
            if(!counted && this.width===1700 && this.height===1000){atlases++;counted=true}
            return context.apply(this,args)
          }
        }
        return node
      }
      try {
        $('board').files=files.files
        const t=performance.now()
        await $('board').onchange()
        return [Math.round(performance.now()-t),atlases,replayBoards().map(b=>b.stamp.date),
          $('replayInfo').textContent,$('toast').textContent]
      } finally {document.createElement=create}
    }""")
    print(entry,'[ms, atlas canvases, recognized dates, duplicate, toast]',result)
    assert result[2]==[f'2026-12-{day:02}T17:30' for day in range(1,13)]
    assert '重复 1 张' in result[3]
    tab.keyboard.press('Escape')
    with tab.expect_download() as saved:
        tab.click('#save')
    data=json.loads(saved.value.path().read_bytes())
    assert len(data['replay']['items'])==11
    fingerprint=hashlib.sha256(json.dumps([data['cards'],data['replay']]).encode()).hexdigest()
    print('saved atlas and history SHA256',fingerprint)
    tab.set_input_files('#project',dict(name='backup.json',mimeType='application/json',
                                        buffer=saved.value.path().read_bytes()))
    tab.wait_for_function("""$('status').textContent==='工程已打开。'""")
    assert tab.evaluate('replayBoards().length===12 && hasReplay()')
    assert result[1]<=2,result[1]


if __name__=='__main__':
    with sync_playwright() as driver:
        browser=launch(driver)
        failures=[]
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            tab=browser.new_page()
            tab.on('pageerror',lambda err:failures.append(str(err)))
            try:
                check(tab,entry)
            except AssertionError as error:
                print('FAIL',error)
                failures.append(entry)
            tab.close()
        browser.close()
        assert not failures,failures
