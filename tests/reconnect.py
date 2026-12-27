"""No external requests or user files. Exercise directory handles in a temporary browser origin."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from browser_env import launch

ROOT = Path(__file__).resolve().parents[1]


def check(page):
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.on('dialog', lambda dialog: dialog.accept())
    page.set_default_timeout(8000)
    # file: does not expose OPFS. Serve the actual offline build in-memory.
    page.route('http://localhost/**', lambda route: route.fulfill(
        path=ROOT / 'dist/B50模板工坊.html', content_type='text/html'))
    page.goto('http://localhost/workshop.html')
    # Small-image fallback never displaces an already confident built-in result.
    assert page.evaluate("""()=>{
      const small=prototypes.smallTitle.find(([name])=>name==='cyanine')[1]
      const builtIn=prototypes.title.find(([name])=>name.startsWith("DA'AT"))[1]
      return readTitle(small,nearest(small,prototypes.title),[])==='cyanine' &&
        readTitle(small,['Known',0.12,2.5],[])==='Known' &&
        readTitle(builtIn,nearest(builtIn,prototypes.title),[]).endsWith('of Souls-')
    }""")
    page.click('#demo')
    page.evaluate("""async () => {
      const root=await navigator.storage.getDirectory()
      const dir=await root.getDirectoryHandle('video-fixture',{create:true})
      const nested=await dir.getDirectoryHandle('set',{create:true})
      for (const [d,name] of [[dir,'B50.mp4'],[nested,'B49.mp4'],[dir,'ignore.txt']]) {
        const f=await d.getFileHandle(name,{create:true})
        const w=await f.createWritable()
        await w.write('test'); await w.close()
      }
      // Real handles and IndexedDB. Only the picker and video decoding are stubbed.
      window.showDirectoryPicker=async()=>dir
      applyRatios=async()=>{}
      atlas=document.createElement('canvas')
      atlas.width=1700;atlas.height=1000
      const ctx=atlas.getContext('2d')
      ctx.fillStyle='#ddd';ctx.fillRect(0,0,1700,1000)
      ctx.fillStyle='#161619';ctx.font='16px sans-serif'
      ctx.fillText('Fixture song',110,21)
    }""")
    page.click('#multi')
    page.click('#chooseFolder')
    page.wait_for_function('movies.size===2')
    assert page.evaluate("movies.get(49).webkitRelativePath==='video-fixture/set/B49.mp4'")
    assert page.evaluate("libraryPool.size===2 && $('reconnect').hidden")
    page.wait_for_function("async()=>!!(await accessDraft('get',null,folderKey))")
    page.keyboard.press('Escape')
    # One learned name survives a reload. Reverting another restores the former name.
    assert page.evaluate("""()=>{
      rememberTitles(new Map([[1,{name:'One'}],[2,{name:'Blank'}]]))
      tracks[0].meta.name='One'
      const undo=rememberTitles(new Map([[1,{name:'Two'}]]))
      if(recognize(atlas,localTitles())[0].name!=='Two') return false
      undo()
      return localTitles().length===1 && recognize(atlas,localTitles())[0].name==='One'
    }""")
    project = page.evaluate('projectData()')
    assert 'video-fixture' not in str(project)
    page.evaluate('data=>openProject(data)', project)
    assert page.evaluate('movies.size===2')
    page.reload()
    page.evaluate('() => {applyRatios=async()=>{}}')
    page.evaluate('data=>openProject(data)', {**project, 'cards': None})
    assert page.evaluate('!movies.size && !libraryPool.size')
    page.evaluate('data=>openProject(data)', project)
    assert page.evaluate("movies.size===2 && recognize(atlas,localTitles())[0].name==='One'")
    assert page.evaluate("movies.get(50).name==='B50.mp4' && $('reconnect').hidden")
    print('OK: persistent folder, nested files, same-board matching, local correction and undo')
    page.reload()
    page.evaluate("""() => {
      applyRatios=async()=>{}
      FileSystemHandle.prototype.queryPermission=async()=>'prompt'
      window.requests=0
      FileSystemHandle.prototype.requestPermission=async()=>++requests===1?'denied':'granted'
    }""")
    page.evaluate('data=>openProject(data)', project)
    assert page.evaluate("!movies.size && !requests && !$('reconnect').hidden")
    page.click('#multi')
    page.click('#reconnect')
    assert page.evaluate('!movies.size && requests===1')
    page.click('#reconnect')
    page.wait_for_function("movies.size===2 && $('reconnect').hidden")
    page.click('#clearPool')
    assert not page.evaluate("accessDraft('get',null,folderKey)")
    assert page.evaluate("!movies.size && !libraryPool.size")
    # A late scan must not replace a newer manual selection.
    assert page.evaluate("""async () => {
      const old=await (await navigator.storage.getDirectory()).getDirectoryHandle('video-fixture')
      const pending=useFolder(old,folderRevision)
      await ingest([new File(['new'],'B47.mp4')])
      await pending
      return libraryPool.size===1 && movies.get(47)?.name==='B47.mp4'
    }""")
    page.evaluate("() => { window.showDirectoryPicker=undefined }")
    with page.expect_file_chooser():
        page.click('#chooseFolder')
    assert not errors, errors
    print('OK: permission prompt, denial, reconnect, clear and legacy picker')


if __name__ == '__main__':
    with sync_playwright() as driver:
        browser = launch(driver)
        check(browser.new_page())
        browser.close()
