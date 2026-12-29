"""Decode flashes and pulses from an actual browser export; no external assets."""
import argparse
import array
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright

from browser_env import ROOT, address, launch, use_opus

sys.path.insert(0, str(ROOT))
import 视频合成器 as composer


def ff(*args):
    return subprocess.check_output(['ffmpeg', '-v', 'error', '-nostdin', *args])


def fixture(path):
    # Deliberately use 44.1 kHz, then cross a two-second Web Audio render boundary.
    marks = 'between(t,0.6,0.68)+between(t,2.4,2.48)+between(t,3.5,3.58)'
    ff('-f', 'lavfi', '-i', "color=black:s=320x180:r=60:d=4,drawbox=color=white:t=fill:enable='"+marks+"'",
       '-f', 'lavfi', '-i', "aevalsrc='("+marks+")*0.5*sin(6283*t)':s=44100:d=4",
       '-c:v', 'libx264', '-c:a', 'aac', path)


def check_progress(movie, y):
    # Sample the filled cyan rail, not its white diamond. Tolerate antialiasing
    # and 4:2:0 chroma loss around the moving marker.
    strip = ff('-i',movie,'-an','-vf',f'crop=1120:4:60:{y-2}',
               '-pix_fmt','rgb24','-fps_mode','passthrough','-f','rawvideo','-')
    widths, expected = [], []
    offset = 0
    for count in (84,78,48,42):
        for local in (0,count//2,count-1):
            pos = ((offset+local)*4+2)*1120*3
            row = strip[pos:pos+1120*3]
            widths.append(sum(r<120 and b>r+40 for r,b in zip(row[::3],row[2::3])))
            expected.append(round(1120*local/(count-1)))
        offset += count
    print('page progress in pixels (first, middle, last)',widths)
    assert all(abs(a-b)<24 for a,b in zip(widths,expected)),(widths,expected)


def measure(movie, y):
    rgb = ff('-i', movie, '-an', '-vf', 'crop=8:8:620:560,scale=1:1', '-pix_fmt', 'gray',
             '-fps_mode', 'passthrough', '-f', 'rawvideo', '-')
    pcm = array.array('h', ff('-i', movie, '-vn', '-ac', '1', '-ar', '48000', '-f', 's16le', '-'))
    visual = [i/60 for i, value in enumerate(rgb) if value>160 and (not i or rgb[i-1]<=160)]
    sound = []
    for i in range(0,len(pcm),480):
        if max(map(abs,pcm[i:i+480]))>3000 and (not sound or i/48000-sound[-1]>.2):
            sound.append(i/48000)
    print('frames',len(rgb),'samples',len(pcm),'flashes',visual,'pulses',sound)
    assert len(rgb)==252 and abs(len(pcm)-252*800)<=1024
    assert len(visual)==len(sound)==4
    for expected, flash, pulse in zip([.5,2.3,3.2,3.9],visual,sound):
        assert abs(flash-expected)<.025 and abs(pulse-flash)<.035, (expected,flash,pulse)
    check_progress(movie, y)


def export(tab, source, opus, narrow=False):
    tab.click('#demo')
    if opus:
        use_opus(tab)
    tab.set_input_files('#media',source)
    tab.wait_for_function('video.readyState>=2')
    tab.evaluate("""() => {
      Object.defineProperty(window,'showSaveFilePicker',{value:undefined})
      track().pages=[[.1,1.507],[1.507,2.8],[3,3.8],[3.1,3.8]]
        .map(([start,end])=>({start,end,text:'sync'}))
      go(50,0)
    }""")
    if narrow:
        tab.click('#extras summary')
        tab.select_option('#ratio','4:3')
    y = 1005 if narrow else 900
    tab.click('#export')
    assert '4.2 秒' in tab.inner_text('#scope')
    with tab.expect_download(timeout=30000) as download:
        tab.click('#makeMovie')
    print('Browser MP4')
    measure(download.value.path(), y)
    tab.click('#export')
    tab.click('#otherExports summary')
    with tab.expect_download(timeout=45000) as archive:
        tab.click('#batch')
    print('Browser ZIP to FFmpeg')
    with TemporaryDirectory() as dest:
        movie=composer.compose(archive.value.path(), source.parent, dest)
        measure(movie, y)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--opus',action='store_true')
    args=parser.parse_args()
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        source=Path(tmp)/'B50.mp4'
        fixture(source)
        browser=launch(driver)
        for entry in ['src/index.html','dist/B50模板工坊.html']:
            print(entry)
            tab=browser.new_page()
            tab.on('console',lambda msg:print(msg.text) if msg.type=='error' else None)
            tab.goto(address(entry))
            export(tab,source,args.opus,narrow=entry.startswith('dist/'))
            tab.close()
        browser.close()
