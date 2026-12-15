// Run: node test/program.calc.test.mjs
// Program Stack math: FAR, coverage, height, buildable fit, parking, mixed floors, the FAR toggle, floor editing, massing import.
const C = await import("../src/program/calc.js");
const { PRESETS } = await import("../src/program/presets.js");

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log("  ok   " + name); }
  catch (e) { fail++; console.log("  FAIL " + name + "\n       " + e.message); }
}
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
const near = (a, b, tol = 1e-6, m = "") => { if (!(Math.abs(a - b) <= tol)) throw new Error(`${m} expected ${b} +-${tol}, got ${a}`); };
const ok = (c, m = "assertion failed") => { if (!c) throw new Error(m); };

console.log("program.calc.test.mjs");

// A small sheet: site 100 x 100 (10,000 sf), FAR 3, height 100, coverage 60, setbacks 10 / 10 / 10.
function sheet(rows, site = {}) {
  const s = C.defaultState();
  s.site = { area: 10000, width: 100, depth: 100, far: 3, height: 100, coverage: 60, front: 10, side: 10, rear: 10, ...site };
  s.floors = rows.map((r, i) => ({ id: `f${i + 1}`, name: `Level ${i + 1}`, use: "residential", mix: [], gross: 5000, ftf: 10, eff: null, aspect: 1, notes: "", ...r }));
  return s;
}

