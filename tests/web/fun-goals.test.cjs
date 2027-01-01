const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const urlOf = rel => pathToFileURL(path.resolve(__dirname, '../../', rel)).href;

test('ADR 0054 fun-goals: all 4 world actions apply clamped deltas and enforce exact cooldowns', async () => {
  const {
    WORLD_ACTIONS,
    createCrisisState,
    canTriggerAction,
    applyWorldAction,
    stepCrisisTick,
  } = await import(urlOf('web/prototype/fun-goals.js'));

  assert.equal(Object.keys(WORLD_ACTIONS).length, 4);
  let state = createCrisisState({ totalCities: 12, targetCuredRegions: 3 });
  assert.equal(state.status, 'active');

  // 1. Quarantine (cooldown 4)
  const q1 = applyWorldAction(state, 'quarantine');
  assert.equal(q1.applied, true);
  state = q1.state;
  assert.equal(state.spreadRate, 0.65);
  assert.equal(state.trust, 0.67);
  assert.equal(state.lastEffect.actionId, 'quarantine');
  assert.equal(state.lastEffect.spreadDelta, -0.35);
  assert.equal(state.lastEffect.trustDelta, -0.08);
  assert.equal(canTriggerAction(state, 'quarantine'), false);

  const blocked = applyWorldAction(state, 'quarantine');
  assert.equal(blocked.applied, false);
  assert.equal(blocked.reason, 'on_cooldown_or_invalid');
  assert.equal(blocked.state, state);

  for (let i = 0; i < 3; i++) {
    state = stepCrisisTick(state, { infectedDelta: 0, curedDelta: 0 });
    assert.equal(canTriggerAction(state, 'quarantine'), false);
  }
  state = stepCrisisTick(state, { infectedDelta: 0, curedDelta: 0 });
  assert.equal(canTriggerAction(state, 'quarantine'), true);

  // 2. Vaccine Airlift (cooldown 6), 3. Field Hospital (cooldown 5), 4. Public Alert (cooldown 3)
  const v = applyWorldAction(state, 'vaccine_airlift');
  assert.equal(v.applied, true);
  state = v.state;
  assert.equal(state.lastEffect.actionId, 'vaccine_airlift');
  assert.equal(state.lastEffect.recoveryDelta, 0.3);
  assert.equal(state.cooldowns.vaccine_airlift, 6);
  assert.equal(applyWorldAction(state, 'vaccine_airlift').applied, false);

  const f = applyWorldAction(state, 'field_hospital');
  assert.equal(f.applied, true);
  state = f.state;
  assert.equal(state.lastEffect.actionId, 'field_hospital');
  assert.equal(state.lastEffect.recoveryDelta, 0.25);
  assert.equal(state.cooldowns.field_hospital, 5);
  assert.equal(applyWorldAction(state, 'field_hospital').applied, false);

  const p = applyWorldAction(state, 'public_alert');
  assert.equal(p.applied, true);
  state = p.state;
  assert.equal(state.lastEffect.actionId, 'public_alert');
  assert.equal(state.lastEffect.spreadDelta, -0.2);
  assert.equal(state.cooldowns.public_alert, 3);
  assert.equal(applyWorldAction(state, 'public_alert').applied, false);

  // Clamps: spreadRate floors at 0.1, recoveryRate caps at 2.0, trust caps at 1.0
  const q2 = applyWorldAction(state, 'quarantine');
  assert.equal(q2.applied, true);
  assert.equal(q2.state.spreadRate, 0.1);
  assert.equal(q2.state.lastEffect.spreadDelta, -0.15);

  let highState = createCrisisState({ totalCities: 12, targetCuredRegions: 3 });
  highState.recoveryRate = 1.9;
  highState.trust = 0.95;
  const vClamp = applyWorldAction(highState, 'vaccine_airlift');
  assert.equal(vClamp.applied, true);
  assert.equal(vClamp.state.recoveryRate, 2.0);
  assert.equal(vClamp.state.trust, 1.0);
  assert.equal(vClamp.state.lastEffect.recoveryDelta, 0.1);
  assert.equal(vClamp.state.lastEffect.trustDelta, 0.05);
});

