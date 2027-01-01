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

test('guardCameraRotate: ignores zero/degenerate axis from Cesium zoom3D so camera never turns NaN', async () => {
  const {guardCameraRotate} = await load();
  const calls = [];
  const cam = {
    position: {x: 11500000, y: 0, z: 0},
    rotate(axis, angle) {
      // Mirrors Cesium Quaternion.fromAxisAngle normalizing axis -> NaN on zero vector
      const mag = Math.hypot(axis.x, axis.y, axis.z);
      if (mag === 0) {
        this.position = {x: NaN, y: NaN, z: NaN};
      }
      calls.push({axis, angle});
    },
  };
  guardCameraRotate(cam);
  // Exact degenerate call observed in headless Chrome on 1 wheel tick at Planet Earth center
  cam.rotate({x: 0, y: 0, z: 0}, 1.622174474281723e-9);
  cam.rotate({x: 1e-12, y: 0, z: 0}, 0.01);
  cam.rotate({x: NaN, y: 0, z: 1}, 0.01);
  cam.rotate({x: 0, y: 0, z: 1}, NaN);
  cam.rotate({x: 0, y: 0, z: 1}, 0);
  cam.rotate(null, 0.01);
  assert.equal(calls.length, 0, 'degenerate rotate calls must be dropped');
  assert.ok(Number.isFinite(cam.position.x), 'camera position must stay finite');

  // Valid rotations still pass through (including omitted angle using Cesium default)
  cam.rotate({x: 0, y: 0, z: 1}, 0.05);
  cam.rotate({x: 0, y: 1, z: 0});
  assert.equal(calls.length, 2, 'valid rotate calls must pass through');
  assert.equal(calls[0].angle, 0.05);
  assert.equal(calls[1].angle, undefined);
});

test('viewerResolutionScale: divides by devicePixelRatio on phones so iPhone never renders >4K', async () => {
  const {viewerResolutionScale} = await load();
  assert.equal(viewerResolutionScale({phone: true, dpr: 3}), 0.5);
  assert.equal(viewerResolutionScale({phone: true, dpr: 2}), 0.75);
  assert.equal(viewerResolutionScale({phone: true, dpr: 1}), 1.0);
  assert.equal(viewerResolutionScale({phone: false, dpr: 2}), 0.575);
  assert.equal(viewerResolutionScale({phone: false, dpr: NaN}), 1.0);
});

test('streetTilesetSettings: keeps skipLevelOfDetail enabled and sharpens City/Street SSE on phones', async () => {
  const {streetTilesetSettings} = await load();
  for (const state of [
    {heightM: 11500000, following: false, phone: false, expectedTier: 0, minSse: 4},
    {heightM: 2200, following: false, phone: true, expectedTier: 1, minSse: 4},
    {heightM: 220, following: false, phone: false, expectedTier: 2, minSse: 1.5},
    {heightM: 80, following: true, phone: false, expectedTier: 2, minSse: 1.5},
    {heightM: 220, following: false, phone: true, expectedTier: 2, minSse: 1.5},
  ]) {
    const cfg = streetTilesetSettings(state);
    assert.equal(cfg.tier, state.expectedTier, `tier matches fixture at height=${state.heightM}`);
    assert.equal(cfg.skipLevelOfDetail, true, `skipLevelOfDetail must stay true at height=${state.heightM}`);
    assert.equal(cfg.preferLeaves, false, `preferLeaves must stay false at height=${state.heightM}`);
    assert.ok(Number.isFinite(cfg.maximumScreenSpaceError) && cfg.maximumScreenSpaceError >= state.minSse, 'SSE stays finite and streaming-friendly');
  }
  const phoneCity = streetTilesetSettings({heightM: 2200, phone: true});
  assert.equal(phoneCity.tier, 1);
  assert.ok(phoneCity.maximumScreenSpaceError <= 6, 'City view on phone uses crisp <=6 SSE');
  assert.ok(phoneCity.dynamicScreenSpaceErrorFactor <= 1.6);

  const phoneStreet = streetTilesetSettings({heightM: 180, phone: true});
  assert.equal(phoneStreet.tier, 2);
  assert.equal(phoneStreet.maximumScreenSpaceError, 1.5);
  assert.ok(phoneStreet.dynamicScreenSpaceErrorFactor <= 1.3);
});

test('app.js wires guardCameraRotate, viewerResolutionScale, and streetTilesetSettings', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '../../web/prototype/app.js'), 'utf8');
  assert.match(src, /guardCameraRotate\s*\(\s*ccam\s*\)/, 'app.js must guard ccam.rotate');
  assert.match(src, /viewerResolutionScale\s*\(/, 'app.js must cap mobile framebuffer via viewerResolutionScale');
  assert.match(src, /streetTilesetSettings\s*\(/, 'app.js must use streetTilesetSettings');
  assert.doesNotMatch(src, /tileset\.skipLevelOfDetail\s*=\s*!low/, 'app.js must not disable skipLevelOfDetail at street level');
});
