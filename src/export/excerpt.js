'use strict';

// Keep the film clock for every source. The encoder alone starts at frame zero.
function needsAudioFile({ start, offset, cue }, first, end) {
  return (
    start + (end - offset) / FPS > 0 && start + (first - offset) / FPS < (cue?.end ?? Infinity)
  );
}

async function* excerptAudio(M, source, first, end) {
  const limit = source ? Math.min(end, source.offset + source.n) : end;
  if (!source || !needsAudioFile(source, first, limit)) {
    yield* soundBlocks(M, null, { p: { start: 0 }, n: limit - first }, false, false);
    return;
  }
  const { file, cue, start, n, extra = 0, offset } = source;
  const slice = { start: first - offset, end: limit - offset };
  const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(file) });
  try {
    const track = await jobRead(input.getPrimaryAudioTrack());
    if ((cue && !track) || (track && !(await jobRead(track.canDecode()))))
      throw Error('无法读取' + (cueLabels[source.key] || '谱面原声'));
    const x = { p: { start: start + extra / FPS }, n: n - extra, lead: { n: extra }, cue };
    if (cue) {
      const duration = await jobRead(track.computeDuration());
      x.musicEnd = musicDuration(cue, n / FPS, duration);
      if (!(x.musicEnd > 0) || cue.end > duration + 0.05)
        throw Error(cueLabels[source.key] + '选段超出文件时长。');
    } else if (track && $('balance').checked) {
      await audioProfile(file, true);
      checkStop();
      x.gain = songGain(file);
    }
    yield* soundBlocks(M, track, x, !cue, !cue, slice);
  } finally {
    input.dispose();
  }
}

async function* excerptPictures(M, source, first, end) {
  const { file, start, offset, n } = source;
  const label = source.key === 'show' ? '曲前演出' : '谱面视频';
  const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(file) });
  try {
    const track = await jobRead(input.getPrimaryVideoTrack());
    if (!track || !(await jobRead(track.canDecode()))) throw Error(label + '无法解码');
    const duration = await jobRead(track.computeDuration());
    const limit = Math.min(offset + n, end);
    // At the source boundary validate the actual edit, before frame rounding.
    const until = limit === offset + n ? source.end : start + (limit - offset) / FPS;
    if (pastVideoEnd(until, duration)) throw Error(label + '超出视频时长');
    function* times() {
      for (let f = first; f < limit; f++)
        yield Math.min(start + (f - offset) / FPS, duration - 0.0001);
    }
    yield* movieSamples(new M.VideoSampleSink(track), times());
  } finally {
    input.dispose();
  }
}

function excerptPlan({ plan, items, range: { start, end } }) {
  let index = items.findIndex((x) => x.offset + x.n > start);
  const first = items[index];
  // A cut inside a fold/fade needs just the outgoing frame, never the whole prefix.
  if (start - first.offset < screenTransition(items[index - 1], first)) index--;
  const scenes = [];
  for (; index < items.length && items[index].offset < end; index++) {
    const item = items[index];
    const stop = Math.min(item.offset + item.n, end);
    const from = Math.min(stop - 1, Math.max(start, item.offset));
    if (item.picture && !item.picture.file)
      throw Error(item.title + (item.kind === 'show' ? ' 缺少演出视频' : ' 缺少谱面视频'));
    if (item.kind === 'clip' && noteLineCount(item.clip.p) > 11)
      throw Error(item.title + ' 的点评超过 11 行，请先分页。');
    const audio = item.audio;
    if (from >= start && audio && !audio.file && needsAudioFile(audio, from, stop)) {
      if (audio.key === 'chart') throw Error('B' + item.clip.r + ' 缺少谱面视频');
      throw Error('缺少' + cueLabels[audio.key]);
    }
    scenes.push({ item, from, stop });
  }
  return { plan, items, scenes, start, end };
}

async function renderExcerpt(M, ctx, { plan, items, scenes, start, end }, emitFrame) {
  const state = { ctx, plan, items };
  let audio, pictures, runFrame;
  try {
    for (const { item, from, stop } of scenes) {
      checkStop();
      const prev = items[item.index - 1];
      state.blend = screenTransition(prev, item);
      state.previous = from - item.offset < state.blend ? copySheet(ctx.canvas) : null;
      state.layer = screenLayer(plan, item, state.previous);
      if (!pictures || item.picture !== prev?.picture) {
        await pictures?.return();
        pictures = item.picture ? excerptPictures(M, item.picture, from, end) : null;
      }
      if (from >= start && (!audio || item.audio !== prev?.audio)) {
        await audio?.return();
        audio = excerptAudio(M, item.audio, from, end);
        runFrame = 0;
      }
      for (let f = from; f < stop; f++) {
        checkStop();
        const sample = pictures ? (await pictures.next()).value : null;
        try {
          if (pictures && !sample) throw Error(item.title + ' 缺少画面。');
          state.frame = f;
          drawScreen(state, item, sample);
        } finally {
          sample?.close();
        }
        if (f >= start) await emitFrame(audio, runFrame++, item.title, f === from);
      }
    }
  } finally {
    try {
      await pictures?.return();
    } finally {
      await audio?.return();
    }
  }
}

function excerptNotice(s, message) {
  if (s !== screening || !message) return;
  s.notice = message;
  $('screenHint').textContent = message;
  $('screenHint').hidden = false;
  clearTimeout(s.noticeTimer);
  s.noticeTimer = setTimeout(() => {
    if (s !== screening || !s.notice) return;
    s.notice = '';
    drawSoon(s);
  }, 3500);
}

$('rangeMovie').onclick = async () => {
  const s = screening;
  if (busy || !s?.range) return;
  if (s.playing) screenToggle();
  let excerpt;
  try {
    excerpt = excerptPlan(s);
  } catch (error) {
    return excerptNotice(s, error.message);
  }
  const now = new Date();
  const stamp =
    [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('') +
    '-' +
    [now.getHours(), now.getMinutes(), now.getSeconds()].map(pad).join('') +
    '-' +
    String(now.getMilliseconds() * 1000).padStart(6, '0');
  const name = 'B50-试片-' + stamp + '.mp4';
  const result = await encodeMovie({ total: excerpt.end - excerpt.start, name, excerpt });
  excerptNotice(s, result);
};
