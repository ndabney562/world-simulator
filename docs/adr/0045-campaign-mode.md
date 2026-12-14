# ADR 0045: Campaign mode (Order and Disorder goals on the planet simulation)

- Status: Accepted
- Date: 2026-12-13
- Decided by: Claude under the [standing delegation](../process/human-approval-gates.md#standing-delegation-2026-10-29); "order/disorder goals (win/lose conditions on the planet sim)" is the next step Noah's goal issue lists
- Issue: #122 (a playable god simulator with a fun interface)

## Context
The web prototype (ADR 0044) lets the player cast outbreaks, disasters and aid anywhere on Earth for free, forever. That is a sandbox, not a game: no goal, no cost and no ending. Plague Inc style play needs a side to pick, a budget that forces choices, a world that pushes back, and a clear win or loss.

## Options considered
1. Rules in the page (JavaScript): fastest, but the page would hold game state the Rust core cannot replay or test, against the "Rust owns state" guardrail.
2. Rules in `ws-sim` as a layer over `PlanetSimulation`, exposed through `ws-wasm`: deterministic, tested natively, and the page only reads a flat state array.
3. Fold the rules into `PlanetSimulation` itself: couples the planet model to one game mode and changes its state hash for sandbox play.

## Decision
Option 2.
- **`ws_sim::campaign::Campaign`** reads and commands a `PlanetSimulation` passed in; it owns no planet state. Sides: **Order** (hold civilization together for 365 days; the world strikes on a seeded schedule of outbreaks and disasters from day 6, every 25 to 45 days, twice as often after day 180; the player answers with Aid) and **Disorder** (bring civilization to collapse; the player casts outbreaks and disasters; responders treat the worst-hit city every 45 days; a cure rises by 2 permille a day plus 1 per infected city; the run is lost on a full cure, on 45 clean days after the first cast, or at day 730).
- **Points:** 5 at the start, +1 every 12 days, at most 9. Outbreak costs 3, Disaster 2, Aid 2. A power the side cannot use, or cannot afford, is refused (`CastError`).
- **Events:** `world_strikes`, `responders_deployed`, `cure_deployed`, `campaign_won`, `campaign_lost`, written into the planet event log with city names, so the page's feed and replay read them like every other event.
- **Boundary (`ws-wasm`):** `ws_campaign_start(side)`, `ws_campaign_end()`, `ws_campaign_cast(power, lat, lon)` (city id, or a negative error) and `ws_campaign_state()` into a flat 13-value `f64` buffer (side, outcome, points, max points, days to next point, cure permille, day limit, days played, next hazard day, days to eradication, the three costs). While a campaign runs, `ws_step` goes through `Campaign::step_days`, and the sandbox cast exports route through the campaign so its rules cannot be skipped.
- **Page:** `web/prototype/goals.js` (DOM) and `goals-rules.js` (pure text and states) add a side picker, point pips, a cure meter or day counter, the next-strike countdown, cost badges on the power buttons and a win/lose sheet with replay. "Just explore" keeps the old free sandbox. `?side=order|disorder|explore` skips the picker.
- **Determinism:** hazards and their targets come from a counter-based hash of the seed and day; no wall clock.

## Consequences
- Easier: the prototype is a game with a start and an end; balance numbers live in one Rust file with tests; the page stays a reader.
- Harder: balance is a first guess (365 and 730 days, costs, refill) and will need play-testing; campaigns are not saved yet (web saves are a follow-up).
