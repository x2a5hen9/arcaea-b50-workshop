'use strict';
const FPS = 60,
  SR = 48000;
function positioned(p) {
  return p.start != null && p.end != null && p.start < p.end;
}
function clipFrames(start, end) {
  return Math.round(end * FPS) - Math.round(start * FPS);
}
function splitPoint(p, time) {
  const cut = Math.round(time * 1000) / 1000;
  if (
    !positioned(p) ||
    !Number.isFinite(cut) ||
    clipFrames(p.start, cut) < 6 ||
    clipFrames(cut, p.end) < 6
  )
    return null;
  return cut;
}
function validClip({ p, n }) {
  return positioned(p) && n >= 6 && n <= 108000;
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
        n: clipFrames(p.start, p.end),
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
  return !!(a && b && a.r === b.r && a.file === b.file && touching(a.p, b.p));
}
function touching(a, b) {
  return Number.isFinite(a?.end) && a.end === b?.start;
}
function turnLength(n) {
  return Math.min(24, Math.max(1, Math.floor(n * 0.6)));
}
// Decode adjacent pages in one pass. Page boundaries are offsets into that stream.
function pageRuns(list) {
  const runs = [];
  for (const [i, clip] of list.entries()) {
    if (!joins(list[i - 1], clip)) runs.push({ ...clip, n: 0, steps: [] });
    const run = runs.at(-1);
    run.steps.push({ clip, offset: run.n });
    run.n += clip.n;
  }
  return runs;
}

// Lead-ins are extra frames. They never consume the selected footage or split a page run.
const chapterOf = (r) => Math.floor((50 - r) / 10);
const chapterNames = ['I', 'II', 'III', 'IV', 'V'];
function leadFor(r, prev, settings) {
  const intro = prev == null && settings.intro ? FPS * 4 : 0;
  const chapter = settings.chapters && (prev == null || chapterOf(prev) !== chapterOf(r)) ? 144 : 0;
  return { r, intro, chapter, n: intro + chapter };
}
function withLeads(list, settings) {
  return list.map((x, i) => ({ ...x, lead: leadFor(x.r, list[i - 1]?.r, settings) }));
}
function movieFrames(list) {
  return list.reduce((n, clip) => n + clip.n + (clip.lead?.n || 0), 0);
}
