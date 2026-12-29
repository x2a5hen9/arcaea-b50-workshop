'use strict';
const maxBoards = 60;
function blankReplay(stamp) {
  return { enabled: false, speed: 2.5, items: [], stamp: safeStamp(stamp) };
}
let replay = blankReplay();
const lastPrints = new WeakMap();
function safeStamp(s) {
  const result = { date: validDay(s?.date) ? s.date : '' };
  for (const k of ['ptt', 'b10', 'b50']) {
    const n = s?.[k];
    result[k] =
      typeof n === 'string' && /^\d{1,2}(\.\d{1,5})?$/.test(n) && Number(n) <= 25 ? n : '';
  }
  return result;
}
function replayBoards() {
  if (!atlas) return [];
  if (!lastPrints.has(atlas)) lastPrints.set(atlas, chartPrints(atlas));
  return [...replay.items, { stamp: replay.stamp, sheet: atlas, prints: lastPrints.get(atlas) }];
}
function hasReplay() {
  return !!(atlas && replay.enabled && replay.items.length);
}
function packReplay() {
  const { enabled, speed, stamp, items } = replay;
  return { enabled, speed, stamp, items: items.map(({ stamp, src }) => ({ stamp, src })) };
}
function validReplaySource(src) {
  return typeof src === 'string' && src.length <= 1450000 && src.startsWith('data:image/webp;base64,');
}
function validateReplay(raw) {
  if (raw == null) return;
  if (!Array.isArray(raw.items) || raw.items.length > maxBoards) throw Error('历史分表数量有误');
  for (const [i, item] of raw.items.entries()) {
    const label = '第 ' + (i + 1) + ' 张历史分表';
    if (!validReplaySource(item?.src)) throw Error(label + '图片无效');
    checkImageSize(item.src, 1700, 1000, label);
  }
}
function replayScanner() {
  const c = document.createElement('canvas');
  c.width = 1700;
  c.height = 1000;
  return c.getContext('2d', { willReadFrequently: true });
}
async function replayItem(src, stamp, scanner, inJob = false) {
  if (!validReplaySource(src)) throw Error('历史分表图片无效');
  const sheet = await decode(src, inJob);
  if (sheet.width !== 1700 || sheet.height !== 1000) throw Error('历史分表尺寸有误');
  const ctx = scanner || replayScanner();
  // Transparent pixels must not inherit the previous board.
  ctx.clearRect(0, 0, 1700, 1000);
  ctx.drawImage(sheet, 0, 0);
  return { sheet, src, stamp: safeStamp(stamp), prints: chartPrints(ctx.canvas) };
}
async function unpackReplay(raw, revision) {
  const next = blankReplay(raw?.stamp);
  if (raw == null) return next;
  const scanner = raw.items.length ? replayScanner() : null;
  // Decode pairs concurrently, keeping order and bounding outstanding work.
  // Drawing and reading a decoded board is synchronous on the shared scanner.
  for (let i = 0; i < raw.items.length; i += 2) {
    if (revision !== importRevision || busy) return;
    const batch = raw.items.slice(i, i + 2).map(async (item, offset) => {
      try {
        return await replayItem(item.src, item.stamp, scanner);
      } catch (error) {
        const reason = error.name === 'EncodingError' ? '图片无法读取' : error.message;
        throw Error('第 ' + (i + offset + 1) + ' 张历史分表 · ' + reason);
      }
    });
    const results = await Promise.allSettled(batch);
    if (revision !== importRevision || busy) return;
    for (const result of results) {
      if (result.status === 'rejected') throw result.reason;
      next.items.push(result.value);
    }
  }
  next.enabled = raw.enabled === true && !!next.items.length;
  if ([1.5, 2.5, 4].includes(raw.speed)) next.speed = raw.speed;
  return next;
}
function syncReplay() {
  $('replayRow').hidden = !atlas;
  $('replayOn').checked = hasReplay();
  $('manageReplay').textContent = replay.items.length
    ? '共 ' + (replay.items.length + 1) + ' 张 · 编辑'
    : '添加旧表';
  $('replaySpeed').value = String(replay.speed);
}
function renderReplayList(notice = '') {
  const rows = $('replayList');
  rows.replaceChildren();
  const boards = replayBoards();
  const headings = document.createElement('div');
  headings.className = 'boardLine headings';
  for (const title of ['', '查询时间', 'MAX PTT', 'B10 平均', 'B50 平均', '']) {
    const cell = document.createElement('span');
    cell.textContent = title;
    headings.append(cell);
  }
  rows.append(headings);
  let reversed = false;
  for (const [i, { sheet, stamp }] of boards.entries()) {
    const final = i === boards.length - 1;
    const line = document.createElement('div');
    line.className = 'boardLine';
    const icon = document.createElement('canvas');
    icon.width = 60;
    icon.height = 60;
    icon.getContext('2d').drawImage(sheet, 5, 5, 90, 90, 0, 0, 60, 60);
    const start = document.createElement('button');
    start.className = 'fromBoard';
    start.title = '从这里预览';
    start.setAttribute('aria-label', '从第 ' + (i + 1) + ' 张预览');
    start.disabled = boards.length < 2;
    start.append(icon);
    start.onclick = () => {
      $('replayDialog').close();
      previewEnding(true, onlyReplayPlan(), i * replay.speed);
    };
    line.append(start);
    if (i && stamp.date && stamp.date < boards[i - 1].stamp.date) reversed = true;
    for (const [k, name] of [
      ['date', '查询时间'],
      ['ptt', 'MAX PTT'],
      ['b10', 'B10 平均'],
      ['b50', 'B50 平均'],
    ]) {
      const input = document.createElement('input');
      input.setAttribute('aria-label', '第 ' + (i + 1) + ' 张 ' + name);
      if (k === 'date') input.type = 'datetime-local';
      else {
        input.inputMode = 'decimal';
        input.maxLength = 8;
        input.placeholder = '未识别';
      }
      input.value = stamp[k];
      input.onchange = () => {
        const v = input.value.trim();
        const valid = safeStamp({ [k]: v })[k];
        if (v && !valid) {
          input.value = stamp[k];
          $('replayInfo').textContent = '请检查时间或数值，最多 5 位小数';
          return;
        }
        input.value = stamp[k] = valid;
        if (final && k === 'date') {
          updateDates();
          draw();
        }
        editEnding();
      };
      line.append(input);
    }
    const controls = document.createElement('div');
    controls.className = 'row';
    if (final) controls.textContent = '当前分表';
    else
      for (const [label, action, d] of [
        ['↑', '上移', -1],
        ['↓', '下移', 1],
        ['×', '移除', 0],
      ]) {
        const b = document.createElement('button');
        b.className = 'slim plain';
        b.textContent = label;
        b.title = action;
        b.setAttribute('aria-label', action + '第 ' + (i + 1) + ' 张');
        b.disabled = i + d < 0 || i + d >= replay.items.length;
        b.onclick = () => {
          const [item] = replay.items.splice(i, 1);
          if (d) replay.items.splice(i + d, 0, item);
          if (!replay.items.length) replay.enabled = false;
          editEnding();
          renderReplayList();
        };
        controls.append(b);
      }
    line.append(controls);
    rows.append(line);
  }
  const empty = !replay.items.length;
  $('playReplay').disabled = $('exportReplay').disabled = empty;
  $('sortBoards').disabled = replay.items.length < 2;
  $('addBoards').disabled = replay.items.length >= maxBoards;
  $('replayInfo').textContent =
    notice ||
    (empty
      ? '添加旧表，当前分表自动收尾'
      : reversed
        ? '请核对时间顺序'
        : boards.length + ' 张 · ' + clockText(boards.length * replay.speed + 2));
}
function manageReplay(notice = '') {
  cancelPreview();
  video.pause();
  renderReplayList(notice);
  $('replayDialog').showModal();
}
$('manageReplay').onclick = () => manageReplay();
$('replayOn').onchange = () => {
  if (!replay.items.length) {
    $('replayOn').checked = false;
    manageReplay();
    return;
  }
  replay.enabled = $('replayOn').checked;
  editEnding();
};
$('replaySpeed').onchange = () => {
  replay.speed = Number($('replaySpeed').value);
  editEnding();
  renderReplayList();
};
function orderBoards(items = replay.items) {
  items.sort((a, b) => (a.stamp.date || 'z').localeCompare(b.stamp.date || 'z'));
}
$('sortBoards').onclick = () => {
  orderBoards();
  editEnding();
  renderReplayList();
};
$('addBoards').onclick = () => $('oldBoards').click();
$('oldBoards').onchange = () => {
  const files = [...$('oldBoards').files];
  $('oldBoards').value = '';
  addBoards(files);
};
$('replayDialog').ondrop = (e) => {
  e.stopPropagation();
  e.preventDefault();
  addBoards([...e.dataTransfer.files]);
};

