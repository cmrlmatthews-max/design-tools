/* ==========================================================================
   Render: the 3D stack, in blueprint
   Scene axes: x = east, y = up, z = south. A floor at site (x, y) sits at three.js (x, height, -y).
   Each floor is a block (one per use share on a mixed floor), centered in the buildable footprint.
   Ground: grid (fine and major), the site hatch, the setback line, the height limit plane, dimension strings.
   Studies (state.view): labels, ghost envelope, sun shadows with streets and generic neighbors, exploded view, section cut.
   Blocks are unit boxes that are scaled and moved, so a change eases from the old size to the new one (the rise).
   Labels are HTML on top of the canvas (positions projected each frame; overlaps are thinned out).
   Themes: 'blueprint' (default) and 'light' (the earlier look), read from the CSS tokens on <html data-theme>.
   ========================================================================== */
const themeName = () => (document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'blueprint');
const isBp = () => themeName() === 'blueprint';
const reducedMotion = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

/** Line and tint colors for a use. In blueprint the line is lifted so it reads on navy and the fill is a light tint of the use color. */
const UseTint = (() => {
  const hsl = { h: 0, s: 0, l: 0 };
  const hex = (c) => `#${c.getHexString()}`;
  return {
    line(color) {
      if (!isBp()) return color;
      const c = new THREE.Color(color); c.getHSL(hsl);
      return hex(c.setHSL(hsl.h, Math.min(hsl.s, 0.85), Math.max(hsl.l, 0.74)));
    },
    fill(color) {
      if (!isBp()) return color;
      const c = new THREE.Color(color); c.getHSL(hsl);
      return hex(c.setHSL(hsl.h, Math.min(hsl.s, 0.9), Math.min(0.72, Math.max(hsl.l, 0.5))));
    },
  };
})();

const fmtFtIn = (v) => {
  const neg = v < 0; let total = Math.round(Math.abs(v) * 12);
  const ft = Math.floor(total / 12), inch = total - ft * 12;
  return `${neg ? '-' : ''}${ft.toLocaleString('en-US')}'-${inch}"`;
};

