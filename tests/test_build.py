"""Offline checks. No user data, network or browser needed."""
import csv
import importlib
import io
import tempfile
import subprocess
import sys
import unittest
import zipfile
from unittest.mock import patch
from pathlib import Path

import build

composer = importlib.import_module('视频合成器')


class BuildTest(unittest.TestCase):
    def test_reproducible_package(self):
        with tempfile.TemporaryDirectory() as d:
            first = build.build(Path(d) / 'a')
            second = build.build(Path(d) / 'b')
            self.assertEqual(first.read_bytes(), second.read_bytes())
            with zipfile.ZipFile(first) as z:
                self.assertIsNone(z.testzip())
                self.assertEqual(set(z.namelist()), {
                    'B50模板工坊.html', '使用说明.txt', '视频合成器.py', '启动视频合成器.cmd',
                })
                html = z.read(build.EDITOR).decode('utf-8')
                self.assertIn('Mozilla Public License', html)
                self.assertIn('function makeMP4(', html)
                self.assertNotIn('<script src=', html)
                self.assertNotIn('<link rel="stylesheet"', html)
                self.assertTrue(z.read('启动视频合成器.cmd').startswith(b'@echo off\r\n'))

    def test_tampered_library_rejected(self):
        with self.assertRaises(ValueError):
            with patch.object(Path, 'read_bytes', return_value=b'wrong file'):
                build.vendor('mediabunny.min.js')


class FallbackTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.folder = Path(directory.name)
        for filename in ['B50-first.mp4', 'b01-end.mp4']:
            (self.folder / filename).touch()
        table = io.StringIO()
        csv.writer(table).writerows([
            ['排名', '原片起点秒', '原片终点秒', '叠图', '高', '宽'],
            ['B50', '1.2', '2.3', '01-B50-P01.png', '840', '1120'],
            ['B50', '2.3', '3', '01-B50-P02.png', '840', '1120'],
            ['B49', '', '', '', '', ''],
            ['B1', '0', '2', '50-B01-P01.png', '630', '1120'],
        ])
        data = io.BytesIO()
        with zipfile.ZipFile(data, 'w') as z:
            for name in ['01-B50-P01.png', '01-B50-P02.png', '50-B01-P01.png']:
                # Only the PNG header is inspected before the cancelled probe.
                z.writestr(name, bytes.fromhex('89504e470d0a1a0a 0000000d 49484452 00000780 00000438'))
            z.writestr('剪辑清单.csv', table.getvalue().encode('utf-8-sig'))
        self.pack = zipfile.ZipFile(data)
        self.addCleanup(self.pack.close)

    def test_frame_timing_and_skip(self):
        rows, skipped = composer.plan(self.pack, self.folder, False)
        self.assertEqual(skipped, 1)
        self.assertFalse(any(r['progress'] for r in rows))  # legacy CSV
        self.assertEqual([r['n'] for r in rows], [66, 42, 120])
        self.assertEqual([r['cursor'] for r in rows], [0, 66, 108])
        self.assertEqual(len(composer.plan(self.pack, self.folder, True)[0]), 2)

    def test_overlay_manifest_ambiguity(self):
        header='排名,原片起点秒,原片终点秒,叠图,高,宽'
        row='B50,0,1,50-B01-P01.png,630,1120'
        for label,contents,reason in [
            ('wrong overlay',header+'\n'+row,'B50.*叠图'),
            ('ambiguous columns',header+',排名\n'+row+',B1','重复'),
            ('truncated',header+'\nB50,0','第 2 行'),
            ('bad time',header+'\n'+row.replace(',0,',',?, '),'B50.*时间'),
        ]:
            with self.subTest(case=label), patch.object(self.pack,'read',return_value=contents.encode()):
                with self.assertRaisesRegex(ValueError,reason):
                    composer.plan(self.pack,self.folder,False)
        for duplicate in ['剪辑清单.csv','01-B50-P02.png']:
            with self.subTest(name=duplicate), patch.object(
                    self.pack,'namelist',return_value=self.pack.namelist()+[duplicate]):
                with self.assertRaisesRegex(ValueError,'重复'):
                    composer.plan(self.pack,self.folder,False)

    def test_frame_boundaries(self):
        # Same endpoint rounding as the browser split tool and MP4 exporter.
        for end, frames in [('.092', 6), ('1800.008', 108000), ('.091', None), ('1800.009', None)]:
            with self.subTest(end=end), patch.object(self.pack, 'read', return_value=(
                '排名,原片起点秒,原片终点秒,叠图,高,宽\n'
                f'B50,0,{end},01-B50-P01.png,840,1120\n').encode()):
                if frames is None:
                    with self.assertRaisesRegex(ValueError, '每页时长'):
                        composer.plan(self.pack, self.folder, False)
                else:
                    rows, _ = composer.plan(self.pack, self.folder, False)
                    self.assertEqual(rows[0]['n'], frames)

    def test_cancel_during_probe(self):
        archive = self.folder / 'input.zip'
        archive.write_bytes(self.pack.fp.getvalue())
        children = []
        spawn = subprocess.Popen

        def delayed_probe(command, **kwargs):
            child = spawn([sys.executable, '-c', 'import time; time.sleep(2)'], **kwargs)
            children.append(child)
            return child

        # The request arrives just after the probe is launched.
        with patch.object(composer.subprocess, 'Popen', side_effect=delayed_probe):
            with self.assertRaises(InterruptedError):
                composer.compose(archive, self.folder, self.folder, ff='ffmpeg',
                                 cancelled=lambda: bool(children), log=lambda _: None)
        self.assertEqual(len(children), 1)
        self.assertIsNotNone(children[0].poll())
        self.assertFalse(list(self.folder.glob('b50_*')))
        self.assertFalse(list(self.folder.glob('B50-逐曲*')))

    def test_turn_regions(self):
        rows, _ = composer.plan(self.pack, self.folder, False)
        a, b = rows[:2]
        def center_frame():
            length = composer.turn_mask(self.folder, a, b)
            size = 960 * 540
            with (self.folder / 'turn.gray').open('rb') as stream:
                stream.seek(2 * (length // 2 - 1) * size)
                return stream.read(size)
        self.assertTrue(composer.adjacent(a, b))
        frame = center_frame()
        self.assertEqual(frame[240*960+642], 255)
        self.assertEqual(frame[240*960+120], 0)
        b['a'] += .001
        self.assertFalse(composer.adjacent(a, b))
        frame = center_frame()
        self.assertEqual(frame[240*960+120], 255)
        self.assertEqual(frame[90*960+642], 0)

    def test_skip_workshop_outputs(self):
        for suffix in ['逐曲分析','逐曲分析 (1)','第1页','分表回溯','片尾','B49-衔接','B1','选曲',
                       '试片-20261229-070000-123456','逐曲-20261229-070000-123457']:
            (self.folder/f'B50-{suffix}.mp4').touch()
        pages,_=composer.plan(self.pack,self.folder,False)
        self.assertEqual(pages[0]['source'].name,'B50-first.mp4')
        (self.folder/'B50-first.mp4').unlink()
        with self.assertRaisesRegex(ValueError,'B50 缺视频'):
            composer.plan(self.pack,self.folder,False)

    def test_duplicate_ranks_rejected(self):
        (self.folder / 'B1-copy.mp4').touch()
        with self.assertRaisesRegex(ValueError, '重号'):
            composer.plan(self.pack, self.folder, False)
