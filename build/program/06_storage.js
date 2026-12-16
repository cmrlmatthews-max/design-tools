/* ==========================================================================
   Options (saved options and the autosave, through src/shared/storage.js), presets, and the CSV file actions
   ========================================================================== */
const Options = (() => {
  const storage = StorageMod.createStorage({
    key: CONFIG.storageKey, schema: CONFIG.schema, migrate: (s) => s, filePrefix: 'program-options', storage: TEST_MODE ? memoryStorage() : undefined,
    onNotice: (message) => Toast.show(message, 'warn', 7000),
  });
  let currentId = null, savedPrint = null, held = false;
  const fingerprint = (s) => JSON.stringify({ ...s, name: '' });

  function syncDirty() {
    const dot = $('unsavedDot');
    const dirty = !currentId || savedPrint !== fingerprint(Store.raw());
    if (dot) dot.hidden = !dirty;
    return dirty;
  }
  function link(id, state) { currentId = id || null; savedPrint = currentId ? fingerprint(state || Store.raw()) : null; syncDirty(); }

  function load(id) {
    const rec = storage.get(id);
    if (!rec) { Toast.show('That option is gone.', 'warn'); return false; }
    Store.replace(normalizeState(rec.state));
    link(id, Store.raw());
    afterLoad(`Opened “${rec.name}”.`);
    return true;
  }
  function afterLoad(message) {
    Select.set(null);
    Render.flush(); Render.setView('iso', false);
    Toast.show(`${message} Undo brings back the sheet you had.`, '', 4000);
  }
  function save() {
    const st = Store.snapshot();
    if (currentId && storage.get(currentId)) { storage.update(currentId, st, st.name); link(currentId, st); Toast.show(`Updated “${st.name}”.`); return currentId; }
    return saveNew();
  }
  function saveNew() {
    const st = Store.snapshot();
    const name = StorageMod.uniqueName(st.name, storage.list().map((o) => o.name));
    if (name !== st.name) Store.edit((s) => { s.name = name; }, { full: true });
    const id = storage.save(Store.snapshot(), name);
    link(id, Store.raw());
    Toast.show(`Saved “${name}”.`);
    return id;
  }
  function remove(id) {
    const rec = storage.get(id);
    if (!rec) return;
    storage.remove(id);
    if (id === currentId) link(null);
    Toast.show(`Deleted “${rec.name}”.`);
  }
  function loadPreset(id) {
    const s = PresetsMod.presetState(id);
    if (!s) return false;
    s.view = clone(Store.raw().view); s.sun = clone(Store.raw().sun);       // a preset is a sheet and a site, not a view
    Store.replace(s);
    link(null);
    afterLoad(`Loaded “${s.name}”.`);
    return true;
  }
  function newBlank() {
    const s = normalizeState({ name: 'Untitled', site: Store.raw().site, uses: Store.raw().uses, floors: [], view: Store.raw().view, sun: Store.raw().sun });
    Store.replace(s);
    link(null);
    Select.set(null);
    Render.flush(); Render.setView('iso', false);
    Toast.show('Empty sheet. Add a floor to start.', '', 3500);
  }

  function init({ restore = true } = {}) {
    held = !restore;
    let state = null;
    if (restore) { const a = storage.loadAutosave(); if (a) state = normalizeState(a); }
    Store.replace(state || PresetsMod.presetState('podium-multifamily'), { history: false });
    Store.subscribe(() => { syncDirty(); if (!held) storage.autosave(Store.raw()); });
    window.addEventListener('pagehide', () => { if (!held) storage.flush(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && !held) storage.flush(); });
    syncDirty();
  }
  return {
    init, save, saveNew, load, remove, loadPreset, newBlank, syncDirty,
    list: () => storage.list(), currentId: () => currentId, hold: (on) => { held = !!on; },
    hasUnsaved: () => syncDirty(),
  };
})();

const Exports = (() => {
  const slug = (n) => String(n || 'program').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'program';
  const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  function csvText() { return CsvMod.toCsv(Store.raw()); }
  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: filename });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  function downloadCsv() {
    const name = `${slug(Store.raw().name)}-program-${stamp()}.csv`;
    download(new Blob([csvText()], { type: 'text/csv' }), name);
    Toast.show(`Saved ${name}.`);
  }
  /** Reads CSV text into the sheet. One undo step. Returns { ok, message }. */
  function importText(text) {
    let res;
    try { res = CsvMod.fromCsv(text, Store.raw()); } catch (e) { Toast.show(e.message || 'The file could not be read.', 'bad', 6000); return { ok: false, message: e.message }; }
    Store.replace(res.state);
    Select.set(null);
    Render.flush(); Render.setView('iso', false);
    const extra = [res.added.length ? `New uses: ${res.added.join(', ')}.` : '', res.warnings.length ? `${res.warnings.length} row${res.warnings.length === 1 ? '' : 's'} skipped or fixed. ${res.warnings[0]}` : ''].filter(Boolean).join(' ');
    Toast.show(`Read ${res.count} floor${res.count === 1 ? '' : 's'} from the file. ${extra}`.trim(), res.warnings.length ? 'warn' : '', 7000);
    return { ok: true, message: '', count: res.count, warnings: res.warnings, added: res.added };
  }
  function init() {
    $('csvFile').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      if (f.size > 2 * 1024 * 1024) { Toast.show('That file is too large for a floor sheet.', 'bad'); return; }
      importText(await f.text());
    });
  }
  return { init, csvText, downloadCsv, importText, filename: () => `${slug(Store.raw().name)}-program-${stamp()}.csv` };
})();
