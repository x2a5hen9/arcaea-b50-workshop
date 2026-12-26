"""Optional integration check with Playwright and local Chrome. Run after build.py."""
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def check_trim(page):
    page.evaluate("track().pages=[{text:'original'}];go(50)")
    lane = page.locator('#trimLane')
    lane.scroll_into_view_if_needed()
    rect = lane.bounding_box()
    def move(fraction):
        page.mouse.move(rect['x']+rect['width']*fraction,rect['y']+8,steps=4)
    def grab(selector):
        h = page.locator(selector).bounding_box()
        page.mouse.move(h['x']+h['width']/2,h['y']+6)
        page.mouse.down()

    # Reverse selection, cancellation, then a real trim.
    move(.9)
    page.mouse.down()
    move(.1)
    page.mouse.up()
    start,end=page.evaluate('[track().pages[0].start,track().pages[0].end]')
    duration=page.evaluate('video.duration')
    assert abs(start-.1*duration)<.005 and abs(end-.9*duration)<.005
    grab('#trimStart')
    move(.3)
    page.keyboard.press('Escape')
    page.mouse.up()
    assert float(page.input_value('#clipIn')) == start
    grab('#trimEnd')
    move(.8)
    page.mouse.up()
    end=float(page.input_value('#clipOut'))
    assert .45<end<.51
    assert page.is_disabled('#splitHere')
    page.locator('#seek').click()
    page.wait_for_function('!video.seeking')
    page.click('#splitHere')
    assert page.input_value('#review') == ''
    assert page.evaluate("pg===1 && track().pages[0].text==='original'")
    assert page.evaluate("touching(...track().pages) && pageRuns(pagePlan(false)).length===1")
    assert page.evaluate("pageRuns(pagePlan(false))[0].n===clipFrames(track().pages[0].start,track().pages[1].end)")
    assert page.evaluate("track().pages[0].start") == start
    assert page.evaluate("track().pages[1].end") == end
    grab('#trimStart')
    move(.6)
    page.mouse.up()
    assert page.evaluate("!touching(...track().pages)")
    grab('#trimStart')
    move(.5-5/rect['width'])
    page.mouse.up()
    assert page.evaluate("touching(...track().pages)")


