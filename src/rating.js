'use strict';
// The original film used filled outlines with one shared baseline for the badge and its delta.
const ratingGlyphs = [
  'M5 0H13Q18 0 18 5V19Q18 24 13 24H5Q0 24 0 19V5Q0 0 5 0ZM6 3.5Q3.6 3.5 3.6 6V18Q3.6 20.5 6 20.5H12Q14.4 20.5 14.4 18V6Q14.4 3.5 12 3.5Z',
  'M0 3.4L6.5 0H9V24H5.2V4.7L0 7.1Z',
  'M0 0H13Q18 0 18 5V7.3Q18 10 15.1 12.7L6.4 20.5H18V24H0V21L12.5 9.9Q14.4 8.2 14.4 7V5.4Q14.4 3.5 12.4 3.5H0Z',
  'M0 0H13Q18 0 18 5V8Q18 11 15.5 11.9Q18 13 18 16V19Q18 24 13 24H0V20.5H12.3Q14.4 20.5 14.4 18.5V16Q14.4 13.6 12 13.6H3V10.2H12Q14.4 10.2 14.4 8V5.6Q14.4 3.5 12.4 3.5H0Z',
  'M11 0H15V15H18V18.5H15V24H11.4V18.5H0V15ZM4.5 15H11.4V5.7Z',
  'M0 0H18V3.5H3.6V10H12Q18 10 18 15V19Q18 24 13 24H0V20.5H12Q14.4 20.5 14.4 18.5V16Q14.4 13.5 12 13.5H0Z',
  'M18 0V3.5H6Q3.6 3.5 3.6 6V10H13Q18 10 18 15V19Q18 24 13 24H5Q0 24 0 19V5Q0 0 5 0ZM3.6 13.5V18.5Q3.6 20.5 6 20.5H12Q14.4 20.5 14.4 18V16Q14.4 13.5 12 13.5Z',
  'M0 0H18V3.4L6.8 24H2.6L13.9 3.5H0Z',
  'M5 0H13Q18 0 18 5V8Q18 11 15.6 12Q18 13 18 16V19Q18 24 13 24H5Q0 24 0 19V16Q0 13 2.4 12Q0 11 0 8V5Q0 0 5 0ZM6 3.5Q3.6 3.5 3.6 6V8Q3.6 10.3 6 10.3H12Q14.4 10.3 14.4 8V6Q14.4 3.5 12 3.5ZM6 13.7Q3.6 13.7 3.6 16V18Q3.6 20.5 6 20.5H12Q14.4 20.5 14.4 18V16Q14.4 13.7 12 13.7Z',
  'M5 0H13Q18 0 18 5V19Q18 24 13 24H0V20.5H12Q14.4 20.5 14.4 18V14.5H5Q0 14.5 0 9.5V5Q0 0 5 0ZM6 3.5Q3.6 3.5 3.6 6V8.5Q3.6 11 6 11H14.4V6Q14.4 3.5 12 3.5Z',
].map((s) => new Path2D(s));

