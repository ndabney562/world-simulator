// Node WASM boundary test for Slice 1a Biome Flyer (core/crates/ws-exo via ws-wasm).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const wasmPath = path.join(__dirname, '../../web/prototype/sim/ws_wasm.wasm');
const load = async seed => (await import('../../web/prototype/sim.js')).loadSim(fs.readFileSync(wasmPath), seed);

test('sim.exo.eval exposes deterministic ws-exo Biome Flyer physics', async () => {
  const sim = await load(1);
  assert.ok(sim.exo && typeof sim.exo.eval === 'function', 'sim.exo.eval must be exported');

  const earth = sim.exo.eval(1.0, 1.225);
  assert.equal(earth.airborne, true);
  assert.equal(earth.verdict, 'airborne');
  assert.ok(Math.abs(earth.pReqW - 20.0) < 1e-6);
  assert.ok(Math.abs(earth.vMinMs - 7.5618) < 1e-3);

  const highG = sim.exo.eval(2.0, 1.225);
  assert.equal(highG.airborne, false);
  assert.equal(highG.verdict, 'power_exceeded');
  assert.ok(highG.vMinMs <= 12.0);
  assert.ok(Math.abs(highG.pReqW - 56.5685) < 1e-3);

  const thin = sim.exo.eval(0.3, 0.05);
  assert.equal(thin.airborne, false);
  assert.equal(thin.verdict, 'stall_exceeded');
  assert.ok(thin.vMinMs > 12.0);

  const both = sim.exo.eval(3.5, 0.05);
  assert.equal(both.airborne, false);
  assert.equal(both.verdict, 'both_exceeded');

  for (const [g, rho] of [[NaN, -1], [Infinity, 0], [-5, Infinity]]) {
    const out = sim.exo.eval(g, rho);
    assert.ok(Number.isFinite(out.vMinMs) && Number.isFinite(out.pReqW) && Number.isFinite(out.wingLoadingNm2));
    assert.ok(out.gClamped >= 0.10 && out.gClamped <= 3.50);
    assert.ok(out.rhoClamped >= 0.05 && out.rhoClamped <= 5.00);
  }
});

test('sim.exo.setPlanetEnv couples gravity/atmosphere into live Rust outbreak air spread and save/load', async () => {
  const earth = await load(9);
  const mars = await load(9);
  assert.equal(earth.exo.getPlanetEnv().airSpreadPermille, 1000);
  assert.equal(earth.exo.getPlanetEnv().habitability, 'breathable');

  const marsEnv = mars.exo.setPlanetEnv(0.38, 0.05);
  assert.equal(marsEnv.airSpreadPermille, 0);
  assert.equal(marsEnv.habitability, 'hostile');

  const everestRho = earth.exo.airDensityAtElevation(1.225, 8849);
  assert.ok(everestRho > 0.40 && everestRho < 0.46, `unexpected Everest density ${everestRho}`);

  earth.castOutbreak(-1.29, 36.82);
  mars.castOutbreak(-1.29, 36.82);
  earth.step(90);
  mars.step(90);
  assert.ok(earth.snapshot().flightCount > 0, 'Earth baseline outbreak launches air spread flights');
  assert.equal(mars.snapshot().flightCount, 0, 'Mars thin air grounds all air spread flights');

  const saved = mars.save();
  const replayed = await load(1);
  assert.deepEqual(replayed.load(saved), { ok: true });
  assert.equal(replayed.hash(), mars.hash());
  assert.equal(replayed.exo.getPlanetEnv().airSpreadPermille, 0);
  assert.equal(replayed.exo.getPlanetEnv().habitability, 'hostile');

  // Campaigns reset planet physics to Earth baseline and block env tampering.
  const camp = await load(9);
  camp.exo.setPlanetEnv(0.38, 0.05);
  assert.equal(camp.campaignStart('order'), true);
  assert.equal(camp.exo.getPlanetEnv().airSpreadPermille, 1000);
  const blocked = camp.exo.setPlanetEnv(0.38, 0.05);
  assert.equal(blocked.gClamped, 1.0);
  assert.equal(blocked.airSpreadPermille, 1000);
});
