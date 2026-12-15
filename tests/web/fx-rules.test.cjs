// Every cast reacts (ADR 0049 item 2): the pure rules behind fx.js and sfx.js.
const test = require('node:test');
const assert = require('node:assert');

const rules = () => import('../../web/prototype/fx-rules.js');
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('each power and disaster gets its own effect, with a 60-120 ms hit-stop', async () => {
  const {effectKind, RECIPES, hitStopMs} = await rules();
  assert.equal(effectKind('outbreak'), 'outbreak');
  assert.equal(effectKind('aid'), 'aid');
  assert.equal(effectKind('disaster', 'Earthquake'), 'quake');
  assert.equal(effectKind('disaster', 'Hurricane'), 'storm');
  assert.equal(effectKind('disaster', 'Wildfire'), 'fire');
  assert.equal(effectKind('disaster', 'Flood'), 'flood');
  assert.equal(effectKind('disaster', ''), 'quake');
  for (const k of Object.keys(RECIPES)) {
    const ms = hitStopMs(k);
    assert.ok(ms >= 60 && ms <= 120, `${k} hit-stop ${ms}`);
    assert.ok(RECIPES[k].rings.n > 0 && RECIPES[k].burst.n > 0, `${k} has a shockwave and a burst`);
  }
  // Disasters leave a mark and shake harder than an outbreak; Aid leaves no scar and does not shake.
  for (const k of ['quake', 'storm', 'fire', 'flood']) assert.ok(RECIPES[k].mark && RECIPES[k].shake > RECIPES.outbreak.shake, k);
  assert.equal(RECIPES.aid.mark, null);
  assert.equal(RECIPES.aid.shake, 0);
  assert.ok(RECIPES.outbreak.mark, 'an outbreak tints the ground sick green');
});

test('phones get smaller budgets, never an empty burst', async () => {
  const {budget, particleCount} = await rules();
  const p = budget(true), d = budget(false);
  for (const k of Object.keys(d)) assert.ok(p[k] <= d[k], k);
  assert.ok(p.billboards < d.billboards);
  assert.equal(particleCount(26, 0.5), 13);
  assert.equal(particleCount(4, 0.5), 3);
  assert.equal(particleCount(0, 0.5), 0);
});

test('effect size follows the camera height within limits', async () => {
  const {effectSizeM, EFFECT_MIN_M, EFFECT_MAX_M} = await rules();
  assert.equal(effectSizeM(50), EFFECT_MIN_M);
  assert.equal(effectSizeM(1e5), 35000);
  assert.equal(effectSizeM(2e7), EFFECT_MAX_M);
  assert.ok(effectSizeM(300) < effectSizeM(3000));
});

test('a ground circle projects to the right ellipse', async () => {
  const {ellipseFromConjugate} = await rules();
  // Straight down: east to the right, north up (screen y down): a circle.
  let e = ellipseFromConjugate(10, 0, 0, -10);
  near(e.w, 20); near(e.h, 20);
  // Seen at a slant: north foreshortened to half.
  e = ellipseFromConjugate(10, 0, 0, -5);
  near(e.w, 20); near(e.h, 10); near(Math.abs(e.rot) % Math.PI, 0);
  // Turned 90 degrees on screen: east points down, north to the right, north foreshortened.
  e = ellipseFromConjugate(0, 10, 5, 0);
  near(e.w, 20); near(e.h, 10);
  near(Math.abs(Math.sin(e.rot)), 1); // major axis vertical
  // Turned 45 degrees: the major axis lies along the east vector.
  const c = Math.SQRT1_2;
  e = ellipseFromConjugate(10 * c, 10 * c, 4 * c, -4 * c);
  near(e.w, 20); near(e.h, 8);
  near(Math.tan(-e.rot), 1); // y-down 45 degrees = counter-clockwise -45 in Cesium terms
});

test('pixel sizes clamp at both ends', async () => {
  const {pxSize} = await rules();
  const fov = Math.PI / 3;
  near(pxSize(100, 1000, fov, 800, 0, 1e9), 100 / (2 * 1000 * Math.tan(fov / 2)) * 800);
  assert.equal(pxSize(1, 1e9, fov, 800, 4, 100), 4);
  assert.equal(pxSize(1e9, 1, fov, 800, 4, 100), 100);
});

test('rings expand and fade, then end', async () => {
  const {ringAt} = await rules();
  assert.equal(ringAt(-0.1, 2, 1), null);
  assert.equal(ringAt(2.1, 2, 1), null);
  const a = ringAt(0.2, 2, 1.5), b = ringAt(1.0, 2, 1.5), c = ringAt(1.9, 2, 1.5);
  assert.ok(a.r < b.r && b.r < c.r && c.r <= 1.5);
  assert.equal(a.alpha, 1);
  assert.ok(c.alpha < b.alpha && c.alpha > 0);
});

