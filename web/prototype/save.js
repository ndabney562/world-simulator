// Saves in the browser (ADR 0047): autosave to localStorage and a Continue button on the side
// picker and the welcome sheet. Rust writes and reads the bytes (sim.save / plague.resume);
// the policy and text live in save-rules.js. Self-starts once goals.js has published worldSim.goals.
import {SAVE_KEY, makeEnvelope, parseEnvelope, describe, fromBase64, shouldSave, MESSAGES} from './save-rules.js';

const POLL_MS = 1000;

function toast(msg, ms = 5000) {
  const t = document.getElementById('toast'); if (!t) return;
  t.textContent = msg; t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), ms);
}

export function initSaves({sim, plague, goals, storage = globalThis.localStorage}) {
  const read = () => { try { return storage.getItem(SAVE_KEY); } catch (e) { return null; } };
  const write = text => { try { storage.setItem(SAVE_KEY, text); return true; } catch (e) { return false; } };
  const clear = () => { try { storage.removeItem(SAVE_KEY); } catch (e) {} paintButtons(); };
  let last = null;      // {day, events, at} of the latest save written or loaded

  // The saved game on disk, or the reason there is none. A save we cannot read is dropped with a message.
  function saved() {
    const text = read();
    const p = parseEnvelope(text);
    if (p.error === 'empty') return null;
    if (p.error) { clear(); toast(MESSAGES[p.error]); return null; }
    return p.env;
  }

  function saveNow(force = false) {
    const snap = sim.snapshot(), g = sim.goals(), now = Date.now();
    // A finished run (or a collapsed free-play world) has nothing to continue: drop its save.
    if ((g && g.outcome !== 'playing') || (!g && snap.statusLevel === 3)) { if (read() != null) clear(); return false; }
    if (!shouldSave({snap, goals: g, last, now, force})) return false;
    if (!write(makeEnvelope({bytes: sim.save(), snap, goals: g, now, casts: plague.casts || []}))) return false;
    last = {day: snap.day, events: snap.eventCount, at: now};
    return true;
  }

  function resume() {
    const env = saved();
    if (!env) return false;
    let bytes;
    try { bytes = fromBase64(env.data); } catch (e) { clear(); toast(MESSAGES.unreadable); return false; }
    const r = plague.resume(bytes, env.casts);
    if (r.error) { clear(); toast(MESSAGES[r.error]); return false; }
    const s = sim.snapshot();
    last = {day: s.day, events: s.eventCount, at: Date.now()};
    goals.resume();
    toast(`Welcome back. ${describe(env)}.`, 3500);
    return true;
  }

  // ---- Continue buttons ----
  const buttons = [];
  function addButton(host, cls) {
    if (!host) return;
    const b = Object.assign(document.createElement('button'), {type: 'button', className: cls, hidden: true});
    b.id = `${host.closest('[id]').id}-continue`;
    b.addEventListener('click', resume);
    host.querySelector('p.goals-lede, p.lede')?.after(b); buttons.push(b);
  }
  addButton(document.querySelector('#goals-picker .goals-card'), 'goals-primary save-continue');
  addButton(document.querySelector('#welcome .card, #welcome > div'), 'primary save-continue');
  function paintButtons() {
    const p = parseEnvelope(read());
    for (const b of buttons) {
      b.hidden = !p.env;
      if (p.env) b.textContent = `Continue: ${describe(p.env)}`;
    }
  }
  saved(); // drops an unreadable save at once and says so
  paintButtons();

  setInterval(() => { if (saveNow()) paintButtons(); }, POLL_MS);
  const onHide = () => { if (saveNow(true)) paintButtons(); };
  addEventListener('pagehide', onHide);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') onHide(); });
  return {saveNow, resume, clear, saved, describe: () => { const e = saved(); return e ? describe(e) : ''; }};
}

if (typeof document !== 'undefined') {
  const wait = setInterval(() => {
    const w = globalThis.worldSim;
    if (!w || !w.plague || !w.sim || !w.goals) return;
    clearInterval(wait);
    w.saves = initSaves({sim: w.sim, plague: w.plague, goals: w.goals});
  }, 100);
}
