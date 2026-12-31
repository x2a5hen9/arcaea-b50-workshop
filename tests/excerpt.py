"""Compare a selected MP4 to the same frames of a complete offline export."""
import argparse
import json
from pathlib import Path
from subprocess import check_output
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from browser_env import address, launch, use_opus


def media(folder):
    for name, color, tone in [('B50', 'crimson', 440), ('B40', 'blue', 880), ('show', 'lime', 220)]:
        check_output(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', f'color={color}:s=320x180:r=30:d=9',
                      '-f', 'lavfi', '-i', f'sine=frequency={tone}:sample_rate=48000:duration=9',
                      '-c:v', 'libx264', '-c:a', 'aac', folder / (name+'.mp4')])


def recording(tab, button, frames, opus):
    tab.evaluate('window.levels=[]')
    with tab.expect_download(timeout=90000) as download:
        tab.click(button)
    tab.wait_for_function('!busy')
    path = download.value.path()
    if button == '#rangeMovie':
        assert tab.evaluate('name=>workshopMovie.test(name)', download.value.suggested_filename)
    info = json.loads(check_output(['ffprobe', '-v', 'error', '-count_packets', '-show_entries',
        'stream=codec_name,nb_read_packets,duration,width,height', '-of', 'json', path]))
    video, audio = info['streams']
    assert (video['width'], video['height'], video['codec_name']) == (1920, 1080, 'h264')
    assert int(video['nb_read_packets']) == frames and abs(float(video['duration'])-frames/60) < .001
    assert audio['codec_name'] == ('opus' if opus else 'aac')
    assert abs(float(audio['duration'])-frames/60) < .05, audio
    raw = check_output(['ffmpeg', '-v', 'error', '-i', path, '-vf', 'scale=96:54:flags=area',
                        '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'])
    levels = tab.evaluate('levels')
    assert len(raw) == frames*96*54*3 and len(levels) == frames
    return raw, levels


