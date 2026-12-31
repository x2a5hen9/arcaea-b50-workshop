'use strict';
// Keep local files out of project JSON and shared appearance presets.
const showFiles = new WeakMap();
const cueLabels = { intro: '片头音乐', replay: '回溯音乐', ending: '片尾音乐', show: '曲前演出' };
let musicFiles = {};
function readCue(raw, show = false) {
  if (typeof raw?.name !== 'string' || !raw.name.trim() || raw.name.length > 540)
    throw Error('素材文件名无效');
  const { name, start = 0, end = null, rise = 0.6, fall = 0.85 } = raw;
  if (
    !Number.isFinite(start) ||
    start < 0 ||
    start > 86400 ||
    (end !== null && (!Number.isFinite(end) || end > 86400 || clipFrames(start, end) < 6)) ||
    ![rise, fall].every((x) => Number.isFinite(x) && x >= 0 && x <= 60)
  )
    throw Error('请检查起止时间和淡入淡出时长。');
  if (show) {
    if (end === null || end - start > 60) throw Error('演出请选择 0.1 到 60 秒。');
    return { name, start, end };
  }
  return { name, start, end, rise, fall };
}
function readMusic(raw, key) {
  const cue = readCue(raw);
  if (key === 'intro' && cue.end !== null && cue.end - cue.start > 60)
    throw Error('片头最长 60 秒。');
  return cue;
}
function musicDuration(cue, limit, fileDuration = Infinity) {
  return Math.min(limit, Math.min(cue.end ?? Infinity, fileDuration) - cue.start);
}
function musicGain(cue, t, duration) {
  if (t < 0 || t >= duration) return 0;
  return Math.min(1, cue.rise ? t / cue.rise : 1, cue.fall ? (duration - t) / cue.fall : 1);
}
function musicParts(plan) {
  if (!plan) return [];
  const replay = plan.pages[0]?.key === 'replay' && ending.cues.replay ? plan.pages[0].n : 0;
  return [
    { key: 'replay', n: replay, offset: 0 },
    { key: 'ending', n: plan.n - replay, offset: replay },
  ].filter((p) => p.n > 0);
}
function missingMusic(list, tail) {
  const keys = musicParts(tail).map((p) => p.key);
  if (list[0]?.lead?.intro) keys.unshift('intro');
  return keys.find((k) => ending.cues[k] && !musicFiles[k]);
}
function attachShow(lead, first = true) {
  const range = first && tracks[lead.r - 1].show;
  const show = range ? clipFrames(range.start, range.end) : 0;
  const cue = ending.cues.intro;
  const intro =
    lead.intro && cue?.end != null
      ? Math.min(60 * FPS, Math.max(lead.intro, clipFrames(cue.start, cue.end)))
      : lead.intro;
  return { ...lead, intro, show, n: intro + lead.chapter + show };
}
function attachShows(list, cut = false) {
  return list.map((x, i) => ({ ...x, lead: attachShow(x.lead, i ? list[i - 1].r !== x.r : !cut) }));
}
function syncCueButton(button, key, cue, file) {
  const missing = cue && !file;
  button.textContent =
    (missing ? '重选 ' : cue ? '' : '＋ ') +
    cueLabels[key] +
    (key === 'show' && cue ? ' · ' + clockText(cue.end - cue.start) : '');
  button.title = cue?.name || cueLabels[key];
  button.classList.toggle('missing', !!missing);
}
function syncShowCue() {
  syncCueButton($('showCue'), 'show', track().show, showFiles.get(track()));
}
function syncMusic() {
  for (const key of ['intro', 'replay', 'ending']) {
    const b = $(key === 'ending' ? 'pickEndingAudio' : key + 'Cue');
    syncCueButton(b, key, ending.cues[key], musicFiles[key]);
  }
  $('replayCue').hidden = !hasReplay();
  $('removeEndingAudio').hidden = !ending.audio;
}
function setMusic(key, cue, file) {
  if (cue) {
    ending.cues[key] = cue;
    musicFiles[key] = file;
  } else {
    delete ending.cues[key];
    delete musicFiles[key];
  }
  ending.audio = ending.cues.ending?.name || '';
  editEnding();
}
let cueSession = null;
let cuePlayer;
function stopCueTest() {
  if (!cueSession) return;
  cancelAnimationFrame(cueSession.raf);
  cuePlayer.pause();
  cuePlayer.volume = 1;
  $('cueTest').textContent = cueSession.show ? '试看' : '试听';
  cueSession.testing = false;
}
function releaseMedia(el) {
  if (!el) return;
  el.pause();
  const url = el.src;
  el.removeAttribute('src');
  el.load();
  if (url) URL.revokeObjectURL(url);
}
function cueMessage(text = '') {
  const { key } = cueSession;
  const hints = {
    show: '演出接在选段前，声音取自谱面视频。',
    intro: '片头默认 4 秒。填写终点可延长，最长 60 秒。',
    replay: '不单独选歌时，回溯沿用片尾音乐。',
    ending:
      hasReplay() && !ending.cues.replay ? '回溯和片尾共用这段音乐。' : '音乐从片尾开始播放。',
  };
  $('cueInfo').textContent = text || hints[key];
  $('cueInfo').classList.toggle('warn', !!text);
}
function loadCueFile(file, keep) {
  const s = cueSession;
  stopCueTest();
  releaseMedia(cuePlayer);
  s.file = file;
  const cue = keep ? s.saved : null;
  $('cueIn').value = cue?.start ?? 0;
  $('cueOut').value = cue?.end ?? '';
  $('cueRise').value = cue?.rise ?? 0.6;
  $('cueFall').value = cue?.fall ?? 0.85;
  $('cueName').textContent = file?.name || cue?.name || '';
  $('cuePick').textContent = file ? '更换文件' : '选择文件';
  cuePlayer.hidden = !file;
  cuePlayer.muted = s.show;
  $('cueApply').disabled =
    $('cueTest').disabled =
    $('cueMarkIn').disabled =
    $('cueMarkOut').disabled =
      true;
  cueMessage(cue && !file ? '请重新选择原文件。' : '');
  if (!file) return;
  cuePlayer.onloadedmetadata = () => {
    if (cueSession !== s || s.file !== file) return;
    if (!Number.isFinite(cuePlayer.duration)) return cueMessage('无法读取时长，请更换文件。');
    if (s.show && !cuePlayer.videoWidth) return cueMessage('请选择视频文件。');
    if (s.show && !cue)
      $('cueOut').value = Math.min(60, Math.floor(cuePlayer.duration * 1000) / 1000);
    cuePlayer.currentTime = Math.min(cue?.start || 0, cuePlayer.duration);
    $('cueApply').disabled =
      $('cueTest').disabled =
      $('cueMarkIn').disabled =
      $('cueMarkOut').disabled =
        false;
  };
  cuePlayer.onerror = () => {
    if (cueSession === s && file === s.file) cueMessage('无法播放，请更换文件。');
  };
  cuePlayer.src = URL.createObjectURL(file);
}
function openCue(key) {
  cancelPreview();
  video.pause();
  const show = key === 'show',
    row = track(),
    saved = show ? row.show : ending.cues[key];
  cueSession = { key, show, row, saved };
  $('cueTitle').textContent = (show ? 'B' + rank + ' · ' : '') + cueLabels[key];
  $('cueRemove').hidden = !saved;
  $('cueFile').accept = show ? 'video/*' : 'audio/*,video/*';
  $('cueRise').parentElement.hidden = $('cueFall').parentElement.hidden = show;
  cuePlayer = $(show ? 'cueVideo' : 'cueAudio');
  loadCueFile(show ? showFiles.get(row) : musicFiles[key], true);
  $('cueDialog').showModal();
}
$('cueDialog').onclose = () => {
  stopCueTest();
  cuePlayer.onloadedmetadata = cuePlayer.onerror = null;
  releaseMedia(cuePlayer);
  cuePlayer.hidden = true;
  cueSession = null;
};
$('cuePick').onclick = async () => {
  const s = cueSession;
  const files = await pickCueFiles($('cueFile'));
  if (cueSession !== s || !files) return;
  if (!files.length) return cueMessage('无法读取，请重新选择。');
  loadCueFile(files[0], files[0].name === s.saved?.name);
};
$('cueFile').onchange = () => {
  const file = $('cueFile').files[0];
  $('cueFile').value = '';
  if (file && cueSession) loadCueFile(file, file.name === cueSession.saved?.name);
};
for (const [id, key] of [
  ['showCue', 'show'],
  ['introCue', 'intro'],
  ['replayCue', 'replay'],
  ['pickEndingAudio', 'ending'],
])
  $(id).onclick = () => openCue(key);
