'use strict';
// Only one untouched time range per song. Text, stars and artwork are independent.
function autoCandidates() {
  return [...movies]
    .filter(([r]) => {
      const pages = tracks[r - 1].pages;
      return pages.length === 1 && pages[0].start == null && pages[0].end == null;
    })
    .sort(([a], [b]) => b - a);
}

// Use 50 ms RMS bins from the waveform. Capping spikes favours sustained sound
// over isolated loud hits. Break ties near 60% and avoid title/end screens.
function suggestRange(duration, seconds, levels) {
  if (!Number.isFinite(duration) || duration < 0.1) return null;
  const ms = Math.floor(duration * 1000);
  const length = Math.min(ms, seconds * 1000);
  const room = ms - length;
  const margin = Math.min(5000, Math.floor(room / 4));
  const target = Math.min(room - margin, Math.max(margin, Math.round(ms * 0.6 - length / 2)));
  const width = Math.ceil(length / 50);
  let start = target;
  if (levels?.length >= width) {
    const peak = levels.reduce((v, x) => Math.max(v, x), 0);
    let sum = 0,
      best = 0;
    const value = (x) => Math.min(x, peak * 0.55);
    for (let i = 0; i < levels.length; i++) {
      sum += value(levels[i]);
      if (i >= width) sum -= value(levels[i - width]);
      const at = (i + 1 - width) * 50;
      if (at < margin || at > room - margin) continue;
      const score = sum * (1 - (0.06 * Math.abs(at - target)) / ms);
      if (score > best) {
        start = at;
        best = score;
      }
    }
  }
  return { start: start / 1000, end: (start + length) / 1000 };
}
$('autoCut').onclick = () => {
  const count = autoCandidates().length;
  if (!count || busy) return;
  $('cutInfo').textContent = '仅处理 ' + count + ' 首未选段的单页曲目，可整批撤销。';
  $('autoDialog').returnValue = 'cancel';
  $('autoDialog').showModal();
};
$('autoDialog').onclose = async () => {
  if ($('autoDialog').returnValue !== 'apply' || busy) return;
  const batch = autoCandidates(),
    seconds = Number($('cutLength').value);
  if (!batch.length) return;
  cancelPreview();
  switchEditor(false);
  video.pause();
  busy = true;
  abort = false;
  const job = $('job'),
    heading = job.querySelector('h2'),
    old = heading.textContent;
  heading.textContent = '自动选段';
  $('progress').max = batch.length;
  $('progress').value = 0;
  $('cancel').disabled = false;
  job.showModal();
  let message = '';
  try {
    const changes = [];
    for (const [i, [r, file]] of batch.entries()) {
      $('jobInfo').textContent =
        i + 1 + ' / ' + batch.length + '　·　B' + r + '　' + (tracks[r - 1].meta.name || file.name);
      let range;
      if ((await detect(file)) != null && !abort) {
        const profile = await audioProfile(file, true);
        range = suggestRange(durations.get(file), seconds, profile?.levels);
      }
      if (abort) {
        message = '已取消，选段未改动。';
        return;
      }
      if (range) changes.push({ r, file, range });
      $('progress').value = i + 1;
    }
    const remaining = new Map(autoCandidates());
    const ready = changes.filter((x) => remaining.get(x.r) === x.file);
    if (ready.length) {
      recordBatch(ready.map((x) => x.r));
      for (const { r, range } of ready) Object.assign(tracks[r - 1].pages[0], range);
      markDirty();
      const active = ready.find((x) => x.r === rank);
      if (active && video.readyState >= 1) {
        video.currentTime = active.range.start;
        followTime(video.currentTime);
      }
      sync();
    }
    const skipped = batch.length - ready.length;
    message =
      '已选段 ' +
      ready.length +
      ' 首' +
      (skipped ? '，跳过 ' + skipped + ' 首，请检查视频。' : '　·　Ctrl + Z 撤销');
  } catch {
    message = '自动选段失败，请检查视频。';
  } finally {
    job.close();
    heading.textContent = old;
    busy = false;
    abort = false;
    msg(message);
  }
};

