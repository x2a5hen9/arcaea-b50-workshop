"""Exercise multi-song cuts, timeline jumps and independent local projects."""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
from playwright.sync_api import sync_playwright
from browser_env import address, launch


def check(p, entry, source):
    p.set_default_timeout(10000)
    errors = []
    p.on('pageerror', lambda err: errors.append(str(err)))
    p.on('dialog', lambda d: d.accept('初稿') if d.type == 'prompt' else d.accept())
    p.goto(address(entry))
    js, wait = p.evaluate, p.wait_for_function

    # A v0.8 draft must still open and survive creating a new project.
    js("""async()=>{
        const db=await draftDB, tx=db.transaction('drafts','readwrite');
        const data=projectData();
        data.tracks[49].pages[0].text='旧稿';
        tx.objectStore('drafts').put(data,draftKey);
        await new Promise(ok=>tx.oncomplete=ok);
    }""")
    p.reload()
    p.click('#restoreDraft')
    wait("track().pages[0].text==='旧稿'")
    p.set_input_files('#media',source)
    wait('video.readyState>=2')
    js("""()=>{
        for(const i of [49,48,47,40]) movies.set(i,movies.get(50));
        tracks[48].pages=[{text:'partial',start:0}];
        tracks[47].pages=[{text:'page1'},{text:'page2'}];
        tracks[46].pages=[{text:'manual',start:2,end:3}];
        sync();
        window.origDetect=detect;
        detect=async()=>{await new Promise(r=>setTimeout(r,200));return '16:9'};
    }""")
    p.click('#autoCut')
    assert '2 首' in p.inner_text('#cutInfo')
    p.click('#cutStart')
    p.click('#cancel')
    wait("!busy && !$('job').open")
    assert js("track().pages[0].start==null && tracks[39].pages[0].start==null")
    js('()=>{detect=window.origDetect}')
    p.click('#autoCut')
    p.select_option('#cutLength','15')
    p.click('#cutStart')
    wait('!busy && positioned(track().pages[0])')
    assert js("""()=>{
      const a=track().pages[0],b=tracks[39].pages[0];
      return a.start>=9.9 && a.start<=10.1 && a.end-a.start===15 && a.start===b.start &&
        a.text==='旧稿' && !tracks[48].pages[0].end && !tracks[47].pages[1].end &&
        tracks[46].pages[0].start===2 && suggestRange(2,18).end===2 &&
        suggestRange(100,20).start===50 && !suggestRange(.05,15)
    }""")
    p.keyboard.press('Control+z')
    assert js('autoCandidates().length===2')
    p.keyboard.press('Control+y')
    assert js('autoCandidates().length===0')
    js("""()=>{
      tracks[47].pages=[{text:'page1',start:0,end:1},{text:'page2',start:1,end:2}];
      look.intro=look.chapters=true;
      setEnding(readEnding({enabled:true,thanks:'Thanks'}));
      sync();
    }""")
    p.click('#overview')
    assert js('filmPlan().frames===Math.round((4+2*2.4+15+1+1+1+15+4)*60)')
    assert p.locator('#filmBar button').count()==4
    p.locator('#filmChapters button').filter(has_text='B48 · 第 2 页').click()
    wait("rank===48 && pg===1 && video.currentTime===1")
    p.click('#overview')
    p.locator('#filmChapters button').filter(has_text='章节转场').last.click()
    wait('rank===40 && !!titlePreview')
    p.click('#overview')
    p.locator('#filmChapters button').filter(has_text='鸣谢').click()
    wait('!!endingPreview')
    p.click('#recent')
    p.locator('.recentLine button').filter(has_text='改名').click()
    wait("!shelfPending && $('recentRows').textContent.includes('初稿')")
    p.locator('.recentLine button').filter(has_text='复制').click()
    wait("!shelfPending && document.querySelectorAll('.recentLine').length===2")
    p.locator('.openRecent').first.click()
    wait("!shelfPending && currentDraft!=='legacy'")
    js("go(50)")
    p.fill('#review','副本已编辑')
    js('flushDraft()')
    p.reload()
    p.click('#restoreDraft')
    wait("!shelfPending && track().pages[0].text==='副本已编辑'")
    p.click('#recent')
    p.locator('.openRecent:enabled').first.click()
    wait("!shelfPending && currentDraft==='legacy'")
    assert js("tracks[49].pages[0].text==='旧稿'")
    p.click('#recent')
    p.locator('.recentLine button').filter(has_text='删除').click()
    wait("!shelfPending && document.querySelectorAll('.recentLine').length===1")
    assert js("async()=> (await shelf('list')).rows[0].name==='初稿'")
    assert not errors,errors
    print(entry,'OK')


if __name__ == '__main__':
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        source=Path(tmp)/'B50.mp4'
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=black:s=320x180:r=12:d=40',
                        '-f','lavfi','-i','sine=duration=15:sample_rate=48000',
                        '-af','adelay=10000:all=1,apad=whole_dur=40',
                        '-c:v','libx264','-c:a','aac',source],check=True)
        browser=launch(driver)
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            page=browser.new_page(viewport=dict(width=1440,height=900))
            check(page,entry,source)
            page.close()
        browser.close()
