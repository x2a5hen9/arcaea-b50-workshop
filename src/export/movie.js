'use strict';
// Offline MP4. Preserve clip boundaries at 60 fps and 800 stereo samples per frame.
function checkStop() {
  if (abort) throw new DOMException('已取消导出', 'AbortError');
}
// A stream write can overlap the next media read. Keep cancellation bound to
// this export so a delayed disk response cannot resume a later job.
function movieStream(writer, signal) {
  return new WritableStream({
    write(chunk) {
      signal.throwIfAborted();
      return new Promise((resolve, reject) => {
        const stop = () => reject(signal.reason);
        signal.addEventListener('abort', stop, { once: true });
        writer
          .write(chunk)
          .then(resolve, reject)
          .finally(() => signal.removeEventListener('abort', stop));
      });
    },
  });
}
async function closeMovieSource(source) {
  // Async generators queue return() behind next(). Dispose the owning input
  // in the caller's finally even when next() is still waiting for I/O.
  const closing = source?.return();
  if (abort) closing?.catch(() => {});
  else if (closing) await jobRead(closing);
}
async function* movieSamples(sink, times) {
  const source = sink.samplesAtTimestamps(times);
  try {
    for (;;) {
      checkStop();
      const item = await jobRead(source.next(), (late) => late.value?.close());
      if (item.done) return;
      yield item.value;
    }
  } finally {
    await closeMovieSource(source);
  }
}
async function* soundBlocks(M, audio, x, fadeIn, fadeOut, slice = null) {
  const extra = x.lead?.n || 0;
  const start = x.p.start - extra / FPS,
    frames = x.n + extra;
  // Crop the read, keeping the original clock for fades and music envelopes.
  const first = slice?.start ?? 0, endFrame = slice?.end ?? frames;
  const untilTime = start + endFrame / FPS;
  // A short source contributes silence up front. Never borrow from the previous song.
  const head = Math.max(0, Math.round(-start * SR));
  const source = audio && untilTime > 0
    ? new M.AudioBufferSink(audio).buffers(Math.max(0, start + first / FPS), untilTime)
    : null;
  let item = null;
  try {
    for (let k = first; k < endFrame; k += 120) {
      checkStop();
      const length = Math.min(120, endFrame - k) * 800,
        from = start + k / FPS,
        until = from + length / SR;
      const ctx = source ? new OfflineAudioContext(2, length, SR) : null;
      if (ctx) {
        for (;;) {
          if (!item) {
            item = await jobRead(source.next());
            checkStop();
          }
          if (item.done || item.value.timestamp >= until) break;
          const { buffer, timestamp: t } = item.value,
            end = t + buffer.duration;
          if (end > from) {
            const node = ctx.createBufferSource();
            node.buffer = buffer;
            node.connect(ctx.destination);
            node.start(Math.max(0, t - from), Math.max(0, from - t));
          }
          if (end > until) break;
          item = null;
        }
      }
      const data = ctx
        ? await jobRead(ctx.startRendering())
        : new AudioBuffer({ numberOfChannels: 2, length, sampleRate: SR });
      checkStop();
      const edge = Math.min(3360, Math.floor((frames * 800) / 3));
      for (let c = 0; c < 2; c++) {
        const pcm = data.getChannelData(c);
        if (x.gain != null && x.gain !== 1) {
          for (let i = 0; i < length; i++) pcm[i] *= x.gain;
        }
        if (x.musicEnd) {
          for (let i = 0; i < length; i++)
            pcm[i] *= musicGain(x.cue, (k * 800 + i) / SR, x.musicEnd);
        }
        if (fadeIn) {
          const ramp = extra ? Math.min(28800, Math.floor((frames * 800 - head) / 3)) : edge;
          const offset = k * 800 - head;
          for (let i = Math.max(0, -offset); i < Math.min(length, ramp - offset); i++)
            pcm[i] *= (i + offset) / ramp;
        }
        if (fadeOut && k * 800 + length > frames * 800 - edge) {
          for (let i = 0; i < Math.min(edge, length); i++)
            pcm[length - 1 - i] *= Math.min(1, (frames * 800 - (k * 800 + length) + i) / edge);
        }
      }
      yield data;
    }
  } finally {
    await closeMovieSource(source);
  }
}
async function checkShow(M, row) {
  const file = showFiles.get(row);
  if (!file) throw Error('请重新选择曲前演出');
  const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(file) });
  try {
    const v = await jobRead(input.getPrimaryVideoTrack());
    if (!v || !(await jobRead(v.canDecode()))) throw Error('演出视频无法解码');
    const duration = await jobRead(v.computeDuration());
    if (pastVideoEnd(row.show.end, duration)) throw Error('演出选段超过视频时长');
    return { file, duration, start: row.show.start };
  } finally {
    input.dispose();
  }
}
async function* showSamples(M, frames, { file, duration, start }) {
  const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(file) });
  try {
    const sink = new M.VideoSampleSink(await jobRead(input.getPrimaryVideoTrack()));
    const times = Array.from({ length: frames }, (_, i) =>
      Math.min(duration - 0.0001, start + i / FPS),
    );
    for await (const sample of movieSamples(sink, times)) {
      if (!sample) throw Error('演出选段缺少画面');
      try {
        yield sample;
      } finally {
        sample.close();
      }
    }
  } finally {
    input.dispose();
  }
}
function makeMP4(list, total, tail, name) {
  return encodeMovie({ list, total, tail, name });
}
async function encodeMovie({ total, name, list = [], tail = null, excerpt = null, recover = false }) {
  const M = Mediabunny;
  let writer = null,
    slot = null,
    resume = null,
    outputFile = null,
    active = null,
    input = null,
    extraInputs = new Set(),
    step = '开始导出',
    disk = null;
  const job = $('job'),
    title = job.querySelector('h2'),
    old = title.textContent,
    oldCancel = $('cancel').textContent;
  const progress = $('progress'),
    info = $('jobInfo');
  busy = true;
  abort = false;
  try {
    if (window.showSaveFilePicker) {
      try {
        disk = await window.showSaveFilePicker({
          suggestedName: name,
          types: [{ description: 'MP4 视频', accept: { 'video/mp4': ['.mp4'] } }],
        });
      } catch (e) {
        // Only dismissing the picker is a silent cancellation. A later AbortError
        // can mean a failed disk commit or decoder failure.
        if (e.name === 'AbortError') return;
        if (e.name !== 'SecurityError' || total > 60 * 180) throw e;
      }
    } else if (total > 60 * 180) throw Error('长视频请用桌面版 Chrome 或 Edge 保存。');
    $('exports').close();
    title.textContent = '正在导出 MP4';
    info.textContent = '检查选段…';
    progress.max = total;
    progress.value = 0;
    job.showModal();
    if (
      !(await jobRead(M.canEncodeVideo('avc', { width: 1920, height: 1080, bitrate: 10000000 }))) ||
      !(await jobRead(M.canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: SR, bitrate: 192000 })))
    )
      throw Error('本机浏览器缺少 H.264 或 AAC 编码器。');
    const checked = new Map(),
      shows = new Map();
    for (const x of list) {
      checkStop();
      active = x;
      step = '检查视频';
      if (!checked.has(x.file)) {
        info.textContent = '检查 B' + x.r + ' 的视频…';
        input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(x.file) });
        const v = await jobRead(input.getPrimaryVideoTrack()),
          a = await jobRead(input.getPrimaryAudioTrack());
        if (!v || !(await jobRead(v.canDecode())) || (a && !(await jobRead(a.canDecode()))))
          throw Error('请换用能播放的 H.264 / AAC 视频。');
        checked.set(x.file, await jobRead(v.computeDuration()));
        input.dispose();
        input = null;
      }
      if (pastVideoEnd(x.p.end, checked.get(x.file))) throw Error('终点超过原视频长度，请缩短选段。');
      if (x.lead?.show) {
        step = '检查曲前演出';
        shows.set(x.r, await checkShow(M, tracks[x.r - 1]));
      }
    }
    checkStop();
    active = null;
    const music = new Map();
    const parts = musicParts(tail);
    const customIntro = list[0]?.lead?.intro && ending.cues.intro ? list[0].lead.intro : 0;
    const cues = customIntro ? [{ key: 'intro', n: customIntro }, ...parts] : parts;
    for (const { key, n } of cues) {
      const cue = ending.cues[key];
      if (!cue) continue;
      step = '检查' + cueLabels[key];
      info.textContent = step + '…';
      if (!musicFiles[key]) throw Error('请重新选择' + cueLabels[key]);
      const src = new M.Input({
        formats: M.ALL_FORMATS,
        source: new M.BlobSource(musicFiles[key]),
      });
      extraInputs.add(src);
      const audio = await jobRead(src.getPrimaryAudioTrack());
      if (!audio || !(await jobRead(audio.canDecode()))) throw Error('无法读取' + cueLabels[key]);
      const duration = await jobRead(audio.computeDuration());
      const end = musicDuration(cue, n / FPS, duration);
      if (!(end > 0) || cue.end > duration + 0.05)
        throw Error(cueLabels[key] + '选段超出文件时长。');
      music.set(key, { audio, cue, end });
      checkStop();
    }
    function musicStream(key, n) {
      const m = music.get(key);
      return soundBlocks(
        M,
        m?.audio,
        { p: { start: m?.cue.start || 0 }, n, cue: m?.cue, musicEnd: m?.end },
        false,
        false,
      );
    }
    if (recover && !excerpt) {
      step = '核对导出进度';
      info.textContent = '核对工程和原视频…';
      slot = await prepareRecovery(list, total);
      checkStop();
      if (!slot) title.textContent = '正在导出 · 本次不存进度';
      else if (slot.changed) title.textContent = '工程或素材有变 · 重新导出';
      else if (slot.frames) title.textContent = '正在续导 · 已存 ' + clockText(slot.frames / FPS);
    }
    step = '创建文件';
    if (disk) {
      writer = await jobRead(disk.createWritable(), (late) => late.abort().catch(() => {}));
      jobWrites = new AbortController();
    }
    const target = writer
      ? new M.StreamTarget(movieStream(writer, jobWrites.signal), {
          chunked: true,
          chunkSize: 2 ** 21,
        })
      : new M.BufferTarget();
    outputFile = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: false }), target });
    const screen = document.createElement('canvas');
    screen.width = 1920;
    screen.height = 1080;
    const ctx = screen.getContext('2d', { alpha: false });
    if (slot) resume = new RecoverablePictures(M, ctx, slot);
    const pictures = resume?.track ?? new M.CanvasSource(screen, {
      codec: 'avc',
      bitrate: 10000000,
      keyFrameInterval: 2,
    });
    const sound = new M.AudioBufferSource({ codec: 'aac', bitrate: 192000 });
    outputFile.addVideoTrack(pictures, { frameRate: FPS });
    outputFile.addAudioTrack(sound);
    await jobRead(outputFile.start());
    let frames = 0,
      last = 0;
    async function emitFrame(audio, runFrame, desc, keyFrame) {
      if (runFrame % 120 === 0) {
        step = '合成声音';
        await jobRead(sound.add((await audio.next()).value));
        checkStop();
        step = excerpt ? '合成片段' : active ? '合成视频' : '合成片尾';
      }
      if (resume) await resume.add(frames, keyFrame);
      else await jobRead(pictures.add(frames / FPS, 1 / FPS, { keyFrame }));
      frames++;

      if (performance.now() - last > 120) {
        if (resume?.saved) $('cancel').textContent = '停止并保留进度';
        if (resume?.failed) title.textContent = '正在导出 · 无法继续暂存';
        progress.value = frames;
        info.textContent = desc + '　·　' + Math.floor((frames / total) * 100) + '%';
        await new Promise((r) => setTimeout(r, 0));
        last = performance.now();
      }
    }
    async function reusePictures(audio, n, desc) {
      try {
        for (let i = 0; i < n; i++) {
          checkStop();
          await emitFrame(audio, i, '复用画面 · ' + desc);
        }
      } finally {
        await audio.return();
      }
    }
    if (excerpt) {
      step = '合成片段';
      await renderExcerpt(M, ctx, excerpt, emitFrame);
    }
    const runs = pageRuns(list);
    let pageIndex = 0;
    for (const x of runs) {
      checkStop();
      active = x;
      step = '合成视频';
      let desc = 'B' + x.r;
      input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(x.file) });
      const v = await jobRead(input.getPrimaryVideoTrack()),
        a = await jobRead(input.getPrimaryAudioTrack());
      const sink = new M.VideoSampleSink(v);
      function* times() {
        for (let f = 0; f < x.n; f++)
          yield Math.min(x.p.start + f / FPS, checked.get(x.file) - 0.0001);
      }
      if (a && $('balance').checked) {
        step = '分析音量';
        info.textContent = desc + '　·　分析音量…';
        await audioProfile(x.file, true);
        checkStop();
        x.gain = songGain(x.file);
        step = '合成视频';
      }
      const introAudio = frames === 0 ? customIntro : 0;
      const soundRun = introAudio ? { ...x, lead: { n: x.lead.n - introAudio } } : x;
      const audio = soundBlocks(M, a, soundRun, true, true);
      const lead = x.lead?.n || 0;
      if (resume && await resume.begin(lead + x.n)) {
        if (introAudio) await reusePictures(musicStream('intro', introAudio), introAudio, '片头');
        await reusePictures(audio, lead + x.n - introAudio, desc);
        pageIndex += x.steps.length;
        await resume.finish();
        input.dispose();
        input = null;
        continue;
      }
      const y = 560 - x.h / 2;
      let nextStep = 0,
        plate,
        turn = null;
      let f = 0,
        paintedTime = NaN,
        seen = false;
      const blend = lead ? Math.min(15, Math.floor(x.steps[0].clip.n / 3)) : 0;
      let outgoing = null,
        runFrame = 0;
      try {
        if (lead) {
          const scene = titleScene(x.lead, frames ? copySheet(screen) : null);
          if (introAudio) {
            const intro = musicStream('intro', introAudio);
            try {
              for (let i = 0; i < introAudio; i++) {
                checkStop();
                paintTitle(ctx, scene, i);
                await emitFrame(intro, i, '片头', i === 0);
              }
            } finally {
              await intro.return();
            }
          }
          for (let i = introAudio; i < lead - (x.lead.show || 0); i++) {
            checkStop();
            desc = i < x.lead.intro ? '片头' : '章节 ' + chapterNames[chapterOf(x.r)];
            paintTitle(ctx, scene, i);
            await emitFrame(audio, runFrame++, desc, i === 0 || i === x.lead.intro);
          }
          if (x.lead.show) {
            const before = copySheet(screen);
            const fade = showFade(x.lead.show);
            let i = 0;
            for await (const sample of showSamples(M, x.lead.show, shows.get(x.r))) {
              checkStop();
              drawShow(ctx, sample);
              if (i < fade) {
                ctx.save();
                ctx.globalAlpha = 1 - easeTitle((i + 1) / fade);
                ctx.drawImage(before, 0, 0);
                ctx.restore();
              }
              await emitFrame(audio, runFrame++, 'B' + x.r + ' · 曲前演出', i === 0);
              i++;
            }
            if (i !== x.lead.show) throw Error('演出视频帧数不足');
          }
          outgoing = copySheet(screen);
        }
        for await (const sample of movieSamples(sink, times())) {
          try {
            checkStop();
            if (x.steps[nextStep]?.offset === f) {
              const { clip } = x.steps[nextStep++];
              active = clip;
              const previous = list[pageIndex - 1];
              pageIndex++;
              if (previous?.r === clip.r)
                turn = {
                  old: copySheet(screen),
                  start: f,
                  length: turnLength(clip.n),
                  both: !joins(previous, clip),
                };
              plate = render(clip.r, clip.j);
              desc = 'B' + clip.r + '　·　第 ' + pageIndex + ' / ' + list.length + ' 段';
              info.textContent = desc;
            }
            // Restore the incoming layout under each moving fold and once on completion.
            if (!f || turn || outgoing) {
              ctx.fillStyle = 'black';
              ctx.fillRect(0, 0, 1920, 1080);
              ctx.drawImage(plate, 0, 0);
              paintedTime = NaN;
            }
            if (sample) {
              // 60 fps often requests the same decoded frame several times.
              // Keep only its timestamp. The progress strip is outside the
              // aperture and a turn or lead-in resets the canvas above.
              if (paintedTime !== sample.timestamp || !Number.isFinite(sample.timestamp))
                paintFootage(ctx, sample, x.h);
              paintedTime = sample.timestamp;
              seen = true;
            } else if (!seen) throw Error('起点没有视频画面，请稍微后移。');
          } finally {
            sample?.close();
          }
          const pageStep = x.steps[nextStep - 1];
          const barY = y + x.h + 14;
          ctx.drawImage(plate, 48, barY, 1144, 22, 48, barY, 1144, 22);
          pageProgress(ctx, x.h, (f - pageStep.offset) / (pageStep.clip.n - 1));
          if (turn) {
            const t = (f - turn.start + 1) / turn.length;
            if (t >= 1) turn = null;
            else drawTurn(ctx, turn.old, tracks[x.r - 1], t, turn.both);
          }
          if (outgoing) {
            if (f >= blend) outgoing = null;
            else {
              ctx.save();
              ctx.globalAlpha = 1 - easeTitle((f + 1) / blend);
              ctx.drawImage(outgoing, 0, 0);
              ctx.restore();
            }
          }
          await emitFrame(audio, runFrame++, desc, f === 0);
          f++;
        }
      } finally {
        await audio.return();
      }
      if (f !== x.n) throw Error('原视频帧数不足，请检查选段。');
      await resume?.finish();
      input.dispose();
      input = null;
    }
    active = null;
    checkStop();
    if (tail) {
      step = '合成片尾';
      const cached = resume && await resume.begin(tail.n);
      const scene = cached ? null : endingScene(tail, copySheet(screen));
      for (const { key, offset, n } of parts) {
        const audio = musicStream(key, n);
        if (cached) {
          await reusePictures(audio, n, '片尾');
          continue;
        }
        try {
          for (let i = 0; i < n; i++) {
            checkStop();
            paintEnding(ctx, scene, offset + i);
            await emitFrame(audio, i, key === 'replay' ? '回溯' : '片尾', i === 0);
          }
        } finally {
          await audio.return();
        }
      }
      await resume?.finish();
    }
    if (frames !== total) throw Error('导出帧数与时间轴不符，请检查选段。');
    step = '保存文件';
    info.textContent = '正在写入文件…';
    progress.value = total;
    pictures.close();
    sound.close();
    await jobRead(outputFile.finalize());
    checkStop();
    if (writer) {
      // A close commits the temporary file. It can no longer be cancelled.
      $('cancel').disabled = true;
      await writer.close();
      writer = null;
    } else download(new Blob([target.buffer], { type: 'video/mp4' }), name);
    if (slot) {
      await dropRecovery(slot.db).catch(() => {});
      slot.release();
      slot = null;
    }
    const result = '已导出 ' + (disk?.name || name) + '　·　' + clockText(total / FPS);
    $('status').textContent = result;
    if (excerpt) return '已导出 · ' + clockText(total / FPS);
    msg(result);
  } catch (e) {
    jobWrites?.abort();
    // The disk can queue abort behind a write, and the muxer can queue
    // cancellation behind a codec. Start both cleanups independently. Wait
    // on ordinary errors, but let Cancel release the UI even mid-cleanup.
    // No path here commits the temporary file, even if a close failed.
    const cleanup = [];
    if (resume) cleanup.push(resume.cancel());
    if (writer) cleanup.push(writer.abort());
    if (outputFile?.state === 'started') cleanup.push(outputFile.cancel());
    if (cleanup.length) {
      $('cancel').disabled = false;
      const discarded = Promise.allSettled(cleanup);
      if (!abort) await jobRead(discarded).catch(() => {});
    }
    const saved = resume?.saved || slot?.frames;
    const retained = saved ? '已保留 ' + clockText(saved / FPS) + '，可继续导出。' : '';
    if (abort) {
      $('status').textContent = '已取消导出。' + retained;
      if (excerpt) return '已取消导出。';
      msg($('status').textContent);
      return;
    }
    console.error(step, e);
    const error =
      (active ? 'B' + active.r + ' 第 ' + (active.j + 1) + ' 页 · ' : '') +
      (e.name === 'QuotaExceededError'
        ? '保存空间不足，请释放空间或更换保存位置。'
        : e.name === 'Error' && /[一-龥]/.test(e.message)
          ? e.message
          : step + '失败，请检查素材或选择其他保存位置。');
    if (excerpt) return error;
    if (active) go(active.r, active.j);
    $('rangeTabs').hidden = $('songRangeBox').hidden = $('untrimmed').hidden = true;
    $('status').textContent = error;
    if (job.open) job.close();
    if (!$('exports').open) $('exports').showModal();
    $('scope').textContent = error;
    $('makeMovie').textContent = '返回编辑';
    $('makeMovie').onclick = () => $('exports').close();
    $('expNote').hidden = false;
    $('resumeRow').hidden = true;
    $('expNote').textContent = retained || '也可查看「帮助 → 备用合成器」。';
  } finally {
    if (slot) {
      // Queue cleanup before releasing the lock. Do not wait for a hung disk
      // on cancellation. Later transactions are ordered after this trim.
      void discardStaging(slot.db).catch(() => {});
      slot.release();
    }
    jobWrites = null;
    for (const extra of extraInputs) extra.dispose();
    input?.dispose();
    $('cancel').disabled = false;
    $('cancel').textContent = oldCancel;
    busy = false;
    if (job.open) job.close();
    title.textContent = old;
    sync();
  }
}
