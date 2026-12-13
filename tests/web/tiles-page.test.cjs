const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const dir = 'apps/unity/Assets/WebGLTemplates/Desktop/';
const html = fs.readFileSync(dir + 'tiles.html', 'utf8');
const index = fs.readFileSync(dir + 'index.html', 'utf8');
const jslib = fs.readFileSync('apps/unity/Assets/Plugins/WebGL/TilesBridge.jslib', 'utf8');
const {setTilesKey} = require('../../' + dir + 'player.js');

function loadPlugin(context) {
  let plugin;
  vm.runInNewContext(jslib, Object.assign({LibraryManager: {library: {}}, mergeInto: (d, v) => plugin = v, UTF8ToString: x => x}, context));
  return plugin;
}

test('tiles page pins CesiumJS, credits Google on screen and keeps the token out of URLs', () => {
  assert.match(html, /cesium@1\.148\.1\/Build\/Cesium\/Cesium\.js/);
  assert.match(html, /onlyUsingWithGoogleGeocoder: true/);
  assert.match(html, /creditContainer: document\.getElementById\('credits'\)/);
  assert.match(html, /globe: false/);
  assert.match(html, /baseLayer: false/);
  assert.doesNotMatch(html, /[?&](token|key|access_token)=/i);
  assert.doesNotMatch(html, /console\.(log|info|warn)\([^)]*(key|token)/i);
  assert.match(html, /event\.origin !== location\.origin/);
  assert.match(html, /tileset\.tileFailed\.addEventListener[\s\S]*unavailable\('streaming'\)/, 'late streaming failure falls back');
  assert.match(html, /tileLoad\.addEventListener\(function\(\) \{ tileFailures = 0/);
});

test('the page puts the iframe under a transparent, input-owning canvas', () => {
  assert.match(index, /id="tiles-frame"[^>]*>/);
  assert.match(index, /#tiles-frame\{[^}]*pointer-events:none/);
  assert.match(index, /premultipliedAlpha: true/);
  assert.ok(index.indexOf('id="tiles-frame"') < index.indexOf('id="unity-canvas"'), 'frame is behind the canvas');
});

test('TilesAvailable needs a build-time or pasted token and never reports a missing one', () => {
  const none = loadPlugin({globalThis: {}, localStorage: {getItem: () => null}});
  assert.equal(none.WorldSimTilesAvailable.call({}), 0);
  const cfg = {globalThis: {WORLD_SIM_TILES_CONFIG: {ionToken: 'abc'}}, localStorage: {getItem: () => null}};
  assert.equal(loadPlugin(cfg).WorldSimTilesAvailable(), 1);
  assert.equal(loadPlugin({globalThis: {}, localStorage: {getItem: () => 'pasted'}}).WorldSimTilesAvailable(), 1);
});

test('Pose posts only to the same origin once the page reported ready', () => {
  const sent = [];
  const frame = {style: {}, contentWindow: {postMessage: (m, o) => sent.push([m, o])}};
  const Module = {worldsimTiles: {pageReady: false, frame}};
  const plugin = loadPlugin({Module, location: {origin: 'https://x.test'}, globalThis: {}});
  plugin.WorldSimTilesPose(1, 2, 3, 0, 0, 1, 0, 1, 0, 60, 1.6, 1);
  assert.equal(sent.length, 0);
  Module.worldsimTiles.pageReady = true;
  plugin.WorldSimTilesPose(1, 2, 3, 0, 0, 1, 0, 1, 0, 60, 1.6, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][1], 'https://x.test');
  assert.equal(JSON.stringify(sent[0][0].position), '[1,2,3]');
  assert.equal(frame.style.visibility, 'visible');
  plugin.WorldSimTilesPose(1, 2, 3, 0, 0, 1, 0, 1, 0, 60, 1.6, 0);
  assert.equal(frame.style.visibility, 'hidden');
});

test('transparent clear skips only the default framebuffer\'s alpha-only colour clear', () => {
  const calls = [];
  const gl = {COLOR_BUFFER_BIT: 0x4000, clear: m => calls.push(['clear', m]), colorMask: (...c) => calls.push(['mask', ...c]), bindFramebuffer: () => {}};
  const plugin = loadPlugin({GLctx: gl, document: {getElementById: () => null}});
  plugin.WorldSimTilesTransparentClear(1);
  calls.length = 0;
  gl.colorMask(false, false, false, true);
  gl.clear(0x4000); // Unity's end-of-frame alpha=1 clear: skipped
  assert.deepEqual(calls, [['mask', false, false, false, true]]);
  calls.length = 0;
  gl.colorMask(true, true, true, true);
  gl.clear(0x4000); // a normal colour clear: untouched
  assert.deepEqual(calls, [['mask', true, true, true, true], ['clear', 0x4000]]);
  calls.length = 0;
  gl.bindFramebuffer(36009, {}); // an offscreen target: even an alpha-only clear is untouched
  gl.colorMask(false, false, false, true);
  gl.clear(0x4000);
  assert.deepEqual(calls, [['mask', false, false, false, true], ['clear', 0x4000]]);
  gl.bindFramebuffer(36009, null);
  plugin.WorldSimTilesTransparentClear(0); // off: the opaque clear runs again
  calls.length = 0;
  gl.clear(0x4000);
  assert.deepEqual(calls, [['clear', 0x4000]]);
});

test('a pasted token is stored locally and reloads without touching the URL', () => {
  const store = {}, reloads = [];
  const host = {localStorage: {setItem: (k, v) => store[k] = v}, location: {reload: () => reloads.push(1)}};
  assert.equal(setTilesKey(host, '   '), false);
  assert.equal(setTilesKey(host, null), false);
  assert.equal(reloads.length, 0);
  assert.equal(setTilesKey(host, ' secret '), true);
  assert.deepEqual(store, {'worldsim.ionToken': 'secret'});
  assert.equal(reloads.length, 1);
});
