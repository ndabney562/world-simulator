// Pathogen names, looks and zoom limits (ADR 0047): the pure page side. The spread and lethality
// numbers are Rust's (core/crates/ws-sim/src/pathogen.rs) and tested there.
const test = require('node:test');
const assert = require('node:assert');
const rules = () => import('../../web/prototype/pathogen-rules.js');

test('four pathogens, tags match the Rust order, each with its own colours', async () => {
  const {PATHOGEN_NAMES, PATHOGEN_INFO, pathogenOf} = await rules();
  assert.deepEqual(PATHOGEN_NAMES, ['virus', 'bacterium', 'fungus', 'prion']);
  PATHOGEN_NAMES.forEach((n, i) => { assert.equal(PATHOGEN_INFO[n].tag, i); assert.equal(pathogenOf(i), n); });
  assert.equal(pathogenOf(99), 'virus');
  const colours = PATHOGEN_NAMES.map(n => PATHOGEN_INFO[n].free);
  assert.equal(new Set(colours).size, 4);
});

test('you can zoom to one particle but never inside it', async () => {
  const {minLFor, stopLFor} = await rules();
  assert.equal(minLFor('virus'), -7.2, 'the virus keeps ADR 0046');
  assert.ok(minLFor('bacterium') > -6.3 && minLFor('bacterium') < -5.9);
  assert.ok(minLFor('fungus') > minLFor('bacterium'));
  assert.equal(minLFor('prion'), -7.2, 'bounded by the narrowest view');
  assert.equal(stopLFor('virus'), -6.6);
  for (const n of ['bacterium', 'fungus', 'prion']) assert.ok(stopLFor(n) >= minLFor(n), `${n}: the ruler stop is reachable`);
});

test('the nearest modelled city to any point, anywhere on Earth', async () => {
  const {nearestCity, cityPathogen, nounFor, hostKey} = await rules();
  const cities = [{id: 1, lat: 40.7, lon: -74, infected: 0, pathogen: 'virus'}, {id: 2, lat: 51.5, lon: -0.1, infected: 5, pathogen: 'fungus'}];
  assert.equal(nearestCity(cities, 48, 2).city.id, 2);
  assert.equal(nearestCity(cities, -30, -60).city.id, 1);
  assert.equal(nearestCity([], 0, 0), null);
  assert.equal(cityPathogen(cities[1]), 'fungus');
  assert.equal(cityPathogen(cities[0]), 'virus');
  assert.equal(nounFor('bacterium', 1), 'bacterium');
  assert.equal(nounFor('bacterium', 5), 'bacteria');
  assert.notEqual(hostKey(1, 0), hostKey(2, 0));
  assert.notEqual(hostKey(1, 0), hostKey(1, 1));
});

test('the info line names what the host carries', async () => {
  const {infoLine, palette} = await import('../../web/prototype/micro-rules.js');
  assert.equal(infoLine({health: 1, live: 12, bound: 6, aidDays: 0, pathogen: 'bacterium'}), '12 bacteria · 6 inside the cell · sick');
  assert.equal(infoLine({health: 0, live: 1, aidDays: 0, pathogen: 'fungus'}), '1 spore drifting by · healthy cell');
  assert.notEqual(palette(0, 'prion').virion, palette(0, 'virus').virion);
  assert.equal(palette(2, 'prion').virion, palette(2, 'virus').virion, 'the dead are grey whatever killed them');
});

test('host shares count the dead among everyone the city had (Codex P2, PR #240)', async () => {
  const {hostShares} = await rules();
  // 100 survivors and 100 dead: half the residents are dead, not all of them.
  assert.deepEqual(hostShares({population: 100, dead: 100, infected: 0}), {infectedPpm: 0, deadPpm: 500000});
  assert.deepEqual(hostShares({population: 900, dead: 100, infected: 90}), {infectedPpm: 90000, deadPpm: 100000});
  assert.deepEqual(hostShares({population: 0, dead: 0, infected: 0}), {infectedPpm: 0, deadPpm: 0});
  assert.deepEqual(hostShares(null), {infectedPpm: 0, deadPpm: 0});
});
