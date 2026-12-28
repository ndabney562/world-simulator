# World Simulator PR #321 (`claude/godot-real-earth`) — P2/P3 Patch Plan

- **Queue ID:** `GQ-2026-12-26-89`
- **Repository:** `ndabney562/world-simulator` (`Apps/World.Simulator`)
- **Audited Branch / Ref:** `origin/claude/godot-real-earth` (HEAD `d593f84`; `claude-blind` review recorded at `c84fc90fa497`, `exit=0`, 6 non-blocking P2/P3 notes)
- **Scope:** Read-only code audit & exact line-level patch plan (zero code edits in this PR)
- **Files Audited:**
  - `apps/godot/scripts/earth_tiles.gd` (146 lines)
  - `apps/godot/scripts/earth_level.gd` (354 lines)
  - `apps/godot/tests/test_earth.gd` (71 lines)
  - `apps/godot/scripts/city_level.gd` (symbol check for `_count_houses`)

---

## Executive Summary

All 6 non-blocking P2/P3 notes from the `claude-blind` review on PR #321 were verified line-by-line against current `origin/claude/godot-real-earth` (`d593f84`). Two line numbers shifted slightly between `c84fc90fa497` and `d593f84` (`earth_level.gd:289` → `:300–301`, and `earth_level.gd:337` → `:346–350`), and Note #1 (`City._count_houses` / `lv.height_at`) is confirmed present on the full PR branch (`city_level.gd:562` and `earth_level.gd:81`) rather than missing. Below is the exact root-cause analysis, minimal patch plan, and unit test verification for each item.

| # | Severity | Review Location (`c84fc90fa497`) | Current Location (`d593f84`) | Status on Current Branch | Recommended Fix |
|---|---|---|---|---|---|
| 1 | P2 | `test_earth.gd:68` | `test_earth.gd:63–69` | Symbols exist on PR branch (`city_level.gd:562`, `earth_level.gd:81`) | Keep `lv.height_at` in `test_earth.gd`; move `City._count_houses` to a city test if PR is split |
| 2 | P2 | `earth_tiles.gd:20` | `earth_tiles.gd:22–23` | **Still open** — Danakil overlaps Red Sea; Caspian clamps seabed to `-30 m` | Split/tighten Danakil inland boxes; clamp Caspian to `-28.0 m` with tighter shoreline bounds |
| 3 | P2 | `earth_tiles.gd:85` | `earth_tiles.gd:84–94` | **Still open** — per-tile centre `low` + `t.z >= 9` jump | Fast-path tile bbox intersection; evaluate `floor_m(lat, lon)` per sample inside intersecting tiles; remove hard `z >= 9` step |
| 4 | P3 | `earth_level.gd:289` | `earth_level.gd:270–278, 300–301` | **Partially mitigated** (`_jobs.erase(t)` already runs at L274), but upload budget & parent eviction race remain | Return `bool` from `_add` so `up` only decrements on upload; protect parents of in-flight `_jobs` in `_evict()` |
| 5 | P3 | `earth_level.gd:337` | `earth_level.gd:346–350` | **Still open** — single `rename_absolute` failure sets `_off = true` and orphans `.part` | Remove `.part` on failure; count consecutive write failures (`_write_fails`) and degrade cache writes without killing session fetches |
| 6 | P3 | `test_earth.gd:36` | `test_earth.gd:34–38` | **Still open** — only Death Valley `z14` and generic sea tile tested | Add 4 deterministic checks: `z<9` behavior, open-sea outside boxes, boundary seam continuity, and `_add` missing-parent early return |

---

## Detailed Line-by-Line Patch Plan

### 1. `[P2]` `apps/godot/tests/test_earth.gd:63–69` — `City._count_houses` and `lv.height_at`

- **Current code (`test_earth.gd:63–69`):**
  ```gdscript
  lv.tiles[t] = {"heights": d["heights"]}
  var c := OsmTiles.lat_lon_of(Vector2i(t.x, t.y), 0.5, 0.5, t.z)
  check(absf(lv.height_at(c.x, c.y) - 1127.5) < 2.0, "the ground height is read between the grid points (%.1f)" % lv.height_at(c.x, c.y))
  lv.tiles.clear()
  var City = load("res://scripts/city_level.gd"); var uv := PackedVector2Array()
  for i in 5: for k in 30: uv.append(Vector2(i * 20, 7.0 + (1.0e7 if k > 23 else 0.0)))   # walls, then roofs
  check(City._count_houses(uv) == 5, "a building's walls and roof count once (%d)" % City._count_houses(uv))
  ```
