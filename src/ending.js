'use strict';
// Text and the audio file name belong to this project, never to a shared appearance.
const sections = {
  sources: ['素材来源', 'S O U R C E S', '谱面、曲绘、音乐等来源'],
  thanks: ['鸣谢', 'S P E C I A L   T H A N K S', '想感谢的人'],
  message: ['', '', '写给观众的话'],
};
function readEnding(data) {
  const result = { enabled: data?.enabled === true };
  for (const key of [...Object.keys(sections), 'audio']) {
    const s = data?.[key] ?? '';
    if (typeof s !== 'string' || s.length > 540) throw Error('片尾文字格式有误');
    result[key] = s.replace(/\r\n?/g, '\n');
  }
  return result;
}
let ending,
  endingFile = null,
  endingPreview = null,
  section;
function setEnding(data = readEnding()) {
  ending = data;
  endingFile = null;
  section = Object.keys(sections).find((k) => ending[k].trim()) || 'thanks';
  syncEnding();
}
function syncEnding() {
  syncReplay();
  $('endingOn').checked = ending.enabled;
  syncOverview();
  $('endingPanel').hidden = $('tryEnding').hidden = !ending.enabled;
  $('endingLength').textContent = ending.enabled ? clockText(endingPlan(ending).n / FPS) : '';
  for (const b of $('endingTabs').children)
    b.setAttribute('aria-pressed', String(b.dataset.section === section));
  const input = $('endingText');
  input.placeholder = sections[section][2];
  if (input.value !== ending[section]) input.value = ending[section];
  const missing = ending.audio && !endingFile;
  const btn = $('pickEndingAudio');
  btn.textContent = missing ? '重新选择 · ' + ending.audio : ending.audio || '＋ 片尾音乐';
  btn.title = ending.audio || '从头播放，片尾结束时淡出';
  btn.classList.toggle('missing', !!missing);
  $('removeEndingAudio').hidden = !ending.audio;
}
function editEnding() {
  if (endingPreview) cancelPreview();
  syncEnding();
  previewButton();
  markDirty();
}
$('endingOn').onchange = () => {
  ending.enabled = $('endingOn').checked;
  editEnding();
};
for (const b of $('endingTabs').children)
  b.onclick = () => {
    section = b.dataset.section;
    syncEnding();
    $('endingText').focus({ preventScroll: true });
  };
$('endingText').oninput = (e) => {
  ending[section] = e.target.value;
  editEnding();
};
pick('pickEndingAudio', 'endingAudio', (file) => {
  endingFile = file;
  ending.audio = file.name;
  editEnding();
});
$('removeEndingAudio').onclick = () => {
  endingFile = null;
  ending.audio = '';
  editEnding();
};

