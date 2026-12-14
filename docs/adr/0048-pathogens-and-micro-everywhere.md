# ADR 0048: Other pathogens, and the micro view anywhere on Earth

- Status: Accepted
- Date: 2026-12-14
- Decided by: Claude under the [standing delegation](../process/human-approval-gates.md#standing-delegation-2026-10-29); Noah picked both follow-ups of ADR 0046 ("Continue on with 1-5")
- Builds on: [ADR 0046](0046-micro-scales.md) (micro scales), [ADR 0041](0041-secular-global-world-simulator.md) (planet sim), [ADR 0045](0045-campaign-mode.md) (campaign)

## Context
ADR 0046 left two follow-ups. The Person, Cell and Virus stops worked only where a city had living streets loaded (a resident to follow), so most of the planet, and every city at normal zoom, ended in "Nobody is out on the street" or a flight to Bay Ridge. And the plague was one virus.

## Decision
**Micro view anywhere.**
- `ws_sim::micro::pick_host(seed, key, infected_ppm, dead_ppm)` picks a plausible resident of the nearest modelled city: dead with the city's dead share, sick with its infected share, otherwise well; the resident number is drawn too (odd = woman, as for street names). Exported as `ws_micro_pick` (`resident << 2 | health`). The page finds the nearest of the 12 cities to the camera (`nearestCity`), keys the pick by city and pick count, and opens the usual micro sim for that resident.
- With no street resident to follow (no streets loaded, or nobody on screen) the Person, Cell and Virus stops use that host (`enterVirtual` in `micro.js`). The Person stop is a figure in the micro scene (`buildFigure`: woman with long hair and a dress, man with short hair and trousers, shirt from `shirtOf`, grey when dead, green when sick) on the Arcade navy, its chest at the origin so the dive goes through its skin; it fades into the skin plane as the zoom starts. A `#host-card` (same slot as the resident card) names them ("A woman in Paris"), the pathogen and their health, and carries the counts line. A sick host recovers when the city's outbreak ends; Aid sends antibodies as before. No ruler stop is a dead end: the Bay Ridge fly-to is gone.
- Rust owns the numbers; the page draws.

**Pathogens.**
- `ws_sim::pathogen::Pathogen`: `Virus` (0), `Bacterium` (1), `Fungus` (2), `Prion` (3), each with a `Profile` (daily growth percent, growth during a disaster, deaths per thousand infected, corridor spread floor and ceiling, days of a spread outbreak). **The virus is exactly the old constants** (18 / 27 / 4 / 60 000 / 400 000 / 30), so the campaign's balance is unchanged and a virus-only run has the same state hash as before. A non-virus pathogen adds its tag to the city's hash words.
  | | growth % | deaths per 1000 infected per day | corridor chance (ppm) | spread lasts |
  |---|---|---|---|---|
  | Virus | 18 | 4 | 60 000 to 400 000 | 30 d |
  | Bacterium | 12 | 9 | 40 000 to 280 000 | 30 d |
  | Fungus | 7 | 6 | 25 000 to 160 000 | 60 d |
  | Prion | 4 | 18 | 10 000 to 70 000 | 60 d |
- `PlanetIntervention::PandemicOf { origin_city, duration_days, pathogen }`; `Pandemic` stays and means the virus, so the campaign, the FFI bridge and every existing test are untouched. `PlanetCity.pathogen` says what an active outbreak is; it spreads with the outbreak (corridors, refugees) and resets to the virus when the outbreak burns out or Aid clears it. `ws_cast_outbreak_of(lat, lon, pathogen)`; the snapshot's city record grows to 11 values (pathogen last).
- **The campaign always casts the virus.** The picker is hidden while a campaign runs, and `Session::cast_outbreak_of` routes to the campaign's own cast, so the balance being tuned elsewhere holds.
- **Cell scale** (`MicroSimulation::with_pathogen`, `ws_micro_open_of`, header value 10 = pathogen tag): particle radius (0.06 µm virion, 1 µm bacterium, 2.4 µm spore, 12 nm prion), number (bacteria 55 % and spores 35 % of the virus count, never under 3), drift speed (bacteria 140 %, spores 35 %, prions 45 %), and how close an antibody must come. The virus is bit-identical to ADR 0046. The micro view draws a virion with spikes, a rod with three flagella and pili, a spore with buds, warts and hyphae, a prion fibril of shards, each in its own Arcade colour. The deepest ruler stop is named for the pathogen and never goes inside it (`minLFor`).
- **Picker.** Arming Outbreak shows four chunky buttons (Virus, Bacterium, Fungus, Prion) in the hint bar, look B, with a one-line description of the chosen one.

## Consequences
- The whole zoom works from any place; Person, Cell and Virus are reachable from the ruler everywhere.
- Tests: `ws_sim::pathogen`, `ws_sim::micro` (pick, scaling, determinism), `ws-sim/tests/planet.rs` (the default pandemic equals the virus to the hash; pathogens order by growth and lethality; they travel with the outbreak and reset; deterministic; conserve population), `ws-wasm`, `tests/web/pathogen-rules.test.cjs`, `micro-wasm.test.cjs`, and the `microEverywhere` e2e part (desktop and iPhone size).
- Harder: a made-up host is not a street resident, so its card has no address, job or schedule; the figure is a simple standing one (no walk).
- Not done: a campaign that lets the player choose the pathogen (it would change the balance); pathogen-specific street looks.
