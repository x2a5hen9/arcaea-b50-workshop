"""Optional integration test with synthetic, timestamped media."""
import array
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

import 视频合成器 as composer


def ffmpeg(*args):
    return subprocess.check_output(['ffmpeg', '-v', 'error', *args])


@unittest.skipUnless(shutil.which('ffmpeg'), 'requires FFmpeg with libx264')
class SyncTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if b'libx264 ' not in ffmpeg('-encoders'):
            raise unittest.SkipTest('FFmpeg lacks libx264')

    def test_delayed_audio(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            # A 500 ms delay in the container, with no silent PCM at the head.
            ffmpeg('-f', 'lavfi', '-i', 'color=blue:s=320x180:r=60:d=2',
                   '-itsoffset', '0.5', '-f', 'lavfi', '-i', 'sine=sample_rate=48000:duration=1.5',
                   '-c:v', 'libx264', '-c:a', 'pcm_s16le', root/'B50.mov')
            png = ffmpeg('-f', 'lavfi', '-i', 'color=black@0:s=1920x1080,format=rgba',
                         '-frames:v', '1', '-c:v', 'png', '-f', 'image2pipe', '-')
            archive = root/'test.zip'
            with ZipFile(archive, 'w') as pack:
                pack.writestr('01-B50-P01.png', png)
                pack.writestr('剪辑清单.csv', '排名,原片起点秒,原片终点秒,叠图,高,宽\n'
                              'B50,0.1,1.1,01-B50-P01.png,630,1120\n')
            movie = composer.compose(archive, root, root)
            pcm = array.array('h', ffmpeg('-i', movie, '-ac', '1', '-f', 's16le', '-'))
            onset = next(i for i, sample in enumerate(pcm) if abs(sample) > 500)
            self.assertAlmostEqual(onset/48000, .4, delta=1/60)
            self.assertAlmostEqual(len(pcm), 48000, delta=1024)

    def test_continuous_cut_keeps_pulse(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            # .508 rounds down to frame 30. Restarting audio at .508 skips this pulse.
            ffmpeg('-f', 'lavfi', '-i', 'color=blue:s=320x180:r=60:d=1',
                   '-f', 'lavfi', '-i', "aevalsrc='between(t,0.501,0.507)*sin(6283*t)':s=48000:d=1",
                   '-c:v', 'libx264', '-c:a', 'pcm_s16le', root/'B50.mov')
            png = ffmpeg('-f', 'lavfi', '-i', 'color=black@0:s=1920x1080,format=rgba',
                         '-frames:v', '1', '-c:v', 'png', '-f', 'image2pipe', '-')
            archive = root/'test.zip'
            with ZipFile(archive, 'w') as pack:
                pack.writestr('01-B50-P01.png', png)
                pack.writestr('01-B50-P02.png', png)
                pack.writestr('剪辑清单.csv', '排名,原片起点秒,原片终点秒,叠图,高,宽\n'
                              'B50,0,0.508,01-B50-P01.png,630,1120\n'
                              'B50,0.508,1,01-B50-P02.png,630,1120\n')
            movie = composer.compose(archive, root, root)
            pcm = array.array('h', ffmpeg('-i', movie, '-ac', '1', '-f', 's16le', '-'))
            self.assertGreater(max(pcm[24000:24400]), 5000)
            frames = ffmpeg('-i', movie, '-an', '-vf', 'scale=1:1', '-pix_fmt', 'gray',
                            '-f', 'rawvideo', '-')
            self.assertEqual(len(frames), 60)

    def test_decimal_seek_after_preroll(self):
        # 0.1 + 12/60 - 18/60 is a tiny positive float, not exactly zero.
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            ffmpeg('-f', 'lavfi', '-i', 'color=blue:s=320x180:r=30:d=1',
                   '-c:v', 'libx264', root/'B50.mp4')
            png = ffmpeg('-f', 'lavfi', '-i', 'color=black@0:s=1920x1080,format=rgba',
                         '-frames:v', '1', '-c:v', 'png', '-f', 'image2pipe', '-')
            archive = root/'test.zip'
            with ZipFile(archive, 'w') as pack:
                pack.writestr('01-B50-P01.png', png)
                pack.writestr('01-B50-P02.png', png)
                pack.writestr('剪辑清单.csv', '排名,原片起点秒,原片终点秒,叠图,高,宽\n'
                              'B50,0.1,0.3,01-B50-P01.png,630,1120\n'
                              'B50,0.3,0.5,01-B50-P02.png,630,1120\n')
            movie = composer.compose(archive, root, root)
            frames = ffmpeg('-i', movie, '-an', '-vf', 'scale=1:1', '-pix_fmt', 'gray',
                            '-f', 'rawvideo', '-')
            self.assertEqual(len(frames), 24)

    def test_broken_last_overlay_preflight(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            ffmpeg('-f', 'lavfi', '-i', 'color=blue:s=320x180:r=30:d=1',
                   '-c:v', 'libx264', root/'B50.mp4')
            png = ffmpeg('-f', 'lavfi', '-i', 'color=black@0:s=1920x1080,format=rgba',
                         '-frames:v', '1', '-c:v', 'png', '-f', 'image2pipe', '-')
            archive = root/'test.zip'
            with ZipFile(archive, 'w') as pack:
                pack.writestr('01-B50-P01.png', png)
                pack.writestr('01-B50-P02.png', b'bad')
                pack.writestr('剪辑清单.csv', '排名,原片起点秒,原片终点秒,叠图,高,宽\n'
                              'B50,0.1,0.3,01-B50-P01.png,630,1120\n'
                              'B50,0.3,0.5,01-B50-P02.png,630,1120\n')
            messages=[]
            with self.assertRaises(ValueError) as caught:
                composer.compose(archive,root,root,log=messages.append)
            print('bad last overlay',messages,str(caught.exception))
            self.assertIn('01-B50-P02.png',str(caught.exception))
            self.assertFalse(any(' / ' in msg for msg in messages))
            self.assertFalse(list(root.glob('b50_*')))
            self.assertFalse(list(root.glob('B50-逐曲*')))

    def test_last_partial_frame(self):
        # At 5 fps the final picture spans 1.8 to 2.0. A seek to 1.9 must keep it.
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            ffmpeg('-f', 'lavfi', '-i', 'color=red:s=320x180:r=5:d=2,drawbox=color=blue:t=fill:enable=gte(t\\,1.8)',
                   '-c:v', 'libx264', root/'B50.mp4')
            png = ffmpeg('-f', 'lavfi', '-i', 'color=black@0:s=1920x1080,format=rgba',
                         '-frames:v', '1', '-c:v', 'png', '-f', 'image2pipe', '-')
            archive = root/'test.zip'
            with ZipFile(archive, 'w') as pack:
                pack.writestr('01-B50-P01.png', png)
                pack.writestr('剪辑清单.csv', '排名,原片起点秒,原片终点秒,叠图,高,宽\n'
                              'B50,1.9,2,01-B50-P01.png,630,1120\n')
            movie = composer.compose(archive, root, root)
            rgb = ffmpeg('-i', movie, '-an', '-vf', 'crop=8:8:620:560,scale=1:1',
                         '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-')
            self.assertEqual(len(rgb), 6*3)
            self.assertGreater(min(rgb[2::3]), 200)

    def test_container_outlives_picture(self):
        # The container duration is taken from audio and overstates available video.
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder)
            dest=root  # Prior exports alongside the source must not shadow it.
            ffmpeg('-f','lavfi','-i','color=red:s=320x180:r=30:d=0.5',
                   '-f','lavfi','-i','sine=sample_rate=48000:d=3',
                   '-c:v','libx264','-c:a','aac',root/'B50.mp4')
            png=ffmpeg('-f','lavfi','-i','color=black@0:s=1920x1080,format=rgba',
                       '-frames:v','1','-c:v','png','-f','image2pipe','-')
            archive=root/'test.zip'
            for end in (0.4,0.8,2.5):
                with self.subTest(end=end):
                    with ZipFile(archive,'w') as pack:
                        pack.writestr('01-B50-P01.png',png)
                        pack.writestr('剪辑清单.csv','排名,原片起点秒,原片终点秒,叠图,高,宽,页进度\n'
                                      f'B50,0,{end},01-B50-P01.png,630,1120,1\n')
                    try:
                        movie=composer.compose(archive,root,dest,log=lambda _:None)
                    except ValueError as err:
                        print('end',end,'rejected',err)
                        self.assertGreater(end,0.5)
                        self.assertRegex(str(err),'B50.*画面')
                    else:
                        frames=ffmpeg('-i',movie,'-an','-vf','scale=1:1','-pix_fmt','gray',
                                      '-fps_mode','passthrough','-f','rawvideo','-')
                        print('end',end,'requested',round(60*end),'video frames published',len(frames))
                        self.assertLessEqual(end,0.5)
                        self.assertEqual(len(frames),24)
                    self.assertFalse(list(dest.glob('b50_*')))
                    self.assertEqual(len(list(dest.glob('B50-逐曲*'))),1)
