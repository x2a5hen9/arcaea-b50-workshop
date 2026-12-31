'use strict';
// Files stay in memory only. Remember explicit choices by chart, never by B rank.
const libraryPool = new Map(),
  pins = new Map(),
  rankedFiles = new Set();
let matches = [],
  inspecting = 1;
function preferences() {
  try {
    return new Map(JSON.parse(localStorage.getItem('b50.choices') || '[]'));
  } catch {
    return new Map();
  }
}
function storePrefs(prefs) {
  try {
    localStorage.setItem('b50.choices', JSON.stringify([...prefs]));
  } catch {}
}
function pinVideo(r, file) {
  resetFolderRequest();
  forgetCorrection();
  const key = chartKey(tracks[r - 1].meta),
    prefs = preferences();
  if (file) {
    libraryPool.set(fileKey(file), file);
    if (key) prefs.set(key, fileKey(file));
  } else prefs.delete(key);
  pins.set(r, file);
  storePrefs(prefs);
}
function resetMatches() {
  resetFolderRequest();
  forgetCorrection();
  matches = [];
  movies.clear();
  pins.clear();
  rankedFiles.clear();
  $('findSong').value = '';
  $('libFilter').value = 'all';
}
function refreshMatches() {
  const prefs = preferences(),
    chosen = new Map(pins);
  const keys = tracks.map((t) => chartKey(t.meta));
  keys.forEach((key, i) => {
    if (!key || chosen.has(i + 1) || !prefs.has(key) || keys.indexOf(key) !== keys.lastIndexOf(key))
      return;
    const f = preferredFile(libraryPool, prefs.get(key));
    if (f) chosen.set(i + 1, f);
  });
  matches = matchLibrary(tracks, [...libraryPool.values()], rankedFiles, chosen);
  movies.clear();
  matches.forEach((x, i) => {
    if (x.file) movies.set(i + 1, x.file);
  });
  // The editor and the export plan must refer to the same File, including
  // when another tab has changed a saved choice. Retain the decoder, seek
  // position and pending scan when only other songs changed.
  if (!waveFile || waveFile !== movies.get(rank)) showMovie();
}
async function reuseVideos() {
  refreshMatches();
  sync();
  if (movies.size) await applyRatios(true);
}
function pendingCorrection() {
  return $('library').open && !$('applyMeta').disabled;
}
function keepCorrection() {
  if (!pendingCorrection()) return false;
  $('libNote').textContent = '请先保存校对。';
  $('applyMeta').focus();
  return true;
}
function allowLeave() {
  return !pendingCorrection() || confirm('放弃未保存的校对？');
}
function guardLibraryClose(event) {
  if (!allowLeave()) event.preventDefault();
}
$('library').oncancel = guardLibraryClose;
$('library').querySelector('form[method="dialog"]').onsubmit = guardLibraryClose;

async function ingest(files, folder = false, handle = null) {
  if (busy || keepCorrection()) return;
  const videos = files.filter(isVideo),
    list = videos.filter((file) => file.size > 0),
    empty = videos.length - list.length;
  if (!list.length) {
    const text = empty ? '视频文件均为空，已保留原列表。' : '没有找到可用的视频文件。';
    if ($('library').open) $('libNote').textContent = text;
    else msg(text);
    return;
  }
  forgetCorrection();
  if (folder) {
    libraryPool.clear();
    resetMatches();
  } else resetFolderRequest();
  for (const f of list) {
    const k = fileKey(f);
    libraryPool.set(k, f);
    rankedFiles.add(k);
  }
  if (folder) void rememberFolder(handle);
  await reuseVideos();
  if ($('library').open) {
    renderLibrary();
    inspect(matches.findIndex((x) => !x.file) + 1 || inspecting);
  }
  $('status').textContent =
    '已配 ' + movies.size + ' / 50 首。' + (movies.size < 50 ? '在素材库里查看未匹配项。' : '');
  if (empty) {
    const warning = '已跳过 ' + empty + ' 个空视频文件。';
    $('status').textContent += warning;
    if ($('library').open) $('libNote').textContent = warning;
  }
}
function openLibrary() {
  cancelPreview();
  video.pause();
  refreshMatches();
  sync();
  $('findSong').value = '';
  $('libFilter').value = 'all';
  $('library').showModal();
  renderLibrary();
  inspect(rank);
}
$('multi').onclick = openLibrary;
$('addFiles').onclick = () => !keepCorrection() && $('movies').click();
for (const id of ['movies', 'folder'])
  $(id).onchange = async () => {
    const files = [...$(id).files];
    $(id).value = '';
    await ingest(files, id === 'folder');
  };