const ratingPunctuation = {
  '.': new Path2D('M0 19H5V24H0Z'),
  '+': new Path2D('M7.4 3H10.6V10.4H18V13.6H10.6V21H7.4V13.6H0V10.4H7.4Z'),
  '-': new Path2D('M0 10.4H18V13.6H0Z'),
};
function ratingNumber(ctx, value, x, y, badge, outline) {
  const run = new Path2D();
  let width = 0,
    whole = badge;
  for (const ch of value) {
    if (ch === '.') whole = false;
    const sign = ch === '+' || ch === '-';
    const scale = sign ? 0.76 : whole ? 1.34 : 1;
    const glyph = ratingPunctuation[ch] ?? ratingGlyphs[ch];
    run.addPath(glyph, new DOMMatrix([scale, 0, 0, scale, width, (sign ? 12 : 24) * (1 - scale)]));
    width += sign ? 23 : 5 + scale * (ch === '1' ? 9 : ch === '.' ? 5 : 18);
  }
  ctx.save();
  ctx.translate(x, y);
  const fit = Math.min(1, (badge ? 139 : 123) / (width - 5));
  ctx.scale(fit, fit);
  ctx.translate(-(width - 5) / 2, -24);
  ctx.lineJoin = 'round';
  ctx.shadowColor = outline;
  ctx.shadowBlur = 7;
  ctx.lineWidth = badge ? 10 : 2.4;
  ctx.strokeStyle = outline;
  ctx.stroke(run);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fff';
  ctx.fill(run, 'evenodd');
  ctx.restore();
}
function drawRatingFrame(q, count, base, accent) {
  const final = count === 3;
  if (!count) {
    const fill = q.createLinearGradient(0, -40, 0, 40);
    fill.addColorStop(0, accent);
    fill.addColorStop(0.54, base);
    fill.addColorStop(1, accent);
    const shape = new Path2D('M-40 0L0 -40L40 0L0 40Z');
    q.fillStyle = fill;
    q.fill(shape);
    q.lineWidth = 2;
    q.strokeStyle = '#f8f5ff';
    q.stroke(shape);
    return;
  }
  const path = (s, fill, edge, width = 1) => {
    const a = new Path2D(s);
    q.fillStyle = fill;
    q.fill(a);
    if (edge) {
      q.strokeStyle = edge;
      q.lineWidth = width;
      q.stroke(a);
    }
  };
  const shade = (x, y, X, Y, colors) => {
    let g = q.createLinearGradient(x, y, X, Y);
    colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c));
    return g;
  };
  let tint = final ? '#aa1445' : '#671149';
  let fog = q.createRadialGradient(0, 0, 3, 0, 0, 51);
  fog.addColorStop(0, '#ffbfdd');
  fog.addColorStop(0.68, tint + 'b0');
  fog.addColorStop(1, tint + '00');
  q.fillStyle = fog;
  q.fillRect(-52, -52, 104, 104);
  q.shadowColor = tint;
  q.shadowBlur = 22;
  if (!final) {
    const rim = shade(0, -40, 0, 42, ['#fffaff', '#f5f3ff', '#ca146d', '#600337']);
    let black = q.createLinearGradient(0, -38, 0, 42);
    for (const [k, c] of [
      [0, '#550939'],
      [0.46, '#23142f'],
      [0.5, '#631042'],
      [0.86, '#220527'],
      [1, '#c00061'],
    ])
      black.addColorStop(k, c);
    path('M-40 0L0 -40L40 0L0 40Z', black, rim, 3.5);
    q.shadowBlur = 0;
    path('M-36 1L-21 14H-9L0 29L9 14H21L36 1L0 39Z', '#c70b6138', '#e8498f78', 1.2);
  } else {
    path(
      'M-39 -5L-5 -39Q0 -44 5 -39L39 -5Q44 0 39 5L5 39Q0 44 -5 39L-39 5Q-44 0 -39 -5Z',
      shade(-32, -35, 15, 45, ['#3a0c29', '#c31655', '#791137', '#f98cb8', '#630029']),
      '#682346',
      2,
    );
    q.shadowBlur = 0;
    path('M-38 0L0 -38L38 0L0 38Z', '#ffffff05', '#ffafcf', 1.3);
  }
  if (final) {
    path('M-32 0L0 -32L32 0L0 32Z', '#fff0f437', '#fff5fd', 1.3);
    q.fillStyle = '#fff7fb';
    q.beginPath();
    q.arc(0, 0, 21, 0, 2 * Math.PI);
    q.fill();
    path('M-20 6Q-4 -22 21 -1Q-1 -17 -20 6 M-20 0Q-3 -17 16 10Q2 -13 -20 0', '#d095a8');
  }
  if (final)
    path(
      'M-45 21L-30 21L-36 17L-15 22L0 33L17 22L46 20L36 27L22 29L16 39L-17 39L-23 31L-45 27L-28 27Z',
      shade(0, 20, 0, 42, ['#72113c', '#ef568f', '#62002e', '#cc3070']),
    );
  if (final) path('M-41 31L-20 29L-23 31L-41 32Z M20 30L41 27L26 31Z', '#ffbbd9a0');
  const stars = final ? [-17, 0, 17] : count === 2 ? [-13, 13] : [0];
  for (const x of stars) {
    q.save();
    q.translate(x, 31);
    q.shadowColor = '#ffebfc';
    q.shadowBlur = 16;
    path('M0 -8L1.9 -2.5L8 -2.5L3.1 1.4L5 7L0 3.5L-5 7L-3.1 1.4L-8 -2.5L-1.9 -2.5Z', '#fff');
    q.restore();
  }
}
// Rasterise once per reading at 4x. The same badge is reused for every frame.
const ratingCache = new Map();
function drawPtt(x, y, value, d, m, opacity = 1) {
  const n = Number(value),
    count = n >= 13 ? 3 : n >= 12.5 ? 2 : n >= 12 ? 1 : 0;
  const key = count ? value : value + d + m;
  let sheet = ratingCache.get(key);
  if (!sheet) {
    sheet = document.createElement('canvas');
    sheet.width = 672;
    sheet.height = 448;
    const ctx = sheet.getContext('2d');
    ctx.scale(4, 4);
    ctx.translate(84, 56);
    ctx.save();
    drawRatingFrame(ctx, count, d, m);
    ctx.restore();
    const digits = document.createElement('canvas');
    digits.width = sheet.width;
    digits.height = sheet.height;
    const pen = digits.getContext('2d');
    pen.scale(4, 4);
    pen.translate(84, 56);
    ratingNumber(pen, value, 0, 9, true, count === 3 ? '#6b082e' : count ? '#4d405b' : d);
    sheet = { frame: sheet, digits };
    if (ratingCache.size >= 12) ratingCache.delete(ratingCache.keys().next().value);
    ratingCache.set(key, sheet);
  }
  g.save();
  g.imageSmoothingQuality = 'high';
  g.drawImage(sheet.frame, x - 84, y - 56, 168, 112);
  g.globalAlpha *= opacity;
  g.drawImage(sheet.digits, x - 84, y - 56, 168, 112);
  g.restore();
}
