// Campaign mode text and layout rules (ADR 0045), pure functions.
const test = require('node:test');
const assert = require('node:assert');

const rules = () => import('../../web/prototype/goals-rules.js');
const base = {outcome: 'playing', points: 5, maxPoints: 9, daysToNextPoint: 7, curePermille: 0, daysPlayed: 10, daysToEradication: -1, costs: {outbreak: 3, disaster: 2, aid: 2}};
const order = {...base, side: 'order', dayLimit: 365, nextHazardDay: 31};
const disorder = {...base, side: 'disorder', dayLimit: 730, nextHazardDay: 0};
const snap = {statusLevel: 0, infected: 0, dead: 0};

test('power buttons: other side hidden, short powers greyed with how many points are missing', async () => {
  const {powerState} = await rules();
  assert.deepEqual(powerState(order, 'outbreak').visible, false);
  assert.deepEqual(powerState(order, 'aid'), {visible: true, cost: 2, affordable: true, label: '2 pts'});
  const poor = {...disorder, points: 1};
  assert.deepEqual(powerState(poor, 'outbreak'), {visible: true, cost: 3, affordable: false, label: '2 more'});
  assert.equal(powerState({...disorder, outcome: 'won'}, 'disaster').affordable, false);
  assert.deepEqual(powerState(null, 'aid'), {visible: true, cost: 0, affordable: true, label: ''});
});

test('pips fill up to the points held', async () => {
  const {pips} = await rules();
  assert.deepEqual(pips({maxPoints: 4, points: 2}), [true, true, false, false]);
});

test('Order panel: day counter and next strike', async () => {
  const {hud} = await rules();
  const h = hud(order, snap);
  assert.equal(h.label, 'Day 10 of 365');
  assert.deepEqual(h.lines, ['Next strike in 21 days', 'Next point in 7 days']);
  assert.ok(Math.abs(h.progress - 10 / 365) < 1e-9);
  assert.equal(hud({...order, daysToNextPoint: 0, nextHazardDay: 10}, {...snap, statusLevel: 2}).danger, true);
  assert.deepEqual(hud({...order, daysToNextPoint: 0, nextHazardDay: 10}, snap).lines, ['The world strikes today', 'Points full: spend them']);
});

test('Disorder panel: cure meter, start prompt, and the die-out warning', async () => {
  const {hud} = await rules();
  assert.equal(hud(disorder, snap).lines[0], 'Seed an outbreak to begin');
  const running = hud({...disorder, curePermille: 345}, {...snap, infected: 10});
  assert.equal(running.label, 'Cure 34%');
  assert.equal(running.lines[0], 'Day 10 of 730');
  assert.equal(running.danger, false);
  const dying = hud({...disorder, daysToEradication: 1}, snap);
  assert.equal(dying.lines[0], 'Outbreak dies out in 1 day: cast again');
  assert.equal(dying.danger, true);
});

test('a finished run shows the result, not a call to act', async () => {
  const {hud} = await rules();
  const h = hud({...disorder, outcome: 'lost', daysToEradication: 0, daysPlayed: 123}, snap);
  assert.equal(h.label, 'You lost');
  assert.deepEqual(h.lines, ['Run over on day 123']);
  assert.equal(hud({...order, outcome: 'won', daysPlayed: 365}, snap).progress, 1);
});

test('endings name why the run ended', async () => {
  const {ending} = await rules();
  const s = {...snap, dead: 2.5e6};
  assert.equal(ending({...order, outcome: 'won'}, s).title, 'The world held.');
  assert.match(ending({...order, outcome: 'lost', daysPlayed: 200}, s).text, /day 200 of 365.*2\.5 million/);
  assert.equal(ending({...disorder, outcome: 'won'}, s).title, 'Civilization has fallen.');
  assert.equal(ending({...disorder, outcome: 'lost', curePermille: 1000}, s).title, 'The cure got out.');
  assert.equal(ending({...disorder, outcome: 'lost', daysToEradication: 0}, s).title, 'The outbreak died out.');
  assert.equal(ending({...disorder, outcome: 'lost', daysPlayed: 730}, s).title, 'The world outlasted you.');
  assert.equal(ending({...disorder, outcome: 'lost'}, s).won, false);
});

test('campaign events become toasts with city names', async () => {
  const {eventToast} = await rules();
  const nameOf = id => ({3: 'Lagos'})[id];
  assert.equal(eventToast({kind: 'world_strikes', subject: 3, detail: 'the world strikes Lagos with a disaster'}, nameOf), 'The world strikes Lagos with a disaster.');
  assert.equal(eventToast({kind: 'world_strikes', subject: 3, detail: 'the world strikes Lagos with an outbreak'}, nameOf), 'The world strikes Lagos with an outbreak.');
  assert.equal(eventToast({kind: 'responders_deployed', subject: 3, detail: ''}, nameOf), 'Responders reach Lagos and treat the sick.');
  assert.equal(eventToast({kind: 'pandemic_started', subject: 3, detail: ''}, nameOf), null);
});

test('goals.js loads without a DOM (self-start is browser-only)', async () => {
  const m = await import('../../web/prototype/goals.js');
  assert.equal(typeof m.initGoals, 'function');
});
