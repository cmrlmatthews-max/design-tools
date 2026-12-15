# Program Stack plan

Tool id `program`. Folder `program/`. Built December 15, 2026. One HTML file, feet and square feet only.

## Purpose

Test a building program before any massing exists. Type the floor areas by use, set the site limits, and see the stack and the numbers update live. The sheet is on the left. The 3D stack is on the right.

## Inputs

- Site: area, width, depth, FAR limit, height limit, lot coverage limit, front, side, and rear setbacks. A limit of 0 means no limit. Area, width, and depth stay in step.
- Uses: Residential, Hotel, Office, Retail, Amenity, Parking, Lobby/BOH, Mechanical, plus custom uses. Each use has a default efficiency, a "counts toward FAR" toggle, and a parking ratio (per unit or per 1,000 sf).
- Sheet, one row per floor, ground first: level name, use, gross area, floor-to-floor height, efficiency, aspect ratio, notes. A floor can mix 2 or 3 uses with splits.
- Row tools: add, delete, duplicate, move up or down, repeat N times, fill down, mix.
- Start from massing: reads `massing.derived` from an open project (floor count, heights, plate areas).
- Presets, saved options, CSV import, undo and redo.

## Outputs

Each has a pass or flag badge where a limit applies.

- Totals by use (gross, net, counted toward FAR).
- GFA and FAR used against the limit.
- Height against the limit.
- Footprint against the buildable area, and lot coverage.
- Floor count.
- Parking stalls required against provided.
- Unit and key estimate.
- 3D stack colored by use, site and setback lines, a translucent height-limit plane, flagged floors tinted. Tap a block to select its row, and the reverse. White and Diagram styles.
- CSV export, screenshot, project file.

## Section shape

The tool writes only its own `program` section. `state` is the working state (site, uses, floors, `massingStamp`). `derived` is defined in `docs/project-file-spec.md` section 6.9. The tool reads `massing.derived` only.

## Code

- `src/program/calc.js`: the math, no DOM.
- `src/program/presets.js`, `csv.js`, `derived.js`.
- `build/program/`: page parts. Rebuild with `python3 build/program/build.py`.
- Tests: `npm run test:program` (`test/program.calc.test.mjs`, `test/program.io.test.mjs`). The page runs 42 more checks at `program/index.html?test`.

## Limits

- A rectangular site only. No site polygon, no setback by edge beyond front, side, and rear.
- Floors above ground only. No basement levels.
- Each floor is one centered rectangle. The footprint is the union of those rectangles. It is a test of area, not a plan.
- The FAR toggle is the user's choice. The tool does not know a zoning code, and it claims no code rule. Only Parking is off by default.
- Parking provided is the area of parking floors divided by the sf per stall of the Parking use.
- Unit and key counts are estimates from net area and an average size.
- "Start from massing" maps programs to uses by name. An unknown program becomes Residential. It skips levels fully below grade.

## Later

- Add the tool to the unified shell (`app/`).
- Below-grade floors.
- A stacked section view.
