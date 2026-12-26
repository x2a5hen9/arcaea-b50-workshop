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
  for (const [i, step] of steps.entries()) {
    step.floor = replayFloor(step.board, steps[i - 1], step.moves[49]?.from);
    const current = badgeUnits(step.board.stamp.ptt),
      last = badgeUnits(step.prev?.stamp.ptt);
    step.delta = current != null && last != null ? current - last : 0;
  }
  return { key: 'replay', offset: 0, n: n * steps.length + FPS * 2, interval: n, steps };
}

function replayCard(sheet, rank, x, y, glow, alpha, rim = 1) {
  if (alpha <= 0) return;
  g.save();
  g.globalAlpha = alpha;
  const w = 281,
    h = 83;
  g.beginPath();
  g.roundRect(x, y, w, h, 6);
  if (glow || rank < 10) {
    g.globalAlpha *= rim;
    g.lineWidth = glow ? 5 : 3;
    g.strokeStyle = glow || '#ffe1a8';
    if (glow) {
      g.shadowBlur = 13;
      g.shadowColor = glow;
    }
    g.stroke();
    g.shadowBlur = 0;
    g.globalAlpha = alpha;
  }
  g.clip();
  g.drawImage(sheet, (rank % 5) * 340, Math.floor(rank / 5) * 100, 340, 100, x, y, w, h);
  g.restore();
}
function replayPlate(delta, t) {
  g.save();
  g.translate(1067, 36);
  const edge = delta > 0 ? '#42f2ff' : delta < 0 ? '#ffa5c0' : '#ad8cae';
  const plate = g.createLinearGradient(0, -50, 0, 97);
  plate.addColorStop(0, '#251e37');
  plate.addColorStop(0.4, '#24152e');
  plate.addColorStop(0.41, delta > 0 ? '#103343' : delta < 0 ? '#602138' : '#483052');
  plate.addColorStop(1, delta > 0 ? '#056073' : delta < 0 ? '#8f355d' : '#624268');
  g.shadowBlur = 10;
  g.shadowColor = '#0a042d88';
  diamond(0, 0, 99, '#fffaff');
  g.shadowBlur = 0;
  diamond(0, 0, 97, edge);
  diamond(0, 0, 94, plate);
  g.save();
  g.clip();
  for (let i = -2; i < 4; i++) line(i * 34, 13, i * 34 - 68, 100, '#ffffff0c', 13);
  g.restore();
  g.shadowBlur = 4;
  g.shadowColor = '#fefbff80';
  text('POTENTIAL', 0, -1, 27, '#fff', 'center');
  g.shadowColor = edge;
  if (delta) {
    const v = (delta < 0 ? '-' : '+') + (Math.abs(delta) / 1000).toFixed(3);
    g.translate(0, 51 + 6 * (1 - t));
    g.scale(1.05, 1.05);
    ratingNumber(g, v, 0, 10, false, delta < 0 ? '#81173d' : '#097384');
  } else text('-KEEP-', 0, 48, 30, '#fff', 'center');
  g.restore();
}
function replayHeader(step, before, seconds, signature) {
  const current = step.board.stamp,
    old = before?.board.stamp;
  const a = badgeUnits(old?.ptt),
    b = badgeUnits(current.ptt);
  const unlock = a != null && b != null && a < 13000 && b >= 13000;
  const swap = unlock ? easeTitle((seconds - 0.65) / 0.62) : easeTitle((seconds - 0.2) / 0.56);
  const shown = before && swap < 0.5 ? before : step;
  const { stamp } = shown.board;
  const units = badgeUnits(stamp.ptt);
  const opacity = step.delta ? easeTitle(Math.abs(2 * swap - 1)) : 1;
  const strip = g.createLinearGradient(0, 0, 1920, 0);
  strip.addColorStop(0, '#f6f5fa');
  strip.addColorStop(0.42, '#dce7f5');
  strip.addColorStop(0.63, '#f1effb');
  strip.addColorStop(1, '#e7e4f6');
  g.save();
  g.shadowColor = '#0802219c';
  g.shadowBlur = 14;
  g.fillStyle = strip;
  g.fillRect(0, 0, 1920, 77);
  g.shadowBlur = 0;
  for (let x = -150; x < 2100; x += 78) {
    line(x, 0, x + 139, 77, '#58477011');
    line(x, 77, x + 139, 0, '#58477011');
  }
  text('Player Bests', 49, 52, 40, '#201d35');
  for (let i = 0; i < 3; i++) {
    const x = 440 + i * 11;
    line(x, 49, x + 51, -2, '#618b9d62', 5);
    line(x - 2, 47, x + 28, 77, '#618b9d62', 5);
  }
  text(
    signature || stamp.date?.slice(0, 10).replaceAll('-', '.') || 'B E S T   5 0',
    look.Avatar ? 791 : 838,
    52,
    32,
    '#29475e',
    'right',
    false,
    320,
  );
  const stats = [
    ['B10 均值', stamp.b10, '#815127', old?.b10 !== current.b10],
    ['B50 均值', stamp.b50, '#403155', old?.b50 !== current.b50],
    ['B50 地板', shown.floor?.toFixed(4), '#155b74', before?.floor !== step.floor],
  ];
  for (const [i, [label, v, c, changed]] of stats.entries()) {
    const x = 1296 + 225 * i;
    text(label, x, 26, 19, c, 'center');
    g.save();
    if (before && changed) g.globalAlpha = 0.24 + 0.76 * Math.abs(2 * swap - 1);
    text(v || '—', x, 63, 33, '#2a213e', 'center');
    g.restore();
    if (i) {
      line(x - 104, 10, x - 119, 67, '#79748c50');
      diamond(x - 112, 39, 3.2, '#877c99');
    }
  }
  if (look.Avatar) {
    g.save();
    g.shadowColor = '#2719349a';
    g.shadowBlur = 9;
    diamond(880, 46, 74, '#473853');
    g.shadowBlur = 0;
    diamond(880, 46, 72, 'white');
    g.clip();
    g.drawImage(look.Avatar, 808, -26, 144, 144);
    g.restore();
  }
  g.save();
  const plateChanges = before && (unlock || before.delta !== step.delta);
  if (plateChanges) g.globalAlpha *= easeTitle(Math.abs(2 * swap - 1));
  replayPlate(shown.delta, plateChanges && shown === step ? swap : 1);
  g.restore();
  if (units != null) {
    g.save();
    g.translate(look.Avatar ? 935 : 916, look.Avatar ? 90 : 65);
    const scale = look.Avatar ? 0.85 : 1;
    g.scale(scale, scale);
    drawPtt(0, 0, (units / 1000).toFixed(3), '#1f405a', '#65c9df', opacity);
    g.restore();
  }
  if (stamp.ptt) {
    text('MAX PTT', 1189, 120, 20, '#c6c8ea');
    g.save();
    if (before && old.ptt !== current.ptt) g.globalAlpha = 0.24 + 0.76 * Math.abs(2 * swap - 1);
    text(stamp.ptt, 1310, 121, 27, '#fff');
    g.restore();
  }
  if (signature && stamp.date) {
    const [day, time] = stamp.date.split('T');
    text(day.replaceAll('-', '.'), 1640, 121, 26, '#fff');
    text(time, 1810, 120, 21, '#ccc9ea');
  }
  g.restore();
}