for (const side of ['In', 'Out']) {
  $('cueMark' + side).onclick = () => {
    stopCueTest();
    $('cue' + side).value = cuePlayer.currentTime.toFixed(3);
  };
}
for (const name of ['In', 'Out', 'Rise', 'Fall'])
  $('cue' + name).oninput = () => {
    stopCueTest();
    cueMessage();
  };
function editedCue() {
  try {
    const { file, show } = cueSession;
    const num = (id, fallback) =>
      $(id).value === '' && !$(id).validity.badInput ? fallback : $(id).valueAsNumber;
    const raw = {
      name: file.name,
      start: num('cueIn', 0),
      end: num('cueOut', null),
      rise: num('cueRise', 0),
      fall: num('cueFall', 0),
    };
    const cue = show ? readCue(raw, true) : readMusic(raw, cueSession.key);
    if (
      cue.start >= cuePlayer.duration ||
      (show ? pastVideoEnd(cue.end, cuePlayer.duration) : cue.end > cuePlayer.duration + 0.001)
    )
      throw Error('所选时间超出文件时长。');
    return cue;
  } catch (e) {
    cueMessage(e.message);
  }
}
function applyCue(cue) {
  const { show, row, key, file } = cueSession;
  if (show) {
    if (cue) {
      row.show = cue;
      showFiles.set(row, file);
    } else {
      delete row.show;
      showFiles.delete(row);
    }
    markDirty();
    sync();
  } else setMusic(key, cue, file);
  $('cueDialog').close();
}
$('cueRemove').onclick = () => applyCue(null);
$('cueApply').onclick = () => {
  const cue = editedCue();
  if (cue) applyCue(cue);
};
$('cueTest').onclick = () => {
  const s = cueSession;
  if (s.testing) return stopCueTest();
  const cue = editedCue();
  if (!cue) return;
  const plan = endingPlan({ ...ending, enabled: true });
  const limit = s.show
    ? 60
    : s.key === 'intro'
      ? Math.min(60, Math.max(4, (cue.end ?? 0) - cue.start))
      : s.key === 'replay'
        ? plan.pages[0].n / FPS
        : (musicParts(plan).find((p) => p.key === 'ending')?.n ?? 0) / FPS;
  if (!limit) return cueMessage('请先填写片尾文字，或移除单独的回溯音乐。');
  const duration = musicDuration(cue, limit, cuePlayer.duration);
  s.testing = true;
  $('cueTest').textContent = '停止';
  cuePlayer.currentTime = cue.start;
  function tick() {
    if (s !== cueSession || !s.testing) return;
    const t = cuePlayer.currentTime - cue.start;
    if (t >= duration || cuePlayer.ended || cuePlayer.paused) return stopCueTest();
    if (!s.show) cuePlayer.volume = musicGain(cue, t, duration);
    s.raf = requestAnimationFrame(tick);
  }
  cuePlayer.volume = 0;
  cuePlayer
    .play()
    .then(tick)
    .catch(() => {
      if (s === cueSession) stopCueTest();
    });
};

