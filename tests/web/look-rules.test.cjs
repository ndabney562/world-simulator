const test = require('node:test');
const assert = require('node:assert');
const load = () => import('../../web/prototype/look-rules.js');

test('tiles: on close in, off from a whole-globe view, no flicker at the edge', async () => {
  const {tilesShown} = await load();
  assert.equal(tilesShown(5e5, false), true);
  assert.equal(tilesShown(1.2e7, true), false);
  assert.equal(tilesShown(2.3e6, true), true);   // between the two edges: keep what was shown
  assert.equal(tilesShown(2.3e6, false), false);
});

test('clouds: none over the tiles, full from orbit', async () => {
  const {cloudAlpha} = await load();
  assert.equal(cloudAlpha(1e6), 0);
  assert.ok(cloudAlpha(1.2e7) > 0.9);
  assert.ok(cloudAlpha(4e6) > 0 && cloudAlpha(4e6) < cloudAlpha(1.2e7));
});

test('sun clock: whole sim days only, never before the start', async () => {
  const {simClockMs, DAY_MS} = await load();
  assert.equal(simClockMs(1000, 0), 1000);
  assert.equal(simClockMs(1000, 2.9), 1000 + 2 * DAY_MS);
  assert.equal(simClockMs(1000, -3), 1000);
});

test('planets: at least minPx on screen, true size close up', async () => {
  const {shownRadius} = await load();
  const fovy = Math.PI / 3, H = 874, AU = 1.496e11;
  const dist = 40 * AU, r = 6.99e7; // Jupiter from the Solar System stop
  const shown = shownRadius(r, dist, fovy, H, 4);
  const px = shown / (2 * dist * Math.tan(fovy / 2) / H);
  assert.ok(Math.abs(px - 4) < 1e-9, `${px} px`);
  assert.equal(shownRadius(r, 1e9, fovy, H, 4), r);
});

test('sky: the galactic centre is in the middle of the panorama, the pole at the edge', async () => {
  const {galactic, skyUv, GAL_CENTRE_EQ, GAL_NORTH_EQ} = await load();
  const c = galactic(GAL_CENTRE_EQ, GAL_CENTRE_EQ, GAL_NORTH_EQ);
  assert.ok(Math.abs(c.l) < 1e-9 && Math.abs(c.b) < 1e-9);
  const uv = skyUv(c.l, c.b); assert.ok(Math.abs(uv.u - 0.5) < 1e-9 && Math.abs(uv.v - 0.5) < 1e-9);
  const n = galactic(GAL_NORTH_EQ, GAL_CENTRE_EQ, GAL_NORTH_EQ);
  assert.ok(Math.abs(n.b - Math.PI / 2) < 3e-3);
  assert.ok(Math.abs(skyUv(0, Math.PI / 2).v) < 1e-9);
  // The centre and pole are about 90 degrees apart, as on the sky.
  const dot = GAL_CENTRE_EQ.x * GAL_NORTH_EQ.x + GAL_CENTRE_EQ.y * GAL_NORTH_EQ.y + GAL_CENTRE_EQ.z * GAL_NORTH_EQ.z;
  assert.ok(Math.abs(dot) < 2e-3, `dot ${dot}`);
  // l = 90 deg sits left of the centre (u < 0.5 wraps to 0.25).
  assert.ok(Math.abs(skyUv(Math.PI / 2, 0).u - 0.25) < 1e-9);
});

test('space labels: the more important of two close labels wins, far ones all show', async () => {
  const {declutter} = await load();
  const items = [{x: 100, y: 100, prio: 3}, {x: 108, y: 104, prio: 0}, {x: 300, y: 300, prio: 5}, {x: 104, y: 98, prio: 3}];
  const keep = declutter(items, 40);
  assert.deepEqual([...keep].sort(), [1, 2]);
  assert.equal(declutter([{x: 0, y: 0, prio: 1}, {x: 0, y: 0, prio: 1}], 10).has(0), true);
});
