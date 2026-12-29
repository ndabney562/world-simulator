# Architecture Decision Records

One file per decision: `NNNN-short-title.md`, with Status (Proposed / Accepted / Superseded), Context, Decision, and Consequences. Changes to an accepted decision get a new ADR that supersedes the old one. Start from [0000-template.md](0000-template.md); the process is in [docs/process/architecture-change-process.md](../process/architecture-change-process.md).

| ADR | Decision | Status |
|---|---|---|
| [0001](0001-real-earth.md) | The world is real Earth | Accepted |
| [0002](0002-realistic-visuals.md) | Realistic visuals preferred | Accepted |
| [0003](0003-single-player.md) | Single-player only | Accepted |
| [0004](0004-minimum-device-iphone-15-pro.md) | Minimum device is the iPhone 15 Pro | Superseded by [0037](0037-minimum-device-iphone-16-pro.md) |
| [0005](0005-stack-rust-core-unity-cesium.md) | Stack: Rust core + Unity 6 (URP) + Cesium for Unity | Superseded by 0044 |
| [0006](0006-mvp-area-bay-ridge.md) | MVP area: Bay Ridge, Brooklyn | Accepted |
| [0007](0007-zero-cost-policy.md) | Zero-cost policy: open data by default, Google tiles optional and capped | Accepted |
| [0008](0008-visual-backdrop-providers.md) | Visual backdrops are optional, swappable providers | Accepted |
| [0009](0009-stage-progression.md) | Stage progression: Technical Prototype → Vertical Slice → Neighbourhood MVP → City → Planet → Solar System | Accepted |
| [0010](0010-tiered-determinism.md) | Tiered reproducibility instead of strict cross-platform determinism | Accepted |
| [0011](0011-world-event-history-system.md) | First-class world event and history system | Accepted |
| [0012](0012-causal-provenance.md) | Practical causal provenance | Accepted |
| [0013](0013-technical-prototype-core-path-first.md) | Technical Prototype proves the core path before visual providers | Accepted |
| [0014](0014-time-representation.md) | Simulation time representation: uniform i64 microseconds from 2000-01-01T12:00 UTC, leap-second table for UTC | Accepted |
| [0015](0015-coordinate-representation.md) | Coordinate representation (D-4) and default sector level | Accepted |
| [0016](0016-entity-identity-storage-and-randomness.md) | Entity identity, component storage, and counter-based randomness (D-7, S-1) | Accepted; toy-world parts superseded by [0040](0040-delete-toy-world-and-old-formats.md) |
| [0017](0017-simulation-lod-l1-l2-round-trip.md) | Simulation LOD: the L1 ↔ L2 round trip (D-10, TP-007) | Accepted; toy-world parts superseded by [0040](0040-delete-toy-world-and-old-formats.md) |
| [0018](0018-rust-unity-bridge.md) | TP-003 Rust–Unity bridge contract (S-3) | Superseded by 0044 |
| [0019](0019-command-journal-and-world-events.md) | TP-008 command journal and World Event contract (D-8) | Accepted; toy-world parts superseded by [0040](0040-delete-toy-world-and-old-formats.md) |
| [0020](0020-save-format-and-versioning.md) | TP-009 save container, serialization format (S-2) and version header (D-14) | Accepted; toy-world parts superseded by [0040](0040-delete-toy-world-and-old-formats.md) |
| [0021](0021-god-intervention-contract.md) | TP-010 first structured god intervention: command, effect vocabulary v1, Illness state, events, format 2 | Accepted; toy-world parts superseded by [0040](0040-delete-toy-world-and-old-formats.md) |
| [0022](0022-toy-world-render-snapshot-abi-3.md) | TP-011 toy-world render snapshot and ABI 3 | Accepted; toy-world parts superseded by [0040](0040-delete-toy-world-and-old-formats.md) |
| [0023](0023-vertical-slice-block.md) | Vertical Slice block is Brooklyn tax block 6049 (S-8) | Accepted |
| [0024](0024-procedural-id-collision-resolution.md) | Frozen-roster procedural ID collision resolution | Accepted |
| [0025](0025-baseline-plus-deltas-saves.md) | Version-pinned baseline plus canonical deltas in save format 3 | Accepted; toy-world parts superseded by [0040](0040-delete-toy-world-and-old-formats.md) |
| [0026](0026-provider-spike-read-only-frame-query.md) | Provider spike read-only frame query and isolated Unity providers | Accepted |
| [0027](0027-slice-schedules-and-events.md) | Slice L2 schedule model, factual events and orchestration | Accepted |
| [0028](0028-slice-l1-needs-and-navigation.md) | Slice L1 needs, sidewalk proxy paths and L2 reconciliation | Accepted |
| [0029](0029-slice-camera-interest-and-aggregates.md) | Real-slice camera interest, building aggregates and observation continuity | Accepted |
| [0030](0030-calendar-sun-and-sky-query.md) | Real calendar labels, deterministic block sun and coarse sky query | Accepted |
| [0031](0031-real-slice-render-transport-and-camera.md) | Real-slice footprint transport and presentation camera | Accepted |
| [0032](0032-read-only-slice-inspection.md) | Read-only real-slice tap inspection and bounded recent actor events | Accepted |
| [0033](0033-resident-vitals-and-inspection.md) | Resident sex, health/life state and ABI7 inspection extension | Accepted |
| [0034](0034-slice-illness-and-consequences.md) | Real-slice illness, recovery and bounded causal consequences | Accepted |
| [0035](0035-browser-delivery-webgl-wasm.md) | Browser delivery with Unity WebGL and pinned Rust Wasm build | Superseded by 0044 |
| [0036](0036-slice-persistence.md) | Slice persistence in save format 4 and off-thread writing | Accepted |
| [0037](0037-minimum-device-iphone-16-pro.md) | Minimum device is the iPhone 16 Pro | Accepted |
| [0038](0038-bless-storm-gathering-powers.md) | Bless, storm and gathering as reversible slice powers (GP-002) | Accepted |
| [0039](0039-faith-and-daily-goals.md) | Resident faith and daily goals (GP-004) | Accepted |
| [0040](0040-delete-toy-world-and-old-formats.md) | Delete the toy world, old save formats and old ABI versions | Accepted |
| [0041](0041-secular-global-world-simulator.md) | Secular, multi-city real-Earth world simulator | Accepted |
| [0042](0042-outbreak-and-disaster-engine.md) | Outbreak and disaster engine with a world-status meter | Accepted |
| [0043](0043-per-scale-action-visuals.md) | Per-scale action visuals | Accepted |
| [0044](0044-web-front-end-and-wasm-sim.md) | Web front end on CesiumJS and three.js, Rust simulation through WebAssembly | Accepted |
| [0045](0045-campaign-mode.md) | Campaign mode: Order and Disorder goals on the planet simulation | Accepted |
| [0046](0046-micro-scales.md) | Micro scales: person, cell and virus below the street, with a Rust micro simulation | Accepted |
| [0047](0047-web-saves-and-campaign-balance.md) | Web saves by command-log replay, and the campaign balance guard | Accepted |
| [0048](0048-pathogens-and-micro-everywhere.md) | Other pathogens (bacterium, fungus, prion) and the micro view anywhere on Earth | Accepted |
| [0049](0049-phase-6-real-game.md) | Phase 6: make it a real game (whole Earth, juice, verbs, goal loop, graphics bar) | Accepted |
| [0050](0050-whole-earth-places.md) | The whole Earth is the board: 3,000 real places, land and air spread | Accepted |
| [0051](0051-deep-scales-and-interactive-discovery.md) | Deep sub-cellular/quantum scales, box-free interactive discovery & unified web architecture | Accepted |
| [0052](0052-depth-locked-environments.md) | Depth-locked environments & explicit-intent navigation | Accepted |
| [0053](0053-godot-front-end-slice.md) | Godot front end: one deep slice (Planet, Street, Cell; one outbreak) | Accepted (web freeze superseded by ADR 0054) |
| [0054](0054-fun-web-first.md) | Fun-first web version before more graphics (`web/prototype/`) | Accepted |
