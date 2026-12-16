# Program Stack plan

Tool id `program`. Folder `program/`. Built December 15, 2026. Blueprint look added December 15, 2026. One HTML file, feet and square feet only.

## Purpose

Test a building program before any massing exists. Type the floor areas by use, set the site limits, and see the stack and the numbers update live. The sheet is on the left. The 3D stack is on the right.

## Inputs

- Site: area, width, depth, FAR limit, height limit, lot coverage limit, front, side, and rear setbacks. A limit of 0 means no limit. Area, width, and depth stay in step.
- Uses: Residential, Hotel, Office, Retail, Amenity, Parking, Lobby/BOH, Mechanical, plus custom uses. Each use has a default efficiency, a "counts toward FAR" toggle, and a parking ratio (per unit or per 1,000 sf).
- Sheet, one row per floor, ground first: level name, use, gross area, floor-to-floor height, efficiency, aspect ratio, notes. A floor can mix 2 or 3 uses with splits.
- Row tools: add, delete, duplicate, move up or down, repeat N times, fill down, mix.
- Start from massing: reads `massing.derived` from an open project (floor count, heights, plate areas).
- Presets, saved options, CSV import, undo and redo.
- Study tab: layers (labels, envelope, shadows, exploded, section), exploded gap, section axis and position, sun date, time, latitude, longitude, north rotation, time zone and DST, street width and edges, neighbor masses. These are saved with the options and the project `state.view` and `state.sun`. A view change is not an undo step.
- Theme: Blueprint (default) or Light.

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
- FAR left, height left, and the envelope volume, max GFA at the FAR limit, and share of the envelope used.
- Program-mix bar: one stacked bar of gross area by use, with percent and sf.
- Blueprint drawing: navy ground, minor and major grid, dimension strings with ticks, area labels on each floor block, a legend, and a title block with the CMRLM mark, project, date, and scale note.
- Ghost zoning envelope: dashed wire box to the height limit with a faint fill and its volume and max GFA label.
- Sun shadows on the ground plane (NOAA formula), with optional streets on the site edges (default 60 ft right of way) and neighbor masses.
- Exploded view (floors pulled apart by use group, animated) and a movable vertical section cut with poche, floor lines, and level labels.
- Floor blocks rise to a new height or area (off with reduced motion).
- CSV export, screenshot (with the labels), project file.

## Section shape

The tool writes only its own `program` section. `state` is the working state (site, uses, floors, `massingStamp`). `derived` is defined in `docs/project-file-spec.md` section 6.9. The tool reads `massing.derived` only.

## Code

- `src/program/calc.js`: the math, no DOM.
- `src/program/presets.js`, `csv.js`, `derived.js`.
- `src/program/sun.js`: the NOAA solar position, sunrise and sunset, shadow length. `src/program/study.js`: envelope math, mix-bar data, use groups and explode offsets, section rectangles, street bands, neighbor masses.
- `build/program/`: page parts. Rebuild with `python3 build/program/build.py`.
- Tests: `npm run test:program` (`program.calc`, `program.io`, `program.sun`, `program.study`, and `program.contrast` for WCAG AA on the Blueprint colors). The page runs 53 checks at `program/index.html?test`.

## Limits

- Shadows fall on the ground plane only, not on neighbors. Streets and neighbors are generic context, not survey data. The sun formula is accurate to a fraction of a degree, and the DST rule is the US one.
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
- Shadows cast on neighbors and the street.
