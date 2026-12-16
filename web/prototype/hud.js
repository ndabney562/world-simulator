// One HUD (#228): arranges the existing panels into four zones and keeps one context slot above the dock.
// Presentation only: it reads sim state, never changes it (ADR 0008). Self-starts like goals.js.
import {powerState, hud as goalsHud} from './goals-rules.js';
import {nextStep} from './hud-rules.js';

const SVG = path => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const narrow = () => matchMedia('(max-width:600px)').matches;

export function initHud(world = globalThis.worldSim) {
  const $ = id => document.getElementById(id);
  document.body.classList.add('hud');

  // dock: scale readout + powers, side by side at the bottom
  const dock = Object.assign(document.createElement('div'), {id: 'dock'});
  $('powers').before(dock); dock.append($('readout'), $('powers'));

  // crisp inline SVG icons for primary power buttons (replaces raw OS emojis)
  const POWER_ICONS = {
    outbreak: SVG('<circle cx="12" cy="12" r="5"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M4.9 4.9l2.1 2.1m10 10 2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1"/>'),
    disaster: SVG('<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z"/>'),
    aid: SVG('<path d="M12 5v14M5 12h14"/>'),
  };
  for (const [k, svg] of Object.entries(POWER_ICONS)) {
    const ico = document.querySelector(`#powers button[data-power="${k}"] .ico`);
    if (ico) ico.innerHTML = svg;
  }

  // help moves to the right column; on a phone the search bar is a button that opens into a field
  const help = $('help'); document.body.append(help);
  const bar = $('search-bar'), input = $('search');
  const open = Object.assign(document.createElement('button'), {id: 'search-open', type: 'button', innerHTML: SVG('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>')});
  open.setAttribute('aria-label', 'Search for a place');
  bar.querySelector('svg')?.remove(); bar.prepend(open);
  open.addEventListener('click', () => { bar.classList.add('open'); input.focus(); });
  input.addEventListener('blur', () => setTimeout(() => bar.classList.remove('open'), 150));
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && narrow()) setTimeout(() => input.blur(), 50); });

  // status: compact on a phone; the chevron (or a tap on the card) opens the details
  const st = $('status');
  const more = Object.assign(document.createElement('button'), {id: 'st-more', type: 'button', innerHTML: SVG('<path d="M6 9l6 6 6-6"/>')});
  st.querySelector('.st-top').append(more);
  const setOpen = on => { st.classList.toggle('open', on); more.setAttribute('aria-expanded', String(on)); more.setAttribute('aria-label', on ? 'Show less' : 'Show more'); };
  setOpen(!narrow());
  more.addEventListener('click', e => { e.stopPropagation(); setOpen(!st.classList.contains('open')); });
  st.addEventListener('click', e => { if (!e.target.closest('button')) setOpen(!st.classList.contains('open')); });

  // the ruler names every stop only while a finger or the mouse is on it
  const rb = $('ruler-bar');
  rb.addEventListener('pointerdown', () => document.body.classList.add('ruler-touch'));
  addEventListener('pointerup', () => document.body.classList.remove('ruler-touch'));
  addEventListener('pointercancel', () => document.body.classList.remove('ruler-touch'));

  // one context slot: hint > resident card > streets banner > next step
  const next = Object.assign(document.createElement('div'), {id: 'next', className: 'glass'});
  next.setAttribute('role', 'status'); next.hidden = true;
  document.body.append(next);
  const slot = ['hint', 'resident', 'host-card', 'streets-banner'].map($);
  const shown = el => el && !el.hidden && el.getClientRects().length > 0;

  const thumb = $('ruler-thumb'), scaleRef = $('scale-ref');
  let last = null, lastCtxH = '', lastStBot = '';
  function update() {
    if (thumb.dataset.name !== scaleRef.textContent) thumb.dataset.name = scaleRef.textContent;
    const stBot = `${Math.ceil(st.getBoundingClientRect().bottom)}px`;
    if (stBot !== lastStBot) { lastStBot = stBot; document.documentElement.style.setProperty('--status-bottom', stBot); }
    const w = globalThis.worldSim || world;
    const goals = w?.goals?.goals || null;
    const buttons = [...document.querySelectorAll('#powers button[data-power]')];
    const usable = buttons.filter(b => powerState(goals, b.dataset.power).visible);
    const state = {
      ready: !!w?.plague,
      where: document.body.classList.contains('micro') ? 'micro' : document.body.classList.contains('space') ? 'space' : document.body.classList.contains('person') ? 'person' : 'earth',
      side: w?.goals?.side || null,
      over: !!goals && goals.outcome !== 'playing',
      affordable: usable.some(b => powerState(goals, b.dataset.power).affordable),
      goalLines: goals && w?.sim ? goalsHud(goals, w.sim.snapshot()).lines : [],
      started: !!w?.plague?.snapshot && (w.plague.snapshot.infected > 0 || w.plague.snapshot.dead > 0),
    };
    last = state; const text = nextStep(state);
    const busy = slot.some(shown);
    const quiet = state.where === 'space' || state.where === 'micro' || (!state.side && state.started && state.where === 'earth');
    const hide = busy || quiet || !text; if (next.hidden !== hide) next.hidden = hide; // setting the same value still wakes every observer
    if (next.textContent !== text) next.textContent = text;
    const aside = el => el?.id === 'resident' && document.body.classList.contains('person') && matchMedia('(min-width:1250px)').matches;
    const vis = [...slot, next].find(el => shown(el) && !aside(el));
    const ctxH = `${vis ? Math.ceil(vis.getBoundingClientRect().height) + 6 : 0}px`;
    if (ctxH !== lastCtxH) { lastCtxH = ctxH; document.documentElement.style.setProperty('--ctx-h', ctxH); } // a write restyles the page: only when it changes
  }
  update();
  setInterval(update, 200);
  // and at once (before the next paint) when the scene or the slot changes, so a toast never sits over a fresh hint
  const mo = new MutationObserver(() => update());
  mo.observe(document.body, {attributes: true, attributeFilter: ['class']});
  for (const el of slot) if (el) mo.observe(el, {attributes: true, attributeFilter: ['hidden']});
  return {update, setOpen, get state() { return last; }, get next() { return next.hidden ? '' : next.textContent; }};
}

if (typeof document !== 'undefined') {
  const start = () => { const h = initHud(); const wait = setInterval(() => { if (globalThis.worldSim) { clearInterval(wait); globalThis.worldSim.hud = h; } }, 100); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
}
