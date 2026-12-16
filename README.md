# design-tools

A small toolkit of browser-based design tools for early-stage architectural work. Every tool is a single HTML file with no build step. Three.js is loaded from a public CDN (jsDelivr).

## Tools

| Tool | Path | Status |
|---|---|---|
| Design App | `app/index.html` | Version 1: Site Model and Tower Generator (with the AI prompt library) in one 3D view with a dark app look, a tool dock, and collapsible panels. The Plate Planner shows as a view-only layer. Parking Deck and Grading Sketch are built but hidden for now (`app/tools/registry.js`). Open it from the Workspace page. |
| Menu page | `index.html` | Links to each tool |
| Tower Generator | `tower/index.html` | Version 1.2: site layer with drag placement and pin placement, base follows the ground, site style, zoom Site and Building, collapse all; project file (massing and sun sections, Send to Plate Planner, Grading Sketch, context from site, placement), Sun Study mode with sun tools only (real sun by date and time, play, shadow study sheet, sun hours on the ground); from 1.1: click-to-select, 3D handles with snapping, copy segment, form controls, site envelope, live metrics, presets, saved options, compare view, screenshots, AI prompt library |
| Site Model | `site/index.html` | Version 1: type an address, see a 3D site from public map data (USGS ground, Overture buildings, roads, water), remove existing buildings, download Revit CSV, DXF, SketchUp, and notes |
| Mid-Rise Generator | `midrise/index.html` | Version 1: site layer with drag placement and pin placement, base follows the ground, site style, zoom Site and Building, collapse all; garden, corridor, bar, courtyard, wrap, and podium buildings from straight bars; units estimate, parking required against provided, envelope, presets, saved options, compare view, SketchUp export, project file handoff |
| Program Stack | `program/index.html` | Own link only (not on the Workspace page). Version 1: a live sheet of floor areas by use (mixed floors, repeat, fill down, duplicate, reorder) with site limits and a 3D stack; totals by use, GFA and FAR, height, footprint, coverage, parking stalls, unit and key estimate, each with a pass or flag badge; start from a project massing; presets, saved options, CSV export and import, undo and redo, screenshot, project file handoff. Blueprint look (navy ground, grid, dimension strings, title block; Light toggle), area labels, program-mix bar, ghost zoning envelope with FAR and height left, sun shadows with streets and neighbors, exploded view, section cut with poche |
| Parking Deck Generator | `parking/index.html` | Version 1: site layer (drag placement when standalone, pin placement), base follows the ground, site style, zoom Site and Building, collapse all; standalone, wrap, and podium decks; 90-degree two-way bays; single helix, double helix, speed ramp, split-level, and sloped floor; long or short span; accessible, EV, and bike counts; slope, clear height, and barrier checks; column overlay against the unit walls; DXF, SketchUp, stall CSV, project file |
| Facade Studio | `facade/index.html` | HIDDEN since October 26, 2026 (facades vary too much to model well with the current tools): the Workspace page, the Send menus, and the Model Viewer do not show it. The page, the code, and the tests stay. Version 1: site layer, site style, zoom Site and Building, collapse all; punched windows, window wall, curtain wall, storefront, and solid systems by zone and orientation on any project massing or a standalone shape; balconies, fins, shades, bands, glass corners; window-to-wall ratio by orientation, ground transparency, envelope note, sun exposure; four-sheet elevation DXF, SketchUp, AI-ready images, project file |
| Plate Planner | `plate/index.html` | Version 1: site layer, site style, zoom Site and Building, collapse all; counted test fit of every floor plate of a project massing, or a drawn plate; bar, L, U, courtyard, and point plates; multifamily mix or hotel keys (a suite is one key and two bays); corridor, stairs at corridor ends, an auto core sized from the elevator count (the Tower Generator no longer makes a core), corner units, pockets; deep runs fill and flag large units; an efficiency advisor; drag bay lines, split, merge, draw a unit, fill an unfilled run, unit depth cap, lock, re-fill; net rentable area (to the corridor face and the inside face of the exterior wall) and efficiency by level; rooms CSV, DXF, SketchUp, notes; project file; Send to Parking Deck and Facade Studio |
| Grading Sketch | `grading/index.html` | Version 1: site layer (neighbors, roads and water; the sketch keeps its own ground), site style, zoom Site and Building, collapse all; buildings and decks on the Site Model ground or a typed plane; balanced or typed finished floor elevations, tiers and stepping suggestions; pads, drives, lots, routes, drawn, pad-step, and automatic walls; daylight slopes; cut and fill in cubic yards, wall heights, accessible route slopes; Revit CSV toposolid, DXF contours, SketchUp, notes; project file. A sketch for early coordination with the civil engineer, never a grading plan |
| Model Viewer | `viewer/index.html` | Version 1: every section of a project in one 3D model (site, massing, units, cores, parking, grading; the hidden facade layer is not shown), layer toggles, level cut, color by program or unit type, tap for data, summary table; screenshot, AI-ready image, SketchUp; view only |

