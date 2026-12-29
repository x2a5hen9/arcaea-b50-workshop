"""Synthetic clips only. Compare the review player and saved chapter marks to the export plan."""
from pathlib import Path
from subprocess import check_output
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from browser_env import address, launch


def media(folder):
    for name, color in [('B50','red'),('B40','blue'),('scene','lime')]:
        check_output(['ffmpeg','-v','error','-f','lavfi','-i',f'color={color}:s=320x180:r=30:d=9',
                      '-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=9',
                      '-c:v','libx264','-c:a','aac',folder/(name+'.mp4')])


def check_player_layout(p):
    for width,height in [(1366,768),(640,360),(390,660),(1920,1080),(1366,768)]:
        p.set_viewport_size(dict(width=width,height=height))
        bounds=p.evaluate("""()=>{
          const d=$('screening'), box=d.getBoundingClientRect();
          const top=$('sceneList').getBoundingClientRect();
          const image=$('screenCanvas').getBoundingClientRect();
          const controls=$('filmControls').getBoundingClientRect();
          return [
            d.scrollTop===0 && d.scrollHeight<=d.clientHeight && d.scrollWidth<=d.clientWidth,
            box.top>=0 && top.top>=box.top && top.bottom<=image.top,
            image.height>100 && image.bottom<=controls.top,
            controls.bottom<=box.bottom && box.bottom<=innerHeight,
          ]
        }""")
        assert all(bounds),(width,height,bounds)