function sameBoard(a, b) {
  if (a.stamp.date && b.stamp.date && a.stamp.date !== b.stamp.date) return false;
  return a.prints.every((x, i) => {
    const y = b.prints[i];
    return (
      (x.score == null || y.score == null || x.score === y.score) &&
      jacketDistance(x.art, y.art) < 12
    );
  });
}
async function loadOldBoard(file, scanner) {
  const im = await decodeBoard(file, true);
  // This batch is sequential. After WebP encoding the same scratch canvas
  // can scan the compressed sheet, without retaining a canvas per input.
  const a = createAtlas(im, boardFormat(im.width, im.height), scanner);
  const stamp = readStamp(im);
  im.removeAttribute('src');
  let src = a.toDataURL('image/webp', 0.92);
  if (src.length > 1450000) src = a.toDataURL('image/webp', 0.78);
  const item = await replayItem(src, stamp, scanner, true);
  if (
    !item.stamp.date &&
    !item.stamp.ptt &&
    item.prints.filter((x) => x.score !== null).length < 10
  )
    throw Error('无法识别分表');
  return item;
}
async function addBoards(files, fresh = false) {
  if (!files.length || busy || (!fresh && !atlas)) return;
  if (fresh && files.length > maxBoards + 1) throw Error('最多选择 ' + (maxBoards + 1) + ' 张分表');
  importRevision++;
  const sources = new Map(),
    scanner = replayScanner();
  const job = $('job'),
    heading = job.querySelector('h2'),
    old = heading.textContent;
  const pending = [];
  const known = fresh ? [] : replayBoards();
  let skipped = 0,
    duplicate = 0,
    current = null;
  busy = true;
  abort = false;
  heading.textContent = '读取分表';
  $('progress').max = files.length;
  $('progress').value = 0;
  job.showModal();
  try {
    for (const [i, file] of files.entries()) {
      if (abort) break;
      $('jobInfo').textContent = i + 1 + ' / ' + files.length + '　' + file.name;
      if (!fresh && replay.items.length + pending.length >= maxBoards) {
        skipped += files.length - i;
        break;
      }
      try {
        const item = await loadOldBoard(file, scanner);
        const existing = known.find((b) => sameBoard(item, b));
        if (existing) {
          if (existing.sheet === atlas) current = item.stamp;
          duplicate++;
        } else {
          pending.push(item);
          if (fresh) sources.set(item, file);
          known.push(item);
        }
      } catch {
        skipped++;
      }
      $('progress').value = i + 1;
    }
    if (abort) return;
    if (fresh) {
      if (!pending.length) throw Error('没有识别到完整分表');
      orderBoards(pending);
      const last = pending.filter((item) => item.stamp.date).at(-1) ?? pending.at(-1);
      const source = sources.get(last);
      if (
        pending.length > 1 &&
        pending.some(
          (item) => !item.stamp.date || (item !== last && item.stamp.date === last.stamp.date),
        ) &&
        !confirm('部分时间缺失或相同。用「' + source.name + '」作最后一张？')
      )
        return;
      const im = await decodeBoard(source, true);
      if (abort) return;
      pending.splice(pending.indexOf(last), 1);
      await startBoard(im, pending);
      switchEditor(true);
    }
    if (current)
      for (const key of Object.keys(current))
        if (!replay.stamp[key]) replay.stamp[key] = current[key];
    if (current) updateDates();
    if (!fresh && pending.length) {
      replay.items.push(...pending);
      replay.enabled = true;
      orderBoards();
    }
    if (!fresh && (pending.length || current)) editEnding();
    const notice = [
      !fresh && pending.length ? '已添加 ' + pending.length + ' 张' : '',
      duplicate ? '重复 ' + duplicate + ' 张' : '',
      skipped ? '跳过 ' + skipped + ' 张' : '',
    ];
    const message = notice.filter(Boolean).join(' · ');
    if (fresh) manageReplay(message);
    else renderReplayList(message);
  } finally {
    busy = false;
    job.close();
    heading.textContent = old;
  }
}
function onlyReplayPlan() {
  const page = replayPlan(replayBoards(), replay.speed);
  return { pages: [page], n: page.n };
}
$('playReplay').onclick = () => {
  $('replayDialog').close();
  previewEnding(true, onlyReplayPlan());
};
$('exportReplay').onclick = () => {
  $('replayDialog').close();
  const plan = onlyReplayPlan();
  const missing = missingMusic([], plan);
  if (missing) return openCue(missing);
  makeMP4([], plan.n, plan, 'B50-分表回溯.mp4');
};
