'use strict';
const pageSplits = new WeakMap();

// Favor a nearby paragraph or sentence, without adding a page just to avoid a soft wrap.
function reviewChunks(original, limit) {
  const parts = [];
  let rest = original;
  while (rest.text) {
    if (parts.length >= limit) throw Error('分页后超过 20 页，请精简点评。');
    const { lines, cuts } = layoutNote(rest);
    if (lines.length <= 11) {
      parts.push(rest.text);
      break;
    }
    const count = Math.ceil(lines.length / 11);
    const target = lines.length / count;
    const min = lines.length - (count - 1) * 11;
    let best,
      cost = Infinity;
    for (const cut of cuts) {
      const { line, at, priority } = cut;
      if (line > 11) break;
      if (line < min || !at || at === rest.text.length) continue;
      if (priority === 1 && (line === min || /^[，。！？、；：）”」』]/.test(rest.text[at])))
        continue;
      const score = Math.abs(line - target) - priority * 1.2;
      if (score < cost) {
        best = cut;
        cost = score;
      }
    }
    if (!best) throw Error('请检查空行或手动分页。');
    const mark = best.bold ? '**' : '';
    const head = rest.text.slice(0, best.at).replace(/\n+$/, '') + mark;
    const tail = mark + rest.text.slice(best.at).replace(/^\n+/, '');
    if (head.trim()) parts.push(head);
    rest = { text: tail };
  }
  if (!parts.length) throw Error('请先写点评。');
  return parts;
}

function paginateReview(page, limit) {
  const texts = reviewChunks(page, limit);
  const pages = texts.map((text) => ({ text }));
  if (pages.some((p) => layoutNote(p).lines.length > 11)) throw Error('请调整换行后再试。');
  if (page.start == null && page.end == null) return pages;
  if (!positioned(page)) throw Error('请先填好起止时间，或同时留空。');
  const total = clipFrames(page.start, page.end);
  if (total < 6 * pages.length) throw Error('选段太短，无法分页。');
  const weights = texts.map((text) => Math.max(1, Array.from(text.replace(/\*\*|\s/g, '')).length));
  const sum = weights.reduce((a, b) => a + b, 0);
  // Calculate all cuts from the original start; do not accumulate rounded durations.
  let used = 0,
    previous = 0;
  for (const [i, p] of pages.entries()) {
    p.start = i === 0 ? page.start : pages[i - 1].end;
    used += weights[i];
    const remaining = pages.length - 1 - i;
    const boundary = Math.min(
      total - 6 * remaining,
      Math.max(previous + 6, Math.round((total * used) / sum)),
    );
    p.end = remaining
      ? Math.round(((Math.round(page.start * FPS) + boundary) * 1000) / FPS) / 1000
      : page.end;
    previous = boundary;
    if (!validClip({ p, n: clipFrames(p.start, p.end) })) throw Error('请调整选段时长后再分页。');
  }
  return pages;
}

// Never roll back new typing or timing adjustments. Changes to other pages are safe.
function syncPageUndo() {
  const row = track(),
    last = pageSplits.get(row);
  $('undoPages').hidden = true;
  if (!last) return;
  const index = row.pages.indexOf(last.pages[0]);
  if (
    index < 0 ||
    last.pages.some(
      (p, j) =>
        row.pages[index + j] !== p ||
        ['text', 'start', 'end'].some((k) => p[k] !== last.saved[j][k]),
    )
  ) {
    pageSplits.delete(row);
    return;
  }
  $('undoPages').hidden = pg < index || pg >= index + last.pages.length;
}
$('autoPages').onclick = () => {
  const row = track(),
    original = row.pages[pg];
  if (busy || trimDrag || layoutNote(original).lines.length <= 11) return;
  let pages;
  try {
    pages = paginateReview(original, 21 - row.pages.length);
  } catch (e) {
    msg(e.message);
    return;
  }
  recordEdit('自动分页');
  pageSplits.set(row, { original, pages, saved: pages.map((p) => ({ ...p })) });
  row.pages.splice(pg, 1, ...pages);
  markDirty();
  go(rank, pg);
};
$('undoPages').onclick = () => {
  syncPageUndo();
  if (busy || trimDrag || $('undoPages').hidden) return;
  const row = track(),
    last = pageSplits.get(row);
  const index = row.pages.indexOf(last.pages[0]);
  recordEdit('合并页面', index);
  row.pages.splice(index, last.pages.length, last.original);
  pageSplits.delete(row);
  markDirty();
  go(rank, index);
};
