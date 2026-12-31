'use strict';
// Absolute 60 fps positions, with one media clock per contiguous run. A page
// boundary does not seek or fade the source when only the review turns.
function screeningPlan(plan) {
  function music(key, offset, n) {
    const cue = ending.cues[key];
    return cue ? { key, offset, n, cue, start: cue.start, file: musicFiles[key] } : null;
  }
  const runs = new Map();
  let offset = 0;
  for (const run of pageRuns(plan.clips)) {
    const extra = run.lead.n - (ending.cues.intro ? run.lead.intro : 0);
    const source = {
      key: 'chart',
      offset: offset + run.lead.n - extra,
      n: run.n + extra,
      file: run.file,
      start: run.p.start - extra / FPS,
      end: run.steps.at(-1).clip.p.end,
      extra,
    };
    for (const { clip } of run.steps) runs.set(clip, source);
    offset += run.lead.n + run.n;
  }
  const parts = musicParts(plan.tail).map((p) => ({
    ...p,
    source: music(p.key, offset + p.offset, p.n),
  }));
  return plan.items.map((item, index) => {
    const { clip, kind, n, offset } = item;
    let audio = runs.get(clip),
      picture = null;
    if (kind === 'tail') audio = parts.find((p) => item.page.offset < p.offset + p.n).source;
    if (kind === 'intro' && ending.cues.intro) audio = music('intro', offset, n);
    if (kind === 'clip') picture = audio;
    if (kind === 'show') {
      const row = tracks[clip.r - 1];
      const { start, end } = row.show;
      picture = { key: 'show', offset, n, start, end, file: showFiles.get(row) };
    }
    return { ...item, index, audio, picture };
  });
}
function screenGain(source, frame, duration) {
  const t = (frame - source.offset) / FPS;
  if (source.cue)
    return musicGain(source.cue, t, musicDuration(source.cue, source.n / FPS, duration));
  const head = Math.max(0, -source.start);
  const n = source.n / FPS;
  const edge = Math.min(0.07, n / 3);
  const rise = source.extra ? Math.min(0.6, (n - head) / 3) : edge;
  const level =
    $('balance').checked && !audioProfiles.get(source.file)?.done ? 0.35 : songGain(source.file);
  return level * Math.max(0, Math.min(1, (t - head) / rise, (n - t) / edge));
}
function screenTransition(prev, item) {
  if (!prev) return 0;
  if (item.kind === 'clip') {
    if (item.clip.lead.n) return Math.min(15, Math.floor(item.n / 3));
    return prev.clip?.r === item.clip.r ? turnLength(item.n) : 0;
  }
  if (item.kind === 'show') return showFade(item.n);
  if (item.kind === 'tail') return item.page.offset === 0 ? 28 : 0;
  return item.kind === 'chapter' && !item.clip.lead.intro ? 18 : 0;
}
function screenLayer(plan, item, previous) {
  if (item.kind === 'clip') return copySheet(render(item.clip.r, item.clip.j, true));
  if (item.kind === 'tail') return endingScene(plan.tail, previous);
  if (item.kind !== 'show') return titleScene(item.clip.lead, previous);
}
function paintScreen(ctx, item, layer, local, media) {
  if (item.kind === 'tail') return paintEnding(ctx, layer, item.page.offset + local);
  if (item.kind === 'chapter' || item.kind === 'intro')
    return paintTitle(ctx, layer, local + (item.kind === 'chapter' ? item.clip.lead.intro : 0));
  ctx.fillStyle = 'black';
  ctx.fillRect(0, 0, 1920, 1080);
  if (item.kind === 'show') {
    // With no opening title the first show fades up from the empty canvas.
    const fade = item.index === 0 ? showFade(item.n) : 0;
    if (media) drawShow(ctx, media, local < fade ? easeTitle((local + 1) / fade) : 1);
    return;
  }
  ctx.drawImage(layer, 0, 0);
  const h = item.clip.h;
  if (media) paintFootage(ctx, media, h);
  pageProgress(ctx, h, local / (item.n - 1));
}
function drawScreen(s, item, media) {
  const local = s.frame - item.offset;
  paintScreen(s.ctx, item, s.layer, local, media);
  if (!s.previous || local >= s.blend) return;
  if (item.kind === 'clip' && !item.clip.lead.n) {
    const prev = s.items[item.index - 1];
    drawTurn(
      s.ctx,
      s.previous,
      tracks[item.clip.r - 1],
      (local + 1) / s.blend,
      !joins(prev.clip, item.clip),
    );
  } else if (item.kind === 'clip' || item.kind === 'show') {
    s.ctx.save();
    s.ctx.globalAlpha = 1 - easeTitle((local + 1) / s.blend);
    s.ctx.drawImage(s.previous, 0, 0);
    s.ctx.restore();
  }
}

