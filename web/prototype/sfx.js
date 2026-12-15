// Sound for every cast (ADR 0049 item 2), synthesized with Web Audio: no audio files, nothing licensed.
// The audio context is made on the first tap or key press (browsers allow sound only after one), and a
// mute button in the status panel turns it all off; the choice is kept in localStorage.
import {droneParams} from './fx-rules.js';

const KEY = 'worldsim.muted';

// The mute button: in the status panel's top row, beside the speed button (look B Arcade, fx.css).
export function muteButton() {
  const b = Object.assign(document.createElement('button'), {id: 'mute', type: 'button'});
  const row = document.querySelector('#status .st-top'), speed = document.getElementById('speed');
  if (row) row.insertBefore(b, speed || null); else document.body.append(b);
  return b;
}

export function initSfx({button = null} = {}) {
  let ctx = null, master = null, noiseBuf = null, drone = null;
  let muted = false; try { muted = localStorage.getItem(KEY) === '1'; } catch (e) {}
  const played = []; // names of the sounds played, newest last (tests read the last few)

  function start() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext; if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = muted ? 0 : 0.9;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6;
    master.connect(comp).connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); let s = 12345;
    for (let i = 0; i < d.length; i++) { s = (s * 1103515245 + 12345) >>> 0; d[i] = s / 2147483648 - 1; }
  }
  // First gesture anywhere makes the context (capture, so a tap on a power button counts).
  const gesture = () => { start(); };
  addEventListener('pointerdown', gesture, true); addEventListener('keydown', gesture, true); addEventListener('touchend', gesture, true);

  function setMuted(on) {
    muted = !!on;
    try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch (e) {}
    if (master) master.gain.setTargetAtTime(muted ? 0 : 0.9, ctx.currentTime, 0.03);
    paintButton();
  }
  function paintButton() {
    if (!button) return;
    button.setAttribute('aria-pressed', String(muted));
    button.setAttribute('aria-label', muted ? 'Sound off. Tap to turn on.' : 'Sound on. Tap to mute.');
    button.title = muted ? 'Sound off' : 'Sound on';
    button.dataset.muted = muted ? '1' : '0';
    button.innerHTML = muted
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>';
  }
  if (button) { button.addEventListener('click', e => { e.stopPropagation(); start(); setMuted(!muted); }); paintButton(); }

  // ---- building blocks ----
  const ready = () => ctx && ctx.state !== 'closed' && !muted;
  function env(g, t0, a, peak, dec) { g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + dec); }
  function noise(t0, dur, {type = 'lowpass', f = 800, f2 = f, q = 0.7, peak = 0.5, a = 0.005, dest = master} = {}) {
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const flt = ctx.createBiquadFilter(); flt.type = type; flt.Q.value = q;
    flt.frequency.setValueAtTime(f, t0); flt.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t0 + dur);
    const g = ctx.createGain(); env(g, t0, a, peak, dur);
    src.connect(flt).connect(g).connect(dest); src.start(t0, Math.random()); src.stop(t0 + a + dur + 0.05);
    return g;
  }
  function tone(t0, dur, {type = 'sine', f = 440, f2 = f, peak = 0.3, a = 0.005, dest = master} = {}) {
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f, t0); o.frequency.exponentialRampToValueAtTime(Math.max(10, f2), t0 + dur);
    const g = ctx.createGain(); env(g, t0, a, peak, dur);
    o.connect(g).connect(dest); o.start(t0); o.stop(t0 + a + dur + 0.05);
    return o;
  }

  // ---- the sounds ----
  const SOUNDS = {
    quake(t) { tone(t, 1.6, {f: 70, f2: 24, peak: 0.9}); noise(t, 2.6, {f: 180, f2: 60, peak: 0.8, a: 0.02}); noise(t, 0.35, {f: 2200, f2: 300, peak: 0.35}); for (let i = 0; i < 5; i++) noise(t + 0.2 + i * 0.28 + Math.random() * 0.1, 0.25, {type: 'bandpass', f: 400 + Math.random() * 500, q: 2, peak: 0.18}); },
    storm(t) { noise(t, 2.4, {type: 'bandpass', f: 300, f2: 1400, q: 1.2, peak: 0.45, a: 0.25}); noise(t + 0.05, 0.5, {f: 5000, f2: 400, peak: 0.5}); tone(t, 1.2, {f: 60, f2: 30, peak: 0.55}); noise(t + 0.35, 1.6, {f: 240, f2: 50, peak: 0.6, a: 0.01}); },
    fire(t) { tone(t, 0.9, {f: 90, f2: 30, peak: 0.9}); noise(t, 1.2, {f: 1600, f2: 120, peak: 0.7}); for (let i = 0; i < 14; i++) noise(t + 0.15 + Math.random() * 1.6, 0.04, {type: 'highpass', f: 2500 + Math.random() * 3000, peak: 0.12 + Math.random() * 0.12}); },
    flood(t) { noise(t, 1.4, {type: 'bandpass', f: 1800, f2: 220, q: 0.9, peak: 0.6, a: 0.02}); tone(t, 0.6, {f: 120, f2: 45, peak: 0.5}); noise(t + 0.3, 1.8, {f: 700, f2: 200, peak: 0.25, a: 0.3}); },
    outbreak(t) { const o = tone(t, 0.55, {type: 'sawtooth', f: 220, f2: 70, peak: 0.22}); const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 23; lg.gain.value = 40; lfo.connect(lg).connect(o.frequency); lfo.start(t); lfo.stop(t + 0.6);
      noise(t, 0.5, {type: 'bandpass', f: 900, f2: 250, q: 6, peak: 0.35}); noise(t + 0.08, 1.1, {type: 'bandpass', f: 400, f2: 2600, q: 1, peak: 0.2, a: 0.2}); },
    aid(t) { [0, 0.09, 0.18, 0.3].forEach((d, i) => { const f = [880, 1108.7, 1318.5, 1760][i]; tone(t + d, 1.2, {f, peak: 0.16}); tone(t + d, 0.6, {f: f * 2.76, peak: 0.03}); }); },
    pop(t) { tone(t, 0.12, {f: 900, f2: 300, peak: 0.12}); noise(t, 0.06, {type: 'highpass', f: 3000, peak: 0.06}); },
    click(t) { tone(t, 0.05, {type: 'square', f: 1400, f2: 900, peak: 0.05}); },
    arm(t) { tone(t, 0.09, {type: 'triangle', f: 520, f2: 780, peak: 0.12}); },
    mission(t) { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(t + i * 0.075, 0.35, {type: 'triangle', f, peak: 0.18})); },
    unlock(t) { [587.33, 739.99, 880, 1174.66, 1479.98].forEach((f, i) => tone(t + i * 0.08, 0.5, {type: 'sine', f, peak: 0.2})); },
    smite(t) { noise(t, 0.18, {type: 'highpass', f: 2400, f2: 600, peak: 0.75, a: 0.002}); tone(t, 0.85, {type: 'sawtooth', f: 140, f2: 28, peak: 0.55}); noise(t + 0.06, 1.1, {f: 260, f2: 55, peak: 0.65, a: 0.01}); },
    bless(t) { [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(t + i * 0.06, 0.9, {type: 'sine', f, peak: 0.14})); },
    panic(t) { tone(t, 0.45, {type: 'sawtooth', f: 320, f2: 740, peak: 0.2}); tone(t + 0.18, 0.4, {type: 'sawtooth', f: 420, f2: 880, peak: 0.18}); },
    calm(t) { [392, 493.88, 587.33].forEach((f, i) => tone(t + i * 0.08, 1.1, {type: 'sine', f, peak: 0.13, a: 0.08})); },
    shoot(t) { tone(t, 0.14, {type: 'triangle', f: 1200, f2: 340, peak: 0.16}); noise(t, 0.05, {type: 'bandpass', f: 2200, q: 2, peak: 0.1}); },
    comet(t) { noise(t, 1.1, {type: 'bandpass', f: 900, f2: 180, q: 1.5, peak: 0.35, a: 0.08}); tone(t, 0.9, {type: 'sine', f: 420, f2: 90, peak: 0.22}); },
  };
  function play(name) {
    played.push(name); if (played.length > 20) played.shift();
    if (!ready() || !SOUNDS[name]) return false;
    SOUNDS[name](ctx.currentTime + 0.01); return true;
  }

  // ---- the tension drone (two detuned saws through a low-pass), following the world status ----
  function setDrone(level, started) {
    if (!ctx) return;
    const p = droneParams(level, started);
    if (!drone) {
      if (!p.gain) return;
      const g = ctx.createGain(); g.gain.value = 0;
      const flt = ctx.createBiquadFilter(); flt.type = 'lowpass'; flt.Q.value = 3;
      const a = ctx.createOscillator(), b = ctx.createOscillator(); a.type = b.type = 'sawtooth'; b.detune.value = 9;
      const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.13; lfo.connect(lg).connect(flt.frequency);
      a.connect(flt); b.connect(flt); flt.connect(g).connect(master); a.start(); b.start(); lfo.start();
      drone = {g, flt, a, b, lg, level: -1};
    }
    const key = `${level}|${started}`;
    if (drone.key === key) return;
    drone.key = key;
    const t = ctx.currentTime;
    drone.g.gain.setTargetAtTime(p.gain, t, 1.2);
    drone.a.frequency.setTargetAtTime(p.freq, t, 1.5); drone.b.frequency.setTargetAtTime(p.freq * 1.5, t, 1.5);
    drone.flt.frequency.setTargetAtTime(p.cutoff, t, 1.5); drone.lg.gain.setTargetAtTime(p.cutoff * p.wobble * 0.4, t, 1.5);
  }

  return {
    play, setDrone, setMuted, start,
    get muted() { return muted; },
    get context() { return ctx; },
    get state() { return ctx ? ctx.state : 'none'; },
    get droneGain() { return drone ? droneParams(...drone.key.split('|').map((v, i) => (i ? v === 'true' : +v))).gain : 0; },
    played: () => played.slice(),
  };
}
