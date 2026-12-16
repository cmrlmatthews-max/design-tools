/* ==========================================================================
   PROGRAM STACK: calc
   Pure math for the Program Stack. No DOM, no imports.
   A sheet of floors (bottom to top) becomes totals by use, FAR, height, coverage, fit
   inside the buildable footprint, parking stalls, and a unit or key estimate.

   Units: feet and square feet only. Site frame: the site rectangle is centered on the origin,
   x = east, y = north. The front setback is the south edge, the rear setback the north edge.

   State shape (schema 1):
     { schema, name, massingStamp,
       site:   { area, width, depth, far, height, coverage, front, side, rear },
       uses:   [ { id, name, color, eff, countsFar, basis, ratio, unitSize, unitLabel, builtin, isParking } ],
       floors: [ { id, name, use, mix, gross, ftf, eff, aspect, notes } ]  }
   `massingStamp` is the updatedAt of the massing the floors came from ("" if none).
   `mix` is [] for a one-use floor, or 2 to 3 entries { use, pct } that add to 100. `use` is the first one.
   `eff` is null for "use the default of the use".
   ========================================================================== */

export const SCHEMA = 1;
export const MAX_FLOORS = 150;
export const MAX_MIX = 3;

const EPS = 1e-9;
const num = (v, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : d));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const clone = (v) => JSON.parse(JSON.stringify(v));

/* ---------- uses ---------- */

/** The built-in uses. Efficiency is net / gross in percent. Parking counts toward FAR: off. Everything else: on. */
export const DEFAULT_USES = [
  { id: "residential", name: "Residential", color: "#4f7fd1", eff: 82, countsFar: true, basis: "unit", ratio: 1, unitSize: 850, unitLabel: "units" },
  { id: "hotel", name: "Hotel", color: "#8a63c9", eff: 75, countsFar: true, basis: "unit", ratio: 0.6, unitSize: 400, unitLabel: "keys" },
  { id: "office", name: "Office", color: "#2f9e9a", eff: 85, countsFar: true, basis: "ksf", ratio: 2.5, unitSize: 0, unitLabel: "" },
  { id: "retail", name: "Retail", color: "#d9a22b", eff: 90, countsFar: true, basis: "ksf", ratio: 4, unitSize: 0, unitLabel: "" },
  { id: "amenity", name: "Amenity", color: "#58a65c", eff: 80, countsFar: true, basis: "none", ratio: 0, unitSize: 0, unitLabel: "" },
  { id: "parking", name: "Parking", color: "#8b929a", eff: 100, countsFar: false, basis: "none", ratio: 0, unitSize: 350, unitLabel: "stalls", isParking: true },
  { id: "lobby", name: "Lobby/BOH", color: "#7a8fa6", eff: 80, countsFar: true, basis: "none", ratio: 0, unitSize: 0, unitLabel: "" },
  { id: "mechanical", name: "Mechanical", color: "#e0762f", eff: 90, countsFar: true, basis: "none", ratio: 0, unitSize: 0, unitLabel: "" },
].map((u) => ({ ...u, builtin: true, isParking: !!u.isParking }));

export const BUILTIN_IDS = DEFAULT_USES.map((u) => u.id);
export const CUSTOM_COLORS = ["#c2607a", "#9a7b4f", "#4f9ec2", "#a2b84a", "#d06b3c", "#6f6fb8"];
export const BASES = [["unit", "per unit"], ["ksf", "per 1,000 sf"], ["none", "none"]];

export function defaultUses() { return clone(DEFAULT_USES); }

export function defaultSite() {
  return { area: 43560, width: 220, depth: 198, far: 4, height: 120, coverage: 80, front: 15, side: 10, rear: 15 };
}

/** What the 3D view shows (blueprint tools). Saved with the option and the project, but not part of undo and redo. */
export function defaultView() {
  return {
    labels: true, dims: true, envelope: false, shadows: false, exploded: false, explodeGap: 36,
    cut: { on: false, axis: "x", pos: 0 },
    streets: { on: false, width: 60, s: true, e: true, n: false, w: false },
    neighbors: false,
  };
}

