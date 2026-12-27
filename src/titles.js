'use strict';
// All motion is driven by an integer movie frame, both in the editor and during export.
const titleAccents = ['#9cf5fa', '#86dcff', '#f5badf', '#ff99b6', '#c9afff'];
function easeTitle(t) {
  t = Math.min(1, Math.max(0, t));
  return t * t * (3 - 2 * t);
}
function titleGlow(x, y, r, color) {
  const light = g.createRadialGradient(x, y, 0, x, y, r);
  light.addColorStop(0, color);
  light.addColorStop(1, color.slice(0, 7) + '00');
  g.fillStyle = light;
  g.fillRect(x - r, y - r, 2 * r, 2 * r);
}
function titleBackground(accent, replaySky = false) {
  const c = document.createElement('canvas');
  c.width = 1920;
  c.height = 1080;
  const old = g;
  try {
    g = c.getContext('2d');
    g.fillStyle = gradient('#090e22', '#1d153a');
    g.fillRect(0, 0, 1920, 1080);
    if (replaySky) {
      g.fillStyle = '#06051ad0';
      g.fillRect(0, 0, 1920, 1080);
    }
    if (look.Bg) {
      g.globalAlpha = (0.29 * look.opacity) / 100;
      g.drawImage(look.Bg, 0, 0);
      g.globalAlpha = 1;
    }
    if (replaySky) {
      for (const [x, y, color] of [
        [1630, 158, look.palette < 0 ? '#8535fd' : accent],
        [222, 830, '#1dabdf'],
      ]) {
        titleGlow(x, y, 630, color + '42');
        for (let i = 1; i <= 160; i++) {
          const u = Math.sin(i * 1.38) * i * 2.5;
          titleGlow(
            x + u,
            y - u * 0.48 + Math.cos(i * 2.35) * i,
            35 + ((i * 37) % 135),
            color + '0a',
          );
        }
      }
      for (let x = 0; x < 3000; x += 173) line(x, 0, x - 924, 1080, '#ffffff16');
    } else {
      titleGlow(1630, 10, 1070, accent + '45');
      titleGlow(10, 1030, 920, '#3978c548');
      titleGlow(1220, 1090, 910, '#924fde45');
      for (let i = -6; i < 18; i++) {
        const x = i * 172;
        line(x, 0, x - 1080, 1080, '#ecf4ff0c');
        line(x - 900, 0, x + 180, 1080, '#ecf4ff0a');
      }
      for (let i = 0; i < 9; i++) {
        const x = 840 + i * i * 16;
        poly(
          [
            [x, 0],
            [x + 19 + i * 12, 0],
            [x - 565, 1080],
            [x - 595, 1080],
          ],
          '#edecff06',
        );
        line(x, 0, x - 595, 1080, '#ffffff0e');
      }
    }
    for (let i = 0; i < 300; i++) {
      const x = (i * 977 + 13 * i * i) % 1920,
        y = (i * 173 + i * i * 31) % 1080;
      diamond(x, y, 0.65 + (i % 4) * 0.36, '#eff8ff69');
    }
    return c;
  } finally {
    g = old;
  }
}
function titleScene(lead, previous = null) {
  const theme = look.palette >= 0 ? look.palette : chapterOf(lead.r);
  const accent = titleAccents[theme];
  return { lead, accent, previous, sky: titleBackground(accent) };
}
function starPoint(x, y, size) {
  poly(
    [
      [x, y - size],
      [x + size * 0.18, y - size * 0.18],
      [x + size, y],
      [x + size * 0.18, y + size * 0.18],
      [x, y + size],
      [x - size * 0.18, y + size * 0.18],
      [x - size, y],
      [x - size * 0.18, y - size * 0.18],
    ],
    '#f5fbff',
  );
}
function jacket(r, x, y, size) {
  const full = jackets.get(tracks[r - 1]);
  if (full) g.drawImage(full, x - size / 2, y - size / 2, size, size);
  else if (atlas) {
    const i = r - 1;
    g.drawImage(
      atlas,
      (i % 5) * 340 + 6,
      Math.floor(i / 5) * 100 + 6,
      88,
      88,
      x - size / 2,
      y - size / 2,
      size,
      size,
    );
  } else {
    const grad = g.createLinearGradient(x - size / 2, y - size / 2, x + size / 2, y + size / 2);
    grad.addColorStop(0, titleAccents[chapterOf(r)]);
    grad.addColorStop(0.52, '#444382');
    grad.addColorStop(1, '#0c112a');
    g.fillStyle = grad;
    g.fillRect(x - size / 2, y - size / 2, size, size);
    starPoint(x, y, size * 0.21);
  }
}
function openingMosaic(t, accent, duration) {
  const move = 1 - easeTitle(t / 1.7);
  const drift = 18 * (0.5 - t / duration);
  g.save();
  g.translate(1407 + move * 55, 540 + drift);
  g.scale(0.95, 0.95);
  for (let i = 0; i < 50; i++) {
    const col = i % 5,
      row = Math.floor(i / 5);
    const a = easeTitle((t - 0.04 * row - 0.08 * col) / 0.7);
    if (!a) continue;
    const x = (col - 2) * 172 + (row % 2 ? 43 : -43),
      y = (row - 4.5) * 86;
    g.save();
    g.globalAlpha *= a;
    g.translate(x, y + 42 * (1 - a));
    const w = 82 * (0.8 + 0.2 * a);
    diamond(0, 0, w + 1.5, accent + 'bb');
    diamond(0, 0, w, '#14162e');
    g.clip();
    jacket(i + 1, 0, 0, w * 2);
    g.restore();
  }
  g.restore();
}
function openingText(t, accent) {
  const a = easeTitle((t - 0.12) / 0.72);
  g.save();
  g.globalAlpha *= a;
  const player = $('player').value.trim();
  const identity = !!(player || look.Avatar || look.Badge || look.ptt);
  const hasStats = Number.isFinite(tracks[0].meta.ptt);
  const shift = hasStats ? (identity ? 0 : 50) : identity ? 60 : 120;
  g.translate(126 - 44 * (1 - a), shift);
  text('P L A Y E R   B E S T S', 0, 304, 30, accent);
  const title = look.title.trim() || 'Arcaea 逐曲分析';
  font(91);
  const width = g.measureText(title).width;
  const chars = Array.from(title);
  let lines = [title];
  if (width > 1070) {
    let mid = Math.floor(chars.length / 2);
    const spaces = chars
      .map((ch, i) => (ch === ' ' ? i : 0))
      .filter((i) => i > chars.length * 0.32 && i < chars.length * 0.68);
    if (spaces.length) mid = spaces.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0];
    lines = [chars.slice(0, mid).join('').trim(), chars.slice(mid).join('').trim()];
  }
  const fontSize = lines.length === 1 ? 92 : 71;
  lines.forEach((s, i) =>
    text(s, -5, lines.length === 1 ? 463 : 410 + 92 * i, fontSize, '#fbfaff', 'left', false, 792),
  );
  const tip = 774 * easeTitle((t - 0.24) / 0.95);
  line(0, 557, tip, 557, accent + '88', 1.5);
  starPoint(tip, 557, 12);
  g.globalAlpha *= easeTitle((t - 0.45) / 0.55);
  let x = 0;
  if (look.Avatar) {
    g.save();
    diamond(55, 660, 58, accent);
    diamond(55, 660, 55, '#080920');
    g.clip();
    g.drawImage(look.Avatar, 0, 605, 110, 110);
    g.restore();
    x = 136;
  }
  if (player) {
    text(player, x, 678, 51, '#f4f4ff', 'left', false, 555 - x);
    x += Math.min(555 - x, g.measureText(player).width) + 38;
  }
  if (look.Badge) g.drawImage(look.Badge, x, 597, 189, 126);
  else if (look.ptt) drawPtt(x + 78, 658, look.ptt, '#402856', accent);
  if (!identity) g.translate(0, -148);
  const top = tracks.slice(0, 10).map((s) => s.meta.ptt);
  const info = [];
  if (Number.isFinite(top[0])) info.push(['B1  最高单曲', top[0].toFixed(4)]);
  if (top.every(Number.isFinite))
    info.push(['B10  平均', (top.reduce((s, n) => s + n, 0) / 10).toFixed(4)]);
  info.forEach(([label, value], i) => {
    const x = i * 369;
    text(label, x, 819, 25, accent);
    text(value, x - 2, 888, 58, '#faf9ff');
  });
  g.restore();
}
function chapterCard(t, scene) {
  const { accent, lead } = scene,
    chapter = chapterOf(lead.r);
  const high = 50 - 10 * chapter,
    low = high - 9;
  const a = easeTitle(t / 0.53);
  g.save();
  g.globalAlpha *= a;
  g.translate(451 - 104 * (1 - a), 540);
  for (let i = 4; i >= 0; i--) {
    const radius = 451 + i * 28 + (1 - a) * i * 14;
    diamond(0, 0, radius, '#ffffff05');
    g.strokeStyle = i === 0 ? '#ffffff' : accent + (i === 1 ? '8c' : '33');
    g.lineWidth = i === 0 ? 4 : 1.6;
    g.stroke();
  }
  g.save();
  diamond(0, 0, 437, '#171832');
  g.clip();
  if (jackets.has(tracks[lead.r - 1])) {
    jacket(lead.r, 0, 0, 875 + (44 * t) / 2.4);
  } else {
    // Preserve a small atlas jacket at a readable scale inside a glass frame.
    titleGlow(0, 0, 500, accent + '68');
    for (let i = 0; i < 9; i++) {
      g.save();
      g.rotate(Math.PI / 4 + 0.085 * i + 0.04 * t);
      g.strokeStyle = accent + '47';
      g.lineWidth = 2;
      g.strokeRect(-174 - 17 * i, -174 - 17 * i, 348 + 34 * i, 348 + 34 * i);
      g.restore();
    }
    g.save();
    g.rotate(-0.055 + 0.016 * t);
    g.shadowColor = '#070420bb';
    g.shadowBlur = 32;
    g.fillStyle = '#f4f6ff';
    g.fillRect(-167, -167, 334, 334);
    g.shadowBlur = 0;
    jacket(lead.r, 0, 0, 322);
    g.restore();
  }
  g.restore();
  starPoint(0, -451, 17);
  starPoint(451, 0, 15);
  g.restore();
  const enter = easeTitle((t - 0.12) / 0.54);
  g.save();
  g.globalAlpha *= enter;
  g.translate(1020 + 68 * (1 - enter), 0);
  text('C H A P T E R    ' + chapterNames[chapter], 0, 351, 40, accent, 'left', true);
  const length = 762 * easeTitle((t - 0.13) / 0.64);
  line(0, 409, length, 409, '#e7ecff99', 2);
  diamond(0, 409, 9, accent);
  starPoint(length, 409, 10);
  text('B' + high, -7, 609, 144, '#fff', 'left', false, 294);
  line(324, 556, 428, 556, accent, 5);
  text('B' + low, 470, 609, 144, '#fff', 'left', false, 294);
  for (let i = 0; i < 10; i++) {
    const x = i * 77;
    poly(
      [
        [x, 691],
        [x + 68, 691],
        [x + 74, 681],
        [x + 6, 681],
      ],
      i === high - lead.r ? accent : '#e3e5ff42',
    );
  }
  const name = tracks[lead.r - 1].meta.name;
  if (name) text(name, 1, 783, 45, '#f2f1ff', 'left', false, 761);
  g.restore();
}
function paintTitle(ctx, scene, f) {
  const old = g;
  g = ctx;
  g.save();
  try {
    const { lead, accent } = scene;
    const intro = f < lead.intro;
    const t = (f - (intro ? 0 : lead.intro)) / FPS;
    g.drawImage(scene.sky, 0, 0);
    for (let i = 0; i < 29; i++) {
      const x = (i * 487 + 23 * i * i) % 1920,
        y = (i * 137 + 1250 - f * 0.22) % 1080;
      g.globalAlpha = 0.52 + 0.33 * Math.sin(f * 0.034 + i * 1.2);
      starPoint(x, y, 2 + (i % 6));
    }
    g.globalAlpha = 1;
    if (intro) {
      if (lead.chapter) g.globalAlpha = 1 - easeTitle((t - (lead.intro / FPS - 0.45)) / 0.45);
      openingMosaic(t, accent, lead.intro / FPS);
      openingText(t, accent);
    } else chapterCard(t, scene);
    if (f < 18) {
      g.globalAlpha = 1 - easeTitle(f / 18);
      if (scene.previous) g.drawImage(scene.previous, 0, 0);
      else {
        g.fillStyle = '#07091a';
        g.fillRect(0, 0, 1920, 1080);
      }
    }
  } finally {
    g.restore();
    g = old;
  }
}

