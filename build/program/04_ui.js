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
    const st = Store.raw(), d = Derived.get(), L = d.limits, M = d.metrics, E = Env.get();
    const open = hud.dataset.collapsed === 'false';
    const unitsText = Object.values(M.units).map((u) => `${fmtInt(u.count)} ${u.label}`).join(' · ');
    const far = L.far, ht = L.height, cov = L.coverage, bd = L.buildable, pk = L.parking;
    const rows = [
      row('far', 'FAR', far.limit > 0 ? `${fmtDec(far.used, 2)} of ${fmtDec(far.limit, 2)}` : fmtDec(far.used, 2), E.farLeft === null ? null : (E.farLeft < -0.005 ? `${fmtDec(-E.farLeft, 2)} over` : `${fmtDec(E.farLeft, 2)} left`), far.state),
      row('height', 'Height', ht.limit > 0 ? `${fmtDec(ht.used, 1)} of ${fmtDec(ht.limit, 1)} ft` : `${fmtDec(ht.used, 1)} ft`, E.heightLeft === null ? null : (E.heightLeft < -0.05 ? `${fmtDec(-E.heightLeft, 1)} over` : `${fmtDec(E.heightLeft, 1)} left`), ht.state),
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
    const gapCell = (id, k, v, sub, over) => h('div', { class: `env-cell${over ? ' over' : ''}`, 'data-env': id }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, v), sub ? h('span', { class: 'sub' }, sub) : null);
    const signed = (v, unit, d) => (v < 0 ? `${fmtDec(-v, d)} ${unit} over` : `${fmtDec(v, d)} ${unit}`);
    const envBlock = h('div', { class: 'env-block', 'data-role': 'envelope' },
      h('div', { class: 'label' }, 'Zoning envelope and what is left'),
      h('div', { class: 'env-grid' },
        gapCell('far', 'FAR left', E.farLeft === null ? 'no limit' : fmtDec(E.farLeft, 2), E.gfaLeft === null ? null : signed(E.gfaLeft, 'sf', 0), E.farLeft !== null && E.farLeft < -0.005),
        gapCell('height', 'Height left', E.heightLeft === null ? 'no limit' : signed(E.heightLeft, 'ft', 1), null, E.heightLeft !== null && E.heightLeft < -0.05),
        gapCell('volume', 'Envelope', E.exists ? `${fmtInt(E.volume)} cf` : (E.hasFootprint ? 'needs a height limit' : 'no buildable area'), E.exists ? `${fmtInt(E.width)} × ${fmtInt(E.depth)} × ${fmtDec(E.height, 0)} ft` : null),
        gapCell('maxgfa', 'Max GFA', E.maxGfa === null ? 'no FAR limit' : `${fmtInt(E.maxGfa)} sf`, E.maxGfa === null ? null : `at FAR ${fmtDec(E.farLimit, 2)}`),
        gapCell('used', 'Volume used', E.volumeUsed === null ? '—' : `${fmtDec(E.volumeUsed * 100, 0)}%`, E.exists ? `${fmtInt(E.stackVolume)} cf in the stack` : null)));
    hud.replaceChildren(...[
      h('div', { class: 'hud-head2' }, h('span', { class: 'big' }, fmtInt(M.gfa), h('small', {}, 'sf counted GFA')), h('span', { class: 'label' }, `${M.floors} floor${M.floors === 1 ? '' : 's'}`)),
      h('div', { class: 'hud-sum' }, `${fmtDec(M.height, 1)} ft tall · ${fmtInt(M.gross)} sf gross · ${fmtInt(M.net)} sf net${unitsText ? ` · ${unitsText}` : ''}`),
      h('div', { 'data-role': 'limits' }, ...rows),
      h('div', { class: 'hud-chips', 'data-role': 'chips', 'aria-label': 'Limit status' }, ...[['FAR', far.state], ['HT', ht.state], ['COV', cov.state], ['FIT', bd.state], ['PKG', pk.state]].map(([k, st2]) => h('span', { class: 'badge', 'data-s': st2, title: `${k}: ${STATE_TEXT[st2]}` }, `${k} ${st2 === 'pass' ? '✓' : st2 === 'flag' ? '!' : '·'}`))),
      note,
      h('button', { class: 'hud-more', type: 'button', id: 'hudMore', 'aria-expanded': String(open), onclick: () => { const c = hud.dataset.collapsed === 'true'; hud.dataset.collapsed = c ? 'false' : 'true'; uiPrefs.set('hudOpen', c); render(); } },
        h('span', { html: '<svg class="caret" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4"/></svg>', style: 'display:contents' }), 'Totals by use'),
      h('div', { class: 'hud-body' }, envBlock, table)].filter(Boolean));
  }
  function summaryLine() {
    const d = Derived.get(), L = d.limits;
    return [['FAR', `${fmtDec(L.far.used, 2)}${L.far.limit > 0 ? ' / ' + fmtDec(L.far.limit, 2) : ''}`], ['Height', `${fmtDec(L.height.used, 1)} ft`], ['Coverage', `${fmtDec(L.coverage.used, 1)}%`], ['GFA', fmtSf(d.metrics.gfa)], ['Floors', String(d.metrics.floors)]];
  }
  return { render, summaryLine, init() { $('hud').dataset.collapsed = uiPrefs.get('hudOpen') ? 'false' : 'true'; render(); } };
})();