- **Verification against `origin/claude/godot-real-earth`:**
  - `lv.height_at` is defined in `apps/godot/scripts/earth_level.gd:81` (`func height_at(la: float, lo_: float) -> float:`) — newly added in PR #321 (not on `origin/main`).
  - `City._count_houses` is defined in `apps/godot/scripts/city_level.gd:562` (`static func _count_houses(uv2: PackedVector2Array) -> int:`) — also newly added in PR #321 (not on `origin/main`).
  - `claude-blind` flagged this because the review slice focused on the Earth tile files without showing `city_level.gd`.
- **Minimal Patch Plan:**
  - Keep `lv.height_at` (lines 63–66) in `test_earth.gd` — it directly tests `earth_level.gd`.
  - Move lines 67–69 (`City._count_houses`) into `apps/godot/tests/test_osm.gd` (or a dedicated `test_city.gd`) so `test_earth.gd` stays decoupled from `city_level.gd` and does not break if Earth and City changes are split across PRs.

---

### 2. `[P2]` `apps/godot/scripts/earth_tiles.gd:22–23` — `BELOW_SEA` Boxes Include Open Water (Danakil & Caspian)

- **Current code (`earth_tiles.gd:22–23`):**
  ```gdscript
  const BELOW_SEA := [[35.6, 37.1, -117.4, -116.3, -90.0], [32.4, 33.9, -116.4, -115.2, -75.0], [30.4, 33.2, 35.2, 35.8, -435.0],
  	[36.4, 47.6, 46.6, 55.0, -30.0], [42.2, 43.3, 87.5, 90.5, -155.0], [11.5, 14.8, 40.0, 41.8, -156.0], [28.6, 30.4, 25.8, 29.2, -134.0]]
  ```
- **Root cause:**
  1. **Danakil (`[11.5, 14.8, 40.0, 41.8, -156.0]`):** The northeast corner (`13.0–14.8°N, 41.0–41.8°E`) overlaps the southern Red Sea coast and offshore shelf. Because `floor_m` returns `-156.0`, Red Sea bathymetry down to `-156 m` is drawn instead of flattened to `0.0 m`.
  2. **Caspian (`[36.4, 47.6, 46.6, 55.0, -30.0]`):** The Caspian Sea's water surface sits at approximately `-28.0 m`, while its southern basin seabed drops below `-1,000 m`. Clamping to `-30.0 m` turns open Caspian water into a sunken `-30 m` pit/flat floor (2 m below the actual shoreline), and the broad rectangle overlaps coastal waters outside the dry Caspian Depression.
- **Minimal Patch Plan:**
  - Replace the single Danakil box with two inland stair-step boxes that stay west of the Red Sea shoreline (`14.4°N` max, `40.9°E` north / `41.3°E` south):
    ```gdscript
    [12.8, 14.4, 40.0, 40.9, -125.0],  # Northern Danakil (Dallol / Lake Karum, inland of Red Sea)
    [11.5, 12.8, 40.3, 41.4, -156.0],  # Southern Danakil / Lake Assal inland trough
    ```
  - Raise the Caspian floor from `-30.0` to `-28.0` (matching the Caspian Sea water surface so bathymetry deeper than `-28 m` flattens cleanly at lake surface level instead of carving a `-30 m` pit):
    ```gdscript
    [36.5, 47.6, 46.6, 54.5, -28.0],   # Caspian Sea surface & Caspian Depression (-28 m)
    ```
  - Add inline comments naming each depression (`Death Valley`, `Salton Sea`, `Dead Sea`, `Caspian`, `Turpan`, `Danakil N/S`, `Qattara`) for maintainability.

---

### 3. `[P2]` `apps/godot/scripts/earth_tiles.gd:84–94` — Per-Tile Centre Floor & `t.z >= 9` Seam/LOD Jump

