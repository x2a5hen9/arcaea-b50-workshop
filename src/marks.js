'use strict';

// Clip and performance frames are relative to their source. Other scenes use
// their own clock, so changes earlier in the film never slide later marks.
function markScene({ kind, clip, page }) {
  if (kind === 'clip' || kind === 'show') return kind + ':' + clip.r;
  if (kind === 'chapter') return 'chapter:' + chapterOf(clip.r);
  if (kind === 'tail') return 'tail:' + page.key;
  return 'intro';
}
function markPage(item) {
  return item.kind === 'clip' ? item.clip.j : item.page?.index ?? 0;
}
function markStart(item) {
  if (item.kind === 'clip') return Math.round(item.clip.p.start * FPS);
  if (item.kind === 'show') return Math.round(tracks[item.clip.r - 1].show.start * FPS);
  return 0;
}

const maxFilmMarks = 1000;
function readMarks(data) {
  if (data == null) return [];
  function invalid() {
    throw Error('预览标记格式有误');
  }
  if (!Array.isArray(data) || data.length > maxFilmMarks) invalid();
  const seen = new Set();
  return data.map((value) => {
    const { scene, page, frame } = value ?? {};
    const pages = typeof scene !== 'string' ? 0 :
      scene.startsWith('clip:') ? 20 : /^tail:(sources|thanks|message)$/.test(scene) ? 90 : 1;
    if (
      typeof scene !== 'string' ||
      !/^(intro|(?:clip|show):(?:[1-9]|[1-4]\d|50)|chapter:[0-4]|tail:(?:sources|thanks|message|replay))$/.test(scene) ||
      !Number.isInteger(page) || page < 0 || page >= pages ||
      !Number.isSafeInteger(frame) || frame < 0
    ) invalid();
    const key = [scene, page, frame].join('/');
    if (seen.has(key)) invalid();
    seen.add(key);
    return { scene, page, frame };
  });
}

function resolvedMarks(plan) {
  if (!filmMarks.length) return [];
  const scenes = new Map();
  for (const item of plan.items) {
    const key = markScene(item);
    if (!scenes.has(key)) scenes.set(key, []);
    scenes.get(key).push(item);
  }
  return filmMarks.map((mark) => {
    const options = (scenes.get(mark.scene) || []).filter((i) => {
      const local = mark.frame - markStart(i);
      return local >= 0 && local < i.n;
    });
    // After a split, the marked source frame may now belong to the next page.
    const item = options.find((i) => markPage(i) === mark.page) ??
      (options.length === 1 && options[0].kind === 'clip' ? options[0] : null);
    const frame = item ? item.offset + mark.frame - markStart(item) : Infinity;
    return { mark, item, frame };
  }).sort((a, b) => a.frame - b.frame);
}

function refreshMarkCount() {
  const n = filmMarks.length;
  $('overviewMarks').hidden = $('markList').hidden = !n;
  $('overviewMarks').textContent = '标记 · ' + n;
  $('markList').textContent = n + ' ▾';
}
function syncMarkButton(s) {
  const b = $('filmMark');
  const disabled = s.seek || s.wait || s.last < 0;
  if (b.disabled !== disabled) b.disabled = disabled;
  const active = s.marked.has(s.frame);
  if (b.getAttribute('aria-pressed') === String(active)) return;
  b.setAttribute('aria-pressed', String(active));
  b.title = active ? '取消标记 (M)' : '标记此处 (M)';
}
function drawMarkTicks() {
  const s = screening;
  refreshMarkCount();
  if (!s) return;
  const seek = $('filmSeek'),
    low = Number(seek.min),
    high = Number(seek.max),
    ticks = document.createDocumentFragment();
  s.marked = new Map();
  for (const { frame, mark } of resolvedMarks(s.plan)) {
    if (frame < low || frame > high || s.marked.has(frame)) continue;
    s.marked.set(frame, mark);
    const tick = document.createElement('i');
    tick.style.left = ((frame - low) / (high - low)) * 100 + '%';
    ticks.append(tick);
  }
  $('markTicks').replaceChildren(ticks);
  syncMarkButton(s);
}
function saveMarks() {
  // Markers are project-only. A previously packaged overlay ZIP is still valid.
  dirty = true;
  queueDraft();
  syncOverview();
  drawMarkTicks();
}
function toggleFilmMark() {
  const s = screening;
  if (!s?.item || s.last !== s.frame || s.wait || s.seek || s.note || busy) return;
  const existing = s.marked.get(s.frame);
  if (existing) filmMarks.splice(filmMarks.indexOf(existing), 1);
  else {
    if (filmMarks.length >= maxFilmMarks) return openMarks(s.plan);
    const { item } = s;
    filmMarks.push({
      scene: markScene(item),
      page: markPage(item),
      frame: markStart(item) + s.frame - item.offset,
    });
  }
  saveMarks();
}

function removedMarkLabel({ scene, page, frame }) {
  const [kind, id] = scene.split(':');
  const label = {
    clip: 'B' + id,
    show: 'B' + id + ' · 曲前演出',
    intro: '片头',
    chapter: 'CHAPTER ' + chapterNames[id],
    tail: id === 'replay' ? '分表回溯' : sections[id]?.[0] || '寄语',
  }[kind];
  return [label, page ? '第 ' + (page + 1) + ' 页' : '', screenTime(frame)].filter(Boolean).join('　');
}
function openMarks(plan) {
  const s = screening, playing = s?.playing;
  const dialog = $('markDialog'), list = $('markRows');
  if (playing) screenToggle();
  let jumped = false;
  function jump(frame) {
    jumped = true;
    dialog.close();
    if (!s) screenFilm(plan);
    const player = screening;
    player.playing = false;
    if (player.range && (frame < player.range.start || frame >= player.range.end))
      setPreviewMode(null);
    seekManually(frame);
    $('filmPlay').focus({ preventScroll: true });
  }
  function populate() {
    const rows = document.createDocumentFragment();
    if (filmMarks.length >= maxFilmMarks) {
      const warning = document.createElement('p');
      warning.textContent = '标记已满，请先移除已处理的标记。';
      rows.append(warning);
    }
    for (const { item, frame, mark } of resolvedMarks(plan)) {
      const row = document.createElement('div'),
        time = document.createElement('small'),
        target = document.createElement('button'),
        remove = document.createElement('button');
      time.textContent = item ? screenTime(frame) : '已移出';
      const label = document.createElement('span');
      label.textContent = item
        ? [item.title, item.info].filter(Boolean).join('　')
        : removedMarkLabel(mark);
      target.append(time, label);
      target.disabled = !item;
      target.onclick = () => jump(frame);
      remove.textContent = '×';
      remove.title = '移除标记';
      remove.setAttribute('aria-label', '移除标记 ' + time.textContent);
      remove.onclick = () => {
        filmMarks.splice(filmMarks.indexOf(mark), 1);
        saveMarks();
        if (filmMarks.length) populate();
        else {
          dialog.close();
          // The opener disappears with the last marker. Keep shortcuts active.
          $(s ? 'filmPlay' : 'proofOpen').focus({ preventScroll: true });
        }
      };
      row.append(target, remove);
      rows.append(row);
    }
    list.replaceChildren(rows);
  }
  dialog.onclose = () => {
    if (dialog.open) return;
    list.replaceChildren();
    dialog.onclose = null;
    if (playing && !jumped && s === screening && !document.hidden) {
      resumeScreen(s);
      drawSoon(s);
    }
  };
  populate();
  dialog.showModal();
  list.scrollTop = 0;
}
$('filmMark').onclick = toggleFilmMark;
$('markList').onclick = () => openMarks(screening.plan);
