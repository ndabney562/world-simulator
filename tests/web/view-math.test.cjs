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
