# ADR 0044: Web front end on CesiumJS and three.js, Rust simulation through WebAssembly

- Status: Accepted
- Date: 2026-12-13
- Decided by: Noah (Product Owner), "Yes to 4" on Asks 2026-12-13 #4; proposed and written by Claude after the unified-zoom prototype (PR #218)
- Issue: #218 (unified zoom prototype and front-end rebuild)
- Supersedes: 0005 (front-end half), 0018, 0035

## Context
Noah said on 2026-12-13 that the Unity build is "nowhere close" to his vision: one Google-Earth-style zoom across every scale (virus to universe), the whole Earth with free movement, photoreal and accurately scaled, Plague Inc style interventions, and a far better UI. The Unity client splits the world into scale tiers (block, city, globe, solar system, micro) with separate scenes, cameras and simulations, so every crossing is a cut, and its browser build (ADR 0035) streams Google tiles through an iframe bridge behind a transparent Unity canvas.

The web prototype in `web/prototype/` shows the vision runs in a browser today: CesiumJS 1.148.1 draws Google Photorealistic 3D Tiles over the whole Earth with free camera and search, and a true-scale three.js scene continues the same zoom out to the observable universe with a 10^x m readout. It runs in Safari on the iPhone 16 Pro (ADR 0037) with no App Store build, signing or install.

## Options considered
1. Keep Unity and fix the tiers: keeps 147 EditMode tests and the native iOS path; the tier cut, the iframe tile bridge and the WebGL build size stay, and every new scale is another Unity scene.
2. Web front end, Rust simulation through WebAssembly: one camera and one page for every scale; CesiumJS already solves Earth streaming; iPhone through Safari and an Add to Home Screen app. Costs the Unity presentation work and moves front-end tests to Node and headless Chromium.
3. Web front end with the simulation rewritten in JavaScript: fastest to iterate, but it forks the authoritative, deterministic Rust core and its tests.

## Decision
Option 2.
- **Front end:** a static web app (HTML, CSS, ES modules) in `web/prototype/`, served from GitHub Pages at `/prototype/`. CesiumJS owns the Earth (Google Photorealistic 3D Tiles via the site-restricted Cesium ion token in `tiles-config.js`); three.js owns everything farther than the hand-off distance (Moon, Sun, planets at today's positions, stars, galaxies, cosmic web). One continuous logarithmic zoom; no scale-tier buttons.
- **iPhone:** Safari and the home-screen web app on the iPhone 16 Pro. Native iOS builds are retired; ADR 0037 stays the performance floor.
- **Simulation:** Rust stays authoritative. `core/crates/ws-wasm` compiles to `wasm32-unknown-unknown` (`scripts/build-web-sim.sh`, output `web/prototype/sim/ws_wasm.wasm`, committed so Pages needs no Rust toolchain) and exposes plain numeric exports with no JavaScript glue: commands in (`ws_cast_outbreak(lat, lon)`, `ws_disaster`, `ws_aid`, `ws_step(days)`), snapshots out (`ws_snapshot` into a flat `f64` buffer, `ws_event` into a UTF-8 buffer). `web/prototype/sim.js` is the only reader of that layout. No per-entity calls.
- **Determinism:** the same seed and command sequence give the same state hash in WebAssembly as natively (tested in `tests/web/planet-wasm.test.cjs` and `ws-wasm`'s Rust tests). Simulation time stays integer days; the page decides how many days to step per frame.
- **Taps anywhere:** a cast at any latitude and longitude seeds the nearest modeled city by great-circle distance. The planet tier models 12 cities today, so spread moves between them along the 18 corridors; the page draws the cast point, its link to the seeded city, and each city's infected and dead share at every zoom. Seeding a finer grid (any town, any land cell) is a core change and a follow-up.
- **Unity:** `apps/unity` stayed in the repository, unbuilt, until the removal PR (see Amendment, 2026-12-14). Its scale tiers, `NativeSlice` P/Invoke bridge and WebGL build are retired. The Vertical Slice block simulation (`ws_slice_*`) is not yet exposed to WebAssembly; living streets come back through the same `ws-wasm` boundary.
- **Living streets (#221):** close to one of the 12 modeled cities (camera under 2.5 km and within 1.2 km of its centre), `web/prototype/streets.js` loads that city's street graph (`web/prototype/streets/<id>.json`, built from OpenStreetMap by `scripts/build_street_graph.py`: the largest connected street component within 550 m, nodes in decimetres east/north of the centre) into the Rust walker (`ws_sim::streets`, `ws_streets_*` exports). 240 residents walk their day; the page feeds in the planet city's infected and dead share and any disaster each frame, and the walker answers with who is sick, dead, fleeing or indoors, plus damage marks. Residents stand on the 3D tiles' ground height, sampled once per city at up to 500 street nodes with outliers (roofs, trees) replaced by the local median. Street data is © OpenStreetMap contributors under the ODbL; the credit shows while streets are loaded.

## Consequences
- Easier: one zoom, one camera, free movement over the whole Earth, instant deploys to Pages, testing on the iPhone by opening a URL.
- Harder: no native-only features (background audio, push); WebGL performance on the phone has to be watched; front-end tests move to Node (`node --test tests/web/*.test.cjs`) and headless Chromium (`tests/web/prototype-e2e.mjs`).
- The AGENTS.md guardrail "Unity owns rendering" now reads as the web front end; "ws-ffi is the only crate Unity links" is joined by `ws-wasm` as the only crate the browser loads.
- Saves: none yet in the web front end; persistence through IndexedDB is a follow-up (ADR 0036 format, browser storage).
- Revisit if Safari on the iPhone 16 Pro cannot hold 30 fps with tiles and the outbreak layer, or if Google tile terms or quota change.

## Amendment 2026-12-14: Unity removed
- Noah asked to remove Unity ("Continue on with 1-5", item 5). The removal PR deleted `apps/unity/`, the `ws-ffi` crate (the C ABI and header only Unity linked), the Unity and native build scripts, the Unity-bound web tests and release harness, and the CI jobs "Unity project (static)" and "Native bridge and header". Supersedes 0018 and 0035 in practice; they stay as history.
- Kept: the whole Rust core except `ws-ffi` (the slice crates remain because `ws-cli` and the replay tests use them), `ws-wasm`, `web/prototype/`, and the ADRs and `docs/verification/` evidence, whose links to removed files are now plain text. `scripts/check_docs.py` checks the save-format claim only; ABI claims went with `ws-ffi`.
- Git history before the removal commit holds all deleted files. A root `.gitignore` ignores a local `apps/unity/` so untracked local files there are never staged.
- The `gh-pages` branch root still serves the old Unity desktop preview; cleaning it is a separate step.
