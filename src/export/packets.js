'use strict';

// The MP4 has one AAC encoder for its entire lifetime. Only H.264 pictures
// are cached. Each continuous run starts with a keyframe and is flushed before
// publishing its checkpoint, including the outgoing image for the next fold.
function sameAvcConfig(a, b) {
  if (!a || !b || a.codec !== b.codec || a.codedWidth !== b.codedWidth ||
      a.codedHeight !== b.codedHeight) return false;
  const left = new Uint8Array(a.description), right = new Uint8Array(b.description);
  return left.length === right.length && left.every((v, i) => v === right[i]);
}
function snapshotScreen(screen) {
  return new Promise((resolve, reject) =>
    screen.toBlob((blob) => blob ? resolve(blob) : reject(Error('无法暂存转场画面')), 'image/png'),
  );
}

class RecoverablePictures {
  constructor(M, ctx, slot) {
    this.M = M;
    this.ctx = ctx;
    this.slot = slot;
    this.track = new M.EncodedVideoPacketSource('avc');
    this.readIndex = 0;
    this.writeIndex = slot.chunks;
    this.saved = slot.frames;
    this.config = slot.config;
    this.position = 0;
    this.queue = [];
    this.batch = [];
  }
  async begin(n) {
    this.start = this.position;
    this.n = n;
    this.seen = new Uint8Array(n);
    this.cached = this.start < this.slot.frames;
    if (this.cached) {
      if (this.start + n > this.slot.frames) this.invalid();
      return true;
    }
    const M = this.M;
    // A video-only null output gives us the same encoder settings as a normal
    // export. Drain packets outside the callback to respect disk backpressure.
    const queue = this.queue;
    this.output = new M.Output({
      format: new M.Mp4OutputFormat({ fastStart: false }), target: new M.NullTarget(),
    });
    this.source = new M.CanvasSource(this.ctx.canvas, {
      codec: 'avc', bitrate: 10000000, keyFrameInterval: 2,
      onEncodedPacket(packet, meta) {
        queue.push({
          data: packet.data, type: packet.type, frame: Math.round(packet.timestamp * FPS),
          config: meta?.decoderConfig,
        });
      },
    });
    this.output.addVideoTrack(this.source, { frameRate: FPS });
    await jobRead(this.output.start());
    return false;
  }
  invalid() {
    throw Error('导出进度不完整，请清除进度后重新导出。');
  }
  async store(action) {
    if (this.failed) return;
    try {
      await jobRead(recoveryStore(this.slot.db, true, action));
    } catch (error) {
      if (abort) throw error;
      // Running out of cache space must not lose an otherwise good export.
      this.failed = true;
    }
  }
  async flushBatch() {
    if (!this.batch.length) return;
    const batch = this.batch;
    this.batch = [];
    await this.store((store) => store.put(batch, [recoveryPath, this.writeIndex++]));
  }
  async send({ data, type, frame, config }) {
    const local = this.position - this.start;
    if (!Number.isInteger(frame) || frame < 0 || frame >= this.n || this.seen[frame] ||
        !(data instanceof Uint8Array) || !data.length || (!local && (frame || type !== 'key')))
      this.invalid();
    this.seen[frame] = 1;
    if (config) {
      if (this.config && !sameAvcConfig(this.config, config))
        throw Error('视频编码参数变了，请关闭续导后重新导出。');
      this.config ??= config;
    }
    if (!this.config) this.invalid();
    const packet = new this.M.EncodedPacket(data, type, (this.start + frame) / FPS, 1 / FPS);
    await jobRead(this.track.add(packet, local ? undefined : { decoderConfig: this.config }));
    this.position++;
    if (!this.cached && !this.failed) {
      this.batch.push({ data, type, frame });
      if (this.batch.length >= 120) await this.flushBatch();
    }
  }
  async drain() {
    while (this.queue.length) await this.send(this.queue.shift());
  }
  async add(frame, keyFrame) {
    if (this.cached) {
      if (!this.queue.length) {
        if (this.readIndex >= this.slot.chunks) this.invalid();
        const batch = await jobRead(readRecovery(this.slot.db, [recoveryPath, this.readIndex++]));
        if (!Array.isArray(batch) || !batch.length || batch.length > 120) this.invalid();
        this.queue = batch;
      }
      await this.send(this.queue.shift());
      return;
    }
    await jobRead(this.source.add((frame - this.start) / FPS, 1 / FPS, { keyFrame }));
    await this.drain();
  }
  async finish() {
    if (!this.cached) {
      this.source.close();
      await jobRead(this.output.finalize());
      this.output = this.source = null;
      await this.drain();
    }
    if (this.queue.length || this.position !== this.start + this.n) this.invalid();
    if (this.cached) {
      if (this.position === this.slot.frames) {
        if (this.readIndex !== this.slot.chunks) this.invalid();
        const blob = await jobRead(readRecovery(this.slot.db, posterKey));
        if (!(blob instanceof Blob)) this.invalid();
        const image = await jobRead(createImageBitmap(blob), (late) => late.close());
        try {
          if (image.width !== 1920 || image.height !== 1080) this.invalid();
          this.ctx.drawImage(image, 0, 0);
        } finally {
          image.close();
        }
      }
      return;
    }
    await this.flushBatch();
    if (this.failed) return;
    try {
      const poster = await jobRead(snapshotScreen(this.ctx.canvas));
      const { signature, media } = this.slot;
      await this.store((store) => {
        store.put(poster, posterKey);
        store.put({
          signature, media, frames: this.position, chunks: this.writeIndex, config: this.config,
        }, progressKey);
      });
      if (!this.failed) this.saved = this.position;
    } catch (error) {
      if (abort) throw error;
      this.failed = true;
    }
  }
  cancel() {
    if (this.output?.state === 'started') return this.output.cancel();
  }
}
