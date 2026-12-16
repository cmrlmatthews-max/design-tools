// Run: node test/program.study.test.mjs
// Program Stack blueprint study: the zoning envelope, the program-mix bar data, use groups and the exploded offsets,
// the section cut rectangles, generic streets and neighbors, and the new state fields (view, sun) with the derived additions.
const C = await import("../src/program/calc.js");
const St = await import("../src/program/study.js");
const { PRESETS } = await import("../src/program/presets.js");
const { programDerived } = await import("../src/program/derived.js");
const PJ = await import("../src/shared/project.js");

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log("  ok   " + name); }
  catch (e) { fail++; console.log("  FAIL " + name + "\n       " + e.message); }
}
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
const ok = (c, m = "assertion failed") => { if (!c) throw new Error(m); };
const near = (a, b, tol = 1e-6, m = "") => { if (!(Math.abs(a - b) <= tol)) throw new Error(`${m} expected ${b} +-${tol}, got ${a}`); };

console.log("program.study.test.mjs");
const podium = () => PRESETS[0].build();

/* ---------- envelope ---------- */
t("envelope: buildable footprint x height limit, max GFA = FAR x site area (the podium preset)", () => {
  const s = podium(), c = C.compute(s), e = St.envelope(s, c);
  // site 220 x 198, setbacks 10 / 10 / 15 / 15 -> buildable 200 x 168
  near(e.width, 200); near(e.depth, 168); near(e.footprint, 33600);
  near(e.height, 150); near(e.volume, 33600 * 150);
  near(e.maxGfa, 6 * 43560);
  ok(e.exists && e.hasFootprint && e.hasHeight);
});
t("envelope: the gap to the stack (FAR left, GFA left, height left, volume used)", () => {
  const s = podium(), c = C.compute(s), e = St.envelope(s, c);
  near(e.farLeft, 6 - c.metrics.far, 1e-9);
  near(e.gfaLeft, 6 * 43560 - c.metrics.gfa, 1e-6);
  near(e.heightLeft, 150 - c.metrics.height, 1e-9);
  near(e.stackVolume, c.levels.reduce((t0, l) => t0 + l.gross * l.ftf, 0), 1e-6);
  near(e.volumeUsed, e.stackVolume / e.volume, 1e-12);
  ok(e.volumeUsed > 0 && e.volumeUsed < 1);
});
t("envelope: a stack over the limits gives negative left values", () => {
  const s = podium(); s.site.far = 3; s.site.height = 100;
  const e = St.envelope(s, C.compute(s));
  ok(e.farLeft < 0 && e.gfaLeft < 0 && e.heightLeft < 0, JSON.stringify([e.farLeft, e.gfaLeft, e.heightLeft]));
  near(e.maxGfa, 3 * 43560);
});
t("envelope: a limit of 0 means no limit, so there is no volume or no max GFA, and the numbers stay null", () => {
  const noH = podium(); noH.site.height = 0;
  let e = St.envelope(noH, C.compute(noH));
  ok(!e.exists && e.hasFootprint && !e.hasHeight && e.volume === 0 && e.heightLeft === null);
  ok(e.maxGfa !== null && e.farLeft !== null);
  const noFar = podium(); noFar.site.far = 0;
  e = St.envelope(noFar, C.compute(noFar));
  ok(e.exists && e.maxGfa === null && e.farLeft === null && e.gfaLeft === null);
  ok(e.volume > 0);
});
t("envelope: setbacks that leave nothing give no envelope; no site gives none", () => {
  const s = podium(); s.site.side = 120;
  let e = St.envelope(s, C.compute(s));
  ok(!e.exists && !e.hasFootprint && e.volume === 0);
  const blank = C.defaultState(); blank.site = { ...blank.site, area: 0, width: 0, depth: 0 };
  e = St.envelope(blank, C.compute(blank));
  ok(!e.exists && e.maxGfa === null);
});
t("envelope: a site with no setbacks is the whole lot; a simple box sums by hand", () => {
  const s = C.defaultState();
  s.site = { area: 10000, width: 100, depth: 100, far: 2, height: 60, coverage: 0, front: 0, side: 0, rear: 0 };
  const e = St.envelope(s, C.compute(s));
  eq([e.width, e.depth, e.footprint, e.volume, e.maxGfa], [100, 100, 10000, 600000, 20000]);
});