function filmTime(frame) {
  const s = Math.floor(frame / FPS);
  return pad(Math.floor(s / 60)) + ':' + pad(s % 60);
}
function locateClip(clip, seconds = clip.p.start) {
  switchEditor(false);
  go(clip.r, clip.j);
  if (video.hidden || !Number.isFinite(seconds)) return;
  function seek() {
    if (rank !== clip.r || pg !== clip.j || movies.get(rank) !== clip.file) return;
    video.currentTime = Math.min(seconds, video.duration);
    followTime(video.currentTime);
    updatePlayer();
  }
  if (video.readyState >= 1) seek();
  else video.addEventListener('loadedmetadata', seek, { once: true });
}
function filmPlan() {
  const clips = attachShows(withLeads(pagePlan(false).filter(validClip), look));
  const tail = clips.length || hasReplay() ? endingPlan(ending) : null;
  const groups = [];
  let offset = 0;
  function group(label, color) {
    const item = { label, color, offset, n: 0, items: [] };
    groups.push(item);
    return item;
  }
  function add(g, n, title, visit, detail) {
    g.items.push({ n, title, visit, info: '', offset, ...detail });
    g.n += n;
    offset += n;
  }
  let last, chapter;
  for (const x of clips) {
    const { r, j, p, lead } = x,
      k = chapterOf(r);
    const open = () => locateClip(x);
    function titleSceneAt(start) {
      open();
      switchEditor(true);
      previewTitle(titleScene(start), true);
    }
    if (lead.intro)
      add(
        group('片头', '#bddbea'),
        lead.intro,
        '片头',
        () => titleSceneAt({ ...lead, n: lead.intro, chapter: 0, show: 0 }),
        { kind: 'intro', clip: x },
      );
    if (last !== k) {
      chapter = group(
        'CHAPTER ' + chapterNames[k],
        ['#8cdddb', '#9ebefa', '#d8afe6', '#fc94b7', '#ac92fd'][k],
      );
      last = k;
    }
    if (lead.chapter)
      add(
        chapter,
        lead.chapter,
        '章节转场',
        () => titleSceneAt({ ...lead, n: lead.chapter, intro: 0, show: 0 }),
        { kind: 'chapter', clip: x, info: 'CHAPTER ' + chapterNames[k] },
      );
    if (lead.show)
      add(
        chapter,
        lead.show,
        'B' + r + ' · 曲前演出',
        () => {
          open();
          if (!showFiles.has(track())) return openCue('show');
          if (x.file) previewWithShow();
          else previewTitle(titleScene({ ...lead, n: lead.show, chapter: 0, intro: 0 }), true);
        },
        { kind: 'show', clip: x, info: tracks[r - 1].meta.name },
      );
    const row = tracks[r - 1];
    const warning = !x.file ? '缺视频' : pastVideoEnd(p.end, durations.get(x.file)) ? '超出视频' : '';
    add(chapter, x.n, 'B' + r + (row.pages.length > 1 ? ' · 第 ' + (j + 1) + ' 页' : ''), open, {
      kind: 'clip',
      clip: x,
      info: warning || row.meta.name,
    });
  }
  if (tail) {
    const outro = group('片尾', '#e9c899');
    for (const page of tail.pages) {
      const title =
        { replay: '分表回溯', sources: '素材来源', thanks: '鸣谢', message: '寄语' }[page.key] ||
        '片尾';
      add(
        outro,
        page.n,
        title,
        () => {
          switchEditor(true);
          previewEnding(true, tail, page.offset / FPS);
        },
        { kind: 'tail', page, info: page.count > 1 ? page.index + 1 + ' / ' + page.count : '' },
      );
    }
  }
  return {
    groups,
    clips,
    tail,
    items: groups.flatMap((g) => g.items),
    frames: offset,
    count: new Set(clips.map((x) => x.r)).size,
  };
}
function refreshFilmIssues(issues) {
  $('reviewFilm').hidden = !issues.length;
  $('reviewFilm').textContent = '待检查 · ' + issues.length;
  $('reviewFilm').onclick = () => openIssues(issues);
}
$('overview').onclick = () => {
  const plan = filmPlan(),
    { groups, frames, count } = plan;
  const issues = filmIssues(plan);
  if (!frames && !issues.length && !filmMarks.length) return msg('请先选段。');
  cancelPreview();
  video.pause();
  const dialog = $('overviewDialog'),
    bar = $('filmBar'),
    body = $('filmChapters');
  $('watchFilm').hidden = $('chapterText').hidden = !frames;
  $('watchFilm').onclick = () => screenFilm(plan);
  $('chapterText').onclick = () => openDirectory(plan);
  $('proofOpen').onclick = () => openProof(plan);
  $('overviewMarks').onclick = () => openMarks(plan);
  refreshMarkCount();
  refreshFilmIssues(issues);
  bar.replaceChildren();
  body.replaceChildren();
  $('overviewTotal').textContent = count + ' 首　·　' + clockText(frames / FPS);
  for (const g of groups) {
    const block = document.createElement('section');
    block.style.setProperty('--tone', g.color);
    const heading = document.createElement('h3');
    heading.textContent = g.label + '　·　' + clockText(g.n / FPS);
    block.append(heading);
    const marker = document.createElement('button');
    marker.style.flexGrow = g.n;
    marker.style.setProperty('--tone', g.color);
    marker.title = filmTime(g.offset) + '　' + heading.textContent;
    marker.setAttribute('aria-label', marker.title);
    marker.textContent = g.label.replace('CHAPTER ', '');
    marker.onclick = () => block.scrollIntoView({ block: 'start', behavior: 'smooth' });
    bar.append(marker);
    for (const item of g.items) {
      const b = document.createElement('button');
      const title = document.createElement('strong'),
        note = document.createElement('span'),
        time = document.createElement('small');
      title.textContent = item.title;
      note.textContent = item.info;
      time.textContent = filmTime(item.offset) + '　' + Number((item.n / FPS).toFixed(2)) + ' 秒';
      b.title = [title.textContent, item.info, time.textContent].filter(Boolean).join('　');
      b.append(title, note, time);
      b.onclick = () => {
        dialog.close();
        item.visit();
        $('stage').scrollIntoView({ block: 'nearest' });
      };
      block.append(b);
    }
    body.append(block);
  }
  dialog.showModal();
  body.scrollTop = 0;
  if (!frames && !filmMarks.length) {
    if (issues.every((e) => e.level === 'skip')) openProof(plan);
    else openIssues(issues);
  }
};