$('clearPool').onclick = () => {
  if (keepCorrection() || !confirm('清空当前列表和本机记住的选片记录？不会删除视频文件。')) return;
  libraryPool.clear();
  storePrefs(new Map());
  void rememberFolder(null);
  resetMatches();
  refreshMatches();
  sync();
  renderLibrary();
  inspect(inspecting);
};
function renderLibrary() {
  const missing = 50 - movies.size,
    check = tracks.filter((t) => !completeInfo(t.meta)).length;
  syncLinkButton();
  $('chooseFolder').textContent = libraryPool.size ? '更换视频文件夹' : '选择视频文件夹';
  $('libCount').textContent =
    '已配 ' + movies.size + ' / 50 首　·　' + libraryPool.size + ' 个视频';
  $('clearPool').disabled = !pendingFolder && !libraryPool.size && !preferences().size;
  $('findVideos').disabled = !missing;
  $('aiBtn').disabled = !atlas;
  const filter = $('libFilter'),
    q = $('findSong').value.trim().toLowerCase();
  filter.options[1].textContent = '未匹配 · ' + missing;
  filter.options[2].textContent = '待校对 · ' + check;
  filter.options[3].textContent =
    '文件未标难度 · ' + matches.filter((x) => x.status === '未标难度').length;
  const list = $('libRows');
  list.replaceChildren();
  tracks.forEach(({ meta: m }, i) => {
    const r = i + 1,
      x = matches[i],
      label = 'B' + r;
    if (
      (filter.value === 'missing' && x.file) ||
      (filter.value === 'check' && completeInfo(m)) ||
      (filter.value === 'unmarked' && x.status !== '未标难度')
    )
      return;
    if (
      ![label, m.name, m.difficulty, x.file?.name, ...x.options.map((f) => f.name)]
        .join(' ')
        .toLowerCase()
        .includes(q)
    )
      return;
    const b = document.createElement('button');
    b.dataset.rank = r;
    const cell = (text, css) => {
      const el = document.createElement('span');
      el.textContent = text;
      el.className = css;
      b.append(el);
      return el;
    };
    cell(label, 'libId');
    cell(m.name || '待认曲名', 'libName');
    cell(m.difficulty || '—', 'libDiff');
    cell(
      x.status === '未标难度' ? '按曲名' : x.status,
      !x.file ? 'warn' : x.status === '未标难度' || x.status === '按编号' ? 'sub' : 'mint',
    );
    const sub =
      x.file?.webkitRelativePath || x.file?.name || x.options.map((f) => f.name).join(' / ') || '—';
    cell(sub, 'libFile');
    b.title = sub;
    b.setAttribute('aria-pressed', String(r === inspecting));
    b.onclick = () => {
      if (!allowLeave()) return;
      inspect(r);
    };
    list.append(b);
  });
  if (!list.children.length) list.textContent = '没有符合条件的曲目';
}
$('libFilter').onchange = $('findSong').oninput = renderLibrary;
for (const d of difficultyList) $('songDiff').add(new Option(d, d));
function inspect(r) {
  inspecting = r;
  for (const el of $('libRows').children)
    el.setAttribute('aria-pressed', String(Number(el.dataset.rank) === r));
  $('libRows').querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
  const m = tracks[r - 1].meta,
    x = matches[r - 1];
  $('libRank').textContent = 'B' + r + ' · ' + x.status;
  const c = $('cardView');
  c.hidden = !atlas;
  if (atlas)
    c.getContext('2d').drawImage(
      atlas,
      ((r - 1) % 5) * 340,
      Math.floor((r - 1) / 5) * 100,
      340,
      100,
      0,
      0,
      340,
      100,
    );
  $('songName').value = m.name;
  $('songDiff').value = m.difficulty;
  $('songScore').value = m.score ?? '';
  $('songConst').value = m.constant?.toFixed(1) ?? '';
  $('songPtt').value = m.ptt?.toFixed(4) ?? '';
  $('applyMeta').disabled = true;
  const sel = $('suggestions');
  sel.replaceChildren();
  const files = new Set([...(x.file ? [x.file] : []), ...x.options]);
  for (const f of files) sel.add(new Option(f.webkitRelativePath || f.name, fileKey(f)));
  if (!files.size) sel.add(new Option(libraryPool.size ? '从素材库选择…' : '暂无候选视频', ''));
  const others = document.createElement('optgroup');
  others.label = '其他视频';
  for (const f of libraryPool.values())
    if (!files.has(f)) others.append(new Option(f.webkitRelativePath || f.name, fileKey(f)));
  if (others.children.length) sel.append(others);
  sel.disabled = !libraryPool.size;
  $('useFile').disabled = !sel.value;
  sel.onchange = () => {
    $('useFile').disabled = !sel.value;
  };
  $('unsetFile').disabled = !x.file;
  $('libNote').textContent =
    x.status === '未标难度'
      ? '文件名没写难度，请核对版本。'
      : x.status === '重复视频'
        ? '有多个候选，请选择后确认。'
        : !x.file && x.options.length
          ? '请核对曲名和难度后再指定。'
          : '';
}
$('fixMeta').oninput = (e) => {
  $('applyMeta').disabled = false;
  if (['songConst', 'songScore'].includes(e.target.id)) {
    try {
      $('songPtt').value =
        cleanMeta({ score: $('songScore').value, constant: $('songConst').value }).ptt?.toFixed(
          4,
        ) ?? '';
    } catch {
      $('songPtt').value = '';
    }
  }
};
// Allow one rollback while the library is open. Subsequent corrections and
// video choices invalidate it so they cannot be overwritten by an old snapshot.
let lastCorrection = null;
function forgetCorrection() {
  lastCorrection = null;
  $('undoAI').hidden = true;
}
$('library').addEventListener('close', forgetCorrection);
$('undoAI').onclick = () => {
  if (!lastCorrection || busy || keepCorrection()) return;
  const previous = lastCorrection;
  previous.undoTitles?.();
  forgetCorrection();
  pins.clear();
  for (const [r, file] of previous.pins) pins.set(r, file);
  for (const [row, meta, ratio] of previous.rows) {
    row.meta = meta;
    row.ratio = ratio;
  }
  markDirty();
  refreshMatches();
  sync();
  renderLibrary();
  inspect(inspecting);
  $('libNote').textContent = '已撤销校对，恢复原匹配。';
};
async function correct(changes) {
  forgetCorrection();
  for (const [r, m] of changes) {
    const old = tracks[r - 1].meta;
    // Incomplete charts have no persistent key but still have distinct identities.
    if (
      old.difficulty !== m.difficulty ||
      (titleKey(old.name) || old.name) !== (titleKey(m.name) || m.name)
    )
      pins.delete(r);
    tracks[r - 1].meta = m;
  }
  markDirty();
  const previous = new Map(movies);
  refreshMatches();
  if ([...movies].some(([r, f]) => previous.get(r) !== f)) await applyRatios(true);
  sync();
  renderLibrary();
  inspect(inspecting);
}
$('fixMeta').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const m = cleanMeta({
      name: $('songName').value,
      difficulty: $('songDiff').value,
      score: $('songScore').value,
      constant: $('songConst').value,
      ptt: $('songPtt').value,
    });
    const changes = new Map([[inspecting, m]]);
    rememberTitles(changes);
    await correct(changes);
    $('libNote').textContent = '校对已应用，记得保存工程。';
  } catch (err) {
    $('libNote').textContent = err.message;
  }
};
$('goEdit').onclick = () => {
  if (!allowLeave()) return;
  $('library').close();
  go(inspecting);
};
async function chooseFile(file, r = inspecting) {
  if (busy || keepCorrection()) return;
  const libraryOpen = $('library').open;
  const warn = (text) => {
    if (libraryOpen) $('libNote').textContent = text;
    else msg(text);
  };
  if (file && !file.size) {
    warn('视频文件为空，请重新选择。');
    return;
  }
  if (file && !isVideo(file)) {
    warn('请选视频文件。');
    return;
  }
  if (file && [...movies].some(([other, f]) => other !== r && fileKey(f) === fileKey(file))) {
    warn('这个文件已经配给其他曲目，请先移除。');
    return;
  }
  if (file && libraryOpen) {
    const v = videoInfo(file),
      m = tracks[r - 1].meta;
    if (
      (v.labels.some((d) => m.difficulty && d !== m.difficulty) ||
        (m.name && v.key && v.key !== titleKey(m.name))) &&
      !confirm('文件名与曲名或难度不符，仍要指定此视频吗？')
    )
      return;
  }
  const t = tracks[r - 1],
    before = matches;
  let ratio = '';
  if (file) {
    const token = Symbol();
    loading.set('video', token);
    pictureState();
    try {
      ratio = await detect(file, true);
      if (loading.get('video') !== token) return;
    } finally {
      if (loading.get('video') === token) loading.delete('video');
      pictureState();
    }
  }
  // A newer choice, removal, project change or unsaved correction takes priority.
  if (
    busy ||
    matches !== before ||
    tracks[r - 1] !== t ||
    libraryOpen !== $('library').open ||
    (libraryOpen ? inspecting !== r || pendingCorrection() : rank !== r)
  )
    return;
  if (ratio == null) {
    const problem = ratio === null ? '浏览器无法读取视频画面' : '读取视频信息超时';
    if (!confirm(problem + '，可能无法预览或导出。仍要指定此文件吗？')) {
      warn('已保留原来的选片。');
      return;
    }
  }
  pinVideo(r, file);
  refreshMatches();
  if (ratio && !t.manualRatio && ratio !== t.ratio) {
    t.ratio = ratio;
    markDirty();
  }
  sync();
  if (libraryOpen) {
    renderLibrary();
    inspect(r);
  }
}
$('useFile').onclick = () => chooseFile(libraryPool.get($('suggestions').value));
$('unsetFile').onclick = () => chooseFile(null);
pick('otherFile', 'singleFile', (file) => chooseFile(file));
$('missingList').onclick = () => {
  const lines = matches.flatMap((x, i) => {
    if (x.file) return [];
    const m = tracks[i].meta;
    return [
      [
        'B' + (i + 1),
        m.name || '待认曲名',
        m.difficulty || '待核对',
        x.status,
        ...x.options.map((f) => f.name),
      ].join('　'),
    ];
  });
  download(
    new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/plain;charset=utf-8' }),
    'B50-缺失与冲突.txt',
  );
};

