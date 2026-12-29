'use strict';
// Store only the square artwork with the project. An appearance preset has no track order.
const jackets = new WeakMap();
function titleRank() {
  if (!look.chapters) return rank;
  const first = pagePlan(false).find((x) => chapterOf(x.r) === chapterOf(rank) && validClip(x));
  return first?.r ?? rank;
}
function artRank() {
  return look.resultCard ? rank : titleRank();
}
function syncArt() {
  $('artRow').hidden = !look.resultCard && !look.chapters && !look.intro;
  if ($('artRow').hidden || $('lookPanel').hidden) return;
  const r = artRank(),
    full = jackets.has(tracks[r - 1]);
  const old = g;
  try {
    g = $('artIcon').getContext('2d');
    g.clearRect(0, 0, 68, 68);
    jacket(r, 34, 34, 68);
  } finally {
    g = old;
  }
  $('artLabel').textContent = 'B' + r + '　' + (full ? '更换曲绘' : '选曲绘') + '（可多选）';
  $('resetArt').hidden = !full;
}
function validateJackets(list) {
  for (const [i, t] of list.entries()) {
    if (t.cover == null) continue;
    const label = 'B' + (i + 1) + ' · ';
    if (
      typeof t.cover !== 'string' ||
      t.cover.length > 640000 ||
      !t.cover.startsWith('data:image/webp;base64,')
    )
      throw Error(label + '曲绘格式有误');
    checkImageSize(t.cover, 768, 768, label + '曲绘');
  }
}
async function restoreJackets(list, fresh, revision) {
  for (const [i, t] of list.entries()) {
    if (revision !== importRevision || busy) return;
    if (t.cover == null) continue;
    const label = 'B' + (i + 1) + ' · ';
    let img;
    try {
      img = await decode(t.cover);
    } catch {
      if (revision !== importRevision || busy) return;
      throw Error(label + '曲绘无法读取');
    }
    if (img.width !== 768 || img.height !== 768) throw Error(label + '曲绘尺寸有误');
    fresh[i].cover = t.cover;
    jackets.set(fresh[i], img);
  }
}
async function readArt(file, inJob = false) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 32000000)
    throw Error('请用 32 MB 内的图片');
  const url = URL.createObjectURL(file);
  try {
    const src = await decode(url, inJob);
    const w = src.width,
      h = src.height;
    const result = Math.abs(w / h - 2360 / 1640) < 0.003;
    if (!result && Math.abs(w / h - 1) > 0.03) throw Error('请选择方形曲绘或 2360 × 1640 的结算图');
    const c = document.createElement('canvas');
    c.width = c.height = 768;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    const crop = result
      ? [(56 * w) / 2360, (651 * h) / 1640, (692 * w) / 2360, (692 * h) / 1640]
      : [0, 0, w, h];
    ctx.drawImage(src, ...crop, 0, 0, 768, 768);
    let data = c.toDataURL('image/webp', 0.91);
    if (data.length > 640000) data = c.toDataURL('image/webp', 0.74);
    if (data.length > 640000 || !data.startsWith('data:image/webp;base64,'))
      throw Error('曲绘过大，请换一张图');
    return { data, img: await decode(data, inJob) };
  } finally {
    URL.revokeObjectURL(url);
  }
}
function putArt(row, { data, img }) {
  row.cover = data;
  jackets.set(row, img);
}
async function changeArt(file, files = [file]) {
  if (busy) return;
  if (files.length > 1) return batchArt(files);
  const row = tracks[artRank() - 1],
    token = Symbol();
  loading.set(row, token);
  pictureState();
  try {
    const art = await readArt(file);
    if (busy || loading.get(row) !== token || !tracks.includes(row)) return;
    putArt(row, art);
    syncArt();
    appearanceChanged();
  } finally {
    if (loading.get(row) === token) loading.delete(row);
    pictureState();
  }
}
async function batchArt(files) {
  if (loading.size) throw Error('请等图片加载完成');
  const { group, dupes } = matchByRank(files, /\.(png|jpe?g|webp)$/i);
  if (!group.size) throw Error(dupes.size ? '曲绘编号重复' : '文件名请以 B01 至 B50 开头');
  const replace = [...group.keys()].filter((r) => jackets.has(tracks[r - 1])).length;
  if (replace && !confirm('将替换 ' + replace + ' 张已选曲绘，继续？')) return;
  cancelPreview();
  video.pause();
  const job = $('job'),
    heading = job.querySelector('h2'),
    old = heading.textContent;
  const pending = new Map(),
    skipped = [...dupes];
  busy = true;
  abort = false;
  heading.textContent = '读取曲绘';
  $('progress').max = group.size;
  $('progress').value = 0;
  job.showModal();
  try {
    for (const [r, file] of group) {
      $('jobInfo').textContent = 'B' + r + '　' + file.name;
      try {
        pending.set(tracks[r - 1], await readArt(file, true));
      } catch {
        skipped.push(r);
      }
      if (abort) return;
      $('progress').value++;
    }
    for (const [row, art] of pending) putArt(row, art);
  } finally {
    job.close();
    heading.textContent = old;
    busy = false;
  }
  if (pending.size) {
    syncArt();
    appearanceChanged();
  }
  const missed = files.length - pending.size;
  const why = skipped.length
    ? '（' +
      skipped
        .slice(0, 4)
        .map((r) => 'B' + r)
        .join('、') +
      (skipped.length > 4 ? ' 等' : '') +
      '）'
    : '';
  msg('已导入 ' + pending.size + ' 张曲绘' + (missed ? '，跳过 ' + missed + ' 张' + why : ''));
}
pick('pickArt', 'artFile', changeArt);
$('pickArt').ondrop = (e) => {
  e.preventDefault();
  e.stopPropagation();
  const files = [...e.dataTransfer.files];
  if (files.length) changeArt(files[0], files).catch((e) => msg(e.message));
};
$('resetArt').onclick = () => {
  const row = tracks[artRank() - 1];
  loading.delete(row);
  pictureState();
  jackets.delete(row);
  delete row.cover;
  syncArt();
  appearanceChanged();
};
