"""Optional integration check with Playwright and local Chrome. Run after build.py."""
import argparse
from pathlib import Path
from browser_env import address, launch, use_opus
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
    assert page.evaluate("touching(...track().pages) && track().pages[0].end > video.duration*.58")
    page.evaluate('go(50,0)')
    grab('#trimEnd')
    move(.79)
    page.mouse.up()
    assert page.evaluate("touching(...track().pages) && clipFrames(track().pages[1].start,track().pages[1].end)===6")
    grab('#trimEnd')
    move(.5+5/rect['width'])
    page.mouse.up()
    before=page.evaluate("track().pages")
    assert abs(before[1]['start']-.5*duration)<.005
    assert before[0]['end']==before[1]['start']
    grab('#trimEnd')
    move(.4)
    page.keyboard.press('Escape')
    page.mouse.up()
    assert page.evaluate("track().pages")==before
    page.evaluate('go(50,1)')
    page.keyboard.down('Alt')
    grab('#trimStart')
    move(.6)
    page.mouse.up()
    page.keyboard.up('Alt')
    assert page.evaluate("!touching(...track().pages)")
    grab('#trimStart')
    move(.5-5/rect['width'])
    page.mouse.up()
    assert page.evaluate("touching(...track().pages)")


def check_ending(page, video_file):
    assert not page.is_checked('#endingOn') and not page.is_visible('#endingText')
    page.check('#endingOn')
    assert page.evaluate('endingPlan(ending).n===4*FPS')
    page.fill('#endingText', '单独保存的鸣谢')
    page.click('[data-section=message]')
    page.fill('#endingText', '\n'.join('第%d行' % i for i in range(7)))
    assert page.evaluate("""() => {
      const {pages,n}=endingPlan(ending)
      return pages.length===3 && pages[0].key==='thanks' && pages[1].rows.length===4 &&
        pages[2].rows.length===3 && pages[2].offset+pages[2].n===n &&
        !JSON.stringify(packLook()).includes('单独保存的鸣谢') &&
        readEnding(projectData().ending).thanks==='单独保存的鸣谢' &&
        !readEnding().enabled && endingLines('a'.repeat(540)).join('').length===540
    }""")
    page.fill('#endingText','')
    page.click('#tryEnding')
    page.click('#titles')
    assert page.evaluate('!!endingPreview.paused')
    page.click('#tryEnding')
    assert page.evaluate("!endingPreview && $('titles').hidden")
    page.click('#previewAll')
    page.wait_for_function('!!endingPreview && !endingPreview.demo')
    page.click('#previewAll')
    assert page.evaluate("!endingPreview && !playingAll && $('titles').hidden")
    page.set_input_files('#endingAudio', video_file)
    page.evaluate('setEnding(readEnding(projectData().ending))')
    page.click('#export')
    assert '重新选择片尾音乐' in page.inner_text('#scope')
    page.click('#thisClip')
    assert page.inner_text('#scope')=='0.3 秒'
    page.keyboard.press('Escape')
    page.click('#removeEndingAudio')
    page.click('#export')
    assert '4.3 秒' in page.inner_text('#scope')
    page.keyboard.press('Escape')
    page.uncheck('#endingOn')
    page.evaluate('setEnding()')


def check_range(page):
    # A missing source outside the range must not block a proof export.
    page.click('#export')
    assert page.inner_text('#scope') == 'B49 缺少视频。'
    page.click('#someClips')
    assert '2 个片段' in page.inner_text('#scope')
    assert not page.is_visible('#cutOnly')
    page.evaluate("movies.set(49,movies.get(50))")
    page.select_option('#rankTo', '49')
    page.check('#cutOnly')
    assert '0.5 秒' in page.inner_text('#scope')
    page.evaluate("""() => {
      window.barSamples=[]
      window.originalBar=pageProgress
      pageProgress=(ctx,h,value)=>{
        if(ctx.canvas!==C)barSamples.push(value)
        originalBar(ctx,h,value)
      }
    }""")
    with page.expect_download(timeout=20000) as proof:
        page.click('#makeMovie')
    assert proof.value.suggested_filename=='B50-B49-衔接.mp4'
    page.evaluate('() => { pageProgress=originalBar }')
    samples=page.evaluate('barSamples')
    assert samples[0]==0 and samples[-1]==1
    assert samples.count(0)==samples.count(1)==3, samples
    page.evaluate("tracks[48].pages[0].text='过长'.repeat(180)")
    page.click('#export')
    assert 'B49 第 1 页' in page.inner_text('#scope')
    page.click('#someClips')
    assert page.inner_text('#makeMovie')=='导出 MP4'
    page.select_option('#rankFrom','49')
    assert page.input_value('#rankTo')=='49'
    assert '11 行' in page.inner_text('#scope')
    page.click('#makeMovie')
    assert page.evaluate("rank===49 && document.activeElement===$('review')")
    page.fill('#review','unmatched')
    page.evaluate("movies.delete(49);go(50,1);visited.length=0")
    page.wait_for_function('video.readyState>=2')


