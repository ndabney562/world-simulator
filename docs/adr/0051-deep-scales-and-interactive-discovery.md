# ADR 0051: Deep Sub-Cellular/Quantum Scales, Box-Free Interactive Discovery & Unified Web Architecture

- Status: Accepted
- Date: 2026-12-16
- Decided by: Noah Dabney (Path 2 confirmed in chat 2026-12-16)
- Builds on: [ADR 0044](0044-web-front-end-and-wasm-sim.md), [ADR 0046](0046-micro-scales.md), [ADR 0048](0048-pathogens-and-micro-everywhere.md), [ADR 0049](0049-phase-6-real-game.md), [ADR 0050](0050-whole-earth-places.md)

## Context
A parallel Godot 4.8 prototype (`apps/godot/`) explored deeper physical scales below the virus (`L = -7.2`) and an interactive educational layer, but diverged from the authoritative Rust `core/` (`ws-wasm`) + `web/prototype/` (CesiumJS + Three.js) application. Maintaining two front ends broke consistency: `web/prototype/` already runs the 3,000-place Natural Earth globe, Google Photorealistic 3D Tiles, coastline-aware outbreaks, disasters, living streets, and continuous logarithmic zoom from `10⁻⁷ m` to `10²⁷ m`, while the Godot prototype had only a subprocess CLI stub and procedural streets.

Noah selected **Path 2**: keep `core/` (`ws-wasm`) + `web/prototype/` as the single source of truth, and fold the deeper scales, box-free interactive discovery, and full-ladder multi-event interactions directly into `web/prototype/`.

## Decision
1. **Single source of truth.** `core/` (`ws-wasm`) + `web/prototype/` remains the sole client architecture, published to GitHub Pages for desktop browsers and iPhone Safari/PWA. `docs/art-bible/` serves as visual reference.
2. **Continuous logarithmic zoom down to the Planck scale.** Extend the Three.js micro renderer (`micro.js` + `deep-scales.js`) smoothly below the pathogen stop (`L = -7.2`) with zero scene cuts or fade-to-black transitions:
   - **Molecular** (`L = -8.7`, ~2 nm): *IFITM3* antiviral gene transcription (double-helix DNA + RNA Polymerase II + nascent mRNA).
   - **Atomic** (`L = -9.5`, ~0.29 nm): Guanine–Cytosine (`G≡C`) triple hydrogen bonds and electron probability clouds.
   - **Nucleus** (`L = -14.3`, ~5.4 fm): Carbon-12 (`6p + 6n`) three-alpha (`3 × ⁴He`) cluster geometry.
   - **Proton** (`L = -15.1`, ~0.84 fm): Lattice QCD `u-u-d` valence quarks bound by a Y-shaped gluon flux tube in a turbulent sea.
   - **Planck Scale** (`L = -34.8`, ~1.6×10⁻³⁵ m, explicitly labeled **THEORETICAL**): Wheeler spacetime quantum foam.
   A piecewise-linear ruler mapping compresses the empty 19-decade desert between `10⁻¹⁵ m` and `10⁻³⁵ m` on the zoom rail so every scale stop remains reachable with a single scroll or drag.
3. **Box-free integrated interactive discovery.** Add `discover.js` + `discover.css`: a borderless single-line cinematic whisper caption tucked quietly above the bottom dock (zero boxy popup cards or textbook drawers over the 3D subject). Clicking/tapping a structure or triggering a scale verb surfaces its verified scientific fact alongside a live physical reaction in the 3D scene.
4. **Multi-event interactions at every depth.** Extend `scale-verbs-rules.js` and `scale-verbs.js` so every scale band from Observable Universe / Cosmic Web down to Planck Scale supports multiple unique, visually reactive interactions (e.g., Supernova, Andromeda Merger, Dark Energy Pulse, Active Transcription, UV Mutation, H-Bond Excitation, Hoyle Resonance, Gluon Confinement Surge, and Vacuum Fluctuation Spike) alongside Earth's existing outbreaks, natural disasters, and street/cell verbs.

## Consequences
- All 12+ scales live in one continuous WebGL/Cesium experience backed by the authoritative Rust simulation—no parallel engine or bridge duplication.
- Existing ADR 0046/0048 pathogen floor invariants (`MICRO_MIN_L = -7.2`, `minLFor`) remain intact for pathogen framing; deep quantum scales activate seamlessly below `L = -7.2`.
- Every new rule module (`deep-scales-rules.js`, updated `scale-verbs-rules.js`) is pure ES module logic unit-tested in Node (`tests/web/deep-scales.test.cjs`).
