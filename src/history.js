'use strict';
// Undo only song edits. Keep video objects, jackets and board data outside the stack.
const undoStack = [],
  redoStack = [];
function clearSongHistory() {
  undoStack.length = redoStack.length = 0;
}
function historyValue(row, field, index) {
  if (field === 'rating') return row.rating;
  if (field === 'text') return row.pages[index].text;
  return row.pages.map((p) => ({ ...p }));
}
function recordEdit(label, to = pg, field = 'pages', input = '', { r = rank, j = pg } = {}) {
  const last = undoStack.at(-1),
    now = performance.now();
  const merge =
    input &&
    last?.input === input &&
    last.rank === r &&
    last.pg === j &&
    !redoStack.length &&
    now - last.when < 900;
  if (merge) last.when = now;
  else {
    undoStack.push({
      label,
      field,
      rank: r,
      pg: j,
      to,
      value: historyValue(tracks[r - 1], field, j),
      input,
      when: now,
    });
    if (undoStack.length > 80) undoStack.shift();
  }
  redoStack.length = 0;
}
function batchSnapshot(ranks) {
  return ranks.map((r) => ({ r, pages: historyValue(tracks[r - 1], 'pages', 0) }));
}
function pushBatch(edit) {
  undoStack.push(edit);
  if (undoStack.length > 80) undoStack.shift();
  redoStack.length = 0;
}
function recordBatch(ranks) {
  pushBatch({ field: 'batch', value: batchSnapshot(ranks) });
}
// Resolve by index on undo. Earlier structural edits can recreate page objects.
function setProofTexts(changes) {
  for (const { r, j, text } of changes) tracks[r - 1].pages[j].text = text;
  markDirty();
  $('review').value = track().pages[pg].text;
  syncPageUndo();
  draw();
  nav();
}
function proofSnapshot(changes) {
  return changes.map(({ r, j }) => ({ r, j, text: tracks[r - 1].pages[j].text }));
}
function stepHistory(redo) {
  const [src, dst] = redo ? [redoStack, undoStack] : [undoStack, redoStack];
  const edit = src.pop();
  if (!edit) return;
  if (edit.field === 'proof') {
    dst.push({ field: 'proof', value: proofSnapshot(edit.value) });
    setProofTexts(edit.value);
    if (!$('proof').open) msg((redo ? '已重做' : '已撤销') + '点评替换');
    return;
  }
  if (edit.field === 'batch') {
    dst.push({ field: 'batch', value: batchSnapshot(edit.value.map((item) => item.r)) });
    cancelPreview();
    video.pause();
    for (const { r, pages } of edit.value) {
      const t = tracks[r - 1];
      t.pages = pages;
      pageSplits.delete(t);
      deletedPages.delete(t);
    }
    sync();
    markDirty();
    msg((redo ? '已重做' : '已撤销') + '自动选段');
    return;
  }
  const row = tracks[edit.rank - 1];
  const previous = historyValue(row, edit.field, edit.to);
  dst.push({ ...edit, value: previous, pg: edit.to, to: edit.pg, input: '' });
  if (edit.field === 'rating') row.rating = edit.value;
  else if (edit.field === 'text') row.pages[edit.pg].text = edit.value;
  else {
    row.pages = edit.value;
    pageSplits.delete(row);
    deletedPages.delete(row);
  }
  switchEditor(false);
  const samePage = edit.rank === rank && edit.pg === pg;
  const keepPosition = samePage && edit.field !== 'pages';
  if (keepPosition) sync();
  else go(edit.rank, Math.min(edit.pg, row.pages.length - 1));
  markDirty();
  const start = track().pages[pg].start;
  if (!keepPosition && edit.field === 'pages' && video.readyState >= 1 && Number.isFinite(start)) {
    video.currentTime = Math.min(video.duration, start);
    followTime(video.currentTime);
    updatePlayer();
  }
  msg((redo ? '已重做' : '已撤销') + edit.label + ' · B' + rank);
}
window.addEventListener('keydown', (e) => {
  if (
    !(e.ctrlKey || e.metaKey) ||
    e.altKey ||
    e.isComposing ||
    e.defaultPrevented ||
    busy ||
    document.body.classList.contains('home') ||
    !$('lookPanel').hidden ||
    document.querySelector('dialog[open]') ||
    e.target.isContentEditable ||
    e.target.closest?.('input:not(#seek,#clipIn,#clipOut),textarea:not(#review),select')
  )
    return;
  const key = e.key.toLowerCase();
  if (key !== 'z' && key !== 'y') return;
  e.preventDefault();
  if (trimDrag) return cancelDrag();
  stepHistory(key === 'y' || e.shiftKey);
});