/* ---------- mix bar ---------- */
t("mix bar: one segment per use with area, in Uses order, percents add to exactly 100", () => {
  for (const p of PRESETS) {
    const s = p.build(), c = C.compute(s), m = St.mixBar(s, c);
    ok(m.segments.length > 0, p.name);
    eq(m.segments.reduce((a, x) => a + x.pct, 0), 100, p.name);
    near(m.total, c.metrics.gross, 1e-6, p.name);
    near(m.segments.reduce((a, x) => a + x.gross, 0), c.metrics.gross, 1e-6, p.name);
    const order = s.uses.map((u) => u.id).filter((id) => m.segments.some((x) => x.id === id));
    eq(m.segments.map((x) => x.id), order, p.name);
    for (const x of m.segments) ok(x.gross > 0 && /^#[0-9a-f]{6}$/i.test(x.color), p.name);
  }
});
t("mix bar: the podium preset numbers (gross by use)", () => {
  const s = podium(), m = St.mixBar(s, C.compute(s));
  const by = Object.fromEntries(m.segments.map((x) => [x.id, x]));
  near(by.residential.gross, 8 * 22000 + 12000);        // eight floors plus half of the amenity deck
  near(by.parking.gross, 96000);
  near(by.retail.gross, 12800);
  near(by.residential.exact, (188000 / 328000) * 100, 1e-9);
  eq(by.residential.pct, 57);
  near(m.total, 328000);
});
t("mix bar: start offsets run from 0 to 100; largest remainder resolves 1/3 + 1/3 + 1/3 to 34 + 33 + 33", () => {
  const s = C.defaultState();
  s.floors = [["residential", 3000], ["office", 3000], ["retail", 3000]].map(([use, gross], i) => ({ id: `f${i + 1}`, name: `L${i + 1}`, use, mix: [], gross, ftf: 10, eff: null, aspect: 1.5, notes: "" }));
  const m = St.mixBar(s, C.compute(s));
  eq(m.segments.map((x) => x.pct), [34, 33, 33]);
  near(m.segments[0].start, 0); near(m.segments[1].start, 100 / 3, 1e-9); near(m.segments[2].start + m.segments[2].exact, 100, 1e-9);
});
t("mix bar: an empty sheet has no segments and a zero total; a use without area is left out", () => {
  const e = St.mixBar(C.defaultState(), C.compute(C.defaultState()));
  eq(e, { total: 0, segments: [] });
  const s = podium(); s.floors = s.floors.filter((f) => f.use !== "parking" && !(f.mix || []).length);
  const m = St.mixBar(s, C.compute(s));
  ok(!m.segments.some((x) => x.id === "parking"));
});

/* ---------- exploded view ---------- */
t("use groups: consecutive floors of one use form a group (the podium preset: mixed, parking, amenity, residential)", () => {
  const s = podium(), c = C.compute(s), g = St.useGroups(c.levels);
  eq(g.groups.map((x) => [x.use, x.levels.length]), [["retail", 1], ["parking", 3], ["amenity", 1], ["residential", 8]]);
  eq(c.levels.map((l) => g.of[l.id]), [0, 1, 1, 1, 2, 3, 3, 3, 3, 3, 3, 3, 3]);
});
t("exploded offsets: one gap per group below, zero for the first group, extra = (groups - 1) x gap", () => {
  const s = podium(), c = C.compute(s), o = St.explodeOffsets(c.levels, 30);
  eq(c.levels.map((l) => o.offsets[l.id]), [0, 30, 30, 30, 60, 90, 90, 90, 90, 90, 90, 90, 90]);
  eq([o.groups, o.extra], [4, 90]);
  eq(St.explodeOffsets(c.levels, 0).extra, 0);
  eq(St.explodeOffsets([], 24), { offsets: {}, groups: 0, extra: 0 });
});
t("exploded offsets: a use that appears twice, not next to itself, is two groups", () => {
  const s = C.defaultState();
  const mk = (id, use) => ({ id, name: id, use, mix: [], gross: 5000, ftf: 10, eff: null, aspect: 1.5, notes: "" });
  s.floors = [mk("a", "retail"), mk("b", "residential"), mk("c", "retail")];
  eq(St.useGroups(C.compute(s).levels).groups.length, 3);
});

/* ---------- section cut ---------- */
t("section range: half the site width for an x cut, half the depth for a y cut", () => {
  const s = podium();
  eq(St.sectionRange(s.site, "x"), { min: -110, max: 110 });
  eq(St.sectionRange(s.site, "y"), { min: -99, max: 99 });
});
t("section x = 0: one rectangle per drawn level for a one-use floor, spanning the plate depth and the floor height", () => {
  const s = podium(), c = C.compute(s), b = c.build;
  const r = St.sectionRects(c.levels, { cx: b.cx, cy: b.cy }, "x", 0);
  const l6 = c.levels[5], r6 = r.filter((q) => q.id === l6.id);
  eq(r6.length, 1);
  near(r6[0].a1 - r6[0].a0, l6.d); near(r6[0].z0, l6.z0); near(r6[0].z1, l6.z1);
  near((r6[0].a0 + r6[0].a1) / 2, b.cy);
  eq(r.filter((q) => q.id === c.levels[0].id).length, 1);       // level 1 is mixed (3 uses side by side along x); x = 0 cuts only one of them
});
t("section: a mixed floor is cut once at a plane through a block, in the use order along x", () => {
  const s = podium(), c = C.compute(s), b = c.build, l1 = c.levels[0];
  const left = St.sectionRects([l1], { cx: b.cx, cy: b.cy }, "x", b.cx - l1.w / 2 + 1);
  eq(left.map((q) => q.use), ["retail"]);
  const right = St.sectionRects([l1], { cx: b.cx, cy: b.cy }, "x", b.cx + l1.w / 2 - 1);
  eq(right.map((q) => q.use), ["amenity"]);
  const mid = St.sectionRects([l1], { cx: b.cx, cy: b.cy }, "x", b.cx - l1.w / 2 + l1.w * 0.5);
  eq(mid.map((q) => q.use), ["lobby"]);
});
t("section y: the cut spans the blocks along x; a mixed floor gives one rectangle per use", () => {
  const s = podium(), c = C.compute(s), b = c.build;
  const r = St.sectionRects(c.levels, { cx: b.cx, cy: b.cy }, "y", 0);
  const l1 = r.filter((q) => q.id === c.levels[0].id);
  eq(l1.map((q) => q.use), ["retail", "lobby", "amenity"]);
  near(l1[0].a0, b.cx - c.levels[0].w / 2); near(l1[2].a1, b.cx + c.levels[0].w / 2);
  near(l1[1].a0, l1[0].a1);
});
t("section: a plane outside a plate takes nothing from it; outside the stack takes nothing", () => {
  const s = podium(), c = C.compute(s), b = c.build;
  eq(St.sectionRects(c.levels, { cx: b.cx, cy: b.cy }, "x", 500), []);
  eq(St.sectionRects(c.levels, { cx: b.cx, cy: b.cy }, "y", -500), []);
  const l1 = c.levels[0], l6 = c.levels[5];
  const x = b.cx + (l1.w / 2 + l6.w / 2) / 2 + 0.01;      // outside the narrower plate, inside the wider one
  const r = St.sectionRects(c.levels, { cx: b.cx, cy: b.cy }, "x", b.cx + l6.w / 2 + 0.5);
  ok(r.every((q) => q.id !== l6.id), "narrow plate should not be cut");
  ok(r.some((q) => q.id === l1.id), "wide plate should be cut");
  void x;
});
t("section: the exploded offsets lift the rectangles", () => {
  const s = podium(), c = C.compute(s), b = c.build, o = St.explodeOffsets(c.levels, 30).offsets;
  const flat = St.sectionRects(c.levels, { cx: b.cx, cy: b.cy }, "x", 0), up = St.sectionRects(c.levels, { cx: b.cx, cy: b.cy }, "x", 0, o);
  eq(flat.length, up.length);
  near(up[up.length - 1].z0 - flat[flat.length - 1].z0, 90);
  near(up[0].z0, flat[0].z0);
});

/* ---------- streets and neighbors ---------- */
t("streets: off gives nothing; default south and east, 60 ft wide, outside the property line", () => {
  const site = { width: 220, depth: 198 };
  eq(St.streetBands(site, { on: false, width: 60, s: true, e: true, n: false, w: false }), []);
  const b = St.streetBands(site, { on: true, width: 60, s: true, e: true, n: false, w: false });
  eq(b.map((x) => x.edge), ["s", "e"]);
  eq([b[0].y0, b[0].y1, b[0].x0, b[0].x1], [-99 - 60, -99, -110, 170]);     // the south street runs over the east street's end
  eq([b[1].x0, b[1].x1, b[1].y0, b[1].y1], [110, 170, -159, 99]);
  eq(b.map((x) => x.width), [60, 60]);
});
t("streets: all four edges, no site, or width 0", () => {
  const all = St.streetBands({ width: 100, depth: 100 }, { on: true, width: 40, s: true, e: true, n: true, w: true });
  eq(all.length, 4);
  eq(St.streetBands({ width: 0, depth: 0 }, { on: true, width: 40, s: true, e: true, n: true, w: true }), []);
  eq(St.streetBands({ width: 100, depth: 100 }, { on: true, width: 0, s: true, e: true, n: true, w: true }), []);
});
t("neighbors: four generic masses outside the site, none overlapping it, the street width sets the gap", () => {
  const site = { width: 220, depth: 198 };
  const n = St.contextBlocks(site, { on: true, width: 60, s: true, e: true, n: false, w: false });
  eq(n.length, 4);
  for (const q of n) {
    const outside = q.x - q.w / 2 >= 110 - 1e-9 || q.x + q.w / 2 <= -110 + 1e-9 || q.y - q.d / 2 >= 99 - 1e-9 || q.y + q.d / 2 <= -99 + 1e-9;
    ok(outside, `${q.id} overlaps the site`); ok(q.h > 0 && q.w > 0 && q.d > 0);
  }
  const south = n.find((q) => q.id === "ctx-s");
  near(south.y + south.d / 2, -99 - 60, 1e-9);
  const north = n.find((q) => q.id === "ctx-n");
  near(north.y - north.d / 2, 99 + 24, 1e-9);        // no north street: 24 ft gap
  eq(St.contextBlocks({ width: 0, depth: 0 }, null), []);
  eq(St.contextBlocks(site, null).length, 4);
});

/* ---------- state, view, sun, derived, project ---------- */
t("state: view and sun get defaults; bad values are repaired; undo-safe copies", () => {
  const s = C.normalizeState({});
  eq(s.view, C.defaultView()); eq(s.sun, C.defaultSun());
  eq([s.sun.lat, s.sun.lon, s.sun.minutes, s.sun.date, s.sun.north], [33.75, -84.39, 900, "", 0]);
  const bad = C.normalizeState({ view: { exploded: "yes", explodeGap: 9999, cut: { on: true, axis: "z", pos: "x" }, streets: { on: true, width: 3 } }, sun: { date: "tomorrow", minutes: 99999, lat: 200, lon: "-84", tz: 99 } });
  eq(bad.view.exploded, false); eq(bad.view.explodeGap, 200); eq(bad.view.cut, { on: true, axis: "x", pos: 0 }); eq(bad.view.streets.width, 20);
  eq([bad.sun.date, bad.sun.minutes, bad.sun.lat, bad.sun.lon, bad.sun.tz], ["", 1439, 90, -84, 14]);
  const good = C.normalizeState({ view: { shadows: true, labels: false, cut: { on: true, axis: "y", pos: -12.5 } }, sun: { date: "2026-12-21", minutes: 540, north: 30, dst: false } });
  eq([good.view.shadows, good.view.labels, good.view.cut], [true, false, { on: true, axis: "y", pos: -12.5 }]);
  eq([good.sun.date, good.sun.minutes, good.sun.north, good.sun.dst], ["2026-12-21", 540, 30, false]);
  eq(C.normalizeState(JSON.parse(JSON.stringify(good))), good);
});
t("derived: the earlier fields are unchanged and the new envelope and mix fields have the documented shape", () => {
  const s = podium(), d = programDerived(s);
  eq(Object.keys(d), ["site", "levels", "uses", "limits", "metrics", "envelope", "mix"]);
  eq(Object.keys(d.envelope), ["exists", "width", "depth", "footprint", "height", "volume", "maxGfa", "farLeft", "gfaLeft", "heightLeft", "stackVolume", "volumeUsed"]);
  eq([d.envelope.exists, d.envelope.width, d.envelope.depth, d.envelope.footprint, d.envelope.height, d.envelope.volume, d.envelope.maxGfa], [true, 200, 168, 33600, 150, 5040000, 261360]);
  near(d.envelope.farLeft, 6 - d.metrics.far, 0.006); near(d.envelope.heightLeft, 150 - d.metrics.height, 0.06);
  eq(d.mix.reduce((a, x) => a + x.pct, 0), 100);
  eq(Object.keys(d.mix[0]), ["use", "gross", "pct"]);
  eq(d.metrics.gfa, 232000); eq(d.limits.far.limit, 6);
});
t("derived: no limits gives nulls; JSON round trip is stable", () => {
  const s = podium(); s.site.far = 0; s.site.height = 0;
  const d = programDerived(s);
  eq([d.envelope.exists, d.envelope.volume, d.envelope.maxGfa, d.envelope.farLeft, d.envelope.gfaLeft, d.envelope.heightLeft, d.envelope.volumeUsed], [false, 0, null, null, null, null, null]);
  eq(JSON.parse(JSON.stringify(d)), d);
});
t("project: the view and sun settings are saved in the program state, and read back", () => {
  const s = podium(); s.view.shadows = true; s.view.cut = { on: true, axis: "y", pos: 12 }; s.sun.date = "2026-06-21"; s.sun.minutes = 555;
  let doc = PJ.newProject({ name: "Study" });
  doc = PJ.writeSection(doc, "program", { tool: "program", schema: 1, state: s, derived: programDerived(s), note: s.name });
  ok(PJ.validate(doc).ok, PJ.validate(doc).errors.join("; "));
  const back = C.normalizeState(PJ.getSection(PJ.parse ? PJ.parse(JSON.stringify(doc)) : doc, "program").state);
  eq(back.view, s.view); eq(back.sun, s.sun);
});
t("a state from before the study fields (no view, no sun) loads with the defaults", () => {
  const old = podium(); delete old.view; delete old.sun;
  const s = C.normalizeState(old);
  eq(s.view, C.defaultView()); eq(s.sun, C.defaultSun());
  eq(s.floors.length, 13);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
