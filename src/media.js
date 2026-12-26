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
  $('span').textContent = invalid
    ? '终点须晚于起点'
    : tooLong
      ? '选段超过视频时长'
      : ok
        ? (x.end - x.start).toFixed(2) + ' 秒'
        : video.hidden
          ? '可直接填写原片秒数。'
          : '拖动播放条，分别标记起点和终点。';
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
$('audition').onclick = async () => {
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
  stopAt = null;
  $('play').textContent = '▶ 播放';
  updatePlayer();
};
function clearMovie() {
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
  $('movieInfo').textContent = f
    ? 'B' + rank + '　' + f.name + '　·　已配 ' + movies.size + ' / 50 首'
    : movies.size
      ? '本曲暂无视频　·　已配 ' + movies.size + ' / 50 首'
      : '批量匹配时，请按排名给视频命名，如 B50-曲名.mp4。';
  if (!f) return;
  video.hidden = $('remove').hidden = false;
  video.src = URL.createObjectURL(f);
}
pick('pick', 'media', (file) => {
  const t = track(),
    r = rank;
  movies.set(rank, file);
  showMovie();
  sync();
  detect(file).then((a) => {
    if (
      a &&
      !busy &&
      movies.get(r) === file &&
      tracks[r - 1] === t &&
      !t.manualRatio &&
      t.ratio !== a
    ) {
      t.ratio = a;
      dirty = true;
      if (rank === r) {
        $('ratio').value = a;
        hint();
        draw();
      }
    }
  });
});
$('multi').onclick = () => $('movies').click();
$('movies').onchange = () => {
  const { group, dupes, skipped } = matchByRank($('movies').files);
  $('movies').value = '';
  if (
    [...group.keys()].some((r) => movies.has(r)) &&
    !confirm('有重复排名，是否替换已经配好的视频？取消会放弃本次导入。')
  )
    return;
  for (const [r, f] of group) movies.set(r, f);
  showMovie();
  sync();
  if (group.size)
    applyRatios(true).then(() => {
      if (dupes.size || skipped) $('status').textContent += ' ' + matchInfo;
    });
  const matchInfo =
    '已匹配 ' +
    group.size +
    ' 首。' +
    (skipped ? '跳过 ' + skipped + ' 个无效文件。' : '') +
    (dupes.size ? '同批重号已跳过，请单独选择 B' + [...dupes].join('、B') + '。' : '') +
    '蓝色底边表示已匹配。';
  $('status').textContent = matchInfo;
};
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
video.onplay = () => {
  $('play').textContent = 'Ⅱ 暂停';
  const frame = () => {
    if (!video.paused && !busy) {
      updatePlayer();
      if (stopAt !== null && video.currentTime >= stopAt) {
        video.pause();
        draw();
        return;
      }
      draw();
      requestAnimationFrame(frame);
    }
  };
  frame();
};
$('remove').onclick = () => {
  movies.delete(rank);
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
