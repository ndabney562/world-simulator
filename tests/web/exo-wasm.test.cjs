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
