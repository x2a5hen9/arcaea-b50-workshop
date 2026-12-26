'use strict';
// Median 7 × 10 brightness profiles for the digits in the horizontal Yurisaki layout.
const numberRefs = Object.entries({
  0: '08dec407e428e2d7000d6e5000b8f40009bf40009ae5000b8c9001e54ea7dc00377610',
  1: '0004820029ef300cb3f400200f400000f400000f400000f400000f400000f300000820',
  2: '26776105a77dc000003f200004f10000bb00009d20009d30008d30006f977734888884',
  3: '6deed6034228e100003f300019d107eff7000026e500001c700001d79a77be34678730',
  4: '004600000d800004f20000aa00002e508b07d008b0d7008b0ffffff700008b00000460',
  5: '48888808c77770880000088676208fcade201000e700000b800001e7a977de14788720',
  6: '06deed35e51241c700000e667610feb9dd2f4001d7e5000b7aa001d63ea7cd10277610',
  7: '377777538888cb00001e600006e10000d800005f20000c900005f20000ca00001b4000',
  8: '3beed80da325e7f4000aad9104e64eeefc0cb205caf40004ff50006e9e979e80577750',
  9: '19eeb20bd42ad0f5001e5f4000c7cb326d82beecd800000d700003f47778e905787500',
}).map(([d, s]) => [d, Uint8Array.from(s, (ch) => parseInt(ch, 16))]);
function readBoardDigits(im) {
  const c = document.createElement('canvas');
  c.width = 470;
  c.height = 184;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(im, 0, -277, 1920, 1750);
  ctx.drawImage(
    im,
    0,
    (1688 * im.height) / 1750,
    im.width,
    (62 * im.height) / 1750,
    0,
    140,
    1920,
    62,
  );
  const data = ctx.getImageData(0, 0, 470, 184).data;
  function digit(x, y) {
    const pixels = [];
    for (let j = -10; j < 10; j += 2)
      for (let i = -7; i < 7; i += 2) {
        const k = ((y + j) * 470 + x + i) * 4;
        let v = 0;
        for (const o of [k, k + 4, k + 1880, k + 1884])
          v += Math.min(data[o], data[o + 1], data[o + 2]);
        pixels.push(v / 4);
      }
    const hi = Math.max(...pixels),
      lo = Math.min(...pixels);
    return pixels.map((p) => Math.round((15 * (p - lo)) / Math.max(50, hi - lo)));
  }
  const nums = (x, y) => [99, 115, 137, 153, 169, 185, 201].map((u) => digit(x + u, y));
  return [
    [45, 61, 77, 93, 121, 137, 165, 181, 202, 218, 241, 257].map((u) => digit(u, 162)),
    nums(200, 31),
    nums(0, 31),
    nums(0, 111),
  ];
}
function readStamp(im) {
  const parts = readBoardDigits(im).map((line) =>
    line
      .map((d) => {
        const [value, error, next] = nearest(d, numberRefs);
        return error < 24 && error < next * 0.73 ? value : '?';
      })
      .join(''),
  );
  const [stamp, ...values] = parts;
  const day =
    stamp.slice(0, 4) +
    '-' +
    stamp.slice(4, 6) +
    '-' +
    stamp.slice(6, 8) +
    'T' +
    stamp.slice(8, 10) +
    ':' +
    stamp.slice(10);
  const date = validDay(day) ? day : '';
  const [ptt, b10, b50] = values.map((s) =>
    /^1\d{6}$/.test(s) ? s.slice(0, 2) + '.' + s.slice(2) : '',
  );
  return { date, ptt, b10, b50 };
}
function validDay(day) {
  if (!/^20\d\d-\d\d-\d\dT\d\d:\d\d$/.test(day)) return false;
  const d = new Date(day + 'Z');
  return Number.isFinite(+d) && d.toISOString().slice(0, 16) === day;
}
// An album cover is a better cross-board identifier than a truncated title.
// Compare the inner jacket, avoiding borders and the card background.
function chartPrints(sheet) {
  return readFeatures(sheet, true).map((feature, i) => {
    const art = feature.art;
    const digits = feature.digits.map((d) => nearest(d, prototypes.digits));

    const score = readScore(digits);
    const floor =
      i === 49
        ? estimatePtt(readConstant(nearest(feature.constant, prototypes.constant)), score)
        : null;
    return {
      art,
      difficulty: feature.difficulty,
      score,
      floor,
    };
  });
}
function jacketDistance(a, b) {
  let distance = 0;
  for (let i = 0; i < a.length; i++) distance += Math.abs(a[i] - b[i]);
  return distance / a.length;
}
function pairCharts(before, after) {
  const costs = after.map((b) =>
    before.map((a) => {
      if (a.difficulty && b.difficulty && a.difficulty !== b.difficulty) return Infinity;
      return jacketDistance(a.art, b.art);
    }),
  );
  const incoming = costs.map((row) => Math.min(...row));
  const outgoing = before.map((_, j) => Math.min(...costs.map((row) => row[j])));
  return after.map((b, i) => {
    const row = costs[i],
      best = incoming[i];
    if (best > 22) return { from: -1, kind: 'entry' };
    const j = row.indexOf(best),
      a = before[j];

    const same =
      best < 14 &&
      best === outgoing[j] &&
      row.every((v, k) => k === j || v > best * 1.5 + 2) &&
      costs.every((r, k) => k === i || r[j] > best * 1.5 + 2);
    if (!same) return { from: -1, kind: 'unknown' };
    const improved = a.score != null && b.score != null && b.score > a.score;
    return { from: j, kind: improved ? 'best' : 'same' };
  });
}

// Keep the exact reading in the table. The in-game badge truncates to thousandths.
function badgeUnits(s) {
  if (!s) return null;
  const [whole, fract = ''] = s.split('.');
  return Number(whole) * 1000 + Number(fract.padEnd(3, '0').slice(0, 3));
}
function replayFloor(current, prev, index) {
  const last = current.prints[49];
  if (!last) return null;
  let floor = last.floor;
  if (
    floor == null &&
    prev &&
    index === 49 &&
    last.score != null &&
    last.score === prev.board.prints[49].score
  )
    floor = prev.floor;
  return floor != null && (!current.stamp.b50 || floor <= Number(current.stamp.b50)) ? floor : null;
}
