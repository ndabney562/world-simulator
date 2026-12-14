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
  sim.micro.open(12, 1, 40000, 1, 77);
  sim.micro.step(15000);
  sim.aid(40.63, -74.02); // Aid reaches New York (city 1): 20 days of it
  sim.micro.conditions(0, 0, 1);
  sim.micro.step(20000);
  assert.equal(sim.micro.snapshot().aidDays, 20);
  assert.equal(sim.micro.hash(), 4135952352354379081n);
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
  sim.micro.open(3, 1, 60000, 1);
  sim.micro.step(3000);
  assert.equal(sim.micro.snapshot().antibodyCount, 0);
  sim.aid(40.63, -74.02);
  sim.micro.conditions(0, 0, 1);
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
