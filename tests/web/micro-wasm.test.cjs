// Micro scales in the browser build (issue #227, ADR 0046): the Rust micro sim through
// WebAssembly. Run scripts/build-web-sim.sh first if web/prototype/sim/ws_wasm.wasm is missing.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const web = path.join(__dirname, '../../web/prototype');
const load = async () => (await import('../../web/prototype/sim.js')).loadSim(fs.readFileSync(path.join(web, 'sim/ws_wasm.wasm')), 20261213);

test('the same scenario gives the same hash as the native Rust build', async () => {
  // Value asserted natively in core/crates/ws-wasm/src/micro.rs (the_micro_hash_matches_the_browser).
  const sim = await load();
  const ny = sim.nearestPlace(40.63, -74.02); // New York on the place board (ADR 0050)
  sim.micro.open(12, 1, 40000, ny, 77);
  sim.micro.step(15000);
  assert.equal(sim.aid(40.63, -74.02), ny); // Aid reaches New York: 20 days of it
  sim.micro.conditions(0, 0, ny);
  sim.micro.step(20000);
  assert.equal(sim.micro.snapshot().aidDays, 20);
  assert.equal(sim.micro.hash(), 3043693475725938005n);
});

test('healthy hosts show a few virions, sick ones many, the dead keep them still', async () => {
  const sim = await load();
  assert.equal(sim.micro.snapshot(), null, 'nothing open');
  sim.micro.open(1, 0, 0, 1);
  let s = sim.micro.snapshot();
  assert.equal(s.live, 4);
  assert.equal(s.virions.length, 4);
  sim.micro.open(1, 1, 60000, 1);
  s = sim.micro.snapshot();
  assert.equal(s.live, 36);
  assert.ok(s.bound >= 18);
  sim.micro.conditions(2, 60000, 1);
  const before = JSON.stringify(sim.micro.snapshot().virions);
  sim.micro.step(5000);
  assert.equal(JSON.stringify(sim.micro.snapshot().virions), before, 'the dead are still');
  assert.equal(sim.micro.snapshot().health, 2);
});

test('aid sends antibodies that neutralise virions', async () => {
  const sim = await load();
  const ny = sim.nearestPlace(40.63, -74.02);
  sim.micro.open(3, 1, 60000, ny);
  sim.micro.step(3000);
  assert.equal(sim.micro.snapshot().antibodyCount, 0);
  sim.aid(40.63, -74.02);
  sim.micro.conditions(0, 0, ny);
  sim.micro.step(4000);
  let s = sim.micro.snapshot();
  assert.equal(s.antibodyCount, 24); assert.equal(s.antibodies.length, 24);
  sim.micro.step(60000);
  s = sim.micro.snapshot();
  assert.equal(s.live, 4);
  assert.ok(s.neutralisedTotal >= 30, `${s.neutralisedTotal} neutralised`);
  sim.micro.close();
  assert.equal(sim.micro.snapshot(), null);
});

test('a place without streets gets a plausible host from the Rust pick (ADR 0048)', async () => {
  const sim = await load();
  const clean = Array.from({length: 40}, (_, k) => sim.micro.pick(k, 0, 0));
  assert.ok(clean.every(h => h.health === 0), 'a clean city has only well hosts');
  const sick = Array.from({length: 40}, (_, k) => sim.micro.pick(k, 1000000, 0));
  assert.ok(sick.every(h => h.health === 1), 'an all-sick city has only sick hosts');
  assert.deepEqual(sim.micro.pick(7, 50000, 1000), sim.micro.pick(7, 50000, 1000), 'deterministic');
  assert.notDeepEqual(sim.micro.pick(7, 50000, 1000), sim.micro.pick(8, 50000, 1000), 'each pick can be someone new');
  const h = sim.micro.pick(3, 0, 0);
  assert.equal(h.female, (h.resident & 1) === 1, 'odd residents are women');
});

test('each pathogen opens with its own particles and tag', async () => {
  const sim = await load();
  const live = [];
  for (const [i, name] of ['virus', 'bacterium', 'fungus', 'prion'].entries()) {
    sim.micro.open(2, 1, 50000, 1, 9, i);
    const s = sim.micro.snapshot();
    assert.equal(s.pathogen, name);
    live.push(s.live);
  }
  assert.deepEqual(live, [36, 19, 12, 36]);
  assert.equal(sim.micro.hash() > 0n, true);
});

test('an outbreak cast with a pathogen shows in the planet snapshot', async () => {
  const sim = await load();
  const id = sim.castOutbreak(40.63, -74.02, 1);
  const ny = sim.snapshot().place(id);
  assert.equal(ny.name, 'New York');
  assert.equal(ny.pathogen, 'bacterium');
  assert.ok(ny.infected > 0);
  sim.reset(5);
  sim.castOutbreak(40.63, -74.02);
  assert.equal(sim.snapshot().place(id).pathogen, 'virus', 'the default is the virus');
});
