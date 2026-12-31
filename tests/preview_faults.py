"""Malformed sources, a shortened performance and a rejected play() in bounded preview."""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess

from playwright.sync_api import sync_playwright
from browser_env import address, launch
from screening import media


def check(page,entry,folder):
    errors=[]
    js,wait=page.evaluate,page.wait_for_function
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('dialog',lambda d:d.accept())
    page.goto(address(entry))
    page.click('#demo')
    page.set_input_files('#media',folder/'audio-only.mp4')
    wait('movies.has(50) && video.readyState>=2')
    page.fill('#clipIn','0')
    page.fill('#clipOut','0.4')
    page.click('#previewPart')
    wait('screening?.last===23 && !screening.playing')
    hint=page.inner_text('#screenHint')
    print(entry,'audio-only MP4',repr(hint))
    if '画面' not in hint:
        errors.append('no picture')
    page.keyboard.press('Escape')
    wait('!screening')
    page.set_input_files('#media',folder/'B50.mp4')
    wait("movies.get(50)?.name==='B50.mp4' && video.readyState>=2")
    # A relinked show has only 9 s of media, while the project requests 8.8–9.8.
    js("""()=>{
        const file=movies.get(50)
        track().show=readCue({name:file.name,start:8.8,end:9.8},true)
        showFiles.set(track(),file)
        window.before=JSON.stringify(projectData())
        sync()
    }""")
    page.click('#previewPart')
    page.select_option('#sceneFrom','0')
    page.select_option('#sceneTo','0')
    js("()=>{$('filmSeek').value=40;$('filmSeek').dispatchEvent(new Event('input'))}")
    wait('screening.last===40 && !screening.wait')
    hint=page.inner_text('#screenHint')
    print(entry,'short show',repr(hint))
    if '演出' not in hint:
        errors.append('show duration')
    page.select_option('#sceneFrom','1')
    wait('screening.last===60 && !screening.seek')
    js("""()=>{
        const el=screening.pool.get(screening.item.audio).el
        window.plays=0
        const play=el.play.bind(el)
        el.play=()=>{
            if(++plays===1) return Promise.reject(new DOMException('test','NotAllowedError'))
            return play()
        }
    }""")
    page.click('#filmPlay')
    wait('plays>0 && !screening.playing')
    print(entry,'rejected play',page.inner_text('#screenHint'))
    assert '无法播放' in page.inner_text('#screenHint')
    page.click('#filmPlay')
    wait('!screening.playing && screening.last===83')
    print(entry,'play attempts after retry',js('plays'),repr(page.inner_text('#screenHint')))
    if js('plays')<2 or page.is_visible('#screenHint'):
        errors.append('retry')
    # A click on Loop can also be the user's next play gesture.
    js('window.plays=0')
    page.click('#filmPlay')
    wait('!screening.playing && screening.last===83')
    page.click('#rangeLoop')
    wait('screening.range.loop && screening.playing && screening.last<83')
    page.click('#rangeLoop')
    wait('!screening.playing && screening.last===83')
    print(entry,'play attempts after loop retry',js('plays'),repr(page.inner_text('#screenHint')))
    if js('plays')<2 or page.is_visible('#screenHint'):
        errors.append('loop retry')
    page.keyboard.press('Escape')
    wait('!screening')
    assert js('before===JSON.stringify(projectData()) && !busy')
    return errors


if __name__=='__main__':
    with TemporaryDirectory() as tmp,sync_playwright() as driver:
        folder=Path(tmp)
        media(folder)
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','sine=d=2','-c:a','aac',
                        folder/'audio-only.mp4'],check=True)
        browser=launch(driver)
        errors=[]
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            page=browser.new_page()
            page.set_default_timeout(7000)
            errors.extend(check(page,entry,folder))
            page.close()
        browser.close()
        assert not errors,errors