test('shake is scaled by strength and distance and dies away', async () => {
  const {shakeAmp, shakeOffset, SHAKE_MAX_RAD} = await rules();
  assert.equal(shakeAmp(0, 0, 1000), 0);
  assert.equal(shakeAmp(1, 0, 1000), SHAKE_MAX_RAD);
  assert.ok(shakeAmp(0.4, 0, 1000) < shakeAmp(1, 0, 1000));
  assert.ok(shakeAmp(1, 30000, 1000) < shakeAmp(1, 1000, 1000) / 10, 'a far impact barely shakes');
  const amp = shakeAmp(1, 0, 1000);
  assert.deepEqual(shakeOffset(amp, 1), {yaw: 0, pitch: 0});
  let early = 0, late = 0;
  for (let i = 0; i < 20; i++) { early = Math.max(early, Math.abs(shakeOffset(amp, i * 0.005).yaw)); late = Math.max(late, Math.abs(shakeOffset(amp, 0.4 + i * 0.005).yaw)); }
  assert.ok(early > late && early <= amp);
});

test('lasting marks fade in steps and go after their days', async () => {
  const {markAlpha, MARK_STEPS} = await rules();
  assert.equal(markAlpha(0, 40, 0.5), 0.5);
  assert.equal(markAlpha(40, 40, 0.5), 0);
  const seen = new Set();
  for (let d = 0; d < 40; d += 0.5) seen.add(markAlpha(d, 40, 0.5));
  assert.equal(seen.size, MARK_STEPS, 'only a few distinct alphas, so the ground geometry rebuilds rarely');
  assert.ok(markAlpha(30, 40, 0.5) < markAlpha(5, 40, 0.5));
});

test('floating numbers only for real jumps', async () => {
  const {jumpLabels} = await rules();
  assert.deepEqual(jumpLabels(null, {infected: 5, dead: 0}), []);
  assert.deepEqual(jumpLabels({infected: 1e6, dead: 0}, {infected: 1e6 + 300, dead: 0}), [], 'small changes stay quiet');
  assert.deepEqual(jumpLabels({infected: 1e6, dead: 0}, {infected: 1.01e6, dead: 0}), [], 'under 2% of a big number stays quiet');
  const l = jumpLabels({infected: 1000, dead: 0}, {infected: 13400, dead: 3100});
  assert.deepEqual(l.map(x => x.text), ['+12,400 infected', '−3,100 lives']);
  assert.deepEqual(jumpLabels({infected: 50000, dead: 0}, {infected: 1000, dead: 0}).map(x => x.key), ['cured']);
  assert.deepEqual(jumpLabels({infected: 50000, dead: 0}, {infected: 1000, dead: 49000}).map(x => x.key), ['dead'], 'deaths leaving the infected count are not cures');
  assert.deepEqual(jumpLabels({infected: 50000, dead: 0}, {infected: 1000, dead: 20000}).map(x => x.key), ['dead', 'cured']);
});

test('the place that moved most gets the number', async () => {
  const {biggestMover} = await rules();
  const prev = [{id: 1, infected: 10}, {id: 2, infected: 500}];
  const now = [{id: 1, infected: 9000}, {id: 2, infected: 600}, {id: 3, infected: 50}];
  assert.equal(biggestMover(prev, now, 'infected').id, 1);
  assert.equal(biggestMover(now, now, 'infected'), null);
});

test('spread to a new place names where it came from', async () => {
  const {newlyReached} = await rules();
  const P = (id, lat, lon, infected) => ({id, lat, lon, infected});
  const prev = [P(0, 0, 0, 100), P(1, 0, 10, 0), P(2, 0, 50, 0), P(3, 0, 60, 0), P(4, 0, 5, 50)];
  const now = [P(0, 0, 0, 300), P(1, 0, 10, 5), P(2, 0, 50, 9), P(3, 0, 60, 4), P(4, 0, 5, 80)];
  const corridors = [{from: 0, to: 2, carrying: true}, {from: 4, to: 3, carrying: false}];
  const got = newlyReached(prev, now, corridors, new Set([3]));
  assert.deepEqual(got, [{to: 1, from: 4}, {to: 2, from: 0}], 'by route when one carries, else the nearest sick place; cast places skipped');
  assert.deepEqual(newlyReached(null, now), []);
  assert.deepEqual(newlyReached(now, now), [], 'nothing new, nothing travels');
});