const Legend = (() => {
  /** A use swatch: outline plus translucent tint in blueprint, a solid chip in the light theme. */
  function swatch(color) {
    const bp = isBp();
    return h('span', { class: 'sw', style: bp ? `background:${hexA(UseTint.fill(color), 0.5)};box-shadow:inset 0 0 0 1.5px ${UseTint.line(color)}` : `background:${color}` });
  }
  function keyRow(kind, text) { return h('div', { class: 'lg-row' }, h('span', { class: `lg-line ${kind}` }), text); }
  function render() {
    const el = $('legend');
    if (!el) return;
    const st = Store.raw(), d = Derived.get(), vw = st.view, E = Env.get();
    const diagram = uiPrefs.get('style') !== 'model';
    const rows = [];      // the colors of the uses are the swatches in the program-mix card
    if (!diagram && d.levels.length) rows.push(h('div', { class: 'lg-row' }, swatch('#bfe6ff'), 'Stack (White style)'));
    if (d.levels.some((l) => l.flags.length)) rows.push(h('div', { class: 'lg-row' }, h('span', { class: 'sw', style: 'background:var(--flag-block)' }), 'Tinted: breaks a limit'));
    const keys = [];
    if (d.site.width > 0) { keys.push(keyRow('site', 'Property line')); if (d.build.ok) keys.push(keyRow('setback', 'Setback')); }
    if (st.site.height > 0) keys.push(keyRow('limit', 'Height limit'));
    if (vw.envelope && E.exists) keys.push(keyRow('env', 'Zoning envelope'));
    if (vw.dims) keys.push(keyRow('dim', 'Dimension'));
    if (vw.shadows) keys.push(keyRow('sun', 'Sun direction'));
    if (vw.streets.on) keys.push(keyRow('street', 'Street (generic)'));
    if (vw.neighbors) keys.push(keyRow('ctx', 'Neighbor (generic)'));
    const kids = [];
    if (keys.length || rows.length) kids.push(h('div', { class: 'label' }, 'Key'), h('div', { class: 'lg-cols' }, ...keys, ...rows));
    el.replaceChildren(...kids);
  }
  return { render, swatch };
})();