// Only the user can transfer an image or prompt to a third party.
let reviewed = null;
function resetReview() {
  reviewed = null;
  $('aiNote').textContent = '';
  $('aiApply').textContent = '检查内容';
}
$('aiDialog').onclose = () => {
  if ($('aiDialog').open) return;
  $('aiValue').value = '';
  $('promptText').value = '';
  resetReview();
};
$('aiBtn').onclick = () => {
  if (keepCorrection()) return;
  const ranks = tracks.flatMap((t, i) => (completeInfo(t.meta) ? [] : [i + 1]));
  $('aiSummary').textContent = ranks.length
    ? '仅核对信息不全的 ' + ranks.length + ' 首。'
    : '信息已填全，核对全部 50 首。';
  $('promptText').value = makePrompt(ranks.length ? ranks : tracks.map((_, i) => i + 1));
  $('promptText').hidden = true;
  $('aiValue').value = '';
  resetReview();
  $('aiDialog').showModal();
};
$('getGrid').onclick = () =>
  atlas.toBlob((blob) => {
    if (blob) download(blob, 'B50-仅成绩卡.png');
  });
$('promptCopy').onclick = async () => {
  const prompt = $('promptText');
  try {
    await navigator.clipboard.writeText(prompt.value);
    if (!reviewed) $('aiNote').textContent = '提示词已复制。';
  } catch {
    prompt.hidden = false;
    prompt.select();
    if (!reviewed) $('aiNote').textContent = '请按 Ctrl+C 复制。';
  }
};
$('aiValue').oninput = resetReview;
$('aiApply').onclick = async () => {
  if (reviewed) {
    const data = reviewed;
    resetReview();
    $('aiDialog').close();
    const previous = {
      rows: tracks.map((row) => [row, row.meta, row.ratio]),
      pins: new Map(pins),
      undoTitles: rememberTitles(data),
    };
    await correct(data);
    if ($('library').open) {
      lastCorrection = previous;
      $('undoAI').hidden = false;
    }
    $('libNote').textContent = '已更新 ' + data.size + ' 首。记得保存工程。';
    return;
  }
  try {
    const changes = parseCorrection($('aiValue').value, tracks);
    const differences = [];
    const display = (value) => (value === '' || value == null ? '—' : value);
    for (const [r, m] of changes) {
      const old = tracks[r - 1].meta;
      const keys = Object.keys(m).filter((k) => m[k] !== old[k]);
      if (!keys.length) {
        changes.delete(r);
        continue;
      }
      const labels = {
        name: '曲名',
        difficulty: '难度',
        score: '成绩',
        constant: '定数',
        ptt: 'PTT',
      };
      differences.push(
        'B' +
          r +
          '　' +
          keys.map((k) => labels[k] + ' ' + display(old[k]) + ' → ' + display(m[k])).join('，'),
      );
    }
    if (!changes.size) throw Error('没有需要更新的内容。');
    $('aiNote').textContent = differences.join('\n');
    reviewed = changes;
    $('aiApply').textContent = '确认更新 ' + changes.size + ' 首';
  } catch (e) {
    $('aiNote').textContent = e.message;
  }
};
