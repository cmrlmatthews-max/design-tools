/* ==========================================================================
   Render: the 3D stack
   Scene axes: x = east, y = up, z = south. A floor at site (x, y) sits at three.js (x, height, -y).
   Each floor is a block (one per use share on a mixed floor), centered in the buildable footprint.
   Ground: the site rectangle, the setback line (dashed), the height limit as a translucent plane.
   Styles: 'model' (white) and 'diagram' (colored by use). A block that breaks a limit is tinted.
   ========================================================================== */
const Render = (() => {
  const FOV = 32;
  let renderer = null, scene, camera, controls, host, onPick = () => {};
  let needsRender = true, dirty = true, themeEpoch = 0, builtEpoch = -1, capturing = false;
  let selectedId = null, tween = null, viewId = 'iso', framed = false;
  let ground, grid, sunLight, hemi, groundStd, groundBasic;
  const gSite = new THREE.Group(), gBlocks = new THREE.Group(), gSel = new THREE.Group();
  let meshes = [];
  let lastInfo = { blocks: 0, flagged: 0, planeOn: false, style: 'diagram' };
  const mats = new Map();

  const css = (name, fallback = '#888') => (getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback);
  const cssColor = (name, fb) => new THREE.Color(css(name, fb));
  const style = () => (uiPrefs.get('style') === 'model' ? 'model' : 'diagram');

  function disposeGroup(g) {
    for (const o of [...g.children]) {
      g.remove(o);
      o.traverse((c) => { if (c.geometry) c.geometry.dispose(); });
    }
  }
  function flagColor() { return cssColor('--flag-block', '#c4382f'); }

  function material(key, make) {
    let m = mats.get(key);
    if (!m) { m = make(); mats.set(key, m); }
    return m;
  }
  function blockMaterial(useColor, flagged) {
    const diagram = style() === 'diagram';
    const base = diagram ? new THREE.Color(useColor) : cssColor('--scene-model', '#f6f6f3');
    const c = flagged ? base.clone().lerp(flagColor(), diagram ? 0.55 : 0.5) : base;
    const key = `${diagram ? 'd' : 'm'}|${c.getHexString()}|${themeEpoch}`;
    return material(key, () => (diagram
      ? new THREE.MeshBasicMaterial({ color: c, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
      : new THREE.MeshStandardMaterial({ color: c, roughness: 0.94, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })));
  }
  const lineMat = (color, extra = {}) => new THREE.LineBasicMaterial({ color, ...extra });

  function buildScene() {
    scene = new THREE.Scene();
    hemi = new THREE.HemisphereLight(0xffffff, 0x8a93a0, 1.05);
    sunLight = new THREE.DirectionalLight(0xffffff, 1.5);
    sunLight.position.set(260, 520, 340);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    scene.add(hemi, sunLight, sunLight.target);
    groundStd = new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 1, metalness: 0 });
    groundBasic = new THREE.MeshBasicMaterial({ color: 0xdddddd });
    ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), groundStd);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground, gSite, gBlocks, gSel);
  }

  /* ---- rebuild the geometry from the state ---- */
  function rebuild() {
    const st = Store.raw(), d = Derived.get(), sty = style();
    const diagram = sty === 'diagram';
    scene.background = cssColor(diagram ? '--scene-sky-diagram' : '--scene-sky');
    ground.material = diagram ? groundBasic : groundStd;
    ground.material.color.copy(cssColor(diagram ? '--scene-ground-diagram' : '--scene-ground'));
    hemi.intensity = diagram ? 0 : 1.05;
    sunLight.intensity = diagram ? 0 : 1.5;
    sunLight.castShadow = !diagram;
    disposeGroup(gSite); disposeGroup(gBlocks); disposeGroup(gSel);
    if (grid) { scene.remove(grid); grid.geometry.dispose(); grid = null; }
    meshes = [];

    const W = d.site.width, D = d.site.depth, b = d.build;
    const hasSite = W > 0 && D > 0;
    const maxW = d.levels.reduce((m, l) => Math.max(m, l.w), 0), maxD = d.levels.reduce((m, l) => Math.max(m, l.d), 0);
    const limitH = Math.max(0, Number(st.site.height) || 0);
    const top = Math.max(d.metrics.height, 1);
    const extent = Math.max(W, D, maxW, maxD, Math.min(top, 800), 120);
    ground.scale.set(Math.max(extent * 8, 2000), Math.max(extent * 8, 2000), 1);
    const step = extent > 500 ? 100 : 50;
    const gsize = Math.ceil((extent * 3) / step) * step;
    grid = new THREE.GridHelper(gsize, gsize / step, cssColor('--scene-grid-major'), cssColor('--scene-grid-minor'));
    grid.position.y = 0.02;
    grid.material.transparent = true; grid.material.opacity = 0.55; grid.material.depthWrite = false;
    scene.add(grid);

    // Site: a lighter pad, the boundary, the setback line, the height plane.
    if (hasSite) {
      const pad = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshBasicMaterial({ color: cssColor('--scene-ground-diagram'), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, transparent: true, opacity: diagram ? 0.0 : 0.55 }));
      pad.rotation.x = -Math.PI / 2; pad.position.y = 0.03;
      pad.receiveShadow = true;
      gSite.add(pad);
      const rect = (x0, x1, y0, y1, yy) => [new THREE.Vector3(x0, yy, -y0), new THREE.Vector3(x1, yy, -y0), new THREE.Vector3(x1, yy, -y1), new THREE.Vector3(x0, yy, -y1)];
      const outline = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(rect(-W / 2, W / 2, -D / 2, D / 2, 0.08)), lineMat(cssColor('--scene-edge')));
      outline.userData.kind = 'site';
      gSite.add(outline);
      if (b.ok) {
        const geo = new THREE.BufferGeometry().setFromPoints(rect(b.x0, b.x1, b.y0, b.y1, 0.1));
        const setback = new THREE.LineLoop(geo, new THREE.LineDashedMaterial({ color: cssColor('--scene-site'), dashSize: 6, gapSize: 4 }));
        setback.computeLineDistances();
        setback.userData.kind = 'setback';
        gSite.add(setback);
      }
      if (limitH > 0) {
        const pw = (b.ok ? b.width : W) , pd = (b.ok ? b.depth : D);
        const cx = b.ok ? b.cx : 0, cy = b.ok ? b.cy : 0;
        const plane = new THREE.Mesh(new THREE.PlaneGeometry(pw + 24, pd + 24), new THREE.MeshBasicMaterial({ color: cssColor('--scene-env'), transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
        plane.rotation.x = -Math.PI / 2; plane.position.set(cx, limitH, -cy);
        plane.userData.kind = 'height-plane';
        gSite.add(plane);
        const ol = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(rect(cx - pw / 2 - 12, cx + pw / 2 + 12, cy - pd / 2 - 12, cy + pd / 2 + 12, limitH)), lineMat(cssColor('--scene-env')));
        gSite.add(ol);
        if (b.ok) {
          const pts = [];
          for (const [x, y] of [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]]) pts.push(new THREE.Vector3(x, 0, -y), new THREE.Vector3(x, limitH, -y));
          gSite.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), lineMat(cssColor('--scene-env'), { transparent: true, opacity: 0.35 })));
        }
      }
    }

    // Blocks.
    const cx = b.ok || b.hasSite ? b.cx : 0, cy = b.ok || b.hasSite ? b.cy : 0;
    const uses = new Map(st.uses.map((u) => [u.id, u]));
    const edgeCol = cssColor('--scene-edge');
    let flagged = 0;
    for (const l of d.levels) {
      if (l.gross <= 0 || l.ftf <= 0) continue;
      const isFlag = l.flags.length > 0;
      if (isFlag) flagged++;
      let off = -l.w / 2;
      for (const s of l.splits) {
        const w = l.w * s.share;
        if (w <= 0) continue;
        const geo = new THREE.BoxGeometry(w, l.ftf, l.d);
        const mesh = new THREE.Mesh(geo, blockMaterial((uses.get(s.use) || {}).color || '#999999', isFlag));
        mesh.position.set(cx + off + w / 2, l.z0 + l.ftf / 2, -cy);
        mesh.castShadow = !diagram; mesh.receiveShadow = !diagram;
        mesh.userData = { id: l.id, index: l.index, use: s.use, flagged: isFlag };
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), lineMat(isFlag ? flagColor() : edgeCol, { transparent: true, opacity: diagram ? 0.85 : 0.7 }));
        mesh.add(edges);
        gBlocks.add(mesh);
        meshes.push(mesh);
        off += w;
      }
    }
    lastInfo = { blocks: meshes.length, flagged, planeOn: hasSite && limitH > 0, style: sty };
    buildSelection();
    builtEpoch = themeEpoch;
  }

  function buildSelection() {
    disposeGroup(gSel);
    if (!selectedId || capturing) return;
    const ms = meshes.filter((m) => m.userData.id === selectedId);
    if (!ms.length) return;
    const box = new THREE.Box3();
    for (const m of ms) box.expandByObject(m);
    const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const geo = new THREE.BoxGeometry(size.x + 1.2, size.y + 0.8, size.z + 1.2);
    const accent = cssColor('--accent');
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: accent, depthTest: false }));
    const fill = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.22, depthTest: false, depthWrite: false }));
    for (const o of [edges, fill]) { o.position.copy(c); o.renderOrder = 20; gSel.add(o); }
  }

  /* ---- views ---- */
  function framingBox() {
    const box = new THREE.Box3();
    for (const m of meshes) box.expandByObject(m);
    const d = Derived.get(), W = d.site.width, D = d.site.depth;
    if (W > 0 && D > 0) { box.expandByPoint(new THREE.Vector3(-W / 2, 0, -D / 2)); box.expandByPoint(new THREE.Vector3(W / 2, 0, D / 2)); }
    if (box.isEmpty()) { box.expandByPoint(new THREE.Vector3(-100, 0, -100)); box.expandByPoint(new THREE.Vector3(100, 60, 100)); }
    return box;
  }
  const DIRS = { iso: [0.85, 0.62, 1.0], plan: [0, 1, 0.0001], front: [0, 0.16, 1], side: [1, 0.16, 0] };
  function viewPose(id) {
    const box = framingBox(), sph = box.getBoundingSphere(new THREE.Sphere());
    const dir = new THREE.Vector3(...(DIRS[id] || DIRS.iso)).normalize();
    const aspect = Math.max(0.3, (host.clientWidth || 1) / (host.clientHeight || 1));
    const vf = THREE.MathUtils.degToRad(FOV) / 2, hf = Math.atan(Math.tan(vf) * aspect);
    let target = sph.center.clone();
    let r = sph.radius;
    if (id === 'front' || id === 'side') {         // elevations: fit the box, not the sphere
      const sz = box.getSize(new THREE.Vector3());
      const w = id === 'front' ? sz.x : sz.z;
      r = Math.max(sz.y / 2 / Math.tan(vf), w / 2 / Math.tan(hf)) / 1.0;
      return { pos: target.clone().add(dir.multiplyScalar(r * 1.18 + sz.x * 0.2 * (id === 'front' ? 1 : 0))), target };
    }
    const dist = Math.max(r / Math.sin(vf), r / Math.sin(hf)) * 1.08;
    return { pos: target.clone().add(dir.multiplyScalar(dist)), target };
  }
  function setView(id, animate = true) {
    if (!renderer) return;
    viewId = DIRS[id] ? id : 'iso';
    const pose = viewPose(viewId);
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!animate || reduce) { camera.position.copy(pose.pos); controls.target.copy(pose.target); controls.update(); tween = null; }
    else tween = { t0: performance.now(), dur: 380, p0: camera.position.clone(), t0v: controls.target.clone(), pose };
    needsRender = true;
    for (const fn of viewListeners) fn(viewId);
  }
  const viewListeners = [];

  /* ---- frame loop ---- */
  function resize() {
    if (!renderer || !host.clientWidth || !host.clientHeight) return;
    renderer.setSize(host.clientWidth, host.clientHeight);
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.updateProjectionMatrix();
    needsRender = true;
    if (!framed) { framed = true; if (meshes.length || dirty) { if (dirty) { rebuild(); dirty = false; } setView(viewId, false); } }
  }
  function frame(now) {
    requestAnimationFrame(frame);
    if (!renderer || capturing) return;
    if (dirty || builtEpoch !== themeEpoch) { rebuild(); dirty = false; needsRender = true; }
    if (tween) {
      const k = Math.min(1, (now - tween.t0) / tween.dur), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      camera.position.lerpVectors(tween.p0, tween.pose.pos, e);
      controls.target.lerpVectors(tween.t0v, tween.pose.target, e);
      controls.update();
      if (k >= 1) tween = null;
      needsRender = true;
    }
    if (controls.update()) needsRender = true;
    if (needsRender) { renderer.render(scene, camera); needsRender = false; }
  }

  /* ---- picking ---- */
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
  function pick(clientX, clientY) {
    if (!renderer) return null;
    const r = renderer.domElement.getBoundingClientRect();
    ptr.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ptr, camera);
    const hit = ray.intersectObjects(meshes, false)[0];
    return hit ? hit.object.userData.id : null;
  }
  /** Client coordinates of the middle of a floor's south face (tests, and a "show me" aid). The south face is on the outside of the stack, so a tap there is not hidden by a floor above. */
  function screenOf(id) {
    const ms = meshes.filter((m) => m.userData.id === id);
    if (!ms.length || !renderer) return null;
    const box = new THREE.Box3();
    for (const m of ms) box.expandByObject(m);
    const c = box.getCenter(new THREE.Vector3()); c.z = box.max.z;
    const p = c.project(camera), r = renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  }

  function init(el, opts = {}) {
    host = el;
    onPick = opts.onPick || onPick;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    } catch (e) {
      host.append(h('div', { class: 'gl-fail' }, '3D view is not available in this browser.'));
      return false;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.append(renderer.domElement);
    buildScene();
    camera = new THREE.PerspectiveCamera(FOV, 1, 1, 200000);
    camera.position.set(300, 250, 300);
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.12;
    controls.maxPolarAngle = Math.PI / 2; controls.minDistance = 20; controls.maxDistance = 60000;
    controls.screenSpacePanning = true;
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    controls.addEventListener('change', () => { needsRender = true; });
    controls.addEventListener('start', () => { tween = null; if (viewId) { viewId = null; for (const fn of viewListeners) fn(null); } });
    // A tap (little movement, short) picks a block.
    let down = null;
    const cv = renderer.domElement;
    cv.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId }; });
    cv.addEventListener('pointerup', (e) => {
      if (!down || down.id !== e.pointerId) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t;
      down = null;
      if (moved < 6 && dt < 700) onPick(pick(e.clientX, e.clientY));
    });
    cv.addEventListener('webglcontextlost', (e) => e.preventDefault());
    new ResizeObserver(resize).observe(host);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onTheme = () => { themeEpoch++; mats.forEach((m) => m.dispose()); mats.clear(); needsRender = true; };
    if (mq.addEventListener) mq.addEventListener('change', onTheme); else if (mq.addListener) mq.addListener(onTheme);
    Store.subscribe(() => { dirty = true; });
    resize();
    requestAnimationFrame(frame);
    return true;
  }

  async function capture(overlay, scale = 2) {
    if (!renderer) throw new Error('The 3D view is not available.');
    capturing = true;
    try {
      if (dirty) { rebuild(); dirty = false; }
      disposeGroup(gSel);
      return await ShotMod.captureView({ renderer, scene, camera, scale, overlay });
    } finally {
      capturing = false;
      buildSelection();
      needsRender = true;
    }
  }

  return {
    init, setView, capture, pick, screenOf,
    fit: () => setView(viewId || 'iso', true),
    ready: () => !!renderer,
    canvas: () => (renderer ? renderer.domElement : null),
    setSelected(id) { selectedId = id || null; if (renderer) { buildSelection(); needsRender = true; } },
    refresh() { dirty = true; },
    flush() { if (renderer && dirty) { rebuild(); dirty = false; needsRender = true; } },
    onView: (fn) => viewListeners.push(fn),
    view: () => viewId,
    bumpTheme: () => { themeEpoch++; mats.forEach((m) => m.dispose()); mats.clear(); },
    info: () => ({ ...lastInfo, selected: selectedId, view: viewId, meshes: meshes.length, selOverlay: gSel.children.length, distance: camera ? camera.position.distanceTo(controls.target) : 0, pixel: renderer ? [renderer.domElement.width, renderer.domElement.height] : null }),
    meshesOf: (id) => meshes.filter((m) => m.userData.id === id).map((m) => ({ use: m.userData.use, flagged: m.userData.flagged, color: m.material.color.getHexString(), y: m.position.y, h: m.geometry.parameters.height, w: m.geometry.parameters.width, d: m.geometry.parameters.depth, x: m.position.x, z: m.position.z })),
    siteObjects: () => gSite.children.map((o) => o.userData.kind || o.type),
  };
})();
