// The browser loads the real Rust planet simulation (ADR 0044) over the whole Earth's places
// (ADR 0050). Run scripts/build-web-sim.sh first if web/prototype/sim/ws_wasm.wasm is missing.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const wasmPath = path.join(__dirname, '../../web/prototype/sim/ws_wasm.wasm');
const load = async seed => (await import('../../web/prototype/sim.js')).loadSim(fs.readFileSync(wasmPath), seed);

test('the place table covers the world, with names and countries', async () => {
  const sim = await load(1);
  const t = sim.places;
  assert.ok(t.count >= 2000 && t.count <= 4000, `${t.count} places`);
  assert.ok(t.countries.length >= 200);
  assert.equal(new Set(t.continent).size >= 6, true);
  const id = sim.nearestPlace(-1.29, 36.82);
  assert.equal(sim.placeLabel(id), 'Nairobi, Kenya');
  assert.equal(t.names[id - 1], 'Nairobi');
  const {nearestPlace} = await import('../../web/prototype/sim.js');
  assert.equal(nearestPlace(t, -1.29, 36.82).id, id, 'the page lookup agrees with Rust');
});

test('a tap seeds the real place under it and the outbreak spreads to its neighbours', async () => {
  const sim = await load(42);
  const before = sim.snapshot();
  assert.equal(before.infected, 0);
  assert.equal(before.placesReached, 0);
  const id = sim.castOutbreak(-12.05, -77.04); // Lima
  assert.equal(sim.placeName(id), 'Lima');
  sim.step(45);
  const after = sim.snapshot();
  assert.equal(after.day, 45);
  let sum = 0, hit = 0;
  for (let i = 0; i < after.placeCount; i++) { sum += after.data[i * 6 + 1]; if (after.data[i * 6 + 1] > 0 || after.data[i * 6 + 2] > 0) hit++; }
  assert.equal(after.infected, sum);
  assert.ok(hit > 3, `${hit} places hit`);
  assert.ok(after.placesReached >= hit && after.countriesReached >= 1 && after.continentsReached >= 1);
  assert.ok(after.place(id).reached);
});

test('same seed and commands give the same state hash', async () => {
  const run = async () => { const s = await load(9); s.castOutbreak(51.5, -0.1); s.step(30); s.disaster(-33.9, 151.2); s.step(30); return s.hash(); };
  assert.equal(await run(), await run());
});

test('the state hash matches the Rust u64 hash (both halves unsigned)', async () => {
  // Values from PlanetSimulation::new(seed).snapshot().state_hash in Rust (ws-sim tests/planet.rs
  // asserts the same numbers); seed 1's low half is above 2^31, which a signed i32 turned negative.
  assert.equal((await load(1)).hash(), 4944433665854951489n);
  assert.equal((await load(9)).hash(), 1503254016848478403n);
});

test('events come back as text with causal kinds', async () => {
  const sim = await load(1);
  sim.castOutbreak(48.85, 2.35);
  const evs = sim.newEvents(sim.snapshot().eventCount);
  assert.equal(evs[0].kind, 'pandemic_started');
  assert.ok(evs.some(e => e.kind === 'pandemic_outbreak'));
  assert.deepEqual(sim.newEvents(sim.snapshot().eventCount), []);
});

test('air spread arrives in the snapshot as flights between real places', async () => {
  const sim = await load(3);
  sim.castOutbreak(35.66, 139.70); // Tokyo, a hub
  sim.step(40);
  const s = sim.snapshot();
  assert.ok(s.flights.length > 0, 'something flew');
  for (const f of s.flights) assert.ok(f.from >= 1 && f.to <= s.placeCount && f.day <= s.day);
});