function replayDates(steps, index, t, accent) {
  const n = Math.max(1, steps.length - 1),
    x = (i) => 64 + (1792 * i) / n;
  const cursor = x(index + t - 1),
    y = 1026;
  const done = g.createLinearGradient(64, 0, 1856, 0);
  done.addColorStop(0, '#82ecff');
  done.addColorStop(1, accent);
  line(64, y, 1856, y, '#b6a7cc77', 2);
  line(64, y, cursor, y, done, 2.5);
  const marks = new Set(
    Array.from({ length: Math.min(n, 10) + 1 }, (_, i) => Math.round((i * n) / Math.min(n, 10))),
  );
  for (const [i, { board }] of steps.entries()) {
    const hit = x(i) <= cursor;
    diamond(x(i), y, marks.has(i) ? 4 : 2.5, hit ? '#fff' : '#948cac');
    if (marks.has(i) && board.stamp.date)
      text(
        board.stamp.date.slice(5, 10).replace('-', '.'),
        x(i),
        1061,
        20,
        hit ? '#ebe8ff' : '#aaa7c9',
        'center',
      );
  }
  diamond(cursor, y, 8, '#fff');
}
function drawReplay(plan, frame, accent, signature) {
  const index = Math.min(plan.steps.length - 1, Math.floor(frame / plan.interval));
  const step = plan.steps[index],
    before = plan.steps[index - 1];
  const { board, prev, moves, lost, order } = step;
  const local = frame - index * plan.interval;
  const t = prev ? easeTitle(local / Math.min(53, plan.interval * 0.49)) : 1;
  const px = (i) => 172 + (i % 5) * 324,
    py = (i) => 142 + Math.round(Math.floor(i / 5) * 86.5);
  const highlight = ({ kind }) =>
    kind === 'entry' ? '#7df0ff' : kind === 'best' ? '#f298ff' : null;
  g.save();
  replayHeader(step, before, local / FPS, signature);
  for (const i of lost)
    replayCard(prev.sheet, i, px(i), py(i) + 28 * t, highlight(before.moves[i]), 1 - t);
  for (const i of order) {
    const { from } = moves[i],
      entry = from === -1;
    const x = entry ? px(i) : px(from) + (px(i) - px(from)) * t;
    const y = entry ? py(i) + 32 * (1 - t) : py(from) + (py(i) - py(from)) * t;
    const a = entry ? easeTitle(t) : easeTitle((t - 0.28) / 0.72);
    if (prev && !entry && a < 1)
      replayCard(prev.sheet, from, x, y, highlight(before.moves[from]), 1, 1 - a);
    replayCard(board.sheet, i, x, y, highlight(moves[i]), a);
  }
  replayDates(plan.steps, index, t, accent);
  g.restore();
}
