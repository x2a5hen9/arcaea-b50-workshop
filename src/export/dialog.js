'use strict';
let currentOnly = false;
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
function checkReviews(single) {
  const box = $('untrimmed'),
    links = box.querySelector('.row');
  links.replaceChildren();
  box.open = false;
  if (!single) {
    for (let r = tracks.length; r >= 1; r--) {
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
  box.querySelector('summary').textContent = links.childElementCount + ' 页点评未选好片段';
}
function planUI(single = false) {
  checkReviews(single);
  currentOnly = single;
  $('thisClip').textContent =
    '当前页 · B' + rank + (track().pages.length > 1 ? ' 第' + (pg + 1) + '页' : '');
  $('thisClip').setAttribute('aria-pressed', String(single));
  $('allClips').setAttribute('aria-pressed', String(!single));
  const list = single ? pagePlan(true) : withLeads(pagePlan(false), look),
    btn = $('makeMovie'),
    note = $('expNote');
  function prompt(title, label, action, caption = '') {
    $('scope').textContent = title;
    btn.textContent = label;
    btn.onclick = action;
    note.textContent = caption;
    note.hidden = !caption;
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
    return prompt(
      positioned(x.p) ? '这段还缺原视频。' : '还没有可导出的片段。',
      '选择 B' + x.r + ' 的视频',
      () => jumpTo(x, 'pick'),
    );
  }
  const bad = list.find((x) => !validClip(x));
  if (!list.length || bad) {
    const x = bad || first,
      empty = x.p.start == null && x.p.end == null;
    const label = empty
      ? '拖动播放条，设好起点和终点。'
      : !positioned(x.p)
        ? '请检查片段的起点和终点。'
        : '每段时长应在 0.1 秒到 30 分钟之间。';
    return prompt(label, '去截取 B' + x.r + ' 的片段', () =>
      jumpTo(x, x.p.start == null ? 'seek' : 'clipOut'),
    );
  }
  if (single && over)
    return prompt('当前页的点评太长了。', '去修改点评', () => jumpTo(first, 'review'));
  const tail = single ? null : endingPlan(ending);
  if (tail && ending.audio && !endingFile) {
    return prompt(
      '请重新选择片尾音乐',
      '去选择音乐',
      () => {
        $('exports').close();
        switchEditor(true);
        $('pickEndingAudio').scrollIntoView({ block: 'center' });
        $('pickEndingAudio').click();
      },
      ending.audio,
    );
  }
  const total = movieFrames(list) + (tail?.n || 0),
    count = new Set(list.map((x) => x.r)).size;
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
    return prompt('浏览器不支持直接导出，请用桌面版 Chrome 或 Edge。', '查看备用合成方法', () =>
      $('more').click(),
    );
  prompt(
    title,
    '导出 MP4',
    () => makeMP4(list, total, tail),
    '1080p · 60 帧 · 保留原声' +
      (!single && look.intro ? ' · 片头' : '') +
      (!single && look.chapters ? ' · 章节转场' : '') +
      (tail ? ' · 片尾' : '') +
      (!single && list.length < tracks.reduce((n, t) => n + t.pages.length, 0)
        ? ' · 仅导出已选段'
        : ''),
  );
}
$('export').onclick = () => {
  cancelPreview();
  video.pause();
  $('otherExports').open = false;
  $('rangeTabs').hidden = !pagePlan(false).length;
  planUI(false);
  $('exports').showModal();
};
$('thisClip').onclick = () => planUI(true);
$('allClips').onclick = () => planUI(false);
