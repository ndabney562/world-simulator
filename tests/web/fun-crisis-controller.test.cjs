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

  // Initial state exposes 4 ready actions (2/2 AP) and 6 canonical scale jump targets (Space..Atom)
  const vm0 = ctrl.viewModel();
  assert.equal(vm0.status, 'active');
  assert.equal(vm0.lossThreshold, 6);
  assert.equal(vm0.ap, 2);
  assert.equal(vm0.maxAp, 2);
  assert.equal(vm0.actions.length, 4);
  assert.equal(vm0.scales.length, 6);
  assert.deepEqual(vm0.scales.map(s => s.id), ['space', 'planet', 'city', 'street', 'cell', 'quantum']);
  assert.ok(vm0.actions.every(a => a.ready && a.cooldown === 0));

  // Action applies once; immediate double-tap is rejected with zero extra mutation
  const first = ctrl.triggerAction('quarantine');
  assert.equal(first.applied, true);
  assert.equal(ctrl.viewModel().ap, 1);
  const spreadAfterFirst = ctrl.getState().spreadRate;
  const second = ctrl.triggerAction('quarantine');
  assert.equal(second.applied, false);
  assert.equal(ctrl.getState().spreadRate, spreadAfterFirst);
  assert.equal(ctrl.viewModel().actions.find(a => a.id === 'quarantine').cooldown, 4);

  // Reach win state and verify post-game action click is ignored until retry
  ctrl.tick({ infectedDelta: 0, curedDelta: 3 });
  assert.equal(ctrl.viewModel().status, 'won');
  assert.equal(ctrl.triggerAction('public_alert').applied, false);

  // Retry resets to fresh active state with full AP
  ctrl.retry();
  assert.equal(ctrl.viewModel().status, 'active');
  assert.equal(ctrl.viewModel().curedRegions, 0);
  assert.equal(ctrl.viewModel().infectedCities, 1);
  assert.equal(ctrl.viewModel().ap, 2);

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
  assert.ok(renders >= 4);
});

test('crisis controller enforces AP budget, regenerates AP, triggers variant surges, and couples world casts', async () => {
  const { createCrisisController, AP_REGEN_TICKS, SURGE_INTERVAL_TICKS } = await import(
    urlOf('web/prototype/fun-crisis-controller.js')
  );
  const ctrl = createCrisisController({ totalCities: 12, targetCuredRegions: 3 });

  // Spending 2 AP prevents Day-0 4-button dump: Quarantine (1 AP) + Hospital (1 AP) -> 0 AP
  assert.equal(ctrl.triggerAction('quarantine').applied, true);
  assert.equal(ctrl.viewModel().actions.find(a => a.id === 'vaccine_airlift').insufficientAp, true);
  assert.equal(ctrl.triggerAction('vaccine_airlift').reason, 'insufficient_ap');
  assert.equal(ctrl.triggerAction('field_hospital').applied, true);
  assert.equal(ctrl.viewModel().ap, 0);
  const blockedAlert = ctrl.triggerAction('public_alert');
  assert.equal(blockedAlert.applied, false);
  assert.equal(blockedAlert.reason, 'insufficient_ap');

  // AP regenerates +1 after AP_REGEN_TICKS ticks
  for (let i = 0; i < AP_REGEN_TICKS; i++) ctrl.tick();
  assert.equal(ctrl.viewModel().ap, 1);

  // Variant surge fires at tick SURGE_INTERVAL_TICKS and pushes spreadRate back up
  const spreadBeforeSurge = ctrl.getState().spreadRate;
  for (let i = AP_REGEN_TICKS; i < SURGE_INTERVAL_TICKS; i++) ctrl.tick();
  assert.ok(ctrl.getState().spreadRate > spreadBeforeSurge + 0.2, 'variant surge raises spreadRate sharply');
  assert.equal(ctrl.viewModel().lastEvent?.kind, 'surge');

  // Unleashing Outbreak on Earth escalates crisis spread and infected cities
  const infBefore = ctrl.getState().infectedCities;
  const spreadBeforeShock = ctrl.getState().spreadRate;
  assert.equal(ctrl.applyWorldShock('outbreak'), true);
  assert.equal(ctrl.getState().infectedCities, infBefore + 1);
  assert.ok(ctrl.getState().spreadRate > spreadBeforeShock);
  assert.equal(ctrl.viewModel().lastEvent?.kind, 'shock');
});

