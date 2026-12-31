'use strict';

// One private export slot per editor path. Keep large video data out of the
// draft store, JSON backups and other tabs' active exports.
const recoveryPath = location.pathname;
let recoveryUI = 0;
function canRecoverMovie() {
  try {
    return !!(navigator.locks && crypto.subtle && window.indexedDB && window.Mediabunny?.NullTarget);
  } catch {
    return false;
  }
}
function openRecoveryDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('b50-video', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('video');
    request.onsuccess = () => resolve(request.result);
    request.onerror = request.onblocked = () => {
      request.onsuccess = () => request.result.close();
      reject(Error('无法打开导出缓存'));
    };
  });
}
function recoveryStore(db, write, action) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('video', write ? 'readwrite' : 'readonly');
    let request;
    tx.oncomplete = () => resolve(request?.result);
    tx.onabort = () => reject(tx.error || Error('缓存写入中断'));
    try {
      request = action(tx.objectStore('video'));
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}
const progressKey = [recoveryPath, -1], posterKey = [recoveryPath, -2];
const recoveryRange = (from = -2) =>
  IDBKeyRange.bound([recoveryPath, from], [recoveryPath, []]);
function readRecovery(db, key) {
  return recoveryStore(db, false, (store) => store.get(key));
}
function dropRecovery(db, from) {
  return recoveryStore(db, true, (store) => store.delete(recoveryRange(from)));
}
// A cancelled transaction can still commit. Read the durable boundary inside
// the same transaction as the trim, never infer it from the last UI update.
function discardStaging(db) {
  return recoveryStore(db, true, (store) => {
    const request = store.get(progressKey);
    request.onsuccess = () => store.delete(recoveryRange(request.result?.chunks ?? 0));
  });
}

// The lock is held until the movie's finally block, including disk commit.
// Cancel while opening the DB also releases a late connection.
function lockRecovery() {
  return new Promise((resolve, reject) => {
    navigator.locks.request('b50-video:' + recoveryPath, { ifAvailable: true }, async (lock) => {
      if (!lock) return resolve(null);
      const db = await openRecoveryDB();
      await new Promise((release) => resolve({ db, release: () => { db.close(); release(); } }));
    }).catch(reject);
  });
}

async function videoDigest(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
}
function digestText(text) {
  return videoDigest(new TextEncoder().encode(text));
}
async function projectFingerprint(list, total) {
  const { rank, pg, marks, ...data } = projectData();
  // Editing the current page number or a review flag does not change any frame.
  // Object field order may change when a saved project is decoded.
  const json = JSON.stringify(
    [$('buildId').value, total, data, list.map((x) => [x.r, x.j, x.n, x.lead])],
    (_, v) => v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v,
  );
  return digestText(json);
}
async function mediaFingerprint(list) {
  // Hash in bounded blocks. File names, sizes and modification dates alone
  // cannot detect a new video exported over an older one with the same name.
  const digests = new Map(), keys = [];
  for (const x of list) {
    for (const file of [x.file, x.lead?.show ? showFiles.get(tracks[x.r - 1]) : null]) {
      if (!file) continue;
      if (!digests.has(file)) {
        const blocks = [];
        const size = 8 * 1024 * 1024;
        for (let offset = 0; offset < file.size; offset += size) {
          checkStop();
          $('jobInfo').textContent = '核对 B' + x.r + ' 的素材…';
          const buffer = await jobRead(file.slice(offset, offset + size).arrayBuffer());
          blocks.push(await jobRead(videoDigest(buffer)));
        }
        digests.set(file, blocks.join(''));
      }
      keys.push(digests.get(file));
    }
  }
  // Music is always read again. Cue timing is part of the project fingerprint.
  return digestText(JSON.stringify(keys));
}

function resetRecoveryUI(mode) {
  const revision = ++recoveryUI;
  $('resumeRow').hidden = $('resumeOption').hidden = $('clearResume').hidden = true;
  $('resumeState').textContent = '';
  $('resumeOn').onchange = null;
  if (mode !== 'allClips' || !canRecoverMovie()) return null;
  // Clearing must still be possible with disconnected or missing media.
  const header = openRecoveryDB().then(async (db) => {
    try {
      const saved = await readRecovery(db, progressKey);
      if (saved) return saved;
      // Closing the tab during the very first run can leave packets without
      // a checkpoint. Let the user reclaim them even without the source files.
      const pending = await recoveryStore(db, false, (store) => store.count(recoveryRange(0)));
      return pending ? { frames: 0 } : null;
    } finally {
      db.close();
    }
  }).catch(() => null);
  const current = () => revision === recoveryUI && !busy && $('exports').open;
  header.then((saved) => {
    if (!saved || !current()) return;
    $('clearResume').hidden = $('resumeRow').hidden = false;
    $('resumeState').textContent = saved.frames ? '上次已存 ' + clockText(saved.frames / FPS) : '有未完成的缓存';
  });
  return { header, current };
}
async function showRecoveryOption(ui, list, total) {
  if (!ui) return;
  $('resumeOption').hidden = $('resumeRow').hidden = false;
  const saved = await ui.header;
  if (!saved?.frames || !ui.current()) return;
  try {
    const match = saved.signature === await projectFingerprint(list, total);
    if (!ui.current()) return;
    if (!match) {
      $('resumeState').textContent = '新导出将替换上次进度';
      return;
    }
    const update = () => {
      $('makeMovie').textContent = $('resumeOn').checked ? '继续导出 MP4' : '导出 MP4';
    };
    $('resumeOn').onchange = update;
    update();
  } catch {
    // Ordinary export remains available without a fingerprint.
  }
}

$('clearResume').onclick = async () => {
  if (busy || !confirm('清除上次导出进度？工程和成片会保留。')) return;
  const id = recoveryUI;
  let slot;
  try {
    slot = await lockRecovery();
    if (!slot) throw Error('正在使用');
    await dropRecovery(slot.db);
    if (id === recoveryUI && !busy && $('exports').open) planUI();
  } catch {
    if (id === recoveryUI) $('resumeState').textContent = '暂时无法清除';
  } finally {
    slot?.release();
  }
};

async function prepareRecovery(list, total) {
  if (!canRecoverMovie()) return null;
  let slot;
  try {
    slot = await jobRead(lockRecovery(), (late) => late?.release());
    if (!slot) return null;
    const { db } = slot;
    const signature = await jobRead(projectFingerprint(list, total));
    const media = await mediaFingerprint(list);
    checkStop();
    const saved = await jobRead(readRecovery(db, progressKey));
    const matches = saved && signature === saved.signature && saved.media === media &&
      saved.frames > 0 && saved.frames <= total && Number.isSafeInteger(saved.chunks) &&
      saved.chunks > 0 && saved.chunks <= total;
    // Incomplete chunks were never advertised in the last atomic checkpoint.
    await jobRead(dropRecovery(db, matches ? saved.chunks : undefined));
    return {
      ...slot, signature, media,
      frames: matches ? saved.frames : 0,
      chunks: matches ? saved.chunks : 0,
      config: matches ? saved.config : null,
      changed: !!saved && !matches,
    };
  } catch (error) {
    slot?.release();
    if (abort) throw error;
    return null;
  }
}
