// Drives initGlobeLook frame by frame with a stand-in for Cesium, to check what is drawn while a street view's tiles
// stream in: the lit globe (and haze) must stay until the tiles under the CURRENT view have loaded (PR #275).
const test = require('node:test');
const assert = require('node:assert');

// Anything not modelled below: callable, constructible, every property is itself, assignments are ignored.
const any = new Proxy(function () {}, {
  get: (_, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => 0 : any),
  apply: () => any, construct: () => any, set: () => true,
});

class V3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  static clone(v, r = new V3()) { r.x = v.x; r.y = v.y; r.z = v.z; return r; }
  static distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }
  static dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
  static normalize(v, r = new V3()) { const m = Math.hypot(v.x, v.y, v.z) || 1; r.x = v.x / m; r.y = v.y / m; r.z = v.z / m; return r; }
}
const C = new Proxy({Cartesian3: V3}, {get: (t, k) => (k in t ? t[k] : any)});

function harness() {
  const listeners = {pre: [], post: []};
  const R = 6378137;
  const camera = {positionWC: new V3(R + 300, 0, 0), directionWC: new V3(-1, 0, 0), positionCartographic: {height: 300}};
  const globe = {show: true};
  const scene = {
    globe, imageryLayers: any, primitives: any, skyAtmosphere: {}, sun: null, skyBox: null,
    backgroundColor: any, light: {direction: new V3(-1, 0, 0)},
    preRender: {addEventListener: f => listeners.pre.push(f)},
    postRender: {addEventListener: f => listeners.post.push(f)},
  };
  const viewer = {scene, camera, clock: {}, creditDisplay: any};
  // Coarse tiles are already up everywhere (the old "any tile anywhere" check passed at once). Cesium's defaults:
  // foveated loading on, deferred requests start 0.2 s after the camera stops.
  const ts = {show: false, tilesLoaded: false, foveatedScreenSpaceError: true, foveatedTimeDelay: 0.2,
    __worldSimReady: true, _statistics: {numberOfTilesWithContentReady: 40}, statistics: {selected: 40}};
  return {viewer, camera, globe, ts, listeners, clock: {t: 0}};
}

// One 60 fps frame: preRender, then "Cesium renders" the current camera (setting tilesLoaded for it), then postRender.
// Returns whether the globe was drawn in this frame.
function frame(h, loadedForThisView) {
  h.clock.t += 1000 / 60;
  h.listeners.pre.forEach(f => f());
  const drawnGlobe = h.globe.show;
  h.ts.tilesLoaded = loadedForThisView;
  h.listeners.post.forEach(f => f());
  return drawnGlobe;
}
// Frames for `ms` with the camera still; returns whether the globe was drawn in every one of them.
function rest(h, loaded, ms = 500) {
  let all = true;
  for (let i = 0; i < Math.ceil(ms / (1000 / 60)); i++) all = frame(h, loaded) && all;
  return all;
}
const at = (x, y, z = 0) => new V3(6378137 + 300 + x, y, z);

const start = async () => {
  const {initGlobeLook} = await import('../../web/prototype/globe-look.js');
  const h = harness();
  const state = initGlobeLook({C, viewer: h.viewer, tileset: () => h.ts, simDay: () => 0, now: () => h.clock.t});
  return {h, state};
};
const ready = async () => {
  const s = await start();
  rest(s.h, true); frame(s.h, true);
  assert.equal(s.h.globe.show, false, 'view A loaded and settled: globe hidden');
  return s;
};

test('globe stays drawn over coarse tiles until the current street view has loaded', async () => {
  const {h, state} = await start();
  assert.equal(rest(h, false), true, 'while the street tiles stream in');
  assert.ok(state.loadHaze > 0, 'haze over the coarse tiles while loading');
  rest(h, true);
  assert.equal(frame(h, true), false, 'hidden once loaded');
  assert.equal(frame(h, false), false, 'more detail streaming in while still: stays hidden');
});

