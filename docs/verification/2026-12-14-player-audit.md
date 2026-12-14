# Player audit of the live game, 2026-12-14

- **Who:** Claude (Opus), playing https://ndabney562.github.io/world-simulator/prototype/ at iPhone size (402x874) and desktop, main `cb3e017`.
- **Why:** Noah, 2026-12-14, asked what makes it suck most, picked "a) no clear goal / nothing to do" and "d) nothing reacts when you use them", then: "I don't like that you've prioritized 12 cities so heavily in the simulator. All sections feel completely underdeveloped and I want you to make this app better in every way. It's just truly horrible right now. You can barely do anything and the things you can do are fucking boring. The graphics are still mediocre and nowhere close to the quality needed. You have not come close to meeting a finished product."
- **Verdict:** he is right. It is a zoom demo with three buttons, not a game. The plan to fix it is [ADR 0049](../adr/0049-phase-6-real-game.md).

## Ranked by fun impact (worst first)

1. **The world is 12 cities.** Every cast anywhere on Earth snaps to the nearest of 12 cities (`plague.js`: "hits X, the nearest city (4,300 km away)"). Africa, most of Asia, South America and every small place do nothing of their own. The counter reads "0/12 cities hit". This is the core design error: the whole Earth has to be the board.
2. **Three verbs, and only on the globe.** Outbreak, Disaster, Aid. At Person, Cell, Virus, Solar System and Milky Way all three are greyed out ("Zoom back to Earth to use your powers"). Six of the nine scales are look-only.
3. **Nothing reacts.** A cast shows a toast and a ring; numbers tick in the status panel. No impact, no sound, no shake, no smoke, no crowd panic you can see from above, no scars left on the land. The best views in the game (photoreal streets) never change when you strike them.
4. **No goal loop in Explore; a thin one in the campaign.** Explore has no goal at all. The campaign is one bar (days or cure %) and points; no missions, no score, no reason to play a second run, nothing unlocked.
5. **Graphics are mediocre outside the photoreal tiles.**
   - Globe: flat texture ball with white text pins; no lit night side, city lights, clouds or atmosphere glow.
   - Person: a mannequin standing in a navy void; no street, no light, no face.
   - Cell: plastic pink spheres; reads as a toy, not tissue.
   - Solar System: a smear of white dots with text labels; no planets you can see.
   - Milky Way: a white particle spiral; acceptable, but flat.
6. **The street scale is a spectator scale.** Residents walk; you can tap one for a card and follow them. You cannot touch, help, harm or move anyone.

## Per section

| Section | What you can do | What reacts | Boring because | Looks |
|---|---|---|---|---|
| Globe | 3 powers, tap anywhere | toast, ring, numbers | snaps to 12 cities, no impact | flat, labels |
| City (photoreal) | same 3 powers | arcs between pins | city never changes | good (Google tiles) |
| Streets | tap a resident, follow | walkers flee or fall sick | no verbs on people | good tiles, small icons |
| Person | look | nothing | no verbs | mannequin in a void |
| Cell / Virus | look; Aid sends antibodies from the globe | virions drift | no verbs | toy spheres |
| Solar System | look | nothing | no verbs | dot smear |
| Stars / Milky Way / Universe | look | nothing | no verbs | flat particles |
| Campaign | pick side, spend points | bar moves | one bar, no missions, no unlocks | sheets fine |

Screenshots for this audit were taken at phone size at every scale; the graphics bar in ADR 0049 is judged the same way.
