const test = require('node:test');
const assert = require('node:assert');
const load = () => import('../../web/prototype/view-math.js');

test('landscape: the horizontal field of view is fov', async () => {
  const {horizontalFov} = await load();
  assert.equal(horizontalFov(1, 1.6), 1);
});

test('portrait: a ruler flight shows the requested width across the screen', async () => {
  const {horizontalFov, heightForWidth} = await load();
  const fov = Math.PI / 3, aspect = 402 / 874; // iPhone 16 Pro portrait
  const h = heightForWidth(1e6, fov, aspect);
  const seen = 2 * h * Math.tan(horizontalFov(fov, aspect) / 2);
  assert.ok(Math.abs(seen - 1e6) < 1, `sees ${seen} m`);
  assert.ok(horizontalFov(fov, aspect) < fov);
});

test('camera collision: never asks while the game drives the camera', async () => {
  const {collisionQueryDue} = await load();
  assert.equal(collisionQueryDue({following: true, age: 1e9, moved: 100, clearance: 1, cached: false}), false);
});

test('camera collision: asks once when nothing is cached', async () => {
  const {collisionQueryDue} = await load();
  assert.equal(collisionQueryDue({following: false, age: 0, moved: 0, clearance: 1e6, cached: false}), true);
});

test('camera collision: near the ground at most 30 times a second, and only when moving', async () => {
  const {collisionQueryDue} = await load();
  const q = (age, moved) => collisionQueryDue({following: false, age, moved, clearance: 5, cached: true});
  assert.equal(q(16, 3), false);
  assert.equal(q(34, 3), true);
  assert.equal(q(500, 0.1), false);
});

test('camera collision: high up at most 10 times a second', async () => {
  const {collisionQueryDue} = await load();
  const q = age => collisionQueryDue({following: false, age, moved: 50, clearance: 300, cached: true});
  assert.equal(q(50), false);
  assert.equal(q(101), true);
});

test('earthZoomCeiling: wheel zoom stops where the view is exactly Earth maxL wide (Codex P2, PR #272)', async () => {
  const {earthZoomCeiling, heightForWidth, horizontalFov} = await load();
  const fov = Math.PI / 3, aspect = 16 / 9;
  const h = earthZoomCeiling(8.15, fov, aspect, 1.92e9);
  assert.ok(Math.abs(2 * h * Math.tan(horizontalFov(fov, aspect) / 2) - 10 ** 8.15) < 1, 'ceiling sees 10^8.15 m across');
  assert.ok(h < 1.92e9, 'tighter than the old Space hand-off distance');
  assert.equal(earthZoomCeiling(8.15, fov, 0.46, 5e7), Math.min(5e7, heightForWidth(10 ** 8.15, fov, 0.46)), 'hard max still caps');
});
