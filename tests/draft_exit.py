"""Close the page during the debounce window. Check the actual next homepage."""
from playwright.sync_api import sync_playwright
from browser_env import address, launch


def check(page):
    page.on('dialog',lambda d:d.accept('named') if d.type=='prompt' else d.accept())
    page.set_default_timeout(9000)
    page.click('#demo')
    page.fill('#review','saved')
    page.evaluate('flushDraft()')
    page.click('#recent')
    page.locator('.recentLine button').filter(has_text='改名').click()
    page.wait_for_function("!shelfPending && $('recentRows').textContent.includes('named')")
    page.keyboard.press('Escape')
    results=[]
    for i in range(4):
        # Count queued writes at the last synchronous point. A delayed IDB
        # callback can be dropped when the old page's event loop goes away.
        page.evaluate("""() => {
          const store=IDBObjectStore.prototype, original=store.put
          let writes=0
          store.put=function(...args){writes++;return original.apply(this,args)}
          window.addEventListener('beforeunload',()=>sessionStorage.setItem('queued',writes))
        }""")
        expected=f'last {i}'
        page.fill('#review',expected)
        page.reload()
        page.click('#restoreDraft')
        page.wait_for_function("!shelfPending && !document.body.classList.contains('home')")
        results.append([expected,page.input_value('#review'),page.evaluate("Number(sessionStorage.queued)")])
    print('[expected, restored, queued before unloading]',results)
    assert page.evaluate("async()=>{const {rows}=await shelf('list');return rows.length===1 && rows[0].name==='named'}")
    assert all(expected==actual and count>=2 for expected,actual,count in results)


def concurrent_projects(tab, entry):
    other=tab.context.new_page()
    other.goto(address(entry))
    other.click('#demo')
    other.fill('#review','separate')
    other.evaluate('flushDraft()')
    tab.fill('#review','named revision')
    tab.evaluate('flushDraft()')
    data=tab.evaluate("""async()=>{
      const {rows,last}=await shelf('list')
      return [rows.length,last===currentDraft,rows[0].name,
        (await shelf('get',rows[1].id)).tracks[49].pages[0].text]
    }""")
    print('cross-tab edits [rows, active, preserved name, second text]',data)
    assert data==[2,True,'named','separate']
    other.close()


def edit_order(tab):
    # Two delayed tab saves can share a rounded system time, or the clock
    # can move back. Continue must select the last committed project.
    tab.click('#demo')
    result=tab.evaluate("""async()=>{
      const clock=Date.now, data=projectData()
      try {
        Date.now=()=>10000
        await shelf('put','first',{...data,player:'early'})
        Date.now=()=>9900
        await shelf('put','second',{...data,player:'late'})
        const before=await shelf('get',null)
        const index=await shelf('list')
        return [before.player,index.last,index.rows.map(row=>row.id)]
      } finally {Date.now=clock}
    }""")
    print('backwards clock [get last, resume ID, recent order]',result)
    assert result==['late','second',['second','first']]


def corrupt_legacy(tab):
    # An old malformed v0.8 body should not prevent new drafts from appearing.
    tab.evaluate("""async()=>{
      const db=await draftDB,tx=db.transaction('drafts','readwrite')
      tx.objectStore('drafts').put({tracks:[null]},draftKey)
      await new Promise(resolve=>tx.oncomplete=resolve)
    }""")
    tab.click('#demo')
    tab.fill('#review','fresh')
    tab.evaluate('flushDraft()')
    state=tab.evaluate("""async()=>{
      try {
        const {rows}=await shelf('list')
        return [rows.length,(await shelf('get',currentDraft)).tracks[49].pages[0].text]
      } catch { return 'blocked' }
    }""")
    print('corrupt legacy + fresh save',state)
    assert state==[1,'fresh']


if __name__=='__main__':
    with sync_playwright() as driver:
        browser=launch(driver)
        failures=[]
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            print(entry)
            tab=browser.new_context().new_page()
            tab.goto(address(entry))
            try:
                check(tab)
                concurrent_projects(tab,entry)
                tab.context.close()
                tab=browser.new_context().new_page()
                tab.goto(address(entry))
                corrupt_legacy(tab)
                tab.context.close()
                tab=browser.new_context().new_page()
                tab.goto(address(entry))
                edit_order(tab)
            except AssertionError:
                failures.append(entry)
            finally:
                tab.context.close()
        browser.close()
        assert not failures,failures
