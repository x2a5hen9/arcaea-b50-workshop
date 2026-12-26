'use strict';
// Exclude every file with an ambiguous rank, independently of selection order.
function matchByRank(files) {
  const group = new Map(),
    dupes = new Set();
  let skipped = 0;
  for (const f of files) {
    const m = /^b(\d+)(?!\d)/i.exec(f.name);
    if (!m || +m[1] < 1 || +m[1] > 50 || !/\.(mp4|m4v|mov|mkv|webm|avi)$/i.test(f.name)) {
      skipped++;
      continue;
    }
    const r = Number(m[1]);
    if (group.has(r)) dupes.add(r);
    group.set(r, f);
  }

  for (const r of dupes) group.delete(r);
  return { group, dupes, skipped };
}