// Keep only current media and the next cut loaded. During a seek the clock
// waits for the new frame rather than playing the previous source underneath it.
function screenMedia(s, source, frame, prime = false) {
  if (!source?.file) return null;
  let entry = s.pool.get(source);
  const at = source.start + (frame - source.offset) / FPS;
  // A title or credits page may outlast its music. Leave the decoder idle
  // in the silent tail, but keep it available for a seek back into the cue.
  if (source.cue && at >= Math.min(source.cue.end ?? Infinity, entry?.el.duration || Infinity)) {
    if (entry) {
      if (!entry.el.paused) entry.el.pause();
      entry.waitSince = null;
    }
    return null;
  }
  if (!entry) {
    const el = document.createElement(source.cue ? 'audio' : 'video');
    el.playsInline = true;
    el.muted = true;
    el.preload = 'auto';
    el.src = URL.createObjectURL(source.file);
    el.defaultPlaybackRate = el.playbackRate = s.rate;
    s.pool.set(source, (entry = { el, aim: null, waitSince: null }));
    if (source.key === 'chart' && $('balance').checked) void audioProfile(source.file);
  }
  const { el } = entry;
  if (el.error || entry.failed) {
    if (!prime) s.problem = '无法播放' + (cueLabels[source.key] || '谱面视频');
    return null;
  }
  const time = Math.max(0, Math.min(at, (el.duration || Infinity) - 0.001));
  const jump = s.seek || entry.aim === null;
  if (
    el.readyState >= 1 &&
    (jump || (!prime && !el.seeking && Math.abs(el.currentTime - time) > 0.18))
  ) {
    if (!el.seeking || entry.aim !== time) {
      if (s.seek && entry.aim !== time) entry.waitSince = null;
      if (Math.abs(el.currentTime - time) > 0.001) el.currentTime = time;
      entry.aim = time;
    }
  }
  // Only continuous buffering of active media consumes the timeout. Time
  // spent preloading, playing normally or paused on a ready frame is free.
  if (prime) {
    entry.waitSince = null;
    return null;
  }
  if (el.readyState < 2 || el.seeking) {
    const now = performance.now();
    entry.waitSince ??= now;
    if (now - entry.waitSince > 6000) {
      s.problem = '读取超时';
      return null;
    }
    s.wait = true;
    return null;
  }
  entry.waitSince = null;
  if (!source.cue) {
    if (!el.videoWidth || !el.videoHeight) {
      s.problem = (source.key === 'show' ? '曲前演出' : '谱面视频') + '没有可用画面';
      return null;
    }
    const checkTime = frame === source.offset + source.n - 1 ? source.end : at;
    if (pastVideoEnd(checkTime, el.duration))
      s.problem = source.key === 'show' ? '曲前演出超出视频时长' : '超出视频时长';
  }
  return el;
}
function releaseScene(source, el, keep) {
  releaseMedia(el);
  // A discontinuous cut can use the same File from a different source object.
  if (source.key !== 'chart' || waveFile === source.file) return;
  for (const next of keep) if (next?.file === source.file) return;
  releaseProfile(source.file);
}
function pauseScreen(s) {
  for (const { el } of s.pool.values()) el.pause();
}
function playScreenMedia(s, source, el) {
  if (!el) return;
  const local = (s.frame - source.offset) / FPS;
  const time = source.start + local;
  const audible = source.key !== 'show' && !s.muted;
  el.muted = !audible;
  if (audible) el.volume = screenGain(source, s.frame, el.duration);
  if (!s.playing || time < 0 || time >= el.duration) {
    el.pause();
    return;
  }
  if (el.paused && !el.ended) {
    const entry = s.pool.get(source);
    el.play().catch((e) => {
      if (e.name !== 'AbortError') entry.failed = true;
    });
  }
}
function screenCut(s, item, local) {
  const prev = s.items[item.index - 1];
  s.blend = screenTransition(prev, item);
  s.previous = null;
  if (local < s.blend) {
    // After a jump, rebuild the outgoing side of the fold at its real endpoint.
    const rebuild = s.last !== item.offset - 1;
    const media =
      rebuild && prev.picture !== item.picture
        ? screenMedia(s, prev.picture, item.offset - 1)
        : null;
    if (s.wait) return;
    const snap = copySheet(s.ctx.canvas);
    if (rebuild) {
      paintScreen(snap.getContext('2d'), prev, screenLayer(s.plan, prev, null), prev.n - 1, media);
    }
    s.previous = snap;
  }
  s.layer = screenLayer(s.plan, item, s.previous);
  s.item = item;
}
function screenTime(f) {
  return filmTime(f) + '.' + pad(Math.floor(((f % FPS) * 100) / FPS));
}
// Starting a decoder takes real time, especially after a seek at 2×. Follow
// the active track so a fold doesn't run ahead of its music. Silent gaps and
// stalled/failed media still advance on the animation clock.
function screenPosition(s, now) {
  const expected = s.position + (Math.max(0, now - s.then) * FPS * s.rate) / 1000;
  const source = s.item?.audio;
  const entry = s.pool.get(source);
  if (!entry || entry.failed) return expected;
  const { el } = entry;
  if (el.paused || el.seeking || el.playbackRate !== s.rate) return expected;
  const time = el.currentTime;
  if (entry.clock !== time) {
    entry.clock = time;
    entry.advancedAt = now;
  }
  const actual = source.offset + (time - source.start) * FPS;
  if (now - entry.advancedAt > 200 || Math.abs(actual - expected) > 0.18 * FPS) return expected;
  return Math.max(s.position, actual);
}
function screenFrame(s, now) {
  if (s !== screening || !$('screening').open || s.note) return;
  const last = screenEnd(s) - 1;
  if (s.playing && !s.seek && !s.wait) {
    s.position = screenPosition(s, now);
    if (s.range?.loop && s.position >= s.range.end) return screenSeek(s.range.start);
    if (s.review && s.position >= s.review.windows[s.review.index].end) {
      const next = s.review.windows[s.review.index + 1];
      if (next) {
        s.review.index++;
        return screenSeek(next.start);
      }
    }
    s.frame = Math.min(last, Math.floor(s.position));
    // Playback tolerates media clock drift. A still image must match its
    // displayed frame, even for ranges shorter than that tolerance.
    if (s.frame === last && !s.range?.loop) {
      pauseScreen(s);
      s.seek = true;
    }
  }
  s.then = now;
  s.wait = false;
  s.problem = '';
  const item = s.items.find((i) => s.frame < i.offset + i.n);
  const local = s.frame - item.offset;
  const prev = s.items[item.index - 1],
    next = s.items[item.index + 1];
  const warm =
    s.playing && next && next.offset <= last && item.n - local <= FPS * 1.5 * s.rate ? next : null;
  const active = new Set([item.audio, item.picture]);
  const keep = new Set([...active, warm?.audio, warm?.picture]);
  if (local < screenTransition(prev, item)) keep.add(prev?.picture);
  // On a short two-scene loop the previous scene is also the next cut.
  // Keep its paused media without seeking away from a transition snapshot.
  if (
    s.playing && s.range?.loop && prev && prev.offset <= s.range.start &&
    s.range.start < item.offset && last < item.offset + item.n && last - s.frame < FPS * 1.5 * s.rate
  ) {
    for (const source of [prev.audio, prev.picture])
      if (s.pool.has(source)) keep.add(source);
  }
  for (const [source, { el }] of s.pool) {
    if (!keep.has(source)) {
      releaseScene(source, el, keep);
      s.pool.delete(source);
    } else if (!active.has(source)) el.pause();
  }
  if (warm) {
    for (const src of new Set([warm.audio, warm.picture]))
      if (src && !active.has(src)) screenMedia(s, src, warm.offset, true);
  }
  const audio = screenMedia(s, item.audio, s.frame);
  const picture = item.picture === item.audio ? audio : screenMedia(s, item.picture, s.frame);
  if (item.picture && !item.picture.file)
    s.problem = item.kind === 'show' ? '缺少曲前演出' : '缺少谱面视频';
  else if (item.audio && !item.audio.file)
    s.problem = item.audio.cue ? '缺少' + cueLabels[item.audio.key] : '缺少谱面原声';
  if (!s.wait && (item !== s.item || (!s.previous && local < s.blend))) screenCut(s, item, local);
  if (s.wait) {
    pauseScreen(s);
  } else {
    if (s.frame === last && !s.range?.loop) s.playing = false;
    if (item.kind === 'clip' && layoutNote(item.clip.p).lines.length > 11)
      s.problem = '点评超出 11 行';
    if (s.frame !== s.last || s.seek) drawScreen(s, item, picture);
    s.last = s.frame;
    s.seek = false;
    playScreenMedia(s, item.audio, audio);
    if (item.picture !== item.audio) playScreenMedia(s, item.picture, picture);
  }
  const hint = $('screenHint');
  const message = s.notice || s.problem || (s.wait && now - s.readyAt > 250 ? '载入中…' : '');
  if (!s.wait) s.readyAt = now;
  if (hint.textContent !== message) hint.textContent = message;
  hint.hidden = !message;
  $('filmEditNote').disabled = item.kind !== 'clip' || s.wait;
  syncMarkButton(s);
  $('filmSeek').value = s.frame;
  if (s.review) {
    const index = currentCut(s);
    $('filmClock').textContent = screenTime(s.frame) + ' · 转场 ' + index + '/' + (s.items.length - 1);
    $('cutBack').disabled = index === 1;
    $('cutNext').disabled = index === s.items.length - 1;
  } else {
    $('filmClock').textContent =
      screenTime(s.frame) + (s.range ? '' : ' / ' + screenTime(s.plan.frames));
  }
  if ($('sceneList').selectedIndex !== item.index) $('sceneList').selectedIndex = item.index;
  const label = s.playing ? '暂停' : s.frame === last ? '重播' : '播放';
  if ($('filmPlay').textContent !== label) $('filmPlay').textContent = label;
  if (s.expanded)
    $('screening').classList.toggle(
      'idle',
      s.playing && now > s.hideAfter && !document.activeElement.matches('#rangeTimes input, select'),
    );
  if (s.playing || s.wait) drawSoon(s);
}
function drawSoon(s) {
  cancelAnimationFrame(s.raf);
  s.raf = requestAnimationFrame((now) => {
    try {
      screenFrame(s, now);
    } catch (error) {
      // A decoder can lose its picture between readyState and drawImage.
      // Never leave a detached audio clock running behind a frozen screen.
      clearScreenMedia(s);
      $('filmEditNote').disabled = true;
      $('filmMark').disabled = true;
      showFilmControls();
      s.playing = s.wait = false;
      s.seek = true;
      s.item = s.layer = s.previous = null;
      s.last = -1;
      // Discard any unbalanced canvas save/clip left by the failed draw.
      s.ctx.canvas.width = 1920;
      $('screenHint').textContent = '预览中断，请重试或检查素材。';
      $('screenHint').hidden = false;
      $('filmPlay').textContent = '重试';
      if (!['InvalidStateError', 'EncodingError', 'NotSupportedError'].includes(error.name))
        throw error;
    }
  });
}
function screenSeek(frame) {
  const s = screening;
  s.notice = '';
  pauseScreen(s);
  s.target = null;
  s.frame = s.position = Math.min(
    (s.range?.end ?? s.plan.frames) - 1,
    Math.max(s.range?.start ?? 0, Math.round(frame)),
  );
  s.seek = true;
  s.then = performance.now();
  drawSoon(s);
}
function resumeScreen(s) {
  s.notice = '';
  // A rejected play() can be transient. Retry on a user gesture, never
  // on every frame or on an automatic loop back to the start.
  for (const entry of s.pool.values()) entry.failed = false;
  s.playing = true;
  s.then = performance.now();
}
function screenToggle() {
  const s = screening;
  if (s.playing) {
    s.playing = false;
    pauseScreen(s);
    s.seek = true;
  } else {
    resumeScreen(s);
    if (s.frame === screenEnd(s) - 1) {
      if (s.review) s.review.index = 0;
      return screenSeek(s.range?.start ?? s.review?.windows[0].start ?? 0);
    }
  }
  drawSoon(s);
}

