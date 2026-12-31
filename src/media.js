'use strict';
let looping = false,
  nextPreviewAudio = null;
let stopAt = null,
  playingAll = false,
  waitingForSong = false;
function previewClips() {
  return planClips(tracks, movies).filter((x) => x.r <= rank && x.file && validClip(x));
}
function previewButton() {
  const btn = $('previewAll');
  const clips = !playingAll && !video.hidden ? previewClips() : [];
  btn.hidden =
    !playingAll &&
    (clips[0]?.r !== rank ||
      (clips.at(-1)?.r === rank &&
        !look.intro &&
        !look.chapters &&
        !ending.enabled &&
        !track().show));
  btn.textContent = playingAll ? '■ 停止连播' : '▶ 从这里连播';
}
function cancelPreview() {
  if (nextPreviewAudio && nextPreviewAudio !== waveFile) releaseProfile(nextPreviewAudio);
  nextPreviewAudio = null;
  looping = false;
  $('loopPage').setAttribute('aria-pressed', 'false');
  stopEnding();
  stopTitle();
  stopAt = null;
  waitingForSong = false;
  if (playingAll) {
    playingAll = false;
    previewButton();
  }
}
function showTrim() {
  const p = track().pages[pg];
  $('clipIn').value = p.start ?? '';
  $('clipOut').value = p.end ?? '';
  trimStatus();
}
function trimStatus() {
  syncPageUndo();
  nav();
  $('playerBar').hidden = video.hidden;
  $('dropVideo').hidden = !video.hidden || !atlas;
  updatePlayer();
  $('pick').textContent = video.hidden ? '选择视频' : '更换视频';
  const x = track().pages[pg];
  const invalid = x.start != null && x.end != null && x.start >= x.end;
  const tooLong =
    !video.hidden &&
    Number.isFinite(video.duration) &&
    (pastVideoEnd(x.end, video.duration) || x.start >= video.duration);
  const ok = x.start != null && x.end != null && !invalid && !tooLong;
  $('markIn').disabled = $('markOut').disabled = video.hidden || video.readyState < 1;
  $('audition').disabled = $('markIn').disabled || !ok;
  $('loopPage').hidden = $('audition').disabled || clipFrames(x.start, x.end) < 6;
  reviewHint(x);
  previewButton();
  $('audition').textContent = nextPreviewPage() >= 0 ? '▶ 本曲连播' : '▶ 试看';
  $('span').textContent = invalid
    ? '终点须晚于起点'
    : tooLong
      ? '选段超过视频时长'
      : ok
        ? (x.end - x.start).toFixed(2) + ' 秒'
        : '';
  $('span').hidden = !$('span').textContent;
  $('span').className = tooLong || invalid ? 'warn' : '';
}
for (const [id, key] of [
  ['In', 'start'],
  ['Out', 'end'],
]) {
  const input = $('clip' + id);
  input.oninput = () => {
    const page = track().pages[pg];
    const value = input.value === '' || input.valueAsNumber < 0 ? undefined : input.valueAsNumber;
    if (page[key] !== value) recordEdit('选段', pg, 'pages', input.id);
    if (input.value === '' || input.valueAsNumber < 0) delete page[key];
    else page[key] = input.valueAsNumber;
    markDirty();
    cancelPreview();
    trimStatus();
  };
  $('mark' + id).onclick = () => {
    input.value = video.currentTime.toFixed(3);
    input.oninput();
  };
}
function nextPreviewPage() {
  const pages = track().pages;
  for (let i = pg + 1; i < pages.length; i++) {
    const p = pages[i];
    if (p.start == null && p.end == null) continue;
    return positioned(p) && !pastVideoEnd(p.end, video.duration) ? i : -1;
  }
  return -1;
}
function playSequenceClip(clip, prev = null) {
  const lead = attachShow(leadFor(clip.r, prev, look));
  if (lead.show && !showFiles.has(tracks[clip.r - 1])) {
    cancelPreview();
    video.pause();
    go(clip.r, clip.j);
    openCue('show');
    return;
  }
  const scene = lead.n ? titleScene(lead, prev != null ? copySheet(C) : null) : null;
  // go() cancels the old preview. Hand the pending scan to loadWave()
  // when we actually reach that song, instead of disposing and restarting it.
  if (nextPreviewAudio === clip.file) nextPreviewAudio = null;
  if (rank !== clip.r || pg !== clip.j) go(clip.r, clip.j);
  pendingTitle = scene;
  playingAll = true;
  // The next volume is usually ready by the time the current song ends.
  if ($('balance').checked) {
    const next = previewClips().find((x) => x.r < rank);
    if (next) {
      nextPreviewAudio = next.file;
      void audioProfile(next.file);
    }
  }
  previewButton();
  if (video.readyState < 1) {
    if (scene) {
      $('titles').hidden = false;
      paintTitle($('titles').getContext('2d'), scene, 0);
    }
    waitingForSong = true;
    return;
  }
  startClip();
}
$('previewAll').onclick = () => {
  if (playingAll) {
    cancelPreview();
    video.pause();
    return;
  }
  const clips = previewClips();
  if (!clips.length || clips[0].r !== rank) return msg('请先为本曲选段。');
  if (planClips(tracks, movies).some((x) => x.r <= rank && positioned(x.p) && !x.file))
    msg('连播将跳过缺视频的曲目。');
  cancelPreview();
  playSequenceClip(clips[0]);
};
function advancePreview() {
  if (looping) {
    video.currentTime = track().pages[pg].start;
    return true;
  }
  const clip = playingAll && previewClips().find((x) => x.r < rank || x.j > pg);
  if (clip && clip.r !== rank) {
    playSequenceClip(clip, rank);
    return false;
  }
  const next = playingAll ? (clip?.j ?? -1) : nextPreviewPage();
  if (next < 0 && playingAll && ending.enabled) {
    stopAt = null;
    video.pause();
    previewEnding(false);
    return false;
  }
  if (next < 0 || pastVideoEnd(track().pages[next].end, video.duration)) {
    if (next >= 0) msg('选段超过视频时长');
    cancelPreview();
    video.pause();
    draw();
    return false;
  }
  const pages = track().pages;
  stopAt = pages[next].end;
  // A throttled tab can miss several page boundaries before the ended event.
  // play() at EOF would rewind the song. Only skip already heard continuous
  // pages; a gap or overlap still requires the normal seek in beginTurn.
  if (touching(pages[pg], pages[next]) && (video.ended || video.currentTime >= stopAt)) {
    previewTurn = null;
    pg = next;
    sync();
    return advancePreview();
  }
  beginTurn(next, true);
  return true;
}
$('loopPage').onclick = () => {
  const start = !looping;
  cancelPreview();
  video.pause();
  if (!start) return;
  looping = true;
  $('loopPage').setAttribute('aria-pressed', 'true');
  startClip();
};
$('audition').onclick = () => {
  cancelPreview();
  startClip();
};
async function startClip() {
  previewTurn = null;
  const p = track().pages[pg];
  if (pastVideoEnd(p.end, video.duration) || p.start >= video.duration) {
    cancelPreview();
    video.pause();
    msg('选段超过视频时长');
    return;
  }
  stopAt = p.end;
  if (pendingTitle) {
    const scene = pendingTitle;
    pendingTitle = null;
    previewTitle(scene);
    return;
  }
  video.currentTime = p.start;
  try {
    await video.play();
  } catch (e) {
    if (e.name === 'AbortError') return;
    cancelPreview();
    msg('无法播放该选段');
  }
}
function aspect(v) {
  const a = v.videoWidth / v.videoHeight;
  return Math.abs(a - 16 / 9) < 0.03 ? '16:9' : Math.abs(a - 4 / 3) < 0.03 ? '4:3' : '';
}
function hint() {
  const ratio = video.hidden ? '' : aspect(video);
  const info = $('movieInfo');
  info.textContent = info.textContent.replace(/　·　源视频为 (4:3|16:9)，请核对画幅。$/, '');
  if (ratio && ratio !== track().ratio)
    info.textContent += '　·　源视频为 ' + ratio + '，请核对画幅。';
}
function updatePlayer() {
  const duration = Number.isFinite(video.duration) ? video.duration : 0,
    time = video.currentTime || 0;
  const clock = (t) => pad(Math.floor(t / 60)) + ':' + pad(Math.floor(t % 60));
  $('now').textContent = clock(time) + '.' + pad(Math.floor(time * 100) % 100);
  $('length').textContent = clock(duration);
  const seek = $('seek');
  seek.max = duration || 1;
  seek.value = time;
  seek.disabled = !duration;
  $('play').disabled = !duration;
  if (!video.paused) followTime(time);
  updateTimeline(duration, time);
}
$('play').onclick = async () => {
  if (toggleEndingPause() || toggleTitlePause()) return;
  if (video.paused) {
    try {
      await video.play();
    } catch {
      msg('浏览器无法播放，请换用 H.264 MP4。');
    }
  } else video.pause();
};
$('mute').onclick = () => {
  video.muted = !video.muted;
  if (endingPreview?.audio) endingPreview.audio.muted = video.muted;
  if (titlePreview?.audio) titlePreview.audio.muted = video.muted;
  $('mute').textContent = video.muted ? '取消静音' : '静音';
};
$('seek').oninput = () => {
  cancelPreview();
  video.currentTime = Number($('seek').value);
  if (zoom > 1) setView(video.currentTime - viewSpan() / 2);
  updatePlayer();
};
video.ontimeupdate = updatePlayer;
video.onloadedmetadata = () => {
  drawWave();
  const file = movies.get(rank);
  if (file && Number.isFinite(video.duration)) durations.set(file, video.duration);
  trimStatus();
  hint();
  if (waitingForSong) {
    waitingForSong = false;
    startClip();
    return;
  }
  const t = track().pages[pg].start;
  // Hidden video elements can report ready before a first frame is drawable.
  video.currentTime = Number.isFinite(t) && t < video.duration ? t : 0;
};
video.onpause = () => {
  if (!video.paused || endingPreview) return;
  // Keep the preview boundary when paused. Seeking or changing songs cancels it.
  if (!titlePreview || titlePreview.demo || titlePreview.playing) $('play').textContent = '▶ 播放';
  updatePlayer();
};
function clearMovie() {
  resetTrimDrag();
  previewTurn = null;
  video.pause();
  if (video.src) URL.revokeObjectURL(video.src);
  video.removeAttribute('src');
  video.load();
  video.hidden = $('remove').hidden = true;
  cancelPreview();
  hideWave();
  $('play').textContent = '▶ 播放';
  trimStatus();
}
function showMovie() {
  clearMovie();
  const f = movies.get(rank);
  $('movieInfo').textContent = f ? f.name : movies.size ? '本曲暂无视频' : '';
  $('movieInfo').parentElement.hidden = !f && !movies.size;
  if (!f) return;
  video.hidden = $('remove').hidden = false;
  video.src = URL.createObjectURL(f);
  loadWave(f);
}
pick('pick', 'media', (file) => chooseFile(file, rank));
video.onloadeddata = video.onseeked = () => {
  if (!busy) draw();
};
video.onerror = () => {
  if (!video.hidden) {
    clearMovie();
    msg('浏览器无法播放，请换用 H.264 MP4。');
    draw();
  }
};
video.onended = () => {
  if (stopAt !== null && advancePreview())
    video.play().catch(() => {
      cancelPreview();
      msg('无法连播');
    });
};
let playFrame = 0;
video.onplay = () => {
  cancelAnimationFrame(playFrame);
  $('play').textContent = 'Ⅱ 暂停';
  const frame = () => {
    if (!video.paused && !busy) {
      updatePlayer();
      if (stopAt !== null && !video.seeking && video.currentTime >= stopAt) {
        if (!advancePreview()) return;
      }
      draw();
      playFrame = requestAnimationFrame(frame);
    }
  };
  frame();
};
$('remove').onclick = () => {
  pinVideo(rank, null);
  refreshMatches();
  sync();
};
// A File is an immutable snapshot. Never reuse results by name, or skip
// the first-frame check on a manual replacement.
const detectedRatios = new WeakMap();
function detect(file, checkFrame = false) {
  if (!checkFrame && detectedRatios.has(file)) return Promise.resolve(detectedRatios.get(file));
  return new Promise((resolve) => {
    const el = document.createElement('video'),
      url = URL.createObjectURL(file);
    let frameRequest;
    const stop = () => finish(null);
    const finish = (result) => {
      if (stopJobRead === stop) stopJobRead = null;
      if (result != null && durations.has(file)) detectedRatios.set(file, result);
      clearTimeout(timeout);
      if (frameRequest != null) el.cancelVideoFrameCallback(frameRequest);
      el.onloadedmetadata = el.onseeked = el.onerror = null;
      el.removeAttribute('src');
      el.load();
      URL.revokeObjectURL(url);
      resolve(result);
    };
    // An empty ratio is valid for e.g. square video. Keep failures distinct.
    const timeout = setTimeout(() => finish(undefined), 2500);
    if (busy && !checkFrame) stopJobRead = stop;
    el.onloadedmetadata = () => {
      if (Number.isFinite(el.duration)) durations.set(file, el.duration);
      if (!el.videoWidth || !el.videoHeight) finish(null);
      else if (checkFrame) el.currentTime = 0;
      else finish(aspect(el));
    };
    if (checkFrame) {
      // loadeddata alone can fire with zero decoded frames. Wait for a frame
      // presented by the decoder, even if it arrives before seeked.
      if (el.requestVideoFrameCallback)
        frameRequest = el.requestVideoFrameCallback(() => finish(aspect(el)));
      else el.onseeked = () => finish(aspect(el));
    }
    el.onerror = () => finish(null);
    el.preload = checkFrame ? 'auto' : 'metadata';
    el.muted = true;
    el.src = url;
  });
}
$('fit').onclick = () => applyRatios();
async function applyRatios(auto = false) {
  if (
    !movies.size ||
    busy ||
    (!auto && !confirm('自动适配所有已匹配视频的画幅？会覆盖手动设置，无法识别的保留原样。'))
  )
    return;
  busy = true;
  abort = false;
  cancelPreview();
  video.pause();
  const job = $('job'),
    title = job.querySelector('h2'),
    old = title.textContent;
  title.textContent = '读取视频画幅';
  $('progress').max = movies.size;
  $('progress').value = 0;
  job.showModal();
  const found = [],
    unknown = [];
  try {
    for (const [r, f] of movies) {
      $('jobInfo').textContent =
        'B' + r + '　·　' + (1 + found.length + unknown.length) + ' / ' + movies.size;
      const ratio = await detect(f);
      if (abort) throw Error('已取消，画幅未更改。');
      if (ratio) found.push([r, ratio]);
      else unknown.push('B' + r);
      $('progress').value++;
    }
    let kept = 0;
    for (const [r, a] of found) {
      const t = tracks[r - 1];
      if (auto && t.manualRatio) {
        if (t.ratio !== a) kept++;
        continue;
      }
      if (t.manualRatio || t.ratio !== a) {
        delete t.manualRatio;
        t.ratio = a;
        markDirty();
      }
    }
    const wide = found.filter(([r]) => tracks[r - 1].ratio === '16:9').length;
    $('status').textContent =
      '画幅已核对，4:3 共 ' +
      (found.length - wide) +
      ' 首，16:9 共 ' +
      wide +
      ' 首。' +
      (kept ? '保留 ' + kept + ' 首手动画幅。' : '') +
      (unknown.length ? '请手动检查 ' + unknown.join('、') : '');
  } catch (e) {
    msg(e.message);
  } finally {
    busy = false;
    job.close();
    title.textContent = old;
    hint();
    sync();
  }
}

window.addEventListener('keydown', (e) => {
  if (
    e.defaultPrevented ||
    e.ctrlKey ||
    e.altKey ||
    e.metaKey ||
    e.isComposing ||
    busy ||
    trimDrag ||
    video.hidden ||
    video.readyState < 1 ||
    document.body.classList.contains('home') ||
    document.querySelector('dialog[open]') ||
    e.target.isContentEditable ||
    e.target.closest?.('textarea,select,input:not(#seek),summary,a')
  )
    return;
  const key = e.key.toLowerCase();
  if (key === 'arrowleft' || key === 'arrowright') {
    if (!Number.isFinite(video.duration)) return;
    e.preventDefault();
    cancelPreview();
    video.pause();
    const step = (key === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 1 : 1 / FPS);
    video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + step));
    followTime(video.currentTime);
    updatePlayer();
    return;
  }
  const id = key === ' ' ? 'play' : key === 'i' ? 'markIn' : key === 'o' ? 'markOut' : null;
  if (!id) return;
  e.preventDefault();
  if (!e.repeat) $(id).click();
});
