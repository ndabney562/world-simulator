// The browser loads the real Rust planet simulation (ADR 0044). Run scripts/build-web-sim.sh first
// if web/prototype/sim/ws_wasm.wasm is missing.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const wasmPath = path.join(__dirname, '../../web/prototype/sim/ws_wasm.wasm');
const load = async seed => (await import('../../web/prototype/sim.js')).loadSim(fs.readFileSync(wasmPath), seed);

test('a tap seeds the nearest city and the outbreak spreads', async () => {
  const sim = await load(42);
  const before = sim.snapshot();
  assert.equal(before.infected, 0);
  const city = sim.castOutbreak(40.70, -73.95); // Brooklyn
  const nyc = before.cities.find(c => Math.abs(c.lat - 40.625) < 0.01);
  assert.equal(city, nyc.id);
  sim.step(120);
  const after = sim.snapshot();
  assert.ok(after.cities.filter(c => c.infected > 0 || c.dead > 0).length > 1);
  assert.equal(after.day, 120);
  assert.equal(after.infected, after.cities.reduce((s, c) => s + c.infected, 0));
});

test('same seed and commands give the same state hash', async () => {
  const run = async () => { const s = await load(9); s.castOutbreak(51.5, -0.1); s.step(30); s.disaster(-33.9, 151.2); s.step(30); return s.hash(); };
  assert.equal(await run(), await run());
});

test('the state hash matches the Rust u64 hash (both halves unsigned)', async () => {
  // Values from PlanetSimulation::new(seed).snapshot().state_hash in Rust; seed 4 has a low half
  // above 2^31, which a signed i32 conversion turned negative.
  assert.equal((await load(4)).hash(), 17535434132136658214n);
  assert.equal((await load(9)).hash(), 11603892793968424596n);
});

test('events come back as text with causal kinds', async () => {
  const sim = await load(1);
  sim.castOutbreak(48.85, 2.35);
  const evs = sim.newEvents(sim.snapshot().eventCount);
  assert.equal(evs[0].kind, 'pandemic_started');
  assert.ok(evs.some(e => e.kind === 'pandemic_outbreak'));
  assert.deepEqual(sim.newEvents(sim.snapshot().eventCount), []);
});
