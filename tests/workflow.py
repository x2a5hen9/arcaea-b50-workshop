"""50-track end-to-end fixture. Only synthetic cards, tones and test patterns."""
import argparse
import array
import shutil
import sys
import base64
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from zipfile import ZipFile

from playwright.sync_api import sync_playwright
from browser_env import ROOT, address, launch, use_opus

sys.path.insert(0, str(ROOT))
import 视频合成器 as composer


def generate(root):
    root.mkdir(parents=True, exist_ok=True)
    rows = []
    for rank in range(1, 51):
        group = 'missing' if rank in (13,37) else 'initial'
        folder = root / group
        folder.mkdir(exist_ok=True)
        diff = ['FTR','BYD','ETR'][rank%3]
        name = f'Case {rank:02}'
        rows.append(dict(rank=rank,name=name,difficulty=diff,score=9700000+rank*1000,
                         constant=10,ptt=10+rank/100))
        path = folder / f'B{rank:02}-{name} [{diff}].mp4'
        size = ['320x180','320x240','640x360','480x360'][rank%4]
        fps = [24,25,30,50,60][rank%5]
        args = ['ffmpeg','-nostdin','-y','-v','error','-f','lavfi','-i',
                f'testsrc2=s={size}:r={fps}:d=1,hue=h={rank*7}']
        if rank%7:
            rate = 44100 if rank%2 else 48000
            args += ['-f','lavfi','-i',f'sine=frequency={250+rank*10}:sample_rate={rate}:duration=1',
                     '-c:a','aac']
        subprocess.run([*args,'-c:v','libx264','-preset','ultrafast','-crf','29',path],check=True)
    (root/'correction.json').write_text(json.dumps(rows,indent=2),encoding='utf8')


def board(tab, root):
    url = tab.evaluate("""() => {
      const c=document.createElement('canvas'),g=c.getContext('2d')
      c.width=1920;c.height=1750
      g.fillStyle='#191a32';g.fillRect(0,0,c.width,c.height)
      g.fillStyle='#ff00ff';g.fillRect(0,0,1920,400)
      g.fillStyle='white';g.font='bold 48px sans-serif'
      g.fillText('PRIVATE HEADER / SYNTHETIC ONLY',80,200)
      for(let i=0;i<50;i++){
        const x=37+(i%5)*376.5,y=440+Math.floor(i/5)*125
        g.fillStyle='hsl('+i*7+',55%,33%)';g.fillRect(x,y,340,100)
        g.fillStyle='white';g.font='bold 24px sans-serif'
        g.fillText('Case '+String(i+1).padStart(2,'0'),x+15,y+35)
        g.font='18px sans-serif'
        g.fillText('B'+(i+1)+'   '+['FTR','BYD','ETR'][(i+1)%3]+'   '+(9700000+(i+1)*1000),x+15,y+76)
      }
      return c.toDataURL()
    }""")
    (root/'board.png').write_bytes(base64.b64decode(url.split(',')[1]))


def add_files(tab, root, group):
    if group=='initial':
        tab.set_input_files('#folder',(root/group).resolve())
    else:
        tab.set_input_files('#movies',sorted((root/group).glob('*.mp4')))
    count = 48 if group=='initial' else 50
    tab.wait_for_function(f"!busy && movies.size==={count} && $('libCount').textContent.includes('{count} / 50')",
                          timeout=45000)


def audio_order(movie, titles):
    # Measure from decoded samples, independent of track names or UI state.
    samples=array.array('h',subprocess.check_output(['ffmpeg','-v','error','-i',movie,
        '-vn','-ar','48000','-ac','1','-f','s16le','-']))
    cursor = 4*48000 if titles else 0
    silent, tones = [], []
    for rank in range(50,0,-1):
        if titles and rank%10==0:
            cursor+=115200
        for _ in range(2 if rank in (50,41) else 1):
            # Use only the middle 80 ms to exclude the edge fades.
            pcm=samples[cursor+2880:cursor+6720]
            if rank%7==0:
                assert max(map(abs,pcm))<100,('unexpected audio',rank)
                silent.append(rank)
            else:
                crossings=[i for i in range(1,len(pcm)) if pcm[i-1]<=0<pcm[i]]
                assert len(crossings)>10,('missing tone',rank)
                hz=48000*(len(crossings)-1)/(crossings[-1]-crossings[0])
                assert abs(hz-(250+10*rank))<3,('wrong tone',rank,hz)
                tones.append(round(hz))
            cursor+=9600
    assert abs(len(samples)-cursor)<=1024,len(samples)
    print('Decoded PCM: silent B ranks',silent,'tones Hz',tones)


