"""Browser regressions for re-export, local drafts and replacing selected media."""
import csv
import io
import json
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

from playwright.sync_api import sync_playwright
from browser_env import address, launch


def batch(tab):
    tab.click('#export')
    tab.click('#otherExports summary')
    tab.click('#batch')


def download_rows(tab):
    with tab.expect_download(timeout=45000) as event:
        batch(tab)
    with zipfile.ZipFile(event.value.path()) as archive:
        assert archive.testzip() is None
        rows = list(csv.reader(io.StringIO(archive.read('剪辑清单.csv').decode('utf-8-sig'))))
        assert len(rows) == 51 and all(row[3] in archive.namelist() for row in rows[1:])
        return rows[1:]


def preflight(tab):
    tab.evaluate("""() => {
      window.encodes=0
      const encode=encodePage
      encodePage=c=>{encodes++;return encode(c)}
      go(1)
    }""")
    tab.fill('#clipIn', '0.2')
    tab.click('#prev')
    batch(tab)
    tab.wait_for_function("!busy && $('status').textContent.includes('B1 第 1 页')", timeout=45000)
    count = tab.evaluate('encodes')
    print('B1 incomplete, PNGs encoded before error =',count,'rank =',tab.evaluate('rank'))
    assert count == 0 and tab.evaluate('rank===1 && pg===0')
    assert tab.evaluate("document.activeElement.id==='clipOut'")
    tab.fill('#clipOut','0.1')
    batch(tab)
    assert tab.evaluate("!busy && encodes===0 && $('status').textContent.includes('B1 第 1 页')")


def retry(tab):
    tab.fill('#clipIn','0.1')
    tab.fill('#clipOut','0.3')
    rows = download_rows(tab)
    assert rows[0][9:11] == ['0.1','0.3']
    tab.click('#next')
    tab.click('#prev')
    with tab.expect_download():
        tab.click('#save')
    assert tab.evaluate("!$('retry').hidden")
    tab.evaluate("window.previousZip=$('retry').href")
    tab.fill('#clipOut','0.6')
    state = tab.evaluate("""async () => [
      $('retry').hidden,!$('retry').hasAttribute('href'),
      await fetch(previousZip).then(()=>false,()=>true),!$('status').textContent.startsWith('已打包')
    ]""")
    print('ZIP after changing end from 0.3 to 0.6 [hidden, detached, revoked, status cleared]',state)
    assert all(state)
    rows = download_rows(tab)
    assert rows[0][9:11] == ['0.1','0.6']
    tab.fill('#review','新点评')
    assert tab.evaluate("$('retry').hidden")
    print('Updated CSV, ZIP CRC and review invalidation OK')


def draft(tab):
    tab.fill('#review','初稿')
    tab.evaluate('flushDraft()')
    tab.evaluate("""() => {
      const tx=IDBDatabase.prototype.transaction
      IDBDatabase.prototype.transaction=function(...args) {
        const t=tx.apply(this,args)
        if (args[1]==='readwrite') {
          IDBDatabase.prototype.transaction=tx
          queueMicrotask(()=>t.abort())
        }
        return t
      }
      // Allow aborting the first transaction before its implicit commit.
      const commit=IDBTransaction.prototype.commit
      IDBTransaction.prototype.commit=function(){IDBTransaction.prototype.commit=commit}
    }""")
    tab.fill('#review','修订稿')
    tab.wait_for_function('draftWarned')
    with tab.expect_download() as download:
        tab.click('#save')
    saved = json.loads(download.value.path().read_text('utf8'))['tracks'][49]['pages'][0]['text']
    actual = tab.evaluate("accessDraft('get').then(d=>d.tracks[49].pages[0].text)")
    print('After aborted IndexedDB write and Save: file =',saved,'draft =',actual)
    assert saved == actual == '修订稿'
    tab.reload()
    tab.click('#restoreDraft')
    tab.wait_for_function("!document.body.classList.contains('home')")
    assert tab.input_value('#review') == '修订稿'
    print('Restored from homepage OK')
    # Late failure from an old project must not schedule a write for its replacement.
    tab.evaluate("""() => {
      const original=accessDraft
      accessDraft=(action,data)=>{
        if (action!=='put') return original(action,data)
        accessDraft=original
        return new Promise((_,reject)=>window.failOldDraft=reject)
      }
    }""")
    tab.fill('#review','尚未落盘')
    tab.evaluate("window.inFlight=flushDraft();void 0")
    tab.on('dialog',lambda dialog:dialog.accept())
    fresh={'format':'b50-overlay-v1','tracks':[{'pages':[{'text':'另一个工程'}]}]*50}
    tab.set_input_files('#project',dict(name='fresh.json',mimeType='application/json',
                                        buffer=json.dumps(fresh).encode()))
    tab.wait_for_function("track().pages[0].text==='另一个工程' && !dirty")
    tab.evaluate('failOldDraft();inFlight')
    with tab.expect_download():
        tab.click('#save')
    assert tab.evaluate("accessDraft('get').then(d=>d.tracks[49].pages[0].text)")=='修订稿'
    assert tab.evaluate('!draftWarned')
    print('Old failed write does not trigger a new-project retry or warning')



