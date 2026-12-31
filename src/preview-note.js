'use strict';

// Pause on the visible page. Only the temporary stage drawing gets draft text.
// The player, encoder and project keep the old value until the user applies it.
function paintFilmNote() {
  const s = screening,
    edit = s?.note;
  if (!edit) return;
  const { r, j } = edit.clip;
  edit.page.text = $('filmNoteText').value;
  const sheet = render(r, j, true, edit.page);
  reviewHint(edit.page, noteLineCount(edit.page), $('filmNoteHint'));
  // Show a settled review panel even when paused in the middle of a fold.
  s.ctx.drawImage(sheet, 1200, 0, 720, 1080, 1200, 0, 720, 1080);
}

function editFilmNote() {
  const s = screening;
  if (busy || !s || s.note || s.item?.kind !== 'clip' || s.last !== s.frame || s.seek || s.wait)
    return;
  const { clip, title } = s.item;
  s.note = { clip, page: { ...clip.p }, playing: s.playing };
  cancelAnimationFrame(s.raf);
  s.playing = false;
  pauseScreen(s);
  $('filmPlay').textContent = '播放';
  $('screenHint').hidden = true;
  $('filmNoteTitle').textContent = title + '　点评';
  $('filmNoteText').value = clip.p.text;
  const dialog = $('filmNote');
  dialog.returnValue = '';
  dialog.showModal();
  $('filmNoteText').setSelectionRange(clip.p.text.length, clip.p.text.length);
  paintFilmNote();
}

function applyFilmNote(s, clip, text) {
  const { r, j, p } = clip;
  if (text === p.text || tracks[r - 1].pages[j] !== p) return;
  recordEdit('点评', j, 'text', '', clip);
  p.text = text;
  markDirty();
  if (r === rank && j === pg) {
    $('review').value = text;
    draw();
  }
  if (r === rank) syncPageUndo();
  nav();
  if ($('overviewDialog').open) refreshFilmIssues(filmIssues(s.plan));
}

$('filmNoteText').oninput = () => {
  const edit = screening.note;
  cancelAnimationFrame(edit.raf);
  edit.raf = requestAnimationFrame(paintFilmNote);
};
$('filmNoteText').onkeydown = (e) => {
  if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.isComposing) return;
  e.preventDefault();
  $('filmNoteApply').click();
};
$('filmNote').onclose = () => {
  const s = screening,
    edit = s?.note;
  if (!edit || $('filmNote').open) return;
  cancelAnimationFrame(edit.raf);
  s.note = null;
  if ($('filmNote').returnValue === 'apply') applyFilmNote(s, edit.clip, $('filmNoteText').value);
  $('filmNoteText').value = '';
  s.item = s.layer = s.previous = null;
  s.last = -1;
  if (edit.playing && !document.hidden) resumeScreen(s);
  const target = s.target;
  screenSeek(s.frame);
  s.target = target;
  $('filmPlay').focus({ preventScroll: true });
};
$('filmEditNote').onclick = editFilmNote;
