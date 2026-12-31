'use strict';
// File handles belong to local drafts only. A JSON import never grants access.
const fileLinks = new WeakMap(),
  pendingLinks = new WeakMap();
function cueSlots() {
  const slots = [];
  for (const [id, cue] of Object.entries(ending.cues)) {
    slots.push({ id, cue, label: cueLabels[id], file: musicFiles[id] });
  }
  for (let i = tracks.length - 1; i >= 0; i--) {
    const row = tracks[i];
    if (row.show)
      slots.push({
        id: 'B' + (i + 1),
        row,
        cue: row.show,
        label: 'B' + (i + 1) + ' 演出',
        file: showFiles.get(row),
      });
  }
  return slots;
}
function missingCues() {
  return cueSlots().filter((s) => !s.file);
}
function syncLinkButton() {
  $('linkCues').hidden = !missingCues().length;
}
function connectCue(slot, file) {
  if (slot.row) showFiles.set(slot.row, file);
  else musicFiles[slot.id] = file;
  pendingLinks.delete(slot.cue);
}
function localDraftData() {
  const data = projectData();
  const localCues = {};
  for (const { id, cue, file } of cueSlots()) {
    const link = file ? fileLinks.get(file) : pendingLinks.get(cue);
    if (link) localCues[id] = link;
  }
  if (Object.keys(localCues).length) data.localCues = localCues;
  return data;
}
async function linkedFile(handle) {
  const file = await handle.getFile();
  fileLinks.set(file, { handle, size: file.size, modified: file.lastModified });
  return file;
}
async function restoreCueLinks(links) {
  if (!links) return;
  const owner = tracks;
  await Promise.all(
    missingCues().map(async (slot) => {
      const link = links[slot.id];
      if (!link || link.handle?.name !== slot.cue.name) return;
      pendingLinks.set(slot.cue, link);
      try {
        if ((await link.handle.queryPermission({ mode: 'read' })) !== 'granted') return;
        const file = await linkedFile(link.handle);
        if (
          file.name !== slot.cue.name ||
          file.size !== link.size ||
          file.lastModified !== link.modified
        )
          return;
        if (tracks === owner && missingCues().some((s) => s.cue === slot.cue))
          connectCue(slot, file);
      } catch {
        // Missing, moved or revoked files remain available for manual relinking.
      }
    }),
  );
  if (tracks !== owner) return;
  syncMusic();
  syncShowCue();
  syncLinkButton();
}
// The ordinary input stays usable on browsers without the file picker API.
async function pickCueFiles(input) {
  if (window.showOpenFilePicker) {
    try {
      const accept = { 'video/*': ['.mp4', '.mov', '.m4v', '.webm', '.mkv'] };
      if (input.accept.includes('audio'))
        accept['audio/*'] = ['.mp3', '.wav', '.flac', '.m4a', '.aac', '.ogg', '.opus'];
      const handles = await window.showOpenFilePicker({
        id: 'b50-cues',
        multiple: input.multiple,
        types: [{ description: '演出和音乐', accept }],
      });
      const files = await Promise.all(
        handles.map((handle) => linkedFile(handle).catch(() => null)),
      );
      return files.filter(Boolean);
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  input.click();
}

let linkSession = null;
function renderLinks(note = '按文件名匹配，也可以拖入文件。') {
  const list = $('linkRows');
  list.replaceChildren();
  for (const slot of missingCues()) {
    const row = document.createElement('div');
    const label = document.createElement('small'),
      name = document.createElement('span');
    label.textContent = slot.label;
    name.textContent = slot.cue.name;
    const pick = document.createElement('button');
    pick.className = 'plain slim';
    pick.textContent = '重选';
    pick.setAttribute('aria-label', '重选' + slot.label);
    pick.onclick = () => pickLinks(slot);
    row.append(label, name, pick);
    list.append(row);
  }
  $('linkNote').textContent = note;
}
function openLinkDialog(done) {
  linkSession = { owner: tracks, done };
  $('pickLinks').disabled = false;
  $('linkRows').inert = false;
  renderLinks();
  $('linkDialog').showModal();
}
$('linkCues').onclick = () => openLinkDialog(syncLinkButton);
$('linkDialog').onclose = () => {
  linkSession = null;
};
$('pickLinks').onclick = () => pickLinks();
async function pickLinks(slot) {
  const session = linkSession,
    input = $('linkFiles');
  session.selected = slot;
  input.multiple = !slot;
  input.accept = slot?.row ? 'video/*' : 'video/*,audio/*';
  const files = await pickCueFiles(input);
  if (files && session === linkSession) await matchCueFiles(files, slot);
}
$('linkFiles').onchange = () => {
  const files = [...$('linkFiles').files];
  $('linkFiles').value = '';
  return matchCueFiles(files, linkSession?.selected);
};
$('linkDialog').ondrop = (e) => {
  e.preventDefault();
  e.stopPropagation();
  const session = linkSession;
  // Read handles during the drop event, before the browser revokes access.
  const files = [...e.dataTransfer.files];
  const items = [...e.dataTransfer.items].filter((i) => i.kind === 'file');
  const handles = items.map((i) => i.getAsFileSystemHandle?.().catch(() => null));
  Promise.all(handles).then((resolved) => {
    if (session !== linkSession) return;
    files.forEach((file, i) => {
      const handle = resolved[i];
      if (handle?.kind === 'file' && handle.name === file.name)
        fileLinks.set(file, { handle, size: file.size, modified: file.lastModified });
    });
    return matchCueFiles(files);
  });
};
async function checkCueFile(file, show) {
  const M = Mediabunny;
  const input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(file) });
  try {
    const stream = await (show ? input.getPrimaryVideoTrack() : input.getPrimaryAudioTrack());
    if (!stream || !(await stream.canDecode())) return 0;
    return await stream.computeDuration();
  } finally {
    input.dispose();
  }
}
async function matchCueFiles(files, selected) {
  const session = linkSession;
  const current = () =>
    session && session === linkSession && session.owner === tracks && $('linkDialog').open;
  if (!current() || $('pickLinks').disabled) return;
  $('linkRows').inert = true;
  $('pickLinks').disabled = true;
  $('linkNote').textContent = '正在核对…';
  const byName = new Map(),
    durations = new Map(),
    ready = [],
    issues = new Set();
  for (const file of files) byName.set(file.name, byName.has(file.name) ? null : file);
  for (const slot of missingCues()) {
    if (selected && slot.cue !== selected.cue) continue;
    const file = selected ? files[0] : byName.get(slot.cue.name);
    if (file === null) issues.add('重名文件请单独选择');
    if (!file) continue;
    const link = pendingLinks.get(slot.cue);
    if (!selected && link && (link.size !== file.size || link.modified !== file.lastModified)) {
      issues.add('文件有变化，请单独重选');
      continue;
    }
    const show = !!slot.row;
    const key = (show ? 'v' : 'a') + file.name;
    if (!durations.has(key)) durations.set(key, await checkCueFile(file, show).catch(() => 0));
    if (!current()) return;
    const duration = durations.get(key);
    if (!(duration > 0)) issues.add(show ? '缺少可用画面' : '缺少可用音轨');
    else if (
      slot.cue.start >= duration ||
      (show ? pastVideoEnd(slot.cue.end, duration) : slot.cue.end > duration + 0.03)
    )
      issues.add('文件时长不足');
    else ready.push([slot, file]);
  }
  $('pickLinks').disabled = false;
  $('linkRows').inert = false;
  const stillMissing = new Set(missingCues().map((s) => s.cue));
  let renamed = false,
    linked = 0;
  for (const [slot, file] of ready) {
    if (!stillMissing.has(slot.cue)) continue;
    if (slot.cue.name !== file.name) {
      slot.cue.name = file.name;
      if (slot.id === 'ending') ending.audio = file.name;
      renamed = true;
    }
    connectCue(slot, file);
    linked++;
  }
  if (linked) {
    if (renamed) markDirty();
    else queueDraft();
    syncMusic();
    syncShowCue();
    session.done();
  }
  const count = missingCues().length;
  if (!count) {
    $('linkDialog').close();
    return;
  }
  const summary = linked ? '已找回 ' + linked + ' 项' : '未找到匹配文件';
  renderLinks([summary, ...issues].join(' · '));
}
