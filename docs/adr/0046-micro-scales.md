# ADR 0046: Micro scales (person, cell and virus below the street)

- Status: Accepted
- Date: 2026-12-14
- Decided by: Claude under the [standing delegation](../process/human-approval-gates.md#standing-delegation-2026-10-29); Noah asked for the zoom to go from a street resident into a person, a cell and a virus
- Issue: #227

## Context
The web prototype (ADR 0044) zooms from galaxies down to living streets (#221), where residents walk a real street graph. Below one resident the zoom stopped. ADR 0043 already says how many virions a city's outbreak shows (`clamp(4 + round(32·sqrt(clamp01(p·20))), 4, 36)`), but nothing drew them, and nothing tied what a single person carries to the street and planet state above them. The guardrail from ADR 0044 holds: Rust owns state, the page draws.

## Options considered
1. Draw the micro scales in the page with made-up numbers: quick, but the virus view would not follow the sim and could not be tested or replayed.
2. A small deterministic Rust sim for one host cell, `ws_sim::micro::MicroSimulation`, fed by the street and planet and exposed through `ws-wasm`; the page draws its snapshot in three.js.
3. Push cells and virions into the street or planet sims: far more state than one on-screen person needs, and it would change their state hashes.

## Decision
Option 2.
- **Person mode.** Zooming in on the streets picks the selected resident, or the one nearest the middle of the screen (`pickResident` in `web/prototype/micro-rules.js`). The Cesium camera follows that resident (range 5 m to start, 60 m ends the follow), drawn as a walking 3D figure (`web/prototype/person-figure.js`). The layout frames the figure on iPhone and desktop. Residents near the camera are 3D figures too, rendering LOD only (2026-12-14): the nearest within 45 m as full figures like the followed person, the next within 140 m as simple four-part ones, everyone further as the street's icon, tinted with their shirt or status colour in look B's (Arcade) palette. A phone draws at most 8 full and 16 simple figures, a desktop 16 and 32 (`figureTiers` and `crowdBudget` in `micro-rules.js`); figures are pooled and reused, never rebuilt per frame. Women and men look different (2026-12-14): women have long hair, a flared dress and narrower shoulders, men short hair, broad shoulders and trousers, on every tier including the far icons. A resident's sex is the street sim's (Rust): every city's given names alternate men's and women's names, so `names::is_female` follows from the name, and the resident card carries it as its last field. Shirts are mixed (2026-12-14): each resident starts from a hash of their id (`shirtOf`), and figures standing within 4 m of each other never share a colour: the nearer keeps theirs, the further changes once and keeps the new one (`mixShirts`).
- **Micro view.** Past 2.2 m (back out at 3.2 m) a three.js view takes over, sharing the space view's renderer as the space hand-off does. It dives through the skin into tissue, one cell (20 µm) and one virion (120 nm) at real size, down to 60 nm across (`MICRO_MIN_L = -7.2`). Tiny things keep a minimum on-screen size so they stay visible. Units are micrometres, the same as the Rust sim's.
- **`ws_sim::micro::MicroSimulation`** holds the virions and antibodies around one host cell. Its conditions are the host's health (from the street sim), the city's infected share (parts per million) and the days of Aid left. A healthy host carries 4 to 8 free virions (more as the city gets sicker). A sick host carries 20 to 36 by the ADR 0043 rule, and they bind to the cell. A dead host's virions turn grey and stop. When the body holds more than it should, it raises 6 antibodies of its own.
- **Aid.** When the planet records `aid_stabilized` for the host's city, Aid acts for 20 days: up to 24 antibodies swarm, and each virion within 0.4 µm of one is neutralised (it fades over 2 s). This lowers the target until only a healthy host's few virions are left. The page never says Aid has arrived; `ws-wasm` reads the days left from the planet's own event log.
- **Determinism.** Integer time in 100 ms substeps, counter-based draws keyed by the seed and resident, and only `+ - * /` and `sqrt` on floats, so the same seed and commands give the same `state_hash` natively and in WebAssembly (the method of `ws_sim::streets`).
- **Boundary.** `ws_micro_open`, `ws_micro_conditions`, `ws_micro_step`, `ws_micro_close`, `ws_micro_snapshot` / `ws_micro_snapshot_ptr` (a flat `f64` buffer) and `ws_micro_hash_lo/hi`. `sim.micro` and `parseMicroSnapshot` in `web/prototype/sim.js` mirror the layout.

## Consequences
- Easier: the zoom runs unbroken from galaxies to one virus; what a person carries follows their health, their city's outbreak and Aid; the rules are tested natively (`cargo test`), in Node (`tests/web/micro-*.test.cjs`) and end to end (the `microScales` part of `tests/web/prototype-e2e.mjs`, desktop and iPhone).
- Harder: one host cell only; tissue and skin are drawn, not simulated. Other pathogens and the micro view of a place without living streets were follow-ups, done in [ADR 0048](0048-pathogens-and-micro-everywhere.md).
