'use strict';
// Store only the last deletion per song. Replacing the project drops these keys.
const deletedPages = new WeakMap();
const durations = new WeakMap();
function songProgress(r) {
  const { pages } = tracks[r - 1],
    file = movies.get(r);
  if (!file) return ['missing', 0];
  const duration = durations.get(file) ?? Infinity;
  const cut = pages.findIndex(
    (p) =>
      !positioned(p) ||
      pastVideoEnd(p.end, duration) ||
      !validClip({ p, n: clipFrames(p.start, p.end) }),
  );
  if (cut >= 0) return ['trim', cut];
  const note = pages.findIndex((p) => !p.text.trim() || noteLineCount(p) > 11);
  return note >= 0 ? ['review', note] : ['done', 0];
}
const progressLabels = { missing: '缺视频', trim: '待选段', review: '待点评', done: '已完成' };
function syncOverview() {
  const hasClips = tracks.some((t) => t.pages.some((p) => p.start != null || p.end != null));
  const replayReady = ending.enabled && hasReplay();
  $('overview').hidden = !hasClips && !replayReady && !filmMarks.length &&
    !tracks.some((t) => t.pages.some((p) => p.text.trim()));
  $('previewPart').hidden =
    !replayReady &&
    !tracks.some((t) =>
      t.pages.some((p) => positioned(p) && validClip({ p, n: clipFrames(p.start, p.end) })),
    );
}
function nav(reviewOnly = false) {
  if (!reviewOnly) {
    $('fit').disabled = !movies.size;
    $('autoCut').hidden = !autoCandidates().length;
    syncOverview();
  }
  const totals = { missing: 0, trim: 0, review: 0, done: 0 };
  for (const el of $('nav').children) {
    const r = Number(el.dataset.r);
    // Typing only changes the current song. Other rows still contribute
    // to the counts without walking up to 980 unrelated pages per key.
    if (reviewOnly && r !== rank && el.dataset.status) {
      totals[el.dataset.status]++;
      continue;
    }
    const [status, j] = songProgress(r);
    if (el.dataset.status !== status) el.dataset.status = status;
    const title = [
      tracks[r - 1].meta.name,
      movies.get(r)?.name,
      progressLabels[status] + (j ? ' · 第 ' + (j + 1) + ' 页' : ''),
    ]
      .filter(Boolean)
      .join(' · ');
    if (el.title !== title) {
      el.title = title;
      el.setAttribute('aria-label', 'B' + r + ' ' + title);
    }
    el.classList.toggle('active', r === rank);
    totals[status]++;
  }
  for (const el of $('count').children) {
    const status = el.dataset.status;
    const label = progressLabels[status] + ' ' + totals[status];
    if (el.textContent !== label) el.textContent = label;
    if (el.disabled !== !totals[status]) el.disabled = !totals[status];
  }
}
for (const [status, label] of Object.entries(progressLabels)) {
  const b = document.createElement('button');
  b.className = 'slim plain';
  b.dataset.status = status;
  b.title = '跳到下一首' + label + '的曲目';
  b.onclick = () => {
    for (let i = 1; i <= 50; i++) {
      const r = ((rank + 49 - i) % 50) + 1,
        [state, j] = songProgress(r);
      if (state !== status) continue;
      switchEditor(false);
      go(r, j);
      return;
    }
  };
  $('count').append(b);
}
function sync() {
  syncArt();
  const t = track();
  syncShowCue();
  $('pages').hidden = t.pages.length === 1;
  $('slot').textContent = 'B' + rank;
  $('page').textContent = pg + 1 + ' / ' + t.pages.length;
  $('prev').disabled = rank >= 50;
  $('next').disabled = rank <= 1;
  $('back').disabled = pg === 0;
  $('forward').disabled = pg === t.pages.length - 1;
  $('del').disabled = t.pages.length === 1;
  const removed = deletedPages.get(t);
  $('undoDelete').hidden = !removed;
  $('undoDelete').disabled = t.pages.length >= 20;
  if (removed) $('undoDelete').textContent = '撤销删除第 ' + (removed.index + 1) + ' 页';
  $('add').disabled = t.pages.length >= 20;
  $('mode').textContent =
    [t.meta.name, t.meta.difficulty].filter(Boolean).join(' · ') || (atlas ? '预览' : '示例');
  $('multi').textContent = '素材库 · ' + movies.size + '/50';
  for (const k of ['ratio', 'theme', 'date']) $(k).value = t[k];
  $('review').value = t.pages[pg].text;
  Array.from($('stars').children)
    .slice(0, 5)
    .forEach((el, i) => (el.textContent = i < t.rating ? '★' : '☆'));
  showTrim();
  draw();
}
function go(r, p = 0) {
  previewTurn = null;
  cancelPreview();
  video.pause();
  const change = rank !== r;
  rank = r;
  pg = p;
  if (change) showMovie();
  sync();
}
for (let r = 50; r > 0; r--) {
  let b = document.createElement('button');
  b.dataset.r = r;
  b.textContent = 'B' + r;
  b.onclick = () => go(r);
  $('nav').append(b);
}
for (let i = 1; i <= 6; i++) {
  let b = document.createElement('button');
  b.textContent = i === 6 ? '清空' : '☆';
  b.title = i === 6 ? '清空' : i + ' 星';
  b.onclick = () => {
    if (track().rating === i % 6) return;
    recordEdit('星级', pg, 'rating');
    track().rating = i % 6;
    markDirty();
    sync();
  };
  $('stars').append(b);
}
$('prev').onclick = () => go(rank + 1);
$('next').onclick = () => go(rank - 1);
$('back').onclick = () => beginTurn(pg - 1);
$('forward').onclick = () => beginTurn(pg + 1);
$('add').onclick = () => {
  const { end } = track().pages[pg];
  const page = { text: '' };
  if (Number.isFinite(end)) page.start = end;
  if (track().pages.length >= 20) return;
  recordEdit('加页', pg + 1);
  track().pages.splice(pg + 1, 0, page);
  markDirty();
  go(rank, pg + 1);
  $('review').focus();
};
$('del').onclick = () => {
  if (track().pages[pg].text && !confirm('删除当前页及点评？')) return;
  recordEdit('删页', Math.max(0, pg - 1));
  const [page] = track().pages.splice(pg, 1);
  deletedPages.set(track(), { page, index: pg });
  markDirty();
  go(rank, Math.max(0, pg - 1));
};
$('undoDelete').onclick = () => {
  const row = track(),
    removed = deletedPages.get(row);
  if (!removed || row.pages.length >= 20 || busy) return;
  deletedPages.delete(row);
  recordEdit('恢复页面', removed.index);
  row.pages.splice(removed.index, 0, removed.page);
  markDirty();
  go(rank, removed.index);
};
for (const k of ['ratio', 'date', 'theme'])
  $(k).onchange = () => {
    if (k === 'ratio') track().manualRatio = true;
    if (k === 'date') delete track().autoDate;
    track()[k] = k === 'theme' ? Number($(k).value) : $(k).value;
    markDirty();
    hint();
    draw();
  };
