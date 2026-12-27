'use strict';
// Only complete metadata gets typeset. Keep the original judgement counts below the score.
const judgementCache = new WeakMap();
function judgementStrip(r) {
  let strips = judgementCache.get(atlas);
  if (!strips) {
    strips = [];
    judgementCache.set(atlas, strips);
  }
  if (strips[r]) return strips[r];
  const i = r - 1;
  const c = document.createElement('canvas');
  c.width = 239;
  c.height = 20;
  const ctx = c.getContext('2d');
  ctx.drawImage(atlas, (i % 5) * 340 + 98, Math.floor(i / 5) * 100 + 77, 239, 20, 0, 0, 239, 20);
  // Blend the grey paper into the panel without recognizing or retyping small digits.
  const image = ctx.getImageData(0, 0, c.width, c.height);
  const p = image.data;
  for (let j = 0; j < p.length; j += 4) {
    const low = Math.min(p[j], p[j + 1], p[j + 2]);
    const high = Math.max(p[j], p[j + 1], p[j + 2]);
    const alpha = Math.min(1, Math.max(0, (196 - low) / 110, (high - low - 12) / 70));
    for (let k = 0; k < 3; k++)
      p[j + k] = Math.max(0, (p[j + k] - 202 * (1 - alpha)) / Math.max(alpha, 0.01));
    p[j + 3] = Math.round(alpha * 255);
  }
  ctx.putImageData(image, 0, 0);
  return (strips[r] = c);
}
// Fit the name to the title band without squeezing the glyphs horizontally.
function resultTitle(name) {
  const width = 472;
  const fits = (s) => g.measureText(s).width <= width;
  for (let size = 36; size >= 28; size -= 2) {
    font(size, false, readingFace);
    if (fits(name)) return { size, lines: [name] };
  }
  const size = 24;
  font(size, false, readingFace);
  const letters = Array.from(name);
  let best,
    cost = Infinity;
  for (let i = 1; i < letters.length; i++) {
    const first = letters.slice(0, i).join('').trimEnd();
    if (!fits(first)) break;
    const second = letters.slice(i).join('').trimStart();
    if (!fits(second)) continue;
    const penalty = /[\s:·—-]/u.test(letters[i - 1]) || /\s/u.test(letters[i]) ? 0 : width;
    const balance = penalty + Math.abs(g.measureText(first).width - g.measureText(second).width);
    if (balance < cost) {
      best = [first, second];
      cost = balance;
    }
  }
  if (best) return { size, lines: best };
  let first = '',
    second = '';
  while (letters.length && fits(first + letters[0])) first += letters.shift();
  while (letters.length && fits(second + letters[0] + '…')) second += letters.shift();
  return { size, lines: [first.trimEnd(), second.trim() + '…'] };
}
function drawResultCard(r, dark) {
  const { name, score, constant, ptt, difficulty } = tracks[r - 1].meta;
  const type = Object.keys(diffNames)
    .find((key) => diffNames[key] === difficulty)
    .toUpperCase();
  const color = {
    PST: '#197394',
    PRS: '#347853',
    FTR: '#771651',
    ETR: '#57437c',
    BYD: '#a51426',
    INS: '#382d95',
  }[difficulty];
  const digits = String(score)
    .padStart(8, '0')
    .replace(/(\d{2})(\d{3})(\d{3})/, "$1'$2'$3");
  const grade = score >= 9900000 ? 'EX+' : score >= 9800000 ? 'EX' : score >= 9500000 ? 'AA' : '';
  const band = g.createLinearGradient(1330, 0, 1876, 0);
  band.addColorStop(0, dark);
  band.addColorStop(0.8, '#251637');
  band.addColorStop(1, dark);
  g.save();
  g.shadowColor = '#10062566';
  g.shadowBlur = 13;
  g.shadowOffsetY = 5;
  box(1245, 91, 631, 130, '#f8f4faee', 13);
  g.shadowBlur = 0;
  g.shadowOffsetY = 0;
  box(1245, 91, 631, 66, band, 0);
  line(1245, 91, 1876, 91, '#ffffffcf', 2);
  g.save();
  g.translate(1291, 155);
  g.rotate(-0.067);
  g.shadowColor = '#08011f80';
  g.shadowBlur = 10;
  g.shadowOffsetY = 5;
  g.fillStyle = 'white';
  g.fillRect(-70, -70, 140, 140);
  g.shadowBlur = 0;
  jacket(r, 0, 0, 134);
  g.restore();
  g.save();
  g.letterSpacing = '-1px';
  const { size, lines } = resultTitle(name);
  lines.forEach((part, i) =>
    text(
      part,
      1384,
      lines.length === 1 ? 124 + Math.round(size / 3) : 118 + i * 28,
      size,
      '#fff',
      'left',
      false,
      472,
      readingFace,
    ),
  );
  g.restore();
  diamond(1397, 188, 14, color);
  diamond(1397, 188, 10, '#ffffff68');
  diamond(1397, 188, 8, color);
  text(type, 1420, 196, 23, color, 'left', true, 127);
  text('定数', 1565, 196, 19, '#574965');
  text(constant.toFixed(1), 1612, 197, 25, '#382e45');
  text('单曲 PTT', 1755, 195, 17, '#574965', 'right');
  text(ptt.toFixed(4), 1860, 198, 25, '#652e71', 'right', 99);
  const bar = [
    [1216, 270],
    [1233, 234],
    [1853, 234],
    [1874, 270],
    [1853, 305],
    [1233, 305],
  ];
  g.shadowColor = '#10062555';
  g.shadowBlur = 10;
  g.shadowOffsetY = 4;
  poly(
    [
      [1233, 265],
      [1853, 265],
      [1840, 340],
      [1247, 340],
    ],
    '#f3f1f7',
  );
  g.shadowBlur = 0;
  g.shadowOffsetY = 0;
  poly(bar, band);
  g.lineWidth = 2;
  g.strokeStyle = '#fff';
  g.stroke();
  text(digits, grade ? 1474 : 1545, 291, 57, '#fff', 'center');
  if (grade) {
    const prism = g.createLinearGradient(1720, 230, 1750, 310);
    prism.addColorStop(0, '#dacde9');
    prism.addColorStop(0.53, '#ffffff');
    prism.addColorStop(1, '#d8cede');
    poly(
      [
        [1682, 269],
        [1744, 225],
        [1806, 269],
        [1744, 309],
      ],
      prism,
    );
    const ink = g.createLinearGradient(0, 250, 0, 286);
    ink.addColorStop(0, '#6d387c');
    ink.addColorStop(0.6, '#806ca0');
    ink.addColorStop(1, '#248ca4');
    text(grade, 1744, 284, 40, ink, 'center', false, 94);
  }
  g.drawImage(judgementStrip(r), 1366, 309, 358, 30);
  g.restore();
}