/** The sun study inputs. `date` "" means today. `minutes` is the local clock time. `north` is the bearing of the site's +y axis. */
export function defaultSun() {
  return { date: "", minutes: 900, lat: 33.75, lon: -84.39, north: 0, tz: -5, dst: true };
}

export function defaultState() {
  return { schema: SCHEMA, name: "Untitled", massingStamp: "", site: defaultSite(), uses: defaultUses(), floors: [], view: defaultView(), sun: defaultSun() };
}

const bool = (v, d) => (typeof v === "boolean" ? v : d);

export function normalizeView(raw) {
  const d = defaultView(), v = isObj(raw) ? raw : {};
  const cut = isObj(v.cut) ? v.cut : {}, st = isObj(v.streets) ? v.streets : {};
  return {
    labels: bool(v.labels, d.labels), dims: bool(v.dims, d.dims), envelope: bool(v.envelope, d.envelope), shadows: bool(v.shadows, d.shadows),
    exploded: bool(v.exploded, d.exploded), explodeGap: clamp(num(v.explodeGap, d.explodeGap), 0, 200),
    cut: { on: bool(cut.on, false), axis: cut.axis === "y" ? "y" : "x", pos: clamp(num(cut.pos, 0), -5000, 5000) },
    streets: { on: bool(st.on, false), width: clamp(num(st.width, 60), 20, 200), s: bool(st.s, true), e: bool(st.e, true), n: bool(st.n, false), w: bool(st.w, false) },
    neighbors: bool(v.neighbors, false),
  };
}

export function normalizeSun(raw) {
  const d = defaultSun(), v = isObj(raw) ? raw : {};
  const date = typeof v.date === "string" && (v.date === "" || /^\d{4}-\d{2}-\d{2}$/.test(v.date)) ? v.date : "";
  return {
    date, minutes: clamp(Math.round(num(v.minutes, d.minutes)), 0, 1439), lat: clamp(num(v.lat, d.lat), -90, 90), lon: clamp(num(v.lon, d.lon), -180, 180),
    north: clamp(num(v.north, 0), -360, 360), tz: clamp(num(v.tz, d.tz), -12, 14), dst: bool(v.dst, d.dst),
  };
}

/** Slug for a custom use id from its name: "Co-working" -> "co-working". Unique against `taken`. */
export function newUseId(name, taken) {
  const base = String(name || "use").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "use";
  const have = new Set(taken);
  if (!have.has(base)) return base;
  for (let n = 2; n < 1000; n++) if (!have.has(`${base}-${n}`)) return `${base}-${n}`;
  return `${base}-${Date.now()}`;
}

/** A new custom use. */
export function makeUse(name, uses) {
  const taken = uses.map((u) => u.id);
  const custom = uses.filter((u) => !u.builtin).length;
  return {
    id: newUseId(name, taken), name: String(name || "Custom").trim() || "Custom", color: CUSTOM_COLORS[custom % CUSTOM_COLORS.length],
    eff: 80, countsFar: true, basis: "none", ratio: 0, unitSize: 0, unitLabel: "", builtin: false, isParking: false,
  };
}

export function useOf(state, id) {
  return state.uses.find((u) => u.id === id) || null;
}

/* ---------- site ---------- */

/** Sets one site field and keeps area = width x depth. Editing the area scales width and depth together. Returns a new site. */
export function setSiteField(site, key, value) {
  const s = { ...site };
  const v = Math.max(0, num(value, 0));
  if (key === "area") {
    const w = num(s.width, 0), d = num(s.depth, 0);
    if (v > 0 && w > 0 && d > 0) {
      const k = Math.sqrt(v / (w * d));
      s.width = r1(w * k);
      s.depth = r1(d * k);
    } else if (v > 0) {
      s.width = r1(Math.sqrt(v * 1.1));
      s.depth = r1(v / s.width);
    } else { s.width = 0; s.depth = 0; }
    s.area = v;
  } else if (key === "width" || key === "depth") {
    s[key] = v;
    s.area = Math.round(num(s.width, 0) * num(s.depth, 0));
  } else s[key] = v;
  return s;
}

