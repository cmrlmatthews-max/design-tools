/* ==========================================================================
   PROGRAM STACK: presets
   Generic starting sheets. Each preset is a function that returns a fresh, complete state.
   Names are generic. Numbers are round planning numbers, not a code reading.
   ========================================================================== */
import { defaultUses, normalizeState } from "./calc.js";

// A floor: [name, use, gross, ftf, aspect, notes, mix?]
function floors(rows) {
  return rows.map((r, i) => ({
    id: `f${i + 1}`, name: r[0], use: r[1], mix: r[6] || [], gross: r[2], ftf: r[3], eff: null, aspect: r[4], notes: r[5] || "",
  }));
}
// Repeat a row n times.
const rep = (n, row) => Array.from({ length: n }, () => row);

function make(name, site, rows, useTweaks = {}) {
  const uses = defaultUses();
  for (const [id, t] of Object.entries(useTweaks)) Object.assign(uses.find((u) => u.id === id), t);
  return normalizeState({ name, site, uses, floors: floors(rows) });
}

export const PRESETS = [
  {
    id: "podium-multifamily",
    name: "Podium multifamily",
    description: "Retail and lobby at grade, three garage levels, an amenity deck, then eight residential floors.",
    build: () => make("Podium multifamily",
      { area: 43560, width: 220, depth: 198, far: 6, height: 150, coverage: 80, front: 15, side: 10, rear: 15 },
      [
        ["Level 1", "retail", 32000, 15, 1.2, "Retail, lobby, leasing", [{ use: "retail", pct: 40 }, { use: "lobby", pct: 40 }, { use: "amenity", pct: 20 }]],
        ...rep(3, ["Level 2", "parking", 32000, 10.5, 1.2, "Podium garage"]),
        ["Level 5", "amenity", 24000, 12, 1.5, "Pool deck and amenity", [{ use: "amenity", pct: 50 }, { use: "residential", pct: 50 }]],
        ...rep(8, ["Level 6", "residential", 22000, 10, 1.6, "Typical floor"]),
      ]),
  },
  {
    id: "hotel-over-retail",
    name: "Hotel over retail",
    description: "Two retail and meeting floors, twelve hotel floors, and a mechanical roof level.",
    build: () => make("Hotel over retail",
      { area: 32000, width: 200, depth: 160, far: 8, height: 200, coverage: 85, front: 10, side: 5, rear: 10 },
      [
        ["Level 1", "retail", 24000, 18, 1.4, "Retail and hotel lobby", [{ use: "retail", pct: 55 }, { use: "lobby", pct: 45 }]],
        ["Level 2", "amenity", 22000, 14, 1.4, "Meeting rooms, pool, fitness"],
        ...rep(12, ["Level 3", "hotel", 15000, 10.5, 2.2, "Typical guest floor"]),
        ["Level 15", "mechanical", 6000, 14, 1.5, "Mechanical and roof amenity"],
      ],
      { hotel: { ratio: 0.5 } }),
  },
  {
    id: "office-tower",
    name: "Office tower",
    description: "A two-level base with retail and amenity, twenty-three office floors, and a mechanical floor.",
    build: () => make("Office tower",
      { area: 40000, width: 200, depth: 200, far: 12, height: 400, coverage: 70, front: 20, side: 15, rear: 20 },
      [
        ["Level 1", "retail", 24000, 20, 1.1, "Lobby and retail", [{ use: "lobby", pct: 60 }, { use: "retail", pct: 40 }]],
        ["Level 2", "amenity", 22000, 14, 1.1, "Conference and tenant amenity"],
        ...rep(23, ["Level 3", "office", 17000, 13.5, 1.3, "Typical office floor"]),
        ["Level 26", "mechanical", 17000, 18, 1.3, "Mechanical"],
      ]),
  },
  {
    id: "mixed-use-tower",
    name: "Mixed-use tower",
    description: "A five-level garage, retail and amenity base, four office floors, and twenty residential floors.",
    build: () => make("Mixed-use tower",
      { area: 48000, width: 240, depth: 200, far: 10, height: 350, coverage: 75, front: 15, side: 10, rear: 15 },
      [
        ...rep(5, ["Level 1", "parking", 34000, 10.5, 1.3, "Garage"]),
        ["Level 6", "retail", 34000, 16, 1.3, "Retail and lobby", [{ use: "retail", pct: 50 }, { use: "lobby", pct: 50 }]],
        ["Level 7", "amenity", 30000, 14, 1.3, "Residential amenity deck"],
        ...rep(4, ["Level 8", "office", 20000, 13, 1.5, "Office floor"]),
        ...rep(20, ["Level 12", "residential", 16000, 10, 1.6, "Typical residential floor"]),
      ],
      { residential: { ratio: 0.6 }, office: { ratio: 2 }, retail: { ratio: 3 } }),
  },
];

export function presetState(id) {
  const p = PRESETS.find((x) => x.id === id);
  return p ? p.build() : null;
}