t("FAR is counted GFA over site area", () => {
  const c = C.compute(sheet([{ gross: 6000 }, { gross: 6000 }, { gross: 6000 }]));
  near(c.metrics.gfa, 18000); near(c.metrics.far, 1.8);
  eq(c.limits.far.state, "pass");
});
t("FAR over the limit flags, and flags the floors that pass the limit", () => {
  const c = C.compute(sheet([{ gross: 10000 }, { gross: 10000 }, { gross: 10000 }, { gross: 10000 }], { coverage: 100, side: 0, front: 0, rear: 0 }));
  near(c.metrics.far, 4); eq(c.limits.far.state, "flag");
  eq(c.levels.map((l) => l.flags.includes("far")), [false, false, false, true]);
});
t("FAR equal to the limit passes", () => {
  const c = C.compute(sheet([{ gross: 10000 }, { gross: 10000 }, { gross: 10000 }], { coverage: 100, side: 0, front: 0, rear: 0 }));
  eq(c.limits.far.state, "pass");
});
t("FAR-exempt toggle: parking does not count by default, and a toggle changes the total", () => {
  const s = sheet([{ use: "parking", gross: 8000 }, { gross: 5000 }]);
  let c = C.compute(s);
  near(c.metrics.gfa, 5000); near(c.metrics.gross, 13000);
  s.uses.find((u) => u.id === "parking").countsFar = true;
  c = C.compute(s);
  near(c.metrics.gfa, 13000); near(c.metrics.far, 1.3);
  s.uses.find((u) => u.id === "residential").countsFar = false;
  c = C.compute(s);
  near(c.metrics.gfa, 8000);
});
t("height is the sum of floor-to-floor heights; a floor above the limit flags", () => {
  const c = C.compute(sheet([{ ftf: 40 }, { ftf: 40 }, { ftf: 25 }]));
  near(c.metrics.height, 105); eq(c.limits.height.state, "flag");
  eq(c.levels.map((l) => [l.z0, l.z1]), [[0, 40], [40, 80], [80, 105]]);
  eq(c.levels.map((l) => l.flags.includes("height")), [false, false, true]);
  eq(C.compute(sheet([{ ftf: 50 }, { ftf: 50 }])).limits.height.state, "pass");
});
t("no limit set: the badge reads none", () => {
  const c = C.compute(sheet([{}], { far: 0, height: 0, coverage: 0 }));
  eq([c.limits.far.state, c.limits.height.state, c.limits.coverage.state], ["none", "none", "none"]);
});
t("plate size from area and aspect", () => {
  const p = C.plateSize(7200, 2);
  near(p.w, 120); near(p.d, 60);
  eq(C.plateSize(0, 2), { w: 0, d: 0 });
  const q = C.plateSize(5000, 99);          // clamped to 5
  near(q.w / q.d, 5);
});
t("coverage uses the footprint of the stack (union of centered plates)", () => {
  // 6000 sf at 2:1 is about 109.5 x 54.8; 6000 sf at 0.5:1 is 54.8 x 109.5. The union is a cross.
  const c = C.compute(sheet([{ gross: 6000, aspect: 2 }, { gross: 6000, aspect: 0.5 }], { coverage: 100, side: 0, front: 0, rear: 0 }));
  const w = Math.sqrt(12000), d = 6000 / w;
  near(c.metrics.footprint, w * d + d * w - d * d, 1e-6);
  ok(c.metrics.footprint > 6000 && c.metrics.footprint < 12000);
  near(C.unionArea([{ w: 10, d: 4 }, { w: 6, d: 8 }]), 10 * 4 + 6 * 8 - 6 * 4);
  near(C.unionArea([{ w: 10, d: 4 }, { w: 6, d: 3 }]), 40);
});
t("coverage over the limit flags the big floor", () => {
  const c = C.compute(sheet([{ gross: 7000 }, { gross: 3000 }], { coverage: 60 }));
  near(c.metrics.coverage, 70); eq(c.limits.coverage.state, "flag");
  eq(c.levels.map((l) => l.flags.includes("coverage")), [true, false]);
});
t("buildable fit: setbacks shrink the buildable rectangle; a plate that is too wide flags", () => {
  const b = C.buildable(sheet([]).site);
  near(b.width, 80); near(b.depth, 80); near(b.area, 6400); near(b.cx, 0); near(b.cy, 0);
  eq(C.compute(sheet([{ gross: 6400 }])).limits.buildable.state, "pass");
  const c = C.compute(sheet([{ gross: 6500 }]));
  eq(c.limits.buildable.state, "flag"); eq(c.levels[0].flags.includes("buildable"), true);
  const wide = C.compute(sheet([{ gross: 4000, aspect: 4 }]));            // 126 x 31.6, too wide
  eq(wide.limits.buildable.state, "flag");
});
t("an uneven setback moves the buildable center; the front is the south edge", () => {
  const b = C.buildable(sheet([], { front: 30, rear: 10, side: 10 }).site);
  near(b.y0, -20); near(b.y1, 40); near(b.cy, 10); near(b.cx, 0);
});
t("setbacks that leave nothing: not ok, and a floor flags", () => {
  const s = sheet([{}], { side: 60 });
  eq(C.buildable(s.site).ok, false);
  eq(C.compute(s).limits.buildable.state, "flag");
});
t("site edits keep area = width x depth", () => {
  let s = C.setSiteField({ area: 10000, width: 100, depth: 100 }, "width", 200);
  eq([s.width, s.depth, s.area], [200, 100, 20000]);
  s = C.setSiteField(s, "area", 5000);
  eq(s.area, 5000); near(s.width * s.depth, 5000, 40); near(s.width / s.depth, 2, 0.02);
  s = C.setSiteField({ area: 0, width: 0, depth: 0 }, "area", 10000);
  near(s.width * s.depth, 10000, 20);
});
t("mixed floor: gross splits by share; net uses each use's efficiency; parking counts follow the split", () => {
  const s = sheet([{ gross: 10000, mix: [{ use: "residential", pct: 60 }, { use: "amenity", pct: 40 }] }]);
  const c = C.compute(s);
  const l = c.levels[0];
  eq(l.splits.map((x) => [x.use, x.gross]), [["residential", 6000], ["amenity", 4000]]);
  near(l.net, 6000 * 0.82 + 4000 * 0.8);
  near(c.uses.find((u) => u.id === "residential").gross, 6000);
  near(c.uses.find((u) => u.id === "amenity").net, 3200);
  // a mix that does not add to 100 is scaled
  const c2 = C.compute(sheet([{ gross: 10000, mix: [{ use: "residential", pct: 30 }, { use: "retail", pct: 30 }] }]));
  eq(c2.levels[0].splits.map((x) => x.share), [0.5, 0.5]);
  // a mixed floor with a parking share that is exempt
  const c3 = C.compute(sheet([{ gross: 10000, mix: [{ use: "retail", pct: 50 }, { use: "parking", pct: 50 }] }]));
  near(c3.metrics.gfa, 5000);
  // a one-entry mix reads as one use; an unknown use falls back
  eq(C.splitsOf(sheet([]), { use: "nope", mix: [{ use: "retail", pct: 100 }] }), [{ use: "retail", share: 1 }]);
  eq(C.isMixed({ mix: [{ use: "a", pct: 1 }] }), false);
});
t("a floor efficiency overrides the use default for every share", () => {
  const c = C.compute(sheet([{ gross: 10000, eff: 70, mix: [{ use: "residential", pct: 50 }, { use: "amenity", pct: 50 }] }]));
  near(c.levels[0].net, 7000);
  near(C.compute(sheet([{ gross: 10000 }])).levels[0].net, 8200);
});
t("units and keys: net over average unit size, rounded down", () => {
  const c = C.compute(sheet([{ gross: 10000 }, { use: "hotel", gross: 10000 }]));
  eq(c.metrics.units, { residential: { label: "units", count: Math.floor(8200 / 850) }, hotel: { label: "keys", count: Math.floor(7500 / 400) } });
});
t("parking required: per unit, per key, per 1,000 sf; each use rounds up", () => {
  const s = sheet([{ gross: 10000 }, { use: "hotel", gross: 10000 }, { use: "office", gross: 10000 }, { use: "retail", gross: 2000 }]);
  const c = C.compute(s);
  const u = (id) => c.uses.find((x) => x.id === id).required;
  eq(u("residential"), Math.ceil(9 * 1));                    // 8200 / 850 = 9 units
  eq(u("hotel"), Math.ceil(18 * 0.6));                       // 7500 / 400 = 18 keys
  eq(u("office"), Math.ceil(10 * 2.5));
  eq(u("retail"), Math.ceil(2 * 4));
  eq(c.limits.parking.required, 9 + 11 + 25 + 8);
  eq(c.limits.parking.state, "info");                        // no parking floors on the sheet
});
t("parking provided from parking floors; pass and flag against required", () => {
  const s = sheet([{ use: "parking", gross: 35000, aspect: 1 }, { gross: 10000 }]);
  let c = C.compute(s);
  eq(c.limits.parking.provided, 100); eq(c.limits.parking.required, 9); eq(c.limits.parking.state, "pass");
  s.floors[0].gross = 700;
  c = C.compute(s);
  eq(c.limits.parking.provided, 2); eq(c.limits.parking.state, "flag");
  s.uses.find((u) => u.id === "parking").unitSize = 0;       // no stall size: nothing provided
  eq(C.compute(s).limits.parking.provided, 0);
});
t("no ratio and no parking floor: parking badge reads none", () => {
  const s = sheet([{ use: "amenity" }]);
  eq(C.compute(s).limits.parking.state, "none");
});
t("totals by use add up to the sheet", () => {
  const s = sheet([{ gross: 3000 }, { use: "retail", gross: 2000 }, { gross: 4000, mix: [{ use: "retail", pct: 25 }, { use: "lobby", pct: 75 }] }]);
  const c = C.compute(s);
  near(c.uses.reduce((t, u) => t + u.gross, 0), c.metrics.gross);
  near(c.uses.reduce((t, u) => t + u.net, 0), c.metrics.net);
  near(c.uses.reduce((t, u) => t + u.farGross, 0), c.metrics.gfa);
});
t("floor count and an empty sheet", () => {
  eq(C.compute(sheet([{}, {}, {}])).metrics.floors, 3);
  const c = C.compute(sheet([]));
  eq([c.metrics.floors, c.metrics.height, c.metrics.gfa, c.limits.height.state], [0, 0, 0, "pass"]);
});
t("no site area: FAR and coverage read none, nothing divides by zero", () => {
  const c = C.compute(sheet([{}], { area: 0, width: 0, depth: 0 }));
  eq([c.metrics.far, c.metrics.coverage, c.limits.far.state, c.limits.coverage.state, c.limits.buildable.state], [0, 0, "none", "none", "none"]);
});