/** "#rrggbb" and an alpha as rgba(). */
function hexA(hex, a) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/* ---- program mix: one stacked bar of gross area by use, with percent and sf ---- */
const MixBar = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const VW = 300, BAR_Y = 20, BAR_H = 22;
  const svgEl = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v); if (text != null) e.textContent = text; return e; };
  function bar(mix) {
    const svg = svgEl('svg', { viewBox: `0 0 ${VW} 54`, class: 'mix-svg', role: 'img', 'aria-label': `Program mix by gross area: ${mix.segments.map((x) => `${x.name} ${x.pct} percent`).join(', ')}` });
    const bp = isBp();
    const ink = bp ? '#cfe9fb' : '#4e5763';
    // dimension string above the bar: ticks at both ends, the total in the middle
    svg.append(svgEl('path', { d: `M0.5 12H${VW - 0.5}M0.5 8V16M${VW - 0.5} 8V16`, class: 'mix-dim' }));
    svg.append(svgEl('path', { d: `M-2 15L3 9M${VW - 3} 15L${VW + 2} 9`, class: 'mix-dim' }));
    const tt = svgEl('text', { x: VW / 2, y: 9, 'text-anchor': 'middle', class: 'mix-dimtxt' }, `${fmtInt(mix.total)} SF GROSS`);
    svg.insertBefore(svgEl('rect', { x: VW / 2 - 62, y: 3, width: 124, height: 13, class: 'mix-dimbg' }), null);
    svg.append(tt);
    const uses = new Map(Store.raw().uses.map((u) => [u.id, u]));
    for (const seg of mix.segments) {
      const x = (seg.start / 100) * VW, w = (seg.exact / 100) * VW;
      const color = (uses.get(seg.id) || {}).color || '#999';
      svg.append(svgEl('rect', { x: x.toFixed(2), y: BAR_Y, width: Math.max(0.5, w).toFixed(2), height: BAR_H, fill: bp ? hexA(UseTint.fill(color), 0.55) : color, stroke: UseTint.line(color), 'stroke-width': 1.2, 'data-use': seg.id }));
      if (w >= 30) svg.append(svgEl('text', { x: (x + w / 2).toFixed(2), y: BAR_Y + BAR_H / 2 + 4, 'text-anchor': 'middle', class: 'mix-pct', fill: bp ? '#ffffff' : '#ffffff', 'data-pct': seg.id }, `${seg.pct}%`));
    }
    // ticks below the bar at every boundary
    let d = '';
    for (const seg of mix.segments) { const x = (seg.start / 100) * VW; d += `M${x.toFixed(2)} ${BAR_Y + BAR_H}v5`; }
    d += `M${VW - 0.5} ${BAR_Y + BAR_H}v5`;
    svg.append(svgEl('path', { d, stroke: ink, 'stroke-width': 1, fill: 'none', opacity: 0.8 }));
    return svg;
  }
  function render() {
    const el = $('mix');
    if (!el) return;
    const mix = StudyMod.mixBar(Store.raw(), Derived.get());
    const uses = new Map(Store.raw().uses.map((u) => [u.id, u]));
    const open = el.dataset.open !== 'false';
    el.replaceChildren(...[
      h('button', { class: 'mix-head', type: 'button', 'aria-expanded': String(open), id: 'mixToggle', onclick: () => { el.dataset.open = open ? 'false' : 'true'; uiPrefs.set('mixOpen', !open); render(); } },
        h('span', { class: 'label' }, 'Program mix'),
        h('span', { class: 'mix-sum' }, mix.total > 0 ? `${mix.segments.length} use${mix.segments.length === 1 ? '' : 's'}` : 'empty'),
        h('span', { html: '<svg class="caret" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4"/></svg>', style: 'display:contents' })),
      mix.total > 0 && open ? h('div', { class: 'mix-body' }, bar(mix),
        h('ul', { class: 'mix-list' }, ...mix.segments.map((x) => h('li', { 'data-use': x.id },
          h('span', { class: 'n' }, Legend.swatch((uses.get(x.id) || {}).color || '#999'), x.name), h('span', { class: 'p' }, `${x.pct}%`), h('span', { class: 's' }, `${fmtInt(x.gross)} SF`))))) : null,
      mix.total <= 0 && open ? h('div', { class: 'mix-body mix-empty' }, 'Add floor area to see the mix.') : null].filter(Boolean));
  }
  function init() {
    const el = $('mix');
    const pref = uiPrefs.get('mixOpen');
    const roomy = ($('viewport').clientHeight || 700) >= 620;
    el.dataset.open = String(pref === undefined || pref === null ? roomy : !!pref);
    render();
  }
  return { init, render };
})();

/* ---- title block, bottom-right: the mark, the project, the date, and the scale note ---- */
const TitleBlock = (() => {
  const dateText = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  function render() {
    const el = $('titleblock');
    if (!el) return;
    const info = Render.ready() ? Render.info() : { grid: { minor: 10, major: 50 } };
    const pj = ProjectUI && ProjectUI.doc ? ProjectUI.doc() : null;
    el.replaceChildren(
      h('div', { class: 'tb-r1' }, h('span', { class: 'tb-mark' }, 'CMRLM'), h('span', { class: 'tb-tool' }, 'PROGRAM STACK'), h('span', { class: 'tb-sheet' }, 'PS-01')),
      h('div', { class: 'tb-r2' }, h('span', { class: 'k' }, 'Project'), h('span', { class: 'v', title: Store.raw().name }, (pj ? pj.name : Store.raw().name).toUpperCase())),
      h('div', { class: 'tb-r3' },
        h('div', {}, h('span', { class: 'k' }, 'Date'), h('span', { class: 'v' }, dateText())),
        h('div', {}, h('span', { class: 'k' }, 'Scale'), h('span', { class: 'v' }, `NTS · GRID ${info.grid.minor}/${info.grid.major} FT`))));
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
    Layers.init();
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
    Render.refresh(); Legend.render(); MixBar.render(); sync();
  }
  return { init, sync, setStyle };
})();