def check_home_replay(page):
    # Use synthetic dates so a real player's screenshots never enter the fixtures.
    page.evaluate("""async () => {
      const c=document.createElement('canvas')
      c.width=1920;c.height=1750
      const files=new DataTransfer()
      for(const day of [23,20,21,20]){
        const ctx=c.getContext('2d')
        ctx.fillStyle='rgb('+day+',20,30)'
        ctx.fillRect(0,0,1920,1750)
        const blob=await new Promise(resolve=>c.toBlob(resolve))
        files.items.add(new File([blob],day+'.png',{type:'image/png'}))
      }
      const read=readStamp
      readStamp=im=>{
        const ctx=c.getContext('2d')
        ctx.drawImage(im,0,0)
        const day=ctx.getImageData(0,0,1,1).data[0]
        return {date:'2026-12-'+day+'T16:00',ptt:day===23?'13.00005':'12.99993'}
      }
      try {
        $('board').files=files.files
        await $('board').onchange()
      }finally{readStamp=read}
    }""")
    assert page.is_visible('#replayDialog')
    assert '重复 1 张' in page.inner_text('#replayInfo')
    assert page.evaluate('ending.enabled && hasReplay()')
    assert page.evaluate('replayBoards().map(b=>b.stamp.date.slice(8,10))')==['20','21','23']
    assert page.evaluate('onlyReplayPlan().pages[0].steps.at(-1).delta')==1
    page.click('#playReplay')
    page.wait_for_function("!!endingPreview")
    page.evaluate("cancelPreview()")


def check_replay(page):
    page.click('#lookTab')
    page.check('#endingOn')
    page.click('#manageReplay')
    assert page.is_disabled('#exportReplay')
    page.set_input_files('#oldBoards', {'name':'bad.jpg','mimeType':'image/jpeg','buffer':b'bad'})
    page.wait_for_function("!busy && $('replayInfo').textContent.includes('跳过')")
    # Make synthetic card sheets in memory, with neither player art nor local data.
    page.evaluate("""async () => {
      const c=document.createElement('canvas')
      c.width=1700;c.height=1000
      for (const day of ['12','11']) {
        const ctx=c.getContext('2d')
        ctx.fillStyle=day==='12'?'#454589':'#8190ef'
        ctx.fillRect(0,0,1700,1000)
        replay.items.push(await replayItem(c.toDataURL('image/webp'),{
          date:'2024-10-'+day+'T16:00',ptt:'11.90000'
        }))
      }
      replay.enabled=true;editEnding();renderReplayList()
    }""")
    page.click('#sortBoards')
    assert page.evaluate("replay.items[0].stamp.date==='2024-10-11T16:00'")
    page.locator('.boardLine input[aria-label$="MAX PTT"]').last.fill('12.001')
    page.select_option('#replaySpeed','1.5')
    page.locator('#replayTitle').click()
    assert page.evaluate("replay.stamp.ptt==='12.001' && !('replay' in packLook())")
    page.locator('.fromBoard').last.click()
    assert page.evaluate("!!endingPreview && performance.now()-endingPreview.clock>=3000")
    page.click('#tryEnding')
    page.fill('#endingText','测试')
    assert page.evaluate("endingPlan(ending).pages[1].offset===390 && endingPlan(ending).n===630")
    page.click('#manageReplay')
    page.locator('button[title="移除"]').first.click()
    assert page.evaluate('onlyReplayPlan().n===300')
    page.keyboard.press('Escape')
    page.uncheck('#replayOn')
    assert page.evaluate('endingPlan(ending).n===240')
    page.check('#replayOn')
    page.click('#export')
    assert page.inner_text('#makeMovie')=='导出片尾 MP4'
    page.keyboard.press('Escape')
    page.click('#editTab')