def video(path, size='160x90'):
    subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i',f'color=blue:s={size}:d=0.3',
                    '-c:v','libx264','-threads','1',str(path)],check=True)
    return path


def chart(tab):
    tab.click('#multi')
    tab.fill('#songName','Alpha')
    tab.select_option('#songDiff','FTR')
    tab.click('#applyMeta')
    tab.wait_for_function("track().meta.name==='Alpha' && $('applyMeta').disabled")


def remember(tab):
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)/'original'
        folder.mkdir()
        clip = video(folder/'unlabelled.mp4')
        chart(tab)
        tab.on('dialog',lambda dialog:dialog.accept())
        tab.set_input_files('#folder',folder)
        tab.wait_for_function('libraryPool.size===1 && !busy')
        choice = tab.evaluate('fileKey([...libraryPool.values()][0])')
        tab.click('#libRows [data-rank="50"]')
        tab.select_option('#suggestions',choice)
        tab.click('#useFile')
        tab.wait_for_function("pins.has(50) && video.readyState>=2")
        tab.click('#goEdit')
        with tab.expect_download() as event:
            tab.click('#save')
        project = event.value.path().read_bytes()
        assert clip.name.encode() not in project
        def reopen():
            tab.reload()
            tab.set_input_files('#project',dict(name='copy.json',mimeType='application/json',buffer=project))
            tab.wait_for_function("track().meta.name==='Alpha' && !busy")
            tab.click('#multi')
        reopen()
        tab.set_input_files('#movies',clip)
        tab.wait_for_function('libraryPool.size===1 && !busy')
        print('Folder to individual file:',json.loads(choice)[0],tab.evaluate('matches[49].status'))
        assert tab.evaluate("movies.get(50)?.name==='unlabelled.mp4' && matches[49].status==='已指定'")
        # With paths present a same-size same-time copy in a different directory is not a match.
        other = Path(tmp)/'other'
        other.mkdir()
        shutil.copy2(clip, other/clip.name)
        reopen()
        tab.set_input_files('#folder',other)
        tab.wait_for_function('libraryPool.size===1 && !busy')
        assert tab.evaluate('!movies.has(50)')
        # Flat choice to folder remains symmetric. Never resolve ambiguous folder candidates.
        tab.click('#libRows [data-rank="50"]')
        tab.select_option('#suggestions',tab.evaluate('fileKey([...libraryPool.values()][0])'))
        tab.click('#useFile')
        tab.wait_for_function('pins.has(50)')
        reopen()
        tab.set_input_files('#movies',clip)
        tab.wait_for_function('libraryPool.size===1 && !busy && movies.has(50)')
        tab.click('#libRows [data-rank="50"]')
        tab.click('#useFile')
        tab.wait_for_function('pins.has(50)')
        reopen()
        tab.set_input_files('#folder',folder)
        tab.wait_for_function('libraryPool.size===1 && !busy && movies.has(50)')
        tab.set_input_files('#folder',tmp)
        tab.wait_for_function('libraryPool.size===2 && !busy')
        assert tab.evaluate('!movies.has(50)')
        print('Distinct directories, flat to folder and ambiguous candidates OK')