test('tilesLoaded during the foveated deferral window does not latch (true, then false once requests start)', async () => {
  const {h} = await start();
  // Camera just stopped: for 0.2 s Cesium defers off-centre requests, so tilesLoaded reads true...
  assert.equal(rest(h, true, 200), true, 'deferral window: globe kept');
  // ...then the deferred requests go out and tilesLoaded turns false.
  assert.equal(rest(h, false, 400), true, 'requests in flight: globe still kept');
  rest(h, true);
  assert.equal(frame(h, true), false);
});

test('a jump right after the previous view loads does not inherit its readiness', async () => {
  const {h} = await start();
  rest(h, true, 400);                    // view A finishes and settles
  h.camera.positionWC = at(0, 10000);    // next frame: 10 km away, uncached
  assert.equal(frame(h, false), true, 'the jump frame still draws the globe');
  assert.equal(rest(h, false), true, 'and keeps it while B loads');
  rest(h, true);
  assert.equal(frame(h, true), false);
});

test('a jump from a latched view brings the globe back in the same frame', async () => {
  const {h} = await ready();
  h.camera.positionWC = at(0, 0, 10000);
  assert.equal(frame(h, false), true);
});

test('a 1 km search jump at street height resets, though it is under the old 3 km threshold', async () => {
  const {h} = await ready();
  h.camera.positionWC = at(0, 1000);
  assert.equal(frame(h, false), true);
});

test('turning round in place resets', async () => {
  const {h} = await ready();
  h.camera.directionWC = new V3(0, 1, 0);  // 90 degrees
  assert.equal(frame(h, false), true);
});

test('a small pan that only streams finer detail keeps the globe hidden', async () => {
  const {h} = await ready();
  for (let i = 1; i <= 5; i++) { h.camera.positionWC = at(0, i * 20); assert.equal(frame(h, false), false, `pan ${i}`); }
});

test('tilesLoaded right after a jump (requests culled while moving) does not hide the globe', async () => {
  const {h} = await ready();
  h.camera.positionWC = at(0, 20000);  // Cesium culls the new requests while the camera moves: tilesLoaded true
  assert.equal(frame(h, true), true, 'jump frame draws the globe');
  assert.equal(frame(h, true), true, 'first still frame: Cesium still uses the last motion, keep the globe');
  assert.equal(rest(h, false), true, 'requests issued once still: globe stays while B loads');
  rest(h, true);
  assert.equal(frame(h, true), false, 'B really loaded with the camera settled: globe hidden');
});

test('a camera that keeps moving never latches on tilesLoaded alone, and a long pan resets', async () => {
  const {h} = await start();
  for (let i = 1; i <= 30; i++) {
    h.camera.positionWC = at(0, i * 50);
    assert.equal(frame(h, true), true, `moving frame ${i}`);
  }
  const r = await ready();
  for (let i = 1; i <= 10; i++) r.h.camera.positionWC = at(0, i * 50), frame(r.h, true); // 500 m pan, culled requests
  assert.equal(frame(r.h, true), true, 'past max(250 m, 0.6 x height) from where it last loaded: globe back');
});

test('a drained queue with nothing selected (failed requests) keeps the globe', async () => {
  const {h} = await ready();
  h.camera.positionWC = at(0, 20000);
  h.ts.statistics.selected = 0;           // the destination's requests failed: queue empty, no geometry
  assert.equal(rest(h, true, 1000), true, 'globe stays over the empty view');
  h.ts.statistics.selected = 30;          // tiles arrive
  rest(h, true);
  assert.equal(frame(h, true), false);
});

test('Follow: a camera drifting slowly with a walking resident still lets loaded tiles take over', async () => {
  const {h} = await start();
  let y = 0;
  const walk = loaded => { y += 0.025; h.camera.positionWC = at(0, y); return frame(h, loaded); }; // ~1.5 m/s
  for (let i = 0; i < 60; i++) assert.equal(walk(false), true, `loading while following ${i}`);
  for (let i = 0; i < 30; i++) walk(true);
  assert.equal(walk(true), false, 'cached street takes over while the camera keeps drifting');
});
