"""Use the offline Help action and exercise blocked clipboard access."""
from playwright.sync_api import sync_playwright
from browser_env import address, launch

with sync_playwright() as driver:
    browser = launch(driver)
    tab = browser.new_page()
    for entry in ('src/index.html', 'dist/B50模板工坊.html'):
        tab.goto(address(entry))
        tab.context.set_offline(True)
        tab.click('#helpBtn')
        value = tab.input_value('#buildId')
        print(entry,value)
        if entry.startswith('src'):
            assert tab.is_hidden('#copyBuild') and value=='开发页'
        else:
            assert len(value.split()[1])==64
            tab.evaluate("""()=>Object.defineProperty(navigator,'clipboard',{value:{
                writeText:async text=>{window.copied=text}
            }})""")
            tab.click('#copyBuild')
            assert tab.evaluate('copied')==value
            tab.evaluate("()=>{navigator.clipboard.writeText=async()=>{throw Error('denied')}}")
            tab.click('#copyBuild')
            assert tab.evaluate("""()=>{const el=$('buildId');return document.activeElement===el &&
                el.selectionStart===0 && el.selectionEnd===el.value.length}""")
            print('PASS offline copy and manual selection when blocked')
        tab.context.set_offline(False)
    browser.close()