def fallback(archive, root):
    with TemporaryDirectory() as tmp:
        folder=Path(tmp)
        for group in ['initial','missing']:
            for source in (root/group).glob('*.mp4'):
                shutil.copyfile(source,folder/source.name)
        movie=composer.compose(archive,folder,folder,log=lambda _:None)
        stats=json.loads(subprocess.check_output(['ffprobe','-v','error','-count_packets',
            '-show_entries','stream=codec_name,nb_read_packets,duration:chapter=start_time,end_time',
            '-of','json',movie]))
        assert len(stats['chapters'])==50
        assert int(stats['streams'][0]['nb_read_packets'])==624
        assert stats['streams'][1]['codec_name']=='aac'
        print('Fallback: 624 video packets, 50 chapters',stats['streams'][:2])
        audio_order(movie,False)


def check(tab, root, entry, opus, compose):
    errors, outgoing = [], []
    origin = urlsplit(address(entry)).netloc
    def local(route):
        url = urlsplit(route.request.url)
        if url.scheme in ('http','https') and url.netloc!=origin:
            outgoing.append(url.netloc)
            route.abort()
        else:
            route.continue_()
    tab.route('**/*',local)
    tab.on('pageerror',lambda error:errors.append(str(error)))
    tab.on('dialog',lambda dialog:dialog.accept())
    tab.set_default_timeout(8000)
    tab.goto(address(entry))
    tab.context.set_offline(True)
    if opus:
        use_opus(tab)
    board(tab,root)
    tab.set_input_files('#board',root/'board.png')
    tab.wait_for_function('!!atlas && !busy')
    tab.click('#multi')
    tab.click('#aiBtn')
    with tab.expect_download() as grid:
        tab.click('#getGrid')
    grid_bytes=grid.value.path().read_bytes()
    assert int.from_bytes(grid_bytes[16:20],'big')==1700
    assert int.from_bytes(grid_bytes[20:24],'big')==1000
    pixels=subprocess.check_output(['ffmpeg','-v','error','-i',grid.value.path(),'-pix_fmt','rgb24',
                                    '-f','rawvideo','-'])
    assert not any(pixels[i]==255 and pixels[i+1]==0 and pixels[i+2]==255
                   for i in range(0,len(pixels),3))
    assert 'PRIVATE' not in tab.input_value('#promptText')
    print('Offline, header color absent in downloaded grid')
    tab.fill('#aiValue',(root/'correction.json').read_text('utf8'))
    tab.click('#aiApply')
    assert '50 首' in tab.inner_text('#aiApply'),tab.inner_text('#aiNote')
    tab.click('#aiApply')
    tab.wait_for_function("tracks[49].meta.name==='Case 50'")
    add_files(tab,root,'initial')
    assert tab.evaluate("matches.flatMap((m,i)=>m.file?[]:[i+1])")==[13,37]
    tab.click('#findVideos')
    with tab.expect_download() as report:
        tab.click('#missingList')
    missing = report.value.path().read_text('utf-8-sig').splitlines()
    assert len(missing)==2 and missing[0].startswith('B13') and missing[1].startswith('B37')
    print('Import, grid, correction and missing list OK',missing)
    tab.keyboard.press('Escape')
    tab.keyboard.press('Escape')
    tab.click('#lookTab')
    tab.check('#introOn')
    tab.check('#chaptersOn')
    tab.fill('#player','Synthetic')
    tab.click('#editTab')
    for rank in range(50,0,-1):
        tab.fill('#review',f'Fixture B{rank}')
        tab.fill('#clipIn','0.1')
        tab.fill('#clipOut','0.3')
        if rank in [50,41]:
            tab.click('#add')
            assert tab.input_value('#clipIn')=='0.3'
            if rank==41:
                tab.fill('#clipIn','0.6')
            tab.fill('#clipOut','0.5' if rank==50 else '0.8')
            tab.fill('#review','Second page')
        if rank>1:
            tab.click('#next')
    tab.click('#export')
    assert '2 首' in tab.inner_text('#scope')
    tab.keyboard.press('Escape')
    tab.click('#nav [data-r="50"]')
    with tab.expect_download() as saved:
        tab.click('#save')
    data=json.loads(saved.value.path().read_text('utf8'))
    assert data['rank']==50 and data['pg']==0
    assert sum(len(t['pages']) for t in data['tracks'])==52
    assert '.mp4' not in json.dumps(data)
    project=root/'project.json'
    project.write_text(json.dumps(data,ensure_ascii=False),encoding='utf8')
    print('52 pages saved; no local filenames')
    tab.context.set_offline(False)
    tab.reload()
    tab.context.set_offline(True)
    if opus:
        use_opus(tab)
    tab.set_input_files('#project',project)
    tab.wait_for_function("!!atlas && rank===50 && !dirty")
    assert tab.evaluate('movies.size===0 && look.intro && look.chapters')
    tab.click('#multi')
    add_files(tab,root,'initial')
    add_files(tab,root,'missing')
    tab.keyboard.press('Escape')
    tab.wait_for_function('video.readyState>=2')
    assert tab.evaluate("tracks.every((t,i)=>t.ratio===(i%2?'16:9':'4:3'))")
    assert tab.evaluate('movieFrames(withLeads(pagePlan(false),look))')==1584
    tab.evaluate("""() => {
      window.events=[]
      const prior=sync
      sync=()=>{events.push([rank,pg]);prior()}
    }""")
    tab.click('#previewAll')
    try:
        tab.wait_for_function('rank===1 && !playingAll && video.paused',timeout=60000)
    finally:
        print('Preview',tab.evaluate('[rank,pg,video.currentTime,stopAt,playingAll,waitingForSong,events]'))
    expected=[[r,j] for r in range(50,0,-1) for j in range(2 if r in (50,41) else 1)]
    assert tab.evaluate('events')==expected[1:]
    tab.click('#export')
    assert '50 首歌' in tab.inner_text('#scope') and '26.4 秒' in tab.inner_text('#scope')
    tab.evaluate("Object.defineProperty(window,'showSaveFilePicker',{value:undefined})")
    with tab.expect_download(timeout=120000) as result:
        tab.click('#makeMovie')
    movie=result.value.path()
    info=json.loads(subprocess.check_output(['ffprobe','-v','error','-count_packets',
        '-show_entries','stream=codec_name,nb_read_packets,duration,width,height','-of','json',movie]))
    print('MP4',info)
    v,a=info['streams']
    assert v['codec_name']=='h264' and (v['width'],v['height'])==(1920,1080)
    assert int(v['nb_read_packets'])==1584 and abs(float(a['duration'])-26.4)<.05
    assert a['codec_name']==('opus' if opus else 'aac')
    audio_order(movie,True)
    tab.click('#export')
    tab.click('#otherExports summary')
    with tab.expect_download(timeout=45000) as archive:
        tab.click('#batch')
    with ZipFile(archive.value.path()) as pack:
        assert pack.testzip() is None and len(pack.namelist())==53
    if compose:
        fallback(archive.value.path(), root)
    assert not errors and not outgoing,(errors,outgoing)
    print('PASS',entry,'ZIP 52+1, external requests',outgoing)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--opus',action='store_true')
    parser.add_argument('--fallback',action='store_true',help='also render downloaded ZIP with FFmpeg')
    parser.add_argument('--fixtures',type=Path,help='retain generated inputs and project for manual checks')
    parser.add_argument('--entry',choices=['src','dist','both'],default='both')
    args=parser.parse_args()
    with TemporaryDirectory() as tmp, sync_playwright() as driver:
        root=args.fixtures or Path(tmp)
        if args.fixtures and root.exists() and any(root.iterdir()):
            parser.error('--fixtures requires an empty output directory')
        generate(root)
        browser=launch(driver)
        for name,entry in [('src','src/index.html'),('dist','dist/B50模板工坊.html')]:
            if args.entry not in ('both',name):
                continue
            print(entry)
            tab=browser.new_page()
            check(tab,root,entry,args.opus,args.fallback)
            tab.close()
        browser.close()
