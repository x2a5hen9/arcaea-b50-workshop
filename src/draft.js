'use strict';
// Autosave each project independently of the downloaded backup.
const draftKey = location.pathname;
let draftConnection,
  draftTimer,
  draftRevision = 0,
  draftRetry = false,
  draftWarned = false;
// Start transactions synchronously while connected (including pagehide).
// A closed connection can throw before the browser dispatches its close event.
// Retry opening only before a transaction exists, never replay a failed write.
let draftDB;
function draftTransaction(write) {
  if (!draftConnection) return null;
  try {
    return draftConnection.transaction('drafts', write ? 'readwrite' : 'readonly');
  } catch (error) {
    if (error.name !== 'InvalidStateError') throw error;
    draftConnection = draftDB = null;
    return null;
  }
}
async function reconnectDraft(write) {
  if (!draftDB) {
    draftDB = new Promise((resolve, reject) => {
      const request = indexedDB.open('b50-workshop', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('drafts');
      request.onsuccess = () => {
        const db = request.result;
        draftConnection = db;
        db.onclose = db.onversionchange = () => {
          db.close();
          if (draftConnection === db) draftConnection = draftDB = null;
        };
        resolve(db);
      };
      request.onerror = request.onblocked = () => {
        request.onsuccess = () => request.result.close();
        reject(Error('无法访问本地工程'));
      };
    }).catch((error) => {
      draftDB = null;
      throw error;
    });
  }
  await draftDB;
  const tx = draftTransaction(write);
  if (!tx) throw Error('无法访问本地草稿');
  return tx;
}

async function accessDraft(action, data, key = draftKey) {
  if (key === draftKey) return shelf(action, action === 'put' ? currentDraft : null, data);
  const write = action !== 'get';
  const tx = draftTransaction(write) || (await reconnectDraft(write));
  return new Promise((resolve, reject) => {
    const store = tx.objectStore('drafts');
    const req = action === 'put' ? store.put(data, key) : store[action](key);
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
    if (action !== 'get') tx.commit?.();
  });
}
function cancelDraftTimer() {
  clearTimeout(draftTimer);
  draftTimer = null;
  draftRetry = false;
  draftRevision++;
}
function markDirty() {
  dirty = true;
  resetDownload();
  queueDraft();
}
function queueDraft() {
  cancelDraftTimer();
  draftTimer = setTimeout(flushDraft, 450);
}
let savingDraft;
function flushDraft() {
  if (!draftTimer && !draftRetry) return savingDraft;
  savingDraft = writeDraft();
  return savingDraft;
}
async function writeDraft() {
  cancelDraftTimer();
  const revision = draftRevision;
  try {
    await accessDraft('put', localDraftData());
    $('recent').hidden = false;
    if (revision === draftRevision) draftWarned = false;
  } catch {
    // Retry on Save or hide, never in a loop or after switching projects.
    if (revision !== draftRevision) return;
    draftRetry = true;
    if (!draftWarned) msg('草稿未保存，请手动保存工程。');
    draftWarned = true;
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) flushDraft();
});
window.addEventListener('beforeunload', flushDraft);
window.addEventListener('pagehide', flushDraft);
refreshShelf().catch(() => {});
