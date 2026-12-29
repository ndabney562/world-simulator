// Unit tests for Slice 1a Biome Flyer challenge rules (web/prototype/biome-flyer-rules.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const urlOf = rel => pathToFileURL(path.resolve(__dirname, '../../', rel)).href;
const wasmPath = path.join(__dirname, '../../web/prototype/sim/ws_wasm.wasm');

test('biome flyer rules start power-exceeded, react to gravity/density, and reset cleanly', async () => {
  const { loadSim } = await import(urlOf('web/prototype/sim.js'));
  const {
    FLYER_FIXTURE,
    VERDICT_LABELS,
    createFlyerChallengeState,
    applyFlyerInputs,
    retryFlyerChallenge,
    formatVerdictLabel,
  } = await import(urlOf('web/prototype/biome-flyer-rules.js'));

  const sim = await loadSim(fs.readFileSync(wasmPath), 1);
  const evalFn = (g, rho) => sim.exo.eval(g, rho);

  assert.equal(FLYER_FIXTURE.startG, 2.0);
  assert.equal(FLYER_FIXTURE.startRho, 1.225);
  assert.match(FLYER_FIXTURE.provenance, /Hypothetical 2 kg Flyer/);
  assert.match(FLYER_FIXTURE.provenance, /O₂ fixed 21%/);

  const initial = createFlyerChallengeState(evalFn);
  assert.equal(initial.gEarth, 2.0);
  assert.equal(initial.rhoAir, 1.225);
  assert.equal(initial.outcome.verdict, 'power_exceeded');
  assert.equal(initial.outcome.airborne, false);
  assert.equal(formatVerdictLabel(initial.outcome.verdict), VERDICT_LABELS.power_exceeded);
  assert.equal(initial.attempts, 0);

  const earth = applyFlyerInputs(initial, 1.0, 1.225, evalFn);
  assert.equal(earth.outcome.verdict, 'airborne');
  assert.equal(earth.outcome.airborne, true);
  assert.equal(earth.solvedOnce, true);
  assert.equal(formatVerdictLabel(earth.outcome.verdict), 'AIRBORNE');

  const stall = applyFlyerInputs(earth, 0.3, 0.05, evalFn);
  assert.equal(stall.outcome.verdict, 'stall_exceeded');
  assert.equal(stall.outcome.airborne, false);
  assert.equal(formatVerdictLabel(stall.outcome.verdict), 'GROUNDED (Stall Speed Exceeded)');

  const retried = retryFlyerChallenge(evalFn);
  assert.equal(retried.gEarth, 2.0);
  assert.equal(retried.rhoAir, 1.225);
  assert.equal(retried.outcome.verdict, 'power_exceeded');
  assert.equal(retried.outcome.airborne, false);
  assert.equal(retried.solvedOnce, false);
});
