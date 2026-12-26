'use strict';
let pendingCharts = [];
function inspectPending(r) {
  $('searchBox').close();
  $('findSong').value = '';
  $('libFilter').value = 'missing';
  renderLibrary();
  inspect(r);
}
function renderSearch() {
  const creator = $('preferredCreator').value.trim();
  const box = $('searchRows');
  box.replaceChildren();
  const searchable = pendingCharts.filter((c) => c.action === '搜索');
  const rest = pendingCharts.filter((c) => c.action !== '搜索');
  $('searchCount').textContent =
    '可搜索 ' + searchable.length + ' 首　·　待核对 ' + rest.length + ' 首';
  $('preferredCreator').hidden = $('copyVideoPrompt').disabled = !searchable.length;
  $('videoPrompt').hidden = true;
  $('searchMessage').textContent = searchable.length
    ? '只在点击搜索时打开 B 站，找到素材后回到素材库添加视频。'
    : '先核对曲名、难度或已有视频，再搜索缺少的曲目。';
  for (const chart of [...searchable, ...rest]) {
    const row = document.createElement('div');
    row.className = 'searchItem';
    const cell = (text, css) => {
      const el = document.createElement('span');
      el.className = css;
      el.textContent = text;
      row.append(el);
    };
    cell('B' + chart.rank, 'libId');
    cell(chart.name || '待认曲名', 'searchName');
    cell(chart.difficulty || '未知', 'libDiff');
    cell(chart.status, 'searchReason');
    if (chart.action === '搜索') {
      const link = document.createElement('a');
      link.href = videoSearch(chart, creator);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = '去 B 站搜 ↗';
      link.setAttribute('aria-label', '搜索 ' + chart.name + ' ' + chart.difficulty);
      row.append(link);
    } else {
      const btn = document.createElement('button');
      btn.className = 'plain slim';
      btn.textContent = chart.action + ' →';
      btn.onclick = () => inspectPending(chart.rank);
      row.append(btn);
    }
    box.append(row);
  }
}
$('findVideos').onclick = () => {
  if (!$('applyMeta').disabled) {
    $('libNote').textContent = '请先保存校对，再查找缺少的视频。';
    return;
  }
  pendingCharts = missingCharts(tracks, matches);
  renderSearch();
  $('searchBox').showModal();
  $('searchRows').scrollTop = 0;
};
$('preferredCreator').oninput = renderSearch;
$('copyVideoPrompt').onclick = async () => {
  const message = $('searchMessage');
  const prompt = makeVideoPrompt(pendingCharts, $('preferredCreator').value);
  if (!prompt) return;
  try {
    await navigator.clipboard.writeText(prompt);
    message.textContent = '已复制。粘贴给能联网的 AI 即可，只包含可搜索的曲目。';
  } catch {
    const box = $('videoPrompt');
    box.value = prompt;
    box.hidden = false;
    box.select();
    message.textContent = '浏览器未允许自动复制，请按 Ctrl+C。';
  }
};