/* ---------- editing ---------- */
const names = (fl) => fl.map((f) => f.name);
t("repeat a floor n times; Level names renumber", () => {
  let fl = sheet([{ name: "Level 1" }, { name: "Level 2", gross: 7000 }, { name: "Level 3" }]).floors;
  fl = C.repeatFloor(fl, 1, 3);
  eq(names(fl), ["Level 1", "Level 2", "Level 3", "Level 4", "Level 5", "Level 6"]);
  eq(fl.map((f) => f.gross), [5000, 7000, 7000, 7000, 7000, 5000]);
  eq(new Set(fl.map((f) => f.id)).size, 6);
  // custom names count up or get a suffix
  const p = C.repeatFloor([{ id: "f1", name: "P1", use: "parking", mix: [] }], 0, 2);
  eq(names(p), ["P1", "P2", "P3"]);
  eq(names(C.repeatFloor([{ id: "f1", name: "Podium", use: "parking", mix: [] }], 0, 2)), ["Podium", "Podium (2)", "Podium (3)"]);
  eq(C.repeatFloor(fl, 0, 0), fl);
});
t("repeat copies the mix and does not share it with the source", () => {
  const fl = C.repeatFloor(sheet([{ mix: [{ use: "residential", pct: 50 }, { use: "retail", pct: 50 }] }]).floors, 0, 1);
  fl[1].mix[0].pct = 10;
  eq(fl[0].mix[0].pct, 50);
});
t("repeat stops at the floor limit", () => {
  const fl = C.repeatFloor(sheet([{}]).floors, 0, 9999);
  eq(fl.length, C.MAX_FLOORS);
});
t("duplicate, delete, move, insert", () => {
  let fl = sheet([{ gross: 1000 }, { gross: 2000 }, { gross: 3000 }]).floors;
  fl = C.duplicateFloor(fl, 0);
  eq(fl.map((f) => f.gross), [1000, 1000, 2000, 3000]);
  fl = C.deleteFloor(fl, 1);
  eq(fl.map((f) => f.gross), [1000, 2000, 3000]);
  fl = C.moveFloor(fl, 0, 1);
  eq(fl.map((f) => f.gross), [2000, 1000, 3000]);
  eq(names(fl), ["Level 1", "Level 2", "Level 3"]);
  eq(C.moveFloor(fl, 2, 1), fl); eq(C.moveFloor(fl, 0, -1), fl);
  fl = C.insertFloor(fl, 1, C.makeFloor(fl, { gross: 4 }));
  eq(fl.map((f) => f.gross), [2000, 4, 1000, 3000]);
  eq(new Set(fl.map((f) => f.id)).size, 4);
});
t("fill up copies one column to the floors above", () => {
  const fl = sheet([{ ftf: 12 }, { ftf: 10 }, { ftf: 10 }, { ftf: 10 }]).floors;
  eq(C.fillUp(fl, 0, "ftf").map((f) => f.ftf), [12, 12, 12, 12]);
  eq(C.fillUp(fl, 0, "ftf", 2).map((f) => f.ftf), [12, 12, 12, 10]);
  eq(C.fillUp(fl, 1, "ftf").map((f) => f.ftf), [12, 10, 10, 10]);
  const mixed = sheet([{ mix: [{ use: "retail", pct: 50 }, { use: "lobby", pct: 50 }], use: "retail" }, {}]).floors;
  const f2 = C.fillUp(mixed, 0, "use");
  eq([f2[1].use, f2[1].mix.length], ["retail", 2]);
  eq(C.fillUp(fl, 0, "name"), fl);
});

