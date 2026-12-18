# ADR 0052 — Depth-locked environments & explicit-intent navigation

- Status: Accepted
- Date: 2026-12-17

## Context

Previously, zooming in or out with the mouse wheel, trackpad, or pinch gesture attempted to cross all 62 orders of magnitude (`L = +27` Observable Universe down to `L = -35.2` Planck scale) continuously over any arbitrary pixel. Scrolling one tick too far on a street, followed resident, or organ ripped the user into a different engine (`CesiumJS` ↔ `Three.js`) or scale they did not ask to enter, while trying to blend an unspecified street pixel into a human body or matter sample.

## Decision

Divide exploration into **five canonical depth environments**, giving the user free-reign camera control inside each layer and crossing depth boundaries only on **explicit intent**:

1. **`space`** (`L = 8.15 .. 27.0`, entry `13.1`): Cosmic Web, Supercluster, Galaxy, Interstellar, Solar System, Earth Orbit.
2. **`earth`** (`L = 0.35 .. 8.15`, entry `2.4`): Real Earth globe, cities, Bay Ridge PBR street, and live walking residents.
3. **`body`** (`L = -2.20 .. -0.15`, entry `-1.35`): 3D Human Atlas (11 organ systems) and non-human matter samples (`concrete`, `water`, `plant`, `rock`).
4. **`cellular`** (`L = -7.25 .. -2.25`, entry `-4.2`): Capillary lumen, tissue, living cell, organelles, and pathogen combat.
5. **`quantum`** (`L = -35.2 .. -7.45`, entry `-8.7`): Molecular DNA, Atomic orbitals, Carbon-12 Nucleus, Proton QCD, and Planck foam (`THEORETICAL`).

Navigation rules:
- **Locked bounds within a layer:** Casual wheel, pinch, and `Q`/`E` zoom clamp softly at `[minL, maxL]` of the active depth environment and never automatically swap engines or enter/exit a layer.
- **Explicit intent to transition:** Depth transitions occur only via the top HUD depth navigation pills (`↑ Space`, `← Street`, `↓ Body`, `↓ Cell`, `↓ Atom`, etc.), tapping a resident (`Explore Body`), pressing `Escape` to step out one layer, or using explicit jump controls (Scale Switcher, Scale Rail, or Discover `[Dive to ... →]`).
- **Target-first diving:** At `earth` globe altitude, only `↑ Space` is offered; `↓ Body` is offered when at street level or with a selected/followed resident.

## Consequences

- Users can freely roam, orbit, pan, and zoom down to eye level in streets or around any organ, cell, or molecule without fighting invisible world-swap thresholds.
- Cross-engine transitions (`CesiumJS` ↔ `Three.js`) happen cleanly and deterministically only when requested.
- Pure depth-lock rules live in `web/prototype/depth-lock-rules.js` and are covered by Node unit tests.
