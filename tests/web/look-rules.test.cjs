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

test('space showcase: planets band, galaxy band, none near Earth', async () => {
  const {showcaseBand} = await load();
  assert.equal(showcaseBand(9.0), null);
  assert.equal(showcaseBand(11.5), 'ecl');
  assert.equal(showcaseBand(16.6), 'stars');
  assert.equal(showcaseBand(21.0), 'gal');
  assert.equal(showcaseBand(26), null);
});

test('disc pose: tilted from the normal by the angle, long axis upright, unit vectors', async () => {
  const {discPose} = await load();
  const n = {x: 0, y: 0, z: 1}, e1 = {x: 1, y: 0, z: 0}, t = 58 * Math.PI / 180;
  const {dir, up} = discPose(n, e1, t);
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  assert.ok(Math.abs(Math.hypot(dir.x, dir.y, dir.z) - 1) < 1e-9);
  assert.ok(Math.abs(-dot(dir, n) - Math.cos(t)) < 1e-9); // looking down at the disc from `t` off its normal
  assert.ok(Math.abs(dot(up, dir)) < 1e-9);              // up is square to the view
  assert.ok(Math.abs(dot(up, n)) < 1e-9);                // and lies in the disc: the long axis runs up the screen
});

test('easeDir: moves toward the target, stays unit, jumps when opposite', async () => {
  const {easeDir} = await load();
  const a = {x: 1, y: 0, z: 0}, b = {x: 0, y: 1, z: 0};
  const h = easeDir(a, b, 0.5);
  assert.ok(Math.abs(Math.hypot(h.x, h.y, h.z) - 1) < 1e-9 && h.x > 0 && h.y > 0);
  assert.deepEqual(easeDir(a, {x: -1, y: 0, z: 0}, 0.1), {x: -1, y: 0, z: 0});
});

test('named stars: real neighbours within 40 ly, unit directions', async () => {
  const {NAMED_STARS, equatorialUnit} = await load();
  assert.ok(NAMED_STARS.length >= 8);
  for (const [name, ra, dec, ly] of NAMED_STARS) {
    const u = equatorialUnit(ra, dec);
    assert.ok(Math.abs(Math.hypot(u.x, u.y, u.z) - 1) < 1e-9, name);
    assert.ok(ly > 4 && ly < 40, name);
  }
  assert.equal(NAMED_STARS[0][0], 'Alpha Centauri');
});

test('declutter box: wide labels on one line clash, stacked ones do not', async () => {
  const {declutter} = await load();
  const items = [{x: 100, y: 100, prio: 0}, {x: 180, y: 105, prio: 1}, {x: 180, y: 160, prio: 1}];
  assert.deepEqual([...declutter(items, 34)].sort(), [0, 1, 2]);
  assert.deepEqual([...declutter(items, 34, {w: 118, h: 34})].sort(), [0, 2]);
  // Tighter planet-scale box keeps inner/outer planet labels (Mercury, Venus, Uranus) visible near Sun/Earth.
  assert.deepEqual([...declutter(items, 22, {w: 72, h: 22})].sort(), [0, 1, 2]);
});

test('ecliptic showcase tilt stays rounder than 40 degrees for readable orbits', async () => {
  const {SHOWCASE} = await load();
  assert.ok(SHOWCASE.ecl.tilt <= 40 * Math.PI / 180, `ecl tilt ${SHOWCASE.ecl.tilt}`);
});

test('street view ready: ignores stale tilesLoaded after a reset and waits for the new view', async () => {
  const {viewReadyStep, VIEW_START} = await load();
  const run = (frames, s = VIEW_START) => frames.map(f => (s = viewReadyStep(s, {tilesOn: true, moved: false, ...f})).ready);
  // Coarse tiles are up but the street tiles under the view are not: tilesLoaded is false, so the globe stays.
  assert.deepEqual(run([{tilesLoaded: false}, {tilesLoaded: false}, {tilesLoaded: false}]), [false, false, false]);
  // The first frames after tiles switch on read the previous view's stale true: never latch on it.
  assert.deepEqual(run([{tilesLoaded: true}, {tilesLoaded: false}, {tilesLoaded: false}, {tilesLoaded: true}]),
    [false, false, false, true]);
  // Once ready, more detail streaming in while panning keeps it ready.
  const ready = {ready: true, settle: 0};
  assert.equal(viewReadyStep(ready, {tilesOn: true, tilesLoaded: false, moved: false}).ready, true);
  // A long jump resets, and the stale true from the old area is not trusted right away.
  const s1 = viewReadyStep(ready, {tilesOn: true, tilesLoaded: true, moved: true});
  assert.equal(s1.ready, false);
  assert.deepEqual(run([{tilesLoaded: true}, {tilesLoaded: false}, {tilesLoaded: true}], s1), [false, false, true]);
  // Back to orbit resets.
  assert.equal(viewReadyStep(ready, {tilesOn: false, tilesLoaded: true, moved: false}).ready, false);
});
