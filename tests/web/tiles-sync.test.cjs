const {test} = require('node:test');
const assert = require('node:assert/strict');
const s = require('../../apps/unity/Assets/WebGLTemplates/Desktop/tiles-sync.js');

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b}`);
const len = v => Math.hypot(...v);
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];

test('geodeticToEcef matches WGS84 reference points', () => {
  const eq = s.geodeticToEcef(0, 0, 0);
  near(eq[0], 6378137, 1e-6, 'equator x'); near(eq[1], 0, 1e-6, 'y'); near(eq[2], 0, 1e-6, 'z');
  const pole = s.geodeticToEcef(90, 0, 0);
  near(pole[2], 6356752.314245, 1e-3, 'polar radius');
});

test('ENU basis is orthonormal and right-handed at Bay Ridge', () => {
  const b = s.enuBasis(40.6264, -74.0299);
  for (const v of [b.east, b.north, b.up]) near(len(v), 1, 1e-12, 'unit');
  near(dot(b.east, b.north), 0, 1e-12, 'e.n'); near(dot(b.east, b.up), 0, 1e-12, 'e.u');
  const cross = [b.east[1]*b.north[2]-b.east[2]*b.north[1], b.east[2]*b.north[0]-b.east[0]*b.north[2], b.east[0]*b.north[1]-b.east[1]*b.north[0]];
  near(dot(cross, b.up), 1, 1e-12, 'east x north = up');
});

test('Unity axes map to east, up and north', () => {
  const b = s.enuBasis(40.6264, -74.0299);
  assert.deepEqual(s.unityDirToEcef(b, [1, 0, 0]).map(x => +x.toFixed(12)), b.east.map(x => +x.toFixed(12)));
  assert.deepEqual(s.unityDirToEcef(b, [0, 1, 0]).map(x => +x.toFixed(12)), b.up.map(x => +x.toFixed(12)));
  assert.deepEqual(s.unityDirToEcef(b, [0, 0, 1]).map(x => +x.toFixed(12)), b.north.map(x => +x.toFixed(12)));
});

test('a point 100 m up sits 100 m above the street origin', () => {
  const o = {lat: 40.6264, lon: -74.0299, groundHeight: 12};
  const base = s.geodeticToEcef(o.lat, o.lon, 12), top = s.geodeticToEcef(o.lat, o.lon, 112);
  const p = s.unityPointToEcef(o, [0, 100, 0]);
  for (let i = 0; i < 3; i++) near(p[i], top[i], 1e-6, 'axis ' + i);
  near(len(p.map((x, i) => x - base[i])), 100, 1e-6, 'distance');
});

test('cesiumFov widens vertical fov to horizontal on landscape screens only', () => {
  near(s.cesiumFov(60, 1), Math.PI / 3, 1e-12, 'square');
  near(s.cesiumFov(60, 0.5), Math.PI / 3, 1e-12, 'portrait keeps vertical');
  near(s.cesiumFov(60, 16 / 9), 2 * Math.atan(Math.tan(Math.PI / 6) * 16 / 9), 1e-12, 'landscape');
  assert.ok(s.cesiumFov(500, 1) < Math.PI, 'clamped');
});

test('parsePose and parseOrigin reject malformed messages', () => {
  const good = {type: 'pose', visible: true, position: [0, 2, 0], forward: [0, 0, 1], up: [0, 1, 0], fov: 60, aspect: 1.6};
  assert.equal(s.parsePose(good).visible, true);
  assert.equal(s.parsePose({...good, visible: 'yes'}).visible, false);
  assert.equal(s.parsePose({...good, position: [0, NaN, 0]}), null);
  assert.equal(s.parsePose({...good, forward: [0, 1]}), null);
  assert.equal(s.parsePose({...good, type: 'origin'}), null);
  assert.equal(s.parsePose(null), null);
  assert.deepEqual(s.parseOrigin({type: 'origin', lat: 51.5, lon: -0.12}), {lat: 51.5, lon: -0.12});
  assert.equal(s.parseOrigin({type: 'origin', lat: 91, lon: 0}), null);
  assert.equal(s.parseOrigin({type: 'origin', lat: '40', lon: 0}), null);
});

test('a pasted token beats the build-time token, and blanks are ignored', () => {
  assert.equal(s.pickToken(' pasted ', 'built'), 'pasted');
  assert.equal(s.pickToken('', 'built'), 'built');
  assert.equal(s.pickToken(null, ' built '), 'built');
  assert.equal(s.pickToken('  ', undefined), '');
  assert.ok(s.MAX_CONSECUTIVE_TILE_FAILURES >= 3);
});
