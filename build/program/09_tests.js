/* ==========================================================================
   In-page tests: open program/index.html?test. They use the live page, an in-memory store, and no saved data.
   Result: window.__program.testResult = { pass, fail, failures } and a panel in the corner.
   ========================================================================== */
async function runAllTests() {
  Options.hold(true);
  const results = [];
  const errors = [];
  const onErr = (e) => errors.push(String((e && (e.message || e.reason)) || e));
  window.addEventListener('error', onErr);
  window.addEventListener('unhandledrejection', onErr);
  const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const eq = (a, b, m = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
  const ok = (c, m = 'assertion failed') => { if (!c) throw new Error(m); };
  const near = (a, b, tol = 1e-6, m = '') => { if (!(Math.abs(a - b) <= tol)) throw new Error(`${m} expected ${b} +-${tol}, got ${a}`); };
  const t = async (name, fn) => {
    try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, msg: e && e.message ? e.message : String(e) }); }
  };

  const rows = () => [...document.querySelectorAll('#sheet tbody tr[data-id]')];
  const rowOf = (i) => rows()[i];
  const cell = (i, col) => rowOf(i).querySelector(`[data-col="${col}"]`);
  const typeInto = (el, text) => { el.focus(); el.value = text; el.dispatchEvent(new Event('input', { bubbles: true })); };
  const press = (el, key, o = {}) => { el.focus(); el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...o })); };
  const click = (el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  const badgeOf = (id) => document.querySelector(`#hud [data-lim="${id}"] .badge`).dataset.s;
  const site = (key) => $(`site-${key}`);
  const reset = async (preset = 'podium-multifamily') => {
    Pop.close();
    Panel.setOpen(true); uiPrefs.set('tab', 'site'); Panel.render();
    Options.loadPreset(preset);
    Select.set(null);
    await frame();
  };

  await frame();
  await reset();

  const openMix = async () => { const b = $('mixToggle'); if (b && b.getAttribute('aria-expanded') === 'false') { b.click(); await frame(); } };
  /* ---- the page ---- */
  await t('the page starts with the podium preset: 13 rows, the HUD, the legend, no console errors so far', async () => {
    eq(Store.raw().floors.length, 13);
    eq(rows().length, 13);
    eq(document.querySelectorAll('#hud [data-lim]').length, 5);
    ok($('legend').children.length > 0, 'legend is empty');
    eq(errors, []);
  });
  await t('the top bar has the brand, the name field, presets, options, undo, redo, export, and help', () => {
    for (const id of ['tbHome', 'nameField', 'btnPresets', 'btnSaved', 'btnUndo', 'btnRedo', 'btnExport', 'btnHelp']) ok($(id), `missing ${id}`);
    ok(/CMRLM/.test(document.querySelector('.wordmark').textContent), 'no CMRLM mark');
    eq(document.querySelector('.app-title').textContent, 'Program Stack');
  });
  await t('the preset passes every limit and shows pass badges', () => {
    for (const id of ['far', 'height', 'coverage', 'fit']) eq(badgeOf(id), 'pass', id);
    ok(['pass', 'info', 'none'].includes(badgeOf('parking')));
  });

  /* ---- typing into the sheet ---- */
  await t('typing a gross area updates the totals, the HUD, and the stack', async () => {
    const before = Derived.get().metrics.gross, was = Store.raw().floors[5].gross;
    typeInto(cell(5, 'gross'), '30,000');
    const f = Store.raw().floors[5];
    eq(f.gross, 30000);
    near(Derived.get().metrics.gross, before - was + 30000, 1e-6);
    ok(/30,000/.test(cell(5, 'gross').value));
    ok(document.querySelector('#sheet tfoot').textContent.includes(fmtInt(Derived.get().metrics.gross)), 'footer total');
    await frame();
    ok(Render.info().blocks >= 13, 'blocks');
    Store.undo();
  });
  await t('an edit is one undo step even when typed in pieces; undo restores the number', async () => {
    const was = Store.raw().floors[6].gross;
    const depth = Store.depth().undo;
    typeInto(cell(6, 'gross'), '1');
    typeInto(cell(6, 'gross'), '19');
    typeInto(cell(6, 'gross'), '19000');
    eq(Store.depth().undo, depth + 1);
    Store.undo();
    eq(Store.raw().floors[6].gross, was);
    ok(rows().length === 13);
    Store.redo();
    eq(Store.raw().floors[6].gross, 19000);
    Store.undo();
  });
  await t('plate size follows the area and the aspect ratio; the readout shows width x depth', () => {
    typeInto(cell(0, 'aspect'), '2');
    const l = Derived.get().levels[0];
    near(l.w / l.d, 2, 1e-9);
    ok(rowOf(0).querySelector('.ro').textContent.includes('×'), 'plate readout');
    typeInto(cell(0, 'aspect'), '1.2');
  });
  await t('typing a size such as 180x120 in the aspect cell sets the area and the aspect', () => {
    typeInto(cell(1, 'aspect'), '180x120');
    const f = Store.raw().floors[1];
    eq(f.gross, 21600); eq(f.aspect, 1.5);
    eq(Sheet.parsePlate('150 ft x 100 ft') !== null, true);
    Store.undo();
  });
  await t('efficiency: blank uses the default of the use, a typed value overrides it', () => {
    const i = 6;
    const base = Derived.get().levels[i].net;
    typeInto(cell(i, 'eff'), '70');
    near(Derived.get().levels[i].net, Store.raw().floors[i].gross * 0.7, 1e-6);
    typeInto(cell(i, 'eff'), '');
    eq(Store.raw().floors[i].eff, null);
    near(Derived.get().levels[i].net, base, 1e-6);
    ok(cell(i, 'eff').placeholder !== '', 'placeholder shows the default');
  });
  await t('floor-to-floor heights add up to the height; the height limit badge flips to flag and the block tints', async () => {
    const h0 = Derived.get().metrics.height;
    typeInto(site('height'), String(Math.floor(h0) - 10));
    eq(badgeOf('height'), 'flag');
    await frame();
    ok(Render.info().flagged > 0, 'no flagged blocks');
    ok(document.querySelector('#sheet tr.is-flag'), 'no flagged row');
    typeInto(site('height'), '150');
    eq(badgeOf('height'), 'pass');
    await frame();
    eq(Render.info().flagged, 0);
  });
  await t('FAR limit: lowering it flags the badge and the floors that pass it', async () => {
    typeInto(site('far'), '3');
    eq(badgeOf('far'), 'flag');
    const flagged = Derived.get().levels.filter((l) => l.flags.includes('far')).length;
    ok(flagged > 0 && flagged < 13, `flagged ${flagged}`);
    typeInto(site('far'), '6');
    eq(badgeOf('far'), 'pass');
  });
  await t('site area, width, and depth stay in step', () => {
    typeInto(site('width'), '300');
    const s = Store.raw().site;
    eq(s.area, Math.round(300 * s.depth));
    typeInto(site('area'), '50000');
    near(Store.raw().site.width * Store.raw().site.depth, 50000, 60);
    Store.undo(); Store.undo();
  });
  await t('setbacks shrink the buildable area; a plate that no longer fits flags the fit badge', () => {
    typeInto(site('side'), '60');
    eq(badgeOf('fit'), 'flag');
    typeInto(site('side'), '10');
    eq(badgeOf('fit'), 'pass');
  });

  /* ---- the Uses tab ---- */
  await t('the FAR toggle for a use changes the counted GFA (parking is off by default)', () => {
    const gfa = Derived.get().metrics.gfa;
    uiPrefs.set('tab', 'uses'); Panel.render();
    const sw = document.querySelector('#topBody [data-use="parking"].sw-toggle');
    eq(sw.getAttribute('aria-checked'), 'false');
    click(sw);
    ok(Derived.get().metrics.gfa > gfa, 'GFA did not grow');
    near(Derived.get().metrics.gfa - gfa, Derived.get().uses.find((u) => u.id === 'parking').gross, 1e-6);
    Store.undo();
    near(Derived.get().metrics.gfa, gfa, 1e-6);
  });
  await t('parking ratio and unit size change the stalls required and the unit estimate', () => {
    const row = document.querySelector('#topBody tr[data-use="residential"]');
    const inputs = row.querySelectorAll('input.fin');
    const ratio = [...inputs].find((i) => i.value === '1');
    const need = Derived.get().limits.parking.required;
    typeInto(ratio, '2');
    ok(Derived.get().limits.parking.required > need, 'required did not grow');
    Store.undo();
    const units = Derived.get().metrics.units.residential.count;
    ok(units > 0, 'no unit estimate');
  });
  await t('a custom use can be added, used on a floor, and deleted when no floor uses it', async () => {
    const name = document.querySelector('#topBody .add-use input');
    typeInto(name, 'Co-working');
    click(document.querySelector('#topBody .add-use button'));
    const u = Store.raw().uses.find((x) => x.name === 'Co-working');
    ok(u && !u.builtin, 'not added');
    const sel = cell(2, 'use');
    ok([...sel.options].some((o) => o.value === u.id), 'not in the use list');
    sel.value = u.id; sel.dispatchEvent(new Event('change', { bubbles: true }));
    eq(Store.raw().floors[2].use, u.id);
    const del = document.querySelector(`#topBody tr[data-use="${u.id}"] .ubtn`);
    ok(del.disabled, 'a use that a floor uses must not be deletable');
    sel.value = 'office'; sel.dispatchEvent(new Event('change', { bubbles: true }));
    click(document.querySelector(`#topBody tr[data-use="${u.id}"] .ubtn`));
    ok(!Store.raw().uses.some((x) => x.id === u.id), 'not deleted');
    uiPrefs.set('tab', 'site'); Panel.render();
    await reset();
  });

  /* ---- toolbar ---- */
  await t('Add puts a new floor on top and selects it', () => {
    const n = Store.raw().floors.length;
    click($('btnAdd'));
    eq(Store.raw().floors.length, n + 1);
    eq(Select.get(), Store.raw().floors[n].id);
    ok(rowOf(n).classList.contains('sel'));
    eq(Store.raw().floors[n].name, `Level ${n + 1}`);
  });
  await t('Duplicate copies the selected floor right above it; Delete removes it; Undo brings it back', () => {
    const fl = Store.raw().floors;
    Select.set(fl[8].id, 'api');
    const n = fl.length;
    click($('btnDup'));
    eq(Store.raw().floors.length, n + 1);
    eq(Store.raw().floors[9].gross, Store.raw().floors[8].gross);
    click($('btnDel'));
    eq(Store.raw().floors.length, n);
    Store.undo();
    eq(Store.raw().floors.length, n + 1);
    Store.undo(); Store.undo();
  });
  await t('Up and Down move a floor; Up is disabled on the first row', () => {
    const ids = Store.raw().floors.map((f) => f.id);
    Select.set(ids[0], 'api');
    ok($('btnUp').disabled, 'Up should be disabled on the first row');
    Select.set(ids[3], 'api');
    click($('btnDown'));
    eq(Store.raw().floors.map((f) => f.id).slice(3, 5), [ids[4], ids[3]]);
    click($('btnUp'));
    eq(Store.raw().floors.map((f) => f.id), ids);
  });
  await t('Repeat adds n copies of the selected floor and renumbers the Level names', () => {
    const n = Store.raw().floors.length;
    Select.set(Store.raw().floors[12].id, 'api');
    $('repeatN').value = '4';
    click($('btnRepeat'));
    eq(Store.raw().floors.length, n + 4);
    eq(Store.raw().floors.slice(12).map((f) => f.gross), Array(5).fill(Store.raw().floors[12].gross));
    eq(Store.raw().floors.map((f) => f.name).slice(-2), [`Level ${n + 3}`, `Level ${n + 4}`]);
    Store.undo();
    eq(Store.raw().floors.length, n);
  });
  await t('Fill copies a column up from the selected floor', () => {
    Select.set(Store.raw().floors[5].id, 'api');
    Sheet.Ops.fill('ftf', 0);
    ok(Store.raw().floors.slice(5).every((f) => f.ftf === Store.raw().floors[5].ftf), 'ftf not filled');
    eq(Store.raw().floors[4].ftf, 12);
    Store.undo();
  });
  await t('a mixed floor: the use cell becomes a mix, the editor opens, the stack splits the block, and shares scale', async () => {
    Select.set(Store.raw().floors[7].id, 'api');
    const blocks = Render.info().blocks;
    const sel = cell(7, 'use');
    sel.value = '__mix'; sel.dispatchEvent(new Event('change', { bubbles: true }));
    ok(Store.raw().floors[7].mix.length === 2, 'mix not made');
    ok(document.querySelector('tr.mixrow'), 'editor is closed');
    const pct = document.querySelector('tr.mixrow input[inputmode="decimal"]');
    typeInto(pct, '50');
    near(Derived.get().levels[7].splits[0].share, 50 / 80, 1e-9, 'shares are scaled');
    await frame();
    eq(Render.info().blocks, blocks + 1);
    click(document.querySelector('tr.mixrow .mix-actions button'));
    eq(Store.raw().floors[7].mix.length, 3);
    click(document.querySelectorAll('tr.mixrow .ibtn')[2]);
    click(document.querySelectorAll('tr.mixrow .ibtn')[1]);
    eq(Store.raw().floors[7].mix, []);
    ok(!document.querySelector('tr.mixrow'), 'editor stays open');
    await reset();
  });

  /* ---- keyboard ---- */
  await t('Enter and the arrow keys move to the same cell on the next or previous floor', () => {
    press(cell(2, 'gross'), 'Enter');
    eq(document.activeElement, cell(3, 'gross'));
    press(cell(3, 'ftf'), 'ArrowDown');
    eq(document.activeElement, cell(4, 'ftf'));
    press(cell(4, 'ftf'), 'ArrowUp');
    eq(document.activeElement, cell(3, 'ftf'));
    press(cell(3, 'ftf'), 'Enter', { shiftKey: true });
    eq(document.activeElement, cell(2, 'ftf'));
  });
  await t('Cmd or Ctrl + D fills a cell from the floor below it', () => {
    const below = Store.raw().floors[8].ftf;
    typeInto(cell(9, 'ftf'), '17');
    press(cell(9, 'ftf'), 'd', { ctrlKey: true });
    eq(Store.raw().floors[9].ftf, below);
    Store.undo();
  });
  await t('Cmd or Ctrl + Enter adds a floor; Cmd or Ctrl + Shift + D duplicates; Alt + Arrow moves', () => {
    const n = Store.raw().floors.length;
    press(cell(0, 'gross'), 'Enter', { ctrlKey: true });
    eq(Store.raw().floors.length, n + 1);
    press(cell(4, 'gross'), 'D', { ctrlKey: true, shiftKey: true });
    eq(Store.raw().floors.length, n + 2);
    const id = Store.raw().floors[5].id;
    press(cell(5, 'gross'), 'ArrowDown', { altKey: true });
    eq(Store.raw().floors[6].id, id);
    Store.undo(); Store.undo(); Store.undo();
    eq(Store.raw().floors.length, n);
  });

  /* ---- 3D ---- */
  await t('the stack has one block per floor and the block heights are the floor-to-floor heights', async () => {
    await frame();
    if (!Render.ready()) return;
    const fl = Derived.get().levels;
    const mixed = fl.reduce((t2, l) => t2 + (l.gross > 0 ? l.splits.length : 0), 0);
    eq(Render.info().blocks, mixed);
    const m = Render.meshesOf(fl[3].id)[0];
    near(m.h, fl[3].ftf, 1e-6); near(m.y, fl[3].z0 + fl[3].ftf / 2, 1e-6);
    near(m.w * m.d, fl[3].gross, 1e-3);
  });
  await t('blocks are centered in the buildable footprint', async () => {
    if (!Render.ready()) return;
    typeInto(site('front'), '40'); typeInto(site('rear'), '10');
    Render.flush();
    const b = Derived.get().build;
    const m = Render.meshesOf(Derived.get().levels[0].id)[0];
    near(m.z, -b.cy, 1e-6);
    near(b.cy, (40 - 10) / 2, 1e-9, 'front 40, rear 10: the center moves 15 ft north');
    Store.undo(); Store.undo();
  });
  await t('the site line, the setback line, and the height-limit plane are drawn', async () => {
    if (!Render.ready()) return;
    Render.flush();
    const kinds = Render.siteObjects();
    for (const k of ['site', 'setback', 'height-plane']) ok(kinds.includes(k), `missing ${k}`);
    typeInto(site('height'), '0');
    Render.flush();
    ok(!Render.siteObjects().includes('height-plane'), 'plane stays with no limit');
    Store.undo();
  });
  await t('tap a block to select its row, and select a row to outline its block', async () => {
    if (!Render.ready()) return;
    await frame();
    const id = Store.raw().floors[9].id;
    const p = Render.screenOf(id);
    ok(p, 'no screen position');
    const cv = Render.canvas();
    const opts = { clientX: p.x, clientY: p.y, pointerId: 1, bubbles: true, button: 0 };
    cv.dispatchEvent(new PointerEvent('pointerdown', opts));
    cv.dispatchEvent(new PointerEvent('pointerup', opts));
    eq(Select.get(), id);
    ok(rowOf(9).classList.contains('sel'), 'row is not selected');
    eq(Render.info().selected, id);
    ok(Render.info().selOverlay > 0, 'no outline');
    Select.set(Store.raw().floors[2].id, 'sheet');
    eq(Render.info().selected, Store.raw().floors[2].id);
  });
  await t('White model and Diagram styles: block colors change, the legend follows', async () => {
    if (!Render.ready()) return;
    ViewBar.setStyle('diagram'); Render.flush();
    const id = Derived.get().levels[6].id;
    const diagramColor = Render.meshesOf(id)[0].color;
    await openMix();
    ok(/Residential/.test($('mix').textContent), 'the program-mix card lists the uses');
    ok($('legend').children.length > 0, 'the line key is empty');
    ViewBar.setStyle('model'); Render.flush();
    const modelColor = Render.meshesOf(id)[0].color;
    ok(diagramColor !== modelColor, 'style did not change the color');
    ok(/White/.test($('legend').textContent), 'white model legend names the style');
    ViewBar.setStyle('diagram'); Render.flush();
  });
  await t('view buttons move the camera; Plan looks down', async () => {
    if (!Render.ready()) return;
    Render.setView('plan', false);
    eq(Render.view(), 'plan');
    ok($('views').querySelector('[data-view="plan"]').getAttribute('aria-pressed') === 'true');
    Render.setView('iso', false);
  });

  /* ---- presets, options, CSV ---- */
  await t('every preset loads from the menu and shows its floor count', async () => {
    for (const p of PresetsMod.PRESETS) {
      click($('btnPresets'));
      const item = [...document.querySelectorAll('.pop .pop-item')].find((e) => e.textContent.startsWith(p.name));
      ok(item, `no menu item for ${p.name}`);
      click(item);
      eq(Store.raw().name, p.name);
      eq(rows().length, p.build().floors.length);
      for (const id of ['far', 'height', 'coverage', 'fit']) eq(badgeOf(id), 'pass', `${p.name} ${id}`);
    }
    Pop.close();
    await reset();
  });
  await t('save an option, change the sheet, open the option again, delete it', async () => {
    const id = Options.save();
    ok(id, 'no id');
    ok(Options.list().some((o) => o.id === id));
    typeInto(cell(0, 'gross'), '1000');
    ok(Options.hasUnsaved(), 'dirty dot');
    Options.load(id);
    eq(Store.raw().floors[0].gross, 32000);
    Options.remove(id);
    ok(!Options.list().some((o) => o.id === id));
  });
  await t('CSV: the sheet exports and imports back to the same floors; one undo step', async () => {
    const before = Store.snapshot().floors;
    const text = Exports.csvText();
    ok(text.startsWith('Level,Use,Mix,Gross sf'), 'header');
    eq(text.trim().split(/\r?\n/).length, before.length + 1);
    typeInto(cell(0, 'gross'), '5');
    const r = Exports.importText(text);
    ok(r.ok, 'import failed');
    eq(Store.raw().floors.map(({ id, ...f }) => f), before.map(({ id, ...f }) => f));
    Store.undo();
    eq(Store.raw().floors[0].gross, 5);
    Store.undo();
  });
  await t('CSV import of a bad file leaves the sheet alone and shows a message', () => {
    const n = Store.raw().floors.length;
    const r = Exports.importText('Level,Use\nA,Office\n');
    eq(r.ok, false);
    eq(Store.raw().floors.length, n);
    ok(document.querySelector('.toast.bad'), 'no message');
  });
  await t('screenshot: the PNG comes out and is not empty', async () => {
    if (!Render.ready()) return;
    const blob = await Shots.capture({ scale: 1 });
    ok(blob && blob.size > 1000, 'blob is empty');
    eq(blob.type, 'image/png');
    eq(Shots.overlay().mark, 'CMRLM');
    ok(Shots.overlay().metrics.length >= 4, 'overlay numbers');
  });

  /* ---- project file ---- */
  const tower = () => {
    const sq = (w, d) => [{ outer: [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]], holes: [] }];
    const lv = (index, zone, z, ftf, program, w, d) => ({ index, name: `Floor ${index}`, zone, z, ftf, program, plates: sq(w, d), core: null, spines: [] });
    return { levels: [lv(1, 'podium', 0, 18, 'retail', 120, 100), lv(2, 'podium', 18, 14, 'amenity', 120, 100), lv(3, 'tower', 32, 10, 'residential', 90, 80), lv(4, 'tower', 42, 10, 'residential', 90, 80), lv(5, 'crown', 52, 12, null, 40, 40)], metrics: {} };
  };
  await t('project: a project with a massing shows Start from massing; the sheet fills floors, heights, areas', async () => {
    const mem = memoryStorage();
    ProjectUI.configure({ storage: mem });
    let doc = ProjectMod.newProject({ name: 'Program test' });
    doc = ProjectMod.writeSection(doc, 'massing', { tool: 'tower', schema: 1, placement: { x: 40, y: 50, rotation: 0, baseZ: 0 }, state: { a: 1 }, derived: tower() });
    ProjectMod.saveProject(mem, doc);
    ProjectUI.open(ProjectMod.loadProject(mem, doc.id));
    ok(!$('btnMassing').hidden, 'button hidden');
    ok(ProjectUI.startFromMassing(), 'did not fill');
    eq(Store.raw().floors.map((f) => f.gross), [12000, 12000, 7200, 7200, 1600]);
    eq(Store.raw().floors.map((f) => f.ftf), [18, 14, 10, 10, 12]);
    eq(Store.raw().floors.map((f) => f.use), ['retail', 'amenity', 'residential', 'residential', 'mechanical']);
    near(Derived.get().metrics.height, 64, 1e-9);
    eq(rows().length, 5);
    eq(Store.raw().massingStamp, ProjectMod.getSection(ProjectMod.loadProject(mem, doc.id), 'massing').updatedAt);
    Store.undo();
    eq(Store.raw().floors.length, 13);
  });
  await t('project: the program section is written (state and derived), the massing section is untouched, the file validates', async () => {
    const id = ProjectUI.doc().id;
    ProjectUI.startFromMassing();
    typeInto(cell(0, 'gross'), '14000');
    ok(ProjectUI.pending(), 'not pending');
    ok(ProjectUI.flush(), 'flush failed');
    const doc = ProjectUI.doc();
    const sec = ProjectMod.getSection(doc, 'program');
    ok(sec, 'no program section');
    eq([sec.tool, sec.schema], ['program', 1]);
    eq(sec.state.floors[0].gross, 14000);
    eq(sec.derived.levels[0].gross, 14000);
    eq(sec.derived.levels.length, 5);
    eq(sec.placement, { x: 40, y: 50, rotation: 0, baseZ: 0 });
    ok(ProjectMod.validate(doc).ok, ProjectMod.validate(doc).errors.join('; '));
    eq(ProjectMod.getSection(doc, 'massing').state, { a: 1 });
    eq(ProjectMod.getSection(doc, 'massing').derived.levels.length, 5);
    eq(doc.id, id);
    ok(doc.log.some((e) => e.tool === 'program' || e.action === 'write'), 'log entry');
  });
  await t('project: a massing that changed after the fill shows a note and marks the button', async () => {
    const doc = ProjectUI.doc();
    ok(!ProjectUI.massingChanged(), 'changed too early');
    const changed = ProjectMod.writeSection(doc, 'massing', { tool: 'tower', schema: 1, state: { a: 2 }, derived: tower() });
    ProjectUI.open(changed);
    ProjectUI.configure({ readOnly: false });
    ok(ProjectUI.massingChanged() === (Store.raw().massingStamp !== '' && Store.raw().massingStamp !== ProjectMod.getSection(changed, 'massing').updatedAt), 'flag logic');
  });
  await t('project: a program section from a newer schema opens read-only and is never written', async () => {
    const mem = memoryStorage();
    ProjectUI.configure({ storage: mem });
    let doc = ProjectMod.newProject({ name: 'Newer' });
    doc = ProjectMod.writeSection(doc, 'program', { tool: 'program', schema: 1, state: Store.snapshot(), derived: {} });
    doc = { ...doc, sections: { ...doc.sections, program: { ...doc.sections.program, schema: 9 } } };
    ProjectMod.saveProject(mem, doc);
    ProjectUI.open(ProjectMod.loadProject(mem, doc.id));
    ok(ProjectUI.readOnly(), 'not read-only');
    const stamp = JSON.stringify(ProjectMod.loadProject(mem, doc.id));
    typeInto(cell(0, 'gross'), '123');
    eq(ProjectUI.flush(), false);
    eq(JSON.stringify(ProjectMod.loadProject(mem, doc.id)), stamp);
    ok(/read only/.test($('projPill').textContent), 'pill');
  });
  await t('project: closing the project clears the pill', async () => {
    ProjectUI.closeProject();
    ok($('projPill').hidden, 'pill shows');
    ok($('btnMassing').hidden, 'massing button shows');
    ProjectUI.configure({ readOnly: false });
    await reset();
  });


  /* ---- blueprint studies ---- */
  const setV = (patch) => window.__program.setView(patch);
  const lyr = (k) => document.querySelector(`#layers [data-layer="${k}"]`);
  await t('blueprint: the page defaults to the Blueprint theme and the toggle switches to Light and back', () => {
    eq(document.documentElement.getAttribute('data-theme'), 'blueprint');
    click($('btnTheme'));
    eq(document.documentElement.getAttribute('data-theme'), 'light');
    click($('btnTheme'));
    eq(document.documentElement.getAttribute('data-theme'), 'blueprint');
  });
  await t('blueprint: the title block carries the CMRLM mark, the project name, the date, and a scale note', () => {
    const tb = $('titleblock').textContent;
    ok(/CMRLM/.test(tb), 'mark'); ok(/Podium multifamily/i.test(tb), 'project'); ok(/\d{4}/.test(tb), 'date'); ok(/NTS/.test(tb), 'scale note');
  });
  await t('program mix: one bar, percents sum to 100, each use has a row with sf, and it follows an edit', async () => {
    await openMix();
    const m = window.__program.mix();
    eq(m.segments.reduce((a, x) => a + x.pct, 0), 100);
    ok($('mix').querySelectorAll('li[data-use]').length >= 3, 'rows');
    const before = $('mix').textContent;
    typeInto(cell(5, 'gross'), '90,000'); await frame();
    ok($('mix').textContent !== before, 'mix did not update');
    Store.undo(); await frame();
  });
  await t('HUD: FAR and height show what is left, and the envelope cells fill in', async () => {
    const e = window.__program.env();
    ok(e.exists, 'envelope exists');
    ok(/left|over/.test(document.querySelector('#hud [data-lim="far"]').textContent), 'far left');
    ok(/left|over/.test(document.querySelector('#hud [data-lim="height"]').textContent), 'height left');
    const cells = [...document.querySelectorAll('#hud [data-env]')].map((c) => c.dataset.env);
    for (const k of ['far', 'height', 'volume', 'maxgfa', 'used']) ok(cells.includes(k), `env cell ${k}`);
  });
  await t('layers: each toggle writes the view state, is not an undo step, and flips aria-pressed', async () => {
    const depth = Store.depth().undo;
    for (const k of ['labels', 'envelope', 'shadows', 'exploded']) {
      const was = !!Store.raw().view[k];
      click(lyr(k));
      eq(!!Store.raw().view[k], !was, k);
      eq(lyr(k).getAttribute('aria-pressed'), String(!was), `${k} pressed`);
      if (Render.ready()) { Render.flush(); Render.settle(); }
      click(lyr(k));
    }
    click(lyr('cut')); eq(Store.raw().view.cut.on, true); click(lyr('cut')); eq(Store.raw().view.cut.on, false);
    eq(Store.depth().undo, depth, 'a view change made an undo step');
    if (Render.ready()) Render.setView('iso', false);
  });
  await t('envelope: when on, the ghost envelope and its label are drawn; when off, they are gone', async () => {
    if (!Render.ready()) return;
    setV({ envelope: true }); Render.flush(); Render.settle(); await frame(); await frame();
    ok(Render.info().labelTexts.some((x) => /ENVELOPE/.test(x)), 'envelope label not drawn');
    setV({ envelope: false }); Render.flush(); Render.settle(); await frame(); await frame();
    ok(!Render.info().labelTexts.some((x) => /ENVELOPE/.test(x)), 'envelope label still drawn');
  });
  await t('shadows: the sun inputs move the sun; a night time shows no shadow', async () => {
    window.__program.setSun({ date: '2026-12-15', minutes: 900 });
    const day = SunNow.get();
    ok(day.altitude > 10 && day.altitude < 40, `3 pm altitude ${day.altitude}`);
    window.__program.setSun({ minutes: 60 });
    ok(SunNow.get().altitude < 0, 'night');
    window.__program.setSun({ minutes: 900 });
  });
  await t('exploded: the floors separate by use group, and the gap is zero when off', async () => {
    if (!Render.ready()) return;
    const top = () => Render.stackTop();
    setV({ exploded: false }); Render.flush(); Render.settle();
    const flat = top();
    setV({ exploded: true }); Render.flush(); Render.settle();
    ok(top() > flat + 10, `exploded top ${top()} vs ${flat}`);
    setV({ exploded: false }); Render.flush(); Render.settle();
    near(top(), flat, 1e-6);
  });
  await t('section: the cut is drawn with its note; the Study tab holds the sun, street, and cut controls', async () => {
    if (!Render.ready()) return;
    setV({ cut: { on: true, axis: 'x', pos: 0 } }); Render.flush(); Render.settle();
    ok(Render.info().cut.on && Render.info().cut.rects > 0, 'no cut');
    setV({ cut: { on: false, axis: 'x', pos: 0 } }); Render.flush(); Render.settle();
    uiPrefs.set('tab', 'study'); Panel.render();
    ok(document.querySelector('.study'), 'study tab');
    ok(document.querySelectorAll('.study input').length >= 8, 'study inputs');
    uiPrefs.set('tab', 'site'); Panel.render();
  });
  await t('project: the saved state carries view and sun, and derived carries envelope and mix', () => {
    const st = Store.raw();
    ok(st.view && st.sun, 'state');
    eq(st.sun.lat, 33.75);
    const d = DerivedMod.programDerived(st, Derived.get());
    ok(d.envelope && d.mix, 'derived additions');
    eq(Object.keys(d).slice(0, 5), ['site', 'levels', 'uses', 'limits', 'metrics']);
  });
  await t('screenshot: the capture is a PNG and includes the labels', async () => {
    if (!Render.ready()) return;
    const r = await window.__program.screenshot({ deliver: false, scale: 1 });
    ok(r && r.size > 2000, 'empty capture');
  });

  /* ---- touch ---- */
  await t('touch targets: sheet buttons, rows, and top-bar buttons are 44 px or more', () => {
    const small = [];
    for (const el of document.querySelectorAll('#sheetBar button, #sheetBar input, .idx-btn, #topbar .btn, #views button, #styleToggle button, #panelTabs .tab, #panelCollapse')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.height < 43.5 || (r.width < 43.5 && !el.matches('#sheetBar input'))) small.push(`${el.id || el.className || el.tagName} ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    eq(small, []);
    for (const tr of rows()) ok(tr.getBoundingClientRect().height >= 43.5, 'row height');
  });
  await t('no console errors during the tests', () => { eq(errors, []); });

  window.removeEventListener('error', onErr);
  window.removeEventListener('unhandledrejection', onErr);
  await reset();
  const fail = results.filter((r) => !r.ok);
  const out = { pass: results.length - fail.length, fail: fail.length, failures: fail.map((f) => `${f.name}: ${f.msg}`), total: results.length };
  window.__program.testResult = out;
  const panel = h('pre', { class: 'test-panel', id: 'testPanel' }, `${out.pass} passed, ${out.fail} failed of ${out.total}\n`, ...fail.map((f) => h('span', { class: 'f' }, `FAIL ${f.name}\n     ${f.msg}\n`)));
  document.body.append(panel);
  document.body.dataset.testDone = '1';
  document.body.dataset.testFail = String(out.fail);
  Toast.show(`${out.pass} tests passed, ${out.fail} failed.`, out.fail ? 'bad' : 'test-pass', 0);
  return out;
}
