'use strict';
const difficultyList = ['PST', 'PRS', 'FTR', 'ETR', 'BYD', 'INS'];
const diffNames = {
  present: 'PRS',
  past: 'PST',
  future: 'FTR',
  eternal: 'ETR',
  beyond: 'BYD',
  inscribed: 'INS',
};
function diffCode(s) {
  const k = String(s ?? '')
    .normalize('NFKC')
    .trim()
    .toLowerCase();
  return Object.hasOwn(diffNames, k)
    ? diffNames[k]
    : difficultyList.includes(k.toUpperCase())
      ? k.toUpperCase()
      : '';
}
function emptyInfo() {
  return { name: '', difficulty: '', score: null, constant: null, ptt: null };
}
function completeInfo(m) {
  return Boolean(m.name && m.difficulty && m.score != null && m.constant != null && m.ptt != null);
}
function cleanMeta(row, prev = emptyInfo()) {
  const m = { ...prev };
  if (!row || typeof row !== 'object' || Array.isArray(row)) throw Error('需要曲目信息对象');
  if (row.name != null) {
    if (typeof row.name !== 'string' || row.name.length > 150 || /[\r\n\t]/.test(row.name))
      throw Error('曲名格式不正确');
    m.name = row.name.trim();
  }
  if (row.difficulty != null) {
    if (typeof row.difficulty !== 'string') throw Error('难度格式不正确');
    m.difficulty = diffCode(row.difficulty);
    if (row.difficulty !== '' && !m.difficulty)
      throw Error('难度应为 FTR、ETR、BYD、INS、PST 或 PRS');
  }
  for (const [key, title, lo, hi, mul] of [
    ['score', '成绩', 0, 10010000, 1],
    ['constant', '定数', 0, 20, 10],
    ['ptt', '单曲 PTT', 0, 25, 10000],
  ]) {
    const raw = row[key];
    if (raw == null) continue;
    if (!['string', 'number'].includes(typeof raw)) throw Error(title + ' 格式不正确');
    const value = key === 'score' ? String(raw).replace(/[,'’\s]/g, '') : String(raw).trim();
    const n = Number(value);
    if (
      raw !== '' &&
      (!/^\d+(?:\.\d+)?$/.test(value) ||
        n < lo ||
        n > hi ||
        Math.abs(n * mul - Math.round(n * mul)) > 0.000001)
    )
      throw Error(title + ' 超出范围或格式不正确');
    m[key] = raw === '' ? null : n;
  }
  if (row.ptt == null && (prev.constant !== m.constant || prev.score !== m.score))
    m.ptt = estimatePtt(m.constant, m.score);
  return m;
}
// JSON.parse keeps the last duplicate property. Scan only valid JSON, including
// quoted keys with escapes, so a second rank cannot silently redirect an edit.
function checkCorrectionKeys(json) {
  let row = 0,
    depth = 0;
  const keys = new Set();
  for (const [token, colon] of json.matchAll(/"(?:\\.|[^"\\])*"(\s*:)?|[{}]/g)) {
    if (token === '{') {
      if (depth++ === 0) {
        row++;
        keys.clear();
      }
    } else if (token === '}') depth--;
    else if (colon && depth === 1) {
      const key = JSON.parse(token.slice(0, -colon.length));
      if (keys.has(key)) throw Error('第 ' + row + ' 条 · 字段 ' + key.slice(0, 40) + ' 重复。');
      keys.add(key);
    }
  }
}
function parseCorrection(text, tracks) {
  if (text.length > 131072) throw Error('内容过长，请只粘贴最多 50 条曲目信息。');
  const body = text.trim().replace(/^```(?:json)?\s*/i, '');
  const json = body.endsWith('```') ? body.slice(0, -3).trimEnd() : body;
  let rows;
  try {
    rows = JSON.parse(json);
  } catch (e) {
    const pos = /position (\d+)/i.exec(e.message);
    if (pos) {
      const lines = json.slice(0, Number(pos[1])).split('\n');
      throw Error('JSON 第 ' + lines.length + ' 行第 ' + (lines.at(-1).length + 1) + ' 列附近有误。');
    }
    throw Error('请粘贴 JSON 数组，不要附加说明。');
  }
  if (!Array.isArray(rows) || !rows.length || rows.length > 50)
    throw Error('应包含 1 到 50 条记录。');
  checkCorrectionKeys(json);
  const changes = new Map(),
    seen = new Map(),
    fields = Object.keys(emptyInfo());
  for (const [index, row] of rows.entries()) {
    const where = '第 ' + (index + 1) + ' 条 · ';
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw Error(where + '需要曲目信息对象。');
    const r = row.rank;
    if (!Number.isInteger(r) || r < 1 || r > 50)
      throw Error(where + '排名 rank 应为 1 到 50 的整数。');
    const label = where + 'B' + r + ' · ';
    if (seen.has(r)) throw Error(label + '排名与第 ' + seen.get(r) + ' 条重复。');
    seen.set(r, index + 1);
    const extra = Object.keys(row).find((key) => key !== 'rank' && !fields.includes(key));
    if (extra !== undefined) throw Error(label + '无法识别字段 ' + extra.slice(0, 40) + '，请检查拼写。');
    if (!fields.some((key) => Object.hasOwn(row, key))) throw Error(label + '缺少有效字段。');
    const nonempty = Object.fromEntries(
      Object.entries(row).filter(([, v]) => v != null && !(typeof v === 'string' && !v.trim())),
    );
    if (typeof nonempty.score === 'string' &&
        !/^(?:\d+|\d{1,3}([,'’ ])\d{3}(?:\1\d{3})*)$/.test(nonempty.score.trim()))
      throw Error(label + '成绩请填完整整数，例如 9800000。');
    try {
      changes.set(r, cleanMeta(nonempty, tracks[r - 1].meta));
    } catch (e) {
      throw Error(label + e.message);
    }
  }
  return changes;
}
function makePrompt(ranks) {
  return (
    '请读取我提供的 Arcaea B50 成绩图。按从左到右、从上到下的原始位置编号 1 至 50。只需返回以下排名：' +
    ranks.join('、') +
    '。只输出 JSON 数组，不要解释。每项格式为 {"rank":1,"name":"曲名","difficulty":"FTR","score":9900000,"constant":10.5,"ptt":12.2000}，示例仅说明格式。不要添加其他字段，不要重复排名或字段。score 是完整整数成绩，去掉分隔符。constant 是 Potential 箭头左侧定数，ptt 是右侧单曲值。难度参考曲名左色条，蓝色 INS、紫色 ETR、紫红 FTR、红色 BYD。不确定或被截断的字段用 null，不要猜测。不需要玩家资料。'
  );
}