test('ADR 0054 fun-goals: exact win/loss boundaries, rate-driven ticks, and immutable terminal states', async () => {
  const { createCrisisState, stepCrisisTick, applyWorldAction } = await import(urlOf('web/prototype/fun-goals.js'));

  // Exact win boundary: 2 cured stays active, 3 cured wins
  let winBoundary = createCrisisState({ totalCities: 10, targetCuredRegions: 3 });
  winBoundary = stepCrisisTick(winBoundary, { infectedDelta: 0, curedDelta: 2 });
  assert.equal(winBoundary.status, 'active');
  winBoundary = stepCrisisTick(winBoundary, { infectedDelta: 0, curedDelta: 1 });
  assert.equal(winBoundary.status, 'won');

  // Exact loss boundary: 4 of 10 infected stays active, 5 of 10 (50%) loses
  let lossBoundary = createCrisisState({ totalCities: 10, targetCuredRegions: 3 });
  lossBoundary = stepCrisisTick(lossBoundary, { infectedDelta: 3, curedDelta: 0 });
  assert.equal(lossBoundary.infectedCities, 4);
  assert.equal(lossBoundary.status, 'active');
  lossBoundary = stepCrisisTick(lossBoundary, { infectedDelta: 1, curedDelta: 0 });
  assert.equal(lossBoundary.infectedCities, 5);
  assert.equal(lossBoundary.status, 'lost');

  // Untreated crisis loses from rate-driven spread
  let untreated = createCrisisState({ totalCities: 10, targetCuredRegions: 3 });
  for (let i = 0; i < 20 && untreated.status === 'active'; i++) {
    untreated = stepCrisisTick(untreated);
  }
  assert.equal(untreated.status, 'lost');
  const afterLoss = stepCrisisTick(untreated, { curedDelta: 3, infectedDelta: -2 });
  assert.deepEqual(afterLoss, untreated);
  assert.equal(applyWorldAction(untreated, 'public_alert').applied, false);

  // Treated crisis wins from rate-driven recovery
  let treated = createCrisisState({ totalCities: 10, targetCuredRegions: 3 });
  treated = applyWorldAction(treated, 'quarantine').state;
  treated = applyWorldAction(treated, 'vaccine_airlift').state;
  treated = applyWorldAction(treated, 'field_hospital').state;
  for (let i = 0; i < 20 && treated.status === 'active'; i++) {
    treated = stepCrisisTick(treated);
  }
  assert.equal(treated.status, 'won');
  const afterWin = stepCrisisTick(treated, { infectedDelta: 5 });
  assert.deepEqual(afterWin, treated);
});

test('ADR 0054 fun-goals: one-tap scale jump resolves canonical layers and rejects prototype keys', async () => {
  const { SCALE_JUMP_TARGETS, resolveScaleJump } = await import(urlOf('web/prototype/fun-goals.js'));

  assert.equal(Object.keys(SCALE_JUMP_TARGETS).length, 7);
  assert.deepEqual(resolveScaleJump('space'), { id: 'space', depthLayer: 'space', targetL: 13.1, label: 'Space' });
  assert.deepEqual(resolveScaleJump('planet'), { id: 'planet', depthLayer: 'earth', targetL: 7.4, label: 'Planet' });
  assert.deepEqual(resolveScaleJump('cell'), { id: 'cell', depthLayer: 'cellular', targetL: -5.2, label: 'Cell' });
  assert.deepEqual(resolveScaleJump('quantum'), { id: 'quantum', depthLayer: 'quantum', targetL: -10.2, label: 'Atom' });
  assert.equal(resolveScaleJump('unknown'), null);
  assert.equal(resolveScaleJump('toString'), null);
  assert.equal(resolveScaleJump('constructor'), null);
});
