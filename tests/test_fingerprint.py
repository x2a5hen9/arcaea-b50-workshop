"""Build in detached directories, with no Git checkout or clock input."""
from pathlib import Path
import re
import shutil
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import build


class FingerprintTest(unittest.TestCase):
    def test_consumed_inputs(self):
        def make(root):
            with patch.object(build,'ROOT',root):
                archive=build.build(root/'dist')
            html=(root/'dist'/build.EDITOR).read_bytes()
            with zipfile.ZipFile(archive) as z:
                self.assertEqual(html,z.read(build.EDITOR))
            found=re.findall(rb'id="buildId" value="(v[0-9.]+ [a-f0-9]{64})"',html)
            self.assertEqual(len(found),1)
            return found[0],archive.read_bytes()

        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)/'含空格 A'
            root.mkdir()
            for folder in ('src','vendor'):
                shutil.copytree(build.ROOT/folder,root/folder)
            for name in ('VERSION',*build.EXTRAS):
                shutil.copyfile(build.ROOT/name,root/name)
            original=make(root)
            root=root.rename(Path(tmp)/'B')
            for file in ('README.md','src/unused.js','.git/HEAD'):
                path=root/file
                path.parent.mkdir(exist_ok=True)
                path.write_text('not used')
            self.assertEqual(original,make(root))
            for name in ('VERSION','src/style.css','src/index.html','src/preview-range.js',*build.EXTRAS):
                with self.subTest(name=name):
                    path=root/name
                    raw=path.read_bytes()
                    path.write_bytes(b'99.12.123' if name=='VERSION' else raw+b'\n')
                    self.assertNotEqual(original[0],make(root)[0])
                    path.write_bytes(raw)
            self.assertEqual(original,make(root))
            print('Detached build, ignored files, moved tree, seven input changes, restored ZIP OK')