## Suite

The toolkit grows into a suite that shares one project file (`name.cmrlm.json`). Start with `docs/suite-roadmap.md` (tools, order, who builds what) and `docs/project-file-spec.md` (the shared file and `src/shared/project.js`).

## SketchUp

Both tools export a `.sketchup.json` file. Install the extension `dist/cmrlm-design-tools.rbz` in SketchUp Pro 2021 or later, then use Extensions > CMRLM > Import Design Tools file. Steps: `docs/sketchup-install.md`.

## Folders

| Folder | Contents |
|---|---|
| `app/` | The Design App. Native ES modules, no build step. See `docs/shell-plan.md` and `app/CONTRACT.md`. |
| `tower/` | The finished tool. Do not edit `index.html` by hand. |
| `site/` | The Site Model tool. Do not edit `index.html` by hand. |
| `plate/` | The Plate Planner. Do not edit `index.html` by hand. Rebuild with `python3 build/plate/build.py` (or `npm run build:plate`). |
| `grading/` | The Grading Sketch. Do not edit `index.html` by hand. Rebuild with `python3 build/grading/build.py` (or `npm run build:grading`). |
| `facade/` | The Facade Studio. Do not edit `index.html` by hand. Rebuild with `python3 build/facade/build.py` (or `npm run build:facade`). |
| `parking/` | The Parking Deck Generator. Do not edit `index.html` by hand. Rebuild with `python3 build/parking/build.py` (or `npm run build:parking`). |
| `midrise/` | The Mid-Rise Generator. Do not edit `index.html` by hand. Rebuild with `python3 build/midrise/build.py` (or `npm run build:midrise`). |
| `program/` | The Program Stack. Do not edit `index.html` by hand. Rebuild with `python3 build/program/build.py` (or `npm run build:program`). |
| `build/tower/` | Source parts. Edit these, then run `python3 build/tower/build.py` (or `npm run build:tower`) to rebuild `tower/index.html`. |
| `build/site/` | Source parts for the Site Model. Edit these, then run `python3 build/site/build.py` (or `npm run build:site`) to rebuild `site/index.html`. |
| `src/` | Tested modules. `src/tower/` (geometry, envelope, presets, test cases), `src/site/` (geo, geocode, pmtiles, mvt, tiff, model, exports), `src/shared/` (storage, screenshot). |
| `test/` | Module tests. Run `npm install`, then `npm test`. |
| `docs/` | Suite roadmap, project-file spec, concepts, technical plans, module contracts, integration notes. |

Open `tower/index.html?test` or `site/index.html?test` to run the in-page test suites.

Site Model module tests: `npm run test:site` (readers: geo, geocode, pmtiles, mvt, tiff) and `npm run test:model` (ground, buildings, roads, trees, water, exports). Both need `npm install` first (they use clipper-lib). The Site Model reads public data from the internet (Nominatim, USGS, Overture), so it needs a connection.

## Host on GitHub Pages

1. Push this repository to GitHub (for example `design-tools`).
2. Open the repository on GitHub: Settings, then Pages.
3. Under "Build and deployment", set Source to "Deploy from a branch", choose the `main` branch and the `/ (root)` folder, then Save.
4. After a minute the site is live at `https://<your-user>.github.io/design-tools/`. The tower generator is at `https://<your-user>.github.io/design-tools/tower/` and the site model is at `https://<your-user>.github.io/design-tools/site/`.

On an iPad, open the tower URL in Safari, tap Share, then "Add to Home Screen" to use it like an app.

## Run locally

Browsers block ES modules from `file://` in some cases. Serve the folder instead:

```
python3 -m http.server 8000
```

Then open `http://localhost:8000/`.
