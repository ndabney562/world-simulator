# World Simulator Post-PR #324 README & Link Audit

**Date:** 2026-12-27  
**Queue ID:** `GQ-2026-12-26-99`  
**Repo / Base Commit:** `Apps/World.Simulator` (`origin/main` @ `e701cfd`, post PR #324 `3389378`)  
**Scope:** Read-only check (zero edits) of `README.md` and `apps/godot/README.md` verifying every relative link, screenshot `alt`-text, and Godot setup/test command against the live repo tree.

---

## 1. Executive Summary

- **`README.md` (98 lines):** **PASS** — all **18/18** relative links and embedded media paths resolve to existing files in the repo tree, and all screenshot `alt` attributes are accurate and accessible.
- **`apps/godot/README.md` (163 lines):** **0 broken links** (all **11/11** backticked file paths exist in the tree), but **4 outdated or incomplete items** were found in setup/test commands and state wording (detailed in Section 4).

---

## 2. `README.md` Relative Link & Screenshot Alt-Text Audit

### Relative Media & Screenshots (8/8 Exist)

| Line | Target | Exists | Alt Text Assessment |
|---:|---|:---:|---|
| 24 | `docs/media/gameplay.mp4` | Yes | Video link wrapping `gameplay.gif` — valid |
| 24 | `docs/media/gameplay.gif` | Yes | `"An outbreak starting in Madrid and spreading across the globe"` — clear, descriptive |
| 34 | `docs/screenshots/world-cell.jpg` | Yes | `"63 µm human cell with blood cells"` — matches column header (`63 µm Human Cell`) |
| 34 | `docs/screenshots/world-earth.jpg` | Yes | `"Planet Earth at night with city lights"` — matches column header (`Planet Earth`) |
| 34 | `docs/screenshots/world-solar.jpg` | Yes | `"11 AU solar system and asteroid belt"` — matches column header (`11 AU Solar System`) |
| 59 | `docs/verification/issue-72/street.png` | Yes | `"Bay Ridge street view"` — matches column header (`Street view`) |
| 59 | `docs/verification/issue-73/building-inspection.png` | Yes | `"Building inspection"` — matches column header |
| 59 | `docs/verification/issue-73/resident-inspection.png` | Yes | `"Resident inspection"` — matches column header |

*(External images on lines 6, 28, 41 have descriptive alt text; the decorative divider SVG on line 93 correctly uses `alt=""`.)*

### Relative Document Links (10/10 Exist)

| Line | Target | Exists |
|---:|---|:---:|
| 63 | `docs/adr/0044-web-front-end-and-wasm-sim.md` | Yes |
| 67 | `docs/verification/issue-112/release-checks.md` | Yes |
| 68 | `docs/verification/issue-112/publication-proposal.md` | Yes |
| 68 | `docs/process/current-workstream.md` | Yes |
| 68 | `docs/process/friend-distribution.md` | Yes |
| 72 | `docs/architecture/README.md` | Yes |
| 73 | `docs/adr/README.md` | Yes |
| 74 | `docs/process/README.md` | Yes |
| 75 | `docs/process/technical-prototype-backlog.md` | Yes |
| 76 | `AGENTS.md` | Yes |
| 77 | `docs/process/shared-development.md` | Yes |

*(Note: 11 markdown links across lines 63–77; all 11 resolve cleanly.)*

---

## 3. `apps/godot/README.md` Path Verification (11/11 Exist)

Every backticked repo path in `apps/godot/README.md` resolves to a live file:

- Inside `apps/godot/`: `scripts/zoom_rig.gd`, `scripts/zoom_level.gd`, `scripts/terrain.gd`, `data/land.json`, `data/places.json`, `scripts/scales.gd`, `scripts/hud.gd`, `scripts/building_style.gd`, `scripts/molecule_level.gd`, `tests/test_travel.gd`, `tests/test_osm.gd`.
- In repo root: `scripts/build_godot_land.py`, `scripts/build_godot_places.py`.

---

## 4. Flagged Outdated / Incomplete Items in `apps/godot/README.md`

1. **Test commands list only 2 of 11 GDScript test files (`apps/godot/README.md:16–21`):**
   - Documented: `tests/test_travel.gd` and `tests/test_osm.gd`.
   - Missing from README (9 live test scripts in `apps/godot/tests/`):
     - `test_building_style_contract.gd`
     - `test_hud_contract.gd`
     - `test_places_contract.gd`
     - `test_scales_bounds.gd`
     - `test_terrain_contract.gd`
     - `test_terrain_geodesy.gd`
     - `test_travel_edge_cases.gd`
     - `test_zoom_level_contract.gd`
     - `test_zoom_rig_contract.gd`
   - **Recommendation:** Add a loop command (e.g., `for t in apps/godot/tests/test_*.gd; do godot --headless --path apps/godot -s "$t" || exit 1; done`) or list the contract test suites so contributors run all 11 suites.

2. **Godot binary / version assumption (`apps/godot/README.md:9–28`):**
   - Commands assume `godot` is on `$PATH` and do not state the required **Godot 4.8** version (which root `README.md:63` explicitly specifies) or the standard macOS bundle binary path (`/Applications/Godot.app/Contents/MacOS/Godot`).
   - **Recommendation:** Add a one-line prerequisite note under `## Run` naming Godot 4.8 and the macOS CLI alias/path.

3. **Stale `"Built: all five levels"` count (`apps/godot/README.md:145–147`):**
   - `## State (2026-12-20)` still says `Built: all five levels`, whereas `apps/godot/README.md:79–81` and the scale table (`lines 113–130`) now document **8** levels (`space_level`, `planet_level`, `city_level`, `street_level`, `skin_level`, `cell_level`, `molecule_level`, `subatomic_level`) covering all 14 scale rows through Step 5.
   - **Recommendation:** Update the `## State` heading date and level count to match lines 79–81.

4. **Minor path-context omission (`apps/godot/README.md:73`):**
   - Line 42 clarifies `scripts/build_godot_land.py` is `"in the repo root"`, while line 73 mentions `scripts/build_godot_places.py` without `"in the repo root"`, which can be misread as `apps/godot/scripts/build_godot_places.py`.
   - **Recommendation:** Add `"in the repo root"` on line 73 for consistency.
