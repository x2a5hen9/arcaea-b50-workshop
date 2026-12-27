'use strict';
// Local, explicitly confirmed corrections only. No score, jacket or player data.
const titleCacheKey = 'b50.correctedTitles';
function savedTitles() {
  try {
    const rows = JSON.parse(localStorage.getItem(titleCacheKey) || '[]');
    return rows
      .slice(-150)
      .filter(
        (row) =>
          Array.isArray(row) &&
          row.length === 2 &&
          typeof row[0] === 'string' &&
          row[0].length <= 150 &&
          row[0].trim() &&
          typeof row[1] === 'string' &&
          /^[0-9a-f]{300}$/.test(row[1]),
      );
  } catch {
    return [];
  }
}
function localTitles() {
  return savedTitles().map(([name, hex]) => [name, Uint8Array.from(hex, (c) => parseInt(c, 16))]);
}
function rememberTitles(changes) {
  if (!atlas || ![...changes].some(([r, m]) => m.name !== tracks[r - 1].meta.name)) return;
  const before = savedTitles();
  let rows = before;
  const profiles = readFeatures(atlas);
  for (const [r, m] of changes) {
    if (m.name === tracks[r - 1].meta.name) continue;
    const profile = profiles[r - 1].title;
    // Reject blank, flat or unrecognizable cards.
    const ink = profile.filter((v) => v >= 3).length;
    if (ink < 6 || ink > 240) continue;
    const hex = profile.map((v) => v.toString(16)).join('');
    rows = rows.filter(([, key]) => key !== hex);
    if (m.name && !/…|\.\.\.$/.test(m.name)) rows.push([m.name, hex]);
  }
  if (rows === before) return;
  const written = JSON.stringify(rows.slice(-150));
  try {
    localStorage.setItem(titleCacheKey, written);
    return () => {
      try {
        if (localStorage.getItem(titleCacheKey) === written)
          localStorage.setItem(titleCacheKey, JSON.stringify(before));
      } catch {}
    };
  } catch {}
}
