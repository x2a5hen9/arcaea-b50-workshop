"""Offline checks. No user data, network or browser needed."""
import csv
import importlib
import io
import tempfile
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
                z.writestr(name, b'')
            z.writestr('剪辑清单.csv', table.getvalue().encode('utf-8-sig'))
        self.pack = zipfile.ZipFile(data)
        self.addCleanup(self.pack.close)

    def test_frame_timing_and_skip(self):
        rows, skipped = composer.plan(self.pack, self.folder, False)
        self.assertEqual(skipped, 1)
        self.assertEqual([r['n'] for r in rows], [66, 42, 120])
        self.assertEqual([r['cursor'] for r in rows], [0, 66, 108])
        self.assertEqual(len(composer.plan(self.pack, self.folder, True)[0]), 2)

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

    def test_duplicate_ranks_rejected(self):
        (self.folder / 'B1-copy.mp4').touch()
        with self.assertRaisesRegex(ValueError, '重号'):
            composer.plan(self.pack, self.folder, False)
