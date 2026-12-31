"""Open the real home page with intact project bodies and a damaged/missing index."""
from playwright.sync_api import sync_playwright
from browser_env import address, launch


def check(browser, entry, kind):
    page=browser.new_page()
    page.set_default_timeout(4500)
    errors=[]
    page.on('pageerror',lambda err:errors.append(str(err)))
    page.goto(address(entry))
    page.click('#demo')
    page.fill('#review','original')
    page.evaluate("""async kind=>{
      await flushDraft()
      const db=await draftDB
      const tx=db.transaction('drafts','readwrite'), s=tx.objectStore('drafts')
      const data=projectData()
      function add(id,key=['project',draftKey,id]){
        const project=structuredClone(data)
        project.player=id
        project.tracks[49].pages[0].text=id
        s.put(project,key)
      }
      add('A')
      add('B')
      add('legacy',draftKey)
      add('foreign',['project',draftKey+'-other','foreign'])
      s.put({tracks:[null]},['project',draftKey,'broken'])
      if(kind==='pending'){
        s.put(null,['edit',draftKey,'B'])
        s.put({id:'other',name:'bad'},['edit',draftKey,'A'])
        s.put({id:'ghost',name:'no file',when:123},['edit',draftKey,'ghost'])
      }
      const row={id:'A',rank:50,count:0,when:1,name:'custom'}
      if(kind==='fields'){
        row.count={toString:null}
        row.rank=500
        s.put({id:'B',name:'B',when:{valueOf:null,toString:null},count:-1,rank:0},
          ['edit',draftKey,'B'])
      }
      if(kind!=='lost'){
        const rows=kind==='partial'?[row]:[null,row,row,{...row,id:'gone'}]
        s.put({rows,last:'gone'},'recent:'+draftKey)
      }else s.delete('recent:'+draftKey)
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=reject})
    }""",kind)
    page.on('dialog',lambda d:d.accept())
    page.reload()
    page.evaluate("draftDB")
    state=page.evaluate("""async()=>{
      try {
        const {rows,last}=await shelf('list')
        return [rows.map(r=>r.id===currentDraft?'current':r.name), !!rows.find(r=>r.id===last),
          rows.every(r=>Number.isFinite(r.when) && r.rank===50 && r.count===0)]
      } catch {return 'blocked'}
    }""")
    visible=page.locator('.openRecent').count()
    print(entry,kind,'[names, active, metadata]',state,'rendered rows',visible,'page errors',errors)
    assert visible==4
    assert isinstance(state,list) and len(state[0])==4 and state[1] and state[2]
    assert ('A' if kind=='lost' else 'custom') in state[0]
    page.click('#restoreDraft')
    page.wait_for_function('!shelfPending && !document.body.classList.contains("home")')
    assert page.input_value('#review')=='original'
    page.click('#recent')
    page.get_by_text('B',exact=True).click()
    page.wait_for_function('!shelfPending')
    assert page.input_value('#review')=='B'
    page.click('#recent')
    page.locator('.openRecent span').filter(has_text='上次编辑').click()
    page.wait_for_function('!shelfPending')
    assert page.input_value('#review')=='legacy'
    assert page.evaluate("""async()=>{
      const db=await draftDB
      const store=db.transaction('drafts').objectStore('drafts')
      const req=store.get(['project',draftKey,'broken'])
      return new Promise(resolve=>req.onsuccess=()=>resolve(req.result.tracks[0]===null))
    }""")
    assert not errors,errors
    page.close()


if __name__=='__main__':
    with sync_playwright() as driver:
        browser=launch(driver)
        failed=[]
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            for kind in ['lost','partial','malformed','pending','fields']:
                try:
                    check(browser,entry,kind)
                except AssertionError as e:
                    failed.append((entry,kind,str(e)))
        browser.close()
        assert not failed,failed
