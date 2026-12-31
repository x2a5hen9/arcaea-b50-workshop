'use strict';
const palettes = [
  ['#e8f2f7', '#d6d0e5', '#493656', '#82619b', '#352b47', '#ffffff'],
  ['#c9e6f0', '#7b89b0', '#174364', '#135c81', '#111d3b', '#f5fbff'],
  ['#f5dde8', '#a784aa', '#562a56', '#953c72', '#421d3a', '#fff7fb'],
  ['#512040', '#aa385a', '#591234', '#ffadc8', '#fff6fb', '#260e24'],
  ['#060c1c', '#29124d', '#231442', '#cab6ff', '#f7f4ff', '#0a0a1c'],
];
function line(x, y, u, v, c, w = 1) {
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(u, v);
  g.strokeStyle = c;
  g.lineWidth = w;
  g.stroke();
}
function poly(points, c) {
  g.fillStyle = c;
  g.beginPath();
  for (const [x, y] of points) g.lineTo(x, y);
  g.closePath();
  g.fill();
}
function diamond(x, y, r, c) {
  poly(
    [
      [x - r, y],
      [x, y - r],
      [x + r, y],
      [x, y + r],
    ],
    c,
  );
}
const readingFace = '"Segoe UI","Microsoft YaHei",sans-serif';
const displayFace = '"Century Gothic","Segoe UI","Microsoft YaHei",sans-serif';
function font(size, b = false, face = b ? readingFace : displayFace) {
  g.font = (b ? '600 ' : '400 ') + size + 'px ' + face;
}
function text(s, x, y, size, color, align = 'left', bold = false, w = 1600, face) {
  font(size, bold, face);
  g.fillStyle = color;
  g.textAlign = align;
  g.fillText(s, x, y, w);
}
function box(x, y, w, h, c, cut = 16) {
  poly(
    [
      [x + cut, y],
      [x + w, y],
      [x + w, y + h - cut],
      [x + w - cut, y + h],
      [x, y + h],
      [x, y + cut],
    ],
    c,
  );
}
function gradient(a, b) {
  let l = g.createLinearGradient(0, 0, 1920, 1080);
  l.addColorStop(0, a);
  l.addColorStop(1, b);
  return l;
}
function sample(r, x, y) {
  g.fillStyle = '#f6f5ff';
  g.fillRect(x, y, 646, 190);
  g.save();
  g.translate(x + 95, y + 95);
  g.beginPath();
  g.rect(-87, -87, 174, 174);
  g.clip();
  let gr = g.createLinearGradient(-75, -75, 80, 80);
  gr.addColorStop(0, '#60e6f6');
  gr.addColorStop(0.5, '#6f52c0');
  gr.addColorStop(1, '#141339');
  g.fillStyle = gr;
  g.fillRect(-90, -90, 180, 180);
  for (let i = 0; i < 15; i++) {
    g.rotate(0.136);
    g.strokeStyle = '#fff8';
    g.lineWidth = 1.5;
    g.strokeRect(-36 - i * 2, -36 - i * 2, 72 + i * 4, 72 + i * 4);
  }
  diamond(0, 0, 32, '#fff');
  diamond(0, 0, 22, '#6456ad');
  g.restore();
  text('Sample   /   ' + pad(r), x + 210, y + 49, 32, '#422e67');
  text('#' + r, x + 615, y + 49, 28, '#807996', 'right');
  text("09'920'000", x + 206, y + 119, 64, '#1b2132');
  text('FUTURE   10.9     /     PTT   12.7000', x + 210, y + 166, 24, '#665883');
}
// A project-wide check needs line counts, not a retained glyph array for
// every page. Both paths use the same wrapping and font selection.
const noteCache = new WeakMap(),
  lineCounts = new WeakMap();
