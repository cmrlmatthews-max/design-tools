// Run: node test/program.io.test.mjs
// Program Stack file side: CSV round trip and import, the program section (derived shape, validate, write, round trip), presets through both.
const C = await import("../src/program/calc.js");
const { PRESETS } = await import("../src/program/presets.js");
const { toCsv, fromCsv, parseRows, CSV_HEADER } = await import("../src/program/csv.js");
const { programDerived, SECTION_SCHEMA } = await import("../src/program/derived.js");
const PJ = await import("../src/shared/project.js");

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log("  ok   " + name); }
  catch (e) { fail++; console.log("  FAIL " + name + "\n       " + e.message); }
}
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
const ok = (c, m = "assertion failed") => { if (!c) throw new Error(m); };
const throws = (fn, re) => { try { fn(); } catch (e) { if (!re.test(e.message)) throw new Error("wrong message: " + e.message); return; } throw new Error("did not throw"); };

console.log("program.io.test.mjs");

/* ---------- CSV ---------- */
t("CSV: header, one row per floor, mix text, blank efficiency", () => {
  const s = PRESETS[0].build();
  const lines = toCsv(s).trim().split("\r\n");
  eq(lines[0], CSV_HEADER.join(","));
  eq(lines.length, s.floors.length + 1);
  ok(lines[1].includes("Retail 40%; Lobby/BOH 40%; Amenity 20%"), lines[1]);
  ok(lines[1].startsWith('Level 1,Retail,Retail 40%; Lobby/BOH 40%; Amenity 20%,32000,15,,1.2,'), lines[1]);
});
t("CSV round trip: every preset comes back with the same floors", () => {
  for (const p of PRESETS) {
    const s = p.build();
    const r = fromCsv(toCsv(s), s);
    eq(r.state.floors.map(({ id, ...f }) => f), s.floors.map(({ id, ...f }) => f), p.name);
    eq(r.warnings, []); eq(r.added, []);
  }
});
t("CSV: notes with commas, quotes, and line breaks survive", () => {
  const s = C.defaultState();
  s.floors = [{ id: "f1", name: "Level 1", use: "retail", mix: [], gross: 1000, ftf: 12, eff: 88, aspect: 1.5, notes: 'Shops, "big box",\nfront' }];
  const back = fromCsv(toCsv(s), s).state;
  eq(back.floors[0].notes, 'Shops, "big box",\nfront'); eq(back.floors[0].eff, 88);
});
t("CSV import: unknown use names become custom uses, names match without case", () => {
  const s = C.defaultState();
  const r = fromCsv("Level,Use,Gross sf,Floor-to-floor ft\nBase,co-working,5000,12\nUp,RESIDENTIAL,4000,10\nUp2,Co-Working,3000,10\n", s);
  eq(r.added, ["co-working"]);
  eq(r.state.uses.length, s.uses.length + 1);
  eq(r.state.floors.map((f) => f.use), ["co-working", "residential", "co-working"]);
  eq(r.state.floors.map((f) => f.name), ["Base", "Up", "Up2"]);
  eq(r.state.uses.find((u) => u.id === "co-working").builtin, false);
});
t("CSV import: header aliases, tab separated, commas in numbers, no header", () => {
  const s = C.defaultState();
  const a = fromCsv("Floor\tProgram\tGSF\tFTF\n1\tOffice\t\"12,500\"\t13.5\n", s);
  eq([a.state.floors[0].gross, a.state.floors[0].ftf, a.state.floors[0].use], [12500, 13.5, "office"]);
  const b = fromCsv("Level 1,Hotel,,20000,11,,1.4,Keys\nLevel 2,Hotel,,20000,11,,1.4,Keys\n", s);
  eq(b.state.floors.length, 2); eq(b.state.floors[1].notes, "Keys");
});
t("CSV import: bad rows are skipped with a warning; an empty file or a missing column throws", () => {
  const s = C.defaultState();
  const r = fromCsv("Level,Use,Gross sf\nA,Office,100\nB,Office,abc\nC,Office,200\n", s);
  eq(r.count, 2); eq(r.warnings.length, 1); ok(/Row 3/.test(r.warnings[0]));
  throws(() => fromCsv("", s), /no rows/);
  throws(() => fromCsv("Level,Use\nA,Office\n", s), /Gross sf/);
  throws(() => fromCsv("Level,Gross sf\n", s), /no floors/);
  throws(() => fromCsv("Level,Gross sf\nA,x\n", s), /No floor rows/);
});
t("CSV import: a bad mix is ignored with a warning; a good mix sets the first use", () => {
  const s = C.defaultState();
  const r = fromCsv("Level,Use,Mix,Gross sf\nA,Retail,Retail 70%; Office 30%,1000\nB,Retail,Retail 100%,1000\n", s);
  eq(r.state.floors[0].mix, [{ use: "retail", pct: 70 }, { use: "office", pct: 30 }]);
  eq(r.state.floors[1].mix, []); eq(r.warnings.length, 1);
});
t("CSV import keeps the site inputs and the use settings", () => {
  const s = PRESETS[1].build();
  s.uses.find((u) => u.id === "parking").countsFar = true;
  const r = fromCsv("Level,Use,Gross sf\nA,Parking,1000\n", s);
  eq(r.state.site, s.site); eq(r.state.uses.find((u) => u.id === "parking").countsFar, true);
});
t("CSV parser: quotes, CRLF, BOM, blank lines", () => {
  eq(parseRows('﻿a,"b ""q""",c\r\n\r\n1,2,3'), [["a", 'b "q"', "c"], ["1", "2", "3"]]);
});

