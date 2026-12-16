// Micro scales rules (issue #227, ADR 0046): widths in plain words down to nanometres, the
// person range and zoom maths, who to follow, layers by zoom and the info line.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const rules = () => import('../../web/prototype/micro-rules.js');
const app = fs.readFileSync(path.join(__dirname, '../../web/prototype/app.js'), 'utf8');

test('widths read in plain words from nanometres to light-years', async () => {
  const {fmtWidth} = await rules();
  assert.equal(fmtWidth(1.2e-7), '120 nm across');
  assert.equal(fmtWidth(2e-5), '20 µm across');
  assert.equal(fmtWidth(2.5e-6), '2.5 µm across');
  assert.equal(fmtWidth(5e-3), '5.0 mm across');
  assert.equal(fmtWidth(0.25), '25 cm across');
  assert.equal(fmtWidth(2), '2.0 m across');
  assert.equal(fmtWidth(4000), '4.0 km across');
  assert.match(fmtWidth(1e21), /thousand light-years/);
});

test('range and visible width convert both ways', async () => {
  const {LForRange, rangeForL} = await rules();
  const hfov = Math.PI / 3;
  for (const L of [-6.6, -4.6, 0.3, 1.2]) assert.ok(Math.abs(LForRange(rangeForL(L, hfov), hfov) - L) < 1e-9);
  // 60 degrees wide: the view is 2 tan(30 deg) = 1.155 times the range across.
  assert.ok(Math.abs(10 ** LForRange(10, hfov) - 11.547) < 1e-3);
});

test('the person to follow: the selected one if on screen, else the one nearest the middle', async () => {
  const {pickResident} = await rules();
  const on = [{id: 4, x: 10, y: 10}, {id: 7, x: 210, y: 190}, {id: 9, x: 400, y: 300}];
  assert.equal(pickResident(on, 400, 400), 7);
  assert.equal(pickResident(on, 400, 400, 9), 9);
  assert.equal(pickResident(on, 400, 400, 3), 7, 'a selected resident off screen is not followed');
  assert.equal(pickResident([], 400, 400), -1);
});

test('tiny things keep a minimum size on screen but never shrink below real size', async () => {
  const {shownSize, worldPerPx, VIRION_R_UM, MIN_VIRION_PX} = await rules();
  const fovy = Math.PI / 3;
  // From a cell's width away (40 um) a 0.06 um virion would be under a pixel: it is drawn at 4 px.
  const far = shownSize(VIRION_R_UM, MIN_VIRION_PX, 40, fovy, 800);
  assert.ok(Math.abs(far - MIN_VIRION_PX * worldPerPx(40, fovy, 800)) < 1e-12);
  // Up close it is its real size.
  assert.equal(shownSize(VIRION_R_UM, MIN_VIRION_PX, 0.2, fovy, 800), VIRION_R_UM);
});

test('layers by zoom: skin, then tissue, then cells; focus moves to the virion at the bottom', async () => {
  const {layers, focusBlend} = await rules();
  assert.deepEqual(layers(0), {skin: 1, tissue: 0, cells: 0});
  const deep = layers(-4.6);
  assert.equal(deep.skin, 0); assert.equal(deep.tissue, 1); assert.equal(deep.cells, 1);
  assert.equal(focusBlend(-4.6), 0);
  assert.equal(focusBlend(-6.6), 1);
});

test('palette: dead is grey, sick shows bound virions, well is plain', async () => {
  const {palette} = await rules();
  const grey = c => { const r = c >> 16, g = (c >> 8) & 255, b = c & 255; return Math.max(r, g, b) - Math.min(r, g, b) < 24; };
  const dead = palette(2);
  for (const k of ['virion', 'bound', 'cell', 'focus']) assert.ok(grey(dead[k]), `dead ${k} is grey`);
  assert.notEqual(palette(1).bound, palette(1).virion);
  assert.equal(palette(0).bound, palette(0).virion);
});

