"""Render a short synthetic film and check the actual video frames and audio."""
from array import array
import argparse
from pathlib import Path
from subprocess import check_output
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright
from browser_env import address, launch, use_opus


def ffmpeg(*args):
    return check_output(['ffmpeg', '-v', 'error', *args])


def check(page, entry, folder, opus=False):
    page.set_default_timeout(8000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(address(entry))
    if opus:
        use_opus(page)
    page.click('#demo')
    js, wait = page.evaluate, page.wait_for_function
    js("Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true})")
    page.set_input_files('#media', folder/'B50.mp4')
    wait('video.readyState>=2')
    page.fill('#clipIn', '1.5')
    page.fill('#clipOut', '2')

    def add(button, filename, start, end, show=False):
        page.click('#'+button)
        page.set_input_files('#cueFile', folder/filename)
        wait('!$("cueApply").disabled')
        page.fill('#cueIn', str(start))
        page.fill('#cueOut', str(end))
        if not show:
            page.fill('#cueRise', '0.2')
            page.fill('#cueFall', '0.2')
        page.click('#cueTest')
        wait("cueSession.testing && !cuePlayer.paused")
        page.click('#cueApply')
        wait('!cueSession')

    page.click('#extras > summary')
    add('showCue', 'red.mp4', .2, .7, True)
    page.click('#overview')
    page.locator('#filmChapters button').filter(has_text='曲前演出').click()
    wait("titlePreview?.show?.readyState>=2")
    wait('!titlePreview')
    page.click('#lookTab')
    page.check('#introOn')
    page.uncheck('#chaptersOn')
    page.check('#endingOn')
    page.fill('#endingText', 'Thanks')
    add('introCue', 'tone.wav', .5, 1.5)
    add('pickEndingAudio', 'tone.wav', 0, 1)
    assert js("filmPlan().frames") == 540
    assert js("""()=>{
      const lead=leadFor(50,null,look);
      const split=attachShows([{r:50,lead},{r:50,lead:leadFor(50,50,look)}]);
      const saved=JSON.parse(JSON.stringify(projectData()));
      ending.cues.intro.end=8;
      const extended=attachShow(lead).intro;
      ending.cues.intro.end=1.5;
      if(extended!==450)return false;
      const old=readEnding({audio:'old.wav'});
      return split[0].lead.show===30 && !split[1].lead.show &&
        saved.tracks[49].show.start===.2 && saved.ending.cues.intro.end===1.5 &&
        old.cues.ending.name==='old.wav' && !missingMusic(split,endingPlan(ending));
    }""")
    page.click('#editTab')
    page.click('#export')
    page.click('#thisClip')
    assert page.inner_text('#scope') == '0.5 秒'
    page.click('#allClips')
    movie = folder/('film-'+Path(entry).stem+'.mp4')
    with page.expect_download(timeout=60000) as download:
        page.click('#makeMovie')
    download.value.save_as(movie)
    samples = array('f', ffmpeg('-i', movie, '-ac', '1', '-ar', '48000', '-f', 'f32le', 'pipe:1'))
    assert abs(len(samples)/48000 - 9) < .08
    def rms(t):
        block = samples[round(t*48000):round(t*48000)+1920]
        return (sum(x*x for x in block)/len(block))**.5
    assert rms(.4) > .03 and rms(.04) < rms(.4)*.65 and rms(.95) < rms(.4)*.65
    assert rms(2) < .001 and rms(4.36) > .01 and rms(4.76) > .01
    assert rms(5.45) > .03 and rms(7) < .001
    rgb = ffmpeg('-ss','4.32','-i',movie,'-vf','crop=2:2:960:540','-frames:v','1',
                 '-pix_fmt','rgb24','-f','rawvideo','pipe:1')
    assert rgb[0] > 210 and max(rgb[1:3]) < 40, rgb
    # The same music should run across the replay and credits until overridden.
    js("""async()=>{
      const c=document.createElement('canvas');
      c.width=1700;c.height=1000;
      if(!atlas) atlas=c;
      replay.items=[await replayItem(c.toDataURL('image/webp'),{
        date:'2024-10-10T16:00',ptt:'11.90000'
      })];
      replay.speed=1.5; replay.enabled=true; editEnding();
    }""")
    assert js("musicParts(endingPlan(ending))") == [dict(key='ending', n=540, offset=0)]
    page.click('#lookTab')
    add('replayCue','tone.wav',.5,1.2)
    assert js("musicParts(endingPlan(ending))") == [
        dict(key='replay', n=300, offset=0), dict(key='ending', n=240, offset=300)]
    js("previewEnding(true,endingPlan(ending),4.8)")
    wait("endingPreview?.part.key==='ending' && !endingPreview.audio.paused")
    js("cancelPreview()")
    # Verify a reload neither embeds files nor silently discards the cuts.
    js("""async()=>{
      const data=JSON.parse(JSON.stringify(projectData()));
      dirty=false;
      await openProject(data);
    }""")
    assert js("""track().show?.end===.7 && !showFiles.has(track()) &&
      ending.cues.replay?.start===.5 && missingMusic([],onlyReplayPlan())==='replay' &&
      !Object.keys(musicFiles).length""")
    page.click('#editTab')
    page.set_input_files('#media', folder/'B50.mp4')
    wait('video.readyState>=2')
    page.click('#export')
    assert '缺少曲前演出' in page.inner_text('#scope')
    page.click('#makeMovie')
    page.set_input_files('#cueFile',folder/'red.mp4')
    wait('!$("cueApply").disabled')
    assert float(page.input_value('#cueIn')) == .2 and float(page.input_value('#cueOut')) == .7
    page.click('#cueApply')
    page.click('#export')
    assert '请重新选择片头音乐' in page.inner_text('#scope')
    assert not errors, errors
    print(entry, 'OK', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--opus', action='store_true', help='use Opus on this test page only')
    args = parser.parse_args()
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        folder = Path(tmp)
        ffmpeg('-f','lavfi','-i','color=black:s=320x180:r=30:d=3','-f','lavfi','-i',
               'sine=frequency=440:sample_rate=48000:duration=3','-c:v','libx264','-c:a','aac',folder/'B50.mp4')
        ffmpeg('-f','lavfi','-i','color=red:s=320x180:r=30:d=1','-c:v','libx264',folder/'red.mp4')
        ffmpeg('-f','lavfi','-i','sine=frequency=880:sample_rate=48000:duration=3',folder/'tone.wav')
        browser = launch(driver)
        for entry in ['src/index.html', 'dist/B50模板工坊.html']:
            page = browser.new_page(viewport=dict(width=1440, height=900))
            check(page, entry, folder, args.opus)
            page.close()
        browser.close()
