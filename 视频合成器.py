"""B50 模板工坊 · 备用合成器 · Python 3.9+ and FFmpeg. All media stays local."""
import time
import csv, io, re, shutil, subprocess, tempfile, threading, queue, zipfile
from collections import Counter
from itertools import islice
from pathlib import Path
from struct import pack as pack_bytes
from datetime import datetime

HOME = Path(__file__).resolve().parent
FPS = 60
HIDDEN = getattr(subprocess, 'CREATE_NO_WINDOW', 0)

def find_ffmpeg():
    for path in (HOME/'ffmpeg.exe', HOME.parent/'.b50tools'/'ffmpeg.exe'):
        if path.is_file():
            return str(path)
    return shutil.which('ffmpeg') or ''

def require(flag, message):
    if not flag:
        raise ValueError(message)

# Same names as src/core/matching.js. A proof next to B50.mp4 is not a second source.
WORKSHOP_MOVIE = re.compile(r'(?:B[1-9]\d?-(?:第\d{1,2}页|选曲|B[1-9]\d?(?:-衔接)?)|B50-(?:逐曲分析|分表回溯|片尾|(?:试片|逐曲)-\d{8}-\d{6}-\d{6}))(?: ?\(\d+\))?\.mp4', re.I)

def plan(pack, folder, preview):
    files = {}
    for path in folder.iterdir():
        if WORKSHOP_MOVIE.fullmatch(path.name):
            continue
        m = re.match(r'^b(\d+)',path.name,re.I)
        if m and path.is_file() and path.suffix.lower() in {'.mp4','.mkv','.mov','.webm','.m4v','.avi'}:
            files.setdefault(int(m[1]),[]).append(path)
    members=Counter(pack.namelist())
    require('剪辑清单.csv' in members,'请选择工坊生成的叠图 ZIP。')
    require(members['剪辑清单.csv']==1,'ZIP 中有重复的剪辑清单。')
    require(pack.getinfo('剪辑清单.csv').file_size < 500000,'清单过大。')
    reader=csv.DictReader(io.StringIO(pack.read('剪辑清单.csv').decode('utf-8-sig')))
    headers=reader.fieldnames or []
    require(len(set(headers))==len(headers),'剪辑清单有重复列。')
    require({'排名','原片起点秒','原片终点秒','叠图','高','宽'}.issubset(headers),'剪辑清单缺少必要列。')
    rows=list(islice(reader,1001))
    require(0<len(rows)<=1000,'清单页数有误。')
    pages,missing,skipped = [],[],0
    cursor = 0
    for number,row in enumerate(rows,2):
        require(None not in row and None not in row.values(),f'剪辑清单第 {number} 行列数不符。')
        rank = row['排名']
        require(re.fullmatch(r'B([1-9]|[1-4][0-9]|50)',rank),'排名有误。')
        start,end = row['原片起点秒'],row['原片终点秒']
        if not start and not end:
            skipped+=1
            continue
        try:
            a,b=float(start),float(end)
        except ValueError:
            raise ValueError(rank+' 起止时间有误。') from None
        require(0<=a<b<=86400,rank+' 起止时间有误。')
        # Match clipFrames() in the browser, including sub-frame split points.
        n = int(b*FPS+.5)-int(a*FPS+.5)
        require(6<=n<=108000,rank+' 每页时长需在 0.1 秒到 30 分钟之间。')
        name = row['叠图']
        image=re.fullmatch(r'\d{2}-B(\d{2})-P(\d{2})\.png',name)
        require(image and name in members,rank+' 缺少叠图。')
        require(members[name]==1,'ZIP 中有重复叠图 '+name)
        require(int(image[1])==int(rank[1:]),rank+' 与叠图编号不符 '+name)
        require(pack.getinfo(name).file_size<=16000000,rank+' 叠图过大。')
        matches = files.get(int(rank[1:]),[])
        if len(matches)!=1:
            missing.append(rank+(' 重号' if matches else ' 缺视频'))
            continue
        try:
            h,w,review_h=int(row['高']),int(row['宽']),int(row.get('点评高度','642'))
        except ValueError:
            raise ValueError(rank+' 叠图尺寸有误。') from None
        require(h in (630,840) and w==1120,rank+' 叠图规格不支持。')
        require(review_h in (532,642),rank+' 点评高度有误。')
        pages.append(dict(rank=rank,source=matches[0],a=a,b=b,name=name,h=h,n=n,cursor=cursor,
                          review_h=review_h,progress=row.get('页进度')=='1'))
        cursor+=n
        if preview and len(pages)==2:
            break
    require(not missing,'请检查文件名是否以 B 编号开头。'+'、'.join(dict.fromkeys(missing)))
    require(pages,'没有填写起止时间的页面。请先在工坊标出至少一段，重新打包。')
    return pages,skipped