test('crisis balance: no Day-0 AFK auto-win, Hospital-only spam loses, active containment + cure wins', async () => {
  const { createCrisisController, SPREAD_OVERLOAD_THRESHOLD } = await import(
    urlOf('web/prototype/fun-crisis-controller.js')
  );

  function simulate(strategyFn, maxTicks = 60) {
    const ctrl = createCrisisController({ totalCities: 12, targetCuredRegions: 3 });
    for (let t = 0; t < maxTicks && ctrl.viewModel().status === 'active'; t++) {
      strategyFn(ctrl, t);
      if (ctrl.viewModel().status !== 'active') break;
      ctrl.tick();
    }
    return ctrl.viewModel();
  }

  // 1. AFK loses
  const afk = simulate(() => {});
  assert.equal(afk.status, 'lost', `AFK should lose, got ${afk.status} at tick ${afk.tick}`);

  // 2. 1-click Day-0 Vaccine AFK loses (no 1-click auto-win!)
  const vacAfk = simulate((c, t) => { if (t === 0) c.triggerAction('vaccine_airlift'); });
  assert.equal(vacAfk.status, 'lost', `Day-0 Vaccine AFK should lose, got ${vacAfk.status} at tick ${vacAfk.tick}`);

  // 3. Day-0 Hospital + Alert AFK loses (no 2-AP Day-0 auto-win!)
  const haAfk = simulate((c, t) => {
    if (t === 0) {
      c.triggerAction('field_hospital');
      c.triggerAction('public_alert');
    }
  });
  assert.equal(haAfk.status, 'lost', `Day-0 Hospital+Alert AFK should lose, got ${haAfk.status} at tick ${haAfk.tick}`);

  // 4. Day-0 Quarantine + Hospital AFK loses
  const qhAfk = simulate((c, t) => {
    if (t === 0) {
      c.triggerAction('quarantine');
      c.triggerAction('field_hospital');
    }
  });
  assert.equal(qhAfk.status, 'lost', `Day-0 Quarantine+Hospital AFK should lose, got ${qhAfk.status} at tick ${qhAfk.tick}`);

  // 5. Ignoring containment (Vaccine-only, Hospital-only, or Alert+Hospital without Quarantine) loses to surges/overload
  const vacOnly = simulate(c => {
    const vm = c.viewModel();
    if (vm.actions.find(a => a.id === 'vaccine_airlift').ready) c.triggerAction('vaccine_airlift');
  });
  assert.equal(vacOnly.status, 'lost', `Vaccine-only spam should lose, got ${vacOnly.status} at tick ${vacOnly.tick}`);

  const hospOnly = simulate(c => {
    const vm = c.viewModel();
    if (vm.actions.find(a => a.id === 'field_hospital').ready) c.triggerAction('field_hospital');
  });
  assert.equal(hospOnly.status, 'lost', `Hospital-only ignoring spread should lose, got ${hospOnly.status} at tick ${hospOnly.tick}`);

  const alertHospNoQ = simulate(c => {
    for (let step = 0; step < 2; step++) {
      const vm = c.viewModel();
      if (vm.ap <= 0) break;
      if (vm.spreadRate >= 0.9 && vm.actions.find(a => a.id === 'public_alert').ready) c.triggerAction('public_alert');
      else if (vm.actions.find(a => a.id === 'field_hospital').ready) c.triggerAction('field_hospital');
      else break;
    }
  });
  assert.equal(alertHospNoQ.status, 'lost', `Alert+Hospital without Quarantine should lose, got ${alertHospNoQ.status} at tick ${alertHospNoQ.tick}`);

  // 6. Active tactical play (Quarantine when spread spikes, Alert to keep Trust high, Hospital/Vaccine to cure) WINS!
  const smart = simulate(c => {
    for (let step = 0; step < 2; step++) {
      const vm = c.viewModel();
      if (vm.ap <= 0) break;
      const ready = id => vm.actions.find(a => a.id === id)?.ready;
      if (vm.spreadRate >= SPREAD_OVERLOAD_THRESHOLD - 0.15 && ready('quarantine')) {
        c.triggerAction('quarantine');
      } else if (vm.trust < 0.7 && ready('public_alert')) {
        c.triggerAction('public_alert');
      } else if (vm.spreadRate > 0.85 && ready('public_alert')) {
        c.triggerAction('public_alert');
      } else if (ready('vaccine_airlift')) {
        c.triggerAction('vaccine_airlift');
      } else if (ready('field_hospital')) {
        c.triggerAction('field_hospital');
      } else {
        break;
      }
    }
  });
  assert.equal(smart.status, 'won', `Active Quarantine + Alert + Cure play should win, got ${smart.status} at tick ${smart.tick} (cured=${smart.curedRegions}, inf=${smart.infectedCities})`);
  assert.ok(smart.tick >= 8 && smart.tick <= 35, `Expected multi-surge tactical length (8..35 ticks), got ${smart.tick}`);
});

test('crisis controller exportState / restoreState preserves mid-crisis snapshot across retry', async () => {
  const { createCrisisController } = await import(urlOf('web/prototype/fun-crisis-controller.js'));
  const ctrl = createCrisisController({ totalCities: 12, targetCuredRegions: 3 });
  ctrl.triggerAction('field_hospital');
  ctrl.triggerAction('quarantine');
  ctrl.tick({ infectedDelta: 0, curedDelta: 1 });
  const snap = ctrl.exportState();

  ctrl.retry();
  assert.equal(ctrl.viewModel().curedRegions, 0);
  assert.equal(ctrl.viewModel().ap, 2);

  assert.equal(ctrl.restoreState(snap), true);
  const vm = ctrl.viewModel();
  assert.equal(vm.curedRegions, 1);
  assert.equal(vm.ap, 0);
  assert.equal(vm.actions.find(a => a.id === 'quarantine').ready, false);
  assert.equal(ctrl.restoreState(null), false);
});
