/* ==========================================================================
   Start-up and the test hook
   ========================================================================== */
Options.init({ restore: !TEST_MODE });
TopBar.init();
Exports.init();
Render.init($('canvasHost'), { onPick: (id) => Select.set(id, '3d') });
ViewBar.init();
Hud.init();
Panel.init();
Sheet.init();
Store.subscribe(() => { Hud.render(); Legend.render(); });
Hud.render();
Legend.render();
ProjectUI.start();
Render.flush();
Render.setView('iso', false);

window.__program = {
  getState: () => Store.snapshot(),
  setState: (state) => { Store.replace(normalizeState(state)); Select.set(null); Render.flush(); },
  getDerived: () => Derived.get(),
  loadPreset: (id) => Options.loadPreset(id),
  presets: () => PresetsMod.PRESETS.map((p) => ({ id: p.id, name: p.name })),
  select: (id) => Select.set(id, 'api'),
  selected: () => Select.get(),
  undo: () => Store.undo(),
  redo: () => Store.redo(),
  history: () => Store.depth(),
  render: Render,
  csv: () => Exports.csvText(),
  importCsv: (text) => Exports.importText(text),
  screenshot: (opts) => Shots.capture(opts),
  project: ProjectUI,
  options: Options,
  runTests: runAllTests,
};
if (TEST_MODE) setTimeout(() => { runAllTests().catch((e) => console.error(e)); }, 400);
