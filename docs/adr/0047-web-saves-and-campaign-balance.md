# ADR 0047: Web saves (command log replay) and campaign balance guard

- Status: Accepted
- Date: 2026-12-14
- Decided by: Claude under the [standing delegation](../process/human-approval-gates.md#standing-delegation-2026-10-29); Noah chose "campaign balance play-testing and saves" and "web saves" as the follow-ups ADR 0044 and 0045 name
- Issue: #122 (a playable god simulator with a fun interface)

## Context
ADR 0044 left saves for later and ADR 0045 called its balance "a first guess". A reload lost the whole run, and nothing guarded the numbers: the one balance test used six seeds and one scripted player per side, and a sensible player won every game on both sides within about 80 days.

## Options considered
1. Reuse `ws-persist`: it is the SQLite save of the Vertical Slice (ADR 0036) and does not fit a browser buffer or the planet sim.
2. Serialize every planet and campaign field: big, and each new field is another place for a save to drift from the rules.
3. Save the seed and the command log and replay it on load: tiny, always consistent with the rules in the same build, and the state hash proves the replay landed.

## Decision
Option 3.
- **Format** (`ws-wasm/src/save.rs`): magic `WSV1`, format version, seed, day, state hash, a campaign fingerprint, then ops (`Step` with consecutive steps merged, `Start`, `End`, `Cast`). A long session is a few hundred bytes. Refused casts are not recorded.
- **Load** first checks that the steps add up to the recorded day (at most 100,000 days, so a forged save cannot run long), replays the ops on a fresh `Session` and accepts the result only when day, state hash and campaign fingerprint equal the recorded ones; otherwise nothing changes and the page gets `format` (-1), `version` (-2) or `mismatch` (-3). Any change to the planet or campaign rules therefore refuses older saves safely; bump `FORMAT_VERSION` when a change should say so explicitly.
- **Boundary:** `ws_save` / `ws_save_ptr`, `ws_load_input(len)` / `ws_load`. `sim.save()` returns the bytes, `sim.load(bytes)` returns `{ok}` or `{error}`.
- **Page:** `save-rules.js` (pure: base64 envelope in `localStorage` key `worldsim.save` with the Continue text, autosave policy) and `save.js` (glue). Autosave every 5 game days, 2 s after a cast or strike, and on page hide. A finished run, a collapsed free-play world, or a world nobody has touched, is not kept. Continue appears on the side picker and the welcome sheet; an explicit `?side=` starts fresh. A save the page or the simulation cannot read is removed with the message "older version ... Starting fresh".
- **Not saved:** the street walkers and the micro view restart from their deterministic start when the page reloads, and the patient-zero markers of earlier casts are not redrawn. The planet, the campaign (points, cure, strike clock) and the event log are exact.
- **Balance:** `ws-sim/tests/campaign_balance.rs` plays both sides over 40 seeds with idle, greedy and sensible scripted players (acting every third day) and guards the win rates and game length; `-- --ignored --nocapture` prints the table. The tuned numbers are in `ws_sim::campaign` (hazards every 18 to 34 days from day 6 and twice as often after day 180 for Order; responders first visit at day 37 and then come sooner, cure 2 permille a day plus 1 per two infected cities for Disorder).

## Consequences
- Easier: reloading no longer loses a run; balance changes are visible as a table and cannot silently make a side trivial.
- Harder: a rules change makes older saves unloadable (by design); replay cost grows with the number of casts, not with days.
