/* ==========================================================================
   UI: selection, the limits card (HUD), the legend, the view bar, the top bar and its menus
   ========================================================================== */
const Select = (() => {
  let id = null;
  const subs = [];
  function set(next, source = 'api') {
    if (next && !Store.raw().floors.some((f) => f.id === next)) next = null;
    id = next || null;
    Render.setSelected(id);
    for (const fn of subs) fn(id, source);
  }
  // A deleted or replaced floor drops the selection.
  Store.subscribe(() => { if (id && !Store.raw().floors.some((f) => f.id === id)) set(null, 'store'); });
  return { get: () => id, set, onChange: (fn) => subs.push(fn) };
})();

const Hud = (() => {
  const STATE_TEXT = { pass: '✓ Pass', flag: '! Flag', info: 'Info', none: 'No limit' };
  const badge = (s, label) => h('span', { class: 'badge', 'data-s': s }, label || STATE_TEXT[s]);

  function row(id, k, v, sub, state, label) {
    return h('div', { class: 'lim', 'data-lim': id },
      h('span', { class: 'k' }, k),
      h('span', { class: 'v' }, v, sub ? h('small', {}, ' ', sub) : null),
      badge(state, label));
  }
  function render() {
    const hud = $('hud');
    if (!hud) return;
    const st = Store.raw(), d = Derived.get(), L = d.limits, M = d.metrics;
    const open = hud.dataset.collapsed === 'false';
    const unitsText = Object.values(M.units).map((u) => `${fmtInt(u.count)} ${u.label}`).join(' · ');
    const far = L.far, ht = L.height, cov = L.coverage, bd = L.buildable, pk = L.parking;
    const rows = [
      row('far', 'FAR', far.limit > 0 ? `${fmtDec(far.used, 2)} of ${fmtDec(far.limit, 2)}` : fmtDec(far.used, 2), null, far.state),
      row('height', 'Height', ht.limit > 0 ? `${fmtDec(ht.used, 1)} of ${fmtDec(ht.limit, 1)} ft` : `${fmtDec(ht.used, 1)} ft`, null, ht.state),
      row('coverage', 'Coverage', cov.limit > 0 ? `${fmtDec(cov.used, 1)}% of ${fmtDec(cov.limit, 1)}%` : `${fmtDec(cov.used, 1)}%`, null, cov.state),
      row('fit', 'Footprint', `${fmtInt(bd.footprint)} of ${fmtInt(bd.area)} sf`, null, bd.state, bd.state === 'flag' ? `! ${bd.outside} outside` : undefined),
      row('parking', 'Parking', `${fmtInt(pk.required)} needed`, pk.hasParkingFloors ? `${fmtInt(pk.provided)} on sheet` : 'none on sheet', pk.state),
    ];
    const note = (st.massingStamp && ProjectUI.massingChanged()) ? h('div', { class: 'hud-note' }, 'The massing changed after you filled this sheet from it. Use Start from massing to refresh the floors.') : null;
    const table = h('table', { class: 'hud-table' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Use'), h('th', {}, 'Gross'), h('th', {}, 'Net'), h('th', {}, 'In FAR'), h('th', {}, 'Units'), h('th', {}, 'Stalls'))),
      h('tbody', {}, ...st.uses.map((u, i) => ({ u, t: d.uses[i] })).filter((e) => e.t.gross > 0).map(({ u, t }) => h('tr', {},
        h('td', {}, h('span', { class: 'sw', style: `background:${u.color}` }), u.name),
        h('td', {}, fmtInt(t.gross)), h('td', {}, fmtInt(t.net)), h('td', {}, u.countsFar ? fmtInt(t.farGross) : '—'),
        h('td', {}, u.isParking ? (t.units ? `${fmtInt(t.units)} stalls` : '—') : (t.units ? `${fmtInt(t.units)} ${u.unitLabel || 'units'}` : '—')),
        h('td', {}, t.required ? fmtInt(t.required) : '—')))),
      h('tfoot', {}, h('tr', {}, h('td', {}, 'Total'), h('td', {}, fmtInt(M.gross)), h('td', {}, fmtInt(M.net)), h('td', {}, fmtInt(M.gfa)), h('td', {}, ''), h('td', {}, M.stalls.required ? fmtInt(M.stalls.required) : '—'))));
    hud.replaceChildren(...[
      h('div', { class: 'hud-head2' }, h('span', { class: 'big' }, fmtInt(M.gfa), h('small', {}, 'sf counted GFA')), h('span', { class: 'label' }, `${M.floors} floor${M.floors === 1 ? '' : 's'}`)),
      h('div', { class: 'hud-sum' }, `${fmtDec(M.height, 1)} ft tall · ${fmtInt(M.gross)} sf gross · ${fmtInt(M.net)} sf net${unitsText ? ` · ${unitsText}` : ''}`),
      h('div', { 'data-role': 'limits' }, ...rows),
      note,
      h('button', { class: 'hud-more', type: 'button', id: 'hudMore', 'aria-expanded': String(open), onclick: () => { const c = hud.dataset.collapsed === 'true'; hud.dataset.collapsed = c ? 'false' : 'true'; uiPrefs.set('hudOpen', c); render(); } },
        h('span', { html: '<svg class="caret" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4"/></svg>', style: 'display:contents' }), 'Totals by use'),
      h('div', { class: 'hud-body' }, table)].filter(Boolean));
  }
  function summaryLine() {
    const d = Derived.get(), L = d.limits;
    return [['FAR', `${fmtDec(L.far.used, 2)}${L.far.limit > 0 ? ' / ' + fmtDec(L.far.limit, 2) : ''}`], ['Height', `${fmtDec(L.height.used, 1)} ft`], ['Coverage', `${fmtDec(L.coverage.used, 1)}%`], ['GFA', fmtSf(d.metrics.gfa)], ['Floors', String(d.metrics.floors)]];
  }
  return { render, summaryLine, init() { $('hud').dataset.collapsed = uiPrefs.get('hudOpen') ? 'false' : 'true'; render(); } };
})();

const Legend = (() => {
  function render() {
    const el = $('legend');
    if (!el) return;
    const st = Store.raw(), d = Derived.get();
    const diagram = uiPrefs.get('style') !== 'model';
    const rows = [];
    if (diagram) {
      st.uses.forEach((u, i) => { if (d.uses[i].gross > 0) rows.push(h('div', { class: 'lg-row' }, h('span', { class: 'sw', style: `background:${u.color}` }), u.name)); });
    }
    if (d.levels.some((l) => l.flags.length)) rows.push(h('div', { class: 'lg-row' }, h('span', { class: 'sw', style: 'background:var(--flag-block)' }), 'Tinted: breaks a limit'));
    el.replaceChildren(...(rows.length ? [h('div', { class: 'label' }, diagram ? 'Use' : 'Flags'), ...rows] : []));
  }
  return { render };
})();

const ViewBar = (() => {
  const VIEWS = [['iso', 'Iso', 'Isometric view'], ['plan', 'Plan', 'Plan view, from above'], ['front', 'Front', 'Front elevation, from the south'], ['side', 'Side', 'Side elevation, from the east']];
  function init() {
    const views = $('views');
    for (const [id, text, title] of VIEWS) views.append(h('button', { type: 'button', 'data-view': id, 'aria-pressed': 'false', title, 'aria-label': title, onclick: () => Render.setView(id, true) }, text));
    views.append(h('button', { type: 'button', id: 'fitBtn', title: 'Fit the whole stack in the view', 'aria-label': 'Fit the whole stack in the view', onclick: () => Render.fit() }, 'Fit'));
    const seg = $('styleToggle');
    for (const [id, text, title] of [['model', 'White', 'White model'], ['diagram', 'Diagram', 'Diagram, colored by use']]) {
      seg.append(h('button', { type: 'button', 'data-style': id, 'aria-pressed': 'false', title, 'aria-label': title, onclick: () => setStyle(id) }, text));
    }
    Render.onView(sync);
    sync();
  }
  function sync() {
    const v = Render.view();
    for (const b of $('views').querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === v));
    const s = uiPrefs.get('style') === 'model' ? 'model' : 'diagram';
    for (const b of $('styleToggle').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.style === s));
  }
  function setStyle(id) {
    uiPrefs.set('style', id === 'model' ? 'model' : 'diagram');
    Render.refresh(); Legend.render(); sync();
  }
  return { init, sync, setStyle };
})();