/** The study toggles under the view buttons: labels, envelope, shadows, exploded, section cut. They write state.view (not an undo step). */
const Layers = (() => {
  const GLYPH = {
    labels: '<path d="M4 7h10l4 5-4 5H4z"/><path d="M8 12h.01"/>',
    envelope: '<path d="M4 8l8-4 8 4v8l-8 4-8-4z" stroke-dasharray="3 2.4"/><path d="M4 8l8 4 8-4M12 12v8" stroke-dasharray="3 2.4"/>',
    shadows: '<circle cx="8" cy="8" r="3"/><path d="M8 2.5v1.5M2.5 8H4M4.1 4.1l1 1M11.9 4.1l-1 1"/><path d="M12 20l3-8h6l-3 8z"/>',
    exploded: '<path d="M4 6l8-3 8 3-8 3z"/><path d="M4 12l8 3 8-3"/><path d="M4 18l8 3 8-3" stroke-dasharray="2.6 2.4"/>',
    cut: '<path d="M4 4v16M4 4h10l6 4v12H4"/><path d="M9 9l6 6M9 15l6-6"/>',
  };
  const DEFS = [
    ['labels', 'Labels', 'Floor callouts: level, use, and gross sf'],
    ['envelope', 'Envelope', 'Ghost zoning envelope: the largest volume the limits allow'],
    ['shadows', 'Shadows', 'Sun shadows (date, time, and place are in the Study tab)'],
    ['exploded', 'Exploded', 'Pull the floors apart by use group'],
    ['cut', 'Section', 'Section cut with poche'],
  ];
  const isOn = (v, k) => (k === 'cut' ? !!v.cut.on : !!v[k]);
  function toggle(key) {
    const was = isOn(Store.raw().view, key);
    Store.edit((st) => { if (key === 'cut') st.view.cut.on = !st.view.cut.on; else st.view[key] = !st.view[key]; }, { view: true });
    if (key === 'cut' && !was) Render.setView(Store.raw().view.cut.axis === 'x' ? 'side' : 'front', true);
    sync();
  }
  function init() {
    const host = $('layers');
    for (const [key, text, title] of DEFS) {
      host.append(h('button', { type: 'button', class: 'lyr', 'data-layer': key, 'aria-pressed': 'false', title, 'aria-label': title, onclick: () => toggle(key) },
        h('span', { html: `<svg viewBox="0 0 24 24" aria-hidden="true">${GLYPH[key]}</svg>`, style: 'display:contents' }), h('span', { class: 'lyr-t' }, text)));
    }
    Store.subscribe(() => sync());
    sync();
  }
  function sync() {
    const v = Store.raw().view;
    for (const b of document.querySelectorAll('#layers [data-layer]')) b.setAttribute('aria-pressed', String(isOn(v, b.dataset.layer)));
    Legend.render();
  }
  return { init, sync, toggle, defs: DEFS };
})();

