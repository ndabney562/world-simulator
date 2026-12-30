// Unit tests for integrated World Simulator Planet Physics & Biome Flyer rules (web/prototype/biome-flyer-rules.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const urlOf = rel => pathToFileURL(path.resolve(__dirname, '../../', rel)).href;
const wasmPath = path.join(__dirname, '../../web/prototype/sim/ws_wasm.wasm');

test('biome flyer rules couple with Rust planet physics, elevation density, and atmosphere visuals', async () => {
  const { loadSim } = await import(urlOf('web/prototype/sim.js'));
  const {
    FLYER_FIXTURE,
    FLYER_PRESETS,
    SPACE_BODY_PHYSICS,
    VERDICT_LABELS,
    computeAtmosphereVisuals,
    createFlyerChallengeState,
    applyFlyerInputs,
    estimateElevationM,
    formatAirTravel,
    formatHabitability,
    formatVerdictLabel,
    isEarthBaseline,
    isPresetMatch,
    retryFlyerChallenge,
  } = await import(urlOf('web/prototype/biome-flyer-rules.js'));

  const sim = await loadSim(fs.readFileSync(wasmPath), 1);
  const evalFn = (g, rho) => sim.exo.eval(g, rho);

  assert.equal(FLYER_FIXTURE.earthG, 1.0);
  assert.equal(FLYER_FIXTURE.earthRho, 1.225);
  assert.match(FLYER_FIXTURE.provenance, /Hypothetical 2 kg Flyer/);
  assert.match(FLYER_FIXTURE.provenance, /O₂ fixed 21%/);

  // Earth baseline starts airborne, breathable, 1.00x air travel, and untouched sky visuals.
  const initial = createFlyerChallengeState(evalFn);
  assert.equal(initial.gEarth, 1.0);
  assert.equal(initial.rhoAir, 1.225);
  assert.equal(initial.outcome.verdict, 'airborne');
  assert.equal(initial.outcome.airborne, true);
  assert.equal(initial.outcome.habitability, 'breathable');
  assert.equal(initial.outcome.airSpreadPermille, 1000);
  assert.equal(isEarthBaseline(initial.gEarth, initial.rhoAir), true);
  assert.equal(formatAirTravel(initial.outcome.airSpreadMultiplier), 'Air ×1.00');
  assert.equal(formatHabitability('breathable').label, 'Breathable');
  assert.equal(computeAtmosphereVisuals({ gEarth: 1.0, rhoAir: 1.225 }).customSky, false);

  // High-g 2x fails aerobic power cap, crushes habitability, slows air travel, and shifts sky.
  const highG = applyFlyerInputs(initial, 2.0, 1.225, evalFn);
  assert.equal(highG.outcome.verdict, 'power_exceeded');
  assert.equal(highG.outcome.airborne, false);
  assert.equal(highG.outcome.habitability, 'crushed');
  assert.ok(highG.outcome.airSpreadMultiplier > 0 && highG.outcome.airSpreadMultiplier < 0.5);
  assert.equal(formatVerdictLabel(highG.outcome.verdict), VERDICT_LABELS.power_exceeded);
  assert.equal(computeAtmosphereVisuals({ gEarth: 2.0, rhoAir: 1.225, habitability: 'crushed' }).customSky, true);

  // Mars thin air stalls flyer, grounds all air travel, and evaporates clouds.
  const mars = applyFlyerInputs(highG, SPACE_BODY_PHYSICS.Mars.g, SPACE_BODY_PHYSICS.Mars.rho, evalFn);
  assert.equal(mars.outcome.verdict, 'stall_exceeded');
  assert.equal(mars.outcome.airborne, false);
  assert.equal(mars.outcome.airSpreadPermille, 0);
  assert.equal(formatAirTravel(mars.outcome.airSpreadMultiplier), 'Air Grounded');
  const marsSky = computeAtmosphereVisuals({ gEarth: 0.38, rhoAir: 0.05, habitability: 'hostile' });
  assert.ok(marsSky.cloudMult < 0.2 && marsSky.brightnessShift < -0.2);

  // Strict preset matching (< 0.01) prevents off-by-one-step false active highlights.
  const earthPreset = FLYER_PRESETS.find(p => p.id === 'earth');
  assert.equal(isPresetMatch(earthPreset, 1.0, 1.225, 'Lisbon'), true);
  assert.equal(isPresetMatch(earthPreset, 1.0, 1.250, 'Lisbon'), false);
  assert.equal(isPresetMatch(earthPreset, 1.0, 1.225, 'Mt. Everest'), false);

  // Elevation estimation recognizes Mt. Everest vs Lisbon and feeds barometric density.
  assert.equal(estimateElevationM({ lat: 27.9881, lon: 86.9250 }), 8849);
  assert.equal(estimateElevationM({ lat: 38.7223, lon: -9.1393 }), 15);
  assert.equal(estimateElevationM({ lat: 38.7223, lon: -9.1393, sampledHeightM: 420.4 }), 420);
  const everestRho = sim.exo.airDensityAtElevation(1.225, 8849);
  assert.ok(everestRho > 0.40 && everestRho < 0.46);

  // Reset restores Earth baseline cleanly.
  const retried = retryFlyerChallenge(evalFn);
  assert.equal(retried.gEarth, 1.0);
  assert.equal(retried.rhoAir, 1.225);
  assert.equal(retried.outcome.verdict, 'airborne');
});
