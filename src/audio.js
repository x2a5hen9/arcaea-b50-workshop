'use strict';
// One scan per file, shared by the timeline, playback and the MP4 encoder.
// Only keep the waveform and gain. Never keep decoded songs in memory.
const audioProfiles = new WeakMap();
let waveFile = null;
function balancedLevel(levels, peak) {
  // Ignore gaps and measure the louder passages, not the quiet intro.
  const active = levels.filter((x) => x > 0.005).sort((a, b) => a - b);
  if (!active.length) return 1;
  const typical = active[Math.floor(active.length * 0.75)];
  return Math.min(1, 0.125 / typical, 0.96 / peak);
}
async function analyzeFile(file, session) {
  const M = Mediabunny;
  let input;
  try {
    input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(file) });
    session.input = input;
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) return null;
    const duration = await track.computeDuration();
    if (!Number.isFinite(duration) || duration <= 0 || duration > 1800) return null;
    const bins = Math.ceil(duration * 20),
      power = new Float64Array(bins),
      weight = new Float64Array(bins);
    let peak = 0;
    for await (const { buffer, timestamp } of new M.AudioBufferSink(track).buffers()) {
      if (session.cancelled) return null;
      for (let c = 0; c < buffer.numberOfChannels; c++) {
        const samples = buffer.getChannelData(c),
          rate = buffer.sampleRate;
        for (let i = 0; i < samples.length; ) {
          const bin = Math.floor((timestamp + i / rate) * 20);
          const stop = Math.min(
            samples.length,
            Math.max(i + 1, Math.round(((bin + 1) / 20 - timestamp) * rate)),
          );
          if (bin < 0 || bin >= bins) {
            i = stop;
            continue;
          }
          let sum = 0;
          weight[bin] += stop - i;
          while (i < stop) {
            const v = samples[i++];
            peak = Math.max(peak, Math.abs(v));
            sum += v * v;
          }
          power[bin] += sum;
        }
      }
    }
    const levels = power.map((v, i) => Math.sqrt(v / (weight[i] || 1)));
    return { duration, levels, gain: balancedLevel(levels, peak) };
  } catch {
    // Unsupported audio should not prevent editing the video.
    return null;
  } finally {
    session.input?.dispose();
    session.input = null;
  }
}
function stopProfile(entry) {
  entry.cancelled = true;
  const input = entry.input;
  entry.input = null;
  input?.dispose();
}
function releaseProfile(file) {
  const entry = audioProfiles.get(file);
  if (entry && !entry.done && !entry.inJob) stopProfile(entry);
}
function audioProfile(file, forJob = false) {
  let entry = audioProfiles.get(file);
  if (!entry || entry.cancelled) {
    entry = {};
    audioProfiles.set(file, entry);
    entry.promise = analyzeFile(file, entry).then((profile) => {
      entry.done = true;
      entry.result = profile;
      return profile;
    });
  }
  if (!forJob || entry.done) return entry.promise;
  entry.inJob = true;
  // A blocked demuxer may never yield another buffer. Allow Cancel or Esc
  // to release the job even if the driver's promise settles much later.
  let stop;
  const stopped = new Promise((resolve) => {
    stop = () => {
      resolve(null);
      stopProfile(entry);
      // Only the editor still owns this file. Its waveform listener was
      // waiting for the cancelled scan, which might never settle.
      if (waveFile === file) loadWave(file);
    };
  });
  stopJobRead = stop;
  return Promise.race([entry.promise, stopped]).finally(() => {
    if (stopJobRead === stop) stopJobRead = null;
    entry.inJob = false;
  });
}
function songGain(file) {
  return $('balance').checked ? (audioProfiles.get(file)?.result?.gain ?? 1) : 1;
}
function applyPreviewLevel() {
  const level =
    $('balance').checked && waveFile && !audioProfiles.get(waveFile)?.done
      ? 0.35
      : songGain(waveFile);
  if (titlePreview && !titlePreview.demo) titlePreview.volume = level;
  else video.volume = level;
}
$('balance').onchange = () => {
  applyPreviewLevel();
  markDirty();
};
function hideWave() {
  releaseProfile(waveFile);
  waveFile = null;
  resetWaveView();
  $('wave').hidden = true;
  video.volume = 1;
}
function drawWave() {
  const canvas = $('wave'),
    profile = audioProfiles.get(waveFile)?.result;
  if (!profile || !Number.isFinite(video.duration) || !video.duration) return;
  const ctx = canvas.getContext('2d'),
    { width, height } = canvas,
    mid = height / 2;
  const { levels } = profile;
  const top = levels.reduce((a, b) => Math.max(a, b), 0);
  canvas.hidden = top < 0.0001;
  if (canvas.hidden) return;
  ctx.clearRect(0, 0, width, height);
  // Keep the tallest transient as a faint crest over a denser RMS envelope.
  const step = (20 * viewSpan()) / width,
    offset = 20 * viewStart;
  for (let x = 0; x < width; x += 2) {
    let sum = 0,
      peak = 0,
      n = 0;
    for (
      let i = Math.floor(offset + x * step);
      i < Math.ceil(offset + (x + 2) * step) && i < levels.length;
      i++
    ) {
      peak = Math.max(peak, levels[i]);
      sum += levels[i] * levels[i];
      n++;
    }
    if (!peak) continue;
    const h = Math.max(1, Math.round(mid * (peak / top) ** 1.65));
    const inner = Math.max(1, Math.round((mid * sum) / (n * top * top)));
    ctx.fillStyle = '#827bad';
    ctx.fillRect(x, mid - h, 2, 2 * h);
    ctx.fillStyle = '#dbceff';
    ctx.fillRect(x, mid - inner, 2, 2 * inner);
  }
}
function loadWave(file) {
  waveFile = file;
  const scan = audioProfile(file);
  applyPreviewLevel();
  scan.then(() => {
    if (waveFile !== file || audioProfiles.get(file)?.promise !== scan) return;
    drawWave();
    applyPreviewLevel();
  });
}