test('the info line says what the Rust micro sim counts', async () => {
  const {infoLine} = await rules();
  assert.equal(infoLine(null), '');
  assert.equal(infoLine({health: 0, live: 5, aidDays: 0}), '5 virions drifting by · healthy cell');
  assert.equal(infoLine({health: 1, live: 30, bound: 12, aidDays: 0}), '30 virions · 12 inside the cell · sick');
  assert.equal(infoLine({health: 1, live: 9, aidDays: 3, antibodyCount: 24, neutralisedTotal: 21}), 'Aid: 24 antibodies hunting · 9 virions left · 21 neutralised');
  assert.equal(infoLine({health: 2, live: 1}), '1 virion, still: this person has died');
});

test('the ruler names Human, Cell and Virus and reaches the micro floor', async () => {
  const {MICRO_MIN_L, PERSON_MAX_L} = await rules();
  assert.match(app, /name: 'Human', key: 'Human'/);
  assert.match(app, /name: 'Cell', key: 'Cell'/);
  assert.match(app, /name: 'Virus', key: 'Pathogen'/);
  assert.ok(!/off: true/.test(app), 'no scale stop is marked coming soon');
  assert.match(app, /MIN_L = MICRO_MIN_L/);
  assert.ok(MICRO_MIN_L < -6.6 && PERSON_MAX_L > 0.3);
});

test('the figure walks: legs and arms swing opposite, still when standing or dead', async () => {
  const {walkPose} = await rules();
  const w = walkPose(Math.PI / 2, 1.2, 0);
  assert.ok(w.legL > 0.4 && w.legR < -0.4, 'legs swing opposite');
  assert.ok(Math.sign(w.armL) === Math.sign(w.legR), 'each arm swings with the other leg');
  const still = walkPose(1, 0, 0);
  assert.equal(still.legL, 0); assert.equal(still.armR, 0);
  const dead = walkPose(Math.PI / 2, 1.2, 2);
  assert.equal(dead.legL, 0); assert.equal(dead.bob, 0);
  assert.ok(walkPose(Math.PI / 2, 1.2, 1).lean > w.lean, 'the sick walk hunched');
});

test('figure colours: steady per person, tinged when sick, grey when dead', async () => {
  const {figureColours} = await rules();
  assert.deepEqual(figureColours(5, 0), figureColours(5, 0));
  assert.notDeepEqual(figureColours(5, 0), figureColours(6, 0));
  assert.notEqual(figureColours(5, 1).skin, figureColours(5, 0).skin);
  const d = figureColours(5, 2), grey = c => { const r = c >> 16, g = (c >> 8) & 255, b = c & 255; return Math.max(r, g, b) - Math.min(r, g, b) < 30; };
  for (const v of Object.values(d)) assert.ok(grey(v), `dead colour ${v.toString(16)} is grey`);
});

test('figure colours: Arcade status colours, the same rule for icons and figures', async () => {
  const {figureColours, sickColourFor, SICK_BY_PATHOGEN, ARCADE} = await rules();
  assert.equal(figureColours(3, 1).shirt, ARCADE.sick, 'the sick wear sick green by default (virus)');
  assert.equal(figureColours(3, 1, false, 0, 'bacterium').shirt, SICK_BY_PATHOGEN.bacterium, 'bacterium wears acid gold');
  assert.equal(figureColours(3, 1, false, 0, 'fungus').shirt, SICK_BY_PATHOGEN.fungus, 'fungus wears spore violet');
  assert.equal(figureColours(3, 1, false, 0, 'prion').shirt, SICK_BY_PATHOGEN.prion, 'prion wears icy cyan');
  assert.equal(sickColourFor('unknown'), ARCADE.sick, 'unknown pathogen falls back safely');
  assert.equal(figureColours(3, 0, true).shirt, ARCADE.fleeing, 'people fleeing wear warning orange');
  assert.notEqual(figureColours(3, 2, true).shirt, ARCADE.fleeing, 'the dead stay grey');
  const shirts = new Set(Array.from({length: 8}, (_, i) => figureColours(0, 0, false, i).shirt));
  assert.equal(shirts.size, 8, 'eight shirt colours');
  assert.ok(!shirts.has(ARCADE.sick) && !shirts.has(ARCADE.fleeing), 'no healthy shirt looks sick or fleeing');
});

