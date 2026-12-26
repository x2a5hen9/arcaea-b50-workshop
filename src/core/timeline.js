'use strict';
const FPS = 60,
  SR = 48000;
function positioned(p) {
  return p.start != null && p.end != null && p.start < p.end;
}
function planClips(tracks, movies, selection) {
  const list = [];
  for (let r = 50; r >= 1; r--) {
    const t = tracks[r - 1];
    for (const [j, p] of t.pages.entries()) {
      if (selection ? r !== selection.rank || j !== selection.pg : p.start == null && p.end == null)
        continue;
      list.push({
        r,
        j,
        p,
        file: movies.get(r),
        n: Math.round(p.end * FPS) - Math.round(p.start * FPS),
        h: t.ratio === '4:3' ? 840 : 630,
      });
    }
  }
  return list;
}
function clockText(seconds) {
  const v = Math.round(seconds * 100) / 100;
  return (v >= 60 ? Math.floor(v / 60) + ' 分 ' : '') + Number((v % 60).toFixed(2)) + ' 秒';
}
function joins(a, b) {
  return a && b && a.file === b.file && Math.abs(a.p.end - b.p.start) < 0.001;
}
