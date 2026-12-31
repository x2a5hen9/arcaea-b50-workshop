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
    rank: Number.isInteger(data.rank) && data.rank >= 1 && data.rank <= 50 ? data.rank : 50,
    when: Date.now(),
    count: data.tracks.filter((t) => t.pages.some(positioned)).length,
  };
}
function validDraftStats(row) {
  return (
    Number.isInteger(row.rank) && row.rank >= 1 && row.rank <= 50 &&
    Number.isInteger(row.count) && row.count >= 0 && row.count <= 50 &&
    Number.isFinite(row.when) && row.when >= 0 && row.when <= 8640000000000000
  );
}
// A damaged body must not block other drafts or be deleted during repair.
function recoverDraftEntry(data, id) {
  if (
    data?.format !== 'b50-overlay-v1' ||
    !Array.isArray(data.tracks) ||
    data.tracks.length !== 50 ||
    !data.tracks.every((t) =>
      Array.isArray(t?.pages) && t.pages.length >= 1 && t.pages.length <= 20 &&
      t.pages.every((p) => typeof p?.text === 'string'),
    )
  )
    return null;
  const name = id === 'legacy' ? '上次编辑' : '找回的工程';
  try {
    const entry = entryFor(data, id, id === 'legacy' ? name : projectLabel(data) || name);
    entry.when = 0;
    return entry;
  } catch {
    return null;
  }
}
async function shelf(action, id = currentDraft, value) {
  const indexKey = 'recent:' + draftKey;
  const latestKey = ['latest', draftKey];
  const fileKey = (key) => (key === 'legacy' ? draftKey : ['project', draftKey, key]);
  const write = action !== 'get';
  const tx = draftTransaction(write) || (await reconnectDraft(write));
  return new Promise((resolve, reject) => {
    const store = tx.objectStore('drafts');
    let result;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error || Error('本地工程未保存'));
    // Unloading pages cannot rely on get().onsuccess. Queue the snapshot and
    // its own index row synchronously, without overwriting other tabs' rows.
    if (action === 'put') {
      try {
        const entry = entryFor(value, id);
        try {
          store.put(value, fileKey(id));
        } catch (error) {
          if (!value.localCues || error.name !== 'DataCloneError') throw error;
          const { localCues, ...plain } = value;
          store.put(plain, fileKey(id));
        }
        store.put(entry, ['edit', draftKey, id]);
        // Commit order determines Continue, even with a coarse or adjusted clock.
        store.put(id, latestKey);
        tx.commit?.();
      } catch (error) {
        tx.abort();
        reject(error);
      }
      return;
    }

    // Merge only metadata. One pending row per project, compacted atomically
    // with list/rename/copy/visit/delete. Old names and v0.8 records survive.
    const range = IDBKeyRange.bound(['edit', draftKey], ['edit', draftKey, []]);
    const edits = store.getAll(range);
    const editKeys = store.getAllKeys(range);
    const latest = store.get(latestKey);
    function validEdits(ids) {
      return edits.result.filter((row, i) =>
        typeof row?.id === 'string' &&
        typeof row.name === 'string' &&
        editKeys.result[i].length === 3 &&
        editKeys.result[i][2] === row.id &&
        (ids ? ids.has(row.id) : validDraftStats(row)),
      );
    }
    function change(index, updates = validEdits()) {
      if (updates.length) {
        const names = new Map(index.rows.map((row) => [row.id, row.name]));
        const ids = new Set(updates.map((row) => row.id));
        for (const row of updates) row.name = names.get(row.id) || row.name;
        updates.sort((a, b) => {
          if (a.id === latest.result) return -1;
          if (b.id === latest.result) return 1;
          return b.when - a.when;
        });
        index.rows = updates.concat(index.rows.filter((row) => !ids.has(row.id)));
        index.last = updates[0].id;
      }
      if (write && edits.result.length) {
        store.delete(range);
        store.delete(latestKey);
        if (action === 'list') store.put(index, indexKey);
      }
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
      if (!row) {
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
      const raw = e.target.result;
      const rows = Array.isArray(raw?.rows) ? raw.rows : [];
      const index = { rows, last: raw?.last || null };
      if (action !== 'list' && raw) return change(index);

      // Scan keys, not project images. Only read unindexed bodies, one at a
      // time. A v0.8 draft lives directly under the path, never under an ID.
      const keys = IDBKeyRange.bound(['project', draftKey], ['project', draftKey, []]);
      const legacy = store.count(draftKey);
      store.getAllKeys(keys).onsuccess = (event) => {
        const ids = new Set();
        if (legacy.result) ids.add('legacy');
        for (const key of event.target.result)
          if (key.length === 3 && typeof key[2] === 'string' && key[2] !== 'legacy') ids.add(key[2]);
        const missing = new Set(ids);
        index.rows = rows.filter((row) => typeof row?.name === 'string' && missing.delete(row.id));
        if (!ids.has(index.last)) index.last = null;
        const updates = validEdits(ids);
        for (const row of updates) missing.delete(row.id);
        // A malformed timestamp can break both sorting and date formatting.
        // Rebuild only damaged summaries. Keep custom names and edit order.
        const damaged = new Map();
        for (const row of [...index.rows, ...updates]) {
          if (validDraftStats(row)) continue;
          missing.add(row.id);
          if (!damaged.has(row.id)) damaged.set(row.id, []);
          damaged.get(row.id).push(row);
        }
        const pending = missing.values();
        let repaired = index.rows.length !== rows.length || index.last !== raw?.last;
        function recover() {
          const { value: id, done } = pending.next();
          if (done) {
            if (repaired && write && !edits.result.length && (raw || index.rows.length))
              store.put(index, indexKey);
            return change(index, updates);
          }
          store.get(fileKey(id)).onsuccess = (body) => {
            const entry = recoverDraftEntry(body.target.result, id);
            if (damaged.has(id)) {
              for (const row of damaged.get(id)) {
                row.rank = entry?.rank ?? 50;
                row.count = entry?.count ?? 0;
                row.when = 0;
              }
              repaired = true;
            } else if (entry) {
              index.rows.push(entry);
              if (!raw && id === 'legacy') index.last = id;
              repaired = true;
            }
            recover();
          };
        }
        recover();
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
