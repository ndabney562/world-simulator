// One HUD (#228): the "what can I do now" line, pure function.
const test = require('node:test');
const assert = require('node:assert');

const rules = () => import('../../web/prototype/hud-rules.js');
const base = {ready: true, where: 'earth', side: null, over: false, affordable: true, goalLines: [], started: false};

test('nothing while loading or after the run ends', async () => {
  const {nextStep} = await rules();
  assert.equal(nextStep({...base, ready: false}), '');
  assert.equal(nextStep({...base, side: 'order', over: true}), '');
});

test('space and micro say why powers are off', async () => {
  const {nextStep} = await rules();
  assert.match(nextStep({...base, where: 'space'}), /Zoom back to Earth/);
  assert.match(nextStep({...base, where: 'micro'}), /Zoom out to the street/);
});

test('free play invites a power and a tap', async () => {
  const {nextStep} = await rules();
  assert.equal(nextStep(base), 'Pick a power below, then tap a place');
});

test('disorder: begin, keep going, wait for points, and the die-out warning first', async () => {
  const {nextStep} = await rules();
  const d = {...base, side: 'disorder', goalLines: ['Seed an outbreak to begin', 'Next point in 7 days']};
  assert.equal(nextStep(d), 'Pick Outbreak, then tap a city to begin');
  assert.equal(nextStep({...d, started: true}), 'Pick a power, then tap a city');
  assert.equal(nextStep({...d, started: true, affordable: false}), 'Next point in 7 days');
  assert.equal(nextStep({...d, started: true, goalLines: ['Outbreak dies out in 3 days: cast again', 'x']}), 'Outbreak dies out in 3 days: cast again');
});

test('order: aid when the world is sick, otherwise the next strike', async () => {
  const {nextStep} = await rules();
  const o = {...base, side: 'order', goalLines: ['Next strike in 21 days', 'Next point in 2 days']};
  assert.equal(nextStep(o), 'Next strike in 21 days');
  assert.equal(nextStep({...o, started: true}), 'Pick Aid, then tap a sick city');
  assert.equal(nextStep({...o, started: true, affordable: false}), 'Next strike in 21 days');
});

test('person view: points the player at the cells', async () => {
  const {nextStep} = await rules();
  assert.equal(nextStep({...base, where: 'person'}), 'Tap + to look inside their cells');
  assert.equal(nextStep({...base, where: 'person', over: true}), '');
});

test('a tap on the zoom rail goes to the nearest named stop', async () => {
  const {nearestStop, RAIL_DRAG_PX} = await rules();
  const stops = [-6.6, -4.2, 0.3, 2.4, 4.6, 7.1, 13.1];
  assert.equal(nearestStop(7.4, stops), 7.1);
  assert.equal(nearestStop(-5.0, stops), -4.2);
  assert.equal(nearestStop(30, stops), 13.1);
  assert.equal(nearestStop(1, []), null);
  assert.ok(RAIL_DRAG_PX >= 6 && RAIL_DRAG_PX <= 12);
});
