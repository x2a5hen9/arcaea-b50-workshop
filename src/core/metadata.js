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
function parseCorrection(text, tracks) {
  let rows;
  try {
    rows = JSON.parse(
      text
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, ''),
    );
  } catch {
    throw Error('请粘贴 JSON 数组，不要附加说明。');
  }
  if (!Array.isArray(rows) || !rows.length || rows.length > 50)
    throw Error('应包含 1 到 50 条记录。');
  const changes = new Map(),
    seen = new Set();
  for (const row of rows) {
    const r = row?.rank;
    if (!Number.isInteger(r) || r < 1 || r > 50 || seen.has(r))
      throw Error('排名应为 1 到 50 的整数且不可重复。');
    seen.add(r);
    if (!Object.keys(emptyInfo()).some((k) => Object.hasOwn(row, k)))
      throw Error('B' + r + ' 缺少有效字段。');
    try {
      const nonempty = Object.fromEntries(
        Object.entries(row).filter(([, v]) => v != null && !(typeof v === 'string' && !v.trim())),
      );
      changes.set(r, cleanMeta(nonempty, tracks[r - 1].meta));
    } catch (e) {
      throw Error('B' + r + ' · ' + e.message);
    }
  }
  return changes;
}
function makePrompt(ranks) {
  return (
    '请读取我提供的 Arcaea B50 成绩图。按从左到右、从上到下的原始位置编号 1 至 50。只需返回以下排名：' +
    ranks.join('、') +
    '。只输出 JSON 数组，不要解释。每项格式为 {"rank":1,"name":"曲名","difficulty":"FTR","score":9900000,"constant":10.5,"ptt":12.2000}，示例仅说明格式。score 是完整整数成绩，去掉分隔符。constant 是 Potential 箭头左侧定数，ptt 是右侧单曲值。难度参考曲名左色条，蓝色 INS、紫色 ETR、紫红 FTR、红色 BYD。不确定或被截断的字段用 null，不要猜测。不需要玩家资料。'
  );
}
