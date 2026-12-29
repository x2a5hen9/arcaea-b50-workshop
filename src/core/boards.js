'use strict';
// All adapters emit cards in rank order, normalized to the same atlas by the importer.
const boardFormats = [
  {
    id: 'yurisaki-b50',
    accepts: (w, h) => w >= 960 && Math.abs(w / h - 1920 / 1750) <= 0.004,
    sourceRect(i, w, h) {
      const col = i % 5,
        row = Math.floor(i / 5);
      return [
        ((37 + col * 376.5) * w) / 1920,
        ((440 + row * 125) * h) / 1750,
        (340 * w) / 1920,
        (100 * h) / 1750,
      ];
    },
  },
];
function boardFormat(w, h) {
  return boardFormats.find((f) => f.accepts(w, h));
}
function createAtlas(im, format, scratch) {
  const a = scratch?.canvas || document.createElement('canvas');
  if (scratch) scratch.clearRect(0, 0, a.width, a.height);
  else {
    a.width = 1700;
    a.height = 1000;
  }
  const ctx = scratch || a.getContext('2d');
  for (let i = 0; i < 50; i++) {
    ctx.drawImage(
      im,
      ...format.sourceRect(i, im.width, im.height),
      (i % 5) * 340,
      Math.floor(i / 5) * 100,
      340,
      100,
    );
  }
  return a;
}

// Check canvas-generated image headers before decoding a whole project. Keep
// the post-decode checks too: a header cannot establish pixel integrity.
function checkImageSize(url, width, height, label) {
  let bytes;
  try {
    const start = url.indexOf(',') + 1;
    bytes = atob(url.slice(start, start + 96).replace(/\s/g, '').slice(0, 48));
  } catch {
    throw Error(label + '无法读取');
  }
  if (bytes.length < 30) throw Error(label + '头部不完整');
  const view = new DataView(Uint8Array.from(bytes, (c) => c.charCodeAt(0)).buffer);
  let w, h;
  if (url.startsWith('data:image/png;') && bytes.startsWith('\x89PNG\r\n\x1a\n\0\0\0\rIHDR')) {
    w = view.getUint32(16);
    h = view.getUint32(20);
  } else if (url.startsWith('data:image/webp;') && bytes.startsWith('RIFF')) {
    const kind = bytes.slice(8, 16);
    if (kind === 'WEBPVP8 ') {
      w = view.getUint16(26, true) & 0x3fff;
      h = view.getUint16(28, true) & 0x3fff;
    } else if (kind === 'WEBPVP8L') {
      const bits = view.getUint32(21, true);
      w = 1 + (bits & 0x3fff);
      h = 1 + ((bits >>> 14) & 0x3fff);
    } else if (kind === 'WEBPVP8X') {
      const size = (p) => 1 + view.getUint16(p, true) + 65536 * view.getUint8(p + 2);
      w = size(24);
      h = size(27);
    }
  }
  if (!w || !h) throw Error(label + '格式有误');
  if (w !== width || h !== height) throw Error(label + '尺寸不符');
}
