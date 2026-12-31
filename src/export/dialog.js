'use strict';
function pagePlan(single) {
  return planClips(tracks, movies, single ? { rank, pg } : null);
}
function jumpTo(x, el) {
  $('exports').close();
  switchEditor(false);
  go(x.r, x.j);
  if (el === 'pick') $('pick').click();
  else if (el === 'multi') $('multi').click();
  else {
    $(el).focus();
    $(el).scrollIntoView({ block: 'nearest' });
  }
}
function checkReviews(single, from, to) {
  const box = $('untrimmed'),
    links = box.querySelector('.row');
  links.replaceChildren();
  box.open = false;
  if (!single) {
    for (let r = from; r >= to; r--) {
      const pages = tracks[r - 1].pages;
      for (const [j, p] of pages.entries()) {
        if (!p.text.trim() || positioned(p)) continue;
        const b = document.createElement('button');
        b.className = 'slim';
        b.textContent = 'B' + r + (pages.length > 1 ? ' · 第' + (j + 1) + '页' : '');
        b.onclick = () => jumpTo({ r, j }, p.start == null ? 'clipIn' : 'clipOut');
        links.append(b);
      }
    }
  }
  box.hidden = !links.childElementCount;
  box.querySelector('summary').textContent = links.childElementCount + ' 页点评还没选好片段';
}
function planUI(mode = 'allClips') {
  const exportUI = resetRecoveryUI(mode);
  const single = mode === 'thisClip',
    range = mode === 'someClips';
  const from = range ? Number($('rankFrom').value) : 50;
  const to = range ? Number($('rankTo').value) : 1;
  checkReviews(single, from, to);
  for (const tab of $('rangeTabs').children)
    tab.setAttribute('aria-pressed', String(tab.id === mode));
  $('songRangeBox').hidden = !range;
  const clips = pagePlan(single);
  const selection = range
    ? songRange(clips, from, to, look)
    : single
      ? clips
      : withLeads(clips, look);
  const pair = range && canCut(selection);
  $('cutOption').hidden = !pair;
  const cut = pair && $('cutOnly').checked;
  const list = single ? selection : attachShows(cut ? cutBoundary(selection) : selection, cut);
  $('exportLinks').hidden = true;
  const btn = $('makeMovie'),
    note = $('expNote');
  function prompt(title, label, action, caption = '') {
    $('scope').textContent = title;
    btn.textContent = label;
    btn.onclick = action;
    note.textContent = caption;
    note.hidden = !caption;
  }
  function offerLinks() {
    $('exportLinks').hidden = missingCues().length < 2;
    $('exportLinks').onclick = () => openLinkDialog(() => planUI(mode));
  }
  function askMusic(key) {
    offerLinks();
    prompt(
      '请重新选择' + cueLabels[key],
      '去选择音乐',
      () => {
        $('exports').close();
        switchEditor(true);
        openCue(key);
      },
      ending.cues[key].name,
    );
  }
  if (mode === 'allClips' && !list.length && ending.enabled && hasReplay()) {
    const tail = endingPlan(ending);
    const missing = missingMusic([], tail);
    if (missing) return askMusic(missing);
    return prompt(
      '仅片尾 · ' + clockText(tail.n / FPS),
      '导出片尾 MP4',
      () => makeMP4([], tail.n, tail, 'B50-片尾.mp4'),
      '含分表回溯',
    );
  }
  if (range && !list.length) {
    const r = rank <= from && rank >= to ? rank : from;
    return prompt('所选曲目还没选段', '去选段', () =>
      jumpTo({ r, j: 0 }, movies.has(r) ? 'seek' : 'pick'),
    );
  }
  const first = list[0] || { r: rank, j: pg, file: movies.get(rank), p: track().pages[pg] };
  const missing = list.filter((x) => !x.file);
  const ids = new Set(missing.map((x) => x.r));
  if ((!first.file && !list.length) || missing.length) {
    const x = missing[0] || first;
    if (ids.size > 1)
      return prompt(
        ids.size + ' 首歌还没配视频',
        '打开素材库',
        () => jumpTo(x, 'multi'),
        '选择视频文件夹，按曲名或编号自动匹配。',
      );
    return prompt('B' + x.r + ' 缺少视频。', '选择 B' + x.r + ' 的视频', () => jumpTo(x, 'pick'));
  }
  const bad = list.find((x) => !validClip(x));
  if (!list.length || bad) {
    const x = bad || first,
      empty = x.p.start == null && x.p.end == null;
    const label = empty
      ? '请先设置起点和终点。'
      : !positioned(x.p)
        ? '请检查片段的起点和终点。'
        : '每段时长应在 0.1 秒到 30 分钟之间。';
    return prompt(label, '为 B' + x.r + ' 选段', () =>
      jumpTo(x, x.p.start == null ? 'seek' : 'clipOut'),
    );
  }
  const overflow = list.find((x) => noteLineCount(tracks[x.r - 1].pages[x.j]) > 11);
  if (overflow) {
    const label = 'B' + overflow.r + ' 第 ' + (overflow.j + 1) + ' 页';
    return prompt(label + '的点评超过 11 行', '去修改点评', () => jumpTo(overflow, 'review'));
  }
  const tail = mode === 'allClips' ? endingPlan(ending) : null;
  const needShow = list.find((x) => x.lead?.show && !showFiles.has(tracks[x.r - 1]));
  if (needShow) {
    offerLinks();
    return prompt(
      'B' + needShow.r + ' 缺少曲前演出',
      '选择演出视频',
      () => {
        $('exports').close();
        switchEditor(false);
        go(needShow.r, needShow.j);
        openCue('show');
      },
      tracks[needShow.r - 1].show.name,
    );
  }
  const needMusic = missingMusic(list, tail);
  if (needMusic) return askMusic(needMusic);
  const total = movieFrames(list) + (tail?.n || 0),
    count = new Set(list.map((x) => x.r)).size;
  const firstRank = list[0].r,
    lastRank = list.at(-1).r;
  const fileLabel = single
    ? 'B' + rank + '-第' + (pg + 1) + '页'
    : range
      ? 'B' + firstRank + (firstRank === lastRank ? '-选曲' : '-B' + lastRank) + (cut ? '-衔接' : '')
      : 'B50-逐曲分析';
  const title = single
    ? clockText(total / 60)
    : count + ' 首歌 · ' + list.length + ' 个片段 · ' + clockText(total / 60);
  if (
    !window.VideoEncoder ||
    !window.AudioEncoder ||
    !window.VideoDecoder ||
    !window.AudioDecoder ||
    typeof Mediabunny === 'undefined'
  )
    return prompt('浏览器不支持直接导出，请用桌面版 Chrome 或 Edge。', '查看备用合成器', () =>
      $('more').click(),
    );
  const recoverable = mode === 'allClips' && (tail || pageRuns(list).length > 1);
  prompt(
    title,
    '导出 MP4',
    () => encodeMovie({ list, total, tail, name: fileLabel + '.mp4',
      recover: !!recoverable && $('resumeOn').checked }),
    '1080p · 60 帧 · 保留原声' +
      (list[0].lead?.intro ? ' · 片头' : '') +
      (list.some((x) => x.lead?.show) ? ' · 曲前演出' : '') +
      (list.some((x) => x.lead?.chapter) ? ' · 章节转场' : '') +
      (tail ? (hasReplay() ? ' · 回溯与片尾' : ' · 片尾') : '') +
      (!single &&
      !cut &&
      list.length < tracks.slice(to - 1, from).reduce((n, t) => n + t.pages.length, 0)
        ? ' · 仅导出已选片段'
        : ''),
  );
  if (recoverable) showRecoveryOption(exportUI, list, total);
}
$('export').onclick = () => {
  cancelPreview();
  video.pause();
  $('otherExports').open = false;
  $('rangeTabs').hidden = !pagePlan(false).length;
  for (const sel of [$('rankFrom'), $('rankTo')]) {
    sel.replaceChildren();
    for (let r = 50; r > 0; r--) {
      const name = tracks[r - 1].meta.name;
      sel.add(new Option('B' + r + (name ? ' · ' + name : ''), r));
    }
    sel.value = String(rank);
  }
  $('cutOnly').checked = false;
  planUI();
  $('exports').showModal();
};
for (const tab of $('rangeTabs').children) tab.onclick = () => planUI(tab.id);
$('rankFrom').onchange = $('rankTo').onchange = (e) => {
  const from = $('rankFrom'),
    to = $('rankTo');
  if (Number(from.value) < Number(to.value)) {
    if (e.target === from) to.value = from.value;
    else from.value = to.value;
  }
  $('cutOnly').checked = false;
  planUI('someClips');
};
$('cutOnly').onchange = () => planUI('someClips');
