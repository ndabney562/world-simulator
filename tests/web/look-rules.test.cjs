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

test('sim start: the opening view is lit at any real hour', async () => {
  const {simStartMs, OPENING_VIEW, DAY_MS} = await load();
  // Sub-solar longitude from a UTC time: noon UTC puts the sun over 0 degrees, and it moves 15 degrees west per hour.
  const subSolarLon = ms => { const h = ((ms % DAY_MS) + DAY_MS) % DAY_MS / 3600e3; return ((12 - h) * 15 + 540) % 360 - 180; };
  const lonGap = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
  for (const iso of ['2026-12-19T02:00:00Z', '2026-12-19T23:30:00Z', '2026-06-21T12:00:00Z']) {
    const now = Date.parse(iso);
    const start = simStartMs(now, OPENING_VIEW.lon);
    assert.equal(new Date(start).toISOString().slice(0, 10), iso.slice(0, 10), 'same UTC date as the real day');
    // Mid-afternoon: the sun sits 37.5 degrees west of the view, well inside the lit half (< 90).
    assert.ok(Math.abs(lonGap(subSolarLon(start), OPENING_VIEW.lon) - 37.5) < 0.01, iso);
  }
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

test('street view ready: latches only on a post-render tilesLoaded, resets on a jump or back to orbit', async () => {
  const {viewReadyStep, VIEW_START} = await load();
  // Before render the step is always given tilesLoaded false, so it can never latch from the previous view's flag.
  assert.equal(viewReadyStep(VIEW_START, {tilesOn: true, tilesLoaded: false, moved: false}).ready, false);
  // After render, tilesLoaded while the camera is still moving (Cesium may have culled the requests) does not latch.
  assert.equal(viewReadyStep(VIEW_START, {tilesOn: true, tilesLoaded: true, moved: false, still: false}).ready, false);
  // After render with the camera still, the current view's tilesLoaded latches it.
  const ready = viewReadyStep(VIEW_START, {tilesOn: true, tilesLoaded: true, moved: false, still: true});
  assert.equal(ready.ready, true);
  // More detail streaming in while panning keeps it ready.
  assert.equal(viewReadyStep(ready, {tilesOn: true, tilesLoaded: false, moved: false}).ready, true);
  // A long jump resets (before render, tilesLoaded false).
  assert.equal(viewReadyStep(ready, {tilesOn: true, tilesLoaded: false, moved: true}).ready, false);
  // Back to orbit resets.
  assert.equal(viewReadyStep(ready, {tilesOn: false, tilesLoaded: true, moved: false}).ready, false);
});

test('viewChanged: jumps past max(250 m, 0.6 x height) or turns past 35 degrees', async () => {
  const {viewChanged} = await load();
  assert.equal(viewChanged({dist: 100, height: 300}), false, 'small pan at street height');
  assert.equal(viewChanged({dist: 1000, height: 300}), true, '1 km jump at street height');
  assert.equal(viewChanged({dist: 1000, height: 2000}), false, '1 km at 2 km up is a small move');
  assert.equal(viewChanged({dist: 1500, height: 2000}), true);
  assert.equal(viewChanged({dist: 0, height: 300, dirDot: Math.cos(20 * Math.PI / 180)}), false);
  assert.equal(viewChanged({dist: 0, height: 300, dirDot: Math.cos(50 * Math.PI / 180)}), true);
});
