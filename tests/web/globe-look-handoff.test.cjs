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
  const camera = {positionWC: new V3(R + 300, 0, 0), positionCartographic: {height: 300}};
  const globe = {show: true};
  const scene = {
    globe, imageryLayers: any, primitives: any, skyAtmosphere: {}, sun: null, skyBox: null,
    backgroundColor: any, light: {direction: new V3(-1, 0, 0)},
    preRender: {addEventListener: f => listeners.pre.push(f)},
    postRender: {addEventListener: f => listeners.post.push(f)},
  };
  const viewer = {scene, camera, clock: {}, creditDisplay: any};
  // Coarse tiles are already up everywhere (the old "any tile anywhere" check passed at once).
  const ts = {show: false, tilesLoaded: false, __worldSimReady: true, _statistics: {numberOfTilesWithContentReady: 40}};
  return {viewer, camera, globe, ts, listeners};
}

// One frame: preRender, then "Cesium renders" the current camera (setting tilesLoaded for it), then postRender.
// Returns whether the globe was drawn in this frame.
function frame(h, loadedForThisView) {
  h.listeners.pre.forEach(f => f());
  const drawnGlobe = h.globe.show;
  h.ts.tilesLoaded = loadedForThisView;
  h.listeners.post.forEach(f => f());
  return drawnGlobe;
}

const start = async () => {
  const {initGlobeLook} = await import('../../web/prototype/globe-look.js');
  const h = harness();
  const state = initGlobeLook({C, viewer: h.viewer, tileset: () => h.ts, simDay: () => 0});
  return {h, state};
};

test('globe stays drawn over coarse tiles until the current street view has loaded', async () => {
  const {h, state} = await start();
  for (let i = 0; i < 5; i++) assert.equal(frame(h, false), true, `frame ${i} while the street tiles stream in`);
  assert.ok(state.loadHaze > 0, 'haze over the coarse tiles while loading');
  frame(h, true);                       // this frame's render finished the view
  assert.equal(frame(h, true), false);  // from the next frame the globe is hidden
  assert.equal(frame(h, false), false); // more detail streaming in while still: stays hidden
});

test('a jump right after the previous view loads does not inherit its readiness', async () => {
  const {h} = await start();
  frame(h, false); frame(h, false);
  frame(h, true);                       // view A finishes loading in this frame's render
  h.camera.positionWC = new V3(6378137 + 300, 10000, 0); // next frame: 10 km away, uncached
  assert.equal(frame(h, false), true, 'the jump frame still draws the globe');
  assert.equal(frame(h, false), true, 'and keeps it while B loads');
  frame(h, true);
  assert.equal(frame(h, true), false);
});

test('a jump from a latched view brings the globe back in the same frame', async () => {
  const {h} = await start();
  for (let i = 0; i < 4; i++) frame(h, true); // A ready (camera still two frames), globe hidden
  assert.equal(h.globe.show, false);
  h.camera.positionWC = new V3(6378137 + 300, 0, 10000);
  assert.equal(frame(h, false), true);
});

test('tilesLoaded right after a jump (requests culled while moving) does not hide the globe', async () => {
  const {h} = await start();
  frame(h, false); frame(h, false); frame(h, true); frame(h, true);
  assert.equal(h.globe.show, false, 'view A ready');
  // Jump to an uncached street: Cesium culls the new requests while the camera moves, so tilesLoaded reads true.
  h.camera.positionWC = new V3(6378137 + 300, 20000, 0);
  assert.equal(frame(h, true), true, 'jump frame draws the globe');
  assert.equal(frame(h, true), true, 'first still frame: Cesium still uses the last motion, keep the globe');
  assert.equal(frame(h, false), true, 'requests issued once still: globe stays while B loads');
  frame(h, true);
  assert.equal(frame(h, true), false, 'B really loaded with the camera still: globe hidden');
});

test('a camera that keeps moving never latches on tilesLoaded alone', async () => {
  const {h} = await start();
  for (let i = 1; i <= 6; i++) {
    h.camera.positionWC = new V3(6378137 + 300, i * 50, 0); // panning 50 m a frame, under the 3 km jump threshold
    assert.equal(frame(h, true), true, `moving frame ${i}`);
  }
});