/** The buildable rectangle in the site frame (site centered on the origin). `ok` is false when no site is set or the setbacks leave nothing. */
export function buildable(site) {
  const W = Math.max(0, num(site.width, 0)), D = Math.max(0, num(site.depth, 0));
  const side = Math.max(0, num(site.side, 0)), front = Math.max(0, num(site.front, 0)), rear = Math.max(0, num(site.rear, 0));
  const hasSite = W > 0 && D > 0;
  let x0 = -W / 2 + side, x1 = W / 2 - side, y0 = -D / 2 + front, y1 = D / 2 - rear;
  const ok = hasSite && x1 > x0 && y1 > y0;
  if (x1 < x0) x0 = x1 = (x0 + x1) / 2;
  if (y1 < y0) y0 = y1 = (y0 + y1) / 2;
  return { hasSite, ok, x0, x1, y0, y1, width: x1 - x0, depth: y1 - y0, area: (x1 - x0) * (y1 - y0), cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

/* ---------- plates ---------- */

/** Width and depth of a plate from its area and aspect ratio (width / depth). */
export function plateSize(gross, aspect) {
  const a = Math.max(0, num(gross, 0)), r = clamp(num(aspect, 1.5), 0.2, 5);
  if (a <= 0) return { w: 0, d: 0 };
  const w = Math.sqrt(a * r);
  return { w, d: a / w };
}

/** Area of the union of rectangles that share one center and have their sides on the axes. rects = [{ w, d }]. */
export function unionArea(rects) {
  const rs = rects.filter((r) => r.w > 0 && r.d > 0).sort((a, b) => a.w - b.w);
  let area = 0, prev = 0;
  for (let i = 0; i < rs.length; i++) {
    let maxD = 0;
    for (let j = i; j < rs.length; j++) maxD = Math.max(maxD, rs[j].d);
    area += (rs[i].w - prev) * maxD;
    prev = rs[i].w;
  }
  return area;
}

/* ---------- floors ---------- */

/** The use shares of a floor: [{ use, share }] with shares that add to 1. A bad or empty mix reads as one use. */
export function splitsOf(state, floor) {
  const ids = new Set(state.uses.map((u) => u.id));
  const mix = Array.isArray(floor.mix) ? floor.mix.filter((m) => m && ids.has(m.use) && num(m.pct, 0) > 0) : [];
  if (mix.length >= 2) {
    const total = mix.reduce((t, m) => t + num(m.pct, 0), 0);
    return mix.slice(0, MAX_MIX).map((m) => ({ use: m.use, share: num(m.pct, 0) / total }));
  }
  const single = mix.length === 1 ? mix[0].use : floor.use;
  return [{ use: ids.has(single) ? single : (state.uses[0] ? state.uses[0].id : "residential"), share: 1 }];
}

export function isMixed(floor) { return Array.isArray(floor.mix) && floor.mix.length >= 2; }

/** The efficiency (percent) a floor uses for one use: the floor's own value, else the default of the use. */
export function effFor(floor, use) {
  const own = floor.eff;
  return typeof own === "number" && Number.isFinite(own) && own > 0 ? clamp(own, 1, 100) : (use ? use.eff : 100);
}

/**
 * Everything the page and the project file need, from one state.
 * Returns { site, build, levels, uses, limits, metrics }.
 */
export function compute(state) {
  const site = state.site;
  const area = Math.max(0, num(site.area, 0));
  const b = buildable(site);
  const limitFar = Math.max(0, num(site.far, 0)), limitH = Math.max(0, num(site.height, 0)), limitCov = Math.max(0, num(site.coverage, 0));
  const useMap = new Map(state.uses.map((u) => [u.id, u]));
  const tot = new Map(state.uses.map((u) => [u.id, { id: u.id, gross: 0, net: 0, farGross: 0, units: 0, required: 0 }]));
  const levels = [];
  let z = 0, cumFar = 0, farGfa = 0, gross = 0, net = 0;

  state.floors.forEach((f, i) => {
    const g = Math.max(0, num(f.gross, 0)), ftf = Math.max(0, num(f.ftf, 0));
    const splits = splitsOf(state, f).map((s) => {
      const use = useMap.get(s.use);
      const sg = g * s.share, sn = sg * effFor(f, use) / 100;
      return { use: s.use, share: s.share, gross: sg, net: sn, countsFar: !!(use && use.countsFar) };
    });
    const fNet = splits.reduce((t, s) => t + s.net, 0);
    const fFar = splits.reduce((t, s) => t + (s.countsFar ? s.gross : 0), 0);
    const p = plateSize(g, f.aspect);
    const level = {
      id: f.id, index: i + 1, name: f.name, z0: z, z1: z + ftf, ftf, gross: g, net: fNet, farGross: fFar,
      w: p.w, d: p.d, aspect: clamp(num(f.aspect, 1.5), 0.2, 5), splits, flags: [],
    };
    z += ftf;
    for (const s of splits) {
      const t = tot.get(s.use);
      if (t) { t.gross += s.gross; t.net += s.net; if (s.countsFar) t.farGross += s.gross; }
    }
    gross += g; net += fNet; farGfa += fFar; cumFar += fFar;
    // Flags for the block in 3D.
    if (g > 0) {
      if (limitH > 0 && r1(level.z1) > limitH) level.flags.push("height");
      if (b.hasSite && (!b.ok || level.w > b.width + 0.05 || level.d > b.depth + 0.05)) level.flags.push("buildable");
      if (area > 0 && limitCov > 0 && r1(g / area * 100) > limitCov) level.flags.push("coverage");
      if (area > 0 && limitFar > 0 && fFar > 0 && r2(cumFar / area) > limitFar) level.flags.push("far");
    }
    levels.push(level);
  });

  const height = z;
  // Footprint: the union of the plates, all centered on the buildable center.
  const footprint = unionArea(levels.map((l) => ({ w: l.w, d: l.d })));
  const maxPlate = levels.reduce((m, l) => Math.max(m, l.gross), 0);

  // Units, keys, stalls provided (parking floors), stalls required (ratios).
  let provided = 0, parkingGross = 0, hasParkingFloors = false;
  for (const u of state.uses) {
    const t = tot.get(u.id);
    const size = Math.max(0, num(u.unitSize, 0));
    if (u.isParking) {
      if (t.gross > 0) hasParkingFloors = true;
      t.units = size > 0 ? Math.floor(t.gross / size + EPS) : 0;
      provided += t.units; parkingGross += t.gross;
    } else {
      t.units = size > 0 ? Math.floor(t.net / size + EPS) : 0;
    }
  }
  let required = 0;
  for (const u of state.uses) {
    const t = tot.get(u.id);
    const ratio = Math.max(0, num(u.ratio, 0));
    let need = 0;
    if (!u.isParking && ratio > 0) {
      if (u.basis === "unit") need = t.units * ratio;
      else if (u.basis === "ksf") need = (t.gross / 1000) * ratio;
    }
    t.required = Math.ceil(need - 1e-9);
    required += t.required;
  }

  const far = area > 0 ? farGfa / area : 0;
  const coverage = area > 0 ? footprint / area * 100 : 0;
  const stateOf = (has, over) => (!has ? "none" : over ? "flag" : "pass");
  const outside = levels.filter((l) => l.flags.includes("buildable")).length;
  const limits = {
    far: { used: far, limit: limitFar, state: stateOf(area > 0 && limitFar > 0, r2(far) > limitFar) },
    height: { used: height, limit: limitH, state: stateOf(limitH > 0, r1(height) > limitH) },
    coverage: { used: coverage, limit: limitCov, state: stateOf(area > 0 && limitCov > 0, r1(coverage) > limitCov) },
    buildable: { footprint, area: b.area, fits: outside === 0, outside, state: stateOf(b.hasSite && levels.some((l) => l.gross > 0), outside > 0) },
    parking: {
      required, provided, hasParkingFloors,
      state: required <= 0 && !hasParkingFloors ? "none" : (!hasParkingFloors ? "info" : provided < required ? "flag" : "pass"),
    },
  };

  const unitTotals = {};
  for (const u of state.uses) {
    const t = tot.get(u.id);
    if (!u.isParking && t.units > 0) unitTotals[u.id] = { label: u.unitLabel || "units", count: t.units };
  }

  return {
    site: { area, width: num(site.width, 0), depth: num(site.depth, 0) },
    build: b,
    levels,
    uses: state.uses.map((u) => tot.get(u.id)),
    limits,
    metrics: {
      floors: levels.length, height, gross, net, gfa: farGfa, far, footprint, maxPlate, coverage,
      stalls: { required, provided, parkingGross },
      units: unitTotals,
      efficiency: gross > 0 ? net / gross : 0,
    },
  };
}

/* ---------- floor editing (pure: each returns new arrays) ---------- */

export function nextFloorId(floors) {
  let max = 0;
  for (const f of floors) { const m = /^f(\d+)$/.exec(f.id || ""); if (m) max = Math.max(max, Number(m[1])); }
  return `f${max + 1}`;
}

export function makeFloor(floors, over = {}) {
  return { id: nextFloorId(floors), name: "Level", use: "residential", mix: [], gross: 20000, ftf: 10, eff: null, aspect: 1.5, notes: "", ...over };
}

const AUTO_NAME = /^Level \d+$/;

/** Floors named "Level n" are numbered by position. Other names are the user's and stay. */
export function renumber(floors) {
  return floors.map((f, i) => (AUTO_NAME.test(f.name) || f.name === "Level" ? { ...f, name: `Level ${i + 1}` } : f));
}

/** The name of copy k (1-based) of a floor: "P1" -> "P2", "Podium" -> "Podium (2)". */
export function copyName(name, k) {
  const m = /^(.*?)(\d+)$/.exec(name);
  if (m && !AUTO_NAME.test(name)) return `${m[1]}${Number(m[2]) + k}`;
  if (AUTO_NAME.test(name)) return name;
  return `${name} (${k + 1})`;
}

/** Inserts n copies of floor `index` right above it. Keeps the total at MAX_FLOORS. */
export function repeatFloor(floors, index, n) {
  const f = floors[index];
  if (!f) return floors;
  const room = Math.max(0, MAX_FLOORS - floors.length);
  const count = Math.min(Math.max(0, Math.floor(num(n, 0))), room);
  if (count === 0) return floors;
  const out = floors.slice(0, index + 1);
  let all = floors.slice();
  for (let k = 1; k <= count; k++) {
    const copy = { ...clone(f), id: nextFloorId(all), name: copyName(f.name, k) };
    all = all.concat(copy);
    out.push(copy);
  }
  return renumber(out.concat(floors.slice(index + 1)));
}

export function duplicateFloor(floors, index) { return repeatFloor(floors, index, 1); }

export function insertFloor(floors, index, floor) {
  if (floors.length >= MAX_FLOORS) return floors;
  const at = clamp(index, 0, floors.length);
  const f = { ...floor, id: nextFloorId(floors) };
  return renumber([...floors.slice(0, at), f, ...floors.slice(at)]);
}

export function deleteFloor(floors, index) {
  if (index < 0 || index >= floors.length) return floors;
  return renumber(floors.filter((_, i) => i !== index));
}

/** Moves a floor up (delta +1, toward the roof) or down (delta -1). Rows of the sheet run bottom to top. */
export function moveFloor(floors, index, delta) {
  const j = index + delta;
  if (index < 0 || index >= floors.length || j < 0 || j >= floors.length) return floors;
  const out = floors.slice();
  [out[index], out[j]] = [out[j], out[index]];
  return renumber(out);
}

export const FILL_FIELDS = ["use", "gross", "ftf", "eff", "aspect", "notes"];

/** Copies one column of floor `index` into the floors above it. `count` = how many (default all). Use copies the mix too. */
export function fillUp(floors, index, field, count) {
  const src = floors[index];
  if (!src || !FILL_FIELDS.includes(field)) return floors;
  const end = count > 0 ? Math.min(floors.length, index + 1 + Math.floor(count)) : floors.length;
  return floors.map((f, i) => {
    if (i <= index || i >= end) return f;
    if (field === "use") return { ...f, use: src.use, mix: clone(src.mix || []) };
    return { ...f, [field]: src[field] };
  });
}

/* ---------- cleaning a state that came from outside ---------- */

/** Fills in missing fields and clamps values. Never throws. Unknown use ids on floors become the first use. */
export function normalizeState(raw) {
  const base = defaultState();
  const s = isObj(raw) ? raw : {};
  const out = { schema: SCHEMA, name: typeof s.name === "string" && s.name.trim() ? s.name.trim() : "Untitled", massingStamp: typeof s.massingStamp === "string" ? s.massingStamp : "" };
  const site = { ...base.site };
  if (isObj(s.site)) for (const k of Object.keys(site)) site[k] = Math.max(0, num(s.site[k], site[k]));
  out.site = site;
  const uses = defaultUses();
  const given = Array.isArray(s.uses) ? s.uses.filter(isObj) : [];
  for (const g of given) {
    const mine = uses.find((u) => u.id === g.id);
    const merged = { ...(mine || makeUse(g.name, uses)), ...(typeof g.id === "string" && g.id && !mine ? { id: g.id } : {}) };
    if (typeof g.name === "string" && g.name.trim()) merged.name = g.name.trim();
    if (typeof g.color === "string" && /^#[0-9a-f]{6}$/i.test(g.color)) merged.color = g.color;
    if (g.eff !== undefined) merged.eff = clamp(num(g.eff, merged.eff), 1, 100);
    if (typeof g.countsFar === "boolean") merged.countsFar = g.countsFar;
    if (["unit", "ksf", "none"].includes(g.basis)) merged.basis = g.basis;
    if (g.ratio !== undefined) merged.ratio = Math.max(0, num(g.ratio, merged.ratio));
    if (g.unitSize !== undefined) merged.unitSize = Math.max(0, num(g.unitSize, merged.unitSize));
    if (typeof g.unitLabel === "string") merged.unitLabel = g.unitLabel.slice(0, 12);
    if (!mine) uses.push(merged); else Object.assign(mine, merged);
  }
  out.uses = uses;
  const ids = new Set(uses.map((u) => u.id));
  const fallback = uses[0].id;
  const floors = [];
  for (const g of Array.isArray(s.floors) ? s.floors.slice(0, MAX_FLOORS) : []) {
    if (!isObj(g)) continue;
    const mix = Array.isArray(g.mix) ? g.mix.filter((m) => isObj(m) && ids.has(m.use) && num(m.pct, 0) > 0).slice(0, MAX_MIX).map((m) => ({ use: m.use, pct: num(m.pct, 0) })) : [];
    const f = {
      id: typeof g.id === "string" && g.id ? g.id : nextFloorId(floors),
      name: typeof g.name === "string" && g.name.trim() ? g.name.trim().slice(0, 40) : "Level",
      use: ids.has(g.use) ? g.use : fallback,
      mix: mix.length >= 2 ? mix : [],
      gross: Math.max(0, num(g.gross, 0)), ftf: clamp(num(g.ftf, 10), 0, 200),
      eff: g.eff === null || g.eff === undefined || g.eff === "" ? null : clamp(num(g.eff, 0), 1, 100),
      aspect: clamp(num(g.aspect, 1.5), 0.2, 5), notes: typeof g.notes === "string" ? g.notes.slice(0, 200) : "",
    };
    if (f.mix.length >= 2) f.use = f.mix[0].use;
    floors.push(f);
  }
  const seen = new Set();
  for (const f of floors) { if (seen.has(f.id)) f.id = nextFloorId(floors); seen.add(f.id); }
  out.floors = renumber(floors);
  out.view = normalizeView(s.view);
  out.sun = normalizeSun(s.sun);
  return out;
}

/* ---------- Start from massing ---------- */

function ringArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return Math.abs(a) / 2;
}
function multiPolyArea(mp) {
  let a = 0;
  for (const poly of Array.isArray(mp) ? mp : []) {
    if (!poly || !Array.isArray(poly.outer)) continue;
    a += ringArea(poly.outer);
    for (const h of poly.holes || []) a -= ringArea(h);
  }
  return Math.max(0, a);
}
function multiPolyBox(mp) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const poly of Array.isArray(mp) ? mp : []) for (const p of (poly && poly.outer) || []) {
    x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]);
  }
  return Number.isFinite(x0) ? { x0, x1, y0, y1 } : null;
}