def check(page, url, tmp):
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.on('dialog', lambda dialog: dialog.accept())
    page.set_default_timeout(12000)
    page.goto(url.as_uri())
    page.click('#demo')
    page.fill('#review', '测试 **重点**')
    page.fill('#clipOut','3.457')
    page.click('#add')
    assert page.input_value('#clipIn') == '3.457'
    page.fill('#clipIn','4.1')
    page.fill('#review','待选段')
    page.click('#next')
    page.click('#export')
    page.click('#untrimmed summary')
    assert page.locator('#untrimmed button').count() == 2
    page.locator('#untrimmed button').last.click()
    assert page.evaluate("rank===50 && pg===1 && document.activeElement===$('clipOut')")
    assert page.input_value('#clipIn') == '4.1'
    page.click('#del')
    page.fill('#clipOut','')
    page.click('#add')
    page.fill('#review', '第二页')
    page.click('#lookTab')
    assert not page.is_visible('#editPanel')
    assert not page.is_checked('#introOn') and not page.is_checked('#chaptersOn')
    page.check('#introOn')
    page.check('#chaptersOn')
    page.fill('#introText','测试片头')
    page.fill('#player', 'Player')
    page.fill('#pttValue', '13')
    page.locator('#swatches button').last.click()
    assert page.input_value('#pttValue') == '13.000'
    # Exercise all image slots offline with a generated color card.
    page.evaluate("""async () => {
        const c=document.createElement('canvas');c.width=256;c.height=144
        const ctx=c.getContext('2d');ctx.fillStyle='#129863';ctx.fillRect(0,0,256,144)
        const blob=await new Promise(resolve=>c.toBlob(resolve))
        const f=new File([blob],'image.png',{type:'image/png'})
        await Promise.all(['Avatar','Bg','Badge'].map(slot=>putPicture(f,slot)))
    }""")
    assert page.is_disabled('#pttValue')
    assert page.evaluate('look.Avatar.width===320 && look.Badge.width===480 && look.Bg.width===1920')
    page.evaluate("""async () => {
      const c=document.createElement('canvas');c.width=2360;c.height=1640
      const ctx=c.getContext('2d');ctx.fillStyle='#fb1172';ctx.fillRect(56,651,692,692)
      const blob=await new Promise(resolve=>c.toBlob(resolve))
      await changeArt(new File([blob],'result.png',{type:'image/png'}))
    }""")
    page.click('#tryTitle')
    assert page.is_visible('#titles')
    page.click('#tryTitle')
    assert not page.is_visible('#titles')
    page.click('#clearBadge')
    assert page.input_value('#pttValue') == '13.000'
    page.locator('#bgOpacity').fill('100')
    with page.expect_download() as preset:
        page.click('#saveLook')
    preset_text = preset.value.path().read_text('utf-8')
    assert '第二页' not in preset_text and '"cover"' not in preset_text
    page.click('#resetLook')
    assert page.input_value('#player') == ''
    page.set_input_files('#lookJson', preset.value.path())
    page.wait_for_function("look.ptt==='13.000' && look.palette===4 && look.opacity===100 && !!look.Avatar")
    assert page.input_value('#player') == 'Player'
    assert page.input_value('#introText')=='测试片头' and page.is_checked('#chaptersOn')
    assert page.evaluate("""() => {
      const ctx=render(50,0).getContext('2d')
      return ctx.getImageData(8,500,1,1).data[1]>120 && !ctx.getImageData(600,500,1,1).data[3]
    }""")
    page.click('#editTab')
    assert page.input_value('#review') == '第二页'
    with page.expect_download() as saved:
        page.click('#save')
    page.set_input_files('#project', saved.value.path())
    page.wait_for_function("tracks[49].pages[1].text==='第二页'&&!dirty")
    assert page.evaluate("look.ptt==='13.000' && look.palette===4 && !!look.Bg")
    assert page.evaluate("look.title==='测试片头' && jackets.has(track()) && !!track().cover")
    assert page.evaluate("""() => {
      const ctx=$('titles').getContext('2d')
      paintTitle(ctx,titleScene(leadFor(50,null,look)),322)
      return ctx.getImageData(451,540,1,1).data[0]>235
    }""")
    page.click('#export')
    page.click('#otherExports summary')
    with page.expect_download(timeout=45000) as archive:
        page.click('#batch')
    with ZipFile(archive.value.path()) as z:
        assert z.testzip() is None and len(z.namelist()) == 52
        assert z.namelist()[:2] == ['01-B50-P01.png', '01-B50-P02.png']
    # A silent video made from the demo canvas. No local media needed.
    page.evaluate("""async () => {
      const canvas = document.createElement('canvas')
      canvas.width=320; canvas.height=240
      const g=canvas.getContext('2d')
      const stream=canvas.captureStream(30)
      const recorder=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8'})
      const chunks=[]
      recorder.ondataavailable=e=>chunks.push(e.data)
      const finished=new Promise(resolve=>recorder.onstop=resolve)
      recorder.start()
      for(let i=0;i<18;i++){
        g.fillStyle=i%2 ? '#211540' : '#282340'
        g.fillRect(0,0,320,240)
        await new Promise(resolve=>setTimeout(resolve,40))
      }
      recorder.stop()
      await finished
      stream.getTracks().forEach(t=>t.stop())
      const files = new DataTransfer()
      files.items.add(new File(chunks,'B50-demo.webm',{type:'video/webm'}))
      document.querySelector('#media').files=files.files
      document.querySelector('#media').dispatchEvent(new Event('change'))
      Object.defineProperty(window,'showSaveFilePicker',{value:undefined, configurable:true})
    }""")
    page.wait_for_function('video.readyState>=2')
    page.fill('#clipIn', '0.1')
    page.fill('#clipOut', '0.4')
    page.click('#export')
    assert '6.7 秒' in page.inner_text('#scope')
    page.click('#thisClip')
    assert page.inner_text('#scope')=='0.3 秒'
    with page.expect_download(timeout=20000) as movie:
        page.click('#makeMovie')
    video_file = tmp / 'test.mp4'
    movie.value.save_as(video_file)
    assert video_file.read_bytes()[4:8] == b'ftyp'
    if url.name == 'index.html':
        # Check the full MP4 path, including a source shorter than the lead-in.
        page.click('#export')
        with page.expect_download(timeout=60000) as titled:
            page.click('#makeMovie')
        page.evaluate("""() => {
          const input=document.createElement('input')
          input.id='verifyMovie';input.type='file';document.body.append(input)
        }""")
        page.set_input_files('#verifyMovie', titled.value.path())
        assert page.evaluate("""async () => {
          const M=Mediabunny
          const input=new M.Input({formats:M.ALL_FORMATS,source:new M.BlobSource($('verifyMovie').files[0])})
          try {
            const v=await input.getPrimaryVideoTrack(), a=await input.getPrimaryAudioTrack()
            return (await v.computePacketStats()).packetCount===402 &&
              Math.abs(await a.computeDuration()-6.7)<.05
          } finally {input.dispose()}
        }""")
    page.click('#previewAll')
    page.wait_for_function('!!titlePreview && !titlePreview.demo')
    page.click('#play')
    assert page.evaluate('!!titlePreview.paused')
    page.click('#previewAll')
    assert page.evaluate("!titlePreview && !playingAll && video.volume===1 && $('titles').hidden")
    page.click('#lookTab')
    page.uncheck('#introOn')
    page.uncheck('#chaptersOn')
    page.click('#editTab')
    # One continuous page, then a jump. The two turns must not add any frames.
    page.evaluate("""() => {
      track().pages=[
        {start:0,end:.2,text:'A'}, {start:.2,end:.4,text:'B'}, {start:.05,end:.25,text:'C'}
      ]
      go(50,0)
      window.turnKinds = []
      const fold = drawTurn
      drawTurn=(...args)=>{if(busy) turnKinds.push(args[4]);fold(...args)}
    }""")
    page.click('#forward')
    page.evaluate("beginTurn(2)")
    page.wait_for_function("!previewTurn && pg===2")
    page.click('#export')
    with page.expect_download(timeout=20000) as joined:
        page.click('#makeMovie')
    assert page.evaluate('turnKinds.includes(false)&&turnKinds.includes(true)')
    joined_file = tmp / 'joined.mp4'
    joined.value.save_as(joined_file)
    page.set_input_files('#media', joined_file)
    page.wait_for_function('video.readyState>=2 && Math.abs(video.duration-.6)<.05')
    check_trim(page)
    page.evaluate("track().pages=[{text:'A'},{text:'B'},{start:.05,end:.25,text:'C'}];go(50,2)")
    page.set_input_files('#media', video_file)
    page.wait_for_function('video.readyState>=2 && video.videoWidth===1920 && video.videoHeight===1080')
    assert abs(page.evaluate('video.duration') - 0.3) < 0.05
    # Hotkeys leave typing alone and work after dragging the seek bar.
    page.fill('#review','')
    page.keyboard.type('I O')
    assert page.input_value('#review') == 'I O'
    assert page.evaluate("video.paused && track().pages[2].start===.05")
    page.focus('#seek')
    page.keyboard.press('Shift+ArrowLeft')
    page.keyboard.press('i')
    page.keyboard.press('ArrowRight')
    page.keyboard.press('o')
    assert float(page.input_value('#clipIn')) == 0
    assert abs(float(page.input_value('#clipOut')) - 1 / 60) < .001
    page.keyboard.press('Space')
    page.wait_for_function('!video.paused')
    page.keyboard.press('Space')
    page.wait_for_function('video.paused')
    # Play through a page turn and an end-of-file, skipping missing sources.
    page.evaluate("""() => {
      track().pages=[{start:0,end:.15,text:'A'},{start:.15,end:.3,text:'B'}]
      tracks[48].pages=[{start:0,end:.2,text:'unmatched'}]
      tracks[47].pages=[{start:.04,end:.24,text:'C'}]
      movies.set(48,new File([movies.get(50)],'B48.mp4',{type:'video/mp4'}))
      window.visited=[]
      const originalSync=sync
      sync=()=>{visited.push([rank,pg]);originalSync()}
      go(50,1)
    }""")
    page.evaluate("""() => {
      $('previewAll').click()
      $('play').click()
    }""")
    page.wait_for_function("video.paused && playingAll && stopAt===.15")
    page.keyboard.press('Space')
    page.wait_for_function('rank===48 && !playingAll && video.paused && video.currentTime>=.23')
    assert page.evaluate('visited.slice(-3)') == [[50,0],[50,1],[48,0]]
    page.evaluate('go(50)')
    # A synthetic, blank atlas must never generate a plausible score or title.
    page.evaluate("""async () => {
      const a=document.createElement('canvas')
      a.width=1920; a.height=1750
      const blob=await new Promise(resolve=>a.toBlob(resolve))
      await importBoard(new File([blob],'board.png',{type:'image/png'}))
    }""")
    assert page.evaluate('tracks.every(t=>!t.meta.name&&t.meta.score===null)')
    assert page.evaluate("look.ptt==='13.000' && !!look.Avatar")
    page.click('#multi')
    page.fill('#songName', 'Example')
    page.select_option('#songDiff', 'ETR')
    page.fill('#songScore', '9800000')
    page.fill('#songConst', '10.5')
    page.click('#applyMeta')
    assert page.input_value('#songPtt') == '11.7000'
    page.click('#aiBtn')
    page.fill('#aiValue', '[{"rank":50,"name":"Edited"}]')
    page.click('#aiApply')
    assert page.evaluate('tracks[49].meta.name') == 'Example'
    page.click('#aiApply')
    assert page.evaluate('tracks[49].meta.name') == 'Edited'
    page.click('#findVideos')
    page.fill('#preferredCreator', 'Demo Channel')
    assert page.locator('#searchRows a').count() == 1
    assert 'Demo%20Channel' in page.locator('#searchRows a').get_attribute('href')
    assert page.evaluate("makeVideoPrompt(pendingCharts).includes('Edited')")
    page.keyboard.press('Escape')
    page.evaluate("""async () => {
      const names=['Edited [ETR 10].mp4','Edited [ETR 10] (1).mp4']
      await ingest(names.map(name=>new File([],name)))
    }""")
    assert page.evaluate("matches[49].status==='重复视频' && movies.size===0")
    page.click('#findVideos')
    assert page.locator('#copyVideoPrompt').is_disabled()
    assert page.locator('#searchRows a').count() == 0
    with page.expect_download() as report:
        page.click('#missingList')
    assert 'B50　Edited　ETR　重复视频' in report.value.path().read_text('utf-8-sig')
    page.locator('#searchRows button').last.click()
    assert page.input_value('#songName') == 'Edited'
    page.keyboard.press('Escape')
    with page.expect_download() as saved:
        page.click('#save')
    page.reload()
    page.set_input_files('#project', saved.value.path())
    page.wait_for_function("tracks[49].meta.name==='Edited' && !dirty")
    assert page.evaluate('movies.size===0')
    page.fill('#review','自动恢复')
    page.wait_for_function('draftTimer===null')
    assert page.evaluate("async () => (await accessDraft('get')).tracks[49].pages[0].text") == '自动恢复'
    page.fill('#review','自动恢复最后一笔')
    page.reload()
    page.click('#restoreDraft')
    page.wait_for_function("!!atlas && dirty && tracks[49].meta.name==='Edited'")
    assert page.input_value('#review') == '自动恢复最后一笔'
    assert page.evaluate("movies.size===0 && look.ptt==='13.000' && !!look.Avatar")
    page.reload()
    page.click('#discardDraft')
    page.wait_for_selector('#draftRow',state='hidden')
    assert not page.evaluate("accessDraft('get')")
    assert not errors, errors
    print('OK:', url.name)


if __name__ == '__main__':
    with TemporaryDirectory() as dirname, sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=True)
        for entry in ['src/index.html', 'dist/B50模板工坊.html']:
            tab = browser.new_page()
            check(tab, ROOT / entry, Path(dirname))
            tab.close()
        browser.close()