def check(tab, entry, folder, opus):
    errs = []
    tab.on('pageerror', lambda e: errs.append(str(e)))
    tab.set_default_timeout(12000)
    tab.goto(address(entry))
    tab.context.set_offline(True)
    tab.click('#demo')
    tab.set_input_files('#movies', [folder/'B50.mp4', folder/'B40.mp4'])
    tab.wait_for_function('!busy && movies.size===2 && video.readyState>=2')
    if opus:
        use_opus(tab)
    tab.evaluate("""()=>{
      const el=document.createElement('input')
      el.type='file'; el.id='fixture'; el.hidden=true; document.body.append(el)
    }""")
    tab.set_input_files('#fixture', folder/'show.mp4')
    tab.evaluate("""()=>{
      const a=tracks[49], b=tracks[39], show=$('fixture').files[0];
      a.pages=[{text:'one',start:7,end:7.6},{text:'two',start:7.6,end:8.2}];
      b.pages=[{text:'three',start:5,end:5.6}];
      b.show=readCue({name:show.name,start:1,end:1.6},true);
      showFiles.set(b,show);
      look.intro=look.chapters=true;
      setEnding(readEnding({enabled:true,thanks:'Thanks',cues:{
        intro:{name:'B40.mp4',start:1,end:4.9,fall:.7},
        ending:{name:'B50.mp4',start:2,end:4,rise:1}
      }}));
      musicFiles.intro=movies.get(40); musicFiles.ending=movies.get(50);
      go(50,0);
      Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true});
      const add=Mediabunny.AudioBufferSource.prototype.add;
      Mediabunny.AudioBufferSource.prototype.add=function(buffer,...args){
        const pcm=buffer.getChannelData(0);
        for(let i=0;i<pcm.length;i+=800){
          let power=0, crossings=0;
          for(let j=i;j<i+800;j++){
            power+=pcm[j]*pcm[j];
            if(j>i && pcm[j]>0 && pcm[j-1]<=0) crossings++;
          }
          levels.push([Math.sqrt(power/800),crossings]);
        }
        return add.call(this,buffer,...args)
      };
      window.original=JSON.stringify(projectData());
    }""")
    print(entry, tab.evaluate('filmPlan().items.map(i=>[i.kind,i.offset,i.n])'))
    tab.click('#export')
    whole, levels = recording(tab, '#makeMovie', 912, opus)
    tab.click('#previewPart')
    tab.select_option('#filmRate', '2')  # preview speed must never alter MP4 output
    tab.select_option('#sceneFrom', '0')
    tab.select_option('#sceneTo', '7')
    frame = 96*54*3
    for start, end in [(223, 260), (425, 462), (458, 477), (596, 695),
                       (605, 755), (639, 662), (676, 694), (840, 846)]:
        if tab.is_enabled('#rangeReset'):
            tab.click('#rangeReset')
        for field, value in [('#rangeIn', start), ('#rangeOut', end)]:
            tab.fill(field, str(value/60))
            tab.press(field, 'Enter')
        tab.wait_for_function(f'screening.last==={end-1} && !screening.seek')
        assert tab.evaluate('[screening.range.start,screening.range.end]') == [start,end]
        video, audio = recording(tab, '#rangeMovie', end-start, opus)
        assert tab.is_visible('#screening') and tab.evaluate('JSON.stringify(projectData())===original')
        assert tab.evaluate('[screening.range.start,screening.range.end]') == [start,end]
        diffs = [sum(abs(a-b) for a,b in zip(video[i*frame:(i+1)*frame],
                        whole[(start+i)*frame:(start+i+1)*frame]))/frame for i in range(end-start)]
        rms = max(abs(a[0]-b[0]) for a,b in zip(audio, levels[start:end]))
        freq = max(abs(a[1]-b[1]) for a,b in zip(audio, levels[start:end]))
        print(start,end,'max frame MAE',round(max(diffs),3),'PCM RMS delta',rms,'cycles',freq)
        assert max(diffs)<3 and rms<.004 and freq<=2
    tab.keyboard.press('Escape')
    tab.wait_for_function('!screening')
    # B40 has no video. It shouldn't block B50, including cancellation and retry.
    tab.evaluate("""()=>{
      movies.delete(40); sync()
      const proto=Mediabunny.CanvasSource.prototype, add=proto.add;
      proto.add=async function(...args){
        const result=await add.call(this,...args)
        if(window.hold){
          window.hold=false
          await new Promise(resolve=>window.resumeEncoder=resolve)
        }
        return result
      }
    }""")
    tab.click('#previewPart')
    tab.select_option('#sceneTo','6')
    tab.click('#rangeMovie')
    hint = tab.inner_text('#screenHint')
    assert 'B40' in hint and not tab.evaluate('busy'), hint
    tab.select_option('#sceneTo','3')
    tab.evaluate('window.hold=true')
    tab.click('#rangeMovie')
    tab.wait_for_function('!!window.resumeEncoder')
    tab.keyboard.press('Escape')
    tab.wait_for_function('!busy && !stopJobRead && !jobWrites')
    assert tab.is_visible('#screening') and '取消' in tab.inner_text('#screenHint')
    assert tab.evaluate('[screening.range.start,screening.range.end]')==[384,456]
    recording(tab, '#rangeMovie', 72, opus)
    tab.evaluate('resumeEncoder()')
    tab.click('#filmPlay')
    tab.wait_for_function('screening.playing && screening.frame>=386')
    tab.keyboard.press('Escape')
    tab.wait_for_function('!screening')
    assert tab.evaluate('JSON.stringify(projectData())===original')
    print('Missing B40 skipped, interrupted B50 exported again, playback resumed')
    assert not errs, errs
    print('PASS',entry,'excerpt clocks, folds, chapters, show, tail, 6 frames, unchanged project')


if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--opus',action='store_true')
    parser.add_argument('--entry',choices=['src','dist','both'],default='both')
    args=parser.parse_args()
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        folder=Path(tmp)
        media(folder)
        browser=launch(driver)
        for name,entry in [('src','src/index.html'),('dist','dist/B50模板工坊.html')]:
            if args.entry not in ('both',name):
                continue
            tab=browser.new_page()
            check(tab,entry,folder,args.opus)
            tab.close()
        browser.close()
