# ADR 0043: Per-Scale Action Visuals

- Status: Accepted
- Date: 2026-12-13
- Decided by: Noah (chat, 2026-12-13: visuals for each action at each scale: globe, city, block/street, micro)

## Context
ADR 0042 made outbreaks and disasters real numbers on the globe, but most actions still showed only as a HUD line. A global city drew every resident the same colour whatever their health, region interventions (outbreak, aid, outage, calm, disrupt) left no mark on the buildings they hit, the globe showed a disaster only as a red hazard ring, refugees were invisible, and the microscopic tier drew the same 36 virions whether the world was healthy or dying. The Bay Ridge block's Reactions (GP-003) had no scale gate, so its icons and halos could draw at block coordinates inside a global city or the globe.

## Decision
1. **City tier: `RegionEffects`.** Owned by `RegionRenderer`; created on the first `LoadCity`, reset on every city change and unload, disposed with the renderer. It reads the region's newest 16 committed events (oldest first), skips sequence numbers it has seen, and keeps up to 8 timed effects: outbreak (green ring and rising spores, 240 ticks), aid (gold ring and sparks, 45), calm (blue ring and motes, 60), disrupt (orange ring and embers, 60) and power outage (the building darkened with a blinking lamp, until its `power_restored` event or 480 ticks). Residents below health 60 draw with a sick tint in their own instanced batch. While the region's storm is active four dark clouds drift over the city; the rain stays SliceDemo's weather particles.
2. **Globe tier: `GlobeEffects`.** Owned by `PlanetGlobeView`, reset on load and unload. It reads the planet's committed events and outbreak rows: a dark scar sized by the share of people a city lost (`ScarSize`), earthquake shock rings, a hurricane spiral, wildfire embers, a flood sheet, refugee dots travelling a great-circle arc for 20 days from the struck city to the city they fled to (matched through the disaster's root sequence number), and a heat shimmer over every city while a global heatwave lasts.
3. **Micro tier.** `CosmicScaleView.InfectionPrevalence` sets how many virions the pathogen view draws: `VisibleVirusCount(p) = clamp(4 + round(32 * sqrt(clamp01(p * 20))), 4, 36)`, so 4 with no outbreak and all 36 once 5% of people are sick. `SliceDemo.SwitchToCosmic` reads the share before the unloads clear it: the globe's `TotalInfected / TotalPopulation`, else the city's `SickCount / TotalResidents`, else the last value.
4. **Block and street tier.** Reactions draw only at the Bay Ridge block and its street view (`Reactions.AtBlockScale`). A global city's street view shows `RegionEffects`, since it is the same region renderer seen from the ground.
5. **Photoreal tiles.** Effects use the region's east/north metres, the frame the photoreal Google 3D Tiles are placed in, so they draw the same over tiles and over the procedural city. Hiding the procedural scenery does not hide them.
6. **Boundary and budget.** Presentation only: every effect reads committed events and summaries and never writes simulation state. No ABI change. Fixed arrays, no per-frame managed allocation; at most about 200 city instances and 150 globe instances, inside the iPhone 16 Pro budget (ADR 0037).

## Consequences
- Every action has a visible result at the scale it is cast at; the PR that adds this ADR lists the full action-by-scale matrix.
- A globe disaster does not reach the city or street scale: the region and the planet are separate simulations and entering a city starts a fresh region. Showing a planet earthquake inside a city needs shared state between the tiers first; it is tracked as a follow-up issue, not drawn as a visual with no simulation behind it.
- Effects are not saved; they rebuild from the event window after a load.
