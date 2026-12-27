'use strict';
// Only the last directory is remembered, scoped to this copy of the editor.
// Never export permission handles, folder paths or file lists with the project.
const folderKey = 'video-folder:' + draftKey;
let activeFolder = null,
  pendingFolder = null,
  folderRevision = 0;
function resetFolderRequest() {
  folderRevision++;
  pendingFolder = null;
  $('reconnect').hidden = true;
}
async function boardIdentity() {
  // Use the original card order. Correcting a title must not break the link.
  const order = atlas
    ? readFeatures(atlas).map((o) => [o.difficulty, o.title])
    : tracks.map((t) => [t.meta.difficulty, t.meta.name]);
  const bytes = new TextEncoder().encode(JSON.stringify(order));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).join('.');
}
async function rememberFolder(handle) {
  activeFolder = null;
  const rev = folderRevision;
  try {
    if (!handle) return await accessDraft('delete', null, folderKey);
    const board = await boardIdentity();
    if (rev === folderRevision) {
      activeFolder = { board, keys: [...rankedFiles] };
      await accessDraft('put', { handle, board }, folderKey);
    }
  } catch {
    if (handle && rev === folderRevision) {
      await accessDraft('delete', null, folderKey).catch(() => {});
      msg('已载入视频，重开时请重新选择文件夹。');
    }
  }
}
async function scanFolder(dir, rev, path = dir.name, files = []) {
  for await (const entry of dir.values()) {
    if (rev !== folderRevision) break;
    const relative = path + '/' + entry.name;
    if (entry.kind === 'directory') await scanFolder(entry, rev, relative, files);
    else if (isVideo(entry)) {
      const file = await entry.getFile();
      Object.defineProperty(file, 'webkitRelativePath', { value: relative });
      files.push(file);
    }
  }
  return files;
}
function folderHint(text) {
  if ($('library').open) $('libNote').textContent = text;
  else $('status').textContent = text;
}
async function useFolder(handle, rev) {
  const files = await scanFolder(handle, rev);
  if (rev !== folderRevision || busy || pendingCorrection() || loading.has('video')) return;
  await ingest(files, true, handle);
}
async function restoreFolder() {
  const rev = folderRevision;
  if (libraryPool.size) {
    // Reopening the same project in this tab can reuse its numbered files.
    // Changing boards still allows only explicit title matches.
    const active = activeFolder;
    if (active && active.board === (await boardIdentity()) && rev === folderRevision) {
      for (const key of active.keys) rankedFiles.add(key);
    }
    if (rev === folderRevision) await reuseVideos();
    return;
  }
  await reuseVideos();
  if (!window.showDirectoryPicker || rev !== folderRevision) return;
  try {
    const saved = await accessDraft('get', null, folderKey);
    if (!saved || rev !== folderRevision || saved.board !== (await boardIdentity())) return;
    const permission = await saved.handle.queryPermission({ mode: 'read' });
    if (rev !== folderRevision || libraryPool.size || busy) return;
    if (permission === 'granted') return await useFolder(saved.handle, rev);
    if (permission === 'prompt') {
      pendingFolder = saved.handle;
      $('reconnect').hidden = false;
      $('clearPool').disabled = false;
      folderHint('在素材库点「重新连接」即可载入视频。');
    } else folderHint('请在素材库重新选择视频文件夹。');
  } catch {
    if (rev === folderRevision) folderHint('请在素材库重新选择视频文件夹。');
  }
}
$('chooseFolder').onclick = async () => {
  if (busy || keepCorrection()) return;
  if (!window.showDirectoryPicker) return $('folder').click();
  const rev = ++folderRevision;
  let handle;
  try {
    handle = await window.showDirectoryPicker({ id: 'b50-videos', mode: 'read' });
    if (rev === folderRevision) await useFolder(handle, rev);
  } catch (err) {
    if (rev !== folderRevision || err.name === 'AbortError') return;
    if (!handle) $('folder').click();
    else folderHint('无法读取文件夹，请重新选择。');
  }
};
$('reconnect').onclick = async () => {
  if (busy || !pendingFolder || keepCorrection()) return;
  const rev = ++folderRevision,
    handle = pendingFolder;
  try {
    const permission = await handle.requestPermission({ mode: 'read' });
    if (rev !== folderRevision) return;
    if (permission === 'granted') return await useFolder(handle, rev);
    folderHint('未获授权，可重新选择文件夹。');
  } catch {
    if (rev === folderRevision) folderHint('请重新选择视频文件夹。');
  }
};
