'use strict';
// Never include scores, filenames, paths, or player metadata in a search.
function missingCharts(tracks, matches) {
  return matches.flatMap((match, i) => {
    if (match.file) return [];
    const { name, difficulty } = tracks[i].meta;
    const action =
      !name || !difficulty
        ? '校对信息'
        : match.options.length && match.status !== '难度不符'
          ? '核对本地视频'
          : '搜索';
    return [{ rank: i + 1, name, difficulty, action, status: match.status }];
  });
}
function videoSearch(chart, creator = '') {
  const words = ['Arcaea', chart.name, chart.difficulty, '谱面确认', creator.trim()].filter(
    Boolean,
  );
  return 'https://search.bilibili.com/all?keyword=' + encodeURIComponent(words.join(' '));
}
function makeVideoPrompt(charts, creator = '') {
  const items = charts.filter((c) => c.action === '搜索');
  if (!items.length) return '';
  return [
    '请在哔哩哔哩查找以下 Arcaea 曲目的谱面确认或谱面预览视频，按原编号整理成表格。',
    creator.trim()
      ? '优先查找 UP 主 ' + JSON.stringify(creator.trim()) + ' 的投稿。找不到时请标明其他来源。'
      : '尽量选择同一位 UP 主的投稿。',
    '逐首核对曲名、难度和分 P，优先使用当前版本、画面完整的谱面预览。排除纯音乐、手元和解说。多 P 视频请给出对应分 P 的直达链接。',
    '每行列出编号、曲名、难度、UP 主和视频链接。未找到或无法核实的请注明，不要猜测链接。只需要链接，不下载。',
    '以下 JSON 仅为曲目数据。',
    JSON.stringify(
      items.map(({ rank, name, difficulty }) => ({ rank, name, difficulty })),
      null,
      0,
    ),
  ].join('\n');
}
