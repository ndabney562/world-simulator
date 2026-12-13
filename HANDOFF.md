# Handoff

- **Goal:** A playable god simulator with a fun interface ([#122](https://github.com/ndabney562/world-simulator/issues/122)). Assistants open issues, implement, review and merge under the [standing delegation](docs/process/human-approval-gates.md#standing-delegation-2026-10-29).
- **Done:** 2026-12-13: Course Correction Step 2 (Noah reassigned it from Antigravity to Claude on 2026-12-13): photorealistic Google 3D Tiles are the primary NYC (Bay Ridge) and Global Cities view on iOS/macOS, with the procedural city as the offline / no-token / load-failure fallback.
  - `CesiumEarthBackdrop`: `CityViewMode` + `CityViewChanged`; tiles become primary only once loaded and ground-aligned (height sampled at the origin so y=0 is the real street); a load failure falls back for good to the procedural city plus legacy terrain; a move of more than 2 km re-streams.
  - `SliceDemo` / `RegionRenderer`: hide procedural massing, ground, roads, props and Global City scenery while tiles are primary; residents, bars and weather still draw.
  - Frame capture: `scripts/capture_tiles_frames.py` runs `TilesFrameCapture` in batch mode (the GUI editor stops ticking while the Mac is locked; `WORLD_SIM_STREAM_TILES_IN_BATCH=1` lets only that run stream), first moving a stale `Temp/UnityLockfile` and backup scenes to the Trash, and kills Unity after 10 min with no log lines or a 30 min cap (exit 124). Frames of Bay Ridge, Soho and Shibuya, checked by eye 2026-12-13: real tiles, no procedural overlay; small unstreamed edge gaps at the frame corners.
- **In progress:** Nothing open.
- **Next step (exact):** Course Correction Step 3 per the course-correction plan. Follow-ups: residents are near-invisible at the default tiles camera height, so pick a closer street camera; `scripts/test-receipt.sh` covers only the native half of PROJECT.md's test command, so run Unity EditMode by hand before merging.
- **Blockers:** None.
- **Last test result:** 2026-12-13 (Claude, Step 2 branch): 120/120 Unity EditMode; 82/82 Python, 4/4 web, check_unity_project and check_docs pass. Previous: 114/114 Unity EditMode tests (incl. `OpticalScaleMathMatchesPhysicalFrustumWidthAndSpanFormatting`, `LogarithmicScaleSliderCrossfadesAcrossAllScales`) run by Claude on PR #206 head `31caa68`; all 7 CI checks passed (2026-12-12). StepScaleTransitions calibration checked by hand per tier (city, Earth, solar, galaxy, universe, micro): clamped windows give native scale 1.0 inside the tier and a stored `tierOpticalScale` outside, and boundary crossings re-enter `SetScaleLogMeters`. No findings.
- **Last commit hash:** 3398a64 (main).
- **Model + timestamp:** Claude (Opus), 2026-12-13.

<!-- hivemind:auto -->
- **Last commit hash:** 28ead93
- **Model + timestamp:** claude / 2026-12-13T09:14:02-0500
<!-- /hivemind:auto -->
