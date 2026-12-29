# World Simulator — Fun-First Crisis Loop & Slice 1a Biome Flyer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clear ADR 0054's fun-first crisis-loop gate inside `web/prototype/` (Part 1 / PR #1), then ship Slice 1a — the calibrated #5 Biome Flyer Challenge backed by a deterministic Rust `ws-exo` crate in `ws-wasm` (Part 2 / PR #2).

**Architecture:** Part 1 adds a pure DOM-free controller (`web/prototype/fun-crisis-controller.js`) wrapping `fun-goals.js`, then wires the 4 crisis actions, outcome/retry banner, and prominent 1-tap scale jump + place search controls into `hud.js`, `hud.css`, `app.js`, and `index.html`. Part 2 adds `core/crates/ws-exo` (`evaluate_flyer`), exports a 6-double linear-memory snapshot (`ws_exo_eval` / `ws_exo_ptr`) through `ws-wasm`, and mounts a compact, interactive Three.js Flyer Challenge panel (`biome-flyer-rules.js`, `biome-flyer.js`, `biome-flyer.css`) reachable in one tap from the HUD.

**Tech Stack:** Vanilla ES Modules (`web/prototype/`), Three.js `0.170.0`, CesiumJS `1.148.1` (existing shell), Rust Edition 2024 (`1.97`, `wasm32-unknown-unknown` `cdylib`), Node built-in test runner (`node --test`), Python `check_docs.py` + `unittest`, Playwright.

**Spec:** [`docs/superpowers/specs/2026-12-29-web-stem-sandbox-design.md`](../specs/2026-12-29-web-stem-sandbox-design.md) and [`docs/adr/0054-fun-web-first.md`](../../adr/0054-fun-web-first.md)

## Global Constraints

