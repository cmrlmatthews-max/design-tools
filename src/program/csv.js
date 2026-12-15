/* ==========================================================================
   PROGRAM STACK: csv
   The sheet as CSV, and back. Columns: Level, Use, Mix, Gross sf, Floor-to-floor ft, Efficiency %, Aspect, Notes.
   Mix reads "Residential 60%; Amenity 40%". The Use column holds the first use. A blank efficiency means the default of the use.
   Import maps use names to the uses of the state, case-insensitive. An unknown name becomes a new custom use.
   ========================================================================== */
import { makeUse, normalizeState, MAX_FLOORS, MAX_MIX, splitsOf, isMixed, renumber } from "./calc.js";

export const CSV_HEADER = ["Level", "Use", "Mix", "Gross sf", "Floor-to-floor ft", "Efficiency %", "Aspect", "Notes"];

const cell = (v) => {
  const s = String(v == null ? "" : v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const fmt = (v) => String(Math.round(v * 100) / 100);

export function toCsv(state) {
  const names = new Map(state.uses.map((u) => [u.id, u.name]));
  const rows = [CSV_HEADER];
  for (const f of state.floors) {
    const mix = isMixed(f) ? splitsOf(state, f).map((s) => `${names.get(s.use)} ${fmt(s.share * 100)}%`).join("; ") : "";
    const first = isMixed(f) ? f.mix[0].use : f.use;
    rows.push([f.name, names.get(first) || first, mix, fmt(f.gross), fmt(f.ftf), f.eff == null ? "" : fmt(f.eff), fmt(f.aspect), f.notes]);
  }
  return rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** Splits CSV or tab-separated text into rows of cells. Handles quotes, doubled quotes, CRLF, and a leading BOM. */
export function parseRows(text) {
  let t = String(text || "").replace(/^﻿/, "");
  const first = t.split(/\r?\n/, 1)[0] || "";
  const delim = first.includes("\t") && !first.includes(",") ? "\t" : ",";
  const rows = [];
  let row = [], cur = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"' && cur === "") q = true;
    else if (c === delim) { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      row.push(cur); cur = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

const ALIASES = {
  name: ["level", "name", "floor", "level name"],
  use: ["use", "program"],
  mix: ["mix", "split", "uses"],
  gross: ["gross sf", "gross", "gross area", "gross area sf", "area", "area sf", "gsf", "sf"],
  ftf: ["floor-to-floor ft", "floor-to-floor", "floor to floor", "ftf", "ftf ft", "height", "height ft"],
  eff: ["efficiency %", "efficiency", "eff", "eff %", "net/gross"],
  aspect: ["aspect", "aspect ratio", "plate aspect", "plate aspect ratio"],
  notes: ["notes", "note", "comment", "comments"],
};
const numOf = (s) => {
  const v = String(s == null ? "" : s).replace(/[,\s$%]/g, "");
  return v !== "" && Number.isFinite(Number(v)) ? Number(v) : null;
};

/**
 * Reads a sheet from CSV text into `state`. Returns { state, count, warnings, added } or throws an Error with a short message.
 * Floors are replaced. Site inputs stay. New custom uses are added to the use list (`added` = their names).
 */
export function fromCsv(text, state) {
  const rows = parseRows(text);
  if (rows.length === 0) throw new Error("The file has no rows.");
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = {};
  for (const [key, names] of Object.entries(ALIASES)) {
    const i = head.findIndex((h) => names.includes(h));
    if (i >= 0) col[key] = i;
  }
  let body = rows.slice(1);
  if (col.gross === undefined) {
    // No header row: take the columns in the order of CSV_HEADER when the first row holds numbers.
    if (numOf(rows[0][3]) !== null) { Object.assign(col, { name: 0, use: 1, mix: 2, gross: 3, ftf: 4, eff: 5, aspect: 6, notes: 7 }); body = rows; }
    else throw new Error("The file needs a column named Gross sf.");
  }
  if (body.length === 0) throw new Error("The file has a header and no floors.");
  const uses = state.uses.map((u) => ({ ...u }));
  const warnings = [], added = [];
  const find = (name) => {
    const key = String(name || "").trim().toLowerCase();
    if (!key) return null;
    return uses.find((u) => u.name.toLowerCase() === key || u.id === key) || null;
  };
  const useFor = (name) => {
    let u = find(name);
    if (!u) {
      u = makeUse(String(name).trim(), uses);
      uses.push(u); added.push(u.name);
    }
    return u.id;
  };
  const get = (r, k) => (col[k] === undefined ? "" : (r[col[k]] === undefined ? "" : r[col[k]]));
  const floors = [];
  let n = 0;
  for (const r of body) {
    n++;
    if (floors.length >= MAX_FLOORS) { warnings.push(`Only the first ${MAX_FLOORS} floors were read.`); break; }
    const gross = numOf(get(r, "gross"));
    if (gross === null || gross < 0) { warnings.push(`Row ${n + 1}: Gross sf is not a number. The row was skipped.`); continue; }
    const mixText = String(get(r, "mix")).trim();
    let mix = [];
    if (mixText) {
      for (const part of mixText.split(/[;|]/)) {
        const m = /^(.*?)[\s:=]+([\d.]+)\s*%?\s*$/.exec(part.trim());
        if (m && m[1].trim() && Number(m[2]) > 0) mix.push({ use: useFor(m[1]), pct: Number(m[2]) });
      }
      mix = mix.slice(0, MAX_MIX);
      if (mix.length < 2) { if (mix.length === 1 || mixText) warnings.push(`Row ${n + 1}: the Mix needs two or three uses with percents. It was ignored.`); mix = []; }
    }
    const useName = String(get(r, "use")).trim();
    const use = mix.length >= 2 ? mix[0].use : (useName ? useFor(useName) : (uses[0] && uses[0].id));
    const eff = numOf(get(r, "eff"));
    floors.push({
      id: `f${floors.length + 1}`, name: String(get(r, "name")).trim() || "Level", use, mix,
      gross, ftf: numOf(get(r, "ftf")) ?? 10, eff: eff && eff > 0 ? eff : null, aspect: numOf(get(r, "aspect")) || 1.5, notes: String(get(r, "notes")).trim(),
    });
  }
  if (floors.length === 0) throw new Error("No floor rows could be read.");
  const next = normalizeState({ ...state, uses, floors: renumber(floors) });
  return { state: next, count: next.floors.length, warnings, added };
}
