# World Simulator — Staged Web STEM Features (#5 Biome, #1 Weather, #4 DNA) Design Specification

- **Date:** 2026-12-29
- **Repo:** `ndabney562/world-simulator` (`~/AI.Stuff/Apps/World.Simulator`)
- **Authorizing Baseline:** `docs/adr/0054-fun-web-first.md` (Accepted 2026-12-28, PR #331 `bead27f`), plus Noah's 2026-12-28 parallel-work rule (Asks #7: Antigravity may ship non-look web/gameplay work in parallel while `Data.Center.Game` stays in Claude's look/physics pass).
- **Data-Source Approval:** Noah approved (2026-12-29) registering three `$0` open datasets in [`docs/data/README.md`](../../data/README.md): **Open-Meteo**, **NASA Exoplanet Archive**, and **NOAA ETOPO 2022** terrain (bundled versioned fixtures first; live refresh optional after load).
- **Budget:** `$0.00` (free open datasets + bundled fixtures, existing `gh-pages` hosting at `https://ndabney562.github.io/world-simulator/`).
- **Status:** Cross-model converged (`OPEN_DISAGREEMENTS: 0`, Gemini + Claude + Codex) & Approved by Noah (2026-12-29) — ready for staged implementation after the ADR 0054 crisis-loop gate clears.

---

## 1. Intent & The Why

On 2026-12-27, Noah rated the Godot iPhone slice `1/10` (`"Interface sucks, zoom sucks, ... only 1 world interaction, ... no web build, no search function, not fun"`) and approved **ADR 0054 (fun-first web version before more graphics)** inside `web/prototype/`.

This specification integrates Noah's three chosen STEM features into `web/prototype/` **in disciplined vertical slices** — proving one fun, interactive loop at a time on the existing GitHub Pages link rather than doing a risky big-bang rewrite:

- **Phase 0 (Precondition — Existing ADR 0054 Gate):** Wire `web/prototype/fun-goals.js` into `web/prototype/hud.js` and `web/prototype/app.js`, keeping place search and one-tap scale jumps prominent, and clear the fresh-reviewer **`≥ 7/10` fun and ease** gate.
- **Slice 1 — #5 Exoplanet Allometric Biomechanics** (Space ↔ Biome Stage): Start with one rock-solid calibrated **Flyer Challenge** (immediate takeoff/stall/power-fail feedback + one-tap retry), then expand to **Trees (xylem cavitation)**, **Walkers (square-cube bone stress)**, O₂ slider, and labeled Solar System + NASA Exoplanet Archive worlds.
- **Slice 2 — #1 Live Real-Weather "Butterfly-Effect" Forker** (Earth scale): One full-screen globe + glowing Chaos Wave divergence overlay + draggable swipe divider, starting from one dated bundled global snapshot and one Heat Nudge (168 h horizon), then expanding to Mountain Barrier, Spin Eddy, and optional post-load live Open-Meteo refresh.
- **Slice 3 — #4 Adapted Synthetic DNA: Write, Zap, Fast-Forward** (Molecular/DNA scale): Build on `web/prototype/deep-scales.js`'s 3D double helix — starting with visible live mutagen damage + cellular repair enzymes, then adding constrained DNA encoding, CRC-framed substitution-only Reed-Solomon ECC, 10,000-year Arrhenius decay, and optional Living Lineage persistence overlay.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **Prove fun before expanding:** Clear ADR 0054's crisis-loop gate first; ship each STEM feature as its own separately scoped issue/PR, proving fun and ease at each step.
- **Link-first play on the existing GitHub Pages URL (`gh-pages`):** Zero app installs or second hosting sites; preserve existing place search (`web/prototype/hud.js`, `ws_places`) and one-tap scale jumps.
- **Authoritative deterministic Rust (`core/`):** New physics crates (`ws-exo`, `ws-weather`, `ws-dna`) added as workspace members in `core/Cargo.toml` and exported through `core/crates/ws-wasm` (`crate-type = ["rlib", "cdylib"]`), honoring `unsafe_code = "deny"` (except boundary `#[unsafe(no_mangle)]` exports in `ws-wasm`), `missing_docs = "warn"`, `disallowed_methods = "deny"` (no wall-clock reads), and `overflow-checks = true`.
- **Honest data provenance & outage resilience:** Every dataset/fixture labels **Measured**, **Inferred/Modeled**, or **Hypothetical** values. Every activity runs immediately from local versioned fixtures even if external APIs are blocked after page load (provider retries never block play).
- **Retain the full verification suite (`PROJECT.md`):** Python (`scripts/check_docs.py`, `unittest`), Node (`tests/web/*.test.cjs`), Rust (`cargo test --locked`, `clippy --locked --all-targets -- -D warnings`, `fmt --check`), Playwright e2e, fresh-reviewer unprompted fun/ease `≥ 7/10` checks, and separate real iPhone 16 Pro device timing measurements (with Noah's approval per `docs/process/human-approval-gates.md`).

### Non-Goals
- Replacing `web/prototype/` with a new Three.js-only renderer shell up front (deferred unless real iPhone 16 Pro cold-load/frame-time measurements show CesiumJS prevents acceptable mobile performance, in which case a later ADR would explicitly supersede ADR 0054).
- Disconnected offline cold startup in v1 (`web/prototype/index.html` loads Cesium 1.148.1 and Three.js 0.170.0 from jsDelivr CDN, and Earth textures in `web/prototype/textures/` total ~2.4 MB — self-hosting CDN assets is deferred; v1 defines offline play as functioning cleanly with external data providers blocked after page load).
- Merging Godot slice PRs (#321, #326) or adding new 3D graphics work while ADR 0054's fun-first gate is active.
- Paid APIs, API keys, accounts, or server backends.

### Anti-Goals
- **Fake physics:** Scripted circles instead of shallow-water waves, arbitrary scale multipliers instead of calibrated allometry, or unverified claims of indel-proof Reed-Solomon decoding.
- **Big-bang unplaytested bloat:** Landing 3 engines and 9 challenges before a fresh reviewer completes and retries the opening goal unprompted.
- **Unverified performance/stability claims:** Claiming `< 2 s` cold load or `< 8 ms/day` WASM speed without real measured benchmarks.

---

## 3. Approaches Considered & Decision

### Approach 1A (Converged by Codex + Claude & Approved by Noah): Staged Vertical Slices Inside `web/prototype/` Under ADR 0054
- Respect accepted **ADR 0054** (`web/prototype/` + `fun-goals.js` + existing `gh-pages` publish path).
- Clear the ADR 0054 crisis-loop gate first, then deliver **Slice 1 (#5 Biome Flyer → full Biome)** → **Slice 2 (#1 Weather Forker)** → **Slice 3 (#4 Write/Zap/Fast-Forward DNA)** in separate issues/PRs using pure Rust crates compiled into `ws-wasm`.
- **Tradeoffs:** Keeps CesiumJS in `web/prototype/` for now instead of stripping it immediately, in exchange for reusing working search, scale jumps, 3D DNA/Space scenes, 150+ Node tests, and live `gh-pages` delivery — shipping playable STEM links far sooner while letting real iPhone 16 Pro measurements decide if a future renderer cutover is ever warranted.

### Approach 1B (Rejected): New Standalone Three.js-Only Shell via ADR 0055
- Supersede ADR 0054 immediately, drop CesiumJS, and build a fresh web shell + all three STEM sandboxes together.
- **Why rejected:** Duplicates already-working search, scale navigation, textures, and Pages publishing; delays first playable STEM link; violates ADR 0054's prove-one-loop-first rule.

### Approach B (Rejected Earlier): Godot 4 HTML5/WebGL2 Export
- **Why rejected:** Heavy ~30–50 MB Safari payload, `SharedArrayBuffer` hosting friction, no WebGL2 compute shaders, and missing Space/DNA/search features already present in `web/prototype/`.

---

## 4. Build & Toolchain Prerequisites

- **Rust WASM target (verified missing 2026-12-29):** Live `rustup target list --installed` shows only `aarch64-apple-darwin`. Before compiling updated `ws_wasm.wasm`, run `rustup target add wasm32-unknown-unknown`.
- **Workspace updates:** Add `crates/ws-exo`, `crates/ws-weather`, and `crates/ws-dna` to `core/Cargo.toml` incrementally per slice (only add each crate in the slice that uses it).
- **Data registration (`docs/data/README.md`):** Registered 2026-12-29 with Noah's approval; every bundled fixture records version, fetch date, license, and field-level provenance (`measured`, `inferred`, `hypothetical`).

---

## 5. Staged Slice Specifications

### Phase 0 — ADR 0054 Gate (Precondition)
- Wire `web/prototype/fun-goals.js` into `web/prototype/hud.js` and `web/prototype/app.js` per `HANDOFF.md`.
- Fresh reviewer completes and retries the opening crisis goal unprompted and rates **fun ≥ 7/10** and **ease ≥ 7/10** separately on phone (`402×874`) and desktop (`1280×800`).

---

### Slice 1 — #5 Exoplanet Allometric Biomechanics (`crates/ws-exo` + `web/prototype/`)

#### Slice 1a (First Shippable Vertical Slice — Calibrated Biome Flyer Challenge)
- **Scope:** One focused, immediately playable **Flyer Challenge** reachable via a one-tap jump in `web/prototype/`, using a **versioned hypothetical fixture** (zero external network calls required).
- **Controls & Feedback:**
  - Two live sliders: **Surface Gravity `g`** (`0.10g – 3.50g`) and **Atmospheric Density `ρ_air`** (`0.05 – 5.00 kg/m³`); **O₂ fixed at 21%** in Slice 1a.
  - Instant **`AIRBORNE`** vs. **`GROUNDED (Power Exceeded)`** vs. **`GROUNDED (Stall Speed Exceeded)`** visual & animated feedback + **One-Tap Retry** (restores the power-failure starting state `2.0g, 1.225 kg/m³`).
- **Calibrated Reference Flyer Physics Contract (`ws-exo`):**
  - Hypothetical reference flyer: mass $M = 2.0\text{ kg}$, wing area $S = 0.40\text{ m}^2$, $C_{L,\max} = 1.4$, stall-speed cap $v_{\max} = 12.0\text{ m/s}$, available aerobic flight power cap $P_{\max} = 30.0\text{ W}$.
  - Minimum flight (stall) speed:
    $$v_{\min}(g, \rho_{\text{air}}) = \sqrt{\frac{2 M g}{\rho_{\text{air}}\, S\, C_{L,\max}}}$$
  - Required induced/flight power normalized to exactly **$P_{\text{req}} = 20.0\text{ W}$** at Earth baseline ($g_0 = 9.80665\text{ m/s}^2$, $\rho_0 = 1.225\text{ kg/m}^3$):
    $$P_{\text{req}}(g, \rho_{\text{air}}) = 20.0 \cdot \left(\frac{g}{g_0}\right)^{3/2} \left(\frac{\rho_0}{\rho_{\text{air}}}\right)^{1/2}$$
  - **Flight viability rule:** `AIRBORNE` iff $v_{\min} \le 12.0\text{ m/s}$ **and** $P_{\text{req}} \le 30.0\text{ W}$.
  - **Mandatory Rust Unit Tests (Reachable Success & Failure Proof):**
    1. **Earth Takeoff (`1.0g, 1.225 kg/m³`):** $v_{\min} \approx 7.56\text{ m/s} \le 12$, $P_{\text{req}} = 20.0\text{ W} \le 30$ → **`AIRBORNE`**.
    2. **High-g Power Failure (`2.0g, 1.225 kg/m³` — Challenge Starting State):** $v_{\min} \approx 10.70\text{ m/s} \le 12$, $P_{\text{req}} \approx 56.57\text{ W} > 30$ → **`GROUNDED (Power Exceeded)`**.
    3. **Thin-Air Stall (`0.3g, 0.05 kg/m³`):** $v_{\min} \approx 20.50\text{ m/s} > 12$ → **`GROUNDED (Stall)`**.
    4. **Corner & Monotonicity Tests:** All corners across $g \in [0.1, 3.5]$, $\rho_{\text{air}} \in [0.05, 5.0]$ remain finite with zero `NaN`/`Inf`.

#### Slice 1b (Expansion — Full Biome Stage & Space World Picker)
Once Slice 1a clears the `≥ 7/10` fun/ease check, expand in follow-up issues to:
- **Space World Picker & Provenance-Labeled Roster:** 3 Solar System worlds (`Earth`, `Mars`, `Titan`) + 5 NASA Exoplanet Archive worlds (`TRAPPIST-1e`, `Proxima Centauri b`, `Kepler-452b`, `LHS 1140 b`, `K2-18b`), clearly labeling **Measured** (gravity/radius/host star from `docs/data/` fixture) vs. **Modeled** (`ρ_air`, `O₂ %`), with optional post-load NASA TAP refresh.
- **Trees (Xylem Cavitation):** $H_{\max}(g) = \frac{|\Psi_{\text{cav}}| - \Psi_{\text{osm}}}{\rho_w g + f_{\text{visc}}}$ (`2.0 MPa`, `0.6 MPa`, `0.002 MPa/m`; `~119 m` at `1g`, `~244 m` at `0.38g`, `~470 m` at `0.1g`) rendered against a **`0–500 m` elevation ruler** (no clipping at `0.1g`!) with cavitation embolism warning.
- **Walkers (Square-Cube Bone Stress) + O₂ Slider (`5%–45%`):** Elastic/compressive bone radius scaling $r_b / r_{b,0} = (g / g_0)^{1/2}$ with toggleable X-Ray skeleton stress view, plus Michaelis-Menten aerobic power scaling $\eta(\text{O}_2) = \frac{\text{O}_2 / (\text{O}_2 + 0.08)}{0.21 / 0.29}$ and 3 Biome micro-challenges (including `70 kg` human-powered flight).

---

### Slice 2 — #1 Live Real-Weather "Butterfly-Effect" Forker (`crates/ws-weather` + `web/prototype/`)

- **Slice 2a (First Shippable Weather Loop):**
  - **Display (Picked by Noah — Option A):** Single full-screen globe + glowing **Chaos Wave** overlay (`|Fork − Baseline|` **modeled thickness divergence in meters**, with optional hydrostatic hPa equivalent clearly labeled as modeled) + **Draggable Vertical Swipe Divider** (`Baseline | Fork`) + `0 h → +168 h` scrub/play bar.
  - **Data & Rewind Semantics:** Initializes immediately from **one dated, versioned local global snapshot** registered in `docs/data/` (labeled `Modeled from <YYYY-MM-DD> Snapshot`). **Deterministic Rewind Rule:** Scrubbing backward replays cleanly from the initial state; placing a new nudge after rewinding **replaces** the prior fork nudge from that point forward so behavior stays predictable and replayable.
  - **First Perturbation Verb:** **Heat Nudge** (tap anywhere on globe to inject a localized Gaussian thickness/thermal perturbation); followed in **Slice 2b** by **Drop Mountain** (using registered ETOPO terrain baseline) + **Spin Eddy** + optional post-load single-batch (`12 × 6`) **Open-Meteo** live refresh (never blocking startup or play).
- **Atmospheric PDE & Numerical Stability Contract (`ws-weather`):**
  - 2D spherical reduced-gravity rotating shallow-water equations on a `96 × 48` spherical grid (`3.75°`, `44` active rows within `±80.625°`, mean depth $H_0 = 1000\text{ m}$, $c_g \approx 99\text{ m/s}$, Earth Coriolis $f(\phi) = 2\Omega \sin\phi$, Rayleigh drag + eddy viscosity).
  - **Stability Fix (Caught by Cross-Model Review):** Because a fixed `dt = 300 s` at `±80.625°` (`dx ≈ 67.9 km`) reaches zonal Courant number `≈ 0.97` when wind approaches `120 m/s`, the solver MUST enforce a **scheme-specific adaptive sub-step (`max_cfl ≤ 0.45` using `(c_g + |u|_max)·dt/dx_min`)** and/or **full polar zonal Fourier filtering poleward of `±60°`**, verified by automated tests!
  - **Automated Rust Tests & Benchmarks:**
    1. **Zero-Nudge Parity:** Baseline and Fork with no tap remain bit-identical (`max |Δ| == 0.0`) across 168 h.
    2. **Measured Courant & Finite-State Stability:** 168 h run with perturbations asserts measured `max_cfl` within the scheme stability bound, zero `NaN`/`Inf`, and bounded wind speeds.
    3. **Genuine Propagation:** Localized nudge starts local at `t = 0` and spreads outward over 48–96 h.
    4. **Benchmark (No Unmeasured Promises):** Log actual WASM ms/day and iPhone Safari interaction frame times during Slice 2 verification rather than claiming `< 8 ms/day` ahead of measurement.

---

### Slice 3 — #4 Adapted Synthetic DNA: Write, Zap, Fast-Forward (`crates/ws-dna` + `web/prototype/`)

- **Core Loop (Picked by Noah — Option C: Write, Zap, Fast-Forward)** built atop `web/prototype/deep-scales.js`'s opaque 3D DNA double helix:
- **Slice 3a (First Shippable DNA Loop — Interactive 3D Damage & Live Cellular Repair):**
  - Renders a fictional color-coded `A-T / G-C` strand on the 3D helix.
  - Player **zaps** live with **UV-C Flash** (`T=T` dimers kinking the helix), **Gamma Burst** (strand breaks & deletions), and **Heat / Hydrolysis** (`C → U → T` deamination), while visible **cellular repair enzymes** (**NER**, **BER**, **NHEJ/HR**) patrol the helix and race to repair lesions in real time.
- **Slice 3b (Expansion — Write + CRC-Framed ECC + 10,000-Year Arrhenius Decay + Living Lineage):**
  - **Write:** Encode `1–24` ASCII chars or a Living Trait tag via a deterministic constrained DNA coder (GC `∈ [40%, 60%]`, max homopolymer run `≤ 3`, labeled as an *educational synthesis-constrained simulation* rather than wet-lab-certified oligo design) protected by **`GF(256)` Reed-Solomon ECC + 32-bit CRC checksum framing**.
  - **Honest Indel vs. Substitution Separation (Caught by Cross-Model Review):** Reed-Solomon corrects *base substitutions* (`C→T`, `A→G`) up to `t` byte errors, while the **CRC-32 frame check** guarantees corruption beyond `t` is flagged honestly instead of silently miscorrecting into fake text. **Strand breaks / indels** are modeled explicitly as alignment-breaking strand-loss events (requiring cellular NHEJ/HR repair or multi-copy redundancy rather than falsely claiming standard RS fixes indels).
  - **Fast-Forward (`1 yr → 10,000 yr`):** Arrhenius temperature-dependent hydrolysis/depurination decay across Permafrost (`−20°C`), Dry Archive (`20°C`), Wet Soil (`25°C`), and Living Lineage (with optional geographic persistence view on Earth).
  - **Automated Rust Tests (`ws-dna`):**
    1. Constrained coder invariants (`GC ∈ [0.40, 0.60]`, max run `≤ 3`, lossless round-trip).
    2. CRC-framed RS substitution proof (`≤ t` byte errors recover 100% exact payload; `> t` byte errors detected via RS/CRC failure — never silent miscorrection).
    3. Arrhenius decay monotonicity (`Permafrost < Dry Archive < Wet Soil`).

---

## 6. Acceptance & Release Gate (Every Slice)

1. **Full Test Suite (`PROJECT.md`):** `python3 scripts/check_docs.py`, `python3 -m unittest discover -s scripts -p 'test_*.py'`, `node --test tests/web/*.test.cjs`, `cd core && cargo test --locked && cargo clippy --locked --all-targets -- -D warnings && cargo fmt --check`, and `tests/web/prototype-e2e.mjs`.
2. **Post-Load Outage Resilience:** Each STEM slice must remain fully playable after page load when external data providers are blocked.
3. **Fresh-Reviewer Unprompted Gate:** A fresh context reviewer opens the build, completes and retries the opening goal unprompted, checks phone (`402×874`) and desktop (`1280×800`) zero-overlap / zero-error layouts, and scores **Fun `≥ 7/10`** and **Ease `≥ 7/10`** separately before sending the link to Noah.
4. **Real Device Measurement (With Noah's Approval per `human-approval-gates.md`):** Measure cold time to first usable action, initial transfer size, tap latency, and drag frame times on Noah's iPhone 16 Pro; use those real numbers to decide if CesiumJS ever needs a later cutover ADR.
