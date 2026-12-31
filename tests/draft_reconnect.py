"""A closed or temporarily unavailable IndexedDB must not disable later edits."""
from playwright.sync_api import sync_playwright
from browser_env import address, launch


def check(browser, entry, mode):
    tab = browser.new_page()
    errors = []
    tab.on('pageerror', lambda e: errors.append(str(e)))
    tab.on('dialog', lambda d: d.accept())
    tab.set_default_timeout(6000)
    tab.add_init_script("""{
      const open = IDBFactory.prototype.open
      window.calls = 0
      IDBFactory.prototype.open = function(...args) {
        calls++
        if (location.hash === '#offline' && calls === 1)
          throw new DOMException('temporarily unavailable','UnknownError')
        return open.apply(this,args)
      }
    }""")
    tab.goto(address(entry) + '#' + mode)
    tab.click('#demo')
    if mode == 'closed':
        tab.fill('#review', 'first')
        tab.evaluate('flushDraft()')
        tab.evaluate('draftConnection.close()')
    tab.fill('#review', 'latest')
    # Concurrent requests to reconnect must share a single open. Queue writes
    # before the list read, even when there is no current connection.
    result = tab.evaluate("""async()=>{
      const saving=flushDraft()
      const listed=shelf('list').then(x=>x.rows.length,()=>-1)
      await saving
      return [await listed,draftRetry,calls]
    }""")
    tab.evaluate("history.replaceState(null,null,location.pathname)")
    tab.reload()
    tab.wait_for_function('document.readyState==="complete"')
    tab.evaluate("refreshShelf().catch(()=>{})")
    value = None
    if tab.is_visible('#restoreDraft'):
        tab.click('#restoreDraft')
        tab.wait_for_function("!shelfPending && !document.body.classList.contains('home')")
        value = tab.input_value('#review')
    print(entry, mode, '[rows, retry pending, opens]', result, 'restored', value, errors)
    tab.close()
    return result == [1, False, 2] and value == 'latest' and not errors


if __name__ == '__main__':
    with sync_playwright() as driver:
        browser = launch(driver)
        checks = [check(browser, entry, mode)
                  for entry in ('src/index.html', 'dist/B50模板工坊.html')
                  for mode in ('closed', 'offline')]
        browser.close()
        assert all(checks), checks