const Render = (() => {
  const FOV = 32;
  let renderer = null, scene, camera, controls, host, onPick = () => {};
  let needsRender = true, dirty = true, themeEpoch = 0, builtEpoch = -1, capturing = false, firstBuild = true;
  let selectedId = null, tween = null, viewId = 'iso', framed = false;
  let ground, shadowGround, grids = [], hemi, sunLight, groundStd, groundBasic, hatchTex, padTex;
  const gSite = new THREE.Group(), gBlocks = new THREE.Group(), gSel = new THREE.Group(), gCut = new THREE.Group(), gGap = new THREE.Group();
  let recs = [];                                    // one per block: { mesh, key, id, use, target, from, anim }
  let overlayItems = [], lastLabels = [], stackBox = new THREE.Box3(), casterBoxes = [];
  let animUntil = 0, lastSun = null, lastBuildInfo = {};
  let lblHost = null, lblSvg = null, lblPool = [];
  let lastInfo = { blocks: 0, flagged: 0, planeOn: false, style: 'diagram' };
  const mats = new Map();
  const unitBox = new THREE.BoxGeometry(1, 1, 1); unitBox.userData.shared = true;
  const unitEdges = new THREE.EdgesGeometry(unitBox); unitEdges.userData.shared = true;
  const cutPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0);
  const reusedMats = new Set();

  const css = (name, fallback = '#888') => (getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback);
  const cssColor = (name, fb) => new THREE.Color(css(name, fb));
  const style = () => (uiPrefs.get('style') === 'model' ? 'model' : 'diagram');
  const view = () => Store.raw().view;
  const smallHost = () => !host || host.clientWidth < 560;

  function disposeGroup(g) {
    for (const o of [...g.children]) {
      g.remove(o);
      o.traverse((c) => {
        if (c.geometry && !(c.geometry.userData && c.geometry.userData.shared)) c.geometry.dispose();
        if (c.material && c.userData && c.userData.ownMaterial) (Array.isArray(c.material) ? c.material : [c.material]).forEach((m) => m.dispose());
      });
    }
  }
  const flagColor = () => cssColor('--flag-block', '#c4382f');

  function material(key, make) {
    let m = mats.get(key);
    if (!m) { m = make(); mats.set(key, m); }
    return m;
  }
  /** Section clipping for shared materials: the plane keeps one side of the stack. */
  function clipOn() { return !!(view().cut && view().cut.on); }
  function applyClip(m) {
    const on = clipOn();
    if ((m.userData.clipOn || false) !== on) { m.clippingPlanes = on ? [cutPlane] : null; m.userData.clipOn = on; m.needsUpdate = true; }
    else if (on && !m.clippingPlanes) m.clippingPlanes = [cutPlane];
    return m;
  }
  function blockMaterial(useColor, flagged) {
    const diagram = style() === 'diagram', bp = isBp();
    let c, opacity = 1;
    if (bp) {
      const base = new THREE.Color(diagram ? UseTint.fill(useColor) : css('--scene-model', '#bfe6ff'));
      c = flagged ? base.clone().lerp(flagColor(), 0.55) : base;
      opacity = diagram ? 0.52 : 0.3;
    } else {
      const base = diagram ? new THREE.Color(useColor) : cssColor('--scene-model', '#f6f6f3');
      c = flagged ? base.clone().lerp(flagColor(), diagram ? 0.55 : 0.5) : base;
    }
    const key = `${bp ? 'b' : diagram ? 'd' : 'm'}|${c.getHexString()}|${opacity}|${themeEpoch}`;
    return applyClip(material(key, () => (bp
      ? new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
      : diagram
        ? new THREE.MeshBasicMaterial({ color: c, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
        : new THREE.MeshStandardMaterial({ color: c, roughness: 0.94, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }))));
  }
  function edgeMaterial(color, opacity) {
    const c = new THREE.Color(color);
    return applyClip(material(`e|${c.getHexString()}|${opacity}|${themeEpoch}`, () => new THREE.LineBasicMaterial({ color: c, transparent: opacity < 1, opacity })));
  }
  const lineMat = (color, extra = {}) => new THREE.LineBasicMaterial({ color, ...extra });
  const dashMat = (color, dash, gap, extra = {}) => new THREE.LineDashedMaterial({ color, dashSize: dash, gapSize: gap, ...extra });

  /** A fine diagonal hatch, repeated every 8 ft by the callers. Used for the site and for the poche of the section cut. */
  function hatchTexture() {
    if (hatchTex) return hatchTex;
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    g.strokeStyle = '#ffffff'; g.lineWidth = 3.2; g.lineCap = 'square';
    g.beginPath(); g.moveTo(-8, 72); g.lineTo(72, -8); g.moveTo(-8, 40); g.lineTo(40, -8); g.moveTo(24, 72); g.lineTo(72, 24); g.stroke();
    hatchTex = new THREE.CanvasTexture(cv);
    hatchTex.wrapS = hatchTex.wrapT = THREE.RepeatWrapping; hatchTex.anisotropy = 4;
    if (THREE.SRGBColorSpace) hatchTex.colorSpace = THREE.SRGBColorSpace;
    return hatchTex;
  }
  function scaleUV(geo, su, sv) {
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
    uv.needsUpdate = true;
  }

  function buildScene() {
    scene = new THREE.Scene();
    hemi = new THREE.HemisphereLight(0xffffff, 0x8a93a0, 1.05);
    sunLight = new THREE.DirectionalLight(0xffffff, 1.5);
    sunLight.position.set(260, 520, 340);
    const coarse = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
    sunLight.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);   // one light, one sized map
    sunLight.shadow.bias = -0.0004; sunLight.shadow.normalBias = 0.4;
    scene.add(hemi, sunLight, sunLight.target);
    groundStd = new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 1, metalness: 0 });
    groundBasic = new THREE.MeshBasicMaterial({ color: 0xdddddd });
    ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), groundStd);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    const shadowMat = new THREE.ShadowMaterial({ color: 0x000000, opacity: 0.5 });
    // Blueprint shade: a dark tint with fine diagonal hatch lines (in world feet, so they hold still as the sun moves).
    shadowMat.onBeforeCompile = (shader) => {
      shader.uniforms.hatchColor = shadowMat.userData.hatchColor = { value: new THREE.Color(0x9fe3ff) };
      shader.uniforms.hatchOn = shadowMat.userData.hatchOn = { value: 0 };
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vHatchPos;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHatchPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'uniform vec3 hatchColor; uniform float hatchOn; varying vec3 vHatchPos;\nvoid main() {')
        .replace('gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );', `float shade = 1.0 - getShadowMask();
        float u = (vHatchPos.x + vHatchPos.z) / 6.0; float aa = fwidth(u) * 1.2 + 0.0001;
        float line = (1.0 - smoothstep(0.05 - aa, 0.05 + aa, abs(fract(u) - 0.5) - 0.38 + 0.05)) * hatchOn;
        gl_FragColor = vec4(mix(color, hatchColor, line), shade * mix(opacity, 0.7, line));`);
    };
    shadowGround = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shadowMat);
    shadowGround.rotation.x = -Math.PI / 2; shadowGround.position.y = 0.09; shadowGround.receiveShadow = true; shadowGround.renderOrder = 3;
    scene.add(ground, shadowGround, gSite, gBlocks, gGap, gCut, gSel);
    renderer.shadowMap.autoUpdate = false;
  }

  /* ---- dimension strings ---- */
  function dimBuilder(pos) {
    const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
    return {
      /** A dimension from a to b, drawn `off` away along the unit vector n (n is horizontal or vertical). */
      dim(a, b, n, off, text, prio, tick = 3.2) {
        const A = a.clone().addScaledVector(n, off), B = b.clone().addScaledVector(n, off);
        const ext = Math.sign(off) * 2.5;
        pos.push(A.x, A.y, A.z, B.x, B.y, B.z);
        for (const [P, Q] of [[a, A], [b, B]]) { const E = Q.clone().addScaledVector(n, ext); pos.push(P.x, P.y, P.z, E.x, E.y, E.z); }
        const along = B.clone().sub(A).normalize();
        for (const P of [A, B]) {                         // architectural ticks: a slash through the end of the line
          const t = along.clone().add(n).normalize().multiplyScalar(tick);
          pos.push(P.x - t.x, P.y - t.y, P.z - t.z, P.x + t.x, P.y + t.y, P.z + t.z);
        }
        if (text) overlayItems.push({ kind: 'dim', world: A.clone().add(B).multiplyScalar(0.5), text, prio, span: [A.clone(), B.clone()] });
      },
      v3,
    };
  }

  /* ---- rebuild the geometry from the state ---- */
  function rebuild() {
    const now = performance.now();
    const st = Store.raw(), d = Derived.get(), sty = style(), vw = st.view, bp = isBp();
    const diagram = sty === 'diagram';
    // What is on screen now, so a change eases from it.
    const prevShown = new Map();
    for (const r of recs) prevShown.set(r.key, { ...r.cur });
    const animate = !firstBuild && !capturing && !reducedMotion() && !(vw.cut && vw.cut.on);

    scene.background = cssColor(diagram || bp ? '--scene-sky-diagram' : '--scene-sky');
    ground.material = diagram || bp ? groundBasic : groundStd;
    ground.material.color.copy(cssColor(diagram || bp ? '--scene-ground-diagram' : '--scene-ground'));
    disposeGroup(gSite); disposeGroup(gBlocks); disposeGroup(gSel); disposeGroup(gCut); disposeGroup(gGap);
    for (const g of grids) { scene.remove(g); g.geometry.dispose(); g.material.dispose(); }
    grids = [];
    recs = []; overlayItems = []; casterBoxes = [];

    const W = d.site.width, D = d.site.depth, b = d.build;
    const hasSite = W > 0 && D > 0;
    const maxW = d.levels.reduce((m, l) => Math.max(m, l.w), 0), maxD = d.levels.reduce((m, l) => Math.max(m, l.d), 0);
    const limitH = Math.max(0, Number(st.site.height) || 0);
    const env = Env.get();
    const ex = vw.exploded ? StudyMod.explodeOffsets(d.levels, vw.explodeGap) : { offsets: {}, groups: 0, extra: 0 };
    const top = Math.max(d.metrics.height + ex.extra, 1);
    const extent = Math.max(W, D, maxW, maxD, Math.min(top, 800), 120);
    const gx = Math.max(extent * 8, 2000);
    ground.scale.set(gx, gx, 1); shadowGround.scale.set(gx, gx, 1);

    // Grid: a fine line every 10 ft (20 on a large site) and a major line every fifth line.
    const minor = extent > 500 ? 20 : 10, major = minor * 5;
    const gsize = Math.ceil((extent * 3) / major) * major;
    const mk = (step, color, opacity, y) => {
      const g = new THREE.GridHelper(gsize, gsize / step, color, color);
      g.position.y = y; g.material.transparent = true; g.material.opacity = opacity; g.material.depthWrite = false;
      scene.add(g); grids.push(g);
    };
    mk(minor, cssColor('--scene-grid-minor'), bp ? 0.5 : 0.55, 0.02);
    mk(major, cssColor('--scene-grid-major'), bp ? 0.85 : 0.7, 0.03);
    gridInfo = { minor, major };

    const dimPos = [];
    const dim = dimBuilder(dimPos);
    const siteCol = cssColor('--scene-site'), edgeCol = cssColor('--scene-edge');
    const rect = (x0, x1, y0, y1, yy) => [new THREE.Vector3(x0, yy, -y0), new THREE.Vector3(x1, yy, -y0), new THREE.Vector3(x1, yy, -y1), new THREE.Vector3(x0, yy, -y1)];

    // Site: hatched pad, boundary, setback line, height plane, dimensions.
    if (hasSite) {
      if (!padTex) { padTex = hatchTexture().clone(); padTex.needsUpdate = true; }
      const hatch = padTex; hatch.repeat.set(W / 12, D / 12);
      const pad = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshBasicMaterial({ color: bp ? siteCol : cssColor('--scene-ground-diagram'), map: bp ? hatch : null, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, transparent: true, opacity: bp ? 0.12 : (diagram ? 0.0 : 0.55), depthWrite: false }));
      pad.rotation.x = -Math.PI / 2; pad.position.y = 0.04; pad.userData.ownMaterial = true;
      gSite.add(pad);
      const outline = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(rect(-W / 2, W / 2, -D / 2, D / 2, 0.1)), lineMat(edgeCol));
      outline.userData.kind = 'site'; outline.userData.ownMaterial = true;
      gSite.add(outline);
      if (b.ok) {
        const geo = new THREE.BufferGeometry().setFromPoints(rect(b.x0, b.x1, b.y0, b.y1, 0.12));
        const setback = new THREE.LineLoop(geo, dashMat(siteCol, 6, 4));
        setback.computeLineDistances(); setback.userData.kind = 'setback'; setback.userData.ownMaterial = true;
        gSite.add(setback);
      }
      if (limitH > 0) {
        const pw = (b.ok ? b.width : W), pd = (b.ok ? b.depth : D);
        const cx = b.ok ? b.cx : 0, cy = b.ok ? b.cy : 0;
        const envCol = cssColor('--scene-env');
        const plane = new THREE.Mesh(new THREE.PlaneGeometry(pw + 24, pd + 24), new THREE.MeshBasicMaterial({ color: envCol, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false }));
        plane.rotation.x = -Math.PI / 2; plane.position.set(cx, limitH, -cy);
        plane.userData.kind = 'height-plane'; plane.userData.ownMaterial = true;
        gSite.add(plane);
        const ol = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(rect(cx - pw / 2 - 12, cx + pw / 2 + 12, cy - pd / 2 - 12, cy + pd / 2 + 12, limitH)), lineMat(envCol));
        ol.userData.ownMaterial = true; gSite.add(ol);
        if (b.ok && !vw.envelope) {
          const pts = [];
          for (const [x, y] of [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]]) pts.push(new THREE.Vector3(x, 0, -y), new THREE.Vector3(x, limitH, -y));
          const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), lineMat(envCol, { transparent: true, opacity: 0.35 }));
          lines.userData.ownMaterial = true; gSite.add(lines);
        }
        overlayItems.push({ kind: 'note', world: new THREE.Vector3(cx + pw / 2 + 12, limitH, -(cy - pd / 2 - 12)), text: `HEIGHT LIMIT ${fmtFtIn(limitH)}`, prio: 3, cls: 'env', anchor: 'tl' });
      }
      if (vw.dims) {
        const V = (x, y, z) => new THREE.Vector3(x, y, z);
        dim.dim(V(-W / 2, 0.15, -(-D / 2)), V(W / 2, 0.15, -(-D / 2)), V(0, 0, 1), 16, `SITE ${fmtFtIn(W)}`, 1);
        dim.dim(V(W / 2, 0.15, -(-D / 2)), V(W / 2, 0.15, -(D / 2)), V(1, 0, 0), 16, `SITE ${fmtFtIn(D)}`, 1);
        const sb = st.site;
        if (sb.front > 0 && b.ok) dim.dim(V(-W / 2, 0.15, -(-D / 2)), V(-W / 2, 0.15, -(-D / 2 + sb.front)), V(-1, 0, 0), 9, `FRONT SETBACK ${fmtFtIn(sb.front)}`, 4);
        if (sb.rear > 0 && b.ok) dim.dim(V(-W / 2, 0.15, -(D / 2 - sb.rear)), V(-W / 2, 0.15, -(D / 2)), V(-1, 0, 0), 9, `REAR ${fmtFtIn(sb.rear)}`, 5);
        if (sb.side > 0 && b.ok) dim.dim(V(-W / 2, 0.15, -(D / 2)), V(-W / 2 + sb.side, 0.15, -(D / 2)), V(0, 0, -1), 9, `SIDE ${fmtFtIn(sb.side)}`, 5);
        if (b.ok) dim.dim(V(b.x0, 0.15, -(D / 2)), V(b.x1, 0.15, -(D / 2)), V(0, 0, -1), 16, `BUILDABLE ${fmtFtIn(b.width)}`, 2);
      }
    }

    // Blocks (unit boxes: scaled and moved). Targets are where each block ends up; `cur` is what is drawn now.
    const cx = b.ok || b.hasSite ? b.cx : 0, cy = b.ok || b.hasSite ? b.cy : 0;
    const uses = new Map(st.uses.map((u) => [u.id, u]));
    const shadowsOn = !!(vw.shadows && lastSunUp());
    let flagged = 0;
    stackBox = new THREE.Box3();
    for (const l of d.levels) {
      if (l.gross <= 0 || l.ftf <= 0) continue;
      const isFlag = l.flags.length > 0;
      if (isFlag) flagged++;
      const dy = ex.offsets[l.id] || 0;
      let off = -l.w / 2, si = 0;
      for (const s of l.splits) {
        const w = l.w * s.share;
        if (w <= 0) continue;
        const useColor = (uses.get(s.use) || {}).color || '#999999';
        const mesh = new THREE.Mesh(unitBox, blockMaterial(useColor, isFlag));
        const target = { x: cx + off + w / 2, y: l.z0 + dy + l.ftf / 2, z: -cy, sx: w, sy: l.ftf, sz: l.d };
        const key = `${l.id}|${si}`;
        let from = prevShown.get(key) || null;
        if (!from && animate && !firstBuild) from = { ...target, y: l.z0 + dy, sy: 0.01 };       // a new floor rises from its base
        const rec = { mesh, key, id: l.id, use: s.use, target, cur: { ...target }, from: null, t0: now };
        if (from && animate && JSON.stringify(from) !== JSON.stringify(target)) { rec.from = from; rec.cur = { ...from }; animUntil = Math.max(animUntil, now + ANIM_MS); }
        mesh.position.set(rec.cur.x, rec.cur.y, rec.cur.z); mesh.scale.set(rec.cur.sx, rec.cur.sy, rec.cur.sz);
        mesh.castShadow = shadowsOn; mesh.receiveShadow = false;
        mesh.userData = { id: l.id, index: l.index, use: s.use, flagged: isFlag, rec };
        const lineCol = isFlag ? flagColor() : (bp ? new THREE.Color(diagram ? UseTint.line(useColor) : css('--scene-edge', '#e8f6ff')) : edgeCol);
        const edges = new THREE.LineSegments(unitEdges, edgeMaterial(`#${lineCol.getHexString()}`, bp ? 0.95 : (diagram ? 0.85 : 0.7)));
        mesh.add(edges);
        gBlocks.add(mesh);
        recs.push(rec);
        stackBox.expandByPoint(new THREE.Vector3(target.x - w / 2, l.z0 + dy, target.z - l.d / 2));
        stackBox.expandByPoint(new THREE.Vector3(target.x + w / 2, l.z1 + dy, target.z + l.d / 2));
        off += w; si++;
      }
    }
    lastInfo = { blocks: recs.length, flagged, planeOn: hasSite && limitH > 0, style: sty };
    if (stackBox.isEmpty()) stackBox.set(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 1, 1));

    // Height chain: ticks at every floor, the overall height, and the limit.
    if (vw.dims && d.levels.some((l) => l.gross > 0 && l.ftf > 0)) {
      const px = stackBox.min.x - 16, pz = stackBox.max.z + 2;
      const V = (y) => new THREE.Vector3(px, y, pz);
      const n = new THREE.Vector3(-1, 0, 0);
      const tops = d.levels.filter((l) => l.gross > 0 && l.ftf > 0);
      const pts = [0.1, ...tops.map((l) => l.z1 + (ex.offsets[l.id] || 0))];
      for (let i = 0; i < pts.length - 1; i++) {
        const mid = (pts[i] + pts[i + 1]) / 2;
        dimPos.push(px, pts[i], pz, px, pts[i + 1], pz);
        const t = new THREE.Vector3(-1, 1, 0).normalize().multiplyScalar(2.6);
        dimPos.push(px - t.x, pts[i + 1] - t.y, pz, px + t.x, pts[i + 1] + t.y, pz);
        overlayItems.push({ kind: 'dim', world: new THREE.Vector3(px, mid, pz), text: `${fmtDec(pts[i + 1] - pts[i], 1)}'`, prio: 9 + i * 0.001, small: true, tag: 'ftf' });
      }
      const t0 = new THREE.Vector3(-1, 1, 0).normalize().multiplyScalar(2.6);
      dimPos.push(px - t0.x, 0.1 - t0.y, pz, px + t0.x, 0.1 + t0.y, pz);
      const totalH = pts[pts.length - 1];
      dim.dim(V(0.1), V(totalH), n, 14, `${fmtFtIn(d.metrics.height)} TOTAL`, 1, 2.6);
    }
    if (dimPos.length) {
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(dimPos, 3));
      const dl = new THREE.LineSegments(lg, lineMat(cssColor('--scene-dim'), { transparent: true, opacity: 0.9 }));
      dl.userData.ownMaterial = true; dl.userData.kind = 'dims';
      gSite.add(dl);
    }

    buildEnvelope(env, b, vw, bp);
    buildContext(st, d, vw, shadowsOn, bp);
    buildGap(d, ex, vw, b, cx, cy);
    buildCut(d, ex, vw, b, cx, cy, bp);
    buildNorth(W, D, vw, st);
    buildSelection();
    builtEpoch = themeEpoch;
    firstBuild = false;
    updateSun();
    needsRender = true;
  }
  let gridInfo = { minor: 10, major: 50 };
  const ANIM_MS = 460;
  function lastSunUp() { const p = sunState(); return !!(p && p.up); }
  const sunState = () => SunNow.get();

  /* ---- ghost envelope ---- */
  function buildEnvelope(env, b, vw, bp) {
    if (!vw.envelope || !env.exists) return;
    const col = cssColor('--scene-envelope');
    const w = env.width, dd = env.depth, h = env.height, cx = b.cx, cy = b.cy;
    const box = new THREE.BoxGeometry(w, h, dd);
    const fill = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: bp ? 0.07 : 0.09, depthWrite: false }));
    fill.position.set(cx, h / 2, -cy); fill.userData.kind = 'envelope-fill'; fill.userData.ownMaterial = true;
    const wire = new THREE.LineSegments(new THREE.EdgesGeometry(box), dashMat(col, 7, 4.5));
    wire.computeLineDistances(); wire.position.copy(fill.position); wire.userData.kind = 'envelope'; wire.userData.ownMaterial = true;
    gSite.add(fill, wire);
    const l1 = `ENVELOPE  ${fmtInt(env.volume)} CF`;
    const l2 = env.maxGfa === null ? 'NO FAR LIMIT SET' : `MAX GFA ${fmtInt(env.maxGfa)} SF @ FAR ${fmtDec(env.farLimit, 2)}`;
    overlayItems.push({ kind: 'note', world: new THREE.Vector3(cx - w / 2, h, -(cy - dd / 2)), text: `${l1}\n${l2}`, prio: 1.5, cls: 'envl', anchor: 'tr' });
  }

  /* ---- streets and neighbors ---- */
  function buildContext(st, d, vw, shadowsOn, bp) {
    const site = { width: d.site.width, depth: d.site.depth };
    const bands = StudyMod.streetBands(site, vw.streets);
    const streetCol = cssColor('--scene-street'), lineCol = cssColor('--scene-site');
    for (const s of bands) {
      const w = s.x1 - s.x0, dd = s.y1 - s.y0;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, dd), new THREE.MeshBasicMaterial({ color: streetCol, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      m.rotation.x = -Math.PI / 2; m.position.set((s.x0 + s.x1) / 2, 0.05, -(s.y0 + s.y1) / 2); m.userData.kind = 'street'; m.userData.ownMaterial = true;
      gSite.add(m);
      const horiz = s.edge === 's' || s.edge === 'n';
      const pts = horiz
        ? [new THREE.Vector3(s.x0, 0.07, -(s.y0 + s.y1) / 2), new THREE.Vector3(s.x1, 0.07, -(s.y0 + s.y1) / 2)]
        : [new THREE.Vector3((s.x0 + s.x1) / 2, 0.07, -s.y0), new THREE.Vector3((s.x0 + s.x1) / 2, 0.07, -s.y1)];
      const c = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), dashMat(lineCol, 10, 8)); c.computeLineDistances(); c.userData.ownMaterial = true;
      gSite.add(c);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(w, dd)), lineMat(lineCol, { transparent: true, opacity: 0.8 }));
      edges.rotation.x = -Math.PI / 2; edges.position.copy(m.position); edges.position.y = 0.06; edges.userData.ownMaterial = true;
      gSite.add(edges);
      overlayItems.push({ kind: 'note', world: new THREE.Vector3((s.x0 + s.x1) / 2, 0.1, -(s.y0 + s.y1) / 2), text: `STREET  ${fmtFtIn(s.width)} ROW`, prio: 6, cls: 'ctx' });
    }
    if (vw.neighbors) {
      const ctxCol = cssColor('--scene-context');
      for (const n of StudyMod.contextBlocks(site, vw.streets)) {
        const g = new THREE.BoxGeometry(n.w, n.h, n.d);
        const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: ctxCol, transparent: true, opacity: bp ? 0.16 : 0.5, depthWrite: false }));
        m.position.set(n.x, n.h / 2, -n.y); m.castShadow = shadowsOn; m.userData.kind = 'neighbor'; m.userData.ownMaterial = true;
        const wire = new THREE.LineSegments(new THREE.EdgesGeometry(g), lineMat(ctxCol, { transparent: true, opacity: 0.9 }));
        wire.position.copy(m.position); wire.userData.ownMaterial = true;
        gSite.add(m, wire);
        casterBoxes.push(new THREE.Box3(new THREE.Vector3(n.x - n.w / 2, 0, -n.y - n.d / 2), new THREE.Vector3(n.x + n.w / 2, n.h, -n.y + n.d / 2)));
        overlayItems.push({ kind: 'note', world: new THREE.Vector3(n.x, n.h, -n.y), text: `NEIGHBOR (GENERIC) ${fmtDec(n.h, 0)}'`, prio: 8, cls: 'ctx' });
      }
    }
  }

  /* ---- exploded view: faint connectors through the gaps ---- */
  function buildGap(d, ex, vw, b, cx, cy) {
    if (!vw.exploded || !ex.extra) return;
    const col = cssColor('--scene-dim');
    const groups = StudyMod.useGroups(d.levels).groups;
    const byId = new Map(d.levels.map((l) => [l.id, l]));
    const pts = [];
    for (let i = 0; i < groups.length - 1; i++) {
      const lo = byId.get(groups[i].levels[groups[i].levels.length - 1]), hi = byId.get(groups[i + 1].levels[0]);
      const w = Math.min(lo.w, hi.w), dd = Math.min(lo.d, hi.d);
      const y0 = lo.z1 + (ex.offsets[lo.id] || 0), y1 = hi.z0 + (ex.offsets[hi.id] || 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) pts.push(new THREE.Vector3(cx + sx * w / 2, y0, -cy + sz * dd / 2), new THREE.Vector3(cx + sx * w / 2, y1, -cy + sz * dd / 2));
    }
    const ls = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), dashMat(col, 3, 3, { transparent: true, opacity: 0.8 }));
    ls.computeLineDistances(); ls.userData.ownMaterial = true; ls.userData.kind = 'gap';
    gGap.add(ls);
    gGap.visible = performance.now() >= animUntil;
  }

  /* ---- section cut: cut face with poche, floor lines, the plane's outline ---- */
  function buildCut(d, ex, vw, b, cx, cy, bp) {
    cutInfo = { on: false, rects: 0 };
    const c = vw.cut;
    if (!c || !c.on) return;
    const W = d.site.width, D = d.site.depth;
    const range = StudyMod.sectionRange({ width: W, depth: D }, c.axis);
    const pos = clamp(c.pos, range.min, range.max);
    const axisX = c.axis === 'x';
    if (axisX) cutPlane.set(new THREE.Vector3(-1, 0, 0), pos); else cutPlane.set(new THREE.Vector3(0, 0, -1), -pos);
    const rects = StudyMod.sectionRects(d.levels, { cx, cy }, c.axis, pos, ex.offsets);
    cutInfo = { on: true, rects: rects.length, pos, axis: c.axis };
    const uses = new Map(Store.raw().uses.map((u) => [u.id, u]));
    const hatch = hatchTexture();
    const lineCol = cssColor('--scene-edge');
    const eps = 0.06;
    const lp = [];
    for (const r of rects) {
      const w = r.a1 - r.a0, h = r.z1 - r.z0, uc = (uses.get(r.use) || {}).color || '#999999';
      const mk = (mat, polyF) => {
        const geo = new THREE.PlaneGeometry(w, h);
        const m = new THREE.Mesh(geo, mat);
        if (axisX) { m.rotation.y = Math.PI / 2; m.position.set(pos + eps, (r.z0 + r.z1) / 2, -(r.a0 + r.a1) / 2); } else m.position.set((r.a0 + r.a1) / 2, (r.z0 + r.z1) / 2, -pos + eps);
        m.userData.ownMaterial = true; m.userData.kind = 'cut';
        return { m, geo };
      };
      const fill = mk(new THREE.MeshBasicMaterial({ color: new THREE.Color(UseTint.fill(uc)), transparent: true, opacity: bp ? 0.5 : 0.85, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
      const hat = mk(new THREE.MeshBasicMaterial({ color: new THREE.Color(UseTint.line(uc)), map: hatch, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
      scaleUV(hat.geo, w / 7, h / 7);
      hat.m.position[axisX ? 'x' : 'z'] += axisX ? 0.02 : 0.02;
      gCut.add(fill.m, hat.m);
      // floor lines: the outline of each cut rectangle
      const P = (a, z) => (axisX ? [pos + eps * 2, z, -a] : [a, z, -pos + eps * 2]);
      for (const [a0, z0, a1, z1] of [[r.a0, r.z0, r.a1, r.z0], [r.a1, r.z0, r.a1, r.z1], [r.a1, r.z1, r.a0, r.z1], [r.a0, r.z1, r.a0, r.z0]]) lp.push(...P(a0, z0), ...P(a1, z1));
    }
    // the plane's outline and the ground line
    const span = (axisX ? D : W) / 2 + 24, topY = Math.max(stackBox.max.y, 10) + 12;
    const Q = (a, z) => (axisX ? new THREE.Vector3(pos, z, -a) : new THREE.Vector3(a, z, -pos));
    const outline = [Q(-span, 0), Q(span, 0), Q(span, topY), Q(-span, topY), Q(-span, 0)];
    const ol = new THREE.Line(new THREE.BufferGeometry().setFromPoints(outline), dashMat(cssColor('--scene-dim'), 6, 4));
    ol.computeLineDistances(); ol.userData.ownMaterial = true; ol.userData.kind = 'cut-plane';
    gCut.add(ol);
    const gl = new THREE.Line(new THREE.BufferGeometry().setFromPoints([Q(-span, 0.12), Q(span, 0.12)]), lineMat(lineCol)); gl.userData.ownMaterial = true;
    gCut.add(gl);
    if (lp.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
      const ls = new THREE.LineSegments(g, lineMat(lineCol)); ls.userData.ownMaterial = true; ls.userData.kind = 'cut-lines';
      gCut.add(ls);
    }
    overlayItems.push({ kind: 'note', world: Q(-span, topY), text: `SECTION ${axisX ? 'A-A' : 'B-B'}  ${axisX ? 'X' : 'Y'} = ${fmtFtIn(pos)}`, prio: 0.5, cls: 'envl', anchor: 'tl' });
    // callouts in the cut: each cut level with its elevation
    cutLevels = rects.map((r) => ({ id: r.id, name: r.name, z: r.z0, h: r.z1 - r.z0, world: Q((r.a0 + r.a1) / 2, (r.z0 + r.z1) / 2) }));
  }
  let cutInfo = { on: false, rects: 0 }, cutLevels = [];

  /* ---- north arrow and the sun's direction ---- */
  function buildNorth(W, D, vw, st) {
    if (!(W > 0 && D > 0)) return;
    const nv = SunMod.northVector(st.sun.north);
    const L = 34;
    const base = new THREE.Vector3(-W / 2 - 28, 0.14, D / 2 + 26);
    const tip = base.clone().add(new THREE.Vector3(nv.x * L, 0, -nv.y * L));
    const side = new THREE.Vector3(nv.y, 0, nv.x).normalize();   // perpendicular on the ground
    const head = (s) => tip.clone().addScaledVector(new THREE.Vector3(nv.x, 0, -nv.y), -9).addScaledVector(side, s * 4.5);
    const pts = [base, tip, tip, head(1), tip, head(-1)];
    const ls = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), lineMat(cssColor('--scene-edge')));
    ls.userData.ownMaterial = true; ls.userData.kind = 'north';
    gSite.add(ls);
    const ring = [];
    for (let i = 0; i <= 32; i++) { const a = (i / 32) * Math.PI * 2; ring.push(new THREE.Vector3(base.x + Math.cos(a) * 6, 0.14, base.z + Math.sin(a) * 6)); }
    const rl = new THREE.Line(new THREE.BufferGeometry().setFromPoints(ring), lineMat(cssColor('--scene-edge'), { transparent: true, opacity: 0.8 })); rl.userData.ownMaterial = true;
    gSite.add(rl);
    overlayItems.push({ kind: 'note', world: tip.clone().add(new THREE.Vector3(nv.x * 7, 0, -nv.y * 7)), text: 'N', prio: 2, cls: 'north', anchor: 'c' });
    // the sun: a dashed line from the site center toward the sun, with its altitude and azimuth
    const pos = sunState();
    if (vw.shadows && pos) {
      const sv = SunMod.sunVector(pos, st.sun.north);
      if (pos.up) {
        const len = Math.max(W, D) * 0.62 + 20;
        const a = new THREE.Vector3(0, 0.16, 0), bb = new THREE.Vector3(sv.x * len / Math.max(0.2, Math.hypot(sv.x, sv.y)), 0.16, -sv.y * len / Math.max(0.2, Math.hypot(sv.x, sv.y)));
        const sl = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, bb]), dashMat(cssColor('--scene-sun'), 6, 4)); sl.computeLineDistances(); sl.userData.ownMaterial = true; sl.userData.kind = 'sun-line';
        gSite.add(sl);
        overlayItems.push({ kind: 'note', world: bb, text: `SUN ${fmtDec(pos.altitude, 0)}° ALT  ${fmtDec(pos.azimuth, 0)}° AZ`, prio: 1.2, cls: 'sun', anchor: 'c' });
      } else overlayItems.push({ kind: 'note', world: new THREE.Vector3(0, 0.2, 0), text: `SUN BELOW HORIZON (${fmtDec(pos.altitude, 0)}°)`, prio: 1.2, cls: 'sun', anchor: 'c' });
    }
  }

  function buildSelection() {
    disposeGroup(gSel);
    if (!selectedId || capturing) return;
    const ms = recs.filter((r) => r.id === selectedId).map((r) => r.mesh);
    if (!ms.length) return;
    const box = new THREE.Box3();
    for (const m of ms) box.expandByObject(m);
    const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const geo = new THREE.BoxGeometry(size.x + 1.2, size.y + 0.8, size.z + 1.2);
    const accent = cssColor('--accent');
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: accent, depthTest: false }));
    const fill = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.22, depthTest: false, depthWrite: false }));
    for (const o of [edges, fill]) { o.position.copy(c); o.renderOrder = 20; o.userData.ownMaterial = true; gSel.add(o); }
  }

  /* ---- the sun: one directional light, a sized shadow map, updated only when something changes ---- */
  function updateSun() {
    const vw = Store.raw().view, bp = isBp(), diagram = style() === 'diagram';
    const pos = sunState();
    lastSun = pos;
    const legacy = !bp && !diagram && !vw.shadows;          // the earlier white-model look: a fixed light with shadows
    const sunOn = !!(vw.shadows && pos && pos.up);
    hemi.intensity = bp || diagram ? 0 : 1.05;
    sunLight.intensity = bp || diagram ? 0 : 1.5;
    shadowGround.visible = sunOn;
    ground.receiveShadow = legacy;
    sunLight.castShadow = sunOn || legacy;
    for (const r of recs) { r.mesh.castShadow = sunOn || legacy; r.mesh.receiveShadow = !bp && !diagram; }
    if (!sunOn && !legacy) { renderer.shadowMap.needsUpdate = true; return; }
    if (legacy) {
      sunLight.position.set(260, 520, 340);
      sunLight.shadow.camera.left = -400; sunLight.shadow.camera.right = 400; sunLight.shadow.camera.top = 400; sunLight.shadow.camera.bottom = -400;
      sunLight.shadow.camera.near = 10; sunLight.shadow.camera.far = 1600; sunLight.shadow.camera.updateProjectionMatrix();
      sunLight.target.position.set(0, 0, 0);
      renderer.shadowMap.needsUpdate = true;
      return;
    }
    const sv = SunMod.sunVector(pos, Store.raw().sun.north);
    const dir = new THREE.Vector3(sv.x, sv.z, -sv.y).normalize();      // toward the sun, three.js axes
    const boxes = [stackBox.clone(), ...casterBoxes];
    const pts = [];
    for (const bx of boxes) {
      for (const x of [bx.min.x, bx.max.x]) for (const y of [bx.min.y, bx.max.y]) for (const z of [bx.min.z, bx.max.z]) {
        const p = new THREE.Vector3(x, y, z); pts.push(p);
        const g = p.clone().addScaledVector(dir, -(p.y / dir.y));       // where the corner's shadow lands on the ground
        if (g.distanceTo(p) < 9000) pts.push(g); else pts.push(p.clone().addScaledVector(dir, -9000));
      }
    }
    const bb = new THREE.Box3().setFromPoints(pts), c = bb.getCenter(new THREE.Vector3());
    const R = bb.getSize(new THREE.Vector3()).length() / 2 + 20;
    sunLight.position.copy(c).addScaledVector(dir, R * 2);
    sunLight.target.position.copy(c);
    sunLight.target.updateMatrixWorld(); sunLight.updateMatrixWorld();
    const cam = sunLight.shadow.camera;
    cam.position.copy(sunLight.position); cam.lookAt(c); cam.updateMatrixWorld();
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    const lb = new THREE.Box3();
    for (const p of pts) lb.expandByPoint(p.clone().applyMatrix4(cam.matrixWorldInverse));
    const m = 6;
    cam.left = lb.min.x - m; cam.right = lb.max.x + m; cam.bottom = lb.min.y - m; cam.top = lb.max.y + m;
    cam.near = Math.max(0.5, -lb.max.z - m); cam.far = -lb.min.z + m;
    cam.updateProjectionMatrix();
    shadowGround.material.color.set(cssColor('--scene-shadow')); shadowGround.material.opacity = bp ? 0.6 : 0.3;
    if (shadowGround.material.userData.hatchOn) { shadowGround.material.userData.hatchOn.value = bp ? 1 : 0; shadowGround.material.userData.hatchColor.value.copy(cssColor('--scene-site')); }
    renderer.shadowMap.needsUpdate = true;
  }

  /* ---- views ---- */
  function framingBox() {
    const box = stackBox.clone();
    const d = Derived.get(), W = d.site.width, D = d.site.depth;
    if (W > 0 && D > 0) { box.expandByPoint(new THREE.Vector3(-W / 2 - 40, 0, -D / 2 - 40)); box.expandByPoint(new THREE.Vector3(W / 2 + 40, 0, D / 2 + 40)); }
    const vw = Store.raw().view, env = Env.get();
    if (vw.envelope && env.exists) box.expandByPoint(new THREE.Vector3(env.center[0], env.height, -env.center[1]));
    if (box.isEmpty() || (W <= 0 && !recs.length)) { box.expandByPoint(new THREE.Vector3(-100, 0, -100)); box.expandByPoint(new THREE.Vector3(100, 60, 100)); }
    return box;
  }
  const DIRS = { iso: [0.85, 0.62, 1.0], plan: [0, 1, 0.0001], front: [0, 0.16, 1], side: [1, 0.16, 0] };
  /** The 3D view is full size, but cards sit over its top and bottom. Fit the stack to the band between them. */
  let insetScale = 1;
  function applyInsets() {
    if (!host || !camera) return;
    const W = host.clientWidth, H = host.clientHeight;
    if (!W || !H) return;
    const r = host.getBoundingClientRect();
    let top = 0, bottom = 0;
    for (const id of ['hud', 'colTL']) { const el = $(id); if (!el) continue; const q = el.getBoundingClientRect(); if (q.width > 0 && q.height > 0) top = Math.max(top, q.bottom - r.top + 6); }
    const dl = $('dockL'); if (dl) { const q = dl.getBoundingClientRect(); if (q.height > 0) bottom = Math.max(bottom, r.bottom - q.top + 6); }
    let band = H - top - bottom;
    if (band < H * 0.5) { const need = H * 0.5 - band; top = Math.max(0, top - need * 0.6); bottom = Math.max(0, bottom - need * 0.4); band = H - top - bottom; }
    insetScale = clamp(H / Math.max(80, band), 1, 1.45);
    const shift = (top - bottom) / 2 * 0.85;
    if (Math.abs(shift) < 1) camera.clearViewOffset(); else camera.setViewOffset(W, H, 0, -shift, W, H);
  }
  function viewPose(id) {
    applyInsets();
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
      return { pos: target.clone().add(dir.multiplyScalar((r * 1.18 + sz.x * 0.2 * (id === 'front' ? 1 : 0)) * insetScale)), target };
    }
    // The sphere fit is loose for a box, so pull in to 0.9 of it: the stack reads larger and the site edges still show.
    const dist = Math.max(r / Math.sin(vf), r / Math.sin(hf)) * 0.9 * insetScale;
    return { pos: target.clone().add(dir.multiplyScalar(dist)), target };
  }
  function setView(id, animate = true) {
    if (!renderer) return;
    viewId = DIRS[id] ? id : 'iso';
    const pose = viewPose(viewId);
    if (!animate || reducedMotion()) { camera.position.copy(pose.pos); controls.target.copy(pose.target); controls.update(); tween = null; }
    else tween = { t0: performance.now(), dur: 380, p0: camera.position.clone(), t0v: controls.target.clone(), pose };
    needsRender = true;
    for (const fn of viewListeners) fn(viewId);
  }
  const viewListeners = [];

  /* ---- animation of the blocks ---- */
  const easeOut = (k) => 1 - Math.pow(1 - k, 3);
  function stepBlocks(now) {
    let moving = false;
    for (const r of recs) {
      if (!r.from) continue;
      const k = Math.min(1, (now - r.t0) / ANIM_MS), e = easeOut(k);
      for (const f of ['x', 'y', 'z', 'sx', 'sy', 'sz']) r.cur[f] = r.from[f] + (r.target[f] - r.from[f]) * e;
      r.mesh.position.set(r.cur.x, r.cur.y, r.cur.z); r.mesh.scale.set(r.cur.sx, r.cur.sy, r.cur.sz);
      if (k >= 1) { r.from = null; r.cur = { ...r.target }; } else moving = true;
    }
    return moving;
  }
  function finishAnimation() {
    for (const r of recs) { if (r.from) { r.from = null; } r.cur = { ...r.target }; r.mesh.position.set(r.cur.x, r.cur.y, r.cur.z); r.mesh.scale.set(r.cur.sx, r.cur.sy, r.cur.sz); }
    animUntil = 0; gGap.visible = true;
    scene.updateMatrixWorld(true);
  }

  /* ---- labels ---- */
  const CHAR_W = 6.7;
  function poolEl(i) {
    let el = lblPool[i];
    if (!el) { el = document.createElement('div'); el.className = 'lbl'; lblHost.append(el); lblPool[i] = el; }
    return el;
  }
  const rectsHit = (a, b) => a.x < b.x + b.w + 2 && b.x < a.x + a.w + 2 && a.y < b.y + b.h + 1 && b.y < a.y + a.h + 1;
  function updateLabels() {
    if (!lblHost || !renderer) return;
    const vw = Store.raw().view, W = host.clientWidth, H = host.clientHeight, small = smallHost();
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    const proj = (v) => { const p = v.clone().project(camera); return { x: (p.x + 1) / 2 * W, y: (1 - p.y) / 2 * H, z: p.z }; };
    const placed = [], out = [];
    const lineH = 15;
    const sizeOf = (text) => { const lines = String(text).split('\n'); return { w: Math.max(...lines.map((s) => s.length)) * CHAR_W + 10, h: lines.length * lineH + 3 }; };
    const hits = (r) => placed.some((p) => rectsHit(r, p));
    let leaders = '';

    // Callouts for floors (a column at the right of the stack), thinned so none overlap. Hidden on a small screen except the selected floor.
    if (vw.labels && !capturing) {
      const items = [];
      const byId = new Map();
      for (const r of recs) { if (!byId.has(r.id)) byId.set(r.id, []); byId.get(r.id).push(r); }
      const lv = new Map(Derived.get().levels.map((l) => [l.id, l]));
      const useName = new Map(Store.raw().uses.map((u) => [u.id, u.name]));
      if (cutInfo.on) {
        for (const c of cutLevels) {
          const l = lv.get(c.id); if (!l) continue;
          items.push({ id: c.id, world: c.world, text: `${l.name.slice(0, 12).toUpperCase()}  EL ${fmtFtIn(c.z)}`, sel: c.id === selectedId, order: l.index });
        }
      } else {
        for (const [id, rs] of byId) {
          const l = lv.get(id); if (!l) continue;
          const bx = new THREE.Box3(); for (const r of rs) bx.expandByObject(r.mesh);
          const anchor = new THREE.Vector3(bx.max.x, (bx.min.y + bx.max.y) / 2, (bx.min.z + bx.max.z) / 2);
          const uname = l.splits.length > 1 ? 'MIXED' : String(useName.get(l.splits[0].use) || '').toUpperCase().slice(0, 12);
          items.push({ id, world: anchor, text: `${l.name.slice(0, 10).toUpperCase()}  ${uname}  ${fmtInt(l.gross)} SF`, sel: id === selectedId, order: l.index });
        }
      }
      const pts = items.map((it) => ({ it, p: proj(it.world) })).filter((q) => q.p.z < 1 && q.p.x > -50 && q.p.x < W + 50 && q.p.y > -50 && q.p.y < H + 50);
      if (pts.length) {
        const maxLen = Math.max(...pts.map((q) => q.it.text.length)) * CHAR_W + 14;
        let colX = Math.max(...pts.map((q) => q.p.x)) + 26;
        if (colX + maxLen > W - 8) colX = Math.max(8, W - 8 - maxLen);
        const order = pts.slice().sort((a, b) => (b.it.sel - a.it.sel) || (a.p.y - b.p.y));
        const taken = [];
        for (const q of order) {
          if (small && !q.it.sel) continue;
          if (!q.it.sel && taken.some((y) => Math.abs(y - q.p.y) < lineH + 3)) continue;
          // a floor too thin on screen to carry a label is skipped unless selected
          taken.push(q.p.y);
          const sz = sizeOf(q.it.text);
          const r = { x: colX, y: q.p.y - sz.h / 2, w: sz.w, h: sz.h };
          if (r.y < 4 || r.y + r.h > H - 4) continue;
          placed.push(r);
          out.push({ ...r, text: q.it.text, cls: `floor${q.it.sel ? ' sel' : ''}`, kind: 'floor' });
          leaders += `M${q.p.x.toFixed(1)} ${q.p.y.toFixed(1)}L${(colX - 2).toFixed(1)} ${q.p.y.toFixed(1)}M${(q.p.x + 2.5).toFixed(1)} ${q.p.y.toFixed(1)}a2.5 2.5 0 1 0 -5 0a2.5 2.5 0 1 0 5 0`;
        }
      }
    }
    // Dimension texts and notes, by priority. A label that overlaps one already placed is dropped.
    const rest = overlayItems.slice().sort((a, b) => a.prio - b.prio);
    for (const it of rest) {
      if (capturing) break;
      if (small && ((it.kind === 'dim' && it.prio > 1.01) || (it.kind === 'note' && it.cls !== 'envl' && it.cls !== 'north'))) continue;
      if (it.kind === 'dim' && it.span) {
        const a = proj(it.span[0]), b = proj(it.span[1]);
        if (a.z >= 1 || b.z >= 1) continue;
        const len = Math.hypot(a.x - b.x, a.y - b.y);
        const sz = sizeOf(it.text);
        if (len < sz.w * 0.8) continue;
      }
      const p = proj(it.world);
      if (p.z >= 1 || p.x < 0 || p.x > W || p.y < 0 || p.y > H) continue;
      const sz = sizeOf(it.text);
      let x = p.x - sz.w / 2, y = p.y - sz.h / 2;
      if (it.anchor === 'tl') { x = p.x + 4; y = p.y - sz.h - 4; }
      if (it.anchor === 'tr') { x = p.x - sz.w - 4; y = p.y - sz.h - 4; }
      if (it.small) {
        if (it.tag === 'ftf') { x = p.x - sz.w - 10; y = p.y - sz.h / 2; }
      }
      const r = { x, y, w: sz.w, h: sz.h };
      if (r.x < 2 || r.x + r.w > W - 2 || r.y < 2 || r.y + r.h > H - 2) continue;
      if (hits(r)) continue;
      placed.push(r);
      out.push({ ...r, text: it.text, cls: `${it.kind} ${it.cls || ''}`, kind: it.kind });
    }
    // draw
    for (let i = 0; i < out.length; i++) {
      const el = poolEl(i), o = out[i];
      if (el.dataset.t !== o.text) { el.textContent = o.text; el.dataset.t = o.text; }
      if (el.dataset.c !== o.cls) { el.className = `lbl ${o.cls}`; el.dataset.c = o.cls; }
      el.style.transform = `translate(${o.x.toFixed(1)}px,${o.y.toFixed(1)}px)`;
      el.style.display = '';
    }
    for (let i = out.length; i < lblPool.length; i++) lblPool[i].style.display = 'none';
    lblSvg.firstChild.setAttribute('d', leaders);
    lastLabels = out;
  }

  /* ---- frame loop ---- */
  function resize() {
    if (!renderer || !host.clientWidth || !host.clientHeight) return;
    renderer.setSize(host.clientWidth, host.clientHeight);
    camera.aspect = host.clientWidth / host.clientHeight;
    applyInsets();
    camera.updateProjectionMatrix();
    needsRender = true;
    if (!framed) { framed = true; if (recs.length || dirty) { if (dirty) { rebuild(); dirty = false; } setView(viewId, false); } }
  }
  function frame(now) {
    requestAnimationFrame(frame);
    if (!renderer || capturing) return;
    if (dirty || builtEpoch !== themeEpoch) { rebuild(); dirty = false; needsRender = true; }
    const moving = stepBlocks(now);
    if (moving) { needsRender = true; renderer.shadowMap.needsUpdate = true; if (selectedId) buildSelection(); }
    else if (animUntil && now >= animUntil) { animUntil = 0; gGap.visible = true; needsRender = true; renderer.shadowMap.needsUpdate = true; if (selectedId) buildSelection(); updateSun(); }
    if (tween) {
      const k = Math.min(1, (now - tween.t0) / tween.dur), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      camera.position.lerpVectors(tween.p0, tween.pose.pos, e);
      controls.target.lerpVectors(tween.t0v, tween.pose.target, e);
      controls.update();
      if (k >= 1) tween = null;
      needsRender = true;
    }
    if (controls.update()) needsRender = true;
    if (needsRender) { renderer.render(scene, camera); updateLabels(); needsRender = false; }
  }

  /* ---- picking ---- */
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
  function pick(clientX, clientY) {
    if (!renderer) return null;
    const r = renderer.domElement.getBoundingClientRect();
    ptr.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ptr, camera);
    ray.params.Line = { threshold: 0 };
    const hit = ray.intersectObjects(recs.map((q) => q.mesh), false).find((h) => !clipOn() || cutPlane.distanceToPoint(h.point) >= -0.01);
    return hit ? hit.object.userData.id : null;
  }
  /** Client coordinates of the middle of a floor's south face (tests, and a "show me" aid). The south face is on the outside of the stack, so a tap there is not hidden by a floor above. */
  function screenOf(id) {
    const ms = recs.filter((r) => r.id === id).map((r) => r.mesh);
    if (!ms.length || !renderer) return null;
    scene.updateMatrixWorld();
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
    renderer.localClippingEnabled = true;
    host.append(renderer.domElement);
    lblHost = $('lbls');
    if (lblHost) {
      lblSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      lblSvg.setAttribute('class', 'lbl-lines'); lblSvg.append(document.createElementNS('http://www.w3.org/2000/svg', 'path'));
      lblHost.append(lblSvg);
    }
    buildScene();
    camera = new THREE.PerspectiveCamera(FOV, 1, 4, 60000);
    camera.position.set(300, 250, 300);
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.12;
    controls.maxPolarAngle = Math.PI / 2; controls.minDistance = 20; controls.maxDistance = 30000;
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

  /** The labels, drawn onto a screenshot (the canvas does not hold them). `scale` is image pixels per CSS pixel. */
  async function withLabels(blob, scale) {
    if (!lastLabels.length) return blob;
    const bmp = await createImageBitmap(blob);
    const cv = document.createElement('canvas'); cv.width = bmp.width; cv.height = bmp.height;
    const g = cv.getContext('2d');
    g.drawImage(bmp, 0, 0);
    const bp = isBp();
    const ink = bp ? '#eaf6ff' : '#1b1f24', bg = bp ? 'rgba(11,37,69,0.86)' : 'rgba(255,255,255,0.88)', edge = bp ? 'rgba(159,216,240,0.7)' : 'rgba(16,20,26,0.35)';
    g.font = `${10.5 * scale}px "IBM Plex Mono", ui-monospace, Menlo, monospace`;
    g.textBaseline = 'middle';
    for (const o of lastLabels) {
      const x = o.x * scale, y = o.y * scale, w = o.w * scale, hh = o.h * scale;
      g.fillStyle = bg; g.fillRect(x, y, w, hh); g.strokeStyle = edge; g.lineWidth = Math.max(1, scale * 0.8); g.strokeRect(x, y, w, hh);
      g.fillStyle = ink;
      String(o.text).split('\n').forEach((line, i) => g.fillText(line, x + 5 * scale, y + (1.5 + 7.5 + i * 15) * scale));
    }
    return await new Promise((res) => cv.toBlob((b) => res(b || blob), 'image/png'));
  }
  async function capture(overlay, scale = 2) {
    if (!renderer) throw new Error('The 3D view is not available.');
    capturing = true;
    try {
      if (dirty) { rebuild(); dirty = false; }
      finishAnimation();
      disposeGroup(gSel);
      renderer.shadowMap.needsUpdate = true;
      const blob = await ShotMod.captureView({ renderer, scene, camera, scale, overlay });
      const k = blob.captureInfo && host.clientWidth ? blob.captureInfo.width / host.clientWidth : scale;
      return await withLabels(blob, k);
    } finally {
      capturing = false;
      buildSelection();
      needsRender = true;
    }
  }

  const boxOf = (r) => ({ use: r.use, flagged: r.mesh.userData.flagged, color: r.mesh.material.color.getHexString(), y: r.target.y, h: r.target.sy, w: r.target.sx, d: r.target.sz, x: r.target.x, z: r.target.z });
  return {
    init, setView, capture, pick, screenOf,
    fit: () => setView(viewId || 'iso', true),
    ready: () => !!renderer,
    canvas: () => (renderer ? renderer.domElement : null),
    setSelected(id) { selectedId = id || null; if (renderer) { buildSelection(); needsRender = true; } },
    refresh() { dirty = true; },
    flush() { if (renderer && dirty) { rebuild(); dirty = false; needsRender = true; } },
    /** Jump any running animation to its end (tests, screenshots). */
    settle() { if (renderer) { if (dirty) { rebuild(); dirty = false; } finishAnimation(); updateSun(); needsRender = true; } },
    animating: () => recs.some((r) => r.from),
    onView: (fn) => viewListeners.push(fn),
    view: () => viewId,
    bumpTheme: () => { themeEpoch++; mats.forEach((m) => m.dispose()); mats.clear(); },
    redrawLabels: () => { needsRender = true; },
    info: () => ({ ...lastInfo, selected: selectedId, view: viewId, meshes: recs.length, selOverlay: gSel.children.length, distance: camera ? camera.position.distanceTo(controls.target) : 0, pixel: renderer ? [renderer.domElement.width, renderer.domElement.height] : null,
      theme: themeName(), grid: gridInfo, shadows: !!(sunLight && sunLight.castShadow && shadowGround.visible), shadowMap: sunLight ? sunLight.shadow.mapSize.x : 0,
      cut: { ...cutInfo }, clip: clipOn(), labels: lastLabels.filter((l) => l.kind === 'floor').length, labelTexts: lastLabels.map((l) => l.text),
      sun: lastSun ? { altitude: lastSun.altitude, azimuth: lastSun.azimuth, up: lastSun.up } : null,
      gapVisible: gGap.visible, gapChildren: gGap.children.length, cutChildren: gCut.children.length }),
    meshesOf: (id) => recs.filter((r) => r.id === id).map(boxOf),
    siteObjects: () => gSite.children.map((o) => o.userData.kind || o.type),
    cutObjects: () => gCut.children.map((o) => o.userData.kind || o.type),
    stackTop: () => stackBox.max.y,
    shadowInfo: () => { const c = sunLight.shadow.camera; return { light: sunLight.position.toArray().map((v) => Math.round(v)), cast: sunLight.castShadow, frustum: [c.left, c.right, c.bottom, c.top, c.near, c.far].map((v) => Math.round(v)), ground: shadowGround.visible, receive: shadowGround.receiveShadow, mapSize: sunLight.shadow.mapSize.toArray(), enabled: renderer.shadowMap.enabled, auto: renderer.shadowMap.autoUpdate, stackBox: stackBox.min.toArray().concat(stackBox.max.toArray()).map((v) => Math.round(v)) }; },
  };
})();
