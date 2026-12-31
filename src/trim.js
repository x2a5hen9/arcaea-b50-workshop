'use strict';
// The upper rail stays a native seek control. Only the lower lane edits times.
let trimDrag = null;
const lane = $('trimLane');
// The seek bar always represents the entire file; only the waveform zooms.
let zoom = 1,
  viewStart = 0;
function viewSpan() {
  return video.duration / zoom;
}
function setView(start) {
  viewStart = Math.max(0, Math.min(start, video.duration - viewSpan()));
  $('resetZoom').hidden = zoom === 1;
  $('length').hidden = zoom !== 1;
  $('resetZoom').textContent = zoom + '× ↺';
  drawWave();
}
function resetWaveView() {
  zoom = 1;
  viewStart = 0;
  $('resetZoom').hidden = true;
  $('length').hidden = false;
}
function followTime(t) {
  if (
    zoom > 1 &&
    !trimDrag &&
    Number.isFinite(video.duration) &&
    (t < viewStart || t > viewStart + viewSpan())
  )
    setView(t - viewSpan() * 0.25);
}
$('resetZoom').onclick = () => {
  resetWaveView();
  drawWave();
  updatePlayer();
};
lane.addEventListener(
  'wheel',
  (e) => {
    if (
      trimDrag ||
      busy ||
      e.ctrlKey ||
      e.metaKey ||
      !Number.isFinite(video.duration) ||
      !video.duration
    )
      return;
    const delta = e.deltaY || e.deltaX;
    if (!delta || (zoom === 1 && (delta > 0 || e.shiftKey))) return;
    e.preventDefault();
    if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      setView(viewStart + Math.sign(delta) * viewSpan() * 0.15);
    } else {
      const anchor = atPointer(e);
      const fraction = (anchor - viewStart) / viewSpan();
      zoom = Math.min(64, Math.max(1, zoom * (delta < 0 ? 2 : 0.5)));
      setView(anchor - fraction * viewSpan());
    }
    updatePlayer();
    showTime(toTime(atPointer(e)));
  },
  { passive: false },
);

