/* ==========================================================================
   PROGRAM STACK: derived
   Builds the `program` section of a project file (docs/project-file-spec.md, section 6.9)
   from a state and the result of calc.compute().
   ========================================================================== */
import { compute } from "./calc.js";
import { envelope, mixBar } from "./study.js";

export const SECTION_SCHEMA = 1;
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

/** The `derived` object for the program section. `opts.massingUpdatedAt` is the massing.updatedAt a "Start from massing" used. */
export function programDerived(state, calc, opts = {}) {
  const c = calc || compute(state);
  const out = {
    site: {
      area: r1(c.site.area), width: r1(c.site.width), depth: r1(c.site.depth),
      buildable: { width: r1(c.build.width), depth: r1(c.build.depth), area: r1(c.build.area), center: [r3(c.build.cx), r3(c.build.cy)] },
    },
    levels: c.levels.map((l) => ({
      index: l.index, name: l.name, z: r3(l.z0), ftf: r3(l.ftf), gross: r1(l.gross), net: r1(l.net),
      plate: { width: r1(l.w), depth: r1(l.d), aspect: r2(l.aspect) },
      uses: l.splits.map((s) => ({ use: s.use, gross: r1(s.gross), net: r1(s.net), countsFar: s.countsFar })),
      flags: l.flags.slice(),
    })),
    uses: state.uses.map((u, i) => {
      const t = c.uses[i];
      return { id: u.id, name: u.name, color: u.color, countsFar: !!u.countsFar, gross: r1(t.gross), net: r1(t.net), farGross: r1(t.farGross), units: t.units, stalls: t.required };
    }).filter((u) => u.gross > 0 || u.units > 0),
    limits: {
      far: { used: r2(c.limits.far.used), limit: c.limits.far.limit, state: c.limits.far.state },
      height: { used: r1(c.limits.height.used), limit: c.limits.height.limit, state: c.limits.height.state },
      coverage: { used: r1(c.limits.coverage.used), limit: c.limits.coverage.limit, state: c.limits.coverage.state },
      buildable: { footprint: r1(c.limits.buildable.footprint), area: r1(c.limits.buildable.area), outside: c.limits.buildable.outside, state: c.limits.buildable.state },
      parking: { required: c.limits.parking.required, provided: c.limits.parking.provided, state: c.limits.parking.state },
    },
    metrics: {
      floors: c.metrics.floors, height: r1(c.metrics.height), gross: r1(c.metrics.gross), net: r1(c.metrics.net), gfa: r1(c.metrics.gfa),
      far: r2(c.metrics.far), footprint: r1(c.metrics.footprint), coverage: r1(c.metrics.coverage),
      stalls: { required: c.metrics.stalls.required, provided: c.metrics.stalls.provided },
      units: Object.fromEntries(Object.entries(c.metrics.units).map(([k, v]) => [k, { label: v.label, count: v.count }])),
    },
  };
  // Added with the blueprint study (additive; the fields above are unchanged).
  const env = envelope(state, c), nz = (v) => (v === null ? null : r2(v));
  out.envelope = {
    exists: env.exists, width: r1(env.width), depth: r1(env.depth), footprint: r1(env.footprint), height: r1(env.height),
    volume: Math.round(env.volume), maxGfa: env.maxGfa === null ? null : Math.round(env.maxGfa),
    farLeft: nz(env.farLeft), gfaLeft: env.gfaLeft === null ? null : Math.round(env.gfaLeft), heightLeft: env.heightLeft === null ? null : r1(env.heightLeft),
    stackVolume: Math.round(env.stackVolume), volumeUsed: env.volumeUsed === null ? null : r3(env.volumeUsed),
  };
  out.mix = mixBar(state, c).segments.map((s) => ({ use: s.id, gross: r1(s.gross), pct: s.pct }));
  const stamp = opts.massingUpdatedAt || state.massingStamp;
  if (stamp) out.massingUpdatedAt = stamp;
  return out;
}