/* ---------- cleaning ---------- */
t("normalizeState fills defaults, clamps, and fixes unknown uses", () => {
  const s = C.normalizeState({ name: "  ", site: { far: -4, height: "x" }, floors: [{ use: "ghost", gross: -5, ftf: 999, aspect: 99, eff: 500 }, 7, { mix: [{ use: "retail", pct: 1 }, { use: "ghost", pct: 9 }] }] });
  eq(s.name, "Untitled"); eq(s.site.far, 0); eq(s.site.height, 120);
  eq(s.floors.length, 2);
  eq([s.floors[0].use, s.floors[0].gross, s.floors[0].ftf, s.floors[0].aspect, s.floors[0].eff], ["residential", 0, 200, 5, 100]);
  eq(s.floors[1].mix, []);
  eq(s.uses.map((u) => u.id).slice(0, 3), ["residential", "hotel", "office"]);
  eq(C.normalizeState(null).floors, []);
});
t("normalizeState keeps custom uses and edits to built-in uses", () => {
  const raw = C.defaultState();
  raw.uses.find((u) => u.id === "parking").countsFar = true;
  raw.uses.push({ ...C.makeUse("Co-working", raw.uses) });
  raw.floors = [{ id: "a", name: "L", use: "co-working", gross: 100, ftf: 10, aspect: 1 }];
  const s = C.normalizeState(JSON.parse(JSON.stringify(raw)));
  eq(s.uses.find((u) => u.id === "parking").countsFar, true);
  eq(s.uses.find((u) => u.id === "co-working").builtin, false);
  eq(s.floors[0].use, "co-working");
});
t("every preset is clean, passes its own limits, and survives normalizeState", () => {
  eq(PRESETS.map((p) => p.name), ["Podium multifamily", "Hotel over retail", "Office tower", "Mixed-use tower"]);
  for (const p of PRESETS) {
    const s = p.build();
    eq(C.normalizeState(JSON.parse(JSON.stringify(s))), s, p.name);
    const c = C.compute(s);
    for (const k of ["far", "height", "coverage", "buildable"]) eq(c.limits[k].state, "pass", `${p.name} ${k}`);
    ok(c.limits.parking.state !== "flag", `${p.name} parking`);
    ok(c.levels.every((l) => l.flags.length === 0), `${p.name} flags`);
    ok(s.floors.length >= 12 && s.floors.some((f) => C.isMixed(f)), `${p.name} has mixed floors`);
  }
});

