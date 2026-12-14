// Campaign mode through the browser boundary (ADR 0045): sim.js goals() reader over the real
// Rust wasm. Run scripts/build-web-sim.sh first if web/prototype/sim/ws_wasm.wasm is missing.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const wasmPath = path.join(__dirname, '../../web/prototype/sim/ws_wasm.wasm');
const load = async seed => (await import('../../web/prototype/sim.js')).loadSim(fs.readFileSync(wasmPath), seed);
const LAGOS = [6.5, 3.4], LONDON = [51.5, -0.1];

test('no campaign: goals() is null and the sandbox casts freely', async () => {
  const sim = await load(3);
  assert.equal(sim.goals(), null);
  assert.ok(sim.castOutbreak(...LONDON) > 0);
  assert.deepEqual(sim.campaignCast('aid', ...LAGOS), {error: 'no-campaign'});
});

test('an Order campaign starts with 5 points and only Aid', async () => {
  const sim = await load(5);
  assert.equal(sim.campaignStart('order'), true);
  const g = sim.goals();
  assert.equal(g.side, 'order');
  assert.equal(g.outcome, 'playing');
  assert.equal(g.points, 5);
  assert.equal(g.maxPoints, 9);
  assert.equal(g.dayLimit, 365);
  assert.deepEqual(g.costs, {outbreak: 3, disaster: 2, aid: 2});
  assert.deepEqual(sim.campaignCast('outbreak', ...LAGOS), {error: 'wrong-side'});
  assert.ok(sim.campaignCast('aid', ...LAGOS).place > 0);
  assert.equal(sim.goals().points, 3);
});

test('the free casts obey the campaign: refused casts return 0 and spend nothing', async () => {
  const sim = await load(5);
  sim.campaignStart('disorder');
  assert.equal(sim.aid(...LAGOS), 0, 'Disorder cannot aid');
  assert.ok(sim.castOutbreak(...LONDON) > 0);
  assert.equal(sim.goals().points, 2);
  assert.equal(sim.castOutbreak(...LAGOS), 0, 'outbreak costs 3');
  assert.equal(sim.goals().points, 2);
});

test('stepping earns points, runs the world, and a finished campaign says so', async () => {
  const sim = await load(11);
  sim.campaignStart('order');
  sim.step(12);
  const g = sim.goals();
  assert.equal(g.points, 6);
  assert.equal(g.daysPlayed, 12);
  const kinds = sim.newEvents(sim.snapshot().eventCount).map(e => e.kind);
  assert.ok(kinds.includes('world_strikes'), kinds.join(','));
  sim.step(365);
  assert.equal(sim.goals().outcome, 'lost', 'an idle defender loses');
  assert.deepEqual(sim.campaignCast('aid', ...LAGOS), {error: 'finished'});
  sim.campaignEnd();
  assert.equal(sim.goals(), null);
});

test('reset ends the campaign', async () => {
  const sim = await load(2);
  sim.campaignStart('disorder');
  sim.reset();
  assert.equal(sim.goals(), null);
});