test('shirts: well mixed, and neighbours never wear the same colour', async () => {
  const {shirtOf, mixShirts, NEIGHBOUR_M} = await rules();
  // Every eighth resident used to share a shirt (id % 8); now each colour is used about evenly
  // and ids 8 apart differ more often than not.
  const counts = Array(8).fill(0); for (let i = 0; i < 240; i++) counts[shirtOf(i)]++;
  assert.ok(Math.min(...counts) >= 18 && Math.max(...counts) <= 42, `even spread ${counts}`);
  let same = 0; for (let i = 0; i < 232; i++) if (shirtOf(i) === shirtOf(i + 8)) same++;
  assert.ok(same < 60, `ids 8 apart rarely match (${same} of 232)`);
  // A crowd: 40 people on a 30 m patch (a busy pavement), nearest first. Nobody within NEIGHBOUR_M of
  // someone shares their shirt, and the result is stable from frame to frame.
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const people = Array.from({length: 40}, (_, i) => ({id: i * 8, p: {x: rnd() * 30, y: rnd() * 30, z: 0}}));
  const shirts = mixShirts(people);
  const near = (a, b) => Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y) < NEIGHBOUR_M;
  let pairs = 0;
  for (let i = 0; i < people.length; i++) for (let j = 0; j < i; j++) if (near(people[i], people[j])) {
    pairs++;
    assert.notEqual(shirts.get(people[i].id), shirts.get(people[j].id), `neighbours ${people[i].id} and ${people[j].id}`);
  }
  assert.ok(pairs >= 10, `the crowd has neighbours to test (${pairs} pairs)`);
  assert.deepEqual([...mixShirts(people, new Map(shirts))], [...shirts], 'a second frame changes nobody');
  // The nearer of two clashing neighbours keeps their shirt.
  const a = {id: 0, p: {x: 0, y: 0, z: 0}}, b = {id: 8, p: {x: 1, y: 0, z: 0}};
  const s2 = mixShirts([a, b], new Map([[0, 2], [8, 2]]));
  assert.equal(s2.get(0), 2); assert.notEqual(s2.get(8), 2);
});

test('crowd tiers: nearest full figures, then simple ones, within budget and range', async () => {
  const {figureTiers, crowdBudget, CROWD} = await rules();
  const cands = Array.from({length: 60}, (_, i) => ({id: i, dist: 5 + i * 4})); // 5 m .. 241 m
  const t = figureTiers(cands, {full: 4, simple: 6});
  const full = [...t].filter(([, k]) => k === 'full').map(([id]) => id), simple = [...t].filter(([, k]) => k === 'simple').map(([id]) => id);
  assert.deepEqual(full, [0, 1, 2, 3], 'the nearest four are full figures');
  assert.deepEqual(simple, [4, 5, 6, 7, 8, 9], 'the next six are simple');
  // Range limits hold even with budget to spare.
  const wide = figureTiers(cands, {full: 100, simple: 100});
  for (const [id, k] of wide) assert.ok(cands[id].dist < (k === 'full' ? CROWD.fullM : CROWD.simpleM), `${id} ${k} in range`);
  assert.ok(!wide.has(59), 'far residents keep their icon');
  // A resident already drawn keeps their tier a little past the edge (no flicker).
  const edge = [{id: 1, dist: CROWD.fullM + 2}];
  assert.equal(figureTiers(edge, {full: 1, simple: 1}).get(1), 'simple');
  assert.equal(figureTiers(edge, {full: 1, simple: 1}, new Map([[1, 'full']])).get(1), 'full');
  // A phone draws fewer figures than a desktop, at most a few dozen full ones.
  assert.ok(crowdBudget(true).full < crowdBudget(false).full && crowdBudget(false).full <= 36);
});
