/* ==========================================================================
   Program Stack: config and the inlined modules
   Spec: docs/program-stack-plan.md. Project section: docs/project-file-spec.md section 6.9.
   ========================================================================== */
const CONFIG = {
  tool: 'program',
  storageKey: 'program.options.v1',
  uiKey: 'program.ui.v1',
  schema: 1,
  projectSchema: 1,
  projectSaveMs: 1000,
  maxFloors: 150,
};

const TEST_MODE = /[?&]test\b/.test(location.search);

//@@MODULES@@

const {
  compute, defaultState, normalizeState, setSiteField, buildable, plateSize, splitsOf, isMixed, effFor, useOf, makeUse,
  repeatFloor, duplicateFloor, insertFloor, deleteFloor, moveFloor, fillUp, makeFloor, renumber, applyMassing, FILL_FIELDS, BASES, MAX_MIX,
} = CalcMod;

/* ---- small helpers used by every part ---- */
const $ = (id) => document.getElementById(id);
const clone = (v) => JSON.parse(JSON.stringify(v));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const fmtInt = (v) => Math.round(v).toLocaleString('en-US');
const fmtDec = (v, d = 1) => (Math.round(v * 10 ** d) / 10 ** d).toLocaleString('en-US', { maximumFractionDigits: d });
const fmtFt = (v) => `${fmtDec(v, 1)} ft`;
const fmtSf = (v) => `${fmtInt(v)} sf`;

/** A Storage-like object in memory. Test mode uses it so a ?test visit never touches the saved options or projects. */
function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, clear: () => m.clear(), get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null };
}

/** h('div', { class: 'x', onclick: fn }, child, ...) */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
const ICONS = {
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
  chev: '<path d="M2 4l4 4 4-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  repeat: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
  fill: '<path d="M12 4v12M7 11l5 5 5-5M5 20h14"/>',
  mix: '<path d="M4 6h16M4 12h10M4 18h6"/>',
  theme: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7M12 17h.01"/>',
  export: '<path d="M12 3v12M7 8l5-5 5 5M5 21h14"/>',
  stack: '<path d="M3 8l9-4 9 4-9 4-9-4z"/><path d="M3 12l9 4 9-4M3 16l9 4 9-4"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
};
const icon = (name) => h('span', { html: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`, style: 'display:contents' });

/* ---- the per-viewer choices that survive a reload (style, open tab). Never needed: every access is guarded. ---- */
const uiPrefs = (() => {
  let data = { style: 'diagram', tab: 'site', inputsOpen: true, hudOpen: false, theme: 'blueprint' };
  if (!TEST_MODE) { try { const raw = localStorage.getItem(CONFIG.uiKey); if (raw) data = { ...data, ...JSON.parse(raw) }; } catch (e) { /* blocked storage */ } }
  return {
    get: (k) => data[k],
    set: (k, v) => { data[k] = v; if (TEST_MODE) return; try { localStorage.setItem(CONFIG.uiKey, JSON.stringify(data)); } catch (e) { /* blocked storage */ } },
  };
})();

/* ---- toasts, popovers, and a confirm box ---- */
const Toast = (() => {
  function show(message, kind = '', ms = 4500, action) {
    const host = $('toasts');
    if (!host) return null;
    const el = h('div', { class: `toast ${kind}` }, message);
    if (action) el.append(' ', h('button', { class: 'btn sm', type: 'button', style: 'min-height:32px;color:inherit;text-decoration:underline;padding:0 6px', onclick: () => { action.run(); el.remove(); } }, action.label));
    host.append(el);
    if (ms > 0) setTimeout(() => el.remove(), ms);
    return el;
  }
  return { show };
})();

const Pop = (() => {
  let current = null;
  function close() {
    if (!current) return;
    const { el, anchor, onClose } = current;
    current = null;
    el.remove();
    if (anchor) anchor.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onDoc, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', close);
    if (onClose) onClose();
  }
  function onDoc(e) { if (current && !current.el.contains(e.target) && !(current.anchor && current.anchor.contains(e.target))) close(); }
  function onKey(e) { if (e.key === 'Escape' && current) { const a = current.anchor; close(); if (a) a.focus(); e.stopPropagation(); } }
  /** Opens a popover under `anchor`. `content` is an element or a function that returns one. Returns the element. */
  function open(anchor, content, { align = 'left', className = '' } = {}) {
    const same = current && current.anchor === anchor;
    close();
    if (same) return null;
    const el = h('div', { class: `pop ${className}`, role: 'menu' });
    el.append(typeof content === 'function' ? content(close) : content);
    document.body.append(el);
    const r = anchor.getBoundingClientRect();
    const w = el.offsetWidth;
    let left = align === 'right' ? r.right - w : r.left;
    left = clamp(left, 8, Math.max(8, window.innerWidth - w - 8));
    el.style.left = `${left}px`;
    el.style.top = `${Math.min(r.bottom + 6, window.innerHeight - 80)}px`;
    anchor.setAttribute('aria-expanded', 'true');
    current = { el, anchor };
    setTimeout(() => { document.addEventListener('pointerdown', onDoc, true); document.addEventListener('keydown', onKey, true); }, 0);
    window.addEventListener('resize', close);
    return el;
  }
  return { open, close, isOpen: () => !!current, el: () => (current ? current.el : null) };
})();

function menuItem({ label, hint, tick, disabled, onclick }) {
  return h('button', { class: 'pop-item', type: 'button', role: 'menuitem', disabled: !!disabled, onclick: () => { Pop.close(); if (onclick) onclick(); } },
    tick === undefined ? null : h('span', { class: 'tick' }, tick ? '✓' : ''),
    h('span', { class: 'grow' }, label, hint ? h('small', {}, hint) : null));
}

function topBtn(id, label, { iconName, text = true, title, menu = false } = {}) {
  const b = h('button', { class: `btn${text ? ' has-text' : ''}${menu ? ' menu-btn' : ''}`, type: 'button', id, title: title || label, 'aria-label': title || label, ...(menu ? { 'aria-haspopup': 'menu', 'aria-expanded': 'false' } : {}) });
  if (iconName) b.append(h('span', { html: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[iconName]}</svg>`, style: 'display:contents' }));
  if (text) b.append(h('span', { class: 'btn-text' }, label));
  if (menu) b.append(h('span', { html: `<svg class="chev" viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor">${ICONS.chev}</svg>`, style: 'display:contents' }));
  return b;
}
