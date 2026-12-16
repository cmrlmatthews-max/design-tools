/* ==========================================================================
   Start-up and the test hook
   ========================================================================== */
Theme.apply(uiPrefs.get('theme'), false);
Options.init({ restore: !TEST_MODE });
TopBar.init();
Theme.apply(uiPrefs.get('theme'), false);
Exports.init();
Render.init($('canvasHost'), { onPick: (id) => Select.set(id, '3d') });
ViewBar.init();
MixBar.init();
StudyStrip.init();
Hud.init();
Panel.init();
Sheet.init();
Store.subscribe(() => { Hud.render(); Legend.render(); MixBar.render(); TitleBlock.render(); StudyStrip.sync(); });
Hud.render();
Legend.render();
TitleBlock.render();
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
  theme: Theme,
  layers: Layers,
  env: () => Env.get(),
  mix: () => StudyMod.mixBar(Store.raw(), Derived.get()),
  setView: (patch) => Store.edit((s) => { Object.assign(s.view, patch); }, { view: true }),
  setSun: (patch) => Store.edit((s) => { Object.assign(s.sun, patch); }, { view: true }),
  csv: () => Exports.csvText(),
  importCsv: (text) => Exports.importText(text),
  screenshot: (opts) => Shots.capture(opts),
  project: ProjectUI,
  options: Options,
  runTests: runAllTests,
};
if (TEST_MODE) setTimeout(() => { runAllTests().catch((e) => console.error(e)); }, 400);
