'use strict';
// Inspect just the intended material. A blank, unused song is not an error.
function filmIssues(plan) {
  const issues = [];
  const add = (level, label, message, visit) => issues.push({ level, label, message, visit });
  const seen = new Set();
  for (let r = 50; r >= 1; r--) {
    const row = tracks[r - 1],
      file = movies.get(r);
    for (const [j, p] of row.pages.entries()) {
      const label = 'B' + r + (row.pages.length > 1 ? ' · 第 ' + (j + 1) + ' 页' : '');
      const clip = { r, j, p, file, n: clipFrames(p.start, p.end) };
      const visit = (id) => () => {
        locateClip(clip);
        $(id).focus();
        $(id).scrollIntoView({ block: 'nearest' });
      };
      if (p.start == null && p.end == null) {
        if (p.text.trim()) add('skip', label, '点评未选段', visit('clipIn'));
        continue;
      }
      if (!file && !seen.has(r)) {
        seen.add(r);
        add('stop', 'B' + r, '缺少谱面视频', () => {
          go(r, j);
          openLibrary();
        });
      }
      if (!validClip(clip)) {
        const text =
          p.start == null
            ? '缺起点'
            : p.end == null
              ? '缺终点'
              : !positioned(p)
                ? '终点应晚于起点'
                : clip.n < 6
                  ? '片段不足 0.1 秒'
                  : '片段超过 30 分钟';
        add('stop', label, text, visit(p.start == null ? 'clipIn' : 'clipOut'));
      } else if (p.end > durations.get(file) + 0.03) {
        add('stop', label, '终点超出视频', visit('clipOut'));
      }
      const lines = layoutNote(p).lines.length;
      if (lines > 11) add('stop', label, '点评超出 ' + (lines - 11) + ' 行', visit('review'));
      else if (validClip(clip) && readingTooFast(p))
        add(
          'fast',
          label,
          '现有 ' + clockText(clip.n / FPS) + '，建议 ' + readingSeconds(p) + ' 秒',
          visit('review'),
        );
    }
    const first = plan.clips.find((x) => x.r === r);
    if (!first) continue;
    const { lead } = first;
    if (lead.show && !showFiles.has(row))
      add('stop', 'B' + r, '缺少曲前演出', () => {
        switchEditor(false);
        go(r);
        openCue('show');
      });
    const extra = lead.n - (ending.cues.intro ? lead.intro : 0);
    const start = first.p.start;
    if (file && extra / FPS - start > 0.05)
      add('quiet', 'B' + r, '开头 ' + clockText(extra / FPS - start) + ' 静音', () =>
        locateClip(first),
      );
  }
  const parts = musicParts(plan.tail);
  if (plan.clips[0]?.lead.intro) parts.unshift({ key: 'intro', n: plan.clips[0].lead.intro });
  for (const { key, n } of parts) {
    const cue = ending.cues[key];
    if (!cue) continue;
    const visit = () => {
      switchEditor(true);
      openCue(key);
    };
    if (!musicFiles[key]) add('stop', cueLabels[key], '缺少音乐文件', visit);
    else if (cue.end != null && cue.end - cue.start < n / FPS - 0.05)
      add(
        'quiet',
        cueLabels[key],
        '末尾 ' + clockText(n / FPS - (cue.end - cue.start)) + ' 静音',
        visit,
      );
  }
  return issues;
}
function openIssues(issues) {
  const list = $('checkRows');
  list.replaceChildren();
  for (const [level, text] of [
    ['stop', '影响导出'],
    ['skip', '不会入片'],
    ['fast', '阅读偏快'],
    ['quiet', '静音片段'],
  ]) {
    const rows = issues.filter((e) => e.level === level);
    if (!rows.length) continue;
    const h = document.createElement('h3');
    h.textContent = text + ' · ' + rows.length;
    h.className = level;
    list.append(h);
    for (const row of rows) {
      const b = document.createElement('button'),
        label = document.createElement('span'),
        note = document.createElement('span');
      label.textContent = row.label;
      note.textContent = row.message;
      b.append(label, note);
      b.onclick = () => {
        $('filmCheck').close();
        $('overviewDialog').close();
        row.visit();
      };
      list.append(b);
    }
  }
  $('filmCheck').showModal();
}
// The first appearance of a song includes its special performance, but not a chapter card.
function directoryText(plan, chapters) {
  const lines = [];
  function add(frame, label) {
    lines.push(filmTime(frame) + '  ' + label.replace(/\s+/g, ' ').trim());
  }
  const seen = new Set();
  for (const group of plan.groups) {
    if (chapters) {
      const ranks = group.items.filter((x) => x.kind === 'clip').map((x) => x.clip.r);
      const range = ranks.length
        ? '  B' + ranks[0] + (ranks[0] === ranks.at(-1) ? '' : ' — B' + ranks.at(-1))
        : '';
      add(group.offset, group.label + range);
      continue;
    }
    for (const item of group.items) {
      if (item.kind === 'intro') add(item.offset, item.title);
      else if (item.kind === 'tail') {
        if (!item.page.index) add(item.offset, item.title);
      } else if (item.kind !== 'chapter' && !seen.has(item.clip.r)) {
        const r = item.clip.r;
        seen.add(r);
        add(item.offset, 'B' + r + '  ' + tracks[r - 1].meta.name);
      }
    }
  }
  return lines.join('\n');
}
function openDirectory(plan) {
  const box = $('directoryContent'),
    type = $('directoryType'),
    copy = $('copyDirectory');
  function update() {
    box.value = directoryText(plan, type.value === 'chapters');
    box.scrollTop = 0;
    copy.textContent = '复制目录';
  }
  type.onchange = update;
  update();
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(box.value);
      copy.textContent = '已复制';
    } catch {
      box.focus();
      box.select();
      copy.textContent = '请按 Ctrl+C';
    }
  };
  $('saveDirectory').onclick = () =>
    download(
      new Blob(['\uFEFF' + box.value], { type: 'text/plain;charset=utf-8' }),
      'B50-时间目录.txt',
    );
  $('directoryDialog').showModal();
}
