/* Fail-stop page boundary: after a fatal error no scheduled game callback runs. */
(function(root) {
  'use strict';
  function boundary(host, onFailure) {
    let failed = false;
    const fail = function(error) {
      if (failed) return;
      failed = true;
      onFailure(error);
    };
    const guard = function(callback) {
      return function() {
        if (failed) return;
        try { return callback.apply(this, arguments); }
        catch (error) { fail(error); }
      };
    };
    ['requestAnimationFrame', 'setTimeout', 'setInterval'].forEach(function(name) {
      const original = host[name].bind(host);
      host[name] = function(callback) {
        const args = Array.from(arguments);
        // Unity uses function callbacks. Reject string timers rather than eval.
        args[0] = typeof callback === 'function' ? guard(callback) : function() {};
        return original.apply(host, args);
      };
    });
    host.addEventListener('error', function(event) { fail(event.error || event.message); });
    host.addEventListener('unhandledrejection', function(event) { fail(event.reason); });
    return {fail: fail, guard: guard, isFailed: function() { return failed; }};
  }
  function quarantineInput(host, isFailed, reload, reloadPage) {
    // Capture at window BEFORE Unity installs window/document callbacks. Even
    // keyboard input focused outside the canvas must never enter failed Wasm.
    const events = ['keydown','keyup','keypress','pointerdown','pointerup','pointermove','pointercancel',
      'mousedown','mouseup','mousemove','click','dblclick','wheel','touchstart','touchend','touchmove',
      'touchcancel','contextmenu','focus','blur','focusin','focusout','visibilitychange','resize',
      'gamepadconnected','gamepaddisconnected','fullscreenchange','webkitfullscreenchange','mozfullscreenchange',
      'MSFullscreenChange','pointerlockchange','pointerlockerror','webkitpointerlockchange',
      'mozpointerlockchange','mspointerlockchange','webglcontextlost','webglcontextrestored',
      'deviceorientation','deviceorientationabsolute','devicemotion','orientationchange',
      'copy','cut','paste','change','beforeinput','input','compositionstart','compositionupdate','compositionend'];
    events.forEach(function(name) {
      host.addEventListener(name, function(event) {
        if(!isFailed()) return;
        event.preventDefault(); event.stopImmediatePropagation();
        // Handle reload here: allowing its keyboard/click to propagate would
        // also invoke Unity's document listeners on the failed instance.
        if(event.target === reload && (name === 'click' ||
           (name === 'keydown' && (event.key === 'Enter' || event.key === ' ')))) reloadPage();
      }, {capture:true, passive:false});
    });
  }
  /** Stores a pasted ion token in this browser's localStorage and reloads; never in a URL, never logged. */
  function setTilesKey(host, value) {
    if(typeof value !== 'string' || !value.trim()) return false;
    try { host.localStorage.setItem('worldsim.ionToken', value.trim()); } catch(error) { return false; }
    host.location.reload();
    return true;
  }
  function start(create) {
    const canvas = document.getElementById('unity-canvas');
    const status = document.getElementById('status');
    const progress = document.getElementById('progress');
    const download = document.getElementById('download'), upload = document.getElementById('upload');
    let instance;
    const state = boundary(window, function(error) {
      root.worldsimFatal = true;
      console.error('World Simulator stopped:', error);
      document.getElementById('fault').hidden = false;
      canvas.hidden = true; canvas.style.pointerEvents = 'none';
      download.disabled = upload.disabled = true;
      instance = null; // Never call Quit/dispose/FFI on a failed Wasm instance.
    });
    const reload = document.getElementById('reload');
    reload.onclick = function() { location.reload(); };
    const tilesKey = document.getElementById('tiles-key');
    if(tilesKey) tilesKey.onclick = function() { setTilesKey(root, root.prompt('Paste a Cesium ion token (kept in this browser only):')); };
    quarantineInput(window, state.isFailed, reload, function() { location.reload(); });
    function send(method) {
      if(instance && !state.isFailed()) state.guard(function() { instance.SendMessage('Real Block Demo', method); })();
    }
    download.onclick = function() { send('ExportBrowserSave'); };
    upload.onclick = function() { send('ImportBrowserSave'); };
    try {
      create(canvas, function(value) { progress.value = value; }, state.fail).then(function(player) {
        if(state.isFailed()) return;
        instance = player; status.textContent = 'Ready'; progress.hidden = true;
        download.disabled = upload.disabled = false; canvas.focus();
      }).catch(state.fail);
    } catch(error) { state.fail(error); }
  }
  root.WorldSimPage = {boundary: boundary, quarantineInput: quarantineInput, start: start, setTilesKey: setTilesKey};
  if(typeof module !== 'undefined') module.exports = root.WorldSimPage;
})(globalThis);