function noteLineCount(page) {
  const saved = noteCache.get(page);
  if (saved?.s === page.text) return saved.lines.length;
  const cached = lineCounts.get(page);
  if (cached?.s === page.text) return cached.count;
  const count = measureNote(page.text, 32, false);
  lineCounts.set(page, { s: page.text, count });
  return count;
}
function layoutNote(page) {
  const saved = noteCache.get(page);
  if (saved?.s === page.text) return saved;
  const layout = measureNote(page.text, 32, true);
  noteCache.set(page, layout);
  lineCounts.delete(page);
  return layout;
}
function measureNote(s, size, full) {
  const lines = full ? [[]] : null,
    normal = new Map(),
    bold = new Map(),
    limit = size === 32 ? 9 : size === 30 ? 10 : Infinity;
  let width = 0,
    count = 1;
  function newline() {
    count++;
    if (full) lines.push([]);
    width = 0;
  }
  // Keep source offsets at legal page cuts in the smallest layout. Canvas widths
  // alone cannot tell us where a styled span starts or ends in the editor.
  const cuts = [];
  let offset = 0;
  for (const part of s.split(/(\*\*[^*\n]+\*\*)/g)) {
    const b = part.startsWith('**') && part.endsWith('**') && part.length > 4;
    const widths = b ? bold : normal;
    function advance(ch) {
      if (!widths.has(ch)) {
        font(size, b, readingFace);
        widths.set(ch, g.measureText(ch).width);
      }
      return widths.get(ch);
    }
    const raw = b ? part.slice(2, -2) : part;
    const begin = offset,
      end = offset + part.length;
    if (b) offset += 2;
    function cut(priority) {
      if (!full || size !== 28) return;
      const at = b && offset === begin + 2 ? begin : b && offset === end - 2 ? end : offset;
      cuts.push({ at, line: count, bold: b && at > begin && at < end, priority });
    }
    for (const token of raw.match(/[A-Za-z0-9]+(?:[.:'_-][A-Za-z0-9]+)*|[\s\S]/gu) || []) {
      if (count > limit) return measureNote(s, size - 2, full);
      if (token.length > 1 && width > 0) {
        const word = Array.from(token).reduce((sum, ch) => sum + advance(ch), 0);
        if (word <= 550 && width + word > 550) {
          cut(0);
          newline();
        }
      }
      for (const ch of token) {
        if (ch === '\n') {
          cut(2);
          offset++;
          newline();
          continue;
        }
        const w = advance(ch);
        if ((width + w > 550 && !/[，。！？、；：）”]/.test(ch)) || width + w > 580) {
          cut(0);
          newline();
        }
        if (full) lines.at(-1).push([ch, width, b]);
        width += w;
        offset += ch.length;
        if (/[。！？；!?]/.test(ch)) cut(1);
      }
    }
    offset = end;
  }
  if (count > limit) return measureNote(s, size - 2, full);
  return full ? { s, lines, size, cuts } : count;
}
function note(page, ink, accent) {
  const { lines, size } = layoutNote(page);
  const spacing = Math.min(50, Math.floor(414 / Math.max(1, Math.min(11, lines.length) - 1)));
  for (const [i, chars] of lines.slice(0, 11).entries())
    for (const [ch, d, b] of chars)
      text(ch, 1254 + d, 428 + i * spacing, size, b ? accent : ink, 'left', b, 1600, readingFace);
  return lines.length;
}

function demoScene(Y, h) {
  g.save();
  g.translate(60, Y);
  g.scale(1120, h);
  g.beginPath();
  g.rect(0, 0, 1, 1);
  g.clip();
  const sky = g.createLinearGradient(0, 0, 0, 1);
  sky.addColorStop(0, '#12132e');
  sky.addColorStop(0.46, '#7963bc');
  sky.addColorStop(0.75, '#efb8c5');
  sky.addColorStop(1, '#b38ac4');
  g.fillStyle = sky;
  g.fillRect(0, 0, 1, 1);
  for (let i = 0; i < 115; i++)
    diamond(((i * 71) % 113) / 113, ((i * 19) % 83) / 120, 0.0009 + (i % 5) * 0.00028, '#ffffffbd');
  for (let i = 0; i < 3; i++) {
    g.save();
    g.translate(0.5, 0.41);
    g.rotate(-0.37);
    g.strokeStyle = ['#c4bde880', '#eeefff44', '#fff8'][i];
    g.lineWidth = 0.0015;
    g.beginPath();
    g.ellipse(0, 0, 0.29 + 0.09 * i, 0.24 + 0.05 * i, 0.05, 0, Math.PI * 2);
    g.stroke();
    g.restore();
  }
  for (let i = 0; i < 13; i++) {
    const x = i / 12;
    poly(
      [
        [x - 0.17, 1],
        [x, 0.38 + 0.2 * Math.sin(i * 43) + 0.04 * (i % 3)],
        [x + 0.14, 1],
      ],
      i % 2 ? '#1b215a87' : '#38346e76',
    );
  }
  for (const side of [-1, 1]) {
    poly(
      [
        [0.5, 0.46],
        [0.5 + side * 0.08, 0.46],
        [0.5 + side * 0.6, 1],
        [0.5, 1],
      ],
      '#242244e8',
    );
    for (let i = 0; i < 3; i++)
      line(0.5 + side * 0.04 * i, 0.46, 0.5 + side * 0.3 * i, 1, '#dfd2ffcc', 0.002);
  }
  for (let i = 0; i < 8; i++) {
    let k = (i * 0.133) ** 2;
    line(0.42 - 0.52 * k, 0.46 + 0.54 * k, 0.58 + 0.52 * k, 0.46 + 0.54 * k, '#b0add961', 0.0018);
  }
  for (const [x, y, w, c] of [
    [0.38, 0.73, 0.21, '#76f7fc'],
    [0.57, 0.54, 0.1, '#ffafe5'],
    [0.7, 0.88, 0.26, '#ffc3ff'],
  ])
    line(x - w / 2, y, x + w / 2, y, c, 0.014);
  line(0, 0.84, 1, 0.84, '#d5c4ff', 0.006);
  diamond(0.5, 0.84, 0.016, '#fffffd');
  g.restore();
  text('谱面预览', 620, Y + h * 0.26, 43, '#ffffff', 'center');
  text('D E M O', 620, Y + h * 0.26 + 48, 22, '#d6cdff', 'center');
}
function drawPlayer(ink, paper, d, m) {
  const name = $('player').value.trim();
  const avatar = look.Avatar,
    badge = look.Badge || look.ptt;
  const slot = avatar ? (badge ? 184 : 116) : badge ? 158 : 0;
  const gap = slot && name ? 20 : 0;
  g.save();
  font(32);
  g.letterSpacing = '-1.15px';
  const width = Math.min(660 - slot - gap, g.measureText(name).width);
  const start = 916 - (width + gap + slot) / 2;
  if (name) text(name, start, 42, 32, ink, 'left', false, width);
  g.restore();
  const x = start + width + gap;
  if (avatar) {
    g.save();
    g.shadowColor = '#13082388';
    g.shadowBlur = 8;
    diamond(x + 57, 39, 58, d);
    g.shadowBlur = 0;
    diamond(x + 57, 39, 56, paper);
    g.clip();
    g.drawImage(avatar, x + 1, -17, 112, 112);
    g.restore();
  }
  if (!badge) return;
  const cx = x + (avatar ? 112 : 79),
    cy = avatar ? 66 : 43;
  if (look.Badge) g.drawImage(look.Badge, cx - 69, cy - 46, 138, 92);
  else {
    g.save();
    g.translate(cx, cy);
    if (avatar) g.scale(0.77, 0.77);
    drawPtt(0, 0, look.ptt, d, m);
    g.restore();
  }
}
function pageProgress(ctx, h, progress) {
  const y = 560 + h / 2 + 25;
  const x = 60 + 1120 * Math.min(1, Math.max(0, progress));
  ctx.save();
  ctx.fillStyle = '#efeaf8';
  ctx.fillRect(60, y - 6, 1120, 12);
  ctx.fillStyle = '#b5a6c6';
  ctx.fillRect(60, y - 2, 1120, 4);
  ctx.fillStyle = '#288ba9';
  ctx.fillRect(60, y - 2, x - 60, 4);
  ctx.translate(x, y);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = '#fff';
  ctx.fillRect(-7, -7, 14, 14);
  ctx.fillStyle = '#2489a5';
  ctx.fillRect(-5, -5, 10, 10);
  ctx.fillStyle = '#b3fcff';
  ctx.fillRect(-2, -2, 4, 4);
  ctx.restore();
}
// Keep the video aperture identical in the editor, film player and encoder.
function paintFootage(ctx, source, height) {
  const w = source.displayWidth || source.videoWidth,
    h = source.displayHeight || source.videoHeight;
  if (!w || !h) return;
  const z = Math.min(1120 / w, height / h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(60, 560 - height / 2, 1120, height);
  ctx.clip();
  const box = [620 - (w * z) / 2, 560 - (h * z) / 2, w * z, h * z];
  if (source.draw) source.draw(ctx, ...box);
  else ctx.drawImage(source, ...box);
  ctx.restore();
}
function draw(r = rank, j = pg, live = true, draft = null) {
  const row = tracks[r - 1],
    ch = chapterOf(r),
    theme = look.palette >= 0 ? look.palette : row.theme < 0 ? ch : row.theme;
  const [a, b, d, m, ink, paper] = palettes[theme],
    height = row.ratio === '4:3' ? 840 : 630,
    Y = 560 - height / 2;
  g.clearRect(0, 0, 1920, 1080);
  g.fillStyle = gradient(a, b);
  g.fillRect(0, 0, 1920, 1080);
  for (let i = -9; i < 20; i++) {
    line(0, 148 * i, 1920, 148 * i - 1130, '#fff2');
    line(0, 148 * i, 1920, 148 * i + 1130, '#fff1');
    poly(
      [
        [i * 331, 0],
        [i * 331 + 180, 0],
        [i * 331 - 650, 1080],
      ],
      '#ffffff0e',
    );
  }
  for (let i = 0; i < 90; i++)
    diamond((i * 977) % 1920, (i * 359 + 81) % 1080, 1 + (i % 8 === 0 ? 4 : 1), '#ffffff88');
  if (look.Bg) {
    g.save();
    g.globalAlpha = look.opacity / 100;
    g.drawImage(look.Bg, 0, 0);
    g.restore();
  }
  const dark = theme >= 3;
  titleGlow(1740, 230, 730, dark ? (theme === 4 ? '#863cff72' : '#fa558659') : '#fffefaac');
  titleGlow(20, 870, 590, dark ? '#4374f844' : '#c3f3ff90');
  g.save();
  g.shadowBlur = 15;
  g.shadowColor = '#1d0e344d';
  g.fillStyle = paper + 'e6';
  g.fillRect(0, 0, 1920, 56);
  g.restore();
  for (let x = -180; x < 2100; x += 96) {
    line(x, 0, x + 101, 56, ink + '0f');
    line(x, 56, x + 101, 0, ink + '0f');
  }
  line(0, 55, 1920, 55, m + '77', 1);
  g.save();
  g.letterSpacing = '-1.6px';
  text('Player Bests', 38, 40, 35, ink);
  g.restore();
  const ribbon = g.createLinearGradient(295, 0, 464, 56);
  ribbon.addColorStop(0, d);
  ribbon.addColorStop(0.57, theme === 4 ? '#583786' : theme === 3 ? '#9e4264' : m);
  ribbon.addColorStop(1, d);
  poly(
    [
      [311, 0],
      [481, 0],
      [448, 56],
      [278, 56],
    ],
    ribbon,
  );
  for (const offset of [-7, 177]) line(311 + offset, 0, 278 + offset, 56, m + '80', 1);
  text('B' + r, 379, 40, 35, 'white', 'center', true);
  drawPlayer(ink, paper, d, m);
  for (let i = 0; i < 50; i++) {
    let x = 1270 + 7.6 * i;
    poly(
      [
        [x, 21],
        [x + 5.4, 21],
        [x - 1, 34],
        [x - 6.4, 34],
      ],
      i < r ? m : m + '42',
    );
  }
  text('CHAPTER  ' + chapterNames[ch], 1885, 37, 23, ink, 'right', true);
  // Exact transparent footage aperture, using integer coordinates.
  g.save();
  g.shadowColor = '#0f072c57';
  g.shadowBlur = 23;
  g.shadowOffsetY = 6;
  box(48, Y - 12, 1144, height + 24, paper + 'ce', 12);
  g.restore();
  g.strokeStyle = '#ffffffec';
  g.lineWidth = 3;
  g.strokeRect(54, Y - 6, 1132, height + 12);
  for (let i of [0, 1])
    for (let k of [0, 1]) {
      let x = i ? 1192 : 48,
        y = k ? Y + height + 12 : Y - 12;
      poly(
        [
          [x, y],
          [x + (i ? -32 : 32), y],
          [x, y + (k ? -32 : 32)],
        ],
        dark ? '#e2d3ff' : '#84acbc',
      );
      line(x + (i ? -34 : 34), y, x + (i ? -92 : 92), y, '#ffffffee', 3);
      line(x, y + (k ? -34 : 34), x, y + (k ? -92 : 92), '#ffffffee', 3);
    }
  g.clearRect(60, Y, 1120, height);
  if (live && !atlas && video.hidden) demoScene(Y, height);
  if (live && !busy && video.readyState >= 2 && !video.hidden) {
    paintFootage(g, video, height);
  }
  if (live && !video.hidden && positioned(row.pages[j])) {
    const p = row.pages[j];
    pageProgress(g, height, (video.currentTime - p.start) / (p.end - p.start));
  }
  const panelHeight = row.rating || row.date ? 532 : 642;
  const glass = g.createLinearGradient(1214, 340, 1876, 950);
  glass.addColorStop(0, paper + 'f7');
  glass.addColorStop(0.52, dark ? '#14102ce6' : '#faf8ffea');
  glass.addColorStop(1, paper + 'f9');
  g.save();
  g.shadowColor = '#0a002d47';
  g.shadowBlur = 18;
  g.shadowOffsetY = 6;
  const nativeCard = look.resultCard && atlas && completeInfo(row.meta);
  if (!nativeCard) box(1214, 130, 662, 209, paper + 'c5', 18);
  box(1214, 362, 662, panelHeight, glass, 23);
  if (row.rating || row.date) box(1214, 914, 662, 90, glass, 18);
  g.restore();
  if (nativeCard) drawResultCard(r, d);
  else {
    line(1232, 130, 1876, 130, '#ffffffbb', 2);
    line(1215, 339, 1858, 339, m, 3);
    if (atlas)
      g.drawImage(
        atlas,
        ((r - 1) % 5) * 340,
        Math.floor((r - 1) / 5) * 100,
        340,
        100,
        1222,
        139,
        646,
        190,
      );
    else sample(r, 1222, 139);
  }
  g.save();
  g.beginPath();
  g.rect(1215, 365, 660, panelHeight - 7);
  g.clip();
  for (let i = -1; i < 8; i++) {
    const x = 1170 + i * 118;
    line(x, 362, x + 165, 478, m + '13');
    line(x, 362, x - 165, 478, m + '13');
    line(x, 362 + panelHeight, x + 133, 268 + panelHeight, m + '16');
    line(x, 362 + panelHeight, x - 133, 268 + panelHeight, m + '16');
  }
  g.restore();
  const footer = 362 + panelHeight - 24;
  line(1370, footer, 1708, footer, m + '60', 1.4);
  text(pad(j + 1) + ' / ' + pad(row.pages.length), 1810, footer + 7, 20, ink, 'right');
  diamond(1838, footer, 12, m + 'b0');
  diamond(1838, footer, 9, paper);
  diamond(1838, footer, 5, m);
  line(1214, panelHeight + 358, 1856, panelHeight + 358, gradient('#7ae0ff', m), 4);
  const n = note(draft ?? row.pages[j], ink, m);
  if (row.rating && row.date) {
    line(1586, 926, 1567, 990, m + '56', 1.5);
    diamond(1577, 958, 6, m);
  }
  if (row.rating) {
    text('推荐程度', 1246, 969, 25, ink);
    for (let i = 0; i < 5; i++) text(i < row.rating ? '★' : '☆', 1369 + 36 * i, 970, 32, m);
  }
  text(row.date.replaceAll('-', '.'), 1835, 971, 31, ink, 'right');

  if (live) {
    previewFold();
    over = n > 11;
    reviewHint(row.pages[j], n);
    $('autoPages').hidden = !over;
    $('one').disabled = over;
    $('geom').textContent = '谱面窗口 1120 × ' + height + '　中心 (620, 560)';
  }
  return n;
}
function readingTooFast(page) {
  return (
    positioned(page) && !!page.text.trim() && readingSeconds(page) > page.end - page.start + 0.5
  );
}
function reviewHint(page, n = layoutNote(page).lines.length, hint = $('hint')) {
  const fast = positioned(page) && n <= 11 && page.text.trim() ? readingSeconds(page) : 0;
  const short = fast > 0 && readingTooFast(page);
  const label =
    n > 11
      ? '超出 ' + (n - 11) + ' 行'
      : (page.text ? n : 0) + ' / 11 行' + (short ? '　·　偏快，建议 ' + fast + ' 秒' : '');
  if (hint.textContent !== label) hint.textContent = label;
  hint.className = n > 11 ? 'warn' : short ? 'quick' : '';
}
const readingCache = new WeakMap();
function readingSeconds(page) {
  const cached = readingCache.get(page);
  if (cached?.text === page.text) return cached.seconds;
  const compact = page.text.replace(/\*\*|\s/g, '');
  const units = compact.replace(/[\x00-\x7f]{2}/g, 'a').length;
  const seconds = Math.ceil(units / 8);
  readingCache.set(page, { text: page.text, seconds });
  return seconds;
}
function render(r, p, allowOverflow = false, draft = null) {
  const preview = g;
  try {
    g = output.getContext('2d', { willReadFrequently: true });
    if (draw(r, p, false, draft) > 11 && !allowOverflow)
      throw Error('B' + r + ' 第 ' + (p + 1) + ' 页超过 11 行，请先分页。');
    return output;
  } finally {
    g = preview;
  }
}
