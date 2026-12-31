'use strict';

// One bookmark per open project. Retain just the range and timing keys, never
// a film plan, object URL or media file. Editing text doesn't change the key.
const previewBookmarks = new WeakMap();
function previewTiming(items) {
  return JSON.stringify(
    items.map(({ kind, n, clip, page }) => [
      kind, n, clip?.r, clip?.j, clip?.p.start, clip?.p.end, page?.key, page?.index,
    ]),
  );
}

function transitionRange(s, index) {
  const { start, end } = cutWindow(s.items[index].offset, s.plan.frames);
  const first = s.items.findIndex((i) => i.offset + i.n > start);
  const last = s.items.findLastIndex((i) => i.offset < end);
  return { first, last, start, end, loop: false };
}

function rememberPreview(s, editItem) {
  let range = s.range;
  let returnCut = s.returnCut;
  if (!range && editItem && s.items.length > 1) {
    const cut = currentCut(s);
    range = transitionRange(s, cut);
    if (s.frame < range.start || s.frame >= range.end) return previewBookmarks.delete(tracks);
    if (s.review) returnCut = cut;
  }
  if (!range) {
    if (editItem) previewBookmarks.delete(tracks);
    return;
  }
  const r = editItem?.clip?.r ?? rank;
  const j = editItem?.clip?.j ?? pg;
  const { first, last, start, end, loop } = range;
  const inRange = (i) =>
    i.clip?.r === r && i.clip.j === j && i.offset < end && i.offset + i.n > start;
  if (!editItem && !s.items.some(inRange)) {
    previewBookmarks.delete(tracks);
    return;
  }
  previewBookmarks.set(tracks, {
    r, j, first, last, start, end, loop, returnCut, timing: previewTiming(s.items),
  });
}

function recallPreview(plan) {
  const saved = previewBookmarks.get(tracks);
  previewBookmarks.delete(tracks);
  if (saved?.r === rank && saved.j === pg && saved.timing === previewTiming(plan.items)) return saved;
  return null;
}

// All times are absolute film frames. Keep the original plan intact so a
// cut through a transition still has its outgoing picture and audio lead-in.
$('previewPart').onclick = () => {
  const plan = filmPlan();
  if (!plan.frames) return msg('请先选段。');
  const page = plan.items.findIndex(
    (item) => item.kind === 'clip' && item.clip.r === rank && item.clip.j === pg,
  );
  const first = plan.items.findIndex((item) => item.kind === 'clip' && item.clip.r === rank);
  cancelPreview();
  video.pause();
  screenFilm(plan, page >= 0 ? page : Math.max(0, first));
};

function setPreviewMode(index, saved = null) {
  const s = screening;
  const part = index !== null;
  endCutReview(s);
  s.range = null;
  s.returnCut = saved?.returnCut;
  $('screening').setAttribute('aria-label', part ? '片段预览' : '全片预览');
  $('sceneList').hidden = part;
  $('cutControls').hidden = part || s.items.length < 2;
  for (const id of ['rangeScenes', 'rangeBand', 'rangeTimes', 'rangeLoop', 'rangeMovie'])
    $(id).hidden = !part;
  $('screenMode').textContent = s.returnCut ? '返回连看' : part ? '看全片' : '选片段';
  if (!part) {
    $('filmSeek').min = 0;
    $('filmSeek').max = s.plan.frames - 1;
    drawMarkTicks();
    return;
  }
  // Scene names are immutable while this modal is open. Reuse both lists
  // when switching back from the full film, even for a 1,000-page project.
  if (!$('sceneFrom').length) {
    const options = document.createDocumentFragment();
    for (const item of s.items) {
      const name = [item.title, item.info].filter(Boolean).join('　');
      options.append(new Option(name, item.index));
    }
    $('sceneFrom').replaceChildren(options.cloneNode(true));
    $('sceneTo').replaceChildren(options);
  }
  setPreviewScenes(saved?.first ?? index, saved?.last ?? index);
  if (saved) {
    const { start, end, loop } = saved;
    Object.assign(s.range, { start, end, loop });
    updatePreviewRange();
  }
  $('rangeLoop').setAttribute('aria-pressed', String(s.range.loop));
}

// The seek bar spans the selected scenes. The handles narrow playback to
// [start, end) within that span, including the very last frame of the film.
function setPreviewScenes(first, last, keepOpposite = false) {
  const s = screening;
  const low = s.items[first].offset;
  const high = s.items[last].offset + s.items[last].n;
  const before = s.range;
  let start = low,
    end = high;
  if (keepOpposite && first === before.first && before.start <= high - 6) start = before.start;
  if (keepOpposite && last === before.last && before.end >= low + 6) end = before.end;
  s.range = { first, last, low, high, start, end, loop: !!before?.loop };
  $('sceneFrom').selectedIndex = first;
  $('sceneTo').selectedIndex = last;
  for (const id of ['filmSeek', 'rangeLeft', 'rangeRight']) {
    $(id).min = low;
    $(id).max = id === 'filmSeek' ? high - 1 : high;
  }
  updatePreviewRange();
  drawMarkTicks();
}