def replace(tab):
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        good = video(root/'Alpha.mp4')
        square = video(root/'Square.mp4','160x160')
        chart(tab)
        tab.click('#goEdit')
        tab.click('#extras summary')
        tab.select_option('#ratio','4:3')
        tab.set_input_files('#media',good)
        tab.wait_for_function('video.readyState>=2 && pins.has(50)')
        tab.evaluate("""() => {
          window.prefBefore=localStorage.getItem('b50.choices')
          const change=$('media').onchange
          $('media').onchange=()=>window.lastSelection=change()
        }""")
        tab.set_input_files('#media',dict(name='bad.mp4',mimeType='video/mp4',buffer=b'broken file'))
        tab.evaluate('lastSelection')
        state = tab.evaluate("""() => [movies.get(50)?.name,pins.get(50)?.name,libraryPool.size,
          localStorage.getItem('b50.choices')===prefBefore]""")
        print('After unreadable replacement [match, pin, pool size, same prefs]',state)
        assert state == ['Alpha.mp4','Alpha.mp4',1,True]
        assert tab.evaluate('!video.hidden && video.readyState>=2')
        # An atypical aspect ratio is still valid, and manual ratio must remain in effect.
        tab.set_input_files('#media',square)
        tab.wait_for_function("movies.get(50)?.name==='Square.mp4' && video.videoWidth===160 && video.videoHeight===160")
        assert tab.evaluate("track().manualRatio && track().ratio==='4:3'")
        tab.evaluate("""() => {
          const probe=detect
          detect=async file=>{
            detect=probe
            await new Promise(resolve=>window.resumeProbe=resolve)
            return probe(file)
          }
        }""")
        tab.set_input_files('#media',good)
        tab.wait_for_function('!!window.resumeProbe')
        assert tab.is_disabled('#export') and tab.is_disabled('#save')
        tab.evaluate('window.staleSelection=lastSelection;void 0')
        tab.click('#remove')
        tab.evaluate('resumeProbe();staleSelection')
        assert tab.evaluate('!movies.has(50) && !pins.get(50) && !preferences().size')
        assert tab.is_enabled('#export') and tab.is_enabled('#save')
        print('Square source, manual ratio and stale selection after Remove OK')


def damaged_frame(tab):
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        good = video(root/'Alpha.mp4')
        broken = bytearray(good.read_bytes())
        start, end = broken.index(b'mdat')+4, broken.index(b'moov')-4
        broken[start:end] = bytes(end-start)
        tab.set_input_files('#media',good)
        tab.wait_for_function("movies.get(50)?.name==='Alpha.mp4' && video.readyState>=2")
        tab.evaluate("""() => {
          window.probeOutcome='pending'
          const change=$('media').onchange
          $('media').onchange=()=>window.lastSelection=change()
          video.addEventListener('error',()=>window.probeOutcome='failed',{once:true})
          video.addEventListener('loadeddata',()=>window.probeOutcome='loaded',{once:true})
        }""")
        dialogs = []
        def decline(dialog):
            dialogs.append(dialog.message)
            dialog.dismiss()
        tab.on('dialog',decline)
        tab.set_input_files('#media',dict(name='packets.mp4',mimeType='video/mp4',buffer=bytes(broken)))
        tab.evaluate('lastSelection')
        if not dialogs:
            tab.wait_for_function("probeOutcome!=='pending'")
        state = tab.evaluate("[movies.get(50)?.name, video.hidden, probeOutcome]")
        print('Damaged packets [match, hidden, new media event]',state,'dialogs',dialogs)
        assert dialogs and state == ['Alpha.mp4',False,'pending']


def first_frame(tab):
    with tempfile.TemporaryDirectory() as tmp:
        source = video(Path(tmp)/'blue.mp4')
        tab.set_input_files('#media',source)
        tab.wait_for_function('video.readyState>=2 && !video.seeking')
        pixel = tab.evaluate("""async () => {
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
          return Array.from(C.getContext('2d').getImageData(620,560,1,1).data)
        }""")
        print('First frame center RGBA',pixel)
        assert pixel[2]>240 and pixel[3]==255
        tab.fill('#clipIn','0.12')
        tab.click('#next')
        tab.click('#prev')
        tab.wait_for_function('video.readyState>=2 && !video.seeking')
        assert abs(tab.evaluate('video.currentTime')-.12)<.001
        print('Stored start retained after navigation')


def run(cases):
    failed = []
    with sync_playwright() as driver:
        browser = launch(driver)
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            for test in cases:
                tab = browser.new_page()
                tab.set_default_timeout(8000)
                errors = []
                tab.on('pageerror', lambda error: errors.append(str(error)))
                tab.goto(address(entry))
                tab.click('#demo')
                print(entry, test.__name__)
                try:
                    test(tab)
                    assert not errors,errors
                    print('PASS')
                except AssertionError as error:
                    print('FAIL', error, errors)
                    failed.append((entry,test.__name__))
                finally:
                    tab.close()
        browser.close()
    assert not failed, failed


if __name__ == '__main__':
    cases = [preflight, retry, draft, remember, replace, damaged_frame, first_frame]
    selected = {test.__name__:test for test in cases}
    run([selected[name] for name in sys.argv[1:]] or cases)
