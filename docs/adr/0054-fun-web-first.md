# ADR 0054 — Fun-first web version before more graphics

- Status: Accepted
- Date: 2026-12-28

## Context

On 2026-12-27, Noah rated the iPhone Godot build 1/10 (`"Interface sucks, zoom sucks, ... only 1 world interaction, ... no web build, no search function, not fun"`) and approved `"Yes, fun first"` — building a fun web version that opens directly from a link before spending more effort on 3D graphics. This reverses ADR 0053's freeze on `web/prototype/` (while keeping the Godot slice paused/held in PRs #321 and #326).

## Decision

- **`web/prototype/` is the fun-first web front end.** It opens immediately from a link, already has place search, 5 canonical depth scales (ADR 0052), and 150+ Node tests, and avoids a heavy Godot WASM download.
- **Fun-first bar (before showing Noah):**
  1. **Clear win/loss crisis goal:** e.g. contain the outbreak before 50% of cities fall, or cure 3 regions.
  2. **Multiple world actions with visible effects:** distinct interventions (`quarantine`, `vaccine_airlift`, `field_hospital`, `public_alert`) with cooldowns and immediate, readable impact on spread, recovery, and public trust.
  3. **One-tap scale jumps & place search:** jump directly between Planet, Region, City, Street, and Cell/Body without getting lost in zoom.
  4. **Fresh-reviewer gate:** a fresh reviewer must score fun and ease of use **7/10 or higher** before sending the link to Noah.

## Consequences

- ADR 0053's `"web/prototype/ is frozen"` rule is superseded.
- No new 3D graphics or Godot slice work is merged until the fun-first web loop is wired and clears the 7/10 fun/ease gate.
- `core/` remains the authoritative simulation; `web/prototype/fun-goals.js` provides pure, DOM-free goal, action, and scale-jump rules tested under `tests/web/`.
