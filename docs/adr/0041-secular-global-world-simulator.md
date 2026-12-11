# ADR 0041: Secular, Multi-City Real-Earth World Simulator

- Status: Accepted
- Date: 2026-12-11
- Decided by: Noah

## Context
Prior GP and Revival iterations interpreted "god simulator" literally as religious mechanics (faith meters, devotion/dread, blessings, curses, miracles) and focused on polishing a single Bay Ridge block. On 2026-12-11, Noah clarified that the project has no religious component, must not be NYC-only, and targets the full continuous-scale real-Earth to Solar System simulation ([19-roadmap.md](../architecture/19-roadmap.md)) with realistic visuals ([ADR 0002](0002-realistic-visuals.md)) and societal order/disorder goals.

## Decision
1. **Secular reframing:** Remove all religious framing from player-facing UI and future mechanics; replace faith/devotion/dread with **Societal Order / Stability** and grounded real-world sandbox interventions (weather, outbreaks, aid, calm/disrupt, gatherings, disasters).
2. **Any city on Earth:** Build toward any city or region on Earth via a global open-data simulation tile pipeline (Overture Maps/OSM, Copernicus DEM, WorldPop) rather than hardcoding NYC.
3. **Cesium for Unity:** Adopt Cesium for Unity on the free **Cesium ion Community tier (\$0)** as the default 3D Earth visual provider, retaining open-tile fallback and optional Google Photorealistic 3D Tiles per [ADR 0008](0008-visual-backdrop-providers.md).
4. **Five-phase roadmap:** Deliver the remainder in 5 phases:
   - Phase 1: Secular Reset & Cesium 3D Earth Foundation
   - Phase 2: Global Open-Data Region Pipeline (any city, multi-block L0–L3)
   - Phase 3: Deep Living Society, Causal History & Societal Order/Disorder Goals
   - Phase 4: City & Planet Scale (L4–L6 continuous globe)
   - Phase 5: Solar System & Polished iPhone 16 Pro + Desktop Release

## Consequences
- Player-facing UI copy is reframed immediately without breaking Rust ABI v12 or save format 5.
- Internal Rust/FFI identifiers (`SliceGod`, `faith`, etc.) will be generalized during the Phase 2 tile-pipeline ABI bump.
- [ADR 0038](0038-bless-storm-gathering-powers.md) and [ADR 0039](0039-faith-and-daily-goals.md) remain historical records for ABI v9–v12 until Phase 2 replaces those contracts.
