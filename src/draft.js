'use strict';
// Autosave each project independently of the downloaded backup.
const draftKey = location.pathname;
let draftConnection,
  draftTimer,
  draftRevision = 0,
  draftRetry = false,
  draftWarned = false;
const draftDB = new Promise((resolve) => {
  const request = indexedDB.open('b50-workshop', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('drafts');
  request.onsuccess = () => {
    draftConnection = request.result;
    resolve(draftConnection);
  };
  request.onerror = request.onblocked = () => resolve(null);
}).catch(() => null);

async function accessDraft(action, data, key = draftKey) {
  if (key === draftKey) return shelf(action, action === 'put' ? currentDraft : null, data);
  const db = draftConnection || (await draftDB);
  if (!db) throw Error('无法访问本地草稿');
  return new Promise((resolve, reject) => {
    const tx = db.transaction('drafts', action === 'get' ? 'readonly' : 'readwrite');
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
