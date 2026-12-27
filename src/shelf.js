'use strict';
// Keep small index records separate from full board images. Each mutation changes
// both in one IndexedDB transaction; no project identity goes into shared JSON.
function newDraftId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
}
let currentDraft = newDraftId();
function switchDraft(id) {
  if (draftTimer) void flushDraft();
  cancelDraftTimer();
  currentDraft = id || newDraftId();
  draftWarned = false;
}
function projectLabel(data) {
  const name = data.player?.trim() || data.tracks?.[0]?.meta?.name || 'B50';
  return [name, data.replay?.stamp?.date?.slice(0, 10)].filter(Boolean).join(' · ').slice(0, 60);
}
function entryFor(data, id, name) {
  return {
    id,
    name: name || projectLabel(data),
    rank: data.rank || 50,
    when: Date.now(),
    count: data.tracks.filter((t) => t.pages.some(positioned)).length,
  };
}
async function shelf(action, id = currentDraft, value) {
  const db = draftConnection || (await draftDB);
  if (!db) throw Error('无法访问本地工程');
  const indexKey = 'recent:' + draftKey;
  const fileKey = (key) => (key === 'legacy' ? draftKey : ['project', draftKey, key]);
  const write = action !== 'list' && action !== 'get';
  return new Promise((resolve, reject) => {
    const tx = db.transaction('drafts', write ? 'readwrite' : 'readonly');
    const store = tx.objectStore('drafts');
    let result;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error || Error('本地工程未保存'));
    function change(index) {
      const { rows } = index;
      const key = id || index.last;
      const row = rows.find((x) => x.id === key);
      if (action === 'list') {
        result = index;
        return;
      }
      if (action === 'get') {
        if (row)
          store.get(fileKey(key)).onsuccess = (e) => {
            result = e.target.result;
          };
        return;
      }
      if (action === 'put') {
        const entry = entryFor(value, key, row?.name);
        index.rows = [entry, ...rows.filter((x) => x.id !== key)];
        index.last = key;
        try {
          store.put(value, fileKey(key));
        } catch (error) {
          // Browsers without persistent file handles must still save all edits.
          if (!value.localCues || error.name !== 'DataCloneError') throw error;
          const { localCues, ...plain } = value;
          store.put(plain, fileKey(key));
        }
      } else if (!row) {
        tx.abort();
        return;
      } else if (action === 'copy') {
        store.get(fileKey(key)).onsuccess = (e) => {
          const data = e.target.result;
          if (!data) {
            tx.abort();
            return;
          }
          const copy = entryFor(data, newDraftId(), row.name.slice(0, 54) + ' · 副本');
          rows.unshift(copy);
          store.add(data, fileKey(copy.id));
          store.put(index, indexKey);
        };
        return;
      } else if (action === 'delete') {
        index.rows = rows.filter((x) => x !== row);
        if (index.last === key) index.last = null;
        store.delete(fileKey(key));
      } else if (action === 'name') {
        row.name = value;
      } else if (action === 'visit') {
        index.rows = [row, ...rows.filter((x) => x !== row)];
        index.last = key;
        row.when = Date.now();
      } else {
        tx.abort();
        return;
      }
      store.put(index, indexKey);
    }
    store.get(indexKey).onsuccess = (e) => {
      if (e.target.result) return change(e.target.result);
      // v0.8 stored a single project directly under the path. Leave its data
      // in place, and index it lazily alongside the first new project.
      store.get(draftKey).onsuccess = (old) => {
        const data = old.target.result;
        const original = data?.tracks ? entryFor(data, 'legacy', '上次编辑') : null;
        if (original) original.when = 0;
        change({ rows: original ? [original] : [], last: original?.id || null });
      };
    };
  });
}

let resumeId = null;
async function refreshShelf() {
  const { rows, last } = await shelf('list');
  const active = rows.find((x) => x.id === last);
  resumeId = active?.id;
  $('recent').hidden = !rows.length;
  $('draftRow').hidden = !active;
  if (active) $('restoreDraft').textContent = '继续上次编辑 · B' + active.rank;
  const list = $('recentRows');
  list.replaceChildren();
  if (!rows.length) {
    if ($('recentDialog').open) $('recentDialog').close();
    return;
  }
  for (const row of rows) {
    const line = document.createElement('div');
    line.className = 'row recentLine';
    const current = currentDraft === row.id;
    const button = (text, click) => {
      const b = document.createElement('button');
      b.className = 'plain slim';
      b.textContent = text;
      b.onclick = () => shelfTask(click);
      line.append(b);
      return b;
    };
    const open = button('', () => resumeProject(row.id));
    open.classList.add('openRecent');
    open.disabled = current;
    const title = document.createElement('span');
    title.textContent = row.name;
    const meta = document.createElement('small');
    const date = row.when
      ? new Date(row.when).toLocaleString('zh-CN', {
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '';
    meta.textContent = [current ? '编辑中' : '', date, row.count + ' 首已选段', 'B' + row.rank]
      .filter(Boolean)
      .join('　');
    open.append(title, meta);
    button('改名', async () => {
      const name = prompt('工程名称', row.name)?.trim().slice(0, 60);
      if (name) await shelf('name', row.id, name);
    });
    button('复制', () => shelf('copy', row.id));
    if (!current) button('删除', () => removeRecent(row));
    list.append(line);
  }
}
async function removeRecent(row) {
  if (
    row.id === currentDraft ||
    !confirm('删除本机工程「' + row.name + '」？已下载的文件不受影响。')
  )
    return;
  await shelf('delete', row.id);
}
let shelfPending = false;
async function shelfTask(action) {
  if (shelfPending || busy) return;
  shelfPending = true;
  const dialog = $('recentDialog');
  $('recentNotice').textContent = '';
  $('recentRows').inert = true;
  try {
    await action();
    await refreshShelf();
  } catch {
    const text = '无法操作本地工程，请检查浏览器存储空间或打开备份。';
    if (dialog.open) $('recentNotice').textContent = text;
    else msg(text);
  } finally {
    shelfPending = false;
    $('recentRows').inert = false;
  }
}
async function resumeProject(id) {
  if (!id || id === currentDraft) return;
  const revision = ++importRevision;
  await flushDraft();
  if (draftRetry) throw Error('草稿未保存');
  const data = await shelf('get', id);
  if (!data) throw Error('工程不存在');
  await openProject(data, true, revision, id);
  if (currentDraft !== id) return;
  $('recentDialog').close();
  await shelf('visit', id);
}
$('recentDialog').addEventListener('cancel', () => {
  if (shelfPending) importRevision++;
});
$('recent').onclick = () =>
  shelfTask(async () => {
    cancelPreview();
    video.pause();
    await flushDraft();
    if (draftRetry) throw Error('草稿未保存');
    $('recentDialog').showModal();
  });
$('restoreDraft').onclick = () => shelfTask(() => resumeProject(resumeId));
$('discardDraft').onclick = () =>
  shelfTask(async () => {
    const id = resumeId;
    const row = (await shelf('list')).rows.find((x) => x.id === id);
    if (row) await removeRecent(row);
  });
