'use strict';
// Store only the last deletion per song. Replacing the project drops these keys.
const deletedPages = new WeakMap();
function nav() {
  $('fit').disabled = !movies.size;
  let total = 0;
  for (const el of $('nav').children) {
    const r = Number(el.dataset.r),
      done = tracks[r - 1].pages.some((p) => p.text.trim());
    el.title = [tracks[r - 1].meta.name, movies.get(r)?.name || '未匹配视频']
      .filter(Boolean)
      .join(' · ');
    el.style.borderBottomColor = movies.has(r) ? '#82d3ec' : '';
    el.classList.toggle('active', r === rank);
    el.classList.toggle('ready', done);
    if (done) total++;
  }
  $('count').textContent = total + ' / 50 首已写';
}
function sync() {
  syncArt();
  const t = track();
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
  nav();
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
  track().pages.splice(pg + 1, 0, page);
  markDirty();
  go(rank, pg + 1);
  $('review').focus();
};
$('del').onclick = () => {
  if (track().pages[pg].text && !confirm('删除当前页的锐评？')) return;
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
  row.pages.splice(removed.index, 0, removed.page);
  markDirty();
  go(rank, removed.index);
};
for (const k of ['ratio', 'date', 'theme'])
  $(k).onchange = () => {
    if (k === 'ratio') track().manualRatio = true;
    track()[k] = k === 'theme' ? Number($(k).value) : $(k).value;
    markDirty();
    hint();
    draw();
  };
$('review').oninput = () => {
  track().pages[pg].text = $('review').value;
  syncPageUndo();
  markDirty();
  draw();
  nav();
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
$('cancel').onclick = () => (abort = true);
$('job').oncancel = (e) => {
  e.preventDefault();
  if (!$('cancel').disabled) abort = true;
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
