"""Use real browser file handles and synthetic media, with only the picker stubbed."""
import argparse
from pathlib import Path
from subprocess import check_output
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from browser_env import ROOT, launch, address, use_opus


def profile_test(p, folder):
    # A localhost origin gives this test a private directory in a temporary profile.
    p.route('http://localhost/**', lambda r: r.fulfill(
        path=ROOT/'dist/B50模板工坊.html', content_type='text/html'))
    p.goto('http://localhost/workshop.html')
    p.click('#demo')
    js, wait = p.evaluate, p.wait_for_function
    # The hidden file input clears on change, so stage the fixtures via a neutral input.
    js("""()=>{const i=document.createElement('input');i.type='file';i.multiple=true;
       i.id='fixture';i.hidden=true;document.body.append(i)}""")
    p.set_input_files('#fixture',[folder/'scene.mp4',folder/'intro.wav'])
    js("""async()=>{
      const root=await navigator.storage.getDirectory();
      window.handles=[];
      for(const file of $('fixture').files){
        const handle=await root.getFileHandle(file.name,{create:true});
        const w=await handle.createWritable();await w.write(file);await w.close();
        handles.push(handle);
      }
      window.showOpenFilePicker=async options=>options.multiple?handles:[handles.shift()];
    }""")
    p.click('#extras > summary')
    p.click('#showCue')
    p.click('#cuePick')
    wait('!$("cueApply").disabled')
    p.fill('#cueIn','0.2')
    p.fill('#cueOut','0.8')
    p.click('#cueApply')
    p.click('#lookTab')
    p.check('#introOn')
    p.click('#introCue')
    p.click('#cuePick')
    wait('!$("cueApply").disabled')
    p.fill('#cueRise','0.5')
    p.click('#cueApply')
    js("flushDraft()")
    assert js("""async()=> {
      const stored=await shelf('get',currentDraft);
      return stored.localCues.B50.handle.kind==='file' &&
        stored.localCues.intro.handle.name==='intro.wav' &&
        !('localCues' in projectData()) && !('localCues' in packLook());
    }""")
    js("shelf('copy',currentDraft)")
    p.reload()
    p.click('#restoreDraft')
    wait('!shelfPending && track().show && !missingCues().length')
    assert js("musicFiles.intro.name==='intro.wav' && showFiles.get(track()).name==='scene.mp4'")
    p.click('#multi')
    assert not p.is_visible('#linkCues')
    p.keyboard.press('Escape')
    p.click('#recent')
    p.locator('.openRecent:enabled').first.click()
    wait('!shelfPending && !$("recentDialog").open')
    assert js('!missingCues().length && ending.cues.intro.rise===.5')
    # No automatic permission prompt, no disabling recovery on the next edit.
    p.reload()
    js("""()=>{
      window.requested=false;
      FileSystemHandle.prototype.queryPermission=async()=>'prompt';
      FileSystemHandle.prototype.requestPermission=async()=>{requested=true;return 'granted'};
    }""")
    p.click('#restoreDraft')
    wait('!shelfPending && missingCues().length===2')
    assert not js("requested")
    p.fill('#review','下一版')
    js('flushDraft()')
    js("""async()=>{
      const f=await (await navigator.storage.getDirectory()).getFileHandle('intro.wav');
      const w=await f.createWritable();await w.write('changed');await w.close();
    }""")
    p.reload()
    p.click('#restoreDraft')
    wait("!shelfPending && track().show && missingCues().length===1")
    assert js("missingCues()[0].id==='intro' && track().pages[0].text==='下一版'")
    p.click('#multi')
    p.click('#linkCues')
    js("""async()=>{
      const root=await navigator.storage.getDirectory();
      const h=await root.getFileHandle('intro.wav');
      const w=await h.createWritable();
      await w.write(await (await root.getFileHandle('scene.mp4')).getFile());await w.close();
      window.showOpenFilePicker=async()=>[h];
    }""")
    p.click('#pickLinks')
    wait("$('linkNote').textContent.includes('文件有变化')")
    p.locator('#linkRows button').click()
    wait("$('linkNote').textContent.includes('音轨')")
    assert js("missingCues().length===1")
    js("window.showOpenFilePicker=undefined")
    with p.expect_file_chooser() as chooser:
        p.locator('#linkRows button').click()
    chooser.value.set_files(folder/'renamed.wav')
    wait("!$('linkDialog').open")
    assert js("musicFiles.intro.name==='renamed.wav' && ending.cues.intro.rise===.5")
    assert js("projectData().ending.cues.intro.name==='renamed.wav'")
    print('OK: local handles, copy, prompt, modified source, missing audio, renamed file')