/* ---- top bar and its menus ---- */
const TopBar = (() => {
  let nameInput;

  function dirtyDot() { return h('span', { class: 'dot', id: 'unsavedDot', title: 'Unsaved changes', hidden: true }); }

  function presetsMenu(anchor) {
    Pop.open(anchor, () => h('div', {},
      h('div', { class: 'label pop-label' }, 'Presets'),
      ...PresetsMod.PRESETS.map((p) => menuItem({ label: p.name, hint: p.description, onclick: () => Options.loadPreset(p.id) })),
      h('div', { class: 'pop-sep' }),
      menuItem({ label: 'Empty sheet', hint: 'Site inputs stay. No floors.', onclick: () => Options.newBlank() })));
  }
  function savedMenu(anchor) {
    Pop.open(anchor, (close) => {
      const list = Options.list();
      const cur = Options.currentId();
      return h('div', {},
        h('div', { class: 'label pop-label' }, 'Options'),
        menuItem({ label: cur ? 'Update this option' : 'Save option', hint: cur ? 'Replaces the saved copy.' : 'Keeps the sheet and site inputs under the name in the top bar.', onclick: () => Options.save() }),
        cur ? menuItem({ label: 'Save as new option', onclick: () => Options.saveNew() }) : null,
        h('div', { class: 'pop-sep' }),
        h('div', { class: 'label pop-label' }, 'Saved'),
        list.length ? list.map((o) => h('div', { class: 'pop-row' },
          h('button', { class: 'pop-item', type: 'button', role: 'menuitem', onclick: () => { close(); Options.load(o.id); } },
            h('span', { class: 'tick' }, o.id === cur ? '✓' : ''), h('span', { class: 'grow' }, o.name, h('small', {}, `${o.state.floors ? o.state.floors.length : 0} floors`))),
          h('button', { class: 'ibtn', type: 'button', title: `Delete ${o.name}`, 'aria-label': `Delete ${o.name}`, onclick: () => { Options.remove(o.id); close(); } }, h('span', { html: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS.trash}</svg>`, style: 'display:contents' }))))
          : h('div', { class: 'pop-note' }, 'No saved options yet.'));
    });
  }
  function exportMenu(anchor) {
    Pop.open(anchor, () => h('div', {},
      h('div', { class: 'label pop-label' }, 'Export'),
      menuItem({ label: 'Screenshot (PNG)', hint: 'With the name, date, key numbers, and the CMRLM mark.', onclick: () => Shots.take() }),
      menuItem({ label: 'Sheet as CSV', hint: 'Level, use, mix, gross, floor-to-floor, efficiency, aspect, notes.', onclick: () => Exports.downloadCsv() }),
      h('div', { class: 'pop-sep' }),
      menuItem({ label: 'Import sheet from CSV…', hint: 'Replaces the floors. One undo step.', onclick: () => $('csvFile').click() })), { align: 'right' });
  }
  function helpMenu(anchor) {
    const mod = /Mac|iPad|iPhone/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl';
    const k = (t) => h('span', { class: 'kbd' }, t);
    Pop.open(anchor, () => h('div', { class: 'help-pop' },
      h('div', { class: 'help-h' }, 'How it works'),
      h('p', { class: 'help' }, 'Each row is a floor, ground floor first. The stack on the right rises as you type. Tap a block to find its row.'),
      h('p', { class: 'help' }, 'Plate size comes from the gross area and the aspect ratio (width over depth). In the aspect cell you can also type a size such as 180x120. The plate centers in the buildable area.'),
      h('p', { class: 'help' }, 'Area counts toward FAR for each use by a toggle in the Uses tab. Parking is off by default. The tool does not know your code, so set the toggles to your zoning.'),
      h('div', { class: 'help-h' }, 'Keys'),
      h('table', {},
        h('tbody', {},
          h('tr', {}, h('td', {}, k('Enter'), ' ', k('↑'), k('↓')), h('td', {}, 'Move to the same cell on the next or previous floor')),
          h('tr', {}, h('td', {}, k(`${mod} D`)), h('td', {}, 'Fill the cell from the floor below it')),
          h('tr', {}, h('td', {}, k(`${mod} Enter`)), h('td', {}, 'Add a floor on top')),
          h('tr', {}, h('td', {}, k(`${mod} ⇧ D`)), h('td', {}, 'Duplicate this floor')),
          h('tr', {}, h('td', {}, k(`${mod} ⌫`)), h('td', {}, 'Delete this floor')),
          h('tr', {}, h('td', {}, k('Alt ↑'), k('Alt ↓')), h('td', {}, 'Move this floor')),
          h('tr', {}, h('td', {}, k(`${mod} Z`), ' ', k(`${mod} ⇧ Z`)), h('td', {}, 'Undo and redo')))),
      h('div', { class: 'help-h' }, 'Limits of the tool'),
      h('p', { class: 'help' }, 'A rectangular site with the front on the south edge. Floors are above ground. The numbers are for early planning, not a code check.')), { align: 'right' });
  }

  function init() {
    nameInput = h('input', { class: 'name-field', id: 'nameField', type: 'text', maxlength: '60', 'aria-label': 'Option name', value: Store.raw().name, onfocus: () => { nameInput.select(); },
      oninput: () => { const v = nameInput.value; Store.edit((s) => { s.name = v.trim() || 'Untitled'; }, { key: 'name' }); },
      onkeydown: (e) => { if (e.key === 'Enter') nameInput.blur(); } });
    const presets = topBtn('btnPresets', 'Presets', { iconName: 'stack', menu: true, title: 'Start from a preset' });
    const saved = topBtn('btnSaved', 'Options', { iconName: 'folder', menu: true, title: 'Save and open options' });
    presets.addEventListener('click', () => presetsMenu(presets));
    saved.addEventListener('click', () => savedMenu(saved));
    $('tbOption').append(nameInput, dirtyDot(), presets, saved);

    const undo = topBtn('btnUndo', 'Undo', { iconName: 'undo', text: false, title: 'Undo' });
    const redo = topBtn('btnRedo', 'Redo', { iconName: 'redo', text: false, title: 'Redo' });
    undo.addEventListener('click', () => doUndo()); redo.addEventListener('click', () => doRedo());
    $('tbHistory').append(undo, redo);
    const exp = topBtn('btnExport', 'Export', { iconName: 'export', menu: true, title: 'Export' });
    exp.addEventListener('click', () => exportMenu(exp));
    $('tbExport').append(exp);
    const help = topBtn('btnHelp', 'Help', { iconName: 'help', text: false, title: 'Help and keys' });
    help.addEventListener('click', () => helpMenu(help));
    $('tbHelp').append(help);
    Store.subscribe((meta) => { syncHistory(); if (meta.full && nameInput !== document.activeElement) nameInput.value = Store.raw().name; });
    syncHistory();
    window.addEventListener('keydown', onKey);
  }
  function syncHistory() {
    const u = $('btnUndo'), r = $('btnRedo');
    if (u) u.disabled = !Store.canUndo();
    if (r) r.disabled = !Store.canRedo();
  }
  function doUndo() { if (Store.undo()) Toast.show('Undone.', '', 1500); }
  function doRedo() { if (Store.redo()) Toast.show('Redone.', '', 1500); }
  function onKey(e) {
    const mod = e.metaKey || e.ctrlKey;
    if (!mod || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'z') { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); }
    else if (k === 'y' && !e.metaKey) { e.preventDefault(); doRedo(); }
    else if (k === 's') { e.preventDefault(); Options.save(); }
  }
  return { init, syncHistory, doUndo, doRedo };
})();
