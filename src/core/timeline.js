'use strict';
const FPS = 60,
  SR = 48000;
// MP4 metadata and the last decoded video timestamp can differ slightly.
// Keep this in sync with the offline compositor's 30 ms allowance.
function pastVideoEnd(end, duration) {
  return end > duration + 0.03;
}
function cutWindow(at, frames) {
  return { start: Math.max(0, at - 2 * FPS), end: Math.min(frames, at + 2 * FPS) };
}
// Cuts are numbered by the incoming scene. Never treat the start of the
// whole film as a cut, even while its first scene is still playing.
function nearestCut(items, frame) {
  const next = items.findIndex((i) => i.offset > frame);
  if (next < 0) return items.length - 1;
  if (next <= 1) return 1;
  return items[next].offset - frame <= frame - items[next - 1].offset ? next : next - 1;
}
// The review player skips only the gaps between these half-open intervals.
function cutWindows(items, frames) {
  const windows = [];
  for (let i = 1; i < items.length; i++) {
    const { start, end } = cutWindow(items[i].offset, frames);
    const prev = windows.at(-1);
    if (prev && start <= prev.end) prev.end = end;
    else windows.push({ start, end });
  }
  return windows;
}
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

// Keep the same chapter boundary and source timestamps as the full movie.
// A short cut can span several pages of the same song.
function songRange(clips, from, to, settings) {
  return clips
    .filter((x) => x.r <= from && x.r >= to)
    .map((x, i, selected) => ({
      ...x,
      lead: leadFor(x.r, selected[i - 1]?.r ?? x.r, settings),
    }));
}
function canCut(list) {
  return new Set(list.map((x) => x.r)).size === 2 && list.every(validClip);
}
function cutBoundary(list) {
  if (!canCut(list)) return list;
  const mid = list.findIndex((x) => x.r !== list[0].r);
  const result = [];
  for (const side of [-1, 1]) {
    let left = 3 * FPS;
    for (let i = side < 0 ? mid - 1 : mid; left >= 6 && list[i]; i += side) {
      const x = list[i],
        n = Math.min(x.n, left);
      const p = { ...x.p };
      if (n < x.n) {
        if (side < 0) p.start = p.end - n / FPS;
        else p.end = p.start + n / FPS;
      }
      const part = { ...x, p, n };
      if (side < 0) result.unshift(part);
      else result.push(part);
      left -= n;
    }
  }
  return result;
}