let titlePreview = null,
  pendingTitle = null;
function stopTitle() {
  pendingTitle = null;
  $('titles').hidden = true;
  if (!titlePreview) return;
  const state = titlePreview;
  titlePreview = null;
  cancelAnimationFrame(state.raf);
  releaseMedia(state.audio);
  releaseMedia(state.show);
  if (!state.demo) {
    video.volume = state.volume;
    if (video.paused) $('play').textContent = '▶ 播放';
  }
  $('titles').style.opacity = '';
  $('tryTitle').textContent = '▶ 预览';
}
function toggleTitlePause() {
  const state = titlePreview;
  if (!state || state.playing) return false;
  if (state.paused) {
    state.clock += performance.now() - state.paused;
    state.paused = 0;
  } else state.paused = performance.now();
  if (!state.demo) $('play').textContent = state.paused ? '▶ 播放' : 'Ⅱ 暂停';
  return true;
}
function previewTitle(scene, demo = false) {
  const layer = $('titles'),
    ctx = layer.getContext('2d');
  const lead = scene.lead;
  const page = track().pages[pg];
  const start = demo ? 0 : page.start - lead.n / FPS;
  const custom = lead.intro && ending.cues.intro ? lead.intro : 0;
  const music = custom ? [{ key: 'intro', n: custom, offset: 0 }] : [];
  const wait = demo ? lead.n / FPS : Math.max(custom / FPS, -start);
  const state = { demo, clock: performance.now(), volume: video.volume, paused: 0, playing: false };
  state.show = showPreviewElement(lead);
  titlePreview = state;
  layer.hidden = false;
  if (!demo) {
    video.pause();
    video.currentTime = Math.max(0, start + custom / FPS);
    video.volume = 0;
    $('play').textContent = 'Ⅱ 暂停';
  } else $('tryTitle').textContent = '■ 停止';
  let last = -1;
  function tick() {
    if (titlePreview !== state) return;
    let t = ((state.paused || performance.now()) - state.clock) / 1000;
    if (!demo && !state.playing && t >= wait && !state.paused) {
      state.playing = true;
      video.play().catch(() => {
        if (titlePreview !== state) return;
        cancelPreview();
        msg('无法播放该选段');
      });
    }
    if (state.playing) {
      t = video.currentTime - start;
      const ramp = Math.min(lead.n > custom ? 0.6 : 0.07, (page.end - (start + wait)) / 3);
      video.volume = state.volume * Math.min(1, Math.max(0, (t - wait) / ramp));
    }
    const paused = state.playing ? video.paused : !!state.paused;
    previewMusic(state, music, t, paused);
    const frame = Math.max(0, Math.floor(t * FPS));
    const blend = demo ? 15 : Math.min(15, Math.floor(clipFrames(page.start, page.end) / 3));
    if (frame >= lead.n + blend) {
      stopTitle();
      return;
    }
    if (frame !== last || state.show) {
      last = frame;
      showPreviewFrame(ctx, state, scene, Math.min(frame, lead.n - 1), paused);
      layer.style.opacity = String(1 - easeTitle((frame - lead.n + 1) / blend));
    }
    state.raf = requestAnimationFrame(tick);
  }
  tick();
}
$('tryTitle').onclick = () => {
  const stop = titlePreview?.demo;
  cancelPreview();
  video.pause();
  if (stop) return;
  const r = titleRank();
  previewTitle(titleScene(attachShow(leadFor(r, null, look), false)), true);
};
$('titles').onclick = () => {
  if (endingPreview) {
    toggleEndingPause();
    return;
  }
  if (pendingTitle) return;
  if (titlePreview?.demo) stopTitle();
  else $('play').click();
};
