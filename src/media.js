'use strict';
let stopAt = null;
function showTrim() {
  const p = track().pages[pg];
  $('clipIn').value = p.start ?? '';
  $('clipOut').value = p.end ?? '';
  trimStatus();
}
function trimStatus() {
  $('playerBar').hidden = video.hidden;
  $('dropVideo').hidden = !video.hidden || !atlas;
  updatePlayer();
  $('pick').textContent = video.hidden ? '选择本曲视频' : '更换本曲视频';
  const x = track().pages[pg];
  const invalid = x.start != null && x.end != null && x.start >= x.end;
  const tooLong =
    !video.hidden &&
    Number.isFinite(video.duration) &&
    (x.end > video.duration + 0.01 || x.start >= video.duration);
  const ok = x.start != null && x.end != null && !invalid && !tooLong;
  $('markIn').disabled = $('markOut').disabled = video.hidden || video.readyState < 1;
  $('audition').disabled = $('markIn').disabled || !ok;
  $('audition').textContent = nextPreviewPage() >= 0 ? '▶ 连播' : '▶ 试看';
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
    if (input.value === '' || input.valueAsNumber < 0) delete page[key];
    else page[key] = input.valueAsNumber;
    dirty = true;
    stopAt = null;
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
    return positioned(p) && p.end <= video.duration + 0.01 ? i : -1;
  }
  return -1;
}
function advancePreview() {
  const next = nextPreviewPage();
  if (next < 0) {
    stopAt = null;
    video.pause();
    draw();
    return false;
  }
  stopAt = track().pages[next].end;
  beginTurn(next, true);
  return true;
}
$('audition').onclick = async () => {
  previewTurn = null;
  const p = track().pages[pg];
  video.currentTime = p.start;
  stopAt = p.end;
  try {
    await video.play();
  } catch {
    stopAt = null;
    msg('无法播放该选段');
  }
};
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
  const seek = $('seek'),
    x = track().pages[pg];
  seek.max = duration || 1;
  seek.value = time;
  seek.disabled = !duration;
  $('play').disabled = !duration;
  const pos = (t) => Math.max(0, Math.min(100, (t / (duration || 1)) * 100)) + '%';
  const a = pos(x.start || 0),
    b = pos(x.end || 0),
    c = pos(time);
  seek.style.background = positioned(x)
    ? 'linear-gradient(to right,#48485e ' + a + ',#91e2d1 ' + a + ' ' + b + ',#48485e ' + b + ')'
    : 'linear-gradient(to right,#b8a0f2 ' + c + ',#48485e ' + c + ')';
}
$('play').onclick = async () => {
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
  $('mute').textContent = video.muted ? '取消静音' : '静音';
};
$('seek').oninput = () => {
  stopAt = null;
  video.currentTime = Number($('seek').value);
  updatePlayer();
};
video.ontimeupdate = updatePlayer;
video.onloadedmetadata = () => {
  trimStatus();
  hint();
  const t = track().pages[pg].start;
  if (Number.isFinite(t) && t < video.duration) video.currentTime = t;
};
video.onpause = () => {
  if (!video.paused) return;
  if (!video.ended) stopAt = null;
  $('play').textContent = '▶ 播放';
  updatePlayer();
};
function clearMovie() {
  previewTurn = null;
  video.pause();
  if (video.src) URL.revokeObjectURL(video.src);
  video.removeAttribute('src');
  video.load();
  video.hidden = $('remove').hidden = true;
  stopAt = null;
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
      stopAt = null;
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
  showMovie();
  sync();
};
function detect(file) {
  return new Promise((resolve) => {
    const el = document.createElement('video'),
      url = URL.createObjectURL(file);
    const finish = (result) => {
      clearTimeout(timeout);
      el.onloadedmetadata = el.onerror = null;
      el.removeAttribute('src');
      el.load();
      URL.revokeObjectURL(url);
      resolve(result);
    };
    const timeout = setTimeout(() => finish(''), 2500);
    el.onloadedmetadata = () => finish(aspect(el));
    el.onerror = () => finish('');
    el.preload = 'metadata';
    el.muted = true;
    el.src = url;
  });
}
$('fit').onclick = () => applyRatios();
async function applyRatios(auto = false) {
  if (
    !movies.size ||
    busy ||
    (!auto &&
      !confirm('按已匹配视频的原始宽高比更新画幅？会覆盖对应曲目的手动设置，无法识别的保留原样。'))
  )
    return;
  busy = true;
  abort = false;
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
        dirty = true;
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
