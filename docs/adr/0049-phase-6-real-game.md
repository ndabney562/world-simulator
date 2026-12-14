# ADR 0049: Phase 6, make it a real game

- Status: Accepted
- Date: 2026-12-14
- Decided by: Claude under the [standing delegation](../process/human-approval-gates.md#standing-delegation-2026-10-29), from Noah's answer of 2026-12-14
- Builds on: [ADR 0041](0041-secular-global-world-simulator.md), [ADR 0042](0042-outbreak-and-disaster-engine.md), [ADR 0044](0044-web-front-end-and-wasm-sim.md), [ADR 0045](0045-campaign-mode.md), [ADR 0046](0046-micro-scales.md)
- Evidence: [player audit 2026-12-14](../verification/2026-12-14-player-audit.md)

## Context
Noah, 2026-12-14, asked what makes it suck most, picked "a) no clear goal / nothing to do" and "d) nothing reacts when you use them". Then, in his words: "I don't like that you've prioritized 12 cities so heavily in the simulator. All sections feel completely underdeveloped and I want you to make this app better in every way. It's just truly horrible right now. You can barely do anything and the things you can do are fucking boring. The graphics are still mediocre and nowhere close to the quality needed. You have not come close to meeting a finished product."

The audit agrees: every cast snaps to one of 12 cities, there are three verbs and they work on one of nine scales, a cast has no impact, sound or lasting mark, and only the Google photoreal tiles look finished.

Every Phase 1 to 5 milestone was ticked against technical goals. That was the error: no milestone measured fun.

## Decision
Phase 6 replaces "it renders and simulates" with "it plays". Six workstreams, each shipped as its own PRs, in this order of fun impact.

1. **The whole Earth is the board.** The 12-city planet model is replaced by real places covering every inhabited land area (Natural Earth populated places, public domain, a few thousand towns and cities with population, plus neighbour links over land and air links between big cities). A cast lands where you tap, on the nearest real place, and spreads outward from there. The 12 streets cities stay as the places you can walk in; they are no longer the game. Counters read people and places, never "x/12". Rust stays authoritative and deterministic; saves bump their version.
2. **Every action reacts (juice).** Each cast gets: an impact effect drawn on the real Earth (shockwave ring, fireball or splash particles, smoke or steam column, a scorch, flood or ash mark that stays for days), camera shake scaled by strength, a 60-120 ms hit-stop, synthesized sound (Web Audio, no licensed assets), floating numbers ("-12,400"), and visible spread: infected and burning places glow and pulse, and the next places to fall light up before they do. Streets react too: residents run, fall and gather.
3. **Many more verbs, on every scale.**
   - Globe and city: Outbreak (4 pathogens), Earthquake, Tsunami, Meteor, Wildfire, Hurricane, Flood, Volcano; Aid, Vaccine, Quarantine, Rain (puts out fire), Miracle (heals a place).
   - Streets and Person: Smite (lightning on one person), Bless (heal one), Infect (patient zero), Panic, Calm, Pick up and drop a person.
   - Cell and Virus: you play the fight: tap to fire antibodies or to make virions break in, with a score.
   - Space: fling an asteroid or comet from space at Earth; it lands where you aim and becomes a Meteor strike.
4. **A goal loop.** Explore gets missions too. Every run has 3 visible missions at a time ("Reach 3 continents", "Save Lagos", "Kill 1 million in 30 days", "Bless 10 people in one street"), a score and stars at the end, and unlocks: new verbs are earned by playing, so the first minute has 3 verbs and the tenth has 15. The campaign keeps Order and Disorder and gains missions and score.
5. **Real depth in every section.** Each scale has something to do and something that changes because of what you did (scars on the city, panicked streets, a crowded cell, an impact crater seen from orbit).
6. **A graphics quality bar.**
   - Reference targets (quality bars, not things to copy): Google Earth for the globe (lit night side, city lights, clouds, atmosphere), Universe Sandbox for space (planets as lit spheres you can see, orbits, a bright sun), Plague Inc. for map readability of a spreading threat, WorldBox for verb feedback (every tap does something big and visible).
   - Globe: day and night lighting with city lights, atmosphere, clouds. Space: textured lit planets, orbit lines, sun glow. Person: stands on the real street under real light, never in a void. Cell: soft translucent tissue, not plastic spheres.
   - **Measured check:** every visible milestone ends with phone-size (402x874) screenshots of each scale before and after a cast, judged by a fresh reviewer agent that sees only the images and this rubric (readability, polish, does the action read as big, does anything look unfinished; 1-10 each). A scale passes at 7 or more on each line. Failing screens are fixed before the milestone is ticked.

### Rules for every Phase 6 PR
- Tests for new behaviour (Rust and node), an e2e part for every new verb or effect (counts of drawn effects, not timings), run through heavy-guard when the Mac is loaded.
- Frame budget: `tests/web/perf-profile.mjs --guard` stays green; effects are pooled and capped (phone budgets lower than desktop).
- Sound: synthesized in the page; a mute button; off until the first tap (browser rule).
- Publish to gh-pages after each merge (copy `web/prototype/` into `prototype/`, keep the root `tiles-config.js`), then judge the live screens.

## Consequences
- The 12-city sim and its campaign balance numbers are replaced; ADR 0045 and ADR 0047 balance tables are re-measured on the new board, and old saves are dropped with a message.
- More work per scale than before, and the reviewer gate can block a milestone on looks alone. That is the point.
- The AGENTS.md guardrail "Do not prematurely implement the city, planet, solar system ... or polished graphics" no longer holds for this project: those are now the product (Noah, 2026-12-14).