- **Current code (`earth_tiles.gd:84–94`):**
  ```gdscript
  var mid := OsmTiles.lat_lon_of(Vector2i(t.x, t.y), 0.5, 0.5, t.z)
  var low := floor_m(mid.x, mid.y) if t.z >= 9 else 0.0
  var i0 := 1 if off.x == 0 else 0; var i1 := w - 1 if off.x + cell == px else w
  for y in w:
      var o := y * w
      var j := (clampi(off.y + y - 1, 0, px - 1) * px + off.x + i0 - 1) * 3
      for q in range(o + i0, o + i1):
          var e := (b[j] << 8) + b[j + 1]
          if e >= 32768: h[q] = e - 32768 + b[j + 2] * 0.00390625
          elif low < 0.0: h[q] = maxf(e - 32768 + b[j + 2] * 0.00390625, low)
          j += 3
  ```
- **Root cause:**
  1. `low` is evaluated once at the tile centre (`0.5, 0.5`). Two adjacent same-zoom tiles straddling any `BELOW_SEA` box edge get different `low` values (`0.0` vs `-435.0`), producing a vertical cliff along their shared edge and breaking the seam invariant tested at `test_earth.gd:43–50`.
  2. The `if t.z >= 9 else 0.0` cutoff creates a discrete elevation jump (`0 m` → `-435 m` at the Dead Sea) when refining from `z8` to `z9`.
- **Minimal Patch Plan:**
  1. Add a fast bounding-box helper `static func _tile_may_be_below_sea(t: Vector3i) -> bool` that computes the tile's `[lat_s, lat_n, lon_w, lon_e]` corners (`OsmTiles.lat_lon_of` at `(0, 1)` and `(1, 0)`) and tests AABB overlap against `BELOW_SEA`. Over 99% of Earth tiles return `false` immediately, preserving the fast zero-overhead path (`low = 0.0`).
  2. When `_tile_may_be_below_sea(t)` is `true`, evaluate `floor_m(lat, lon)` per height sample:
     - Precompute `lat_y` once per row `y` (using `(y - 0.5) / float(cell)` in tile-local fractional coordinates).
     - Compute `lon_x` linearly across columns `x` (`lon_w + (lon_e - lon_w) * ((x - 0.5) / float(cell))`).
     - Clamp each negative sample with `maxf(raw_h, floor_m(lat_y, lon_x))` (and optionally smooth-blend over a `0.05°` border margin inside `floor_m` so depression edges never step abruptly if ocean data touches the box edge).
  3. Remove the hard `if t.z >= 9` cutoff (so `z8` and `z9` agree at every sample and parent/child LOD cross-fades never pop).

---

### 4. `[P3]` `apps/godot/scripts/earth_level.gd:270–278, 300–301` — `_add` Early Return & Upload/Eviction Bookkeeping

- **Current code (`earth_level.gd:270–278` and `300–301`):**
  ```gdscript
  # _pump():
  WorkerThreadPool.wait_for_task_completion(_jobs[t][0])
  var o: Dictionary = _jobs[t][1]; _jobs.erase(t)
  if o.has("error"):
      bad[t] = true
      for p in [EarthTiles.photo_path(t), EarthTiles.height_path(EarthTiles.height_tile(t))]: DirAccess.remove_absolute(ProjectSettings.globalize_path(p))
  else: _add(t, o); up -= 1
  ...
  func _add(t: Vector3i, o: Dictionary) -> void:
      if t.z > EarthTiles.Z_WORLD and not tiles.has(EarthTiles.parent(t)): return
  ```
- **Root cause:**
  - Note: `_jobs.erase(t)` already runs on line 274 *before* `_add(t, o)` is called, and `_want` is cleared/rebuilt every frame, so `t` is not permanently stuck in `_jobs` or `bad`.
  - However, two real bugs remain:
    1. `up -= 1` on line 278 decrements the per-frame GPU upload budget even when `_add` returns early without uploading anything.
    2. `_evict()` (lines 325–330) can evict a `z14`/`z15` parent tile while its child is mid-decode in `_jobs`, causing the worker thread's decode to be thrown away on line 301 and re-requested in a loop.
