/* Course Correction Step 3: Unity <-> CesiumJS tiles page (tiles.html in an isolated iframe).
 * Unity never touches Cesium; it only posts camera poses and receives ready/unavailable. The ion
 * token is read by the iframe itself (tiles-config.js or localStorage), never passed through here. */
mergeInto(LibraryManager.library, {
  WorldSimTilesAvailable: function() {
    if (globalThis.worldsimFatal) return 0;
    try {
      var cfg = globalThis.WORLD_SIM_TILES_CONFIG && globalThis.WORLD_SIM_TILES_CONFIG.ionToken;
      if (typeof cfg === 'string' && cfg.trim()) return 1;
      var saved = localStorage.getItem('worldsim.ionToken');
      return saved && saved.trim() ? 1 : 0;
    } catch (error) { return 0; }
  },
  WorldSimTilesBegin: function(lat, lon, receiver) {
    if (globalThis.worldsimFatal) return;
    var name = UTF8ToString(receiver);
    var state = Module.worldsimTiles || (Module.worldsimTiles = {frame: null, pageReady: false, origin: null, receiver: name});
    state.receiver = name;
    state.origin = {type: 'origin', lat: lat, lon: lon};
    var sendOrigin = function() {
      if (state.frame && state.frame.contentWindow && state.origin) state.frame.contentWindow.postMessage(state.origin, location.origin);
    };
    if (!state.frame) {
      var frame = document.getElementById('tiles-frame');
      if (!frame) { SendMessage(name, 'WebTilesStatus', 'unavailable:no-frame'); return; }
      state.frame = frame;
      window.addEventListener('message', function(event) {
        if (globalThis.worldsimFatal) return;
        if (event.source !== frame.contentWindow || event.origin !== location.origin) return;
        var m = event.data;
        if (!m || m.type !== 'tiles-status') return;
        if (m.status === 'page') { state.pageReady = true; sendOrigin(); }
        else if (m.status === 'ready' && typeof m.groundHeight === 'number' && isFinite(m.groundHeight)) {
          SendMessage(state.receiver, 'WebTilesStatus', 'ready:' + m.groundHeight + ':' + m.lat + ':' + m.lon);
        } else if (m.status === 'unavailable') {
          SendMessage(state.receiver, 'WebTilesStatus', 'unavailable:' + String(m.reason || 'unknown').replace(/[^a-z0-9-]/gi, ''));
        }
      });
      frame.src = 'tiles.html'; // no query string: nothing secret, nothing variable
    } else if (state.pageReady) sendOrigin();
  },
  WorldSimTilesPose: function(px, py, pz, fx, fy, fz, ux, uy, uz, fov, aspect, visible) {
    var state = Module.worldsimTiles;
    if (globalThis.worldsimFatal || !state || !state.pageReady || !state.frame.contentWindow) return;
    state.frame.style.visibility = visible ? 'visible' : 'hidden';
    state.frame.contentWindow.postMessage({type: 'pose', visible: visible !== 0, position: [px, py, pz],
      forward: [fx, fy, fz], up: [ux, uy, uz], fov: fov, aspect: aspect}, location.origin);
  },
  /* Unity's WebGL backend ends every frame with an alpha-only clear (colorMask 0,0,0,1; clearColor a=1;
   * clear COLOR) of the default framebuffer, which forces the canvas opaque. While the page draws the
   * tiles behind the canvas, that one clear is skipped so the alpha Unity rendered (0 where nothing was
   * drawn, 1 on residents, blended on the HUD) survives and the tiles show through. Nothing else is touched. */
  WorldSimTilesTransparentClear: function(enable) {
    var gl = typeof GLctx !== 'undefined' ? GLctx : null;
    if (!gl) return;
    if (!gl.__worldsimClear) {
      var orig = {clear: gl.clear.bind(gl), colorMask: gl.colorMask.bind(gl), bind: gl.bindFramebuffer.bind(gl)};
      var mask = [true, true, true, true], bound = null;
      gl.__worldsimClear = {enabled: false};
      gl.colorMask = function(r, g, b, a) { mask = [r, g, b, a]; orig.colorMask(r, g, b, a); };
      gl.bindFramebuffer = function(target, fb) { bound = fb; orig.bind(target, fb); };
      gl.clear = function(m) {
        var alphaOnly = !mask[0] && !mask[1] && !mask[2] && mask[3];
        if (gl.__worldsimClear.enabled && bound === null && alphaOnly && (m & gl.COLOR_BUFFER_BIT)) return;
        orig.clear(m);
      };
    }
    gl.__worldsimClear.enabled = enable !== 0;
    var canvas = document.getElementById('unity-canvas');
    if (canvas) canvas.classList.toggle('tiles-behind', enable !== 0);
  }
});
