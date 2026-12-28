# Project

- **Repo URL:** https://github.com/ndabney562/world-simulator
- **Branch:** One branch per feature (`claude/<issue>-<slug>`), one PR per feature.
- **Merging:** the implementer squash-merges its own PR once latest-head CI is green, the review in [human-approval-gates](docs/process/human-approval-gates.md#standing-delegation-2026-10-29) is clean and no Blocker or Major finding is open (standing delegation 2026-10-29; Noah reconfirmed it in chat 2026-11-05). Noah keeps cost, credentials, licences and data, Apple and device actions, repository settings, irreversible actions, test weakening and stage exit.
- **Test command:** `python3 scripts/check_docs.py && python3 -m unittest discover -s scripts -p 'test_*.py' && node --test tests/web/*.test.cjs` (plus Rust: `cd core && cargo test --locked && cargo clippy --locked --all-targets -- -D warnings && cargo fmt --check`; browser end to end: `NODE_PATH=$(npm root -g) node tests/web/prototype-e2e.mjs`; all but the last also run in CI).
- **Stack:** Rust core (`core/`, ws-* crates; `ws-wasm` is the only crate the browser loads) + web front end in `web/prototype/` (CesiumJS, three.js; ADR 0044) for the desktop browser and Safari on iPhone 16 Pro; Python check scripts. Unity and the native bridge (`ws-ffi`) were removed (ADR 0044, removal amendment).

AGENTS.md and the GitHub issues remain canonical; this file is the short summary.

## Milestones

- [x] Technical Prototype complete
- [x] Vertical Slice VS-001 to VS-007 merged (#65 to #71)
- [x] Real block rendering and tap-to-inspect merged (#95, #98)
- [x] Illness and persistence merged (#74, #53, #75)
- [x] Desktop browser preview published on GitHub Pages (#112)
- [x] Game HUD, god powers, visible reactions, faith and daily goals merged (GP-001 to GP-004, #124 to #127)
- [x] Toy world deleted from Unity, FFI and crates (#139)
- [x] Review follow-ups closed (#132, #133, #134, #138)
- [x] Faster test loop measured (#140)
- [x] Refreshed desktop preview with the god powers published (#136)
- [x] On-device iPhone 16 Pro run, and Noah declares the Vertical Slice complete (#77; exit report #145)
- [x] Phase 1: Secular reset & Cesium for Unity 3D Earth foundation (ADR 0041)
- [x] Phase 2: Global open-data region pipeline (any city on Earth, multi-block L0–L3)
- [x] Phase 3: Deep living society, causal history & societal order/disorder goals
- [x] Phase 4: City & Planet scale (L4–L6 continuous globe simulation)
- [x] Phase 5: Solar System & polished iPhone 16 Pro + desktop release

### Phase 6: make it a real game (ADR 0049, Noah 2026-12-14)

Noah, 2026-12-14: "I don't like that you've prioritized 12 cities so heavily in the simulator. All sections feel completely underdeveloped and I want you to make this app better in every way. It's just truly horrible right now. You can barely do anything and the things you can do are fucking boring. The graphics are still mediocre and nowhere close to the quality needed. You have not come close to meeting a finished product." He picked "a) no clear goal / nothing to do" and "d) nothing reacts when you use them". Audit: [player audit](docs/verification/2026-12-14-player-audit.md).

- [x] Player audit and Phase 6 plan (ADR 0049)
- [x] Every cast reacts: impact effects, shake, hit-stop, sound, floating numbers, visible spread
- [x] Whole Earth is the board: thousands of real places, casts land where you tap (no more 12-city snapping) (ADR 0050, #244)
- [x] Many more verbs on the globe (quake, tsunami, meteor, fire, hurricane, flood, volcano, vaccine, quarantine, rain, miracle)
- [x] Verbs at street, person, cell and space scales (smite, bless, infect, pick up; cell fight; asteroid from space)
- [x] Goal loop: 3 missions at a time, score and stars, verbs unlocked by playing, in Explore and the campaign
- [x] Graphics bar: lit globe with city lights and clouds, real planets, person on the street, soft tissue
- [x] Fresh reviewer scores every scale 7+ at phone size before and after a cast

### Godot slice (ADR 0053, Noah 2026-12-20)

Noah rated the app 2/10 and said yes to Asks #11: one deep Godot slice, web paused, nothing added until he scores one small scene 9.5/10 (raised from 8/10 on 2026-12-21).

- [x] One unbroken zoom from the whole Earth to one virus on a skin cell (`apps/godot/`)
- [x] One outbreak, started by one tap, visible at planet, city, street and cell
- [x] 60 fps median on the Mac, recording sent to Noah
- [ ] iOS export running on Noah's iPhone 16 Pro
- [ ] Noah rates one small scene 9.5/10

