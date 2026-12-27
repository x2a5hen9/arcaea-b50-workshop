'use strict';
// A local copy of the last edit, independent of the downloaded project file.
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
  cancelDraftTimer();
  draftTimer = setTimeout(flushDraft, 450);
}
async function flushDraft() {
  if (!draftTimer && !draftRetry) return;
  cancelDraftTimer();
  const revision = draftRevision;
  try {
    await accessDraft('put', projectData());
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
accessDraft('get')
  .then((data) => {
    if (!data) return;
    $('restoreDraft').textContent = '继续上次编辑 · B' + data.rank;
    $('draftRow').hidden = false;
  })
  .catch(() => {
    /* Warn only if the user attempts to save a draft. */
  });
$('restoreDraft').onclick = async () => {
  try {
    const revision = ++importRevision;
    const data = await accessDraft('get');
    if (document.body.classList.contains('home')) await openProject(data, true, revision);
  } catch {
    msg('无法恢复草稿，请打开保存的工程。');
  }
};
$('discardDraft').onclick = async () => {
  if (!confirm('删除本机草稿？已下载的工程不受影响。')) return;
  try {
    await accessDraft('delete');
    $('draftRow').hidden = true;
  } catch {
    msg('无法删除草稿。');
  }
};