def check_pagination(page):
    page.click('#editTab')
    page.evaluate("""() => {
        tracks[49].pages=[{text:'before'},{text:'',start:12.025,end:32.82},{text:'after'}]
        go(50,1)
    }""")
    assert not page.is_visible('#autoPages')
    long = '\n'.join(['第一个交互要注意 **换手**。'] * 7 + ['FAR 以后接回地面。'] * 7)
    page.fill('#review',long)
    assert page.is_visible('#autoPages')
    page.click('#autoPages')
    parts = page.evaluate('track().pages')
    assert len(parts)==4 and parts[0]=={'text':'before'} and parts[-1]=={'text':'after'}
    assert parts[1]['start']==12.025 and parts[1]['end']==parts[2]['start'] and parts[2]['end']==32.82
    assert '\n'.join(x['text'] for x in parts[1:3])==long
    assert page.evaluate('pageRuns(pagePlan(false)).find(x=>x.r===50).steps.length===2')
    page.click('#forward')
    page.click('#undoPages')
    assert page.input_value('#review')==long
    assert page.evaluate('track().pages[1]')==dict(text=long,start=12.025,end=32.82)
    page.fill('#clipOut','12.15')
    page.click('#autoPages')
    assert page.evaluate('track().pages.length===3')
    page.fill('#clipOut','')
    page.fill('#clipIn','')
    page.click('#autoPages')
    assert page.evaluate("track().pages.every(p=>p.start==null && p.end==null)")
    page.fill('#review','保留这次修改')
    assert not page.is_visible('#undoPages')
    page.fill('#review',long)
    page.click('#autoPages')
    page.fill('#clipIn','0.5')
    assert not page.is_visible('#undoPages')
    assert page.evaluate("""() => {
        const text='**'+'地面'.repeat(265)+'**'
        const pages=paginateReview({text,start:7.025,end:7.325},20)
        const timed=pages.every((p,i)=>clipFrames(p.start,p.end)===6 &&
            (!i || touching(pages[i-1],p)))
        const rows=pages.map(p=>layoutNote(p).lines)
        return timed && pages.length===3 && rows.every(a=>a.length<=11) &&
          rows.flat(2).every(ch=>ch[2]) && rows.flat(2).map(ch=>ch[0]).join('')===text.slice(2,-2)
    }""")
    page.evaluate("""() => {
        tracks[49].pages=Array.from({length:20},()=>({text:''}))
        tracks[49].pages[19].text='长'.repeat(410)
        go(49)
        window.encodedPages=0
        const old=encodePage
        encodePage=c=>{encodedPages++;return old(c)}
    }""")
    page.click('#export')
    page.click('#otherExports summary')
    page.click('#batch')
    assert page.evaluate("encodedPages===0 && rank===50 && pg===19 && document.activeElement===$('review')")
    page.click('#autoPages')
    assert page.evaluate("track().pages.length===20 && track().pages[19].text.length===410")
    assert '20 页' in page.inner_text('#toast')


def check_art(page):
    assert page.evaluate("""async () => {
      const c=document.createElement('canvas')
      c.width=c.height=120
      const blob=await new Promise(resolve=>c.toBlob(resolve))
      const f=name=>new File([blob],name,{type:'image/png'})
      const input=$('artFile'), files=new DataTransfer()
      for(const name of ['B01.png','B50.png','B2.png','B02-copy.png','other.png'])
        files.items.add(f(name))
      input.files=files.files
      await input.onchange()
      const pending=batchArt([f('B03.png'),f('B04.png')])
      $('cancel').click()
      await pending
      if(busy || $('job').open || tracks.filter(t=>jackets.has(t)).length!==2) return false
      const row=tracks[49]
      row.date='2026-12-23'
      row.ratio='16:9'
      const songs=tracks.map((_,i)=>({rank:i+1,pages:[{start:0,end:2,text:'A'},{text:'B'}]}))
      row.meta.name='Old'
      songs[49].name='Another'
      const yes=window.confirm
      let warning=''
      window.confirm=text=>{warning=text;return false}
      try {await openProject({version:1,songs,rank:49,page:1})}
      finally {window.confirm=yes}
      if(!warning.includes('B50') || tracks[49]!==row) return false
      songs[49].name=row.meta.name
      await openProject({version:1,songs,rank:49,page:1})
      look.resultCard=look.chapters=true
      if(pg!==1 || titleRank()!==50 || artRank()!==49) return false
      const title='Operation Spectrum Battle Theme'
      const {lines,size}=resultTitle(title)
      font(size,false,readingFace)
      return lines.every(s=>g.measureText(s).width<=472) && lines.join(' ')===title &&
        jackets.has(tracks[0]) && jackets.has(tracks[49]) &&
        tracks[49].date===row.date && tracks[49].ratio===row.ratio
    }""")