/** Quick sun and section controls over the 3D view, bottom-right. They show only while the layer is on. */
const StudyStrip = (() => {
  let sunRow, cutRow, sunRange, sunText, sunSub, cutText, cutRange, axisBtns = {};
  const pf = (el) => { const min = Number(el.min), max = Number(el.max); el.style.setProperty('--pf', String(max > min ? (Number(el.value) - min) / (max - min) : 0)); };
  function init() {
    const host = $('strip');
    sunRange = h('input', { class: 'range', type: 'range', min: '300', max: '1260', step: '5', id: 'stripTime', 'aria-label': 'Time of day', oninput: () => { Store.edit((s) => { s.sun.minutes = Number(sunRange.value); }, { view: true, key: 'sun.minutes' }); } });
    sunText = h('span', { class: 'strip-v', id: 'stripTimeText' });
    sunSub = h('div', { class: 'strip-sub', id: 'stripSunSub' });
    sunRow = h('div', { class: 'strip-row', 'data-row': 'sun' }, h('div', { class: 'strip-line' }, h('span', { class: 'label' }, 'Sun'), sunRange, sunText), sunSub);
    cutRange = h('input', { class: 'range', type: 'range', step: '1', id: 'stripCut', 'aria-label': 'Section plane position', oninput: () => { Store.edit((s) => { s.view.cut.pos = Number(cutRange.value); }, { view: true, key: 'cut.pos' }); } });
    cutText = h('span', { class: 'strip-v', id: 'stripCutText' });
    const axis = h('div', { class: 'seg strip-axis', role: 'group', 'aria-label': 'Section plane direction' });
    for (const [a, t, title] of [['x', 'X', 'Cut across the east-west direction (look from the east)'], ['y', 'Y', 'Cut across the north-south direction (look from the south)']]) {
      axisBtns[a] = h('button', { type: 'button', 'aria-pressed': 'false', title, 'aria-label': title, 'data-axis': a, onclick: () => { Store.edit((s) => { s.view.cut.axis = a; s.view.cut.pos = 0; }, { view: true }); Render.setView(a === 'x' ? 'side' : 'front', true); } }, t);
      axis.append(axisBtns[a]);
    }
    cutRow = h('div', { class: 'strip-row', 'data-row': 'cut' }, h('div', { class: 'strip-line' }, h('span', { class: 'label' }, 'Cut'), axis, cutRange, cutText));
    host.append(sunRow, cutRow);
    Store.subscribe(() => sync());
    sync();
  }
  function sync() {
    const st = Store.raw(), vw = st.view, host = $('strip');
    if (!host) return;
    sunRow.hidden = !vw.shadows; cutRow.hidden = !vw.cut.on;
    host.hidden = sunRow.hidden && cutRow.hidden;
    if (vw.shadows) {
      sunRange.value = String(clamp(st.sun.minutes, 300, 1260)); pf(sunRange);
      sunText.textContent = SunMod.clockText(st.sun.minutes);
      const p = SunNow.get();
      sunSub.textContent = p ? (p.up ? `ALT ${fmtDec(p.altitude, 0)}° · AZ ${fmtDec(p.azimuth, 0)}° · ${st.sun.date || SunMod.todayISO()}` : 'SUN BELOW THE HORIZON') : '';
    }
    if (vw.cut.on) {
      const r = StudyMod.sectionRange(Derived.get().site, vw.cut.axis);
      cutRange.min = String(Math.floor(r.min)); cutRange.max = String(Math.ceil(r.max)); cutRange.value = String(clamp(vw.cut.pos, r.min, r.max)); pf(cutRange);
      cutText.textContent = fmtFtIn(clamp(vw.cut.pos, r.min, r.max));
      for (const a of ['x', 'y']) axisBtns[a].setAttribute('aria-pressed', String(vw.cut.axis === a));
    }
  }
  return { init, sync };
})();

/* ---- top bar and its menus ---- */
const Theme = (() => {
  function apply(name, save = true) {
    const t = name === 'light' ? 'light' : 'blueprint';
    document.documentElement.setAttribute('data-theme', t);
    if (save) uiPrefs.set('theme', t);
    const b = $('btnTheme'); if (b) { b.setAttribute('aria-pressed', String(t === 'blueprint')); b.title = t === 'blueprint' ? 'Blueprint. Switch to Light' : 'Light. Switch to Blueprint'; }
    if (Render.ready()) { Render.bumpTheme(); Render.refresh(); }
    try { Legend.render(); MixBar.render(); TitleBlock.render(); } catch (e) { /* the parts are not built yet at start-up */ }
  }
  return { apply, toggle: () => apply(themeName() === 'blueprint' ? 'light' : 'blueprint'), get: themeName };
})();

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
      h('p', { class: 'help' }, 'A rectangular site with the front on the south edge. Floors are above ground. The numbers are for early planning, not a code check.'),
      h('div', { class: 'help-h' }, 'Blueprint studies'),
      h('p', { class: 'help' }, 'Under the view buttons: Labels (level, use, gross sf), Envelope (the largest volume the limits allow, with the FAR and height left in the card), Shadows (the sun at a date, time, and place; set them in the Study tab), Exploded (floors pulled apart by use group), and Section (a movable cut with poche). Streets and neighbors are generic placeholders. The Theme button switches Blueprint and Light.')), { align: 'right' });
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
    const themeBtn = topBtn('btnTheme', 'Theme', { iconName: 'theme', text: false, title: 'Switch between Blueprint and Light' });
    themeBtn.addEventListener('click', () => Theme.toggle());
    $('tbHelp').append(themeBtn, help);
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
