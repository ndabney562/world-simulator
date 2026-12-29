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
  assert.equal(state.lastEffect.spreadDelta, -0.35);

  // Blocked during ticks 1..3, available after tick 4
  for (let i = 0; i < 3; i++) {
    state = stepCrisisTick(state, { infectedDelta: 0, curedDelta: 0 });
    assert.equal(canTriggerAction(state, 'quarantine'), false);
  }
  state = stepCrisisTick(state, { infectedDelta: 0, curedDelta: 0 });
  assert.equal(canTriggerAction(state, 'quarantine'), true);

  // 2. Vaccine Airlift, 3. Field Hospital, 4. Public Alert
  const v = applyWorldAction(state, 'vaccine_airlift');
  assert.equal(v.applied, true);
  state = v.state;
  const f = applyWorldAction(state, 'field_hospital');
  assert.equal(f.applied, true);
  state = f.state;
  const p = applyWorldAction(state, 'public_alert');
  assert.equal(p.applied, true);
  state = p.state;

  // Clamping: another quarantine clamps spreadRate at 0.1 and reports actual clamped delta
  const q2 = applyWorldAction(state, 'quarantine');
  assert.equal(q2.applied, true);
  assert.equal(q2.state.spreadRate, 0.1);
  assert.equal(q2.state.lastEffect.spreadDelta, -0.15);
});

test('ADR 0054 fun-goals: rate-driven ticks reflect world actions and terminal states stay immutable', async () => {
  const { createCrisisState, stepCrisisTick, applyWorldAction } = await import(urlOf('web/prototype/fun-goals.js'));

  // Untreated crisis loses from rate-driven spread
  let untreated = createCrisisState({ totalCities: 10, targetCuredRegions: 3 });
  for (let i = 0; i < 20 && untreated.status === 'active'; i++) {
    untreated = stepCrisisTick(untreated);
  }
  assert.equal(untreated.status, 'lost');
  // Terminal state ignores subsequent ticks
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

  assert.equal(Object.keys(SCALE_JUMP_TARGETS).length, 5);
  assert.deepEqual(resolveScaleJump('planet'), { id: 'planet', depthLayer: 'earth', targetL: 7.4, label: 'Planet' });
  assert.deepEqual(resolveScaleJump('cell'), { id: 'cell', depthLayer: 'cellular', targetL: -5.2, label: 'Cell' });
  assert.equal(resolveScaleJump('unknown'), null);
  assert.equal(resolveScaleJump('toString'), null);
  assert.equal(resolveScaleJump('constructor'), null);
});