test('glows: burning first, then the sick, then the next to fall, capped', async () => {
  const {glowList} = await rules();
  const cities = [
    {id: 0, infected: 900, population: 1000, disasterDays: 0},
    {id: 1, infected: 1, population: 1000, disasterDays: 0},
    {id: 2, infected: 0, population: 1000, disasterDays: 5, disaster: 'Wildfire'},
    {id: 3, infected: 0, population: 1000, disasterDays: 0},
    {id: 4, infected: 0, population: 1000, disasterDays: 0, immuneDays: 9},
  ];
  const corridors = [{from: 0, to: 3, carrying: true}, {from: 0, to: 4, carrying: true}, {from: 1, to: 3, carrying: true}];
  const g = glowList(cities, corridors);
  assert.deepEqual(g.map(x => `${x.id}:${x.kind}`), ['2:fire', '0:sick', '1:sick', '3:next']);
  assert.equal(glowList(cities, corridors, 2).length, 2);
});

test('the drone rises with the world status and is silent before play', async () => {
  const {droneParams} = await rules();
  assert.equal(droneParams(3, false).gain, 0);
  let prev = null;
  for (let l = 0; l <= 3; l++) {
    const p = droneParams(l, true);
    if (prev) assert.ok(p.gain > prev.gain && p.freq > prev.freq && p.cutoff > prev.cutoff, `level ${l}`);
    prev = p;
  }
  assert.ok(droneParams(0, true).gain > 0 && droneParams(0, true).gain < 0.02, 'stable is a whisper');
});

test('street panic pushes the nearest hardest, then lets go', async () => {
  const {panicPush, panicDone, PANIC} = await rules();
  assert.equal(panicPush(PANIC.radiusM + 1, 1), 0);
  assert.ok(panicPush(10, 1) > panicPush(300, 1), 'nearer people run further');
  assert.ok(panicPush(10, 0.5) < panicPush(10, PANIC.rush), 'they speed up away from it');
  near(panicPush(0, PANIC.rush + 1), PANIC.pushM);
  assert.equal(panicPush(0, PANIC.rush + PANIC.hold + PANIC.back + 0.1), 0);
  assert.ok(!panicDone(1) && panicDone(PANIC.rush + PANIC.hold + PANIC.back));
});

test('whole-earth packed place helpers match mover, spread, and glow rules', async () => {
  const {biggestMoverPlace, newlyReachedPlaces, glowListPlaces} = await rules();
  // 5 places, PLACE_STRIDE = 6: [pop, infected, dead, disasterDays, flags, pathogen]
  const prev = new Float64Array([
    1000, 100, 0, 0, 0, 0,  // id 1: sick
    1000, 0, 0, 0, 0, 0,    // id 2: clean -> newly sick (nearest is 5)
    1000, 0, 0, 5, 3, 0,    // id 3: wildfire (flags & 7 === 3) -> newly sick via flight from 1
    1000, 0, 0, 0, 8, 0,    // id 4: immune (FLAG_IMMUNE = 8)
    1000, 50, 0, 0, 0, 0,   // id 5: sick
  ]);
  const next = new Float64Array([
    1000, 900, 200, 0, 0, 0,
    1000, 12, 0, 0, 0, 0,
    1000, 15, 0, 5, 3, 0,
    1000, 0, 0, 0, 8, 0,
    1000, 80, 10, 0, 0, 0,
  ]);
  const table = {
    lat: new Float64Array([0, 0, 0, 0, 0]),
    lon: new Float64Array([0, 10, 50, 60, 5]),
  };
  assert.equal(biggestMoverPlace(prev, next, 5, 'infected'), 1);
  assert.equal(biggestMoverPlace(prev, next, 5, 'dead'), 1);
  assert.equal(biggestMoverPlace(next, next, 5, 'infected'), null);

  const flights = [{from: 1, to: 3}, {from: 1, to: 4}];
  assert.deepEqual(
    newlyReachedPlaces(prev, next, 5, table, flights, new Set()),
    [{to: 2, from: 5}, {to: 3, from: 1}],
  );
  assert.deepEqual(
    newlyReachedPlaces(prev, next, 5, table, flights, new Set([3])),
    [{to: 2, from: 5}],
  );

  // Add a clean place 6 targeted by a flight from sick place 1 so 'next' glow is tested.
  const next6 = new Float64Array(6 * 6);
  next6.set(next);
  next6.set([1000, 0, 0, 0, 0, 0], 5 * 6);
  const g = glowListPlaces(next6, 6, [{from: 1, to: 4}, {from: 1, to: 6}]);
  assert.deepEqual(g.map(x => `${x.id}:${x.kind}`), ['3:fire', '1:sick', '5:sick', '2:sick', '6:next']);
  assert.equal(glowListPlaces(next6, 6, [{from: 1, to: 6}], 2).length, 2);
});
