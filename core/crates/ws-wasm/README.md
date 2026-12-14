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
  the nearest of the 3,000 real places by great-circle distance (on open ocean
  the nearest coast or island; ADR 0050).
- **Unsafe:** only `#[unsafe(no_mangle)]` on exports; no raw pointer
  dereferences. Pointers handed to JavaScript point into buffers this crate owns.

Snapshot layout (`ws_snapshot`, all `f64`, ADR 0050): a header of `HEADER_LEN`
(20) values, then `PLACE_STRIDE` (6) per place (people, infected, dead, disaster
days, flags, pathogen; flags: disaster kind in bits 0-2, `FLAG_IMMUNE` 8,
`FLAG_REACHED` 16), then `FLIGHT_STRIDE` (3) per recent air spread (day, from,
to). The static place table (`ws_places` / `ws_places_ptr`,
`PLACE_INFO_STRIDE` 6: lat, lon, metro, country, continent, climate) is read
once; names come from `ws_place_name(id)` (alias `ws_city_name`) and
`ws_country_name(index)`, and `ws_nearest_place(lat, lon)` is the cast lookup.
See `src/lib.rs` for the field order; `web/prototype/sim.js` mirrors it. Saves
are format version 2 (a cast's place is a u16); older saves are refused.

Campaign (ADR 0045): `ws_campaign_start(side)` (1 Order, 2 Disorder),
`ws_campaign_end()`, `ws_campaign_cast(power, lat, lon)` (returns the place id or
a negative error: -1 finished, -2 wrong side, -3 no points, -4 no campaign,
-5 bad power) and `ws_campaign_state()` / `ws_campaign_state_ptr()` (13 `f64`,
all zero when no campaign runs; field order in `src/lib.rs`, mirrored by
`parseCampaign` in `web/prototype/sim.js`). While a campaign runs, `ws_step` and
the sandbox cast exports go through it, so its rules cannot be skipped.

Living streets (#221): the page writes a city's street graph (from
`web/prototype/streets/<id>.json`, built from OpenStreetMap; data
© OpenStreetMap contributors, ODbL) as `i32` values into the buffer
`ws_streets_input(len)` returns: node coordinates in decimetres east/north of the
city centre, then edges (a, b, street index). `ws_streets_load(city, node_vals,
edge_vals, seed, residents)` builds the walker (1 ok, 0 invalid);
`ws_streets_conditions(infected_ppm, dead_ppm, kind, days)` passes in the planet
city's state; `ws_streets_step(ms)` advances it; `ws_streets_snapshot()` /
`ws_streets_snapshot_ptr()` give a flat `f64` buffer: a header of 10 (seconds,
residents, outdoors, moving, sick, dead, fleeing, damage marks, disaster kind,
city), then 10 per resident (id, east m, north m, direction east, direction
north, health 0 well 1 sick 2 dead, activity, from node, to node, t along the
edge), then 4 per damage mark (east, north, radius, kind).
`ws_streets_resident(id)` / `ws_streets_text_ptr()` give one resident's card as
UTF-8, and `ws_streets_hash_lo/hi()` the street state hash. `sim.streets` and
`parseStreetSnapshot` in `web/prototype/sim.js` mirror the layout.

Micro scales (ADR 0046, #227): `ws_micro_open(resident, seed, health, infected_ppm,
city)` opens the micro sim for one street resident (health 0 well, 1 sick, 2
dead; `city` is the planet city id), `ws_micro_conditions(health, infected_ppm,
city)` sends changes, `ws_micro_step(ms)` advances it and `ws_micro_close()` ends
it. Aid days come from the planet's own `aid_stabilized` events, never from the
page. `ws_micro_snapshot()` / `ws_micro_snapshot_ptr()` give a flat `f64`
buffer: a header of 10 (resident, health, live, bound and neutralising virions,
antibodies, Aid days left, target virions, elapsed seconds, neutralised so far),
then 5 per virion (x, y, z in µm, state 0 free 1 bound 2 neutralised, fade),
then 4 per antibody (x, y, z, hunting). `ws_micro_hash_lo/hi()` give the state
hash. `sim.micro` and `parseMicroSnapshot` in `web/prototype/sim.js` mirror the
layout.
