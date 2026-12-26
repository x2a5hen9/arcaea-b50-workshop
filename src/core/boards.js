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
function createAtlas(im, format) {
  const a = document.createElement('canvas');
  a.width = 1700;
  a.height = 1000;
  const ctx = a.getContext('2d');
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