/* ---------- program section ---------- */
t("derived shape: site, levels, uses, limits, metrics", () => {
  const s = PRESETS[0].build();
  const d = programDerived(s);
  eq(Object.keys(d), ["site", "levels", "uses", "limits", "metrics", "envelope", "mix"]);   // envelope and mix were added with the blueprint study; the first five are unchanged
  eq(d.site.buildable, { width: 200, depth: 168, area: 33600, center: [0, 0] });
  eq(d.levels.length, s.floors.length);
  eq(Object.keys(d.levels[0]), ["index", "name", "z", "ftf", "gross", "net", "plate", "uses", "flags"]);
  eq(d.levels[0].uses.map((u) => u.use), ["retail", "lobby", "amenity"]);
  eq(d.levels[1].z, 15);
  eq(d.metrics.floors, 13); eq(d.metrics.gfa, 232000); eq(d.metrics.far, 5.33);
  eq(d.limits.far, { used: 5.33, limit: 6, state: "pass" });
  eq(d.metrics.units, { residential: { label: "units", count: 181 } });
  ok(d.uses.every((u) => u.gross > 0 || u.units > 0));
  ok(!("massingUpdatedAt" in d));
  eq(programDerived(s, undefined, { massingUpdatedAt: "2026-12-01T00:00:00Z" }).massingUpdatedAt, "2026-12-01T00:00:00Z");
});
t("derived levels rebuild the geometry: plate width x depth = gross", () => {
  for (const p of PRESETS) {
    const d = programDerived(p.build());
    for (const l of d.levels) ok(Math.abs(l.plate.width * l.plate.depth - l.gross) <= l.gross * 0.002 + 1, `${p.name} ${l.name}`);
    eq(JSON.parse(JSON.stringify(d)), d);
  }
});
t("flags travel with the levels", () => {
  const s = PRESETS[2].build();
  s.site.height = 200;
  const d = programDerived(s);
  eq(d.limits.height.state, "flag");
  eq(d.levels.filter((l) => l.flags.includes("height")).length > 0, true);
});
t("program section: write, validate, round trip through export and import, other sections kept", async () => {
  const s = PRESETS[3].build();
  let doc = PJ.newProject({ name: "Program test" });
  doc = PJ.writeSection(doc, "massing", { tool: "tower", schema: 1, placement: { x: 10, y: 20, rotation: 0, baseZ: 0 }, state: { a: 1 }, derived: { levels: [] } });
  doc = PJ.writeSection(doc, "program", { tool: "program", schema: SECTION_SCHEMA, placement: { x: 10, y: 20, rotation: 0, baseZ: 0 }, state: s, derived: programDerived(s) });
  ok(PJ.validate(doc).ok, PJ.validate(doc).errors.join(";"));
  eq(PJ.getSection(doc, "program").tool, "program");
  eq(PJ.getSection(doc, "massing").derived, { levels: [] });
  const mem = (() => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; })();
  ok(PJ.saveProject(mem, doc).ok);
  const back = PJ.loadProject(mem, doc.id);
  eq(PJ.getSection(back, "program").state, s);
  eq(C.normalizeState(PJ.getSection(back, "program").state), s);
  const x = PJ.exportProject(back);
  const file = new File([x.blob], x.filename, { type: "application/json" });
  const imp = await PJ.importProject(file, mem);
  eq(PJ.getSection(imp.doc, "program").derived, programDerived(s));
  ok(imp.doc.id !== doc.id);
  eq(PJ.getSection(imp.doc, "massing").state, { a: 1 });
});
t("program section stays small", () => {
  for (const p of PRESETS) {
    const s = p.build();
    const bytes = JSON.stringify({ state: s, derived: programDerived(s) }).length;
    ok(bytes < 60000, `${p.name}: ${bytes} bytes`);
  }
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