$('review').oninput = () => {
  const wasEmpty = !track().pages[pg].text.trim();
  if (track().pages[pg].text !== $('review').value) recordEdit('点评', pg, 'text', 'review');
  track().pages[pg].text = $('review').value;
  if (wasEmpty !== !track().pages[pg].text.trim()) syncOverview();
  syncPageUndo();
  markDirty();
  draw();
  nav(true);
};
$('player').oninput = () => appearanceChanged();
function pick(btn, input, fn) {
  $(btn).onclick = () => $(input).click();
  $(input).onchange = async () => {
    const files = [...$(input).files];
    $(input).value = '';
    if (files.length)
      try {
        await fn(files[0], files);
      } catch (e) {
        msg(e.message);
      }
  };
}
// Only one modal job can own an outstanding media read at a time.
let stopJobRead = null,
  jobWrites = null;
// Do not wait for a blocked decoder on Cancel. Discard delayed results
// even if a newer job has already started.
function jobRead(pending, releaseLate) {
  return new Promise((resolve, reject) => {
    const stop = () => {
      stopJobRead = null;
      reject(new DOMException('已取消', 'AbortError'));
    };
    stopJobRead = stop;
    if (abort) stop();
    pending.then(
      (value) => {
        if (stopJobRead !== stop) {
          releaseLate?.(value);
          return;
        }
        stopJobRead = null;
        resolve(value);
      },
      (error) => {
        if (stopJobRead === stop) stopJobRead = null;
        reject(error);
      },
    );
  });
}
function cancelJob() {
  if ($('cancel').disabled) return;
  abort = true;
  stopJobRead?.();
  jobWrites?.abort();
}
$('cancel').onclick = cancelJob;
$('job').oncancel = (e) => {
  e.preventDefault();
  cancelJob();
};
function studio() {
  $('board').multiple = false;
  document.body.classList.remove('home');
  window.scrollTo(0, 0);
}
$('demo').onclick = () => {
  studio();
  sync();
};
$('openAgain').onclick = () => $('load').click();
$('change').onclick = () => $('import').click();
$('helpBtn').onclick = () => $('help').showModal();
const buildBox = $('buildId');
$('copyBuild').hidden = buildBox.value === '开发页';
$('copyBuild').onclick = async () => {
  try {
    await navigator.clipboard.writeText(buildBox.value);
    $('copyBuild').textContent = '已复制';
  } catch {
    buildBox.focus();
    buildBox.select();
    $('copyBuild').textContent = '请按 Ctrl+C';
  }
};
$('help').addEventListener('close', () => ($('copyBuild').textContent = '复制指纹'));
$('dropVideo').onclick = () => $('pick').click();
$('choose').onclick = () => {
  const nav = $('songs');
  if (matchMedia('(max-width:900px)').matches) {
    nav.classList.toggle('expanded');
    if (!nav.classList.contains('expanded')) return;
  }
  nav.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
};
$('more').onclick = () => {
  $('exports').close();
  for (const d of $('help').querySelectorAll('details')) d.open = d.id === 'mp4';
  $('help').showModal();
};
for (const d of [$('help'), $('exports')])
  d.addEventListener('click', (e) => {
    if (e.target !== d) return;
    const box = d.getBoundingClientRect();
    if (
      e.clientX < box.left ||
      e.clientX > box.right ||
      e.clientY < box.top ||
      e.clientY > box.bottom
    )
      d.close();
  });