- **Minimal Patch Plan:**
  1. Change `_add(t: Vector3i, o: Dictionary) -> bool` to return `false` on the missing-parent early return and `true` after inserting `tiles[t]`. In `_pump()` line 278:
     ```gdscript
     elif _add(t, o): up -= 1
     ```
  2. In `_evict()` (line 327), keep any tile that is an ancestor of an active decode in `_jobs`:
     ```gdscript
     var pin := {}
     for jt: Vector3i in _jobs.keys():
         if jt.z > EarthTiles.Z_WORLD:
             pin[EarthTiles.parent(jt)] = true
     var old := tiles.keys().filter(func(t): return tiles[t]["used"] < _frame - 30 and t.z > 4 and not pin.has(t))
     ```

---

### 5. `[P3]` `apps/godot/scripts/earth_level.gd:346–350` — `rename_absolute` Failure Disables Session Downloads & Leaks `.part`

- **Current code (`earth_level.gd:346–350`):**
  ```gdscript
  var f := FileAccess.open(g[1] + ".part", FileAccess.WRITE)
  if f:
      f.store_buffer(body); f.close()
      if DirAccess.rename_absolute(ProjectSettings.globalize_path(g[1] + ".part"), ProjectSettings.globalize_path(g[1])) != OK: _off = true
  else: _off = true
  ```
- **Root cause:**
  - A single transient `rename_absolute` error (e.g., macOS Spotlight/AV indexing lock or temporary filesystem contention) permanently sets `_off = true`, which gates line 282 (`and not _off`) and kills all Earth tile downloads for the remainder of the session.
  - The failed `.part` file is never deleted, accumulating stale temporary files in `user://earth`.
- **Minimal Patch Plan:**
  - Track consecutive cache write errors with `var _write_fails := 0` (reset to `0` on a successful rename) and clean up `.part` immediately on error:
    ```gdscript
    var part := g[1] + ".part"
    var f := FileAccess.open(part, FileAccess.WRITE)
    if f:
        f.store_buffer(body); f.close()
        if DirAccess.rename_absolute(ProjectSettings.globalize_path(part), ProjectSettings.globalize_path(g[1])) == OK:
            _write_fails = 0
        else:
            DirAccess.remove_absolute(ProjectSettings.globalize_path(part))
            _write_fails += 1
            if _write_fails >= 5: _off = true
    else:
        _write_fails += 1
        if _write_fails >= 5: _off = true
    ```
  - Optional enhancement (if disk cache is read-only): decode directly from `body` in memory for the current tile instead of disabling network fetches altogether.

---

### 6. `[P3]` `apps/godot/tests/test_earth.gd:34–38` — Missing Coverage for `z<9`, Sea Bed Outside Boxes, Boundary Seams, and `_add` Early Return

- **Current coverage:** Only Death Valley at `z14` (`36.23, -116.77`, line 36–38) and one generic `z14` ocean tile (`-4000.0`, line 34–35) are tested.
- **Minimal Patch Plan — add 4 deterministic assertions to `apps/godot/tests/test_earth.gd`:**
  1. **Cross-zoom consistency (`z8` vs `z14`):** Decode Death Valley at `z8` (`OsmTiles.tile_of(36.23, -116.77, 8)`) with `-80 m` height and verify it matches the chosen behavior from Note #3 (after removing the `z >= 9` step, `dv8["lo"] < -70.0`, no sudden jump between `z8` and `z9`).
  2. **Open sea outside tightened boxes:** Decode Red Sea (`14.2°N, 41.5°E` at `z14`) with `-500 m` height and assert `hi == 0.0 and lo == 0.0`; decode Caspian (`40.0°N, 51.0°E` at `z14`) with `-500 m` height and assert `absf(lo + 28.0) < 0.5`.
  3. **Depression boundary seam continuity:** Pick two adjacent `z14` tiles straddling a `BELOW_SEA` boundary (e.g., Dead Sea east edge `lon = 35.8°`) with uniform `-200 m` height and assert shared edge vertex delta `< 0.0005 km` (zero cliff).
  4. **`_add` missing-parent early return:** Call `var added := lv._add(Vector3i(t.x * 2, t.y * 2, 15), d)` while `lv.tiles` does not contain `t`; assert `not added`, `not lv.tiles.has(Vector3i(t.x * 2, t.y * 2, 15))`, and `lv._jobs.is_empty()`.

---

## Verification Command (After Applying Patch to PR #321)

```bash
godot --headless --path apps/godot --script res://tests/test_earth.gd
```
Confirm `earth_tests: PASS` and zero regressions across the remaining `apps/godot/tests/test_*.gd` suite.
