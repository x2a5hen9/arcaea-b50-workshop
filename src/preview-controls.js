'use strict';

// Keep the original film clock and scene list, even when skipping between cuts.
function screenEnd(s) {
  return s.range?.end ?? s.review?.windows.at(-1).end ?? s.plan.frames;
}

function endCutReview(s) {
  s.review = null;
  $('cutReview').setAttribute('aria-pressed', 'false');
  $('cutReview').textContent = '连看转场';
}

function seekManually(frame) {
  if (screening.review) endCutReview(screening);
  screenSeek(frame);
}

$('cutReview').onclick = () => {
  const s = screening;
  if (s.review) {
    endCutReview(s);
    drawSoon(s);
    return;
  }
  const windows = cutWindows(s.items, s.plan.frames);
  if (!windows.length) return;
  s.review = { windows, index: 0 };
  $('cutReview').setAttribute('aria-pressed', 'true');
  $('cutReview').textContent = '退出连看';
  resumeScreen(s);
  screenSeek(windows[0].start);
};

$('filmRate').onchange = (e) => {
  const s = screening;
  s.rate = Number(e.target.value);
  s.then = performance.now();
  for (const { el } of s.pool.values()) el.defaultPlaybackRate = el.playbackRate = s.rate;
  $('filmPlay').focus({ preventScroll: true });
};

function showFilmControls() {
  if (!screening?.expanded) return;
  screening.hideAfter = performance.now() + 2000;
  $('screening').classList.remove('idle');
}
for (const event of ['pointermove', 'pointerdown', 'keydown', 'focusin'])
  $('screening').addEventListener(event, showFilmControls);

function expandPlayer(s, on) {
  s.expanded = on;
  $('screening').classList.toggle('expanded', on);
  if (on) showFilmControls();
  else $('screening').classList.remove('idle');
  const label = on ? '退出全屏' : '全屏';
  $('filmFull').setAttribute('aria-label', label);
  $('filmFull').setAttribute('aria-pressed', String(on));
  $('filmFull').title = label + ' (F)';
}

function leaveFilmFull(s) {
  if (!s.expanded) return;
  expandPlayer(s, false);
  if (s.nativeFull && document.fullscreenElement === document.documentElement)
    document.exitFullscreen().catch(() => {});
  s.nativeFull = false;
}

$('filmFull').onclick = async () => {
  const s = screening;
  if (s.expanded) return leaveFilmFull(s);
  // A modal dialog cannot itself request fullscreen. Maximise the dialog
  // within the viewport even when the browser denies native fullscreen.
  expandPlayer(s, true);
  if (!document.fullscreenEnabled || document.fullscreenElement) return;
  try {
    await document.documentElement.requestFullscreen();
    if (s === screening && s.expanded) s.nativeFull = true;
    else if (document.fullscreenElement === document.documentElement)
      await document.exitFullscreen();
  } catch {
    // Leave the window-sized view and its restore control available.
  }
};

document.addEventListener('fullscreenchange', () => {
  if (screening?.nativeFull && !document.fullscreenElement) leaveFilmFull(screening);
});
