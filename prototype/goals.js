// Campaign mode on the web front end (ADR 0045): pick Order or Disorder, spend points on powers,
// win or lose. Self-starts once app.js has published globalThis.worldSim; the rules run in Rust.
// URL ?side=order|disorder|explore skips the picker (replay and tests).
import {SIDES, POWER_NAMES, powerState, pips, hud, ending, eventToast} from './goals-rules.js';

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

  // ---- side picker ----
  const card = side => {
    const s = SIDES[side];
    return el('button', {type: 'button', class: `goals-side goals-${side}`, 'data-side': side, onclick: () => begin(side)},
      el('span', {class: 'goals-icon', 'aria-hidden': 'true'}, s.icon),
      el('b', {}, s.name), el('span', {class: 'goals-goal'}, s.goal), el('small', {}, s.how),
      el('span', {class: 'goals-go'}, s.start));
  };
  const picker = el('div', {id: 'goals-picker', class: 'goals-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'goals-picker-title'},
    el('div', {class: 'goals-card glass'},
      el('h1', {id: 'goals-picker-title'}, 'Choose your side'),
      el('p', {class: 'goals-lede'}, 'You start with 5 points and earn 1 every 12 days. Each power costs points.'),
      el('div', {class: 'goals-sides'}, card('order'), card('disorder')),
      el('button', {type: 'button', class: 'goals-link', id: 'goals-explore', onclick: () => { explore(); guide(); }}, 'Just explore, no goal')));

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
    el('div', {class: 'goals-card glass'}, endTitle, endText,
      el('div', {class: 'goals-actions'},
        el('button', {type: 'button', class: 'goals-primary', id: 'goals-replay', onclick: () => replay(state.side)}, 'Play again'),
        el('button', {type: 'button', class: 'goals-secondary', id: 'goals-switch', onclick: () => replay(state.side === 'order' ? 'disorder' : 'order')}, 'Switch side'),
        el('button', {type: 'button', class: 'goals-link', id: 'goals-look', onclick: () => { end.hidden = true; explore(); }}, 'Keep looking around'))));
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

  // The first-run guide (#welcome, app.js) is for free play; a side card already explains itself.
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) {} return null; };
  function guide() {
    const w = document.getElementById('welcome');
    if (w && store('worldsim.welcomed') !== '1') { w.hidden = false; document.getElementById('welcome-start')?.focus(); }
  }
  function begin(side) {
    picker.hidden = true; end.hidden = true;
    const w = document.getElementById('welcome'); if (w) w.hidden = true;
    const g = document.getElementById('gameover'); if (g) g.hidden = true;
    store('worldsim.welcomed', '1');
    if (!sim.campaignStart(side)) return;
    state.side = side; state.ended = false; state.lastEvent = sim.snapshot().eventCount;
    document.body.dataset.campaign = side;
    panel.hidden = false;
    badge.textContent = `${SIDES[side].icon} ${SIDES[side].name}`;
    // Order: the world strikes on its own clock, so time runs from the start. Disorder: from the first cast.
    if (side === 'order') plague.start?.();
    toast(SIDES[side].goal, 4000);
    update();
  }
  // Pick up a campaign the loaded save was in (plague.resume has already loaded the world).
  function resume() {
    picker.hidden = true; end.hidden = true;
    for (const id of ['welcome', 'gameover']) { const n = document.getElementById(id); if (n) n.hidden = true; }
    store('worldsim.welcomed', '1');
    const g = sim.goals();
    if (!g) { explore(); return; }
    state.side = g.side; state.ended = false; state.lastEvent = sim.snapshot().eventCount;
    document.body.dataset.campaign = g.side;
    panel.hidden = false;
    badge.textContent = `${SIDES[g.side].icon} ${SIDES[g.side].name}`;
    // plague.resume already restarted the clock for any world with activity; Order's strikes need it from day 0. A paused clock stays paused.
    if (g.side === 'order') plague.start?.(true);
    update();
  }
  function explore() {
    picker.hidden = true;
    sim.campaignEnd();
    state.side = null; state.goals = null;
    delete document.body.dataset.campaign;
    panel.hidden = true;
    paintPowers(null);
  }
  function replay(side) {
    if (plague.reset) { plague.reset(); begin(side); return; }
    const u = new URL(location.href); u.searchParams.set('side', side); location.href = u.href;
  }

  function update() {
    const goals = state.goals = sim.goals();
    if (!goals) return;
    // The goals panel makes #status taller; on a phone the zoom ruler sits below it (goals.css).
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
  if (asked === 'explore') explore(); else if (SIDES[asked]) begin(asked); else picker.hidden = false;
  return {begin, explore, resume, replay, update, get side() { return state.side; }, get goals() { return state.goals; }};
}

// Self-start: load the stylesheet, then wait for app.js to publish the simulation.
if (typeof document !== 'undefined') {
  document.head.append(Object.assign(document.createElement('link'), {rel: 'stylesheet', href: new URL('./goals.css', import.meta.url).href}));
  const wait = setInterval(() => {
    const w = globalThis.worldSim;
    if (!w || !w.plague || !w.sim) return;
    clearInterval(wait);
    w.goals = initGoals(w);
  }, 100);
}
