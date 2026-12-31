'use strict';
// A slow image decode or file read must not replace a more recent selection.
let importRevision = 0;
async function decode(url, inJob = false) {
  const img = new Image();
  img.src = url;
  try {
    if (inJob) await jobRead(img.decode());
    else await img.decode();
  } catch (error) {
    img.removeAttribute('src');
    throw error;
  }
  return img;
}
async function decodeBoard(file, inJob = false) {
  if (file.size > 32000000 || !/^image\/(jpeg|png|webp)$/.test(file.type))
    throw Error('请选择 32 MB 以内的 JPG、PNG 或 WebP 分表原图。');
  const url = URL.createObjectURL(file);
  let im;
  try {
    im = await decode(url, inJob);
  } finally {
    URL.revokeObjectURL(url);
  }
  const w = im.width,
    h = im.height;
  const format = boardFormat(w, h);
  if (!format) throw Error('请使用完整的 5 × 10 横版分表。暂不支持长图、旧版 B30 或裁剪图。');
  return im;
}
async function importBoard(file) {
  if (busy) return;
  const revision = ++importRevision;
  const im = await decodeBoard(file);
  if (revision !== importRevision || busy) return;
  return startBoard(im);
}
function reusableSongs(previous, next) {
  function unique(rows) {
    const map = new Map();
    for (const row of rows) {
      const key = chartKey(row.meta);
      if (key) map.set(key, map.has(key) ? null : row);
    }
    return map;
  }
  const old = unique(previous),
    pairs = [];
  for (const [key, row] of unique(next)) {
    const from = old.get(key);
    if (!row || !from) continue;
    if (
      from.show ||
      from.cover ||
      from.rating ||
      from.pages.length > 1 ||
      from.pages.some((p) => p.text || p.start != null || p.end != null)
    )
      pairs.push([from, row]);
  }
  return pairs;
}
function chooseReuse(count) {
  const dialog = $('swapBoard');
  $('inheritBoard').textContent = '沿用 ' + count + ' 首';
  dialog.returnValue = 'cancel';
  dialog.showModal();
  return new Promise((resolve) =>
    dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true }),
  );
}
async function startBoard(im, history = []) {
  const { width: w, height: h } = im;
  const format = boardFormat(w, h);
  const a = createAtlas(im, format);
  const next = recognize(a, localTitles()).map((meta) => ({ ...clean(), meta, autoDate: true }));
  const pairs = atlas ? reusableSongs(tracks, next) : [];
  let reused = 0;
  if (pairs.length) {
    const revision = importRevision,
      previous = tracks;
    const choice = await chooseReuse(pairs.length);
    if (revision !== importRevision || tracks !== previous || !['reuse', 'fresh'].includes(choice))
      return;
    if (choice === 'reuse') {
      for (const [from, to] of pairs) {
        to.pages = from.pages.map((p) => ({ ...p }));
        to.rating = from.rating;
        if (from.show) {
          to.show = { ...from.show };
          if (showFiles.has(from)) showFiles.set(to, showFiles.get(from));
        }
        if (from.cover && jackets.has(from)) {
          to.cover = from.cover;
          jackets.set(to, jackets.get(from));
        }
      }
      reused = pairs.length;
    }
  } else if ((dirty || atlas) && !confirm('换表会清空逐曲内容、标记、回溯和片尾，保留全片外观。继续吗？'))
    return;
  switchDraft();
  clearSongHistory();
  studio();
  movies.clear();
  showMovie();
  atlas = a;
  replay = blankReplay(readStamp(im));
  replay.items = history;
  replay.enabled = history.length > 0;
  setEnding(readEnding({ enabled: replay.enabled }));
  tracks = next;
  filmMarks = [];
  updateDates();
  resetMatches();
  switchEditor(false);
  markDirty();
  go(50);
  $('format').textContent = w + ' × ' + h;
  $('status').textContent = '';
  await restoreFolder();
  if (reused) msg('已沿用 ' + reused + ' 首');
}
async function importBoards(files) {
  if (!files.length || busy) return;
  if (files.length === 1) return importBoard(files[0]);
  if (document.body.classList.contains('home')) return addBoards(files, true);
  if (!atlas) throw Error('请先选择一张当前分表');
  manageReplay();
  return addBoards(files);
}
pick('import', 'board', (_, files) => importBoards(files));
window.ondragover = (e) => e.preventDefault();
window.ondrop = async (e) => {
  e.preventDefault();
  if (busy || document.querySelector('dialog[open]:not(#library)')) return;
  if ($('library').open && ![...e.dataTransfer.files].some(isVideo)) return;
  if (!$('lookPanel').hidden && e.dataTransfer.files[0]?.type.startsWith('image/')) {
    msg('请将图片拖到对应的选图框。');
    return;
  }
  if (e.dataTransfer.files.length)
    try {
      if (atlas && [...e.dataTransfer.files].some(isVideo)) {
        await ingest([...e.dataTransfer.files]);
        if (!$('library').open) openLibrary();
      } else await importBoards([...e.dataTransfer.files]);
    } catch (err) {
      msg(err.message);
    }
};
function resetDownload() {
  const a = $('retry');
  if (!a.hidden) {
    URL.revokeObjectURL(a.href);
    a.removeAttribute('href');
    a.hidden = true;
    if ($('status').textContent.startsWith('已打包')) $('status').textContent = '';
  }
}
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
// Cards are immutable for the lifetime of a board.
const cardImages = new WeakMap();
function projectData() {
  if (atlas && !cardImages.has(atlas)) {
    // Canvas encoding may return "data:," instead of throwing. Never cache
    // a failed snapshot or replace a good draft with an unreadable project.
    const cards = atlas.toDataURL();
    if (!cards.startsWith('data:image/png;base64,')) throw Error('成绩卡编码失败');
    checkImageSize(cards, 1700, 1000, '工程成绩卡');
    cardImages.set(atlas, cards);
  }
  return {
    format: 'b50-overlay-v1',
    balance: $('balance').checked,
    player: $('player').value,
    look: packLook(),
    ending: { ...ending },
    replay: packReplay(),
    ...(filmMarks.length ? { marks: filmMarks.map((m) => ({ ...m })) } : {}),
    rank,
    pg,
    tracks,
    cards: cardImages.get(atlas) || null,
  };
}
$('save').onclick = () => {
  try {
    const json = JSON.stringify(projectData());
    flushDraft();
    download(new Blob([json], { type: 'application/json' }), 'B50-叠图工程.json');
    dirty = false;
    msg('工程已保存，不含音视频。');
  } catch {
    msg('工程保存失败，请保留当前页面并重试。');
  }
};
pick('load', 'project', async (f) => {
  if (f.size > 160000000) throw Error('工程文件过大');
  const revision = ++importRevision;
  const text = await f.text();
  if (revision !== importRevision || busy) return;
  let data;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw Error('工程文件无效，请重新选择。');
  }
  await openProject(data, false, revision);
});
function confirmLegacy(list) {
  const mismatch = list.flatMap((song, i) => {
    const name = tracks[i].meta.name;
    if (
      !name ||
      typeof song.name !== 'string' ||
      !song.name.trim() ||
      titleKey(name) === titleKey(song.name)
    )
      return [];
    return ['B' + (i + 1) + '　' + song.name.slice(0, 40) + ' → ' + name.slice(0, 40)];
  });
  if (mismatch.length)
    return confirm(
      mismatch.length +
        ' 首曲名与当前分表不同。\n' +
        mismatch.slice(0, 3).join('\n') +
        '\n仍按排名覆盖点评、选段和星级？',
    );
  return confirm('按 B1 到 B50 的排名导入点评、选段和星级？请确认分表顺序一致。');
}
async function openProject(data, recovering = false, revision = ++importRevision, draftId = null) {
  if (revision !== importRevision || busy) return;
  if (data?.format === 'b50-look-v1') throw Error('请在「外观」里套用此文件。');
  if (!data || typeof data !== 'object') throw Error('工程文件无效');
  const legacy = Array.isArray(data.songs) && data.songs.length === 50 && data.version === 1;
  if (legacy && !atlas) throw Error('旧版逐曲工程不含成绩图，请先导入对应分表图。');
  const list = legacy ? data.songs : data.tracks;
  if ((!legacy && data.format !== 'b50-overlay-v1') || !Array.isArray(list) || list.length !== 50)
    throw Error('请选择工坊工程或旧版逐曲工程。');
  if (!legacy && data.player != null && typeof data.player !== 'string')
    throw Error('工程署名格式有误');
  const fresh = list.map((a, i) => {
    if (
      !Array.isArray(a?.pages) ||
      a.pages.length < 1 ||
      a.pages.length > 20 ||
      (legacy && a.rank !== i + 1)
    )
      throw Error('第 ' + (i + 1) + ' 首的页数或排名有误');
    const item = legacy ? { ...tracks[i] } : clean();
    if (!legacy && a.meta != null) {
      try {
        item.meta = cleanMeta(a.meta);
      } catch (error) {
        throw Error('B' + (i + 1) + ' · ' + error.message);
      }
    }
    if (!legacy && a.show != null) {
      try {
        item.show = readCue(a.show, true);
      } catch (error) {
        throw Error('B' + (i + 1) + ' 曲前演出 · ' + error.message);
      }
    }
    if (legacy && showFiles.has(tracks[i])) showFiles.set(item, showFiles.get(tracks[i]));
    if (legacy && jackets.has(tracks[i])) jackets.set(item, jackets.get(tracks[i]));
    if (Number.isInteger(a.rating) && a.rating >= 0 && a.rating <= 5) item.rating = a.rating;
    if (['16:9', '4:3'].includes(a.ratio)) item.ratio = a.ratio;
    if (a.manualRatio === true) item.manualRatio = true;
    if (!legacy && a.autoDate === true) item.autoDate = true;
    if (legacy && a.date) delete item.autoDate;
    if (Number.isInteger(a.theme) && a.theme >= -1 && a.theme <= 4) item.theme = a.theme;
    if (typeof a.date === 'string' && /^\d{4}-\d\d-\d\d$/.test(a.date)) item.date = a.date;
    item.pages = a.pages.map((p, j) => {
      const location = 'B' + (i + 1) + ' 第 ' + (j + 1) + ' 页 · ';
      if (typeof p?.text !== 'string' || p.text.length > 3000)
        throw Error(location + '文案字段有误');
      let q = { text: p.text };
      for (const k of ['start', 'end']) {
        if (p[k] == null) continue;
        if (!Number.isFinite(p[k]) || p[k] < 0) {
          if (legacy) continue;
          throw Error(location + (k === 'start' ? '起点' : '终点') + '时间无效');
        }
        q[k] = p[k];
      }
      return q;
    });
    return item;
  });
  const credits = legacy ? null : readEnding(data.ending);
  const marks = legacy ? [] : readMarks(data.marks);
  const hasCards = !legacy && data.cards != null && data.cards !== '';
  if (!legacy) {
    if (hasCards) {
      if (typeof data.cards !== 'string' || !data.cards.startsWith('data:image/png;base64,'))
        throw Error('工程成绩卡无效');
      checkImageSize(data.cards, 1700, 1000, '工程成绩卡');
    }
    validateReplay(data.replay);
    validateJackets(list);
  }
  const style = legacy ? null : await unpackLook(data.look);
  if (!legacy) {
    await restoreJackets(list, fresh, revision);
    if (revision !== importRevision || busy) return;
  }
  const historyData = legacy ? null : await unpackReplay(data.replay, revision);
  if (revision !== importRevision || busy) return;
  let a = legacy ? atlas : null;
  if (hasCards) {
    const im = await decode(data.cards);
    if (im.width !== 1700 || im.height !== 1000) throw Error('成绩卡尺寸不匹配');
    a = document.createElement('canvas');
    a.width = 1700;
    a.height = 1000;
    a.getContext('2d').drawImage(im, 0, 0);
  }
  if (revision !== importRevision || busy) return;
  if (
    legacy
      ? !confirmLegacy(list)
      : dirty && !draftId && !confirm('放弃当前未保存的内容并打开工程？')
  )
    return;
  if (!legacy) switchDraft(draftId);
  clearSongHistory();
  studio();
  resetDownload();
  if (!legacy) {
    resetMatches();
    if (a && list.some((t) => !t.meta)) {
      const data = recognize(a, localTitles());
      fresh.forEach((t, i) => {
        if (!list[i].meta) t.meta = data[i];
      });
    }
  }
  clearMovie();
  tracks = fresh;
  filmMarks = marks;
  atlas = a;
  if (!legacy) {
    $('balance').checked = data.balance !== false;
    setLook(style, data.player);
    replay = historyData;
    setEnding(credits);
  }
  switchEditor(false);
  const r = Number.isInteger(data.rank) && data.rank >= 1 && data.rank <= 50 ? data.rank : 50;
  cancelDraftTimer();
  dirty = recovering;
  if (legacy) markDirty();
  rank = r;
  const page = legacy ? (data.page ?? data.pg) : data.pg;
  pg = Number.isInteger(page) && tracks[r - 1].pages[page] ? page : 0;
  showMovie();
  sync();
  $('format').textContent = '';
  $('status').textContent = legacy
    ? '已按排名导入旧版文字与星级。请检查长文案是否需要分页。'
    : '工程已打开。';
  if (!legacy) {
    await Promise.all([restoreFolder(), draftId && restoreCueLinks(data.localCues)]);
  }
  if (recovering) msg('已恢复草稿。');
}
window.onbeforeunload = (e) => {
  if (dirty || busy || pendingCorrection()) {
    e.preventDefault();
    e.returnValue = '';
  }
};