// A separate audio element follows the same section boundaries as the encoder.
function previewMusic(state, parts, t, paused) {
  const part = parts.find((p) => p.offset <= t * FPS && t * FPS < p.offset + p.n);
  if (state.part !== part) {
    releaseMedia(state.audio);
    state.audio = null;
    state.part = part;
    const file = musicFiles[part?.key];
    if (file) {
      state.audio = new Audio(URL.createObjectURL(file));
      state.audio.volume = 0;
    } else if (ending.cues[part?.key]) msg('请重新选择' + cueLabels[part.key]);
  }
  const a = state.audio;
  if (!a) return;
  const cue = ending.cues[part.key],
    local = t - part.offset / FPS;
  const duration = musicDuration(cue, part.n / FPS, a.duration || Infinity);
  if (paused || local >= duration) {
    a.pause();
    return;
  }
  a.muted = video.muted;
  a.volume = musicGain(cue, local, duration);
  if (!a.seeking && (a.paused || Math.abs(a.currentTime - cue.start - local) > 0.16))
    a.currentTime = cue.start + local;
  if (a.paused && !a.ended && !a.failed)
    a.play().catch((e) => {
      if (e.name !== 'AbortError' && state.audio === a) {
        a.failed = true;
        msg('请检查' + cueLabels[part.key]);
      }
    });
}
function showFade(frames) {
  return Math.min(12, Math.floor(frames / 3));
}
function drawShow(ctx, source, alpha = 1) {
  const w = source.displayWidth || source.videoWidth,
    h = source.displayHeight || source.videoHeight;
  if (!w || !h) return;
  const z = Math.min(1920 / w, 1080 / h);
  const box = [(1920 - w * z) / 2, (1080 - h * z) / 2, w * z, h * z];
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#07091a';
  if (box[0] > 0) {
    ctx.fillRect(0, 0, box[0], 1080);
    ctx.fillRect(1920 - box[0], 0, box[0], 1080);
  } else if (box[1] > 0) {
    ctx.fillRect(0, 0, 1920, box[1]);
    ctx.fillRect(0, 1080 - box[1], 1920, box[1]);
  }
  if (source.draw) source.draw(ctx, ...box);
  else ctx.drawImage(source, ...box);
  ctx.restore();
}
function showPreviewElement(lead) {
  const row = tracks[lead.r - 1],
    file = showFiles.get(row);
  if (!lead.show || !file) return null;
  const el = document.createElement('video');
  el.muted = true;
  el.playsInline = true;
  el.src = URL.createObjectURL(file);
  el.currentTime = row.show.start;
  return el;
}
function showPreviewFrame(ctx, state, scene, frame, paused) {
  const lead = scene.lead;
  const index = frame - (lead.n - lead.show);
  const el = state.show;
  if (!el || index < 0) {
    paintTitle(ctx, scene, frame);
    return;
  }
  const time = tracks[lead.r - 1].show.start + index / FPS;
  if (paused || index >= lead.show - 1) el.pause();
  else {
    if (el.readyState >= 2 && !el.seeking && Math.abs(el.currentTime - time) > 0.12)
      el.currentTime = time;
    if (el.paused && !el.ended && !el.failed)
      el.play().catch((e) => {
        if (e.name !== 'AbortError') el.failed = true;
      });
  }
  const fade = showFade(lead.show);
  if (index < fade || el.readyState < 2) {
    if (lead.n > lead.show) paintTitle(ctx, scene, lead.n - lead.show - 1);
    else if (scene.previous) ctx.drawImage(scene.previous, 0, 0);
    else {
      ctx.fillStyle = '#07091a';
      ctx.fillRect(0, 0, 1920, 1080);
    }
  }
  if (el.readyState >= 2) drawShow(ctx, el, easeTitle((index + 1) / fade));
}
function previewWithShow() {
  const lead = attachShow(leadFor(rank, null, {}));
  if (!lead.show || !showFiles.has(track())) return openCue('show');
  cancelPreview();
  pendingTitle = titleScene(lead);
  if (video.readyState < 1) {
    waitingForSong = true;
    return;
  }
  startClip();
}