def batch_test(p, entry, folder, opus=False):
    p.goto(address(entry))
    if opus:
        use_opus(p)
    p.click('#demo')
    js, wait = p.evaluate, p.wait_for_function
    p.set_input_files('#media',folder/'scene.mp4')
    wait('video.readyState>=2')
    js("""()=>{
      track().pages[0]={text:'',start:0.2,end:0.9};
      track().show=readCue({name:'scene.mp4',start:0.1,end:0.9},true);
      look.intro=true;
      const music={name:'intro.wav',start:0.1,end:0.9,rise:0.3};
      setEnding(readEnding({enabled:true,cues:{intro:music,ending:music}}));
      sync();
      window.showOpenFilePicker=undefined;
      Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true});
    }""")
    p.click('#export')
    p.click('#exportLinks')
    assert p.locator('#linkRows > div').count()==3
    with p.expect_file_chooser() as chooser:
        p.click('#pickLinks')
    chooser.value.set_files([folder/'intro.wav',folder/'other'/'intro.wav',folder/'other'/'scene.mp4'])
    wait("$('linkNote').textContent.includes('重名')")
    assert '时长不足' in p.inner_text('#linkNote')
    assert js('missingCues().length===3')
    # An interrupted read must not attach the wrong source later.
    assert js("""async()=>{
      const original=checkCueFile;
      let finish;
      checkCueFile=()=>new Promise(done=>finish=done);
      const action=matchCueFiles([new File(['x'],'intro.wav')]);
      $('linkDialog').close();
      finish(4);await action;checkCueFile=original;
      return missingCues().length===3;
    }""")
    wait('!linkSession')
    p.click('#exportLinks')
    p.set_input_files('#linkFiles',[folder/'intro.wav'])
    wait("missingCues().length===1")
    assert js("musicFiles.intro===musicFiles.ending && ending.cues.intro.rise===0.3")
    assert p.locator('#linkRows > div').count()==1
    js("""()=>{
      const transfer=new DataTransfer();
      transfer.items.add(movies.get(50));
      $('linkDialog').dispatchEvent(new DragEvent('drop',{dataTransfer:transfer,bubbles:true}));
    }""")
    wait("!$('linkDialog').open")
    assert p.inner_text('#makeMovie')=='导出 MP4'
    assert js("!missingCues().length && movies.size===1 && track().show.start===.1")
    assert not p.is_visible('#exportLinks')
    if entry.startswith('dist/'):
        frames=js('filmPlan().frames')
        with p.expect_download(timeout=45000) as movie:
            p.click('#makeMovie')
        duration=float(check_output(['ffprobe','-v','error','-select_streams','v:0',
                                     '-show_entries','stream=duration','-of','csv=p=0',
                                     movie.value.path()]))
        assert abs(duration - frames/60) < .025
    print('OK:', entry, 'bulk recovery, timing, duplicate names, cancellation, drop, export')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--opus', action='store_true', help='use Opus on this test page only')
    args = parser.parse_args()
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        folder=Path(tmp)
        (folder/'other').mkdir()
        for d, seconds in [(folder,1.2),(folder/'other',0.4)]:
            check_output(['ffmpeg','-v','error','-f','lavfi','-i',f'color=red:s=320x180:d={seconds}',
                          '-c:v','libx264',d/'scene.mp4'])
            check_output(['ffmpeg','-v','error','-f','lavfi','-i',f'sine=duration={seconds}',d/'intro.wav'])
        (folder/'renamed.wav').write_bytes((folder/'intro.wav').read_bytes())
        browser=launch(driver)
        errors=[]
        for entry in [None,'src/index.html','dist/B50模板工坊.html']:
            page=browser.new_page(viewport=dict(width=1366,height=768))
            page.set_default_timeout(6500)
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.on('dialog',lambda d:d.accept())
            if entry:
                batch_test(page,entry,folder,args.opus)
            else:
                profile_test(page,folder)
            page.close()
            assert not errors,errors
        browser.close()
