'use strict';
const imageSlots = { Bg: [1920, 1080], Avatar: [320, 320], Badge: [480, 320] };
function defaultLook() {
  return {
    palette: -1,
    opacity: 75,
    ptt: '',
    resultCard: false,
    intro: false,
    chapters: false,
    title: '',
    Bg: null,
    Avatar: null,
    Badge: null,
  };
}
let look = defaultLook(),
  presetRevision = 0;
const loading = new Map();
function pictureState() {
  for (const id of ['saveLook', 'save', 'export']) $(id).disabled = loading.size > 0;
}
function switchEditor(showLook) {
  $('editPanel').hidden = showLook;
  $('lookPanel').hidden = !showLook;
  if (showLook) syncArt();
  $('lookTab').setAttribute('aria-pressed', String(showLook));
  $('editTab').setAttribute('aria-pressed', String(!showLook));
}
$('editTab').onclick = () => {
  if (titlePreview?.demo || endingPreview?.demo) cancelPreview();
  switchEditor(false);
};
$('lookTab').onclick = () => switchEditor(true);
function pttLabel(value) {
  const s = String(value ?? '').trim();
  if (!s) return '';
  if (!/^\d{1,2}(?:\.\d{0,3})?$/.test(s) || Number(s) > 25)
    throw Error('PTT 请填 0 至 25，最多三位小数');
  return Number(s).toFixed(3);
}
function packLook() {
  const settings = {
    palette: look.palette,
    opacity: look.opacity,
    ptt: look.ptt,
    resultCard: look.resultCard,
    intro: look.intro,
    chapters: look.chapters,
    title: look.title,
  };
  for (const k of Object.keys(imageSlots)) settings[k] = look[k]?.src || null;
  return settings;
}
async function unpackLook(raw) {
  const result = defaultLook();
  if (raw == null) return result;
  if (
    !Number.isInteger(raw.palette) ||
    raw.palette < -1 ||
    raw.palette >= palettes.length ||
    !Number.isInteger(raw.opacity) ||
    raw.opacity < 0 ||
    raw.opacity > 100
  )
    throw Error('外观设置无效');
  result.palette = raw.palette;
  result.opacity = raw.opacity;
  result.ptt = pttLabel(raw.ptt);
  result.resultCard = raw.resultCard === true;
  result.intro = raw.intro === true;
  result.chapters = raw.chapters === true;
  result.title =
    typeof raw.title === 'string' ? raw.title.replace(/[\r\n]/g, ' ').slice(0, 32) : '';
  for (const [slot, [w, h]] of Object.entries(imageSlots)) {
    const data = raw[slot];
    if (data == null) continue;
    if (
      typeof data !== 'string' ||
      data.length > 12500000 ||
      !/^data:image\/(png|webp);base64,/.test(data)
    )
      throw Error('外观图片无效');
    checkImageSize(data, w, h, '外观图片');
  }
  for (const [slot, [w, h]] of Object.entries(imageSlots)) {
    const data = raw[slot];
    if (data == null) continue;
    const im = await decode(data);
    if (im.width !== w || im.height !== h) throw Error('外观图片尺寸不符');
    result[slot] = im;
  }
  return result;
}
function setLook(next, player) {
  if (player != null && typeof player !== 'string') throw Error('外观署名格式有误');
  presetRevision++;
  // A preset only replaces appearance slots. In-flight jacket imports are
  // tracked by their row and already check that it still belongs to the board.
  for (const key of Object.keys(imageSlots)) loading.delete(key);
  pictureState();
  look = next;
  $('player').value = String(player ?? '').slice(0, 28);
  $('bgOpacity').value = look.opacity;
  syncArt();
  syncLook();
}
function syncLook() {
  $('resultOn').checked = look.resultCard;
  $('introOn').checked = look.intro;
  $('chaptersOn').checked = look.chapters;
  $('introText').value = look.title;
  $('introText').hidden = $('introCue').hidden = !look.intro;
  $('tryTitle').disabled = !look.intro && !look.chapters;
  const idx = look.palette;
  $('lookName').textContent = $('theme').options[idx + 1].textContent;
  $('theme').parentElement.hidden = idx !== -1;
  for (const [i, b] of [...$('swatches').children].entries())
    b.setAttribute('aria-pressed', String(i === idx + 1));
  for (const key of Object.keys(imageSlots)) {
    const img = look[key],
      btn = $('pick' + key);
    if (btn.previewImage !== img) {
      btn.previewImage = img;
      btn.style.backgroundImage = img ? 'url("' + img.src + '")' : '';
    }
    btn.dataset.filled = String(!!img);
    btn.firstElementChild.hidden = !!img;
    $('clear' + key).hidden = !img;
  }
  $('opacityRow').hidden = !look.Bg;
  $('opacityText').textContent = look.opacity + '%';
  $('pttValue').disabled = !!look.Badge;
  $('pttValue').value = look.Badge ? '' : look.ptt;
  $('pttValue').placeholder = look.Badge ? '使用图片' : '或填数值，如 13.000';
}
for (const [id, key] of [
  ['resultOn', 'resultCard'],
  ['introOn', 'intro'],
  ['chaptersOn', 'chapters'],
]) {
  $(id).onchange = () => {
    look[key] = $(id).checked;
    syncArt();
    syncLook();
    appearanceChanged();
  };
}
$('introText').oninput = () => {
  look.title = $('introText').value;
  appearanceChanged();
};
function appearanceChanged() {
  if (titlePreview || endingPreview) {
    cancelPreview();
    video.pause();
  }
  previewButton();
  markDirty();
  draw();
}
for (let i = -1; i < palettes.length; i++) {
  const b = document.createElement('button');
  b.title = $('theme').options[i + 1].textContent;
  b.setAttribute('aria-label', b.title);
  if (i === -1) b.textContent = '自动';
  else
    b.style.background =
      'linear-gradient(135deg,' +
      palettes[i][0] +
      ',' +
      palettes[i][1] +
      ' 64%,' +
      palettes[i][3] +
      ' 65%)';
  b.onclick = () => {
    look.palette = i;
    syncLook();
    appearanceChanged();
  };
  $('swatches').append(b);
}
$('bgOpacity').oninput = () => {
  look.opacity = Number($('bgOpacity').value);
  $('opacityText').textContent = look.opacity + '%';
  appearanceChanged();
};
$('pttValue').oninput = (e) => {
  try {
    look.ptt = pttLabel(e.target.value);
    appearanceChanged();
  } catch {
    /* Retain last valid value until blur. */
  }
};
$('pttValue').onchange = (e) => {
  try {
    pttLabel(e.target.value);
  } catch (err) {
    msg(err.message);
  }
  e.target.value = look.ptt;
};
async function imageForSlot(file, slot) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 32000000)
    throw Error('请选 32 MB 以内的 PNG、JPG 或 WebP');
  const url = URL.createObjectURL(file);
  try {
    const source = await decode(url),
      [w, h] = imageSlots[slot];
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    const z = (slot === 'Badge' ? Math.min : Math.max)(w / source.width, h / source.height);
    const dw = source.width * z,
      dh = source.height * z;
    ctx.drawImage(source, (w - dw) / 2, (h - dh) / 2, dw, dh);
    return decode(slot === 'Bg' ? canvas.toDataURL('image/webp', 0.93) : canvas.toDataURL());
  } finally {
    URL.revokeObjectURL(url);
  }
}
async function putPicture(file, key) {
  const id = Symbol(key);
  loading.set(key, id);
  pictureState();
  try {
    const img = await imageForSlot(file, key);
    if (loading.get(key) !== id || busy) return;
    look[key] = img;
    syncLook();
    appearanceChanged();
  } catch (e) {
    if (loading.get(key) === id) msg(e.name === 'EncodingError' ? '图片无法读取' : e.message);
  } finally {
    if (loading.get(key) === id) loading.delete(key);
    pictureState();
  }
}
for (const key of Object.keys(imageSlots)) {
  const button = $('pick' + key);
  button.onclick = () => {
    const input = $('lookFile');
    input.onchange = () => {
      const f = input.files[0];
      input.value = '';
      if (f) putPicture(f, key);
    };
    input.click();
  };
  button.ondragover = (e) => {
    e.preventDefault();
    button.classList.add('dragging');
  };
  button.ondragleave = () => button.classList.remove('dragging');
  button.ondrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    button.classList.remove('dragging');
    const f = e.dataTransfer.files[0];
    if (f) putPicture(f, key);
  };
  $('clear' + key).onclick = () => {
    loading.delete(key);
    pictureState();
    look[key] = null;
    syncLook();
    appearanceChanged();
  };
}
$('resetLook').onclick = () => {
  if (!confirm('恢复默认外观并清除署名？')) return;
  setLook(defaultLook(), '');
  appearanceChanged();
};
$('saveLook').onclick = () => {
  const preset = { format: 'b50-look-v1', player: $('player').value, look: packLook() };
  download(new Blob([JSON.stringify(preset)], { type: 'application/json' }), 'B50-外观.json');
};
pick('loadLook', 'lookJson', async (f) => {
  if (f.size > 16000000) throw Error('外观文件过大');
  const revision = ++presetRevision;
  let data;
  try {
    data = JSON.parse((await f.text()).replace(/^\uFEFF/, ''));
  } catch {
    throw Error('外观文件无效');
  }
  if (data?.format !== 'b50-look-v1' || !data.look) throw Error('请选择工坊外观文件');
  const next = await unpackLook(data.look);
  if (busy || revision !== presetRevision) return;
  setLook(next, data.player);
  appearanceChanged();
});
syncLook();
