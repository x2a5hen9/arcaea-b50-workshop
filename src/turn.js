'use strict';
// The outgoing sheet rolls left, revealing the live next page underneath.
function copySheet(source) {
  const snap = document.createElement('canvas');
  snap.width = source.width;
  snap.height = source.height;
  snap.getContext('2d').drawImage(source, 0, 0);
  return snap;
}
function curl(ctx, old, x, y, w, h, t, reverse, cut) {
  const ease = t * t * (3 - 2 * t);
  const tilt = h * 0.14,
    span = Math.min(48, w * 0.062) * Math.sin(Math.PI * t);
  const edge = (w + tilt) * (1 - ease);
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(cut, 0);
  ctx.lineTo(w, 0);
  ctx.lineTo(w, h - cut);
  ctx.lineTo(w - cut, h);
  ctx.lineTo(0, h);
  ctx.lineTo(0, cut);
  ctx.closePath();
  ctx.clip();
  // Distances are measured from the leading edge, mirrored for a backwards turn.
  if (reverse) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-tilt, 0);
  ctx.lineTo(edge, 0);
  ctx.lineTo(edge - tilt, h);
  ctx.lineTo(-tilt, h);
  ctx.clip();
  if (reverse) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(old, x, y, w, h, 0, 0, w, h);
  ctx.restore();
  ctx.transform(1, 0, -tilt / h, 1, edge, 0);
  if (span > 0.01) {
    // A narrow back-lit fold with a soft contact shadow on the exposed page.
    const fill = (a, b, stops) => {
      const grad = ctx.createLinearGradient(a, 0, b, 0);
      for (const [pos, color] of stops) grad.addColorStop(pos, color);
      ctx.fillStyle = grad;
      ctx.fillRect(a, 0, b - a, h);
    };
    fill(-span * 1.7, 0, [
      [0, '#09062200'],
      [1, '#0b0a2855'],
    ]);
    fill(0, span * 0.94, [
      [0, '#0b082599'],
      [0.38, '#100a302e'],
      [1, '#110c2900'],
    ]);
    fill(-span, 0, [
      [0, '#756a98'],
      [0.025, '#fff'],
      [0.16, '#e8e6fa'],
      [0.44, '#b6b3d5'],
      [0.77, '#7c74aa'],
      [1, '#554877'],
    ]);
    // Show a little of the reversed outgoing print on the underside.
    ctx.save();
    ctx.beginPath();
    ctx.rect(-span, 0, span, h);
    ctx.clip();
    ctx.scale(-1, 1);
    ctx.globalAlpha = 0.15;
    if (reverse) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(old, x, y, w, h, 0, 0, w, h);
    ctx.restore();
    ctx.fillStyle = '#fffd';
    ctx.fillRect(-span, 0, 1.75, h);
  }
  ctx.restore();
}
function drawTurn(ctx, old, row, t, both, reverse = false) {
  if (t >= 1) return;
  const h = row.ratio === '4:3' ? 840 : 630;
  if (both) curl(ctx, old, 60, 560 - h / 2, 1120, h, t, reverse, 0);
  curl(ctx, old, 1214, 362, 662, row.rating || row.date ? 532 : 642, t, reverse, 23);
}
let previewTurn = null;
function beginTurn(target, automatic = false) {
  const row = track(),
    from = row.pages[pg],
    to = row.pages[target],
    reverse = target < pg;
  const continuous = reverse ? touching(to, from) : touching(from, to);
  const both = !continuous && positioned(from) && positioned(to);
  const turn = {
    old: copySheet(C),
    row,
    target,
    reverse,
    both,
    start: performance.now(),
    ms: positioned(to) ? (turnLength(clipFrames(to.start, to.end)) * 1000) / FPS : 400,
  };
  previewTurn = turn;
  pg = target;
  if (!automatic) {
    cancelPreview();
    if (!continuous) video.pause();
  }
  if (both && !video.hidden && to.start < video.duration) {
    video.currentTime = to.start;
    turn.waiting = true;
  }
  if (!automatic && Number.isFinite(to.start)) followTime(to.start);
  sync();
  function repaint() {
    if (previewTurn !== turn) return;
    if (busy || turn.row !== track() || pg !== target) {
      previewTurn = null;
      return;
    }
    if (video.paused || video.hidden) draw();
    if (previewTurn === turn) requestAnimationFrame(repaint);
  }
  requestAnimationFrame(repaint);
}
function previewFold() {
  const turn = previewTurn;
  if (!turn) return;
  if (turn.waiting) {
    turn.start = performance.now();
    turn.waiting = video.seeking;
    if (turn.waiting) {
      g.drawImage(turn.old, 0, 0);
      return;
    }
  }
  const t = (performance.now() - turn.start) / turn.ms;
  if (t >= 1 || busy || turn.row !== track() || pg !== turn.target) {
    previewTurn = null;
    return;
  }
  drawTurn(g, turn.old, turn.row, t, turn.both, turn.reverse);
}