function percentAt(time, duration) {
  return Math.min(100, Math.max(0, (time / duration) * 100)) + '%';
}
function linkedPage(key) {
  const pages = track().pages;
  if (key === 'start' && touching(pages[pg - 1], pages[pg])) return pages[pg - 1];
  if (key === 'end' && touching(pages[pg], pages[pg + 1])) return pages[pg + 1];
  return null;
}
function updateTimeline(duration, time) {
  const page = track().pages[pg],
    split = $('splitHere');
  split.hidden = !duration || !positioned(page) || pastVideoEnd(page.end, duration);
  split.disabled = !!trimDrag || track().pages.length >= 20 || splitPoint(page, time) === null;
  if (!duration) {
    for (const id of ['trimBand', 'trimStart', 'trimEnd', 'trimTip']) $(id).hidden = true;
    return;
  }
  $('timeline').style.setProperty('--head', percentAt(time, duration));
  const span = viewSpan(),
    end = viewStart + span;
  const cursor = $('cursorLine');
  cursor.hidden = time < viewStart || time > end;
  cursor.style.left = percentAt(time - viewStart, span);
  lane.classList.toggle('empty', !trimDrag && page.start == null && page.end == null);
  const range = trimDrag?.range || page;
  for (const [key, id] of [
    ['start', 'trimStart'],
    ['end', 'trimEnd'],
  ]) {
    $(id).hidden = !Number.isFinite(range[key]) || range[key] < viewStart || range[key] > end;
    if (!$(id).hidden) {
      $(id).style.left = percentAt(range[key] - viewStart, span);
      const title = linkedPage(key) ? '同步调整相邻页，按住 Alt 单独拖动' : '';
      if ($(id).title !== title) $(id).title = title;
    }
  }
  const band = $('trimBand');
  band.hidden = !positioned(range) || range.end <= viewStart || range.start >= end;
  if (!band.hidden) {
    band.style.left = percentAt(range.start - viewStart, span);
    band.style.right = percentAt(end - range.end, span);
  }
}
function showTime(time, label = '') {
  const tip = $('trimTip');
  const ms = Math.round(time * 1000);
  tip.textContent =
    label +
    pad(Math.floor(ms / 60000)) +
    ':' +
    pad(Math.floor(ms / 1000) % 60) +
    '.' +
    String(ms % 1000).padStart(3, '0');
  tip.style.left = 'clamp(32px,' + percentAt(time - viewStart, viewSpan()) + ',100% - 32px)';
  tip.hidden = false;
}
function atPointer(event) {
  const rect = lane.getBoundingClientRect();
  return viewStart + ((event.clientX - rect.left) * viewSpan()) / rect.width;
}
function toTime(t) {
  return Math.max(0, Math.min(Math.floor(video.duration * 1000), Math.round(t * 1000))) / 1000;
}
function resetTrimDrag() {
  const prev = trimDrag;
  trimDrag = null;
  $('trimTip').hidden = true;
  if (prev && lane.hasPointerCapture(prev.id)) lane.releasePointerCapture(prev.id);
}
function cancelDrag() {
  if (!trimDrag) return;
  const drag = trimDrag;
  resetTrimDrag();
  if (!drag || drag.page !== track().pages[pg]) return;
  video.currentTime = drag.before;
  updatePlayer();
}
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && trimDrag) cancelDrag();
});
lane.onlostpointercapture = lane.onpointercancel = cancelDrag;
$('timeline').onpointerleave = () => {
  if (!trimDrag) $('trimTip').hidden = true;
};
$('timeline').onpointermove = (e) => {
  if (!trimDrag && Number.isFinite(video.duration) && video.duration > 0) {
    if (!lane.contains(e.target)) {
      const rect = lane.getBoundingClientRect();
      const t = toTime(((e.clientX - rect.left) * video.duration) / rect.width);
      showTime(t);
      $('trimTip').style.left = percentAt(t, video.duration);
      return;
    }
    const handle = e.target.closest('.trimHandle');
    const key = handle?.id === 'trimStart' ? 'start' : 'end';
    const tip = handle ? (key === 'start' ? '起点 ' : '终点 ') : '';
    showTime(handle ? track().pages[pg][key] : toTime(atPointer(e)), tip);
  }
};
lane.onpointerdown = (e) => {
  if (
    e.button !== 0 ||
    trimDrag ||
    busy ||
    !Number.isFinite(video.duration) ||
    video.duration < 0.1
  )
    return;
  e.preventDefault();
  $('seek').focus({ preventScroll: true });
  cancelPreview();
  video.pause();
  previewTurn = null;
  const page = track().pages[pg];
  let key = null;
  if (e.target.id === 'trimBand' && positioned(page)) key = 'move';
  else if (e.target.id === 'trimStart') key = 'start';
  else if (e.target.id === 'trimEnd') key = 'end';
  else if (page.start != null) key = page.end == null ? 'end' : 'seek';
  else if (page.end != null) key = 'start';
  const at = atPointer(e);
  trimDrag = {
    id: e.pointerId,
    page,
    key,
    at,
    x: e.clientX,
    link: e.altKey ? null : linkedPage(key),
    left: key === 'move' && !e.altKey ? linkedPage('start') : null,
    right: key === 'move' && !e.altKey ? linkedPage('end') : null,
    before: video.currentTime,
    offset: page[key] != null ? Math.min(video.duration, page[key]) - at : 0,
  };
  lane.setPointerCapture(e.pointerId);
  dragTrim(e);
};
function dragTrim(e) {
  const d = trimDrag;
  if (!d || d.id !== e.pointerId) return;
  if (d.page !== track().pages[pg] || busy) return resetTrimDrag();
  let time = toTime(atPointer(e) + d.offset);
  const p = d.page;
  if (d.key === 'move') {
    const lo = (d.left?.start == null ? 0 : d.left.start + 0.1) - p.start;
    const hi =
      Math.min(video.duration, d.right?.end == null ? Infinity : d.right.end - 0.1) - p.end;
    const lower = Math.ceil(lo * 1000 - 1e-7),
      upper = Math.floor(hi * 1000 + 1e-7);
    const shift = Math.min(upper, Math.max(lower, Math.round((atPointer(e) - d.at) * 1000))) / 1000;
    if (Math.abs(e.clientX - d.x) >= 2 && lower <= upper && shift !== 0) {
      d.range = { start: +(p.start + shift).toFixed(9), end: +(p.end + shift).toFixed(9) };
      time = d.range.start;
    } else d.range = null;
  } else if (!d.key) {
    const a = toTime(d.at);
    if (Math.abs(e.clientX - d.x) >= 2 && Math.abs(clipFrames(a, time)) >= 6) {
      d.range = { start: Math.min(a, time), end: Math.max(a, time) };
    } else d.range = null;
  } else if (d.key !== 'seek' && (p[d.key] == null || e.clientX !== d.x)) {
    const start = d.key === 'start';
    const neighbor = track().pages[pg + (start ? -1 : 1)];
    const snap = start ? neighbor?.end : neighbor?.start;
    const tolerance = Math.min(0.5, (viewSpan() * 5) / lane.clientWidth);
    if (
      !d.link &&
      !e.altKey &&
      Number.isFinite(snap) &&
      snap <= video.duration &&
      Math.abs(time - snap) <= tolerance
    )
      time = snap;
    const left = start ? d.link : p,
      right = start ? p : d.link;
    if (left?.start != null && clipFrames(left.start, time) < 6) time = toTime(left.start + 0.1);
    if (right?.end != null && clipFrames(time, right.end) < 6) time = toTime(right.end - 0.1);
    d.range = { start: p.start, end: p.end, [d.key]: time };
  } else d.range = null;
  showTime(
    time,
    d.key === 'move' && d.range
      ? '整体移动 '
      : d.link
        ? '翻页 '
        : d.key === 'start'
          ? '起点 '
          : d.key === 'end'
            ? '终点 '
            : '',
  );
  if (video.currentTime !== time) video.currentTime = time;
  updatePlayer();
}
lane.onpointermove = dragTrim;
lane.onpointerup = (e) => {
  if (!trimDrag || e.pointerId !== trimDrag.id) return;
  dragTrim(e);
  if (!trimDrag) return;
  const { page, range, link, key, left, right } = trimDrag;
  resetTrimDrag();
  if (range && (range.start !== page.start || range.end !== page.end)) {
    const otherKey = key === 'start' ? 'end' : 'start';
    const tooShort = (p) => p.start != null && p.end != null && clipFrames(p.start, p.end) < 6;
    if (
      (link && link !== linkedPage(key)) ||
      (left && left !== linkedPage('start')) ||
      (right && right !== linkedPage('end'))
    )
      return showTrim();
    if (tooShort(range) || (link && tooShort({ ...link, [otherKey]: range[key] }))) {
      msg('选段至少需要 0.1 秒');
    } else {
      recordEdit(key === 'move' ? '移动选段' : '选段');
      if (left) left.end = range.start;
      if (right) right.start = range.end;
      if (link) link[otherKey] = range[key];
      Object.assign(page, range);
      markDirty();
    }
  }
  showTrim();
};
$('splitHere').onclick = () => {
  const pages = track().pages,
    p = pages[pg];
  const cut = splitPoint(p, video.currentTime);
  if (cut === null || pages.length >= 20 || busy || trimDrag) return;
  recordEdit('分页', pg + 1);
  pages.splice(pg + 1, 0, { start: cut, end: p.end, text: '' });
  p.end = cut;
  markDirty();
  go(rank, pg + 1);
  video.currentTime = cut;
  $('review').focus({ preventScroll: true });
};