function updatePreviewRange() {
  const { start, end, low, high } = screening.range;
  const track = $('filmTrack');
  track.style.setProperty('--from', ((start - low) / (high - low)) * 100 + '%');
  track.style.setProperty('--to', ((end - low) / (high - low)) * 100 + '%');
  $('rangeIn').value = screenTime(start);
  $('rangeOut').value = screenTime(end);
  for (const [id, f] of [
    ['rangeLeft', start],
    ['rangeRight', end],
  ]) {
    $(id).value = f;
    $(id).setAttribute('aria-valuetext', screenTime(f));
  }
  $('rangeReset').disabled = start === low && end === high;
  $('rangeMovie').title = '导出 MP4 · ' + clockText((end - start) / FPS);
}

function previewBoundary(left, frame) {
  const s = screening,
    r = s.range;
  s.playing = false;
  if (left) r.start = Math.max(r.low, Math.min(frame, r.end - 6));
  else r.end = Math.min(r.high, Math.max(frame, r.start + 6));
  updatePreviewRange();
  screenSeek(left ? r.start : r.end - 1);
}

function markPreview(left) {
  previewBoundary(left, screening.frame);
}

function changePreviewScene(left, index) {
  const s = screening,
    r = s.range;
  const first = left ? index : Math.min(r.first, index);
  const last = left ? Math.max(index, r.last) : index;
  s.returnCut = null;
  $('screenMode').textContent = '看全片';
  setPreviewScenes(first, last, true);
  s.playing = false;
  screenSeek(s.range.start);
  $('filmPlay').focus({ preventScroll: true });
}

$('screenMode').onclick = () => {
  const s = screening;
  if (s.review) {
    const returnCut = currentCut(s);
    setPreviewMode(returnCut, { ...transitionRange(s, returnCut), returnCut });
    resumeScreen(s);
    screenSeek(s.range.start);
  } else if (s.returnCut) {
    const index = s.returnCut;
    setPreviewMode(null);
    startCutReview(s, index);
  } else {
    const index = s.items.findIndex((item) => s.frame < item.offset + item.n);
    setPreviewMode(s.range ? null : index);
    screenSeek(s.frame);
  }
  $('filmPlay').focus({ preventScroll: true });
};
$('sceneFrom').onchange = (e) => changePreviewScene(true, e.target.selectedIndex);
$('sceneTo').onchange = (e) => changePreviewScene(false, e.target.selectedIndex);
$('rangeReset').onclick = () => {
  const { first, last } = screening.range;
  setPreviewScenes(first, last);
  screenSeek(screening.range.start);
  $('filmPlay').focus({ preventScroll: true });
};
$('rangeLoop').onclick = () => {
  const r = screening.range;
  r.loop = !r.loop;
  $('rangeLoop').setAttribute('aria-pressed', String(r.loop));
  if (!screening.playing && r.loop) {
    resumeScreen(screening);
    screenSeek(r.start);
  }
};

for (const left of [true, false]) {
  const field = $(left ? 'rangeIn' : 'rangeOut');
  const handle = $(left ? 'rangeLeft' : 'rangeRight');
  handle.oninput = () => previewBoundary(left, handle.valueAsNumber);
  $(left ? 'rangeMarkIn' : 'rangeMarkOut').onclick = () => markPreview(left);
  field.onfocus = () => field.select();
  field.onkeydown = (e) => {
    if (e.key !== 'Escape' && e.key !== 'Enter') return;
    e.preventDefault();
    if (e.key === 'Escape') updatePreviewRange();
    $('filmPlay').focus({ preventScroll: true });
  };
  field.onchange = () => {
    const match = /^(?:(\d+):([0-5]?\d)|([0-9]+))(\.\d+)?$/.exec(field.value.trim());
    const seconds =
      match && Number(match[1] || 0) * 60 + Number((match[2] || match[3]) + (match[4] || ''));
    const frame = Math.round(seconds * FPS);
    const r = screening.range;
    if (!match || frame < r.low || frame > r.high || (left ? r.end - frame : frame - r.start) < 6) {
      updatePreviewRange();
      field.setCustomValidity('请在所选片段内输入时间，至少保留 0.1 秒。');
      field.reportValidity();
      field.setCustomValidity('');
      return;
    }
    previewBoundary(left, frame);
  };
}