def check(p,entry,folder):
    errors=[]
    p.set_default_timeout(7000)
    p.on('pageerror',lambda e:errors.append(str(e)))
    js,wait=p.evaluate,p.wait_for_function
    p.goto(address(entry))
    p.click('#demo')
    p.set_input_files('#movies',[folder/'B50.mp4',folder/'B40.mp4'])
    wait('!busy && movies.size===2 && video.readyState>=2')
    js("""()=>{
      const f=document.createElement('input');f.id='fixture';f.type='file';
      f.hidden=true;document.body.append(f);
    }""")
    p.set_input_files('#fixture',folder/'scene.mp4')
    js("""()=>{
      const f=$('fixture').files[0],a=tracks[49],b=tracks[39];
      a.meta.name='Song A';
      a.pages=[{text:'page1',start:3,end:4},{text:'page2',start:4,end:5},
               {text:'cut',start:6,end:7}];
      b.meta.name='Song B';
      b.pages=[{text:'end',start:4,end:5.5}];
      b.show=readCue({name:f.name,start:1,end:2},true);
      showFiles.set(b,f);
      look.intro=look.chapters=true;
      setEnding(readEnding({enabled:true,thanks:'Thanks',cues:{
        intro:{name:f.name,start:1,end:6}, ending:{name:f.name,start:1,end:5}
      }}));
      musicFiles.intro=musicFiles.ending=f;
      sync();
    }""")
    p.click('#overview')
    assert js('filmPlan().frames')==1158
    assert js('filmIssues(filmPlan()).length')==0
    assert not p.is_visible('#reviewFilm')
    p.click('#chapterText')
    content=p.input_value('#directoryContent')
    assert content.splitlines()==['00:00  片头','00:07  B50 Song A','00:12  B40 Song B','00:15  鸣谢'],content
    p.select_option('#directoryType','chapters')
    assert '00:10  CHAPTER II B40' in p.input_value('#directoryContent')
    with p.expect_download() as out:
        p.click('#saveDirectory')
    assert out.value.path().read_text('utf-8-sig')==p.input_value('#directoryContent')
    p.keyboard.press('Escape')
    p.keyboard.press('Escape')
    js("""()=>{
      ending.cues.ending.end=2;
      sync();
      window.original=JSON.stringify(projectData());
    }""")
    p.click('#overview')
    assert js('filmIssues(filmPlan()).map(i=>[i.level,i.label])')==[['quiet','片尾音乐']]
    p.click('#watchFilm')
    wait("screening?.item?.kind==='intro' && screening.frame>3")
    p.keyboard.press('Space')
    wait('!screening.playing')
    assert js("screening.pool.get(screening.item.audio).el.paused")
    check_player_layout(p)
    assert js("""()=>{
      const s=screening, a=s.items;
      return a[0].audio.key==='intro' && a[1].audio.start>.59 &&
        a[1].audio===a[2].audio && a[2].audio===a[3].audio &&
        a[3].audio!==a[4].audio && a[5].audio===a[6].audio && a[6].audio===a[7].audio &&
        a[6].audio!==a[6].picture && a[8].audio.key==='ending' &&
        s.plan.frames===movieFrames(s.plan.clips)+s.plan.tail.n
    }""")
    def jump(frame):
        js("""f=>{
          $('filmSeek').value=f;$('filmSeek').dispatchEvent(new Event('input'))
        }""",frame)
        wait(f"screening.last==={frame} && !screening.seek && !screening.wait")
        assert not p.is_visible('#screenHint'),p.inner_text('#screenHint')
    def pixel():
        return js("Array.from(screening.ctx.getImageData(620,560,1,1).data).slice(0,3)")
    jump(480)
    assert pixel()[0]>215,pixel()
    assert abs(js('screening.pool.get(screening.item.audio).el.currentTime')-3.6)<.04
    p.keyboard.press('ArrowRight')
    wait("screening.last===481")
    p.keyboard.press('ArrowLeft')
    wait("screening.last===480")
    jump(505)
    assert js("screening.item.clip.j===1 && !!screening.previous")
    jump(566)
    assert js("screening.item.clip.j===2 && !!screening.previous")
    jump(624)
    assert pixel()[0]>210,pixel()
    jump(798)
    assert pixel()[1]>215,pixel()
    assert js("""()=>{
      const s=screening;
      return Math.abs(s.pool.get(s.item.picture).el.currentTime-1.5)<.04 &&
        Math.abs(s.pool.get(s.item.audio).el.currentTime-3.5)<.04
    }""")
    jump(870)
    assert pixel()[2]>215,pixel()
    jump(918)
    assert pixel()[2]>215,pixel()
    # The four-second credits have one second of music. Let the playhead
    # cross the cutoff, then seek in silence and back into the audible part.
    jump(948)
    js("""()=>{
      const s=screening;
      window.creditMusic=s.pool.get(s.item.audio).el;
      window.lateSeeks=[];
      creditMusic.addEventListener('seeking',()=>{
        if(s.frame>=978) lateSeeks.push(s.frame)
      });
      screenToggle()
    }""")
    wait('screening.last>=1020 && !screening.wait')
    assert js('creditMusic.paused')
    js('()=>{if(screening.playing) screenToggle()}')
    jump(1104)
    assert js('lateSeeks')==[],js('lateSeeks')
    jump(933)
    assert abs(js('creditMusic.currentTime')-1.25)<.04
    js('screenToggle()')
    wait('!creditMusic.paused && creditMusic.volume>0 && creditMusic.currentTime>1.28')
    js('screenToggle()')
    jump(1157)
    assert max(pixel())<4
    assert p.inner_text('#filmClock')=='00:19.28 / 00:19.30'
    p.click('#filmPlay')
    wait("screening.playing && screening.frame>0 && screening.frame<100")
    p.click('#cutNext')
    wait("screening.frame>=180 && screening.frame<240")
    p.click('#cutNext')
    wait("screening.frame>=324 && screening.frame<395")
    p.click('#filmMute')
    wait("screening.muted && !screening.seek && screening.pool.get(screening.item.audio)?.el.muted")
    p.click('#filmPlay')
    jump(490)
    p.click('#filmPlay')
    wait("screening.frame>580 && screening.item.clip.j===2")
    assert js("screening.pool.size<=3")
    p.keyboard.press('Escape')
    wait("!screening")
    assert js("JSON.stringify(projectData())===original && video.paused")
    p.click('#watchFilm')
    p.click('#filmPlay')
    jump(870)
    p.click('#sceneEdit')
    wait('!screening && rank===40 && video.readyState>=2 && !video.seeking')
    assert abs(js("video.currentTime")-4.7)<.04,js('video.currentTime')
    js("""()=>{
      tracks[39].pages[0].end=10;
      tracks[49].pages[0].text='长句'.repeat(15);
      tracks[49].pages[1].text='行\\n'.repeat(14);
      tracks[48].pages=[{text:'未选段'}];
      tracks[47].pages=[{start:1,text:''}];
      sync();
    }""")
    p.click('#overview')
    p.click('#reviewFilm')
    info=p.inner_text('#checkRows')
    for reason in ['阅读偏快','终点超出视频','缺少谱面视频','缺终点','点评未选段','点评超出']:
        assert reason in info, info
    p.locator('#checkRows button').filter(has_text='点评超出').click()
    wait('rank===50 && pg===1 && document.activeElement===$("review")')
    assert not errors,errors
    print('OK:',entry, 'film, cuts, music, seek, chapters, checks, edit',flush=True)


if __name__=='__main__':
    with TemporaryDirectory() as tmp,sync_playwright() as driver:
        folder=Path(tmp)
        media(folder)
        browser=launch(driver)
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            p=browser.new_page(viewport=dict(width=1366,height=768))
            check(p,entry,folder)
            p.close()
        browser.close()
