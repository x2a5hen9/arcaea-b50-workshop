'use strict';
// Rank order is left-to-right within each row, just like the source board.
// Reuse chart matches when only timing or credits change.
const previousMatches = new WeakMap();
function matchingMoves(a, b) {
  let saved = previousMatches.get(b);
  if (saved?.previous !== a) {
    saved = { previous: a, moves: pairCharts(a, b) };
    previousMatches.set(b, saved);
  }
  return saved.moves;
}
function replayPlan(boards, seconds) {
  const n = Math.round(seconds * FPS);
  const steps = boards.map((board, i) => {
    const prev = boards[i - 1];
    const moves = prev
      ? matchingMoves(prev.prints, board.prints)
      : board.prints.map((_, from) => ({ from, kind: 'same' }));
    const kept = new Set(moves.map((m) => m.from));
    const lost = prev ? prev.prints.map((_, i) => i).filter((i) => !kept.has(i)) : [];
    const priority = (m, i) => (m.kind === 'entry' || m.kind === 'best' ? 2 : m.from !== i ? 1 : 0);
    const order = moves
      .map((_, i) => i)
      .sort((i, j) => priority(moves[i], i) - priority(moves[j], j));
    return { board, prev, moves, lost, order };
  });
  return { key: 'replay', offset: 0, n: n * steps.length + FPS * 2, interval: n, steps };
}
function replayCard(sheet, rank, x, y, glow, alpha) {
  if (alpha <= 0) return;
  g.save();
  g.globalAlpha = alpha;
  if (glow) {
    g.shadowBlur = 17;
    g.shadowColor = glow;
    g.strokeStyle = glow;
    g.lineWidth = 4;
    g.beginPath();
    g.roundRect(x - 1, y - 1, 301, 90, 7);
    g.stroke();
    g.shadowBlur = 0;
  }
  g.drawImage(sheet, (rank % 5) * 340, Math.floor(rank / 5) * 100, 340, 100, x, y, 299, 88);
  g.restore();
}
function replayHeader(board, prev, t, accent) {
  const stamp = board.stamp;
  const x = 910;
  const glow = '#8ceafa';
  const delta = prev?.stamp.ptt && stamp.ptt ? Number(stamp.ptt) - Number(prev.stamp.ptt) : 0;
  const change = prev && prev.stamp.ptt !== stamp.ptt;
  const value = change && t < 0.5 ? prev.stamp.ptt : stamp.ptt;
  const pink = Number(value) >= 13;
  const tint = pink ? '#ff94c1' : accent;
  const tag = pink ? '#84264e' : '#453269';
  titleGlow(x, 63, 180, tint + '3a');
  g.save();
  g.translate(x, 50);
  g.scale(1.65, 1);
  diamond(0, 0, 71, tint + '88');
  diamond(0, 0, 69, tag);
  diamond(0, 0, 63, tint + 'aa');
  diamond(0, 0, 61, tag);
  g.restore();
  const plate = g.createLinearGradient(x - 116, 0, x + 116, 0);
  plate.addColorStop(0, tag);
  plate.addColorStop(0.5, '#160d29');
  plate.addColorStop(1, tag);
  box(x - 119, 36, 238, 58, tint + 'bf', 15);
  box(x - 117, 37, 234, 56, plate, 14);
  g.save();
  g.globalAlpha = change ? 0.15 + 0.85 * Math.abs(1 - 2 * t) : 1;
  text(value || 'B50', x, 80, 42, '#fffaff', 'center', false, 192);
  g.restore();
  text('P O T E N T I A L', x, 28, 16, '#fbeaff', 'center');
  if (delta) {
    g.save();
    g.globalAlpha = t;
    text(
      (delta > 0 ? '+' : '−') + Math.abs(delta).toFixed(5),
      1114,
      78 - 8 * t,
      30,
      delta > 0 ? glow : '#ffb7c7',
      'center',
    );
    g.restore();
  }
  text(
    stamp.date ? stamp.date.replaceAll('-', '.').replace('T', '   ') : 'PLAYER BESTS',
    164,
    80,
    36,
    '#f6f6ff',
    'left',
    false,
    490,
  );
  for (const [k, label, pos] of [
    ['b10', 'B10 平均', 1402],
    ['b50', 'B50 平均', 1640],
  ]) {
    const v = stamp[k];
    if (!v) continue;
    text(label, pos, 43, 22, accent, 'center');
    text(v, pos, 88, 38, '#fffaff', 'center');
  }
}
function drawReplay(plan, frame, accent) {
  const index = Math.min(plan.steps.length - 1, Math.floor(frame / plan.interval));
  const { board, prev, moves, lost, order } = plan.steps[index];
  const local = frame - index * plan.interval;
  const t = prev ? easeTitle(local / Math.min(53, plan.interval * 0.49)) : 1;
  const px = (i) => 156 + (i % 5) * 327,
    py = (i) => 131 + Math.floor(i / 5) * 93;
  g.save();
  replayHeader(board, prev, t, accent);
  for (const i of lost) replayCard(prev.sheet, i, px(i), py(i) + 28 * t, null, 1 - t);
  for (const i of order) {
    const { from, kind } = moves[i];
    const entry = from === -1;
    const focus = kind === 'entry' ? '#7df0ff' : kind === 'best' ? '#f298ff' : null;
    const x = entry ? px(i) : px(from) + (px(i) - px(from)) * t;
    const y = entry ? py(i) + 32 * (1 - t) : py(from) + (py(i) - py(from)) * t;
    if (prev && !entry && t < 1) replayCard(prev.sheet, from, x, y, null, 1);
    const a = entry ? easeTitle(t) : easeTitle((t - 0.28) / 0.72);
    replayCard(board.sheet, i, x, y, focus, a);
  }
  const end = 1762;
  line(157, 1068, end, 1068, '#ffffff45', 1.5);
  const k = (index + t - 1) / Math.max(1, plan.steps.length - 1);
  line(157, 1068, 157 + (end - 157) * k, 1068, accent, 2);
  for (let i = 0; i < plan.steps.length; i++) {
    const x = 157 + ((end - 157) * i) / Math.max(1, plan.steps.length - 1);
    diamond(x, 1068, 4, i <= index ? accent : '#817799');
  }
  diamond(157 + (end - 157) * k, 1068, 8, '#ffffff');
  g.restore();
}
