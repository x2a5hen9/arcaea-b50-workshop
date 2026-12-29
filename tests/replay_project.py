"""Synthetic 50 x 20 project with 60 distinct historical boards, through the JSON input."""
import json
from playwright.sync_api import sync_playwright
from browser_env import address, launch


def check(tab):
    errors=[]
    tab.on('pageerror',lambda error:errors.append(str(error)))
    tab.on('dialog',lambda d:d.accept())
    tab.set_default_timeout(30000)
    tab.click('#demo')
    # Generate local cards without using any user images.
    tab.evaluate("""() => {
      const c=document.createElement('canvas')
      c.width=1700;c.height=1000
      const g=c.getContext('2d')
      const items=[]
      for(let n=0;n<60;n++){
        g.clearRect(0,0,c.width,c.height)
        for(let i=0;i<50;i++){
          g.fillStyle='hsl('+((i*7+n)%360)+',65%,45%)'
          g.fillRect(i%5*340,Math.floor(i/5)*100,100,100)
        }
        items.push({src:c.toDataURL('image/webp',.75),stamp:{ptt:'12.'+String(n).padStart(3,'0')}})
      }
      const data=projectData()
      data.tracks=data.tracks.map((row,i)=>({...row,pages:Array.from({length:20},(_,j)=>({
        text:'synthetic-'+i+'-'+j,start:j,end:j+1
      }))}))
      data.cards=c.toDataURL()
      data.replay={enabled:true,speed:1.5,items}
      data.ending.enabled=true
      window.fixture=data
      window.openFixture=async data=>{
        const f=new File([JSON.stringify(data)],'sample.json',{type:'application/json'})
        const dt=new DataTransfer()
        dt.items.add(f)
        $('project').files=dt.files
        const start=performance.now()
        await $('project').onchange()
        return Math.round(performance.now()-start)
      }
      const read=decode, create=document.createElement.bind(document)
      window.decodes=window.temporary=0
      decode=async url=>{decodes++;return read(url)}
      document.createElement=(tag,...args)=>{
        if(tag==='canvas')temporary++
        return create(tag,...args)
      }
    }""")
    elapsed=tab.evaluate('openFixture(fixture)')
    print('60 boards + 1000 pages: import ms',elapsed, 'decodes and canvases',tab.evaluate('[decodes,temporary]'))
    assert tab.evaluate("hasReplay() && endingPlan(ending).pages[0].steps.length===61")
    assert tab.evaluate("replay.items[59].stamp.ptt==='12.059' && replay.items[0].prints[0].art[1]!==replay.items[59].prints[0].art[1]")
    assert tab.evaluate("temporary<=2")
    assert tab.evaluate("""async () => {
      const scratch=replayScanner()
      scratch.fillStyle='red';scratch.fillRect(0,0,1700,1000)
      const item=await replayItem(fixture.replay.items[0].src,{},scratch)
      return scratch.getImageData(210,40,1,1).data[3]===0 &&
        JSON.stringify(item.prints)===JSON.stringify(replay.items[0].prints)
    }""")
    with tab.expect_download() as download:
        tab.click('#save')
    saved=json.loads(download.value.path().read_text('utf8'))
    assert len(saved['replay']['items'])==60 and len(saved['tracks'][0]['pages'])==20
    assert tab.evaluate('JSON.stringify(packReplay().items.map(i=>i.src))===JSON.stringify(fixture.replay.items.map(i=>i.src))')
    tab.fill('#review','keep my work')
    tab.evaluate("window.oldTracks=tracks;window.decodes=0")
    elapsed=tab.evaluate("""() => {
      const items=fixture.replay.items.slice()
      items[59]=null
      return openFixture({...fixture,replay:{items}})
    }""")
    bad=tab.evaluate("[decodes,$('toast').textContent]")
    print('Malformed last board: ms',elapsed,'[decodes, error]',bad)
    assert tab.evaluate("oldTracks===tracks && track().pages[0].text==='keep my work'")
    stale=tab.evaluate("""async () => {
      const original=decode
      window.decodes=0
      let release
      decode=async url=>{
        decode=original
        await new Promise(r=>release=r)
        return original(url)
      }
      const pending=openFixture(fixture)
      while(!release) await new Promise(r=>setTimeout(r,1))
      await openFixture({...fixture,player:'newer',cards:null,replay:null})
      release()
      await pending
      return [decodes,$('player').value]
    }""")
    print('Superseded input [decodes, active player]',stale)
    assert not errors,errors
    assert bad[0]==0 and '60' in bad[1] and stale[0]<=2 and stale[1]=='newer'


if __name__=='__main__':
    with sync_playwright() as driver:
        browser=launch(driver)
        failed=[]
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            print(entry)
            tab=browser.new_page()
            tab.goto(address(entry))
            try:
                check(tab)
            except AssertionError as e:
                failed.append(entry)
                print('FAIL',e)
            finally:
                tab.close()
        browser.close()
        assert not failed,failed
