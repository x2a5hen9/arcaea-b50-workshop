'use strict';
// Exclude every file with an ambiguous rank, independently of selection order.
function matchByRank(files, extension = /\.(mp4|m4v|mov|mkv|webm|avi)$/i) {
  const group = new Map(),
    dupes = new Set();
  let skipped = 0;
  for (const f of files) {
    const m = /^b(\d+)(?!\d)/i.exec(f.name);
    if (!m || +m[1] < 1 || +m[1] > 50 || !extension.test(f.name)) {
      skipped++;
      continue;
    }
    const r = Number(m[1]);
    if (group.has(r)) dupes.add(r);
    group.set(r, f);
  }

  for (const r of dupes) group.delete(r);
  return { group, dupes, skipped };
}

// Compare entire titles. Short names such as II must never match a substring.
function titleKey(name) {
  const key = String(name || '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
  const aliases = {
    多次元宇宙融合论: '多次元宇宙融合論',
    extradimensionalcosmicphenomenon: '多次元宇宙融合論',
    w4: 'ω4',
    misdeedlabontededieuetloriginedumal: '業善なる神とこの世の悪について',
  };
  return Object.hasOwn(aliases, key) ? aliases[key] : key;
}
function videoInfo(file) {
  const stem = file.name.normalize('NFKC').replace(/\.[^.]+$/, '');
  const rank = Number(/^b(\d+)(?!\d)/i.exec(stem)?.[1]) || 0;
  const labels = new Set();
  const stripped = stem
    .replace(/^b\d+/i, '')
    .replace(
      /(?:^|[\s【\[(（_-])(FTR|BYD|ETR|INS|PST|PRS|Future|Beyond|Eternal|Inscribed|Past|Present)(?:[\s_-]*\d{1,2}\+?)?(?=$|[\s_\]】)）-])/gi,
      (all, d) => {
        labels.add(diffCode(d));
        return ' ';
      },
    );
  const name = stripped
    .replace(/[【[(][^】\])]*(?:arcaea|谱面|譜面|chart view|手元)[^】\])]*[】\])]/gi, ' ')
    .replace(/^\s*arcaea\b/i, '')
    .replace(
      /(?:谱面|譜面|铺面)(?:确[认認]|確認|预览|預覽|展示)|手元|chart\s*(?:view|preview|confirmation)/gi,
      ' ',
    )
    .replace(/\s*\(\d+\)\s*$/, '')
    .replace(/(?:\s+|[-_])(?:p\d+|1080p|720p|4k|60fps)\s*$/i, '');
  return { file, rank, key: titleKey(name), labels: [...labels] };
}
function isVideo(f) {
  return /\.(mp4|m4v|mov|mkv|webm|avi)$/i.test(f.name);
}
function fileKey(f) {
  return JSON.stringify([f.webkitRelativePath || f.name, f.size, f.lastModified]);
}
// Individual file pickers omit directory information. Fall back only when the
// same name, size and modification time identify a unique compatible file.
function preferredFile(pool, saved) {
  if (pool.has(saved)) return pool.get(saved);
  let parts;
  try {
    parts = JSON.parse(saved);
  } catch {
    return;
  }
  if (!Array.isArray(parts) || parts.length !== 3 || typeof parts[0] !== 'string') return;
  const [path, size, modified] = parts,
    name = path.slice(path.lastIndexOf('/') + 1);
  let candidate;
  for (const file of pool.values()) {
    if (file.name !== name || file.size !== size || file.lastModified !== modified) continue;
    if (candidate || (path !== name && file.webkitRelativePath)) return;
    candidate = file;
  }
  return candidate;
}
function chartKey(m) {
  const key = titleKey(m.name);
  return key && m.difficulty ? key + '/' + m.difficulty : '';
}
// Default exports may be saved next to the originals. Ignore them only in
// automatic matching, never in the manual picker. Mirror 视频合成器.py.
const workshopMovie =
  /^(?:B[1-9]\d?-(?:第\d{1,2}页|选曲|B[1-9]\d?(?:-衔接)?)|B50-(?:逐曲分析|分表回溯|片尾|(?:试片|逐曲)-\d{8}-\d{6}-\d{6}))(?: ?\(\d+\))?\.mp4$/i;
function matchLibrary(tracks, files, ranked = new Set(files.map(fileKey)), pins = new Map()) {
  const videos = files.filter((file) => isVideo(file) && !workshopMovie.test(file.name)).map(videoInfo);
  const titles = new Set(tracks.map((t) => titleKey(t.meta.name)).filter(Boolean));
  const results = tracks.map(({ meta: m }, i) => {
    const r = i + 1,
      key = titleKey(m.name);
    const opts = videos.filter((v) => key && key === v.key);
    const numbered = videos.filter(
      (v) => v.rank === r && ranked.has(fileKey(v.file)) && (!v.key || !titles.has(v.key)),
    );
    // A rank on its own is valid for the current import only. Never bind a different known title.
    const candidates = [...opts, ...numbered];
    const options = candidates.map((v) => v.file);
    const result = (status, file = null) => ({ status, file, options });
    if (pins.has(r)) return pins.get(r) ? result('已指定', pins.get(r)) : result('已移除');
    const compatible = candidates.filter(
      (v) =>
        !v.labels.length ||
        (v.labels.length === 1 && (!m.difficulty || v.labels[0] === m.difficulty)),
    );
    if (!compatible.length)
      return result(options.length ? '难度不符' : !key ? '待认曲名' : '缺视频');
    const valid = compatible.filter((v) => !key || !v.key || key === v.key);
    if (!valid.length) return result('曲名不符');
    if (valid.length > 1) return result('重复视频');
    const v = valid[0];
    if (!m.difficulty && v.labels.length) return result('待核对难度');
    return result(
      v.key !== key || !key ? '按编号' : !v.labels.length ? '未标难度' : '已匹配',
      v.file,
    );
  });
  const counts = new Map();
  for (const x of results)
    if (x.file) {
      const k = fileKey(x.file),
        state = counts.get(k) || { total: 0, pins: 0 };
      state.total++;
      if (x.status === '已指定') state.pins++;
      counts.set(k, state);
    }
  for (const x of results)
    if (
      x.file &&
      counts.get(fileKey(x.file)).total > 1 &&
      (x.status !== '已指定' || counts.get(fileKey(x.file)).pins > 1)
    ) {
      x.file = null;
      x.status = '多曲同名';
    }
  return results;
}