const endFont = '48px "Songti SC","SimSun","Noto Serif CJK SC",serif';
const endMeasure = document.createElement('canvas').getContext('2d');
endMeasure.font = endFont;
function endingLines(s) {
  const lines = [];
  for (const paragraph of s.trim().split(/\n+/)) {
    if (!paragraph.trim()) continue;
    let line = '';
    for (const token of paragraph.trim().match(/[a-zA-Z0-9_.'-]+|./gu)) {
      if (
        line &&
        endMeasure.measureText(line + token).width > 1370 &&
        !/^[，。！？、；：）》”.,!?]/u.test(token)
      ) {
        lines.push(line.trimEnd());
        line = '';
      }
      if (!line && !token.trim()) continue;
      if (endMeasure.measureText(token).width > 1370) {
        for (const ch of token) {
          if (endMeasure.measureText(line + ch).width > 1370) {
            lines.push(line);
            line = '';
          }
          line += ch;
        }
      } else line += token;
    }
    if (line) lines.push(line);
  }
  return lines;
}
function endingPlan(data) {
  if (!data.enabled) return null;
  const pages = [];
  let n = 0;
  if (hasReplay()) {
    const page = replayPlan(replayBoards(), replay.speed);
    pages.push(page);
    n = page.n;
  }
  for (const key of Object.keys(sections)) {
    const lines = endingLines(data[key]);
    const count = Math.ceil(lines.length / 6);
    for (let i = 0; i < count; i++) {
      // Distribute rows evenly so a seven-line paragraph never leaves an orphan page.
      const rows = lines.slice(
        Math.ceil((i * lines.length) / count),
        Math.ceil(((i + 1) * lines.length) / count),
      );
      const units = rows.join('').replace(/[\x00-\x7f]{2}/g, 'a').length;
      const frames = FPS * Math.max(4, Math.ceil(units / 8 + 1));
      pages.push({ key, rows, index: i, count, offset: n, n: frames });
      n += frames;
    }
  }
  if (!pages.length) {
    n = 4 * FPS;
    pages.push({ key: 'message', rows: ['感谢观看'], index: 0, count: 1, offset: 0, n });
  }
  return { pages, n };
}
function endingScene(plan, previous) {
  const accent = titleAccents[look.palette < 0 ? 4 : look.palette];
  return {
    plan,
    previous,
    accent,
    sky: titleBackground(accent, plan.pages[0]?.key === 'replay'),
    signature: $('player').value.trim(),
  };
}
function paintEnding(ctx, scene, frame) {
  const { plan, previous, accent, sky, signature } = scene;
  const page = plan.pages.find((p) => frame < p.offset + p.n) || plan.pages.at(-1);
  const local = frame - page.offset;
  const old = g;
  g = ctx;
  g.save();
  try {
    g.drawImage(sky, 0, 0);
    g.fillStyle = '#08071e63';
    g.fillRect(0, 0, 1920, 1080);
    for (let i = 0; i < 52; i++) {
      g.globalAlpha = 0.46 + 0.34 * Math.sin(i * 2.7 + frame * 0.022);
      starPoint(
        (i * 482 + i * i * 3) % 1920,
        (((i * 151 - frame * 0.095) % 1080) + 1080) % 1080,
        2 + (i % 5),
      );
    }
    g.globalAlpha = 1;
    if (page.key === 'replay') {
      drawReplay(page, local, accent, signature);
      if (page.n < plan.n && local >= page.n - 30) {
        g.globalAlpha = easeTitle((local - page.n + 30) / 29);
        g.drawImage(sky, 0, 0);
        g.fillStyle = '#08071e63';
        g.fillRect(0, 0, 1920, 1080);
      }
    } else {
      const enter = easeTitle(local / 30),
        exit = easeTitle((page.n - local - 1) / 24);
      const [title, caption] = sections[page.key];
      const top = title ? 350 : Math.min(400, 486 - page.rows.length * 41);
      const middle = title ? 602 : 508;
      g.save();
      g.globalAlpha = enter * exit;
      if (title) {
        text(caption, 960, 193, 30, accent, 'center');
        g.font = '72px "Songti SC","SimSun",serif';
        g.fillStyle = '#faf9ff';
        g.textAlign = 'center';
        g.fillText(title, 960, 291);
      }
      const extent = 650 * easeTitle(local / 38);
      const stroke = g.createLinearGradient(300, 0, 1620, 0);
      stroke.addColorStop(0, accent + '00');
      stroke.addColorStop(0.5, accent + 'cc');
      stroke.addColorStop(1, accent + '00');
      for (const d of [-1, 1]) line(960 + d * 20, top, 960 + d * extent, top, stroke, 1.6);
      starPoint(960, top, 13);
      diamond(935, top, 2.7, accent);
      diamond(985, top, 2.7, accent);
      g.font = endFont;
      g.fillStyle = '#fcfaff';
      g.textAlign = 'center';
      page.rows.forEach((row, i) => {
        const a = easeTitle((local - 5 - i * 3) / 26);
        g.globalAlpha = a * exit;
        g.fillText(
          row,
          960,
          middle + 18 + (i - (page.rows.length - 1) / 2) * 75 + 14 * (1 - a),
          1480,
        );
      });
      g.globalAlpha = easeTitle((local - 18) / 24) * exit;
      if (page.key === 'message' && signature) {
        text(
          signature,
          960,
          middle + 130 + (page.rows.length - 1) * 37.5,
          38,
          accent,
          'center',
          false,
          1100,
        );
      }
      if (page.count > 1)
        text(pad(page.index + 1) + '   /   ' + pad(page.count), 960, 975, 25, accent, 'center');
      g.restore();
    }
    if (frame < 28 && previous) {
      g.globalAlpha = 1 - easeTitle(frame / 28);
      g.drawImage(previous, 0, 0);
    }
    if (frame >= plan.n - 36) {
      g.globalAlpha = easeTitle((frame - plan.n + 36) / 35);
      g.fillStyle = '#000';
      g.fillRect(0, 0, 1920, 1080);
    }
  } finally {
    g.restore();
    g = old;
  }
}
setEnding();

function endingGain(t, end) {
  return Math.min(1, t / 0.6, Math.max(0, end - t) / 0.85);
}
function stopEnding() {
  const s = endingPreview;
  if (!s) return;
  endingPreview = null;
  cancelAnimationFrame(s.raf);
  if (s.audio) {
    s.audio.pause();
    s.audio.removeAttribute('src');
    s.audio.load();
    URL.revokeObjectURL(s.url);
  }
  $('titles').hidden = true;
  $('tryEnding').textContent = '▶ 预览片尾';
  $('play').textContent = '▶ 播放';
}
function playEndingAudio(s) {
  s.audio.play().catch(() => {
    if (endingPreview === s && !s.paused) msg('无法播放片尾音乐，请换一个文件');
  });
}
function toggleEndingPause() {
  const s = endingPreview;
  if (!s) return false;
  if (s.paused) {
    s.clock += performance.now() - s.paused;
    s.paused = 0;
    if (s.audio && !s.audio.ended) playEndingAudio(s);
  } else {
    s.paused = performance.now();
    s.audio?.pause();
  }
  $('play').textContent = s.paused ? '▶ 播放' : 'Ⅱ 暂停';
  return true;
}
function previewEnding(demo = true, plan = endingPlan(ending), start = 0) {
  const scene = endingScene(plan, demo ? null : copySheet(C));
  const layer = $('titles'),
    ctx = layer.getContext('2d');
  const s = (endingPreview = { demo, clock: performance.now() - start * 1000, paused: 0 });
  layer.hidden = false;
  $('tryEnding').textContent = '■ 停止';
  $('play').textContent = 'Ⅱ 暂停';
  if (endingFile) {
    s.url = URL.createObjectURL(endingFile);
    s.audio = new Audio(s.url);
    if (start) s.audio.currentTime = start;
    s.audio.muted = video.muted;
    s.audio.volume = 0;
    playEndingAudio(s);
  } else if (ending.audio) msg('请重新选择片尾音乐');
  let last = -1;
  function tick() {
    if (endingPreview !== s) return;
    const t = ((s.paused || performance.now()) - s.clock) / 1000;
    const f = Math.floor(t * FPS);
    if (f >= plan.n) {
      cancelPreview();
      draw();
      return;
    }
    if (f !== last) {
      last = f;
      if (s.audio)
        s.audio.volume = endingGain(t, Math.min(plan.n / FPS, s.audio.duration || Infinity));
      paintEnding(ctx, scene, f);
    }
    s.raf = requestAnimationFrame(tick);
  }
  tick();
}
$('tryEnding').onclick = () => {
  const stop = !!endingPreview;
  cancelPreview();
  video.pause();
  if (!stop) previewEnding();
};