- Follow accepted **ADR 0054** (`web/prototype/` is the front end; keep place search and one-tap scale jumps prominent; do not merge Godot PRs #321/#326 or new 3D graphics work before the 7/10 gate clears).
- Rust workspace guardrails (`core/Cargo.toml`): Edition 2024, `unsafe_code = "deny"` in simulation crates (`ws-exo` must have zero `unsafe`), `missing_docs = "warn"` (`clippy --locked --all-targets -- -D warnings` must pass), `disallowed_methods = "deny"` (no wall-clock reads), `overflow-checks = true`.
- Full test suite must pass before any PR merge (`PROJECT.md`): `python3 scripts/check_docs.py`, `python3 -m unittest discover -s scripts -p 'test_*.py'`, `node --test tests/web/*.test.cjs`, `cd core && cargo test --locked && cargo clippy --locked --all-targets -- -D warnings && cargo fmt --check`, and Playwright e2e.
- Delivery & outage contract: ship on existing `gh-pages` (`https://ndabney562.github.io/world-simulator/`); both activities must play cleanly after page load with external data providers blocked.
- Fresh-reviewer gate: before sending a link to Noah, a fresh reviewer completes and retries the opening goal unprompted and scores **Fun ≥ 7/10** and **Ease ≥ 7/10** separately across phone (`402×874`) and desktop (`1280×800`) viewports with zero console errors or HUD overlaps.
- Ship Part 1 (Tasks 1–2) and Part 2 (Tasks 3–5) as **two separate feature branches & PRs**; Part 2 starts only after Part 1 clears its fresh-reviewer 7/10 gate.

## Review Focus

1. **Rapid double-tap or post-game action clicks:** Clicking a crisis action twice in one tick or after win/loss must not double-apply deltas or mutate a finished state until **Retry** is tapped (pinned in Task 1).
2. **Scale-jump interruption & modal cleanup:** Tapping any of the 5 one-tap scale chips while the search bar or switcher popover is open must close open popovers and jump cleanly to the target layer/`L` with no stuck HUD overlays (pinned in Task 1 & Task 2).
3. **Hostile/non-finite WASM inputs (`NaN`, `Infinity`, `0`, negatives):** Passing invalid floats across `ws_exo_eval(g, rho)` must clamp or fall back deterministically to finite bounds with zero panics or `NaN` propagation (pinned in Task 3 & Task 4).
4. **Rapid slider drags across `AIRBORNE ↔ GROUNDED` + Retry reset:** Dragging Gravity or Air Density rapidly across stall/power boundaries must update the verdict deterministically, and tapping **Retry** must always restore the exact power-failure starting state (`g = 2.0`, `rho_air = 1.225`) (pinned in Task 5).
5. **Post-load external provider outage:** Blocking external data API requests after initial page load must leave both the Crisis Loop and Biome Flyer 100% playable with zero uncaught errors (pinned in Task 2 & Task 5).

---

## Part 1 — Phase 0: ADR 0054 Fun-First Crisis Loop (PR #1)

### Task 1: Pure Crisis Loop & Scale-Jump Controller

**Files:**
- Create: `web/prototype/fun-crisis-controller.js`
- Test: `tests/web/fun-crisis-controller.test.cjs`

**Interfaces:**
- Consumes: `SCALE_JUMP_TARGETS`, `WORLD_ACTIONS`, `createCrisisState`, `canTriggerAction`, `applyWorldAction`, `stepCrisisTick`, `resolveScaleJump` from `web/prototype/fun-goals.js`.
- Produces: `export function createCrisisController({ totalCities, targetCuredRegions, onJump, onRender } = {})` returning `{ getState, triggerAction(actionId), tick(overrides), retry(), jumpTo(scaleKey), viewModel() }` where `viewModel()` returns `{ status, tick, infectedCities, lossThreshold, curedRegions, targetCuredRegions, spreadRate, recoveryRate, trust, lastEffect, actions: [{ id, label, summary, ready, cooldown }], scales: [{ id, label, depthLayer, targetL }] }`.

- [ ] **Step 1: Write the failing unit tests in `tests/web/fun-crisis-controller.test.cjs`**

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const urlOf = rel => pathToFileURL(path.resolve(__dirname, '../../', rel)).href;

test('crisis controller handles double-tap cooldown, win/loss lock, retry, and scale jumps', async () => {
  const { createCrisisController } = await import(urlOf('web/prototype/fun-crisis-controller.js'));
  const jumps = [];
  let renders = 0;
  const ctrl = createCrisisController({
    totalCities: 12,
    targetCuredRegions: 3,
    onJump: target => jumps.push(target),
    onRender: () => { renders += 1; },
  });

  // Action applies once; immediate double-tap is rejected with zero extra mutation
  const first = ctrl.triggerAction('quarantine');
  assert.equal(first.applied, true);
  const spreadAfterFirst = ctrl.getState().spreadRate;
  const second = ctrl.triggerAction('quarantine');
  assert.equal(second.applied, false);
  assert.equal(ctrl.getState().spreadRate, spreadAfterFirst);

  // Reach win state and verify post-game action click is ignored until retry
  ctrl.tick({ infectedDelta: 0, curedDelta: 3 });
  assert.equal(ctrl.viewModel().status, 'won');
  assert.equal(ctrl.triggerAction('public_alert').applied, false);

  // Retry resets to fresh active state
  ctrl.retry();
  assert.equal(ctrl.viewModel().status, 'active');
  assert.equal(ctrl.viewModel().curedRegions, 0);
  assert.equal(ctrl.viewModel().infectedCities, 1);

  // Valid scale jump calls onJump; unknown key returns null without calling onJump
  const jumped = ctrl.jumpTo('street');
  assert.equal(jumped.depthLayer, 'earth');
  assert.equal(jumped.targetL, 1.4);
  assert.equal(jumps.length, 1);
  assert.equal(ctrl.jumpTo('nonexistent'), null);
  assert.ok(renders >= 3);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/web/fun-crisis-controller.test.cjs`
Expected: FAIL (`ERR_MODULE_NOT_FOUND` for `fun-crisis-controller.js`)

- [ ] **Step 3: Implement `createCrisisController` in `web/prototype/fun-crisis-controller.js`**

Pure ES module with zero DOM access; wrap `fun-goals.js` functions, invoke `onRender(viewModel())` on every state mutation (`triggerAction` when applied, `tick` while active, `retry`), expose `lossThreshold = Math.ceil(state.totalCities * 0.5)`, and map `WORLD_ACTIONS` + `SCALE_JUMP_TARGETS` in deterministic display order (`quarantine`, `vaccine_airlift`, `field_hospital`, `public_alert` and `planet`, `region`, `city`, `street`, `cell`).

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/web/fun-crisis-controller.test.cjs tests/web/fun-goals.test.cjs`
Expected: PASS (all tests green)

- [ ] **Step 5: Commit**

```bash
git add web/prototype/fun-crisis-controller.js tests/web/fun-crisis-controller.test.cjs
git commit -m "feat(web): add pure fun-crisis controller wrapping ADR 0054 rules"
```

---

### Task 2: Wire Crisis HUD, Prominent Scale Jumps, Place Search & Fresh 7/10 Gate

**Files:**
- Modify: `web/prototype/index.html`
- Modify: `web/prototype/hud.js`
- Modify: `web/prototype/hud.css`
- Modify: `web/prototype/app.js`
- Create: `tests/web/fun-goals-e2e.mjs`

**Interfaces:**
- Consumes: `createCrisisController` (`web/prototype/fun-crisis-controller.js`), `enterLayer` & `flyToL` (`web/prototype/app.js`), `worldSim` bridge (`globalThis.worldSim`).
- Produces: Live DOM elements `#fun-crisis-card` (goal meter `Cured X/3 · Infected Y/6`, 4 action buttons `[data-fun-action="<id>"]` with cooldown badges, live effect delta toast, `#fun-crisis-outcome` banner + `#fun-crisis-retry`), persistent 1-tap scale strip `#fun-scale-bar` (`[data-fun-scale="<key>"]` closing any open search/popover before jumping), and visible top place-search trigger `#search-open`.

- [ ] **Step 1: Write the failing Playwright e2e test in `tests/web/fun-goals-e2e.mjs`**

Verify on both phone (`402×874`) and desktop (`1280×800`) viewports (with external non-CDN API routes aborted to prove post-load outage resilience):
- `#fun-crisis-card`, all 4 `[data-fun-action]` buttons, all 5 `[data-fun-scale]` chips, and `#search-open` are visible with zero bounding-box overlap and zero `pageerror`s.
- Clicking `[data-fun-action="quarantine"]` disables it with cooldown badge `4`, updates the visible effect line, and double-clicking does not alter stats.
- Clicking `[data-fun-scale="cell"]` then `[data-fun-scale="planet"]` dismisses any open popover and changes `worldSim.L()` cleanly.
- Triggering win or loss via `worldSim.funCrisis` shows `#fun-crisis-outcome` and clicking `#fun-crisis-retry` restores active status (`curedRegions === 0`, `infectedCities === 1`).

- [ ] **Step 2: Run e2e test to verify it fails**

Run: `NODE_PATH=$(npm root -g) node tests/web/fun-goals-e2e.mjs`
Expected: FAIL (`#fun-crisis-card` not found)

- [ ] **Step 3: Wire `fun-crisis-controller.js` into `web/prototype/index.html`, `hud.js`, `hud.css`, and `app.js`**

- In `app.js`: instantiate `createCrisisController` on `worldSim.funCrisis`, bind `onJump` to `enterLayer(t.depthLayer, { instant: false })` + `flyToL(t.targetL)`, and advance `funCrisis.tick()` once per simulated world day while crisis is active (plus map each crisis action to its visible feedback burst in `fx.js` / `plague`).
- In `hud.js` & `hud.css`: mount compact phone-safe `#fun-crisis-card` (avoiding `#toast` and bottom dock collisions via CSS safe-area spacing), render live cooldown badges and outcome + `#fun-crisis-retry` button, keep `#fun-scale-bar` (5 one-tap pills) and `#search-open` prominent, and close `#search-quick` / `#scale-pop` whenever any scale chip is tapped.

- [ ] **Step 4: Run full test suite + Playwright e2e + fresh-reviewer 7/10 gate**

Run:
```bash
python3 scripts/check_docs.py && \
python3 -m unittest discover -s scripts -p 'test_*.py' && \
node --test tests/web/*.test.cjs && \
NODE_PATH=$(npm root -g) node tests/web/fun-goals-e2e.mjs && \
NODE_PATH=$(npm root -g) node tests/web/prototype-e2e.mjs
```
Expected: All suites PASS (`0` errors, `0` HUD overlaps). Capture phone (`402×874`) and desktop (`1280×800`) screenshots and run a fresh-context reviewer to complete and retry the crisis goal unprompted and score **Fun ≥ 7/10** and **Ease ≥ 7/10** separately.

- [ ] **Step 5: Commit, PR #1, Codex review, and merge before starting Part 2**

```bash
git add web/prototype/index.html web/prototype/hud.js web/prototype/hud.css web/prototype/app.js tests/web/fun-goals-e2e.mjs
git commit -m "feat(web): wire ADR 0054 crisis goals, 4 world actions, and 1-tap scale bar"
```
Run `scripts/codex-review.sh --pr <n>`, merge PR #1 when green, and publish to `gh-pages` only after the fresh reviewer scores Fun & Ease ≥ 7/10.

---

## Part 2 — Slice 1a: #5 Biome Flyer Challenge (PR #2, Starts After Part 1 Clears 7/10)

### Task 3: Deterministic Rust Crate `core/crates/ws-exo`

**Files:**
- Modify: `core/Cargo.toml`
- Create: `core/crates/ws-exo/Cargo.toml`
- Create: `core/crates/ws-exo/src/lib.rs`

**Interfaces:**
- Consumes: Workspace lints (`unsafe_code = "deny"`, `missing_docs = "warn"`, `disallowed_methods = "deny"`).
- Produces:
  - `pub const G_MIN: f64 = 0.10; pub const G_MAX: f64 = 3.50;`
  - `pub const RHO_MIN: f64 = 0.05; pub const RHO_MAX: f64 = 5.00;`
  - `pub const START_G_EARTH: f64 = 2.0; pub const START_RHO_AIR: f64 = 1.225;`
  - `#[derive(Debug, Clone, Copy, PartialEq, Eq)] pub enum FlyerVerdict { Airborne = 0, PowerExceeded = 1, StallExceeded = 2, BothExceeded = 3 }`
  - `#[derive(Debug, Clone, Copy, PartialEq)] pub struct FlyerSpec { pub mass_kg: f64, pub wing_area_m2: f64, pub cl_max: f64, pub max_speed_ms: f64, pub max_power_w: f64, pub earth_ref_power_w: f64 }` (default `REFERENCE_FLYER`: `2.0 kg`, `0.40 m²`, `1.4`, `12.0 m/s`, `30.0 W`, `20.0 W` at `1.0g / 1.225 kg/m³`)
  - `#[derive(Debug, Clone, Copy, PartialEq)] pub struct FlyerOutcome { pub verdict: FlyerVerdict, pub v_min_ms: f64, pub p_req_w: f64, pub wing_loading_nm2: f64, pub g_clamped: f64, pub rho_clamped: f64 }`
  - `pub fn evaluate_flyer(spec: FlyerSpec, g_earth: f64, rho_air: f64) -> FlyerOutcome`

- [ ] **Step 1: Add `crates/ws-exo` to `core/Cargo.toml`, create `Cargo.toml` and failing tests in `core/crates/ws-exo/src/lib.rs`**

Pin these exact unit tests (with doc comments on all `pub` items for `missing_docs`):
```rust
#[test]
fn earth_baseline_is_airborne_with_exact_power() {
    let out = evaluate_flyer(REFERENCE_FLYER, 1.0, 1.225);
    assert_eq!(out.verdict, FlyerVerdict::Airborne);
    assert!((out.p_req_w - 20.0).abs() < 1e-9);
    assert!((out.v_min_ms - 7.5618).abs() < 1e-3);
}

#[test]
fn high_gravity_start_fails_power_cap() {
    let out = evaluate_flyer(REFERENCE_FLYER, START_G_EARTH, START_RHO_AIR);
    assert_eq!(out.verdict, FlyerVerdict::PowerExceeded);
    assert!(out.v_min_ms <= 12.0);
    assert!((out.p_req_w - 56.5685).abs() < 1e-3);
}

#[test]
fn thin_air_stalls() {
    let out = evaluate_flyer(REFERENCE_FLYER, 0.3, 0.05);
    assert_eq!(out.verdict, FlyerVerdict::StallExceeded);
    assert!(out.v_min_ms > 12.0);
}

#[test]
fn non_finite_and_out_of_range_inputs_clamp_cleanly() {
    for (g, rho) in [(f64::NAN, 1.225), (1.0, f64::INFINITY), (-5.0, 0.0), (99.0, 99.0)] {
        let out = evaluate_flyer(REFERENCE_FLYER, g, rho);
        assert!(out.v_min_ms.is_finite() && out.p_req_w.is_finite() && out.wing_loading_nm2.is_finite());
        assert!((G_MIN..=G_MAX).contains(&out.g_clamped));
        assert!((RHO_MIN..=RHO_MAX).contains(&out.rho_clamped));
    }
}
```

- [ ] **Step 2: Run cargo test to verify it fails**

Run: `cd core && cargo test -p ws-exo`
Expected: FAIL (`unimplemented!()` in `evaluate_flyer`)

- [ ] **Step 3: Implement `evaluate_flyer` in `core/crates/ws-exo/src/lib.rs`**

Sanitize non-finite `g_earth`/`rho_air` to `(START_G_EARTH, START_RHO_AIR)` before clamping to `[G_MIN, G_MAX]` and `[RHO_MIN, RHO_MAX]`. Use `G0 = 9.80665`, `RHO0 = 1.225`, compute `weight_n = spec.mass_kg * g_clamped * G0`, `wing_loading_nm2 = weight_n / spec.wing_area_m2`, `v_min_ms = (2.0 * weight_n / (rho_clamped * spec.wing_area_m2 * spec.cl_max)).sqrt()`, and `p_req_w = spec.earth_ref_power_w * g_clamped.powf(1.5) * (RHO0 / rho_clamped).sqrt()`.

- [ ] **Step 4: Run Rust tests, clippy, and fmt**

Run: `cd core && cargo test --locked && cargo clippy --locked --all-targets -- -D warnings && cargo fmt --check`
Expected: PASS (zero warnings)

- [ ] **Step 5: Commit**

```bash
git add core/Cargo.toml core/Cargo.lock core/crates/ws-exo
git commit -m "feat(core): add deterministic ws-exo crate for calibrated Biome Flyer"
```

---

### Task 4: Export `ws-exo` Through `ws-wasm` and `web/prototype/sim.js`

**Files:**
- Modify: `core/crates/ws-wasm/Cargo.toml`
- Modify: `core/crates/ws-wasm/src/lib.rs`
- Rebuild: `web/prototype/sim/ws_wasm.wasm`
- Modify: `web/prototype/sim.js`
- Create: `tests/web/exo-wasm.test.cjs`

**Interfaces:**
- Consumes: `ws_exo::{evaluate_flyer, REFERENCE_FLYER}` (`core/crates/ws-exo`).
- Produces:
  - Rust WASM exports: `ws_exo_eval(g_earth: f64, rho_air: f64) -> u32` (writes 6 `f64` values `[verdict_tag, v_min_ms, p_req_w, wing_loading_nm2, g_clamped, rho_clamped]`, returns `6`) and `ws_exo_ptr() -> *const f64`.
  - JS exports in `web/prototype/sim.js`: `EXO_LEN = 6`, `EXO_VERDICTS = ['airborne', 'power_exceeded', 'stall_exceeded', 'both_exceeded']`, `parseExoSnapshot(a)`, and `sim.exo.eval(gEarth, rhoAir)` returning `{ verdict, airborne, vMinMs, pReqW, wingLoadingNm2, gClamped, rhoClamped }`.

- [ ] **Step 1: Write the failing Node WASM test in `tests/web/exo-wasm.test.cjs`**

Load `web/prototype/sim/ws_wasm.wasm` via `loadSim(bytes)` and assert:
- `sim.exo.eval(1.0, 1.225)` returns `{ airborne: true, verdict: 'airborne' }` with `pReqW ≈ 20.0`.
- `sim.exo.eval(2.0, 1.225)` returns `{ airborne: false, verdict: 'power_exceeded' }`.
- `sim.exo.eval(0.3, 0.05)` returns `{ airborne: false, verdict: 'stall_exceeded' }`.
- `sim.exo.eval(NaN, -1)` returns finite clamped values without throwing.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/web/exo-wasm.test.cjs`
Expected: FAIL (`sim.exo` undefined)

- [ ] **Step 3: Wire `ws-exo` into `ws-wasm`, add `wasm32-unknown-unknown` target if absent, rebuild `ws_wasm.wasm`, and wire `sim.js`**

Run:
```bash
rustup target add wasm32-unknown-unknown && \
cd core && cargo build --locked --release --target wasm32-unknown-unknown -p ws-wasm && \
cp target/wasm32-unknown-unknown/release/ws_wasm.wasm ../web/prototype/sim/ws_wasm.wasm
```
Add `exo_buf: [f64; 6]` on `Session`, implement `ws_exo_eval`/`ws_exo_ptr`, and add `parseExoSnapshot` + `exo: { eval }` to `web/prototype/sim.js`.

- [ ] **Step 4: Run Rust + Node WASM tests**

Run: `cd core && cargo test --locked && cargo clippy --locked --all-targets -- -D warnings && cd .. && node --test tests/web/exo-wasm.test.cjs tests/web/planet-wasm.test.cjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add core/Cargo.lock core/crates/ws-wasm web/prototype/sim/ws_wasm.wasm web/prototype/sim.js tests/web/exo-wasm.test.cjs
git commit -m "feat(wasm): expose ws_exo_eval Biome Flyer solver in ws-wasm and sim.js"
```

---

### Task 5: Biome Flyer Challenge UI, Three.js Visual Stage & Fresh 7/10 Gate

**Files:**
- Create: `web/prototype/biome-flyer-rules.js`
- Create: `web/prototype/biome-flyer.js`
- Create: `web/prototype/biome-flyer.css`
- Modify: `web/prototype/index.html`
- Modify: `web/prototype/hud.js`
- Modify: `web/prototype/app.js`
- Create: `tests/web/biome-flyer.test.cjs`
- Create: `tests/web/biome-flyer-e2e.mjs`

**Interfaces:**
- Consumes: `sim.exo.eval(g, rho)` (`web/prototype/sim.js`), shared Three.js canvas/renderer (`web/prototype/app.js`).
- Produces:
  - `web/prototype/biome-flyer-rules.js`: `FLYER_FIXTURE` (`{ version: '1.0', provenance: 'Hypothetical 2 kg Flyer (fixed O2 21%)', startG: 2.0, startRho: 1.225, maxSpeedMs: 12.0, maxPowerW: 30.0 }`), `createFlyerChallengeState()`, `applyFlyerInputs(state, g, rho, evalFn)`, `retryFlyerChallenge(evalFn)`.
  - `web/prototype/biome-flyer.js`: `initBiomeFlyer({ container, evalFlyer, onClose })` mounting `#biome-flyer-panel` (Gravity slider `#flyer-g`, Air Density slider `#flyer-rho`, live verdict pill `#flyer-verdict`, Stall Speed & Power `/ 30 W` meters, provenance badge, animated 3D/canvas winged flyer that visibly launches when `airborne` and drops/stalls when grounded, and `#flyer-retry` restoring `(2.0g, 1.225 kg/m³)`).
  - One-tap `Biome` jump pill (`[data-fun-scale="biome"]`) in `#fun-scale-bar`.

- [ ] **Step 1: Write failing logic + Playwright e2e tests (`tests/web/biome-flyer.test.cjs` and `tests/web/biome-flyer-e2e.mjs`)**

- Unit test (`biome-flyer.test.cjs`): starts in `power_exceeded` at `(2.0, 1.225)`, transitions cleanly to `airborne` at `(1.0, 1.225)`, transitions to `stall_exceeded` at `(0.3, 0.05)`, and `retryFlyerChallenge` always restores `g = 2.0, rho = 1.225, verdict = 'power_exceeded'`.
- E2E test (`biome-flyer-e2e.mjs`): aborts all non-CDN API calls after load, clicks `[data-fun-scale="biome"]`, verifies `#biome-flyer-panel` opens with zero overlap on phone (`402×874`) and desktop (`1280×800`), drags `#flyer-g` down to `1.0` → `#flyer-verdict` reads `AIRBORNE`, clicks `#flyer-retry` → `#flyer-g` resets to `2.0` and `#flyer-verdict` reads `GROUNDED (Power Exceeded)`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/web/biome-flyer.test.cjs`
Expected: FAIL (`ERR_MODULE_NOT_FOUND`)

- [ ] **Step 3: Implement `biome-flyer-rules.js`, `biome-flyer.js`, `biome-flyer.css` and wire the `Biome` pill in `index.html`, `hud.js`, `app.js`**

Keep the flyer visual crisp and responsive at 60 fps (wing flap frequency & lift elevation driven directly by `vMinMs` and `airborne`, grounded slump on `power_exceeded`, nose-drop stall wobble on `stall_exceeded`), label `Hypothetical 2 kg Flyer · O₂ fixed 21%`, and keep place search and 1-tap scale exits unobstructed.

- [ ] **Step 4: Run full repo test suite + e2e + fresh-reviewer 7/10 gate**

Run:
```bash
python3 scripts/check_docs.py && \
python3 -m unittest discover -s scripts -p 'test_*.py' && \
node --test tests/web/*.test.cjs && \
cd core && cargo test --locked && cargo clippy --locked --all-targets -- -D warnings && cargo fmt --check && cd .. && \
NODE_PATH=$(npm root -g) node tests/web/biome-flyer-e2e.mjs && \
NODE_PATH=$(npm root -g) node tests/web/prototype-e2e.mjs
```
Expected: All checks PASS. Fresh reviewer completes and retries the Biome Flyer challenge unprompted, verifies zero overlaps/errors at phone (`402×874`) and desktop (`1280×800`), and scores **Fun ≥ 7/10** and **Ease ≥ 7/10** separately.

- [ ] **Step 5: Commit, PR #2, Codex review, merge, and publish to `gh-pages`**

```bash
git add web/prototype/biome-flyer-rules.js web/prototype/biome-flyer.js web/prototype/biome-flyer.css web/prototype/index.html web/prototype/hud.js web/prototype/app.js tests/web/biome-flyer.test.cjs tests/web/biome-flyer-e2e.mjs
git commit -m "feat(web): add Slice 1a calibrated Biome Flyer challenge"
```
Run `scripts/codex-review.sh --pr <n>`, merge PR #2 when green, and publish `web/prototype/` to `gh-pages` so Noah gets a live mobile link to test on his iPhone 16 Pro (logging cold time-to-action, transfer size, tap latency, and drag frame times on an approved device test).
