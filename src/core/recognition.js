'use strict';
// Normal recognition reads card text. Replay uses jackets and only needs the last constant.
const difficultyColors = {
  INS: [39, 47, 119],
  ETR: [83, 58, 110],
  FTR: [115, 47, 99],
  BYD: [148, 33, 56],
};
function readFeatures(canvas, withJackets = false) {
  const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  return Array.from({ length: 50 }, (_, i) => {
    const base = (Math.floor(i / 5) * 100 * 1700 + (i % 5) * 340) * 4;
    function mean(x, y, w, h, c) {
      let sum = 0;
      for (let row = 0; row < h; row++) {
        let o = base + ((row + y) * 1700 + x) * 4 + c;
        for (let col = 0; col < w; col++, o += 4) sum += data[o];
      }
      return sum / (w * h);
    }
    function profile(x, y, n, m, w, h) {
      const a = [];
      for (let row = 0; row < m; row++)
        for (let col = 0; col < n; col++) {
          const lum = mean(x + col * w, y + row * h, w, h, 1);
          a.push(Math.min(15, Math.max(0, Math.round((202 - lum) / 12))));
        }
      return a;
    }
    const strip = [0, 1, 2].map((c) => mean(102, 11, 3, 11, c));
    const art = [];
    if (withJackets) {
      for (let y = 10; y < 90; y += 10)
        for (let x = 11; x < 91; x += 10)
          for (let k = 0; k < 3; k++) art.push(Math.round(mean(x, y, 10, 10, k)));
    }
    const diffs = Object.keys(difficultyColors)
      .map((d) => [Math.hypot(...strip.map((v, i) => v - difficultyColors[d][i])), d])
      .sort((a, b) => a[0] - b[0]);
    return {
      art,
      difficulty: diffs[0][0] < 27 && diffs[1][0] - diffs[0][0] > 4 ? diffs[0][1] : '',
      title: withJackets ? null : profile(110, 6, 60, 5, 3, 4),
      constant: withJackets && i !== 49 ? null : profile(173, 60, 29, 14, 1, 1),
      digits: [100, 118, 143, 161, 179, 204, 222, 240].map((x) => profile(x, 30, 9, 11, 2, 2)),
    };
  });
}
const prototypes = Object.fromEntries(
  Object.entries(cardPatterns).map(([key, items]) => [
    key,
    items.map(([label, s]) => [label, Uint8Array.from(s, (c) => parseInt(c, 16))]),
  ]),
);
function nearest(data, refs) {
  let best = Infinity,
    second = Infinity,
    name = '';
  for (const [label, ref] of refs) {
    let score = 0;
    for (let i = 0; i < data.length; i++) score += (data[i] - ref[i]) ** 2;
    if (score < best) {
      if (label !== name) second = best;
      best = score;
      name = label;
    } else if (label !== name && score < second) second = score;
  }
  return [
    name,
    Math.round((best / data.length) * 100) / 100,
    Math.round((second / data.length) * 100) / 100,
  ];
}
function predict(o) {
  return [
    nearest(o.title, prototypes.title),
    nearest(o.constant, prototypes.constant),
    ...o.digits.map((d) => nearest(d, prototypes.digits)),
  ];
}
// 7.0 fixtures round to four decimals. Below the observed range leave the field blank.
function estimatePtt(constant, score) {
  if (constant == null || !score || score < 8000000) return null;
  const points = Math.min(10000000, score) - 9800000;
  return Math.round((constant * 600000 + 720000 + points * (points < 0 ? 2 : 3)) / 60) / 10000;
}
function readScore(digits) {
  const s = Number(digits.map((d) => d[0]).join(''));
  return s <= 10010000 && s > 0 && digits.every(([, e, next]) => e < 7.5 && e < 0.55 * next)
    ? s
    : null;
}
function readConstant(c) {
  return c[1] < 7.2 && c[1] < 0.95 * c[2] ? Number(c[0]) : null;
}
function readTitle(profile, t, local) {
  const known = t[1] < 2.1 && t[1] < 0.53 * t[2] && !t[0].includes('…');
  if (local.length) {
    const [name, error, next] = nearest(profile, local);
    if (error < 0.45 && error < 0.4 * next && (error === 0 || error < t[1])) return name;
  }
  if (known) return t[0];
  const [label, small, runnerUp] = nearest(profile, prototypes.smallTitle);
  return small < 0.45 && small < 0.4 * runnerUp && small < t[1] ? label : '';
}
function recognize(canvas, local = []) {
  return readFeatures(canvas).map((o) => {
    const [t, c, ...digits] = predict(o);
    const name = readTitle(o.title, t, local);
    const constant = readConstant(c);
    const score = readScore(digits);
    return { name, difficulty: o.difficulty, constant, score, ptt: estimatePtt(constant, score) };
  });
}