/* ---------- massing import ---------- */
const sq = (w, d, x = 0, y = 0) => [{ outer: [[x - w / 2, y - d / 2], [x + w / 2, y - d / 2], [x + w / 2, y + d / 2], [x - w / 2, y + d / 2]], holes: [] }];
const lvl = (index, name, zone, z, ftf, program, plates) => ({ index, name, zone, z, ftf, program, plates, core: null, spines: [] });
t("Start from massing: floors in z order with area, height, aspect, and use", () => {
  const derived = { levels: [
    lvl(3, "Floor 3", "tower", 33, 10, "residential", sq(90, 90)),
    lvl(1, "Floor 1", "podium", 0, 18, "retail", sq(100, 100)),
    lvl(2, "Floor 2", "podium", 18, 15, "amenity", sq(100, 50)),
    lvl(4, "Crown", "crown", 43, 20, null, sq(30, 30)),
  ] };
  const r = C.fromMassing(derived);
  eq(r.floors.map((f) => f.name), ["Level 1", "Level 2", "Level 3", "Level 4"]);
  eq(r.floors.map((f) => f.gross), [10000, 5000, 8100, 900]);
  eq(r.floors.map((f) => f.ftf), [18, 15, 10, 20]);
  eq(r.floors.map((f) => f.use), ["retail", "amenity", "residential", "mechanical"]);
  eq(r.floors.map((f) => f.aspect), [1, 2, 1, 1]);
  eq(r.floors[0].notes, "Floor 1");
  eq([r.skipped, r.total], [0, 4]);
  near(C.compute({ ...C.defaultState(), floors: r.floors }).metrics.height, 63);
});
t("Start from massing: plate with a hole, void floor, and levels below grade", () => {
  const holed = [{ outer: [[0, 0], [100, 0], [100, 100], [0, 100]], holes: [[[40, 40], [40, 60], [60, 60], [60, 40]]] }];
  const r = C.fromMassing({ levels: [
    lvl(1, "Deck 1", "deck", -21, 10.5, "parking", sq(50, 50)),
    lvl(2, "Deck 2", "deck", -10.5, 10.5, "parking", sq(50, 50)),
    lvl(3, "Floor 1", "bar", 0, 12, "residential", holed),
    lvl(4, "Floor 2", "bar", 12, 10, "residential", []),
  ] });
  eq(r.skipped, 2);
  eq(r.floors.map((f) => f.gross), [10000 - 400, 0]);
  eq(r.floors.map((f) => f.ftf), [12, 10]);
});
t("Start from massing: several towers on one podium become one mixed floor", () => {
  const r = C.fromMassing({ levels: [
    lvl(1, "Floor 1", "podium", 0, 15, "retail", sq(200, 100)),
    lvl(2, "Floor 2", "tower", 15, 10, "residential", sq(60, 60, -50, 0)),
    lvl(3, "Floor 2", "tower", 15, 10, "office", sq(60, 60, 50, 0)),
  ] });
  eq(r.floors.length, 2);
  eq(r.floors[1].gross, 7200); eq(r.floors[1].mix, [{ use: "residential", pct: 50 }, { use: "office", pct: 50 }]);
  eq(r.floors[1].use, "residential");
  eq(r.floors[1].aspect, 2.67);          // the box of both towers: 160 x 60
});
t("Start from massing: a program the sheet does not know falls back, and applyMassing keeps site and uses", () => {
  eq(C.useFromProgram({ zone: "bar", program: "senior" }), "residential");
  eq(C.useFromProgram({ zone: "bar", program: "leasing" }), "lobby");
  eq(C.useFromProgram({ zone: "deck", program: "residential" }), "parking");
  eq(C.useFromProgram({ zone: "tower", program: "weird" }), "residential");
  eq(C.useFromProgram({ zone: "tower", program: "co-working" }, [{ id: "co-working" }]), "co-working");
  const s = sheet([{}, {}]);
  s.site.far = 7;
  const r = C.applyMassing(s, { levels: [lvl(1, "Floor 1", "bar", 0, 11, "hotel", sq(80, 40))] });
  eq(r.state.floors.length, 1); eq(r.state.site.far, 7); eq(r.state.uses.length, s.uses.length);
  eq(s.floors.length, 2);
  eq(C.fromMassing(null).floors, []);
  eq(C.fromMassing({ levels: [5, null] }).floors, []);
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
