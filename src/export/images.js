'use strict';
// Encode each page immediately and yield between pages, independent of browser idle time.
function encodePage(c) {
  const url = c.toDataURL('image/png');
  if (!url.startsWith('data:image/png;base64,')) throw Error('PNG 编码失败');
  const base = url.slice(url.indexOf(',') + 1);
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(base);
  const raw = atob(base),
    bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
function fileName(r, p) {
  return pad(51 - r) + '-B' + pad(r) + '-P' + pad(p + 1) + '.png';
}
$('one').onclick = async () => {
  $('exports').close();
  try {
    let out = render(rank, pg);
    draw();
    download(new Blob([encodePage(out)], { type: 'image/png' }), fileName(rank, pg));
  } catch (e) {
    draw();
    msg(e.message);
  }
};
// ZIP store mode, UTF-8 file names. PNG bytes are already compressed.
const enc = new TextEncoder(),
  crcTable = Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
    return n >>> 0;
  });
function packer(limit = 0xfffffffe) {
  const parts = [],
    catalog = [];
  let offset = 0,
    catalogSize = 0;
  function block(size, values) {
    const bytes = new Uint8Array(size),
      view = new DataView(bytes.buffer);
    for (const [at, value, width] of values)
      view[width === 4 ? 'setUint32' : 'setUint16'](at, value, true);
    return bytes;
  }
  return {
    add(name, data) {
      const id = enc.encode(name),
        len = data.length;
      const nextOffset = offset + 30 + id.length + len,
        nextCatalog = catalogSize + 46 + id.length;
      if (nextOffset + nextCatalog + 22 > limit)
        throw Error('ZIP 超过 4 GB，请减少页数或简化背景后再打包。');
      let crc = -1;
      for (const n of data) crc = crcTable[(crc ^ n) & 255] ^ (crc >>> 8);
      crc = (crc ^ -1) >>> 0;
      const header = block(30, [
        [0, 0x04034b50, 4],
        [4, 20],
        [6, 2048],
        [12, 33],
        [14, crc, 4],
        [18, len, 4],
        [22, len, 4],
        [26, id.length],
      ]);
      const entry = block(46, [
        [0, 0x02014b50, 4],
        [4, 20],
        [42, offset, 4],
      ]);
      entry.set(header.subarray(4), 6);
      // Let the browser manage completed PNGs without retaining their typed arrays.
      parts.push(new Blob([header, id, data]));
      catalog.push(entry, id);
      offset = nextOffset;
      catalogSize = nextCatalog;
    },
    finish() {
      const count = catalog.length / 2;
      return new Blob(
        [
          ...parts,
          ...catalog,
          block(22, [
            [0, 0x06054b50, 4],
            [8, count],
            [10, count],
            [12, catalogSize, 4],
            [16, offset, 4],
          ]),
        ],
        { type: 'application/zip' },
      );
    },
  };
}
$('batch').onclick = async () => {
  // Blank ranges are allowed for overlays. Check every nonblank range before encoding.
  // Match the fallback CSV reader, including its one-day source limit.
  const bad = pagePlan(false).find((clip) => !validClip(clip) || clip.p.end > 86400);
  if (bad) {
    jumpTo(bad, bad.p.start == null ? 'clipIn' : 'clipOut');
    const reason = !positioned(bad.p)
      ? '请填写完整起止时间或同时留空'
      : bad.p.end > 86400
        ? '叠图清单的终点不能超过 24 小时'
        : '每段时长应在 0.1 秒到 30 分钟之间';
    const text = 'B' + bad.r + ' 第 ' + (bad.j + 1) + ' 页 · ' + reason;
    $('status').textContent = text;
    msg(text);
    return;
  }
  for (let r = 50; r >= 1; r--) {
    const j = tracks[r - 1].pages.findIndex((page) => noteLineCount(page) > 11);
    if (j < 0) continue;
    jumpTo({ r, j }, 'review');
    msg('B' + r + ' 第 ' + (j + 1) + ' 页超过 11 行，请先分页。');
    return;
  }
  $('exports').close();
  video.pause();
  busy = true;
  abort = false;
  const zip = packer(),
    total = tracks.reduce((a, t) => a + t.pages.length, 0);
  let done = 0,
    csv = '\uFEFF序号,排名,页码,叠图,画幅,宽,高,中心X,中心Y,原片起点秒,原片终点秒,点评高度,页进度\r\n';
  $('progress').max = total;
  $('progress').value = 0;
  $('job').showModal();
  try {
    for (let r = 50; r > 0; r--)
      for (let i = 0; i < tracks[r - 1].pages.length; i++) {
        const row = tracks[r - 1],
          p = row.pages[i],
          name = fileName(r, i);
        if (abort) throw Error('已取消打包');
        $('jobInfo').textContent = 'B' + r + '　·　第 ' + (done + 1) + ' / ' + total + ' 张';
        let out;
        try {
          out = render(r, i);
        } catch (e) {
          go(r, i);
          throw e;
        }
        const bytes = encodePage(out);
        zip.add(name, bytes);
        csv +=
          [
            ++done,
            'B' + r,
            i + 1,
            name,
            row.ratio,
            1120,
            row.ratio === '4:3' ? 840 : 630,
            620,
            560,
            p.start ?? '',
            p.end ?? '',
            row.rating || row.date ? 532 : 642,
            1,
          ].join(',') + '\r\n';
        $('progress').value = done;
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    if (abort) throw Error('已取消打包');
    zip.add('剪辑清单.csv', enc.encode(csv));
    const retry = $('retry');
    if (!retry.hidden) URL.revokeObjectURL(retry.href);
    retry.href = URL.createObjectURL(zip.finish());
    retry.download = 'B50-透明叠图-' + done + '页.zip';
    retry.hidden = false;
    $('status').textContent = '已打包 ' + done + ' 张透明叠图和剪辑清单。重新下载请点「导出」。';
  } catch (e) {
    $('status').textContent = e.message;
    msg(e.message);
  } finally {
    busy = false;
    $('job').close();
    sync();
  }
  if (
    done === total &&
    !abort &&
    !$('retry').hidden &&
    $('status').textContent.startsWith('已打包')
  ) {
    $('retry').click();
    msg('ZIP 已导出，可在「导出」中重新下载。');
  }
};
