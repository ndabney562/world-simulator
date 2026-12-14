# ADR 0050: The whole Earth is the board

- Status: Accepted
- Date: 2026-12-14
- Decided by: Claude under the [standing delegation](../process/human-approval-gates.md#standing-delegation-2026-10-29); Noah asked for it ("I don't like that you've prioritized 12 cities so heavily in the simulator"), Phase 6 item 1 of [ADR 0049](0049-phase-6-real-game.md), issue #244
- Builds on: [ADR 0041](0041-secular-global-world-simulator.md) (planet sim), [ADR 0044](0044-web-front-end-and-wasm-sim.md) (web front end), [ADR 0045](0045-campaign-mode.md) (campaign), [ADR 0047](0047-web-saves-and-campaign-balance.md) (saves, balance guard), [ADR 0048](0048-pathogens-and-micro-everywhere.md) (pathogens)
- Supersedes: the planet sim's 12 modelled cities and their corridors (ADR 0041); "finer seeding is a follow-up" (ADR 0044)

## Context
The planet simulation modelled 12 cities joined by fixed corridors. A tap in Nairobi or Lima seeded New York or São Paulo, the HUD counted "x/12" cities, and most of the planet could never be touched. The game needs the whole Earth to be playable while the Rust core stays deterministic and the day tick stays cheap on an iPhone.

## Decision
**The board is real places.**
- `data/places/places.tsv`: 3,000 places in 222 countries from Natural Earth (public domain; [data/places/README.md](../../data/places/README.md)). Chosen by `scripts/build_places.py`: every country's largest place and its capital, then the largest place in each 2° cell, then by metro size. Each place's population is its catchment (metro plus an equal share of the country's people outside the kept metros), so the board holds about 7.7 billion people.
- Links, built once by the script: **land**, each place's 6 nearest within 700 km (at least its nearest within 1,500 km, so islands near a coast connect), made symmetric; **air**, the 160 largest metros to their 4 nearest hubs and the 40 largest to their 3 nearest mega hubs on other continents (513 links).
- `ws_sim::places` embeds the table with `include_str!` and parses it once; `PlaceTable::nearest` is the cast lookup (on open ocean: the nearest coast or island).

**The planet model runs over places** (`ws_sim::planet`).
- Every place grows its outbreak by the pathogen's profile (ADR 0048, unchanged). Each day an infected place may carry the outbreak to each land neighbour (chance from the pathogen's base and the source's prevalence) and, if it is a hub, along each air link at a lower rate. A carried outbreak seeds 1 in 20,000 residents and runs 165 % of the pathogen's spread duration. Recovered places resist reinfection for 150 days.
- Determinism: iteration in place-id order; every roll is a counter-based hash of the seed, day and the place ids involved; integer days; population conserved exactly (alive + dead). The state hash covers every place.
- Events: `pandemic_spread` (land) and `pandemic_flight` (air), both caused by the source's outbreak, join the existing kinds. The last 48 flights are kept for the page to draw.
- Aid treats the target place and every place within 350 km (`AID_RADIUS_KM`). World status reads global shares: Crisis at 500 ppm of the living infected, 5 basis points of the starting population dead, or global order at −25; Collapse at 30 basis points dead (latched).
- Interventions take place ids (`Pandemic{origin}`, `PandemicOf{origin}`, `Disaster{place}`, `GlobalAid{target}`, 0 = everywhere).

**Campaign retuned** (`campaign.rs`): the cure now grows 1 permille a day plus 1 per 200 places reached, and hazards target real places. The balance guard (`tests/campaign_balance.rs`) still requires a sensible player to beat an idle one on both sides: over its seeds Order sensible wins 92 % and idle 0 %, Disorder sensible 82 % and idle 0 %.

**The WebAssembly boundary** (`ws-wasm`).
- Header of 20 values (day, people, infected, dead, status, order, pandemics, disasters, place count, flight count, event count, goals, temperature, then places, countries and continents reached, country count, land and air link counts), then 6 values per place (people, infected, dead, disaster days, flags, pathogen; flags: disaster kind in bits 0 to 2, immune 8, reached 16), then 3 per recent flight (day, from, to).
- `ws_places` / `ws_places_ptr`: a static table, 6 values per place (lat, lon, metro, country, continent, climate), read once. `ws_place_name`, `ws_country_name`, `ws_nearest_place`; `ws_city_name` stays as an alias.
- Saves: format version 2, a cast's place is a u16. A version-1 save is dropped with a message ("Your saved game is from an older version and cannot be loaded. Starting fresh.").

**The page.**
- `plague.js` draws all places as one `PointPrimitiveCollection` density layer (white quiet dots sized by metro; red, dark red, orange and teal for sick, dead, disaster and immune), hidden behind the planet by an ellipsoid occluder that runs only when the camera moves. Up to 8 labels name the worst-hit places. Arcs and a moving traveller show only air spread from the last 10 days.
- A cast toast names the real place ("Outbreak hits Nairobi, Kenya"; far from land, "…, the nearest town (1,719 km away)" with a dashed line to it).
- The HUD counts people infected and dead, and places, countries and continents reached; never "x/12".
- The 12 street cities stay walkable: living streets and the micro view look up the place nearest each street area (`sim.nearestPlace`) and read its numbers.

## Consequences
- Wasm grows from 229 KB to 490 KB (the table is embedded).
- Measured in Node on an M-series Mac: a day tick on the busiest board (five outbreaks, day 80, 1,783 places reached) takes 0.16 ms in wasm, and a snapshot plus parse 0.17 ms. The page steps at most a few days per frame. iPhone timing was not measured directly; the native tick was 86 to 298 µs.
- Every planet state hash changed; the native and browser tests assert the same fresh-planet hashes.
- Land links are straight-line neighbours, not land polygons: a short sea crossing counts as land. Air links are fixed, not traffic-weighted.
- Old saves are lost once.
