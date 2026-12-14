# ws-wasm

WebAssembly boundary for the web front end (ADR 0044). The browser loads
`web/prototype/sim/ws_wasm.wasm`, built by `scripts/build-web-sim.sh` for
`wasm32-unknown-unknown`, with no JavaScript glue: plain numeric exports.

- **Responsibility:** own one `ws_sim::planet::PlanetSimulation` per page and
  translate browser commands (cast an outbreak, a disaster or aid at any
  latitude/longitude, advance days) into planet interventions, then write
  snapshots into flat `f64` / byte buffers the page reads from linear memory.
- **Owned state:** the page's planet simulation, its seed, the snapshot buffer
  and the event-text buffer. Nothing else.
- **Emitted events:** none of its own; it forwards the planet simulation's
  causal events (`PlanetEvent`) as text.
- **Invariants:** commands are coarse (one per player action, one per stepped
  batch of days); no per-entity calls. The same seed and command sequence give
  the same state hash as the native core. A tap anywhere on Earth resolves to
  the nearest modeled city by great-circle distance (the planet tier models 12
  cities today; finer seeding is a follow-up, ADR 0044).
- **Unsafe:** only `#[unsafe(no_mangle)]` on exports; no raw pointer
  dereferences. Pointers handed to JavaScript point into buffers this crate owns.

Snapshot layout (`ws_snapshot`, all `f64`): a header of `HEADER_LEN` values,
then `CITY_STRIDE` values per city, then `CORRIDOR_STRIDE` per corridor. See
`src/lib.rs` for the field order; `web/prototype/sim.js` mirrors it.
