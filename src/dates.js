'use strict';
function updateDates() {
  if (!atlas) return;
  const data = atlas.getContext('2d').getImageData(0, 0, 1700, 1000).data;
  tracks.forEach((t, i) => {
    if (!t.autoDate) return;
    const start = (Math.floor(i / 5) * 100 + 79) * 1700 + (i % 5) * 340 + 279;
    const pixels = new Uint8Array(56 * 14);
    for (let y = 0; y < 14; y++)
      for (let x = 0; x < 56; x++) pixels[y * 56 + x] = data[(start + y * 1700 + x) * 4 + 1];
    t.date = achievementDate(replay.stamp.date, readAge(pixels));
  });
  $('date').value = track().date;
}
