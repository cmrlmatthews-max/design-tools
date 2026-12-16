/* ==========================================================================
   PROGRAM STACK: study
   Pure geometry and data for the blueprint tools. No DOM. Feet and square feet only.
   - envelope: the largest volume the zoning limits allow, and the gap between the stack and it
   - mixBar: gross area by use, as the data of the program-mix bar
   - useGroups, explodeOffsets: the exploded view (floors pulled apart by use group)
   - sectionRects, sectionRange: the section cut (what a vertical plane cuts out of the blocks)
   - streetBands, contextBlocks: generic streets and neighbor masses for the shadow study
   Site frame: the site rectangle is centered on the origin, x east, y north, z up.
   ========================================================================== */

const num = (v, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const EPS = 1e-6;

/* ---------- envelope ---------- */

/**
 * The zoning envelope: the buildable footprint (site minus setbacks) extruded to the height limit.
 * `calc` is the result of compute(state). Every "left" value is limit minus used, so a negative value means over the limit.
 * Values that need a limit that is 0 (no limit) are null.
 */
export function envelope(state, calc) {
  const site = state.site, b = calc.build;
  const area = Math.max(0, num(site.area, 0));
  const farLimit = Math.max(0, num(site.far, 0));
  const heightLimit = Math.max(0, num(site.height, 0));
  const hasFootprint = !!b.ok;
  const hasHeight = heightLimit > 0;
  const exists = hasFootprint && hasHeight;
  const footprint = hasFootprint ? b.area : 0;
  const volume = exists ? footprint * heightLimit : 0;
  const maxGfa = area > 0 && farLimit > 0 ? farLimit * area : null;
  const m = calc.metrics;
  let stackVolume = 0;
  for (const l of calc.levels) stackVolume += Math.max(0, l.gross) * Math.max(0, l.ftf);
  return {
    exists, hasFootprint, hasHeight,
    width: hasFootprint ? b.width : 0, depth: hasFootprint ? b.depth : 0, footprint, height: heightLimit,
    center: [b.cx || 0, b.cy || 0],
    volume,
    farLimit, maxGfa,
    farUsed: m.far, farLeft: farLimit > 0 && area > 0 ? farLimit - m.far : null,
    gfaUsed: m.gfa, gfaLeft: maxGfa === null ? null : maxGfa - m.gfa,
    heightUsed: m.height, heightLeft: hasHeight ? heightLimit - m.height : null,
    stackVolume, volumeUsed: exists && volume > 0 ? stackVolume / volume : null,
  };
}

/* ---------- program mix ---------- */

/**
 * The program-mix bar: one segment per use that has gross area, in the order of the Uses tab.
 * `pct` is a whole percent and the segments add to exactly 100 (largest remainder). `exact` is the unrounded share.
 * @returns {{ total:number, segments:{ id:string, name:string, color:string, gross:number, exact:number, pct:number, start:number }[] }}
 */
export function mixBar(state, calc) {
  const items = [];
  state.uses.forEach((u, i) => {
    const g = calc.uses[i] ? calc.uses[i].gross : 0;
    if (g > EPS) items.push({ id: u.id, name: u.name, color: u.color, gross: g });
  });
  const total = items.reduce((t, s) => t + s.gross, 0);
  if (total <= 0) return { total: 0, segments: [] };
  const raw = items.map((s) => (s.gross / total) * 100);
  const floor = raw.map((v) => Math.floor(v + 1e-9));
  let left = 100 - floor.reduce((t, v) => t + v, 0);
  const order = raw.map((v, i) => ({ i, r: v - Math.floor(v + 1e-9) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; left > 0 && k < order.length; k++, left--) floor[order[k].i] += 1;
  let start = 0;
  const segments = items.map((s, i) => {
    const seg = { ...s, exact: raw[i], pct: floor[i], start };
    start += raw[i];
    return seg;
  });
  return { total, segments };
}

/* ---------- exploded view ---------- */

/** The use a level is grouped by: the first use of its split. */
const primaryUse = (l) => (l.splits && l.splits.length ? l.splits[0].use : null);
/** A level that is drawn: it has area and height. */
const drawn = (l) => l.gross > 0 && l.ftf > 0;

/**
 * Groups of consecutive floors of the same primary use, bottom to top. A level that is not drawn joins the group before it.
 * @returns {{ groups: { index:number, use:string|null, levels:string[] }[], of: Record<string, number> }}
 */
export function useGroups(levels) {
  const groups = [], of = {};
  let cur = null;
  for (const l of levels) {
    const u = primaryUse(l);
    if (drawn(l) && (!cur || cur.use !== u)) { cur = { index: groups.length, use: u, levels: [] }; groups.push(cur); }
    if (!cur) { cur = { index: 0, use: u, levels: [] }; groups.push(cur); }
    cur.levels.push(l.id);
    of[l.id] = cur.index;
  }
  return { groups, of };
}

/** The upward shift of every level in the exploded view: one `gap` for each use group below it. */
export function explodeOffsets(levels, gap) {
  const { of, groups } = useGroups(levels);
  const g = Math.max(0, num(gap, 0));
  const out = {};
  for (const l of levels) out[l.id] = (of[l.id] || 0) * g;
  return { offsets: out, groups: groups.length, extra: Math.max(0, groups.length - 1) * g };
}

/* ---------- section cut ---------- */

/** The range of positions a cut plane may take (site frame): the site width for an x cut, the depth for a y cut. */
export function sectionRange(site, axis) {
  const W = Math.max(0, num(site.width, 0)), D = Math.max(0, num(site.depth, 0));
  const half = (axis === "y" ? D : W) / 2;
  return { min: -half, max: half };
}

/**
 * What a vertical cut plane takes out of the blocks. The plane is x = pos (axis "x") or y = pos (axis "y").
 * The part with x <= pos is kept for an x cut, and the part with y >= pos (north of the plane) for a y cut.
 * Each rectangle is in the plane: `a0`..`a1` along the plane (site y for an x cut, site x for a y cut), `z0`..`z1` up.
 * `offsets` is the exploded shift per level id (optional).
 * @param {object[]} levels compute().levels
 * @param {{ cx:number, cy:number }} center the center the plates share
 */
export function sectionRects(levels, center, axis, pos, offsets = {}) {
  const cx = num(center.cx, 0), cy = num(center.cy, 0);
  const out = [];
  for (const l of levels) {
    if (!drawn(l)) continue;
    const dy = num(offsets[l.id], 0);
    let x = cx - l.w / 2;
    for (const s of l.splits) {
      const w = l.w * s.share;
      if (w <= 0) continue;
      const x0 = x, x1 = x + w, y0 = cy - l.d / 2, y1 = cy + l.d / 2;
      x += w;
      if (axis === "x") {
        if (pos > x0 + EPS && pos < x1 - EPS) out.push({ id: l.id, index: l.index, name: l.name, use: s.use, a0: y0, a1: y1, z0: l.z0 + dy, z1: l.z1 + dy });
      } else if (pos > y0 + EPS && pos < y1 - EPS) {
        out.push({ id: l.id, index: l.index, name: l.name, use: s.use, a0: x0, a1: x1, z0: l.z0 + dy, z1: l.z1 + dy });
      }
    }
  }
  return out;
}

/* ---------- streets and neighbors ---------- */

const EDGES = ["s", "e", "n", "w"];

/**
 * Street bands along the site edges (outside the property line). `view.streets` = { on, width, s, e, n, w }.
 * Each band is a rectangle { edge, x0, x1, y0, y1, width }. Bands along a side that meets another street run over its end.
 */
export function streetBands(site, streets) {
  if (!streets || !streets.on) return [];
  const W = Math.max(0, num(site.width, 0)), D = Math.max(0, num(site.depth, 0));
  if (!(W > 0 && D > 0)) return [];
  const w = Math.max(0, num(streets.width, 0));
  if (!(w > 0)) return [];
  const on = (k) => !!streets[k];
  const out = [];
  for (const edge of EDGES) {
    if (!on(edge)) continue;
    if (edge === "s") out.push({ edge, x0: -W / 2 - (on("w") ? w : 0), x1: W / 2 + (on("e") ? w : 0), y0: -D / 2 - w, y1: -D / 2, width: w });
    if (edge === "n") out.push({ edge, x0: -W / 2 - (on("w") ? w : 0), x1: W / 2 + (on("e") ? w : 0), y0: D / 2, y1: D / 2 + w, width: w });
    if (edge === "e") out.push({ edge, x0: W / 2, x1: W / 2 + w, y0: -D / 2 - (on("s") ? w : 0), y1: D / 2 + (on("n") ? w : 0), width: w });
    if (edge === "w") out.push({ edge, x0: -W / 2 - w, x1: -W / 2, y0: -D / 2 - (on("s") ? w : 0), y1: D / 2 + (on("n") ? w : 0), width: w });
  }
  return out;
}

/**
 * Four generic neighbor masses, one on each side of the site, set back from the property line by the street width
 * (24 ft where the side has no street). They are placeholders, not the real context. Each is { id, x, y, w, d, h } with x, y the center.
 */
export function contextBlocks(site, streets) {
  const W = Math.max(0, num(site.width, 0)), D = Math.max(0, num(site.depth, 0));
  if (!(W > 0 && D > 0)) return [];
  const gap = (k) => (streets && streets.on && streets[k] ? Math.max(0, num(streets.width, 0)) : 24);
  const blocks = [
    { id: "ctx-s", w: 0.6 * W, d: 0.44 * D, h: 48 },
    { id: "ctx-e", w: 0.36 * W, d: 0.5 * D, h: 96 },
    { id: "ctx-n", w: 0.5 * W, d: 0.4 * D, h: 32 },
    { id: "ctx-w", w: 0.3 * W, d: 0.4 * D, h: 72 },
  ];
  blocks[0].x = -0.15 * W; blocks[0].y = -D / 2 - gap("s") - blocks[0].d / 2;
  blocks[1].x = W / 2 + gap("e") + blocks[1].w / 2; blocks[1].y = -0.1 * D;
  blocks[2].x = 0.1 * W; blocks[2].y = D / 2 + gap("n") + blocks[2].d / 2;
  blocks[3].x = -W / 2 - gap("w") - blocks[3].w / 2; blocks[3].y = 0.2 * D;
  return blocks;
}
