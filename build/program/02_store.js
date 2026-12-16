/* ==========================================================================
   Store: the working state, undo and redo
   `edit(fn, { key })` changes a copy of the state with fn(draft). Edits with the same key within 1.5 s share one undo step
   (typing into one cell). `replace` makes one undo step too. Subscribers get { full } : true when the page must rebuild the sheet.
   ========================================================================== */
const Store = (() => {
  let state = defaultState();
  const past = [], future = [];
  let lastKey = null, lastAt = 0, version = 0;
  const subs = new Set();
  const LIMIT = 120;

  function notify(meta) { version++; for (const fn of [...subs]) { try { fn(meta); } catch (e) { console.error(e); } } }
  function pushPast() { past.push(JSON.stringify(state)); if (past.length > LIMIT) past.shift(); future.length = 0; }

  const api = {
    raw: () => state,
    snapshot: () => clone(state),
    version: () => version,
    subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn); },
    edit(fn, { key = null, full = false, view = false } = {}) {
      const draft = clone(state);
      const res = fn(draft);
      const next = res && typeof res === 'object' ? res : draft;
      if (JSON.stringify(next) === JSON.stringify(state)) return false;
      if (view) { state = next; notify({ full, view: true }); return true; }      // what the 3D view shows is not an undo step
      const now = Date.now();
      if (!(key && key === lastKey && now - lastAt < 1500)) pushPast();
      lastKey = key; lastAt = now;
      state = next;
      notify({ full });
      return true;
    },
    /** A new whole state (preset, option, CSV, massing). One undo step unless `history` is false. */
    replace(next, { history = true } = {}) {
      if (history) pushPast(); else { past.length = 0; future.length = 0; }
      lastKey = null;
      state = next;
      notify({ full: true, replaced: true });
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    undo() {
      if (!past.length) return false;
      future.push(JSON.stringify(state));
      const keep = { view: state.view, sun: state.sun };
      state = Object.assign(JSON.parse(past.pop()), keep);       // undo changes the sheet, not the view settings
      lastKey = null;
      notify({ full: true, undo: true });
      return true;
    },
    redo() {
      if (!future.length) return false;
      past.push(JSON.stringify(state));
      const keep = { view: state.view, sun: state.sun };
      state = Object.assign(JSON.parse(future.pop()), keep);
      lastKey = null;
      notify({ full: true, undo: true });
      return true;
    },
    depth: () => ({ undo: past.length, redo: future.length }),
    breakCoalesce: () => { lastKey = null; },
  };
  return api;
})();

const Derived = (() => {
  let cache = null, ver = -1;
  return {
    get() {
      if (ver !== Store.version() || !cache) { cache = compute(Store.raw()); ver = Store.version(); }
      return cache;
    },
  };
})();

/** The zoning envelope and the gap to the stack, for the current state (cached with Derived). */
const Env = (() => {
  let cache = null, ver = -1;
  return {
    get() {
      if (ver !== Store.version() || !cache) { cache = StudyMod.envelope(Store.raw(), Derived.get()); ver = Store.version(); }
      return cache;
    },
  };
})();

/** The sun for the current inputs (date "" means today). Cached with the store version. */
const SunNow = (() => {
  let cache = null, ver = -1;
  return {
    get() {
      if (ver !== Store.version() || cache === null) {
        const s = Store.raw().sun;
        cache = SunMod.sunPosition({ lat: s.lat, lon: s.lon, date: s.date || SunMod.todayISO(), minutes: s.minutes, tz: s.tz, dst: s.dst }) || false;
        ver = Store.version();
      }
      return cache || null;
    },
  };
})();
