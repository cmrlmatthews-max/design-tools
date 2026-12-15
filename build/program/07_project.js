/* ==========================================================================
   Project file (docs/project-file-spec.md sections 8, 10, 11)
   With ?project=<id> the page opens that project and loads its `program` section when one exists. It reads `massing.derived`
   (Tower or Mid-Rise Generator) for "Start from massing". It writes only its own `program` section, 1 s after a change
   and on visibilitychange and pagehide. A save loads the project fresh from storage first, so another tool's newer
   section is never overwritten. Every storage call is inside try/catch (project.js does that).
   ========================================================================== */
const ProjectUI = (() => {
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const READ_ONLY_TEXT = 'This project was saved by a newer version of this tool. You can view it, but changes will not be saved.';
  const NO_STORAGE_TEXT = 'Saving is unavailable in this browser, so the project is kept only until you close this page.';
  const project = {
    doc: null, timer: 0, dirty: false, readOnly: false, loading: false, noted: {}, storage: TEST_MODE ? memoryStorage() : null,
    updateUrl: (id) => {
      try {
        const u = new URL(window.location.href);
        if (id) u.searchParams.set('project', id); else u.searchParams.delete('project');
        window.history.replaceState(null, '', u.pathname + u.search + u.hash);
      } catch (e) { /* the address bar is a convenience */ }
    },
  };
  function storageOf() {
    if (project.storage) return project.storage;
    try { return window.localStorage; } catch (e) { return null; }
  }
  function noticeOnce(key, message, kind = 'warn', ms = 9000) {
    if (project.noted[key]) return;
    project.noted[key] = true;
    Toast.show(message, kind, ms);
  }
  const storageOpts = () => ({ onNotice: (m) => noticeOnce(`storage:${m}`, String(m)) });

  const has = () => !!project.doc;
  const sectionOf = (key) => { try { return project.doc ? ProjectMod.getSection(project.doc, key) : null; } catch (e) { return null; } };
  const massing = () => { const s = sectionOf('massing'); return s && isObj(s.derived) && Array.isArray(s.derived.levels) ? s : null; };
  const hasMassing = () => { const m = massing(); return !!(m && m.derived.levels.length); };
  const massingChanged = () => { const m = massing(); const stamp = Store.raw().massingStamp; return !!(m && stamp && m.updatedAt !== stamp); };
  const ZERO = () => ({ x: 0, y: 0, rotation: 0, baseZ: 0 });
  /** The program section copies the massing placement (spec section 4), else its own, else the identity. */
  function placement() {
    for (const key of ['massing', 'program']) {
      const s = sectionOf(key);
      if (s && isObj(s.placement)) { const p = s.placement; if (['x', 'y', 'rotation', 'baseZ'].every((k) => Number.isFinite(p[k]))) return { x: p.x, y: p.y, rotation: p.rotation, baseZ: p.baseZ }; }
    }
    return ZERO();
  }

  /* ---- writing ---- */
  function markDirty() {
    if (!project.doc || project.loading || project.readOnly) return;
    project.dirty = true;
    clearTimeout(project.timer);
    project.timer = setTimeout(flush, CONFIG.projectSaveMs);
  }
  /** Writes the program section now. Returns true when the project was saved. */
  function flush() {
    clearTimeout(project.timer);
    if (!project.doc || project.readOnly) return false;
    const storage = storageOf();
    if (!storage) { noticeOnce('nostorage', NO_STORAGE_TEXT); return false; }
    let base = null;
    try { base = ProjectMod.loadProject(storage, project.doc.id, storageOpts()); } catch (e) { base = null; }
    if (!base) base = project.doc;
    const own = ProjectMod.getSection(base, 'program');
    if (own && Number(own.schema) > CONFIG.projectSchema) { project.readOnly = true; noticeOnce('newer', READ_ONLY_TEXT); renderUI(); return false; }
    const st = Store.snapshot();
    let next;
    try {
      next = ProjectMod.writeSection(base, 'program', {
        tool: 'program', schema: CONFIG.projectSchema, placement: placementFor(base), state: st,
        derived: DerivedMod.programDerived(st, Derived.get()), note: st.name,
      });
    } catch (e) { console.error(e); noticeOnce('write', 'The project could not be updated.', 'bad'); return false; }
    const res = ProjectMod.saveProject(storage, next, storageOpts());
    if (!res || !res.ok) { noticeOnce('save', String((res && res.warning) || 'The project could not be saved.'), 'bad'); return false; }
    if (res.warning) noticeOnce('size', String(res.warning));
    project.doc = next;
    project.dirty = false;
    return true;
  }
  function placementFor(base) {
    const keep = project.doc;
    project.doc = base;
    const p = placement();
    project.doc = keep;
    return p;
  }

  /* ---- opening ---- */
  function open(doc) {
    project.doc = doc;
    const sec = sectionOf('program');
    project.readOnly = !!((sec && Number(sec.schema) > CONFIG.projectSchema) || Number(doc.version) > Number(ProjectMod.VERSION || 1));
    if (project.readOnly) noticeOnce('newer', READ_ONLY_TEXT);
    if (sec && isObj(sec.state) && Array.isArray(sec.state.floors)) {
      project.loading = true;
      try { Store.replace(normalizeState(sec.state), { history: false }); Select.set(null); Render.flush(); Render.setView('iso', false); } finally { project.loading = false; }
    } else if (hasMassing()) {
      Toast.show('This project has a massing. Select Start from massing to fill the floors from it.', '', 8000);
    }
    renderUI();
  }
  function start() {
    const id = ProjectMod.projectIdFromUrl(window.location);
    if (!id) { renderUI(); return; }
    const storage = storageOf();
    let doc = null;
    try { doc = storage ? ProjectMod.loadProject(storage, id, storageOpts()) : null; } catch (e) { doc = null; }
    if (!doc) { Toast.show('That project could not be opened. The sheet works on its own.', 'warn', 8000); project.updateUrl(null); renderUI(); return; }
    open(doc);
  }
  Store.subscribe((meta) => { if (!(meta && meta.replaced && project.loading)) markDirty(); renderUI(true); });
  window.addEventListener('pagehide', () => { if (project.dirty) flush(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && project.dirty) flush(); });

  /* ---- Start from massing ---- */
  function startFromMassing() {
    const m = massing();
    if (!project.doc) { Toast.show('Open a project first. This sheet has no massing to read.', 'warn'); return false; }
    if (!m || !m.derived.levels.length) { Toast.show('This project has no massing yet. Make one in the Tower or Mid-Rise Generator first.', 'warn', 7000); return false; }
    const res = applyMassing(Store.raw(), m.derived, m.updatedAt || '');
    if (!res.state.floors.length) { Toast.show('The massing has no floors above the ground to read.', 'warn'); return false; }
    Store.replace(normalizeState(res.state));
    Select.set(null);
    Render.flush(); Render.setView('iso', false);
    const bits = [`Filled ${res.state.floors.length} floor${res.state.floors.length === 1 ? '' : 's'} from the massing (${m.tool || 'massing'}).`];
    if (res.skipped) bits.push(`${res.skipped} below-ground level${res.skipped === 1 ? ' was' : 's were'} left out.`);
    bits.push('Uses come from the programs; check them.');
    Toast.show(bits.join(' '), '', 8000, { label: 'Undo', run: () => Store.undo() });
    return true;
  }

  /* ---- the Project menu and the top bar bits ---- */
  function createProject() {
    const storage = storageOf();
    if (!storage) { Toast.show(NO_STORAGE_TEXT, 'warn'); return false; }
    const doc = ProjectMod.newProject({ name: Store.raw().name });
    const st = Store.snapshot();
    const next = ProjectMod.writeSection(doc, 'program', { tool: 'program', schema: CONFIG.projectSchema, placement: ZERO(), state: st, derived: DerivedMod.programDerived(st, Derived.get()), note: st.name });
    const res = ProjectMod.saveProject(storage, next, storageOpts());
    if (!res.ok) { Toast.show(String(res.warning || 'The project could not be saved.'), 'bad'); return false; }
    project.doc = next; project.readOnly = false; project.dirty = false;
    project.updateUrl(next.id);
    Toast.show(`Created the project “${next.name}”.`);
    renderUI();
    return true;
  }
  function exportDoc() {
    if (!project.doc) return;
    flush();
    const { filename, blob } = ProjectMod.exportProject(project.doc);
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: filename });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    Toast.show(`Saved ${filename}.`);
  }
  function closeProject() {
    flush();
    project.doc = null; project.readOnly = false;
    project.updateUrl(null);
    renderUI();
  }
  function projectMenu(anchor) {
    Pop.open(anchor, () => h('div', {},
      h('div', { class: 'label pop-label' }, 'Project'),
      project.doc
        ? h('div', {},
          h('div', { class: 'pop-note' }, `Open: ${project.doc.name}${project.readOnly ? ' (read only)' : ''}. The sheet saves itself into the program section.`),
          menuItem({ label: 'Save now', onclick: () => { if (flush()) Toast.show('Saved to the project.'); } }),
          menuItem({ label: 'Download project file', hint: 'name.cmrlm.json, every section.', onclick: exportDoc }),
          menuItem({ label: 'Close project', hint: 'The sheet stays as it is.', onclick: closeProject }))
        : h('div', {},
          h('div', { class: 'pop-note' }, 'No project is open. Open this tool from a project in the Workspace to read its massing.'),
          menuItem({ label: 'Make a project from this sheet', hint: 'A local project with only a program section.', onclick: createProject }))));
  }

  let btnMassing = null, btnProject = null;
  function renderUI(light) {
    const pill = $('projPill');
    if (!btnProject) {
      btnMassing = topBtn('btnMassing', 'Start from massing', { iconName: 'stack', title: 'Fill the floors from the massing in this project' });
      btnMassing.addEventListener('click', () => { if (massing()) startFromMassing(); });
      btnProject = topBtn('btnProject', 'Project', { iconName: 'folder', menu: true, title: 'Project' });
      btnProject.addEventListener('click', () => projectMenu(btnProject));
      $('tbProject').append(btnMassing, btnProject);
    }
    btnMassing.hidden = !hasMassing();
    btnMassing.classList.toggle('is-on', massingChanged());
    btnMassing.title = massingChanged() ? 'The massing changed since you filled the floors. Select to refresh them.' : 'Fill the floors from the massing in this project';
    if (light === true && pill.hidden === !project.doc) return;
    pill.hidden = !project.doc;
    if (project.doc) { pill.textContent = `${project.doc.name}${project.readOnly ? ' (read only)' : ''}`; pill.title = `Project: ${pill.textContent}`; }
  }

  return {
    start, startFromMassing, flush, createProject, exportDoc, closeProject, renderUI, has, hasMassing, massingChanged,
    doc: () => project.doc, readOnly: () => project.readOnly,
    configure: (o) => Object.assign(project, o), pending: () => project.dirty, open,
  };
})();