def check(page, url, tmp, opus=False):
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.on('dialog', lambda dialog: dialog.accept())
    page.set_default_timeout(12000)
    page.goto(address(url.relative_to(ROOT).as_posix()))
    if opus:
        use_opus(page)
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
    assert not page.is_checked('#resultOn')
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
      // Deterministic timestamps even when headless Chrome throttles captureStream.
      const M=Mediabunny, target=new M.BufferTarget()
      const output=new M.Output({format:new M.Mp4OutputFormat(),target})
      const source=new M.CanvasSource(canvas,{codec:'avc',bitrate:500000})
      output.addVideoTrack(source,{frameRate:30})
      await output.start()
      for(let i=0;i<24;i++){
        g.fillStyle=i%2 ? '#211540' : '#282340'
        g.fillRect(0,0,320,240)
        await source.add(i/30,1/30)
      }
      source.close()
      await output.finalize()
      const files = new DataTransfer()
      files.items.add(new File([target.buffer],'B50-demo.mp4',{type:'video/mp4'}))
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
        # Include a short source for both the lead-in and ending music.
        page.click('#lookTab')
        page.check('#endingOn')
        page.set_input_files('#endingAudio', video_file)
        page.click('#editTab')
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
            return (await v.computePacketStats()).packetCount===642 &&
              Math.abs(await a.computeDuration()-10.7)<.05
          } finally {input.dispose()}
        }""")
        page.click('#lookTab')
        page.click('#removeEndingAudio')
        page.uncheck('#endingOn')
        page.click('#editTab')
    page.click('#previewAll')
    page.wait_for_function('!!titlePreview && !titlePreview.demo')
    page.click('#play')
    assert page.evaluate('!!titlePreview.paused')
    page.click('#previewAll')
    assert page.evaluate("!titlePreview && !playingAll && video.volume===1 && $('titles').hidden")
    page.click('#lookTab')
    page.uncheck('#introOn')
    page.uncheck('#chaptersOn')
    check_ending(page, video_file)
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
    # The previous clip is also 1080p and remains visible until replacement succeeds.
    page.wait_for_function("movies.get(50)?.name==='test.mp4' && video.readyState>=2 && video.videoWidth===1920 && video.videoHeight===1080")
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
    check_range(page)
    page.focus('#seek')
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
    assert page.evaluate("""() => {
        look.resultCard=true
        const ctx=render(50,0).getContext('2d')
        const visible=ctx.getImageData(1400,118,1,1).data[3]===255
        const transparent=ctx.getImageData(620,560,1,1).data[3]===0
        const saved=packLook().resultCard
        look.resultCard=false
        return visible && transparent && saved
    }""")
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
      await ingest(names.map(name=>new File([name],name)))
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
    check_replay(page)
    with page.expect_download() as saved:
        page.click('#save')
    page.reload()
    page.set_input_files('#project', saved.value.path())
    page.wait_for_function("tracks[49].meta.name==='Edited' && !dirty")
    assert page.evaluate('movies.size===0')
    assert page.evaluate("hasReplay() && replay.stamp.ptt==='12.001' && replay.speed===1.5")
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
    assert page.evaluate("""layoutNote({text:'分'.repeat(16)+'FAR'}).lines.at(-1).map(c=>c[0]).join('') === 'FAR'""")
    check_home_replay(page)
    page.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
    check_art(page)
    check_pagination(page)
    assert not errors, errors
    print('OK:', url.name)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--opus', action='store_true', help='test-only alternative for Chromium without AAC')
    args = parser.parse_args()
    with TemporaryDirectory() as dirname, sync_playwright() as playwright:
        browser = launch(playwright)
        for entry in ['src/index.html', 'dist/B50模板工坊.html']:
            tab = browser.new_page()
            check(tab, ROOT / entry, Path(dirname), args.opus)
            tab.close()
        browser.close()
