// Campaign mode on the web front end (ADR 0045): pick Order or Disorder, spend points on powers,
// win or lose. Self-starts once app.js has published globalThis.worldSim; the rules run in Rust.
// URL ?side=order|disorder|explore skips the picker (replay and tests).
import {SIDES, POWER_NAMES, powerState, pips, hud, ending, eventToast} from './goals-rules.js';
import {iconHtml} from './icons.js';

const POLL_MS = 250;

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
  e.append(...kids.filter(k => k != null));
  return e;
}

function toast(msg, ms = 3200) {
  const t = document.getElementById('toast'); if (!t) return;
  t.textContent = msg; t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), ms);
}

export function initGoals({sim, plague}) {
  // "Nairobi, Kenya": every place on the board has a name and a country (ADR 0050).
  const nameOf = id => sim.placeLabel?.(id) || sim.cityName(id) || `place ${id}`;
  const state = {side: null, ended: false, lastEvent: sim.snapshot().eventCount, goals: null};

  // ---- one-screen launch sheet (Order / Disorder / Free Sandbox) ----
  const card = side => {
    const s = SIDES[side];
    const ico = el('span', {class: 'goals-icon', 'aria-hidden': 'true'});
    ico.innerHTML = iconHtml(side, s.icon);
    return el('button', {type: 'button', class: `goals-side goals-${side}`, 'data-side': side, onclick: () => begin(side)},
      ico,
      el('b', {}, s.name), el('span', {class: 'goals-goal'}, s.goal), el('small', {}, s.how),
      el('span', {class: 'goals-go'}, s.start));
  };
  const sandboxIco = el('span', {class: 'goals-sandbox-ico', 'aria-hidden': 'true'});
  sandboxIco.innerHTML = iconHtml('sandbox');
  const picker = el('div', {id: 'goals-picker', class: 'goals-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'goals-picker-title'},
    el('div', {class: 'goals-card glass'},
      el('p', {class: 'ws-eyebrow'}, 'WORLD SIMULATOR'),
      el('h1', {id: 'goals-picker-title'}, 'Choose your mode'),
      el('p', {class: 'goals-lede'}, 'Play a timed campaign with points, or open the full Earth-to-Universe sandbox.'),
      el('div', {class: 'goals-sides'}, card('order'), card('disorder')),
      el('button', {type: 'button', class: 'goals-secondary goals-sandbox-btn', id: 'goals-explore', onclick: () => { explore(); }},
        sandboxIco, el('span', {}, 'Free Sandbox · No limits'))));

  // ---- goals panel, inside the status card ----
  const pipRow = el('span', {class: 'goals-pips', 'aria-hidden': 'true'});
  const ptsText = el('span', {class: 'goals-pts'});
  const bar = el('i');
  const barLabel = el('span', {class: 'goals-bar-label'});
  const lines = el('ul', {class: 'goals-lines'});
  const badge = el('span', {class: 'goals-badge'});
  const panel = el('div', {id: 'goals', hidden: ''},
    el('div', {class: 'goals-row'}, badge, pipRow, ptsText),
    el('div', {class: 'goals-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100'}, bar, barLabel),
    lines);
  document.getElementById('status')?.append(panel);

  // ---- win / lose ----
  const endTitle = el('h1', {id: 'goals-end-title'}), endText = el('p', {class: 'goals-lede'});
  const end = el('div', {id: 'goals-end', class: 'goals-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'goals-end-title', hidden: ''},
    el('div', {class: 'goals-card glass'},
      el('p', {class: 'ws-eyebrow'}, 'CAMPAIGN COMPLETE'),
      endTitle, endText,
      el('div', {class: 'goals-actions'},
        el('button', {type: 'button', class: 'goals-primary', id: 'goals-replay', onclick: () => replay(state.side)}, 'Play again'),
        el('button', {type: 'button', class: 'goals-secondary', id: 'goals-switch', onclick: () => replay(state.side === 'order' ? 'disorder' : 'order')}, 'Switch side'),
        el('button', {type: 'button', class: 'goals-link', id: 'goals-look', onclick: () => { end.hidden = true; explore({keepWorld: true}); }}, 'Continue in free sandbox'))));
  document.body.append(picker, end);

  // ---- power buttons: cost badges, hidden for the other side, greyed out when short ----
  const buttons = [...document.querySelectorAll('#powers button[data-power]')];
  for (const b of buttons) b.append(el('span', {class: 'goals-cost'}));
  function paintPowers(goals) {
    for (const b of buttons) {
      const p = powerState(goals, b.dataset.power);
      b.hidden = !p.visible;
      b.disabled = !p.affordable;
      b.classList.toggle('goals-short', !!goals && !p.affordable);
      b.querySelector('.goals-cost').textContent = goals ? p.label : '';
      b.title = goals && p.visible ? `${POWER_NAMES[b.dataset.power]} costs ${p.cost} points` : '';
    }
  }

  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) {} return null; };
  function showPicker() {
    end.hidden = true;
    const w = document.getElementById('welcome'); if (w) w.hidden = true;
    picker.hidden = false;
  }
  function setBadge(side) {
    badge.innerHTML = `<span class="goals-badge-ico" aria-hidden="true">${iconHtml(side, SIDES[side].icon)}</span>${SIDES[side].name}`;
  }
  function begin(side) {
    if (!SIDES[side]) return;
    picker.hidden = true; end.hidden = true;
    const w = document.getElementById('welcome'); if (w) w.hidden = true;
    const g = document.getElementById('gameover'); if (g) g.hidden = true;
    store('worldsim.welcomed', '1');
    const fromSandbox = !state.side && !sim.goals();
    if (fromSandbox) {
      const stashed = !!globalThis.worldSim?.funCrisis?.stashSandbox?.();
      const snap = plague.snapshot;
      if (stashed || (snap?.day ?? 0) > 0 || (snap?.infected ?? 0) > 0 || (snap?.dead ?? 0) > 0 || (snap?.disasters ?? 0) > 0) {
        plague.reset?.();
      }
    }
    if (!sim.campaignStart(side)) {
      if (fromSandbox) globalThis.worldSim?.funCrisis?.restoreSandbox?.();
      return;
    }
    state.side = side; state.ended = false; state.lastEvent = sim.snapshot().eventCount;
    document.body.dataset.campaign = side;
    panel.hidden = false;
    setBadge(side);
    plague.setRate?.(1);
    if (side === 'order') plague.start?.();
    globalThis.worldSim?.funCrisis?.syncBeacons?.();
    toast(SIDES[side].goal, 4000);
    update();
  }
  function resume() {
    picker.hidden = true; end.hidden = true;
    for (const id of ['welcome', 'gameover']) { const n = document.getElementById(id); if (n) n.hidden = true; }
    store('worldsim.welcomed', '1');
    const g = sim.goals();
    if (!g) { explore(); return; }
    state.side = g.side; state.ended = false; state.lastEvent = sim.snapshot().eventCount;
    document.body.dataset.campaign = g.side;
    panel.hidden = false;
    setBadge(g.side);
    if (g.side === 'order') plague.start?.(true);
    update();
  }
  function explore({keepWorld = false} = {}) {
    picker.hidden = true;
    const w = document.getElementById('welcome'); if (w) w.hidden = true;
    store('worldsim.welcomed', '1');
    const leavingCampaign = !!(state.side || sim.goals());
    if (leavingCampaign) sim.campaignEnd();
    state.side = null; state.goals = null;
    delete document.body.dataset.campaign;
    panel.hidden = true;
    paintPowers(null);
    if (leavingCampaign) globalThis.worldSim?.funCrisis?.restoreSandbox?.({keepWorld});
    else globalThis.worldSim?.funCrisis?.syncBeacons?.();
  }
  function replay(side) {
    if (!SIDES[side]) return;
    if (plague.reset) {
      if (!state.side && !sim.goals()) globalThis.worldSim?.funCrisis?.stashSandbox?.();
      plague.reset();
      begin(side);
      return;
    }
    const u = new URL(location.href); u.searchParams.set('side', side); location.href = u.href;
  }

  function update() {
    const goals = state.goals = sim.goals();
    if (!goals) return;
    const st = document.getElementById('status');
    if (st) document.documentElement.style.setProperty('--status-bottom', `${Math.ceil(st.getBoundingClientRect().bottom)}px`);
    const snap = sim.snapshot();
    pipRow.replaceChildren(...pips(goals).map(on => el('b', {class: on ? 'on' : ''})));
    ptsText.textContent = `${goals.points} pts`;
    const h = hud(goals, snap);
    bar.style.width = `${Math.round(h.progress * 100)}%`;
    bar.parentElement.setAttribute('aria-valuenow', String(Math.round(h.progress * 100)));
    barLabel.textContent = h.label;
    panel.classList.toggle('danger', h.danger);
    lines.replaceChildren(...h.lines.map(t => el('li', {}, t)));
    paintPowers(goals);
    for (; state.lastEvent < snap.eventCount; state.lastEvent++) {
      const ev = sim.event(state.lastEvent), msg = ev && eventToast(ev, nameOf);
      if (msg) toast(msg);
    }
    if (goals.outcome !== 'playing' && !state.ended) {
      state.ended = true;
      plague.setRate?.(0);
      plague.refresh?.();
      const e = ending(goals, snap);
      endTitle.textContent = e.title; endText.textContent = e.text;
      end.dataset.won = String(e.won);
      end.hidden = false;
    }
  }
  setInterval(() => { if (state.side) update(); }, POLL_MS);

  const asked = new URLSearchParams(location.search).get('side');
  if (SIDES[asked]) begin(asked); else explore();
  return {begin, explore, resume, replay, showPicker, update, get side() { return state.side; }, get goals() { return state.goals; }};
}

// Self-start: goals.css is loaded statically in index.html to prevent FOUC.
if (typeof document !== 'undefined') {
  const wait = setInterval(() => {
    const w = globalThis.worldSim;
    if (!w || !w.plague || !w.sim) return;
    clearInterval(wait);
    w.goals = initGoals(w);
  }, 100);
}
