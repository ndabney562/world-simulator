const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const urlOf = rel => pathToFileURL(path.resolve(__dirname, '../../', rel)).href;

test('crisis controller handles double-tap cooldown, win/loss lock, retry, and scale jumps', async () => {
  const { createCrisisController } = await import(urlOf('web/prototype/fun-crisis-controller.js'));
  const jumps = [];
  let renders = 0;
  const ctrl = createCrisisController({
    totalCities: 12,
    targetCuredRegions: 3,
    onJump: target => jumps.push(target),
    onRender: () => { renders += 1; },
  });

  // Initial state exposes 4 ready actions and 5 canonical scale jump targets
  const vm0 = ctrl.viewModel();
  assert.equal(vm0.status, 'active');
  assert.equal(vm0.lossThreshold, 6);
  assert.equal(vm0.actions.length, 4);
  assert.equal(vm0.scales.length, 5);
  assert.ok(vm0.actions.every(a => a.ready && a.cooldown === 0));

  // Action applies once; immediate double-tap is rejected with zero extra mutation
  const first = ctrl.triggerAction('quarantine');
  assert.equal(first.applied, true);
  const spreadAfterFirst = ctrl.getState().spreadRate;
  const second = ctrl.triggerAction('quarantine');
  assert.equal(second.applied, false);
  assert.equal(ctrl.getState().spreadRate, spreadAfterFirst);
  assert.equal(ctrl.viewModel().actions.find(a => a.id === 'quarantine').cooldown, 4);

  // Reach win state and verify post-game action click is ignored until retry
  ctrl.tick({ infectedDelta: 0, curedDelta: 3 });
  assert.equal(ctrl.viewModel().status, 'won');
  assert.equal(ctrl.triggerAction('public_alert').applied, false);

  // Retry resets to fresh active state
  ctrl.retry();
  assert.equal(ctrl.viewModel().status, 'active');
  assert.equal(ctrl.viewModel().curedRegions, 0);
  assert.equal(ctrl.viewModel().infectedCities, 1);

  // Loss path locks actions too
  ctrl.tick({ infectedDelta: 5, curedDelta: 0 });
  assert.equal(ctrl.viewModel().status, 'lost');
  assert.equal(ctrl.triggerAction('vaccine_airlift').applied, false);

  // Valid scale jump calls onJump; unknown key returns null without calling onJump
  const jumped = ctrl.jumpTo('street');
  assert.equal(jumped.depthLayer, 'earth');
  assert.equal(jumped.targetL, 1.4);
  assert.equal(jumps.length, 1);
  assert.equal(ctrl.jumpTo('nonexistent'), null);
  assert.equal(jumps.length, 1);
  assert.ok(renders >= 4);
});