def adjacent(a,b):
    return a['rank']==b['rank'] and a['source']==b['source'] and a['b']==b['a']


def turn_mask(folder,previous,page):
    """Half-resolution mattes for the outgoing frame and the moving page edge."""
    from math import pi, sin
    length=min(24,max(1,int(page['n']*.6)))
    regions=[(607,181,331,page['review_h']//2)]
    if not adjacent(previous,page):
        regions.append((30,round(280-page['h']/4),560,page['h']//2))
    with (folder/'turn.gray').open('wb') as output:
        for frame in range(1,length+1):
            t=frame/length
            ease=t*t*(3-2*t)
            mask=bytearray(960*540)
            light=bytearray(960*540)
            for x,y,w,h in regions:
                tilt=h*.14
                span=max(1,round(min(24,w*.062)*sin(pi*t)))
                ramp=bytes(round(230*(1-k/span)**1.5) for k in range(span))
                for row in range(h):
                    edge=round((w+tilt)*(1-ease)-row*.14)
                    lo,hi=max(0,edge-span),max(0,min(w,edge))
                    pos=(y+row)*960+x
                    mask[pos:pos+hi]=b'\xff'*hi
                    if hi>lo:
                        light[pos+lo:pos+hi]=ramp[lo-edge+span:hi-edge+span]
            output.write(mask)
            output.write(light)
    return length


def turn_graph(folder,previous,page,index,source):
    length=turn_mask(folder,previous,page)
    source+=['-sseof','-0.06','-i',f'part{index-1:04}.mp4',
             '-f','rawvideo','-pixel_format','gray','-video_size','960x1080',
             '-framerate','60','-i','turn.gray']
    return (f';[2:v]reverse,trim=end_frame=1,setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop={length-1}[old];'
            '[3:v]split[mask][edge];'
            '[mask]crop=960:540:0:0,scale=1920:1080,setsar=1[m];'
            '[edge]crop=960:540:0:540,scale=1920:1080,setsar=1[e];'
            f'color=c=0xeeeaff:s=1920x1080:r=60,trim=end_frame={length}[white];'
            '[old][m]alphamerge=shortest=1[outgoing];'
            '[white][e]alphamerge=shortest=1[fold];'
            '[incoming][outgoing]overlay=eof_action=pass[under];'
            '[under][fold]overlay=eof_action=pass,format=yuv420p[v]')


def progress_strip(folder):
    """One still for the whole job. Slide a 1120px crop past the diamond (stage.js)."""
    strip=bytearray()
    for y in range(-10,10):
        line=bytearray(bytes.fromhex('efeaf8ff' if -6<=y<6 else '00000000')*2240)
        if -2<=y<2:
            line[:]=bytes.fromhex('288ba9ff')*1120+bytes.fromhex('b5a6c6ff')*1120
        for x in range(-10,10):
            distance=abs(x+.5)+abs(y+.5)
            if distance<10:
                color='b3fcffff' if distance<3 else '2489a5ff' if distance<8 else 'ffffffff'
                pos=(1120+x)*4
                line[pos:pos+4]=bytes.fromhex(color)
        strip.extend(line)
    (folder/'progress.rgba').write_bytes(strip)


def progress_graph(page,source):
    index=source.count('-i')
    source+=['-f','rawvideo','-pixel_format','rgba','-video_size','2240x20',
             '-framerate',str(FPS),'-i','progress.rgba']
    last=page['n']-1
    top=560+page['h']//2+25-10
    return (f";[{index}:v]tpad=stop_mode=clone:stop={last},"
            f"crop=1120:20:x='1120-round(1120*n/{last})':y=0[rail];"
            f"[picture][rail]overlay=60:{top}:eof_action=pass,format=yuv420p[v]")


def compose(archive, folder, dest, preview=False, ff=None, log=print, cancelled=lambda:False):
    ff = ff or find_ffmpeg()
    require(ff,'找不到 FFmpeg，请将 ffmpeg.exe 放在本工具旁边。')
    archive,folder,dest = map(Path,(archive,folder,dest))
    require(folder.is_dir() and dest.is_dir() and archive.is_file(),'请先选择叠图包、视频目录和保存目录。')
    def check():
        if cancelled():
            raise InterruptedError('已取消')
    with zipfile.ZipFile(archive) as pack, tempfile.TemporaryDirectory(dir=dest,prefix='b50_') as tmp:
        d=Path(tmp)
        pages,skipped=plan(pack,folder,preview)
        total=sum(p['n'] for p in pages)
        log('检查素材，共 %d 页，预计 %.1f 秒'%(len(pages),total/FPS))
        def run(args, probe=False):
            check()
            # ffmpeg -i without an output reports metadata on stderr and exits
            # nonzero. Use the same cancellable process lifecycle as encoding.
            flags=[] if probe else ['-v','error','-xerror','-y']
            report=d/'encode.log'
            with report.open('wb') as out:
                proc=subprocess.Popen([ff,'-nostdin','-hide_banner',*flags,*args],
                    stdout=subprocess.DEVNULL,stderr=out,cwd=d,creationflags=HIDDEN)
                deadline=time.monotonic()+30 if probe else None
                try:
                    while proc.poll() is None:
                        check()
                        if deadline is not None and time.monotonic()>=deadline:
                            raise TimeoutError('读取视频超时，请检查素材。')
                        try:proc.wait(timeout=.25)
                        except subprocess.TimeoutExpired:pass
                finally:
                    if proc.poll() is None:
                        proc.terminate()
                        try:proc.wait(timeout=2)
                        except subprocess.TimeoutExpired:
                            proc.kill()
                            proc.wait()
            check()
            if probe:
                return report.read_text('utf8','replace')
            if proc.returncode:
                raise ValueError('编码失败 '+report.read_text('utf8','replace')[-350:])

        # Reject a bad last page before encoding any earlier pages. Read only
        # the signature and dimensions here. The full read below checks CRC.
        for p in pages:
            check()
            with pack.open(p['name']) as stream:
                header=stream.read(24)
            require(header==b'\x89PNG\r\n\x1a\n\0\0\0\rIHDR'+pack_bytes('>II',1920,1080),
                    p['name']+' 需要 1920 × 1080 的 PNG。')
        probes={}
        for p in pages:
            check()
            f=p['source']
            if f not in probes:
                raw=run(['-i',str(f.resolve())],probe=True)
                m=re.search(r'Duration: (\d+):(\d+):([0-9.]+)',raw)
                require(m and 'Video:' in raw,'读不到视频 '+f.name)
                dur=3600*int(m[1])+60*int(m[2])+float(m[3])
                probes[f]=(dur,'Audio:' in raw)
            require(p['b']<=probes[f][0]+.03,p['rank']+' 的终点超过视频长度。')
        if any(p['progress'] for p in pages):
            progress_strip(d)
        entries=['ffconcat version 1.0']
        chapters=[';FFMETADATA1']
        with (d/'audio.pcm').open('wb') as pcm:
            for i,p in enumerate(pages):
                log('%d / %d　%s　%s'%(i+1,len(pages),p['rank'],p['source'].name))
                n=p['n']
                first=i==0 or pages[i-1]['rank']!=p['rank']
                if first:
                    end=next((q['cursor'] for q in pages[i+1:] if q['rank']!=p['rank']),total)
                    chapters+=['[CHAPTER]','TIMEBASE=1/60','START='+str(p['cursor']),'END='+str(end),'title='+p['rank']]
                (d/'art.png').write_bytes(pack.read(p['name']))
                h=p['h']
                # Anchor both streams to the first page and advance by emitted frames.
                if first or not adjacent(pages[i-1],p):
                    anchor=p
                seek=anchor['a']+(p['cursor']-anchor['cursor'])/FPS
                # Decode up to one extra second so low-rate frames spanning a
                # cut are available, then discard the same lead on both tracks.
                lead=min(FPS,int(seek*FPS))
                # FFmpeg duration arguments reject scientific notation.
                offset=f'{max(0,seek-lead/FPS):.6f}'
                source=['-ss',offset,'-t',str((lead+n)/FPS+.12),'-i',str(p['source'].resolve()),'-i','art.png']
                # Fit, then pad to the transparent rectangle. Never stretch a wide source.
                # Container duration may include audio long after video ends.
                # Allow two frames for timestamp rounding, not a long freeze.
                graph=(f'[0:v]fps=60:start_time=0,tpad=stop_mode=clone:stop=2,'
                       f'trim=start_frame={lead}:end_frame={lead+n},setpts=N/(60*TB),'
                       f'scale=1120:{h}:force_original_aspect_ratio=decrease:force_divisible_by=2,'
                       'pad=1920:1080:620-iw/2:560-ih/2:black,setsar=1[base];'
                       '[base][1:v]overlay=0:0:eof_action=repeat,format=yuv420p[v]')
                if not first:
                    graph=graph.removesuffix('[v]')+'[incoming]'+turn_graph(d,pages[i-1],p,i,source)
                if p['progress']:
                    graph=graph.removesuffix('[v]')+'[picture]'+progress_graph(p,source)
                audio='[0:a:0]' if probes[p['source']][1] else 'anullsrc=r=48000:cl=stereo,'
                samples=n*800
                fade=min(3360,samples//3)
                graph+=f';{audio}aresample=48000:async=1:first_pts=0,apad,atrim=start_sample={lead*800}:end_sample={lead*800+samples},asetpts=N/SR/TB'
                if i==0 or not adjacent(pages[i-1],p):
                    graph+=f',afade=t=in:ns={fade}'
                if i==len(pages)-1 or not adjacent(p,pages[i+1]):
                    graph+=f',afade=t=out:ss={samples-fade}:ns={fade}'
                graph+='[a]'
                out=f'part{i:04}.mp4'
                run(['-progress','frames.txt',*source,'-filter_complex',graph,'-map','[v]','-an','-c:v','libx264','-preset','veryfast',
                     '-crf','17','-video_track_timescale','60000',out,'-map','[a]','-ac','2','-ar','48000','-f','s16le','part.pcm'])
                # Read the encoder's own final count, without requiring ffprobe.
                counts=re.findall(r'^frame=\s*(\d+)',(d/'frames.txt').read_text('ascii'),re.M)
                require(counts and int(counts[-1])==n,
                        p['rank']+' 画面帧数不足或异常，请检查选段终点和视频轨。')
                require((d/'part.pcm').stat().st_size==samples*4,'音频时长异常 '+p['rank'])
                with (d/'part.pcm').open('rb') as part:shutil.copyfileobj(part,pcm)
                us=round((p['cursor']+n)*1e6/FPS)-round(p['cursor']*1e6/FPS)
                entries.extend([f"file '{out}'",f'duration {us/1e6:.6f}'])
        (d/'list.txt').write_text('\n'.join(entries)+'\n','ascii')
        (d/'meta.txt').write_text('\n'.join(chapters)+'\n','utf8')
        log('写入章节和音轨…')
        run(['-f','concat','-i','list.txt','-f','s16le','-ar','48000','-ac','2','-i','audio.pcm',
             '-f','ffmetadata','-i','meta.txt','-map','0:v','-map','1:a','-map_chapters','2','-c:v','copy',
             '-video_track_timescale','60000','-c:a','aac','-b:a','256k','-movflags','+faststart','out.mp4'])
        target=dest/('B50-'+('试片' if preview else '逐曲')+datetime.now().strftime('-%Y%m%d-%H%M%S-%f.mp4'))
        check()
        (d/'out.mp4').rename(target)
        log('已生成 %d 页'%len(pages)+('' if preview else '，跳过 %d 个未选段页面'%skipped))
        return target


def gui():
    import tkinter as tk
    from tkinter import ttk, filedialog, messagebox
    root=tk.Tk()
    root.title('B50 模板工坊  ·  MP4 合成')
    root.minsize(650,390)
    root.columnconfigure(1,weight=1)
    q=queue.Queue()
    stop=threading.Event()
    running=False
    labels=['叠图 ZIP','谱面视频目录','输出目录','FFmpeg']
    values=[tk.StringVar(value=x) for x in ('','',str(HOME),find_ffmpeg())]
    status=tk.StringVar(value='请选择叠图 ZIP 和谱面所在目录。')
    def browse(i):
        if i in (1,2):
            path=filedialog.askdirectory()
        else:
            path=filedialog.askopenfilename(filetypes=[('叠图包','*.zip')] if i==0 else [('FFmpeg','ffmpeg.exe'),('其他','*')])
        if path:values[i].set(path)
    ttk.Label(root,text='逐曲合成   /   1080p  ·  60 fps',font=('Microsoft YaHei',16)).grid(row=0,columnspan=3,padx=22,pady=18,sticky='w')
    controls=[]
    for i,title in enumerate(labels):
        ttk.Label(root,text=title).grid(row=i+1,column=0,padx=20,pady=5,sticky='w')
        entry=ttk.Entry(root,textvariable=values[i],width=55)
        entry.grid(row=i+1,column=1,sticky='ew')
        btn=ttk.Button(root,text='选择…',command=lambda i=i:browse(i))
        btn.grid(row=i+1,column=2,padx=18)
        controls+=[entry,btn]
    ttk.Label(root,text='文件名用 B 编号开头，例如 B50-曲名.mp4。只合成填了起止时间的页面。\n每次另存新文件。合成只用谱面原声，按 B50 到 B1 排列。').grid(row=5,columnspan=3,padx=20,pady=12,sticky='w')
    ttk.Label(root,textvariable=status,wraplength=615).grid(row=6,columnspan=3,padx=20,pady=8,sticky='w')
    def start(preview):
        nonlocal running
        if running:return
        args=[v.get().strip().strip('"') for v in values]
        if not all(args):return messagebox.showinfo('缺少素材','请填好四项路径。')
        running=True
        stop.clear()
        for widget in controls:widget.configure(state='disabled')
        cancel.configure(state='normal')
        status.set('正在读取清单…')
        def log(s):q.put(('status',s))
        def job():
            try:
                result=compose(*args[:3],preview=preview,ff=args[3],log=log,cancelled=stop.is_set)
                q.put(('done',str(result)))
            except InterruptedError:q.put(('cancel','已取消，临时文件已清理。'))
            except Exception as exc:q.put(('error',str(exc)))
        threading.Thread(target=job,daemon=False).start()
    def poll():
        nonlocal running
        while not q.empty():
            kind,s=q.get()
            if kind=='status':status.set(s);continue
            running=False
            for w in controls:w.configure(state='normal')
            cancel.configure(state='disabled')
            if kind=='error':messagebox.showerror('合成失败',s)
            status.set('已保存到 '+s if kind=='done' else s)
        root.after(150,poll)
    actions=ttk.Frame(root)
    actions.grid(row=7,columnspan=3,pady=14,padx=18,sticky='e')
    for i,title in enumerate(('试合成前两页','合成所有已选段')):
        btn=ttk.Button(actions,text=title,command=lambda i=i:start(i==0))
        btn.pack(side='left',padx=7)
        controls.append(btn)
    cancel=ttk.Button(actions,text='取消',state='disabled',command=stop.set)
    cancel.pack(side='left')
    def close():
        if running:
            stop.set()
            status.set('正在停止，清理后可关闭。')
        else:root.destroy()
    root.protocol('WM_DELETE_WINDOW',close)
    poll()
    root.mainloop()
if __name__=='__main__':
    gui()
