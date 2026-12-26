"""Build the offline editor using only the Python standard library."""
import hashlib
import re
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
EDITOR = 'B50模板工坊.html'
EXTRAS = ('使用说明.txt', '视频合成器.py', '启动视频合成器.cmd')
VENDOR = {
    'MPL-2.0.txt': '3f3d9e0024b1921b067d6f7f88deb4a60cbe7a78e76c64e3f1d7fc3b779b9d04',
    'mediabunny.min.js': '444d8b97aae51b9c702b3eba5506ac45b2aee96bc41d9e76525e7fb957bcb65d',
}


def vendor(name):
    data = (ROOT / 'vendor' / name).read_bytes()
    if hashlib.sha256(data).hexdigest() != VENDOR[name]:
        raise ValueError(f'Unexpected dependency contents: {name}')
    return data.decode('utf-8')


def windows(text):
    return text.replace('\n', '\r\n').encode('utf-8')


def editor():
    template = (ROOT / 'src/index.html').read_text('utf-8')
    template = template.replace('<!-- MPL -->', vendor('MPL-2.0.txt'))
    template = template.replace('/* MEDIABUNNY */', vendor('mediabunny.min.js'))
    return windows(template)


def build(destination):
    version = (ROOT / 'VERSION').read_text('ascii').strip()
    if not re.fullmatch(r'\d+\.\d+(?:\.\d+)?', version):
        raise ValueError('Invalid VERSION')
    destination.mkdir(parents=True, exist_ok=True)
    outputs = {EDITOR: editor()}
    for name in EXTRAS:
        path = ROOT / name
        outputs[name] = path.read_bytes() if name.endswith('.txt') else windows(path.read_text('utf-8'))
    archive = destination / f'B50模板工坊-离线版-v{version}.zip'
    with zipfile.ZipFile(archive, 'w') as z:
        for name, data in outputs.items():
            (destination / name).write_bytes(data)
            item = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
            item.create_system = 3
            item.external_attr = 0o100644 << 16
            z.writestr(item, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    return archive


if __name__ == '__main__':
    print(build(ROOT / 'dist'))