function screenStep(dir) {
  const s = screening;
  if (s.review) {
    const index = Math.max(1, Math.min(s.items.length - 1, currentCut(s) + dir));
    return playCut(s, index);
  }
  const active = s.items.findIndex((x) => s.frame < x.offset + x.n);
  // Repeated clicks advance the target, even while the previous lead-in is playing.
  const focus = s.target != null && s.frame < s.items[s.target].offset ? s.target : active;
  const index = Math.max(0, Math.min(s.items.length - 1, focus + dir));
  const item = s.items[index],
    prev = s.items[index - 1];
  resumeScreen(s);
  screenSeek(Math.max(prev?.offset || 0, item.offset - 2 * FPS));
  s.target = index;
}
function editScene() {
  const s = screening;
  const item = s.items.find((i) => s.frame < i.offset + i.n);
  const { clip, kind } = item;
  $('screening').close();
  stopScreen(item);
  $('overviewDialog').close();
  if (kind === 'clip') return locateClip(clip, clip.p.start + (s.frame - item.offset) / FPS);
  if (kind === 'show') {
    locateClip(clip);
    return openCue('show');
  }
  if (clip) go(clip.r, clip.j);
  switchEditor(true);
  if (kind === 'tail') {
    if (item.page.key === 'replay') return manageReplay();
    section = item.page.key;
    syncEnding();
    $('endingText').focus();
  } else $(kind === 'intro' ? 'introText' : 'chaptersOn').focus();
}
let screening = null;
function clearScreenMedia(s) {
  for (const [source, { el }] of s.pool) releaseScene(source, el, []);
  s.pool.clear();
}
function stopScreen(editItem = null) {
  const s = screening;
  if (!s) return;
  rememberPreview(s, editItem);
  if ($('markDialog').open) $('markDialog').close();
  $('markTicks').replaceChildren();
  if (s.note) {
    cancelAnimationFrame(s.note.raf);
    $('filmNote').close();
    $('filmNoteText').value = '';
  }
  $('filmEditNote').disabled = true;
  leaveFilmFull(s);
  screening = null;
  clearTimeout(s.noticeTimer);
  cancelAnimationFrame(s.raf);
  clearScreenMedia(s);
  for (const id of ['sceneList', 'sceneFrom', 'sceneTo']) $(id).replaceChildren();
  s.ctx.clearRect(0, 0, 1920, 1080);
}
function screenFilm(plan, initialScene = null) {
  // The native close event can arrive after the next open. Release the
  // previous session while we still own its media pool and frame callback.
  stopScreen();
  const items = screeningPlan(plan);
  const list = document.createDocumentFragment();
  for (const item of items) {
    const label = [filmTime(item.offset), item.title, item.info].filter(Boolean).join('　');
    list.append(new Option(label, String(item.index)));
  }
  $('sceneList').replaceChildren(list);
  const ctx = $('screenCanvas').getContext('2d', { alpha: false });
  const now = performance.now();
  screening = {
    ctx,
    plan,
    items,
    pool: new Map(),
    playing: true,
    rate: Number($('filmRate').value),
    muted: video.muted,
    last: -1,
    readyAt: now,
  };
  setPreviewMode(initialScene, initialScene === null ? null : recallPreview(plan));
  $('screenHint').hidden = true;
  $('filmMute').textContent = screening.muted ? '取消静音' : '静音';
  $('screening').showModal();
  $('filmPlay').focus({ preventScroll: true });
  screenSeek(screening.range?.start ?? 0);
}
$('screening').onclose = () => {
  if (!$('screening').open) stopScreen();
};
$('sceneList').onchange = (e) => seekManually(screening.items[e.target.selectedIndex].offset);
$('filmPlay').onclick = $('screenCanvas').onclick = screenToggle;
$('filmSeek').oninput = (e) => seekManually(e.target.valueAsNumber);
$('cutBack').onclick = () => screenStep(-1);
$('cutNext').onclick = () => screenStep(1);
$('sceneEdit').onclick = editScene;
$('filmMute').onclick = () => {
  screening.muted = !screening.muted;
  $('filmMute').textContent = screening.muted ? '取消静音' : '静音';
  drawSoon(screening);
};
$('screening').onkeydown = (e) => {
  if (e.key === 'Escape' && screening.expanded) {
    e.preventDefault();
    leaveFilmFull(screening);
    return;
  }
  if (
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    e.isComposing ||
    e.target.matches('select, #rangeTimes input')
  )
    return;
  if (screening.range && ['i', 'o'].includes(e.key.toLowerCase())) {
    e.preventDefault();
    if (!e.repeat) markPreview(e.key.toLowerCase() === 'i');
    return;
  }
  if (e.key.toLowerCase() === 'm') {
    e.preventDefault();
    if (!e.repeat) toggleFilmMark();
  } else if (e.key.toLowerCase() === 'e') {
    e.preventDefault();
    if (!e.repeat) editFilmNote();
  } else if (e.key.toLowerCase() === 'f') {
    e.preventDefault();
    if (!e.repeat) $('filmFull').click();
  } else if (e.code === 'Space') {
    e.preventDefault();
    if (!e.repeat) screenToggle();
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    if (e.target.closest('#rangeBand')) return;
    e.preventDefault();
    const step = screening.playing ? 5 * FPS : e.shiftKey ? FPS : 1;
    seekManually(screening.frame + (e.key === 'ArrowLeft' ? -step : step));
  }
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden && screening?.playing) screenToggle();
});
