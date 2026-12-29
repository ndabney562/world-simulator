const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const urlOf = rel => pathToFileURL(path.resolve(__dirname, '../../', rel)).href;

test('ADR 0054 fun-goals: 4 world actions apply visible deltas and enforce cooldowns', async () => {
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
  assert.equal(canTriggerAction(state, 'quarantine'), true);

  const res1 = applyWorldAction(state, 'quarantine');
  assert.equal(res1.applied, true);
  state = res1.state;
  assert.equal(state.spreadRate, 0.65);
  assert.equal(state.trust, 0.67);
  assert.equal(state.lastEffect.actionId, 'quarantine');
  assert.equal(canTriggerAction(state, 'quarantine'), false);

  const resBlocked = applyWorldAction(state, 'quarantine');
  assert.equal(resBlocked.applied, false);
  assert.equal(resBlocked.reason, 'on_cooldown_or_invalid');

  for (let i = 0; i < 4; i++) {
    state = stepCrisisTick(state);
  }
  assert.equal(canTriggerAction(state, 'quarantine'), true);
});

test('ADR 0054 fun-goals: win when 3 regions cured, lose when >= 50% cities infected', async () => {
  const { createCrisisState, stepCrisisTick, applyWorldAction } = await import(urlOf('web/prototype/fun-goals.js'));

  let winState = createCrisisState({ totalCities: 10, targetCuredRegions: 3 });
  winState = stepCrisisTick(winState, { curedDelta: 3 });
  assert.equal(winState.status, 'won');
  assert.equal(applyWorldAction(winState, 'public_alert').applied, false);

  let loseState = createCrisisState({ totalCities: 10, targetCuredRegions: 3 });
  loseState = stepCrisisTick(loseState, { infectedDelta: 4 }); // 1 + 4 = 5 >= 50% of 10
  assert.equal(loseState.status, 'lost');
});

test('ADR 0054 fun-goals: one-tap scale jump resolves canonical layers', async () => {
  const { SCALE_JUMP_TARGETS, resolveScaleJump } = await import(urlOf('web/prototype/fun-goals.js'));

  assert.equal(Object.keys(SCALE_JUMP_TARGETS).length, 5);
  assert.deepEqual(resolveScaleJump('planet'), { id: 'planet', depthLayer: 'earth', targetL: 7.4, label: 'Planet' });
  assert.deepEqual(resolveScaleJump('cell'), { id: 'cell', depthLayer: 'cellular', targetL: -5.2, label: 'Cell' });
  assert.equal(resolveScaleJump('unknown'), null);
});