/** The use id for a massing level (spec 6.2: zone and program). Unknown programs fall back to residential, or the zone. */
export function useFromProgram(level, uses) {
  const zone = level.zone, prog = String(level.program || "").toLowerCase();
  const ids = new Set((uses || DEFAULT_USES).map((u) => u.id));
  if (zone === "mechanical" || zone === "crown" || prog === "mechanical") return "mechanical";
  if (zone === "deck" || prog === "parking") return "parking";
  const map = { residential: "residential", senior: "residential", hotel: "hotel", office: "office", retail: "retail", amenity: "amenity", leasing: "lobby", lobby: "lobby" };
  if (map[prog]) return map[prog];
  if (ids.has(prog)) return prog;
  return "residential";
}

/**
 * Floors from `massing.derived` (spec 6.2). Levels are sorted by z. Levels at one z (several towers on one podium)
 * become one floor: the plate areas add up and the programs become a mix. Levels that are fully below the ground floor
 * (z + ftf <= 0) are skipped and counted. A level with no plate (a void floor) keeps its height and has no area.
 * Returns { floors, skipped, total }. Names, uses, gross, ftf, aspect are set; efficiency stays at the default.
 */
export function fromMassing(derived, { uses } = {}) {
  const levels = isObj(derived) && Array.isArray(derived.levels) ? derived.levels.filter(isObj) : [];
  const sorted = levels.map((l, i) => ({ l, i })).sort((a, b) => (num(a.l.z, 0) - num(b.l.z, 0)) || (a.i - b.i)).map((e) => e.l);
  const groups = [];
  let skipped = 0;
  for (const l of sorted) {
    const z = num(l.z, 0), ftf = Math.max(0, num(l.ftf, 0));
    if (z + ftf <= EPS) { skipped++; continue; }
    const key = Math.round(z * 100);
    let g = groups.find((e) => e.key === key);
    if (!g) { g = { key, z, ftf, name: typeof l.name === "string" ? l.name : "", parts: [] }; groups.push(g); }
    g.ftf = Math.max(g.ftf, ftf);
    g.parts.push(l);
  }
  const floors = [];
  for (const g of groups) {
    const byUse = new Map();
    let gross = 0, bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity;
    for (const l of g.parts) {
      const a = multiPolyArea(l.plates);
      const id = useFromProgram(l, uses);
      byUse.set(id, (byUse.get(id) || 0) + a);
      gross += a;
      const bb = multiPolyBox(l.plates);
      if (bb) { bx0 = Math.min(bx0, bb.x0); bx1 = Math.max(bx1, bb.x1); by0 = Math.min(by0, bb.y0); by1 = Math.max(by1, bb.y1); }
    }
    let aspect = 1.5;
    if (Number.isFinite(bx0) && by1 - by0 > EPS && bx1 - bx0 > EPS) aspect = clamp(r2((bx1 - bx0) / (by1 - by0)), 0.2, 5);
    const ranked = [...byUse.entries()].sort((a, b) => b[1] - a[1]);
    const top = ranked.slice(0, MAX_MIX);
    for (const rest of ranked.slice(MAX_MIX)) top[0] = [top[0][0], top[0][1] + rest[1]];
    let mix = [];
    if (top.length >= 2 && gross > 0) {
      const total = top.reduce((t, e) => t + e[1], 0);
      mix = top.map((e) => ({ use: e[0], pct: Math.round(e[1] / total * 100) }));
      const diff = 100 - mix.reduce((t, m) => t + m.pct, 0);
      mix[0].pct += diff;
      mix = mix.filter((m) => m.pct > 0);
      if (mix.length < 2) mix = [];
    }
    floors.push({
      id: `f${floors.length + 1}`, name: "Level", use: ranked.length ? ranked[0][0] : "residential", mix,
      gross: r1(gross), ftf: r1(g.ftf), eff: null, aspect, notes: g.name || "",
    });
  }
  return { floors: renumber(floors), skipped, total: groups.length };
}

/** A copy of `state` with its floors replaced by the ones from the massing. Site inputs and uses stay.
 *  `stamp` is the massing section's updatedAt; it is kept so the page can tell when the massing changed later. */
export function applyMassing(state, derived, stamp = "") {
  const res = fromMassing(derived, { uses: state.uses });
  return { state: { ...clone(state), floors: res.floors, massingStamp: String(stamp || "") }, skipped: res.skipped, total: res.total };
}
