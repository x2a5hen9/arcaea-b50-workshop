'use strict';

// One dialog owns its search results. Never keep a film plan after closing.
function openProof(plan) {
  const dialog = $('proof'),
    find = $('proofFind'),
    replacement = $('proofWith'),
    rows = $('proofRows'),
    all = $('proofAll'),
    apply = $('proofApply'),
    undo = $('proofUndo');
  let matches, query, lastEdit;
  find.value = replacement.value = '';
  undo.hidden = true;

  function update() {
    const chosen = matches.filter((m) => m.box.checked);
    const n = chosen.reduce((total, m) => total + m.count, 0);
    const value = replacement.value;
    const long = chosen.find(({ p, count }) =>
      p.text.length + count * (value.length - query.length) > Math.max(1800, p.text.length),
    );
    all.checked = chosen.length === matches.length;
    all.indeterminate = !!chosen.length && !all.checked;
    $('proofHint').textContent = long
      ? long.label + ' 替换后过长'
      : '已选 ' + chosen.length + ' 页 · ' + n + ' 处';
    apply.disabled = !n || !!long || value === query;
    apply.textContent = !query || value ? '替换' : '删除匹配文字';
  }

  function refresh(status = '') {
    matches = [];
    query = find.value;
    const fragment = document.createDocumentFragment();
    for (let r = 50; r >= 1; r--) {
      const row = tracks[r - 1];
      for (const [j, p] of row.pages.entries()) {
        if (!p.text.trim() || !p.text.includes(query)) continue;
        const label = 'B' + r + (row.pages.length > 1 ? ' · 第 ' + (j + 1) + ' 页' : '');
        const line = document.createElement('div'),
          box = document.createElement('input'),
          jump = document.createElement('button'),
          heading = document.createElement('small'),
          note = document.createElement('span');
        box.type = 'checkbox';
        box.checked = !!query;
        box.setAttribute('aria-label', '选择 ' + label);
        box.onchange = update;
        if (query) line.append(box);
        heading.textContent = [label, row.meta.name, !positioned(p) && '未选段'].filter(Boolean).join('　');
        // Literal, non-overlapping matches. Bound the number of DOM nodes even
        // when looking for a single character in 1,000 very long pages.
        let count = 0, start = 0;
        if (query) {
          for (let i = p.text.indexOf(query); i !== -1; i = p.text.indexOf(query, i + query.length)) {
            count++;
            if (count > 16) continue;
            const mark = document.createElement('mark');
            mark.textContent = query;
            note.append(p.text.slice(start, i), mark);
            start = i + query.length;
          }
        }
        note.append(p.text.slice(start));
        jump.append(heading, note);
        jump.onclick = () => {
          dialog.close();
          $('overviewDialog').close();
          locateClip({ r, j, p, file: movies.get(r) });
          const input = $('review');
          input.focus();
          const at = input.value.indexOf(query);
          if (at >= 0) input.setSelectionRange(at, at + query.length);
        };
        line.append(jump);
        fragment.append(line);
        matches.push({ r, j, p, label, box, count });
      }
    }
    $('proofCount').textContent = status || matches.length + ' 页';
    $('proofSelection').hidden = !query || !matches.length;
    if (!matches.length) {
      const empty = document.createElement('p');
      empty.textContent = query ? '没有匹配的点评' : '还没有点评';
      fragment.append(empty);
    }
    rows.replaceChildren(fragment);
    rows.scrollTop = 0;
    update();
  }

  function changed(status) {
    refreshFilmIssues(filmIssues(plan));
    undo.hidden = !lastEdit;
    refresh(status);
  }
  find.oninput = () => refresh();
  replacement.oninput = update;
  all.onchange = () => {
    for (const m of matches) m.box.checked = all.checked;
    update();
  };
  apply.onclick = () => {
    const value = replacement.value;
    const chosen = matches.filter((m) => m.box.checked);
    if (!query || query !== find.value || !chosen.length) return;
    if (!value && !confirm('删除所选 ' + chosen.length + ' 页中匹配的文字？')) return;
    // A callback prevents $&, $' and similar text being treated as substitutions.
    const changes = chosen.map(({ r, j, p }) => ({ r, j, text: p.text.replaceAll(query, () => value) }));
    lastEdit = { field: 'proof', value: proofSnapshot(changes) };
    pushBatch(lastEdit);
    setProofTexts(changes);
    changed('已更新 ' + changes.length + ' 页');
  };
  undo.onclick = () => {
    if (!lastEdit || undoStack.at(-1) !== lastEdit) return;
    stepHistory(false);
    lastEdit = null;
    changed('已撤销替换');
  };
  dialog.onkeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      find.focus();
      find.select();
    }
  };
  dialog.onclose = () => {
    if (dialog.open) return;
    rows.replaceChildren();
    find.value = replacement.value = '';
    find.oninput = replacement.oninput = all.onchange = apply.onclick = undo.onclick = null;
    dialog.onkeydown = dialog.onclose = null;
  };
  refresh();
  dialog.showModal();
}
