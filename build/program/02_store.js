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
    edit(fn, { key = null, full = false } = {}) {
      const draft = clone(state);
      const res = fn(draft);
      const next = res && typeof res === 'object' ? res : draft;
      if (JSON.stringify(next) === JSON.stringify(state)) return false;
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
      state = JSON.parse(past.pop());
      lastKey = null;
      notify({ full: true, undo: true });
      return true;
    },
    redo() {
      if (!future.length) return false;
      past.push(JSON.stringify(state));
      state = JSON.parse(future.pop());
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
