// Living streets in the browser build (issue #221): the Rust street simulation through
// WebAssembly. Run scripts/build-web-sim.sh first if web/prototype/sim/ws_wasm.wasm is missing.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const web = path.join(__dirname, '../../web/prototype');
const load = async () => (await import('../../web/prototype/sim.js')).loadSim(fs.readFileSync(path.join(web, 'sim/ws_wasm.wasm')), 1);
const graph = city => JSON.parse(fs.readFileSync(path.join(web, `streets/${city}.json`), 'utf8'));

test('every modeled city has a real street graph that loads', async () => {
  const sim = await load();
  for (let city = 1; city <= 12; city++) {
    const g = graph(city);
    assert.equal(g.city, city);
    assert.match(g.source, /OpenStreetMap/);
    assert.ok(g.nodes.length / 2 >= 100, `${g.name}: ${g.nodes.length / 2} nodes`);
    assert.ok(g.streets.some(Boolean), `${g.name} has named streets`);
    assert.ok(sim.streets.load(city, g, 120), `${g.name} loads`);
    sim.streets.step(20000);
    const s = sim.streets.snapshot();
    assert.equal(s.city, city);
    assert.ok(s.moving > 30, `${g.name}: ${s.moving} walking`);
  }
});

test('the same scenario gives the same hash as the native Rust build', async () => {
  // Value asserted natively in core/crates/ws-wasm/src/streets.rs (the_bay_ridge_hash_matches_the_browser).
  const sim = await load();
  assert.ok(sim.streets.load(1, graph(1), 240, 77));
  sim.streets.step(30000);
  sim.streets.conditions(40000, 2000, 1, 3);
  sim.streets.step(20000);
  assert.equal(sim.streets.hash(), 13661099010801473040n);
});

test('planet conditions show in the street: sick, dead, fleeing, damage', async () => {
  const sim = await load();
  sim.streets.load(1, graph(1), 240, 3);
  sim.streets.step(15000);
  let s = sim.streets.snapshot();
  assert.equal(s.sick + s.dead + s.fleeing + s.damageCount, 0);
  sim.streets.conditions(10000, 0, 0, 0);
  s = sim.streets.snapshot();
  assert.equal(s.sick, 24);
  assert.equal(s.people.filter(p => p.health === 1).length, 24);
  sim.streets.conditions(10000, 1000, 2, 4);
  s = sim.streets.snapshot();
  assert.ok(s.disaster && s.damageCount > 0 && s.fleeing > 200 && s.dead === 8);
  const r = sim.streets.resident(s.people.find(p => p.health === 2).id);
  assert.equal(r.health, 'dead');
  assert.ok(r.name.includes(' ') && r.age > 0 && r.job.length > 2);
  assert.equal(sim.streets.resident(9999), null);
});
