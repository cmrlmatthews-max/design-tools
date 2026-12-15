/* ==========================================================================
   Sheet: the left column. Tabs (Site, Uses) above, the floor sheet below.
   The sheet is a table of inputs. A typed edit goes to the Store at once (no rebuild, so focus stays).
   A structural edit (add, delete, move, repeat, mix) rebuilds the rows and puts focus back.
   ========================================================================== */
const parseNum = (text) => {
  const s = String(text == null ? '' : text).replace(/[,\s]/g, '').replace(/ft|sf|%/gi, '');
  if (s === '' || s === '-' || s === '.') return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
};
const trimNum = (v, d) => (Math.round(v * 10 ** d) / 10 ** d).toString();

/* ---- numeric field used by the Site and Uses panels ---- */
const Fields = (() => {
  const binders = [];
  function reset() { binders.length = 0; }
  function sync() { for (const b of binders) if (b.el !== document.activeElement) b.el.value = b.read(); }
  /** o: { label, read: () => number, write: (v) => void, decimals, min, max, step, id, unit } */
  function num(o) {
    const input = h('input', { class: 'fin', type: 'text', inputmode: 'decimal', enterkeyhint: 'next', autocomplete: 'off', id: o.id, 'aria-label': o.label, 'data-field': o.id || '' });
    const fmt = () => (o.read() === 0 && o.blankZero ? '' : (o.decimals ? trimNum(o.read(), o.decimals) : fmtInt(o.read())));
    input.value = fmt();
    binders.push({ el: input, read: fmt });
    const apply = (v) => o.write(clamp(v, o.min ?? 0, o.max ?? 1e9));
    input.addEventListener('input', () => { const v = parseNum(input.value); if (v !== null) apply(v); });
    input.addEventListener('blur', () => { input.value = fmt(); });
    input.addEventListener('focus', () => setTimeout(() => { try { input.select(); } catch (e) { /* ignore */ } }, 0));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const step = (o.step || 1) * (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
        apply(Math.round((o.read() + step) * 1000) / 1000); input.value = fmt();
      } else if (e.key === 'Enter') { input.blur(); }
    });
    return h('label', { class: 'field' }, h('span', {}, o.label, o.unit ? ` (${o.unit})` : ''), input);
  }
  return { num, reset, sync };
})();

const SitePanel = (() => {
  const site = (key, label, o = {}) => Fields.num({
    id: `site-${key}`, label, read: () => Number(Store.raw().site[key]) || 0, decimals: o.decimals ?? (key === 'far' ? 2 : 1), unit: o.unit, step: o.step || 1, max: o.max,
    write: (v) => Store.edit((s) => { s.site = setSiteField(s.site, key, v); }, { key: `site.${key}` }),
  });
  function build() {
    const note = h('p', { class: 'fhelp', id: 'siteNote' });
    const root = h('div', {},
      h('div', { class: 'fgrid' },
        site('area', 'Site area', { unit: 'sf', decimals: 0, step: 100 }), site('width', 'Site width', { unit: 'ft', step: 5 }), site('depth', 'Site depth', { unit: 'ft', step: 5 }),
        site('far', 'FAR limit', { step: 0.25 }), site('height', 'Height limit', { unit: 'ft', step: 5 }), site('coverage', 'Coverage limit', { unit: '%', step: 5, max: 100 }),
        site('front', 'Front setback', { unit: 'ft', step: 1 }), site('side', 'Side setback', { unit: 'ft', step: 1 }), site('rear', 'Rear setback', { unit: 'ft', step: 1 })),
      note);
    return { root, note };
  }
  function syncNote(note) {
    const b = Derived.get().build;
    if (!b.hasSite) note.textContent = 'Type a site area, or a width and a depth, to draw the site.';
    else if (!b.ok) note.textContent = 'The setbacks leave no buildable area.';
    else note.textContent = `Buildable area ${fmtInt(b.width)} × ${fmtInt(b.depth)} ft (${fmtInt(b.area)} sf). The front is the south edge. Area, width, and depth stay in step. A limit of 0 means no limit.`;
    note.className = `fhelp${b.hasSite && !b.ok ? ' warn' : ''}`;
  }
  return { build, syncNote };
})();

