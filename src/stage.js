'use strict';
const palettes = [
  ['#e7f0f6', '#d9d4e9', '#194f69', '#298fa8', '#16243a', '#ffffff'],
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
function font(size, b = false) {
  g.font =
    (b ? '600 ' : '400 ') + size + 'px "Century Gothic","Segoe UI","Microsoft YaHei",sans-serif';
}
function text(s, x, y, size, color, align = 'left', bold = false, w = 1600) {
  font(size, bold);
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
// Measure a page once, including bold runs. Playback and export checks reuse that layout.
const noteCache = new WeakMap();
function layoutNote(page, size = 32) {
  const s = page.text;
  const saved = noteCache.get(page);
  if (saved?.s === s) return saved;
  let lines = [[]],
    width = 0;
  for (const part of s.split(/(\*\*[^*\n]+\*\*)/g)) {
    const b = part.startsWith('**') && part.endsWith('**') && part.length > 4;
    font(size, b);
    for (const ch of b ? part.slice(2, -2) : part) {
      if (ch === '\n') {
        lines.push([]);
        width = 0;
        continue;
      }
      const w = g.measureText(ch).width;
      if ((width + w > 550 && !/[，。！？、；：）”]/.test(ch)) || width + w > 580) {
        lines.push([]);
        width = 0;
      }
      lines.at(-1).push([ch, width, b]);
      width += w;
    }
  }
  if (lines.length > 9 && size === 32) return layoutNote(page, 30);
  if (lines.length > 10 && size === 30) return layoutNote(page, 28);
  const layout = { s, lines, size };
  noteCache.set(page, layout);
  return layout;
}
function note(page, ink, accent) {
  const { lines, size } = layoutNote(page);
  const spacing = Math.min(50, Math.floor(362 / Math.max(1, Math.min(11, lines.length) - 1)));
  for (const [i, chars] of lines.slice(0, 11).entries())
    for (const [ch, d, b] of chars)
      text(ch, 1264 + d, 504 + i * spacing, size, b ? accent : ink, 'left', b);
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
  const name = $('player').value.trim(),
    hasBadge = look.Badge || look.ptt;
  if (!hasBadge && !look.Avatar) {
    text(name, 916, 59, 38, ink, 'center', false, 660);
    return;
  }
  font(38);
  const imageWidth = look.Avatar ? 108 : 0,
    badgeWidth = hasBadge ? 146 : 0;
  const space = name ? 18 : 0,
    width = Math.min(650 - imageWidth - badgeWidth - space * 2, g.measureText(name).width);
  let x =
    916 -
    (width + imageWidth + badgeWidth + space * ((look.Avatar ? 1 : 0) + (hasBadge ? 1 : 0))) / 2;
  if (look.Avatar) {
    const cx = x + 54,
      cy = 56;
    g.save();
    g.shadowColor = '#09052659';
    g.shadowBlur = 10;
    diamond(cx, cy, 56, d);
    g.restore();
    diamond(cx, cy, 53, paper);
    g.save();
    diamond(cx, cy, 50, d);
    g.clip();
    g.drawImage(look.Avatar, cx - 58, cy - 58, 116, 116);
    g.restore();
    x += imageWidth + space;
  }
  if (name) {
    text(name, x, 59, 38, ink, 'left', false, width);
    x += width + space;
  }
  if (look.Badge) g.drawImage(look.Badge, x - 5, 0, 156, 104);
  else if (look.ptt) drawPtt(x + 73, 46, look.ptt, d, m);
}
function drawPtt(x, y, value, d, m) {
  const n = Number(value),
    count = n >= 13 ? 3 : n >= 12.5 ? 2 : n >= 12 ? 1 : 0;
  const base = count === 3 ? '#6c0b36' : count ? '#401851' : d;
  const glint = count === 3 ? '#f25b92' : count ? '#c383df' : m;
  g.save();
  g.translate(x, y);
  const shine = g.createLinearGradient(-30, -45, 28, 43);
  shine.addColorStop(0, glint);
  shine.addColorStop(0.48, base);
  shine.addColorStop(1, glint);
  g.shadowBlur = 11;
  g.shadowColor = base + '80';
  diamond(0, 5, 50, shine);
  g.shadowBlur = 0;
  diamond(0, 5, 45, '#ffffffb0');
  diamond(0, 5, 43, shine);
  const rim = [
    [-77, 0],
    [-59, -25],
    [59, -25],
    [77, 0],
    [59, 25],
    [-59, 25],
  ];
  poly(rim, '#fff');
  g.scale(0.975, 0.94);
  poly(rim, base);
  poly(
    [
      [-76, 0],
      [-59, -24],
      [58, -24],
      [68, -9],
      [-69, 9],
    ],
    '#ffffff1c',
  );
  text(value, 0, 13, 37, '#fff', 'center', true, 122);
  for (let i = 0; i < count; i++) {
    const sx = (i - (count - 1) / 2) * 22;
    const pts = Array.from({ length: 10 }, (_, j) => {
      const a = (Math.PI * j) / 5,
        r = j % 2 ? 4.5 : 10.5;
      return [sx + Math.sin(a) * r, 36 - Math.cos(a) * r];
    });
    g.shadowColor = base;
    g.shadowBlur = 6;
    g.strokeStyle = base;
    g.lineWidth = 2;
    poly(pts, glint);
    g.stroke();
    g.shadowColor = glint;
    g.shadowBlur = 4;
    poly(pts, 'white');
  }
  g.restore();
}
function draw(r = rank, j = pg, live = true) {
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
  g.fillStyle = paper + 'e6';
  g.fillRect(0, 0, 1920, 90);
  line(0, 89, 1920, 89, m + '88', 2);
  text('Player Bests', 58, 60, 44, ink);
  poly(
    [
      [345, 0],
      [540, 0],
      [485, 90],
      [290, 90],
    ],
    d,
  );
  text('B' + r, 414, 62, 46, 'white', 'center', true);
  drawPlayer(ink, paper, d, m);
  for (let i = 0; i < 50; i++) {
    let x = 1310 + 6.45 * i;
    poly(
      [
        [x, 40],
        [x + 4.6, 40],
        [x - 0.4, 53],
        [x - 5, 53],
      ],
      i < r ? m : m + '42',
    );
  }
  text('CHAPTER  ' + chapterNames[ch], 1860, 56, 28, ink, 'right', true);
  // Exact transparent footage aperture, using integer coordinates.
  box(48, Y - 12, 1144, height + 24, paper + 'ae', 12);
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
        m,
      );
    }
  g.clearRect(60, Y, 1120, height);
  if (live && !atlas && video.hidden) demoScene(Y, height);
  if (live && !busy && video.readyState >= 2 && !video.hidden) {
    const z = Math.min(1120 / video.videoWidth, height / video.videoHeight);
    g.drawImage(
      video,
      620 - (video.videoWidth * z) / 2,
      560 - (video.videoHeight * z) / 2,
      video.videoWidth * z,
      video.videoHeight * z,
    );
  }
  box(1214, 128, 662, 213, d + 'e8');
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
  box(1214, 362, 662, row.rating || row.date ? 532 : 642, paper + 'f3', 23);
  diamond(1269, 417, 8, m);
  text('逐曲锐评', 1296, 428, 32, ink, 'left', true);
  text(pad(j + 1) + '  /  ' + pad(row.pages.length), 1824, 426, 24, m, 'right');
  line(1260, 455, 1830, 455, m + '55', 2);
  const n = note(row.pages[j], ink, m);
  if (row.rating || row.date) box(1214, 914, 662, 90, paper + 'e8');
  if (row.rating) {
    text('推荐', 1246, 969, 25, ink);
    for (let i = 0; i < 5; i++) text(i < row.rating ? '★' : '☆', 1325 + 39 * i, 970, 34, m);
  }
  text(row.date.replaceAll('-', '.'), 1835, 971, 31, ink, 'right');
  line(48, 1040, 1876, 1040, m + '70', 1.5);
  diamond(962, 1040, 6, m);
  if (live) {
    previewFold();
    over = n > 11;
    $('hint').className = over ? 'warn' : '';
    $('hint').textContent = over
      ? '多出 ' + (n - 11) + ' 行，请精简或加页。'
      : (row.pages[j].text ? n : 0) + ' / 11 行　·　**高亮**';
    $('one').disabled = over;
    $('geom').textContent = '谱面窗口 1120 × ' + height + '　中心 (620, 560)';
  }
  return n;
}
function render(r, p) {
  const preview = g;
  try {
    g = output.getContext('2d', { willReadFrequently: true });
    if (draw(r, p, false) > 11)
      throw Error('B' + r + ' 第 ' + (p + 1) + ' 页超过 11 行，请先分页。');
    return output;
  } finally {
    g = preview;
  }
}
