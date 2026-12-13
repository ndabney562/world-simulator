# ADR 0042: Outbreak and Disaster Engine With a World-Status Meter

- Status: Accepted
- Date: 2026-12-13
- Decided by: Noah (vision, Antigravity chat fe5b7c60, 2026-12-12: a Plague Inc esq nature with natural disasters and other interactive capabilities)

## Context
The globe tier (ADR 0041, Phase 4) had a pandemic flag per city: infected or not, spreading to the first free neighbour once a week, drawn as a red ring. Nothing counted the sick or the dead, nothing carried a disaster between cities, the corridor arcs the player saw were an invented ring of cities rather than the real trade routes, and there was no pressure to win or lose. The Disrupt button was labelled "Quake" but applied an economic shock.

## Decision
1. **Counted outbreaks.** `PlanetCity` gains `infected`, `dead`, `immune_days_remaining`. Infection grows logistically (18% a day of the infected, scaled by the susceptible share; 27% while a disaster has broken the city), kills 0.4% of the infected a day, and burns out when its duration ends. Dead leave `population` and stay counted: `assert_conservation` now checks `alive + dead == initial` and `infected <= population`. A burned-out city is immune for 150 days so an outbreak cannot ping-pong forever.
2. **Deterministic transmission along the real corridors.** Every day each corridor with exactly one infected end rolls a counter-style hash of (seed, day, corridor, direction) against a chance of 6% plus prevalence scaled by trade volume (cap 40%). No wall clock, no unordered iteration.
3. **Disasters.** `PlanetIntervention::Disaster { city, kind }` (earthquake, hurricane, wildfire, flood; `None` picks from climate) kills a share of the city, drops order and GDP, and sends survivors to the best-ordered trade partner. Refugees from an infected city carry the outbreak with them. A disaster raises the city's outbreak growth while it lasts.
4. **World status.** `WorldStatus` Stable, Alert, Crisis (4 or more infected cities, deaths at 0.05% of the starting population, or global order at -25 or lower) and Collapse, latched when deaths reach 0.5% (event `civilization_collapse`, once). Collapse is the lose state; Aid cures the infected but cannot bring the dead back.
5. **Boundary.** Additive exports only, ABI stays v12: `ws_planet_status`, `ws_planet_fill_outbreak`, `ws_planet_fill_corridors`, and apply kind 6 (disaster, `param` 0 picks by climate). Existing structs are unchanged. Unity only reads: the meter, ring size by prevalence, red travellers on corridors an outbreak is crossing. Visual providers never modify the simulation.

## Consequences
- The HUD globe meter shows the status word, infected and dead counts, and how close the world is to collapse. Globe Disrupt becomes "Disaster". The economic shock stays in the core and the FFI (kind 4) but no longer has a globe button.
- City-tier overlays on the photoreal tiles and persistence of planet state are not part of this ADR.