const UsesPanel = (() => {
  const edit = (i, fn, key) => Store.edit((s) => { fn(s.uses[i], s); }, { key: `use${i}.${key}` });
  function build() {
    const st = Store.raw();
    const rows = st.uses.map((u, i) => {
      const used = st.floors.some((f) => f.use === u.id || (f.mix || []).some((m) => m.use === u.id));
      const far = h('button', { class: 'sw-toggle', type: 'button', role: 'switch', 'aria-checked': String(!!u.countsFar), 'aria-label': `${u.name} counts toward FAR`, 'data-use': u.id, onclick: () => {
        edit(i, (x) => { x.countsFar = !x.countsFar; }, 'far'); far.setAttribute('aria-checked', String(!!Store.raw().uses[i].countsFar));
      } }, h('span', { class: 'switch', style: 'display:block' }));
      const basis = h('select', { class: 'fin', 'aria-label': `${u.name} parking basis`, disabled: u.isParking, onchange: () => edit(i, (x) => { x.basis = basis.value; }, 'basis') },
        ...BASES.map(([v, t]) => h('option', { value: v, selected: u.basis === v }, t)));
      const name = u.builtin ? h('span', { style: 'padding:0 6px;font-weight:500;white-space:nowrap' }, u.name)
        : h('input', { class: 'fin left', type: 'text', maxlength: '24', value: u.name, 'aria-label': 'Use name', oninput: () => edit(i, (x) => { x.name = basisName(name.value, x.name); }, 'name') });
      const color = h('input', { type: 'color', value: u.color, 'aria-label': `${u.name} color`, oninput: () => edit(i, (x) => { x.color = color.value; }, 'color') });
      const numCell = (read, write, decimals, o = {}) => { const f = Fields.num({ label: o.label || '', id: undefined, read, write, decimals, min: o.min ?? 0, max: o.max, step: o.step, blankZero: o.blankZero }); const input = f.querySelector('input'); if (o.disabled) input.disabled = true; f.querySelector('span').remove(); f.style.padding = '0'; return f; };
      const label = h('input', { class: 'fin left', type: 'text', maxlength: '10', value: u.unitLabel || '', 'aria-label': `${u.name} unit label`, placeholder: 'units', onchange: () => edit(i, (x) => { x.unitLabel = label.value.trim(); }, 'label') });
      return h('tr', { 'data-use': u.id },
        h('td', {}, color), h('td', {}, name),
        h('td', {}, numCell(() => Store.raw().uses[i].eff, (v) => edit(i, (x) => { x.eff = clamp(v, 1, 100); }, 'eff'), 1, { max: 100, label: `${u.name} efficiency` })),
        h('td', {}, far),
        h('td', {}, numCell(() => Store.raw().uses[i].ratio, (v) => edit(i, (x) => { x.ratio = v; }, 'ratio'), 2, { step: 0.1, disabled: u.isParking, blankZero: u.isParking })),
        h('td', {}, basis),
        h('td', {}, numCell(() => Store.raw().uses[i].unitSize, (v) => edit(i, (x) => { x.unitSize = v; }, 'unit'), 0, { step: 10, blankZero: true })),
        h('td', {}, label),
        h('td', {}, u.builtin ? null : h('button', { class: 'ibtn ubtn', 'data-del': u.id, type: 'button', disabled: used, title: used ? 'A floor uses this. Change those floors first.' : `Delete ${u.name}`, 'aria-label': `Delete ${u.name}`, onclick: () => {
          Store.edit((s) => { s.uses.splice(i, 1); }, { full: true });
        } }, h('span', { html: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS.trash}</svg>`, style: 'display:contents' }))));
    });
    const addName = h('input', { class: 'fin left', type: 'text', maxlength: '24', placeholder: 'New use, such as Co-working', 'aria-label': 'Name of a new use', onkeydown: (e) => { if (e.key === 'Enter') add(); } });
    const add = () => {
      const name = addName.value.trim();
      if (!name) { addName.focus(); return; }
      Store.edit((s) => { s.uses.push(makeUse(name, s.uses)); }, { full: true });
    };
    return h('div', {},
      h('div', { style: 'overflow-x:auto' }, h('table', { class: 'utable' },
        h('thead', {}, h('tr', {}, ...['Color', 'Use', 'Net/gross %', 'In FAR', 'Parking ratio', 'Per', 'Unit size sf', 'Label', ''].map((t) => h('th', { title: t === 'Unit size sf' ? 'Average net area of one unit or key. For Parking: sf per stall.' : t === 'Per' ? 'The ratio is stalls per unit or key, or per 1,000 gross sf.' : null }, t)))),
        h('tbody', {}, ...rows))),
      h('div', { class: 'add-use' }, addName, h('button', { class: 'btn outline sm', type: 'button', onclick: add }, 'Add use')),
      h('p', { class: 'fhelp' }, 'In FAR is your choice for each use. The tool does not apply a code rule. Unit size gives the unit or key estimate. For Parking it is the sf per stall.'));
  }
  const basisName = (v, fallback) => v.trim() || fallback;
  /** A custom use can be deleted only while no floor uses it. */
  function syncDeletes() {
    const st = Store.raw();
    for (const b of document.querySelectorAll('#topBody [data-del]')) {
      const id = b.dataset.del;
      const used = st.floors.some((f) => f.use === id || (f.mix || []).some((m) => m.use === id));
      b.disabled = used;
      b.title = used ? 'A floor uses this. Change those floors first.' : 'Delete this use';
    }
  }
  return { build, syncDeletes };
})();

const Sheet = (() => {
  const COLS = ['name', 'use', 'gross', 'ftf', 'eff', 'aspect', 'notes'];
  let mixOpen = null, tbody, tfoot, wrap, table, bar, empty;
  const cells = new Map();   // floor id -> { tr, mixTr, inputs: {col: el}, idx, plate, net }
  let repeatInput = null;

  const floors = () => Store.raw().floors;
  const indexOf = (id) => floors().findIndex((f) => f.id === id);
  const useColor = (id) => { const u = useOf(Store.raw(), id); return u ? u.color : '#999'; };

  const COLUMN_NAMES = { use: 'Use', gross: 'Gross area', ftf: 'Floor-to-floor', eff: 'Efficiency', aspect: 'Aspect', notes: 'Notes' };

  /* ---- formatting ---- */
  function valueText(f, col) {
    switch (col) {
      case 'name': return f.name;
      case 'gross': return fmtInt(f.gross);
      case 'ftf': return trimNum(f.ftf, 2);
      case 'eff': return f.eff == null ? '' : trimNum(f.eff, 1);
      case 'aspect': return trimNum(f.aspect, 2);
      case 'notes': return f.notes || '';
      default: return '';
    }
  }
  function blendedEff(f) {
    const st = Store.raw();
    return splitsOf(st, f).reduce((t, s) => t + s.share * (useOf(st, s.use) ? useOf(st, s.use).eff : 100), 0);
  }
  function mixShort(f) { return `Mixed (${splitsOf(Store.raw(), f).length})`; }
  function mixText(f) {
    const st = Store.raw();
    return splitsOf(st, f).map((s) => `${(useOf(st, s.use) || { name: s.use }).name} ${Math.round(s.share * 100)}%`).join(' · ');
  }
  function mixBar(f) {
    const st = Store.raw();
    return h('span', { class: 'bar' }, ...splitsOf(st, f).map((s) => h('i', { style: `width:${s.share * 100}%;background:${useColor(s.use)}` })));
  }

  /* ---- edits ---- */
  function setField(id, col, value) {
    Store.edit((s) => {
      const f = s.floors.find((x) => x.id === id);
      if (!f) return;
      if (col === 'name') f.name = String(value).slice(0, 40) || 'Level';
      else if (col === 'notes') f.notes = String(value).slice(0, 200);
      else if (col === 'eff') f.eff = value === null ? null : clamp(value, 1, 100);
      else if (col === 'gross') f.gross = clamp(value, 0, 5e6);
      else if (col === 'ftf') f.ftf = clamp(value, 0, 200);
      else if (col === 'aspect') f.aspect = clamp(value, 0.2, 5);
    }, { key: `${id}:${col}` });
  }
  /** "180x120" in the aspect cell sets the plate size: gross = w x d, aspect = w / d. */
  function setPlate(id, w, d) {
    if (!(w > 0 && d > 0)) return false;
    Store.edit((s) => {
      const f = s.floors.find((x) => x.id === id);
      if (!f) return;
      f.gross = clamp(Math.round(w * d), 0, 5e6);
      f.aspect = clamp(Math.round((w / d) * 100) / 100, 0.2, 5);
    }, { key: `${id}:plate` });
    return true;
  }
  const PLATE_RE = /^\s*([\d.,]+)\s*(?:ft)?\s*[x×*]\s*([\d.,]+)\s*(?:ft)?\s*$/i;

  function onInput(id, col, el) {
    const text = el.value;
    if (col === 'name' || col === 'notes') { setField(id, col, text); return; }
    if (col === 'aspect') {
      const m = PLATE_RE.exec(text);
      if (m) { setPlate(id, parseNum(m[1]), parseNum(m[2])); return; }
    }
    const v = parseNum(text);
    if (v === null) { if (col === 'eff' && text.trim() === '') setField(id, 'eff', null); return; }
    setField(id, col, v);
  }

  /* ---- the rows ---- */
  function makeRow(f, i) {
    const ids = {};
    const tr = h('tr', { 'data-id': f.id });
    const idx = h('button', { class: 'idx-btn', type: 'button', 'aria-label': `Select floor ${i + 1}`, onclick: () => Select.set(f.id, 'sheet'), 'data-role': 'idx' });
    const inputs = {};
    const text = (col, extra = {}) => {
      const el = h('input', { class: `cin${extra.num ? ' num' : ''}`, type: 'text', 'data-col': col, 'aria-label': `${COLUMN_NAMES[col] || 'Level name'}, floor ${i + 1}`, autocomplete: 'off', ...(extra.num ? { inputmode: 'decimal' } : {}), ...(col === 'notes' ? { maxlength: '200' } : {}), ...extra.attrs });
      el.value = valueText(f, col);
      el.addEventListener('input', () => onInput(f.id, col, el));
      el.addEventListener('focus', () => { if (Select.get() !== f.id) Select.set(f.id, 'sheet'); if (extra.num) setTimeout(() => { try { el.select(); } catch (e) { /* ignore */ } }, 0); });
      el.addEventListener('blur', () => { const cur = floors().find((x) => x.id === f.id); if (cur) el.value = valueText(cur, col); });
      el.addEventListener('keydown', (e) => onKeydown(e, f.id, col));
      inputs[col] = el;
      return el;
    };
    tr.append(h('td', { class: 'c-idx' }, idx));
    tr.append(h('td', {}, text('name')));
    // Use cell: a select, or the mix button when the floor is mixed.
    const useTd = h('td', { 'data-role': 'use' });
    tr.append(useTd);
    tr.append(h('td', {}, text('gross', { num: true })));
    tr.append(h('td', {}, text('ftf', { num: true })));
    tr.append(h('td', {}, text('eff', { num: true, attrs: { placeholder: '' } })));
    tr.append(h('td', {}, text('aspect', { num: true, attrs: { title: 'Plate width over depth. Type a size such as 180x120 to set the area and the aspect together.' } })));
    const plate = h('td', { class: 'ro' });
    const net = h('td', { class: 'ro num' });
    tr.append(plate, net, h('td', {}, text('notes')));
    const entry = { tr, mixTr: null, inputs, idx, plate, net, useTd };
    cells.set(f.id, entry);
    fillUseCell(f, entry, i);
    return entry;
  }

  function fillUseCell(f, entry, i) {
    const td = entry.useTd;
    td.replaceChildren();
    delete entry.inputs.use;
    if (isMixed(f)) {
      const b = h('button', { class: 'mix-btn', type: 'button', 'data-col': 'use', 'aria-expanded': String(mixOpen === f.id), 'aria-label': `Mixed floor ${i + 1}. Edit the mix.`, onclick: () => { toggleMix(f.id); } }, mixBar(f), h('span', { class: 't', title: mixText(f) }, mixShort(f)));
      b.addEventListener('focus', () => { if (Select.get() !== f.id) Select.set(f.id, 'sheet'); });
      b.addEventListener('keydown', (e) => onKeydown(e, f.id, 'use'));
      entry.inputs.use = b; td.append(b);
    } else {
      const sel = h('select', { class: 'cin', 'data-col': 'use', 'aria-label': `Use, floor ${i + 1}` },
        ...Store.raw().uses.map((u) => h('option', { value: u.id }, u.name)), h('option', { value: '__mix' }, 'Mixed floor…'));
      sel.value = f.use;
      sel.addEventListener('change', () => onUseChange(f.id, sel));
      sel.addEventListener('focus', () => { if (Select.get() !== f.id) Select.set(f.id, 'sheet'); });
      sel.addEventListener('keydown', (e) => { if (e.key === 'Enter' || (e.key.startsWith('Arrow') === false && (e.metaKey || e.ctrlKey || e.altKey))) onKeydown(e, f.id, 'use'); });
      entry.inputs.use = sel; td.append(sel);
    }
  }

  function mixRow(f) {
    const st = Store.raw();
    const tr = h('tr', { class: 'mixrow', 'data-mix-for': f.id });
    const td = h('td', { colspan: '10' });
    const lines = f.mix.map((m, k) => {
      const sel = h('select', { class: 'fin', 'aria-label': `Mix use ${k + 1}`, onchange: () => Store.edit((s) => { const fl = s.floors.find((x) => x.id === f.id); fl.mix[k].use = sel.value; fl.use = fl.mix[0].use; }, { full: true }) },
        ...st.uses.map((u) => h('option', { value: u.id, selected: u.id === m.use }, u.name)));
      const pct = h('input', { class: 'fin', type: 'text', inputmode: 'decimal', value: trimNum(m.pct, 1), 'aria-label': `Mix share ${k + 1}, percent`, oninput: () => { const v = parseNum(pct.value); if (v !== null && v > 0) Store.edit((s) => { s.floors.find((x) => x.id === f.id).mix[k].pct = clamp(v, 0.1, 1000); }, { key: `${f.id}:mix${k}` }); }, onblur: () => { const cur = floors().find((x) => x.id === f.id); if (cur && cur.mix[k]) pct.value = trimNum(cur.mix[k].pct, 1); } });
      const rm = h('button', { class: 'ibtn', type: 'button', style: 'width:44px', title: 'Remove this use from the mix', 'aria-label': `Remove mix use ${k + 1}`, onclick: () => removeMix(f.id, k) }, h('span', { html: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS.trash}</svg>`, style: 'display:contents' }));
      return h('div', { class: 'mix-line' }, sel, pct, rm);
    });
    const total = f.mix.reduce((t, m) => t + m.pct, 0);
    td.append(...lines, h('div', { class: 'mix-actions' },
      f.mix.length < MAX_MIX ? h('button', { class: 'btn outline sm', type: 'button', onclick: () => addMix(f.id) }, 'Add use') : null,
      h('span', { 'data-role': 'mix-note' }, `Shares ${fmtDec(total, 1)}${Math.abs(total - 100) > 0.05 ? '. They are scaled to add to 100.' : '.'}`)));
    tr.append(td);
    return tr;
  }

  function toggleMix(id) {
    mixOpen = mixOpen === id ? null : id;
    build({ focus: { id, col: 'use' } });
  }
  function onUseChange(id, sel) {
    if (sel.value === '__mix') {
      Store.edit((s) => {
        const f = s.floors.find((x) => x.id === id);
        const other = s.uses.find((u) => u.id !== f.use && u.id === 'amenity') || s.uses.find((u) => u.id !== f.use);
        f.mix = [{ use: f.use, pct: 70 }, { use: other.id, pct: 30 }];
      }, { full: true });
      mixOpen = id;
      build({ focus: { id, col: 'use' } });
      return;
    }
    Store.edit((s) => { const f = s.floors.find((x) => x.id === id); f.use = sel.value; f.mix = []; });
  }
  function addMix(id) {
    Store.edit((s) => {
      const f = s.floors.find((x) => x.id === id);
      const have = new Set(f.mix.map((m) => m.use));
      const next = s.uses.find((u) => !have.has(u.id));
      if (next && f.mix.length < MAX_MIX) f.mix.push({ use: next.id, pct: 20 });
    }, { full: true });
    mixOpen = id; build({ focus: { id, col: 'use' } });
  }
  function removeMix(id, k) {
    Store.edit((s) => {
      const f = s.floors.find((x) => x.id === id);
      f.mix.splice(k, 1);
      if (f.mix.length < 2) { f.use = f.mix.length ? f.mix[0].use : f.use; f.mix = []; } else f.use = f.mix[0].use;
    }, { full: true });
    if (!floors().find((x) => x.id === id).mix.length) mixOpen = null;
    build({ focus: { id, col: 'use' } });
  }

  /* ---- keyboard ---- */
  function cellOf(id, col) { const c = cells.get(id); return c ? c.inputs[col] : null; }
  function focusCell(id, col) {
    const el = cellOf(id, col);
    if (el) { el.focus(); if (el.select && el.tagName === 'INPUT') { try { el.select(); } catch (e) { /* ignore */ } } }
    return !!el;
  }
  function moveFocus(id, col, delta) {
    const i = indexOf(id) + delta;
    if (i < 0 || i >= floors().length) return false;
    return focusCell(floors()[i].id, col);
  }
  function onKeydown(e, id, col) {
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key;
    if (mod && k.toLowerCase() === 'd' && !e.shiftKey) { e.preventDefault(); Ops.fillFromBelow(id, col); return; }
    if (mod && k.toLowerCase() === 'd' && e.shiftKey) { e.preventDefault(); Ops.duplicate(id); return; }
    if (mod && k === 'Enter') { e.preventDefault(); Ops.addTop(); return; }
    if (mod && (k === 'Backspace' || k === 'Delete') && !e.shiftKey) { e.preventDefault(); Ops.remove(id); return; }
    if (e.altKey && (k === 'ArrowUp' || k === 'ArrowDown')) { e.preventDefault(); Ops.move(id, k === 'ArrowUp' ? -1 : 1, col); return; }
    if (mod || e.altKey) return;
    if (k === 'Enter') { e.preventDefault(); moveFocus(id, col, e.shiftKey ? -1 : 1); return; }
    const isSelect = e.target.tagName === 'SELECT';
    if ((k === 'ArrowDown' || k === 'ArrowUp') && !isSelect) { e.preventDefault(); moveFocus(id, col, k === 'ArrowDown' ? 1 : -1); }
  }

  /* ---- operations on the selected floor ---- */
  const Ops = {
    sel() { const id = Select.get(); return id && indexOf(id) >= 0 ? id : null; },
    addTop() {
      const fl = floors();
      if (fl.length >= CalcMod.MAX_FLOORS) { Toast.show(`The sheet holds ${CalcMod.MAX_FLOORS} floors at most.`, 'warn'); return; }
      const last = fl[fl.length - 1];
      let newId = null;
      Store.edit((s) => {
        const base = last ? { ...clone(last), name: 'Level' } : {};
        const f = makeFloor(s.floors, base);
        s.floors = insertFloor(s.floors, s.floors.length, f);
        newId = s.floors[s.floors.length - 1].id;
      }, { full: true });
      Select.set(newId, 'sheet');
      build({ focus: { id: newId, col: 'gross' }, scroll: newId });
    },
    duplicate(id = Ops.sel()) {
      if (!id) return;
      let newId = null; const i = indexOf(id);
      Store.edit((s) => { s.floors = duplicateFloor(s.floors, i); newId = (s.floors[i + 1] || {}).id; }, { full: true });
      if (newId) Select.set(newId, 'sheet');
      build({ focus: newId ? { id: newId, col: 'gross' } : null, scroll: newId });
    },
    remove(id = Ops.sel()) {
      if (!id) return;
      const i = indexOf(id), name = floors()[i].name;
      Store.edit((s) => { s.floors = deleteFloor(s.floors, i); }, { full: true });
      const next = floors()[Math.min(i, floors().length - 1)];
      Select.set(next ? next.id : null, 'sheet');
      build({ focus: null });
      Toast.show(`Deleted ${name}.`, '', 5000, { label: 'Undo', run: () => Store.undo() });
    },
    move(id = Ops.sel(), delta, col = 'gross') {
      if (!id) return;
      const i = indexOf(id);
      if (i + delta < 0 || i + delta >= floors().length) return;
      Store.edit((s) => { s.floors = moveFloor(s.floors, i, delta); }, { full: true });
      build({ focus: { id, col }, scroll: id });
    },
    repeat(n) {
      const id = Ops.sel();
      if (!id) { Toast.show('Select a floor first.', 'warn'); return; }
      const count = Math.floor(n);
      if (!(count >= 1)) { Toast.show('Type how many copies to add.', 'warn'); return; }
      const room = CalcMod.MAX_FLOORS - floors().length;
      if (room <= 0) { Toast.show(`The sheet holds ${CalcMod.MAX_FLOORS} floors at most.`, 'warn'); return; }
      const i = indexOf(id);
      Store.edit((s) => { s.floors = repeatFloor(s.floors, i, count); }, { full: true });
      build({ focus: null });
      const added = Math.min(count, room);
      Toast.show(`Added ${added} ${added === 1 ? 'copy' : 'copies'} of ${floors()[i].name}.`, '', 3500);
    },
    fill(col, count) {
      const id = Ops.sel();
      if (!id) { Toast.show('Select a floor first.', 'warn'); return; }
      const i = indexOf(id);
      if (i >= floors().length - 1) { Toast.show('There is no floor above this one to fill.', 'warn'); return; }
      Store.edit((s) => { s.floors = fillUp(s.floors, i, col, count); }, { full: true });
      build({ focus: null });
      Toast.show(`Filled ${COLUMN_NAMES[col].toLowerCase()} up from ${floors()[i].name}.`, '', 3000);
    },
    fillFromBelow(id, col) {
      const i = indexOf(id);
      if (i < 1 || col === 'name') return;
      Store.edit((s) => {
        const src = s.floors[i - 1], f = s.floors[i];
        if (col === 'use') { f.use = src.use; f.mix = clone(src.mix || []); } else if (FILL_FIELDS.includes(col)) f[col] = src[col];
      }, { full: true });
      build({ focus: { id, col } });
    },
    toggleMix() {
      const id = Ops.sel();
      if (!id) { Toast.show('Select a floor first.', 'warn'); return; }
      const f = floors()[indexOf(id)];
      if (isMixed(f)) { toggleMix(id); return; }
      const sel = cellOf(id, 'use');
      if (sel) { sel.value = '__mix'; onUseChange(id, sel); }
    },
  };

  function fillPopover(anchor) {
    Pop.open(anchor, (close) => {
      const colSel = h('select', { class: 'fin', 'aria-label': 'Column to fill', style: 'text-align:left' }, ...FILL_FIELDS.map((c) => h('option', { value: c }, COLUMN_NAMES[c])));
      const count = h('input', { class: 'fin', type: 'text', inputmode: 'numeric', placeholder: 'all', 'aria-label': 'How many floors above, blank for all' });
      return h('div', { style: 'padding:8px;display:grid;gap:8px;min-width:240px' },
        h('div', { class: 'label' }, 'Fill up from the selected floor'),
        h('label', { class: 'field' }, h('span', {}, 'Column'), colSel),
        h('label', { class: 'field' }, h('span', {}, 'Floors above (blank = all)'), count),
        h('div', { class: 'pop-actions', style: 'padding:0' }, h('button', { class: 'btn solid sm', type: 'button', onclick: () => { close(); Ops.fill(colSel.value, parseNum(count.value) || 0); } }, 'Fill')));
    });
  }

  /* ---- toolbar ---- */
  function buildBar() {
    bar = $('sheetBar');
    bar.replaceChildren();
    const b = (id, text, ic, title, fn, selOnly = true) => {
      const el = h('button', { class: `btn${selOnly ? ' sel-only' : ''}${text ? '' : ' icon'}`, type: 'button', id, title, 'aria-label': title, onclick: fn });
      el.append(h('span', { html: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[ic]}</svg>`, style: 'display:contents' }));
      if (text) el.append(h('span', { class: 'btn-text' }, text));
      return el;
    };
    repeatInput = h('input', { class: 'fin', id: 'repeatN', type: 'text', inputmode: 'numeric', value: '3', 'aria-label': 'Number of copies', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); Ops.repeat(parseNum(repeatInput.value) || 0); } }, onfocus: () => { repeatInput.select(); } });
    const fillBtn = b('btnFill', 'Fill', 'fill', 'Fill a column up from the selected floor', () => fillPopover(fillBtn));
    fillBtn.setAttribute('aria-haspopup', 'menu'); fillBtn.setAttribute('aria-expanded', 'false');
    bar.append(
      b('btnAdd', 'Add', 'plus', 'Add a floor on top', () => Ops.addTop(), false),
      b('btnDup', 'Duplicate', 'copy', 'Duplicate the selected floor', () => Ops.duplicate()),
      b('btnDel', 'Delete', 'trash', 'Delete the selected floor', () => Ops.remove()),
      h('span', { class: 'sep' }),
      b('btnUp', '', 'up', 'Move the selected floor up one row, toward the ground', () => Ops.move(undefined, -1)),
      b('btnDown', '', 'down', 'Move the selected floor down one row, toward the roof', () => Ops.move(undefined, 1)),
      h('span', { class: 'sep' }),
      b('btnRepeat', 'Repeat', 'repeat', 'Repeat the selected floor this many more times', () => Ops.repeat(parseNum(repeatInput.value) || 0)),
      h('span', { class: 'rep' }, repeatInput),
      fillBtn,
      b('btnMix', 'Mix', 'mix', 'Split the selected floor between two or three uses', () => Ops.toggleMix()),
      );
  }
  function syncBar() {
    const id = Ops.sel();
    for (const el of bar.querySelectorAll('.sel-only')) el.disabled = !id;
    const i = id ? indexOf(id) : -1;
    if (id) { $('btnUp').disabled = i <= 0; $('btnDown').disabled = i >= floors().length - 1; }
  }

  /* ---- build and sync ---- */
  function build(opts = {}) {
    const active = document.activeElement;
    const keep = opts.focus === undefined ? null : opts.focus;
    const scrollTop = wrap.scrollTop;
    cells.clear();
    tbody.replaceChildren();
    const fl = floors();
    fl.forEach((f, i) => {
      const e = makeRow(f, i);
      tbody.append(e.tr);
      if (isMixed(f) && mixOpen === f.id) { e.mixTr = mixRow(f); tbody.append(e.mixTr); }
    });
    if (mixOpen && !fl.some((f) => f.id === mixOpen && isMixed(f))) mixOpen = null;
    empty.hidden = fl.length > 0;
    sync();
    wrap.scrollTop = scrollTop;
    if (keep) focusCell(keep.id, keep.col);
    else if (active && active.closest && active.closest('#sheetWrap') && document.activeElement === document.body) { /* focus lost with the old rows */ }
    if (opts.scroll) scrollToRow(opts.scroll);
  }
  function scrollToRow(id) {
    const e = cells.get(id);
    if (e) e.tr.scrollIntoView({ block: 'nearest' });
  }

  /** Updates everything that depends on the numbers, without touching an input that has focus. */
  function sync() {
    const st = Store.raw(), d = Derived.get();
    const sel = Select.get();
    d.levels.forEach((l, i) => {
      const f = st.floors[i], e = cells.get(f.id);
      if (!e) return;
      for (const col of COLS) {
        const el = e.inputs[col];
        if (!el || el.tagName !== 'INPUT' || el === document.activeElement) continue;
        el.value = valueText(f, col);
      }
      if (e.inputs.eff) e.inputs.eff.placeholder = trimNum(blendedEff(f), 1);
      if (isMixed(f) !== (e.inputs.use && e.inputs.use.tagName === 'BUTTON')) { fillUseCell(f, e, i); }
      else if (isMixed(f)) { const b = e.inputs.use; b.replaceChildren(mixBar(f), h('span', { class: 't', title: mixText(f) }, mixShort(f))); }
      else if (e.inputs.use && e.inputs.use.value !== f.use && e.inputs.use !== document.activeElement) e.inputs.use.value = f.use;
      e.idx.replaceChildren(h('span', { class: 'swatch', style: `background:${useColor(f.use)}` }), h('span', {}, String(i + 1), l.flags.length ? h('span', { class: 'flag-dot', title: `Breaks: ${l.flags.map(flagName).join(', ')}` }) : null));
      e.idx.title = l.flags.length ? `Floor ${i + 1} breaks: ${l.flags.map(flagName).join(', ')}` : `Floor ${i + 1}`;
      e.plate.textContent = l.gross > 0 ? `${fmtInt(l.w)} × ${fmtInt(l.d)}` : '—';
      e.plate.classList.toggle('flagged', l.flags.includes('buildable'));
      e.net.textContent = fmtInt(l.net);
      e.tr.classList.toggle('sel', f.id === sel);
      e.tr.classList.toggle('is-flag', l.flags.length > 0);
      e.tr.dataset.flags = l.flags.join(' ');
      if (e.mixTr) {
        const note = e.mixTr.querySelector('[data-role="mix-note"]');
        const total = f.mix.reduce((t, m) => t + m.pct, 0);
        if (note) note.textContent = `Shares ${fmtDec(total, 1)}${Math.abs(total - 100) > 0.05 ? '. They are scaled to add to 100.' : '.'}`;
      }
    });
    const M = d.metrics;
    tfoot.replaceChildren(h('tr', {}, h('td', {}), h('td', { colspan: '2' }, `${M.floors} floor${M.floors === 1 ? '' : 's'}`), h('td', { class: 'num' }, fmtInt(M.gross)), h('td', { class: 'num' }, fmtDec(M.height, 1)), h('td', {}), h('td', {}), h('td', {}), h('td', { class: 'num' }, fmtInt(M.net)), h('td', { 'data-role': 'sel-note' }, sel && indexOf(sel) >= 0 ? `${floors()[indexOf(sel)].name} selected` : '')));
    syncBar();
  }
  const flagName = (f) => ({ height: 'height limit', far: 'FAR', coverage: 'lot coverage', buildable: 'buildable area' }[f] || f);

  function markSelected(id, source) {
    for (const [fid, e] of cells) e.tr.classList.toggle('sel', fid === id);
    syncBar();
    const note = tfoot && tfoot.querySelector('[data-role="sel-note"]');
    if (note) note.textContent = id && indexOf(id) >= 0 ? `${floors()[indexOf(id)].name} selected` : '';
    if (id && source === '3d') scrollToRow(id);
  }

  function init() {
    wrap = $('sheetWrap');
    table = h('table', { class: 'sheet', id: 'sheet', 'aria-label': 'Floors, ground floor first' });
    const head = h('thead', {}, h('tr', {}, ...[['#', 'c-idx'], ['Level', ''], ['Use', ''], ['Gross sf', 'num'], ['F-F ft', 'num'], ['Eff %', 'num'], ['Aspect', 'num'], ['Plate ft', ''], ['Net sf', 'num'], ['Notes', '']]
      .map(([t, c]) => h('th', { class: c, title: ({ 'F-F ft': 'Floor-to-floor height in feet', 'Eff %': 'Net over gross. Blank uses the default of the use.', Aspect: 'Plate width over depth', 'Plate ft': 'Plate width × depth from the area and the aspect' })[t] || null }, t))));
    tbody = h('tbody'); tfoot = h('tfoot');
    const colgroup = h('colgroup', {}, ...['idx', 'name', 'use', 'gross', 'ftf', 'eff', 'asp', 'plate', 'net', 'notes'].map((k) => h('col', { class: `k-${k}` })));
    table.append(colgroup, head, tbody, tfoot);
    empty = h('div', { class: 'sheet-empty', hidden: true }, 'No floors yet. Add a floor, pick a preset, or import a CSV.');
    wrap.append(table, empty);
    buildBar();
    build();
    Select.onChange((id, source) => markSelected(id, source));
    Store.subscribe((meta) => { if (meta.full) build(); else sync(); });
  }
  return { init, build, sync, focusCell, Ops, cells: () => cells, mixOpen: () => mixOpen, openMix: (id) => { mixOpen = id; build(); }, parsePlate: (t) => PLATE_RE.exec(t) };
})();

/* ---- the tabs above the sheet ---- */
const Panel = (() => {
  let siteNote = null;
  function render() {
    const tab = uiPrefs.get('tab') === 'uses' ? 'uses' : 'site';
    const tabs = $('panelTabs'), body = $('topBody');
    Fields.reset();
    tabs.replaceChildren(...[['site', 'Site'], ['uses', 'Uses']].map(([id, text]) => h('button', {
      class: 'tab', type: 'button', role: 'tab', id: `tab-${id}`, 'aria-selected': String(tab === id), 'aria-controls': 'topBody',
      onclick: () => { uiPrefs.set('tab', id); if (uiPrefs.get('inputsOpen') === false) setOpen(true); render(); },
    }, text)));
    body.setAttribute('role', 'tabpanel'); body.setAttribute('aria-labelledby', `tab-${tab}`);
    if (tab === 'site') { const s = SitePanel.build(); siteNote = s.note; body.replaceChildren(s.root); SitePanel.syncNote(siteNote); }
    else { siteNote = null; body.replaceChildren(UsesPanel.build()); }
  }
  function setOpen(on) {
    uiPrefs.set('inputsOpen', on);
    $('topBody').hidden = !on;
    const b = $('panelCollapse');
    b.setAttribute('aria-expanded', String(on));
    b.title = on ? 'Hide the inputs above the sheet' : 'Show the inputs above the sheet';
  }
  function init() {
    $('panelCollapse').addEventListener('click', () => setOpen(uiPrefs.get('inputsOpen') === false));
    $('panelTabs').addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const next = (uiPrefs.get('tab') === 'uses') ? 'site' : 'uses';
      uiPrefs.set('tab', next); render(); $(`tab-${next}`).focus();
    });
    render();
    setOpen(uiPrefs.get('inputsOpen') !== false);
    Store.subscribe((meta) => {
      if (meta.full) render(); else { Fields.sync(); UsesPanel.syncDeletes(); }
      if (siteNote) SitePanel.syncNote(siteNote);
    });
  }
  return { init, render, setOpen };
})();
