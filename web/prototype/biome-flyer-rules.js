// Pure, DOM-free rules for Slice 1a: #5 Calibrated Biome Flyer Challenge.
// Pairs with Rust `core/crates/ws-exo` via `sim.exo.eval(g, rho)` (O₂ fixed at 21%).

export const FLYER_FIXTURE = Object.freeze({
  version: '1.0',
  provenance: 'Hypothetical 2 kg Flyer · O₂ fixed 21%',
  startG: 2.0,
  startRho: 1.225,
  minG: 0.10,
  maxG: 3.50,
  minRho: 0.05,
  maxRho: 5.00,
  maxSpeedMs: 12.0,
  maxPowerW: 30.0,
});

export const VERDICT_LABELS = Object.freeze({
  airborne: 'AIRBORNE',
  power_exceeded: 'GROUNDED (Power Exceeded)',
  stall_exceeded: 'GROUNDED (Stall Speed Exceeded)',
  both_exceeded: 'GROUNDED (Power & Stall Exceeded)',
});

export const FLYER_PRESETS = Object.freeze([
  { id: 'earth', label: 'Earth', g: 1.0, rho: 1.225, note: 'Baseline 1g · 20 W' },
  { id: 'titan_like', label: 'Thick Low-g', g: 0.15, rho: 4.4, note: 'Dense air · effortless' },
  { id: 'high_g', label: 'High-g Start', g: 2.0, rho: 1.225, note: 'Power cap exceeded' },
  { id: 'thin_air', label: 'Thin Air', g: 0.30, rho: 0.05, note: 'Stall speed exceeded' },
  { id: 'extreme', label: 'Extreme', g: 3.50, rho: 0.05, note: 'Both limits failed' },
]);

export function formatVerdictLabel(verdict) {
  return VERDICT_LABELS[verdict] ?? VERDICT_LABELS.both_exceeded;
}

export function verdictCoaching(outcome) {
  if (!outcome) return 'Adjust gravity or air density to reach sustained flight.';
  const v = outcome.vMinMs.toFixed(1);
  const p = outcome.pReqW.toFixed(1);
  if (outcome.verdict === 'airborne') {
    return `Sustained lift! ${v} m/s stall (≤ 12.0) and ${p} W power (≤ 30.0).`;
  }
  if (outcome.verdict === 'power_exceeded') {
    return `Too heavy for 30 W aerobic power (${p} W needed). Lower gravity or thicken air.`;
  }
  if (outcome.verdict === 'stall_exceeded') {
    return `Air too thin! Minimum stall speed hit ${v} m/s (> 12.0 m/s ceiling).`;
  }
  return `Both limits exceeded: ${v} m/s stall (> 12.0) and ${p} W power (> 30.0).`;
}

export function createFlyerChallengeState(evalFn) {
  const outcome = evalFn(FLYER_FIXTURE.startG, FLYER_FIXTURE.startRho);
  return {
    gEarth: outcome.gClamped,
    rhoAir: outcome.rhoClamped,
    outcome,
    attempts: 0,
    solvedOnce: outcome.airborne,
  };
}

export function applyFlyerInputs(state, gEarth, rhoAir, evalFn) {
  const outcome = evalFn(gEarth, rhoAir);
  return {
    gEarth: outcome.gClamped,
    rhoAir: outcome.rhoClamped,
    outcome,
    attempts: (state?.attempts ?? 0) + 1,
    solvedOnce: Boolean(state?.solvedOnce || outcome.airborne),
  };
}

export function retryFlyerChallenge(evalFn) {
  return createFlyerChallengeState(evalFn);
}
