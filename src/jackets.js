'use strict';
// Store only the square artwork with the project. An appearance preset has no track order.
const jackets = new WeakMap();
function titleRank() {
  if (look.resultCard || !look.chapters) return rank;
  const first = pagePlan(false).find((x) => chapterOf(x.r) === chapterOf(rank) && validClip(x));
  return first?.r ?? rank;
}
function syncArt() {
  $('artRow').hidden = !look.resultCard && !look.chapters && !look.intro;
  if ($('artRow').hidden || $('lookPanel').hidden) return;
  const r = titleRank(),
    full = jackets.has(tracks[r - 1]);
  const old = g;
  try {
    g = $('artIcon').getContext('2d');
    g.clearRect(0, 0, 68, 68);
    jacket(r, 34, 34, 68);
  } finally {
    g = old;
  }
  $('artLabel').textContent = 'B' + r + '　' + (full ? '更换曲绘' : '选曲绘或结算图');
  $('resetArt').hidden = !full;
}
async function restoreJackets(list, fresh) {
  for (const [i, t] of list.entries()) {
    if (t.cover == null) continue;
    if (
      typeof t.cover !== 'string' ||
      t.cover.length > 640000 ||
      !t.cover.startsWith('data:image/webp;base64,')
    )
      throw Error('曲绘格式有误');
    const img = await decode(t.cover);
    if (img.width !== 768 || img.height !== 768) throw Error('曲绘尺寸有误');
    fresh[i].cover = t.cover;
    jackets.set(fresh[i], img);
  }
}
async function changeArt(file) {
  const row = tracks[titleRank() - 1],
    token = Symbol();
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 32000000)
    throw Error('请用 32 MB 内的图片');
  const url = URL.createObjectURL(file);
  loading.set(row, token);
  pictureState();
  try {
    const src = await decode(url);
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
    const img = await decode(data);
    if (busy || loading.get(row) !== token || !tracks.includes(row)) return;
    row.cover = data;
    jackets.set(row, img);
    syncArt();
    appearanceChanged();
  } finally {
    URL.revokeObjectURL(url);
    if (loading.get(row) === token) loading.delete(row);
    pictureState();
  }
}
pick('pickArt', 'artFile', changeArt);
$('pickArt').ondrop = (e) => {
  e.preventDefault();
  e.stopPropagation();
  const file = e.dataTransfer.files[0];
  if (file) changeArt(file).catch((e) => msg(e.message));
};
$('resetArt').onclick = () => {
  const row = tracks[titleRank() - 1];
  loading.delete(row);
  pictureState();
  jackets.delete(row);
  delete row.cover;
  syncArt();
  appearanceChanged();
};
