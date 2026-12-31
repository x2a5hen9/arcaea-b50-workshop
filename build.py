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
    """Use the same script order in the development page and the offline file."""
    src = ROOT / 'src'
    html = (src / 'index.html').read_text('utf-8')
    css = (src / 'style.css').read_text('utf-8')
    html = html.replace('<link rel="stylesheet" href="style.css" />', f'<style>{css}</style>')

    def inline(match):
        name = match[1]
        if name == '../vendor/mediabunny.min.js':
            notice = (
                '<!-- Mediabunny 1.66.8, MPL-2.0. Sources and distribution: '
                'https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz\n'
                + vendor('MPL-2.0.txt') + '-->\n'
            )
            return notice + '<script>' + vendor('mediabunny.min.js') + '</script>'
        path = (src / name).resolve()
        if src not in path.parents or path.suffix != '.js':
            raise ValueError(f'Unexpected script path: {name}')
        script = path.read_text('utf-8')
        if '</script' in script.lower():
            raise ValueError(f'Escape closing script tags in {name}')
        return f'<script>\n// {name}\n{script}</script>'

    html = re.sub(r'<script src="([^"]+)"></script>', inline, html)
    if '<script src=' in html or '<link rel="stylesheet"' in html or '<!-- Mediabunny' not in html:
        raise ValueError('Incomplete offline build. Check src/index.html')
    return html.encode('utf-8')


def fingerprint(version, outputs):
    """Identify the exact unmarked release payloads, independent of the ZIP container."""
    digest = hashlib.sha256()
    for name, data in [('VERSION', version.encode('ascii')), *outputs.items()]:
        digest.update(name.encode('utf-8') + b'\0')
        digest.update(len(data).to_bytes(8, 'big'))
        digest.update(data)
    return f'v{version} {digest.hexdigest()}'


def build(destination, *, verbose=False):
    version = (ROOT / 'VERSION').read_text('ascii').strip()
    if not re.fullmatch(r'\d+\.\d+(?:\.\d+)?', version):
        raise ValueError('Invalid VERSION')
    destination.mkdir(parents=True, exist_ok=True)
    outputs = {EDITOR: editor()}
    for name in EXTRAS:
        path = ROOT / name
        outputs[name] = path.read_bytes() if name.endswith('.txt') else windows(path.read_text('utf-8'))
    marker = 'id="buildId" value="开发页"'.encode('utf-8')
    if outputs[EDITOR].count(marker) != 1:
        raise ValueError('Missing or ambiguous build fingerprint field')
    label = fingerprint(version, outputs)
    outputs[EDITOR] = outputs[EDITOR].replace(marker, f'id="buildId" value="{label}"'.encode('ascii'))
    archive = destination / f'B50模板工坊-离线版-v{version}.zip'
    with zipfile.ZipFile(archive, 'w') as z:
        for name, data in outputs.items():
            (destination / name).write_bytes(data)
            item = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
            item.create_system = 3
            item.external_attr = 0o100644 << 16
            z.writestr(item, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    if verbose:
        print(label)
    return archive


if __name__ == '__main__':
    print(build(ROOT / 'dist', verbose=True))
