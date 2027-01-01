// One HUD (#228 + World-Class Obsidian Spatial Design System):
// Single-row top telemetry bar, interactive Scale Switcher popover, whisper-thin scrubber rail,
// unified matte obsidian bottom dock, compact 1-row diagnostic strip, and Control Menu sheet.
// Presentation only: reads sim state, never mutates simulation rules (ADR 0008).
import {powerState, hud as goalsHud} from './goals-rules.js';
import {nextStep} from './hud-rules.js';
import {iconHtml} from './icons.js';
import {BIO_SYSTEM_ORDER, BIO_SYSTEMS} from './bio-systems-rules.js';
import {NON_HUMAN_MATTER_IDS, MATTER_TYPES} from './matter-rules.js';
import {SCALE_JUMP_TARGETS, WORLD_ACTIONS} from './fun-goals.js';
import {ACTION_ORDER, SCALE_ORDER} from './fun-crisis-controller.js';
import {SPACE_BODY_PHYSICS, formatAirTravel, formatHabitability, isEarthBaseline} from './biome-flyer-rules.js';
import {scaleStepperState} from './scale-ladder-rules.js';

const narrow = () => matchMedia('(max-width:600px)').matches;

const QUICK_CITIES = [
  {name: 'New York', lat: 40.6335, lon: -74.0255, h: 1200},
  {name: 'Tokyo', lat: 35.6595, lon: 139.7004, h: 1200},
  {name: 'London', lat: 51.5136, lon: -0.1340, h: 1200},
  {name: 'Paris', lat: 48.8590, lon: 2.3600, h: 1200},
  {name: 'Cairo', lat: 30.0609, lon: 31.2197, h: 1400},
  {name: 'Sydney', lat: -33.8861, lon: 151.2111, h: 1400},
];

const SCALE_GROUPS = [
  {title: 'Space', stops: [
    {layer: 'space', L: 26.9, label: 'Universe', sub: '93B ly'},
    {layer: 'space', L: 24.3, label: 'Supercluster', sub: '520M ly'},
    {layer: 'space', L: 21.0, label: 'Galaxy', sub: '100k ly'},
    {layer: 'space', L: 17.2, label: 'Interstellar', sub: '15 ly'},
    {layer: 'space', L: 13.1, label: 'Solar System', sub: '10B km'},
  ]},
  {title: 'Earth', stops: [
    {layer: 'earth', L: 7.1, label: 'Planet', sub: '12,700 km'},
    {layer: 'earth', L: 4.6, label: 'City', sub: '40 km'},
    {layer: 'earth', L: 2.4, label: 'Street', sub: '250 m'},
    {layer: 'earth', L: 0.35, label: 'Human', sub: '2 m'},
  ]},
  {title: 'Body', stops: [
    {layer: 'body', L: -0.38, label: 'Body Atlas', sub: '11 systems'},
  ]},
  {title: 'Cellular', stops: [
    {layer: 'cellular', L: -2.55, label: 'Capillary', sub: '3 mm'},
    {layer: 'cellular', L: -4.2, label: 'Cell', sub: '60 µm'},
    {layer: 'cellular', L: -6.6, label: 'Pathogen', sub: '250 nm'},
  ]},
  {title: 'Quantum', stops: [
    {layer: 'quantum', L: -8.7, label: 'Molecular', sub: '2 nm'},
    {layer: 'quantum', L: -10.2, label: 'Atomic', sub: '60 pm'},
    {layer: 'quantum', L: -14.2, label: 'Nucleus', sub: '6 fm'},
    {layer: 'quantum', L: -15.1, label: 'Proton', sub: '0.8 fm'},
    {layer: 'quantum', L: -34.8, label: 'Planck', sub: '10⁻³⁵ m'},
  ]},
];

function toast(msg, ms = 2600) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove('show'), ms);
}

export function initHud(world = globalThis.worldSim) {
  const $ = id => document.getElementById(id);
  document.body.classList.add('hud');

  // ---- Bottom dock: interactive scale readout + morphing powers/scale-verbs ----
  const dock = Object.assign(document.createElement('div'), {id: 'dock'});
  $('powers').before(dock);
  const readout = $('readout');
  readout.setAttribute('role', 'button');
  readout.setAttribute('tabindex', '0');
  readout.setAttribute('aria-haspopup', 'true');
  readout.setAttribute('aria-expanded', 'false');
  readout.setAttribute('aria-label', 'Switch scale');
  dock.append(readout, $('powers'));

  // Populate unified geometric SVG icons on core Earth powers
  for (const k of ['outbreak', 'disaster', 'aid']) {
    const ico = document.querySelector(`#powers button[data-power="${k}"] .ico`);
    if (ico) ico.innerHTML = iconHtml(k);
  }

  // ---- Interactive Scale Switcher Popover (1-tap jump to all 17 physical scales) ----
  const scalePop = Object.assign(document.createElement('div'), {
    id: 'scale-popover', className: 'glass', hidden: true,
  });
  scalePop.setAttribute('role', 'menu');
  scalePop.setAttribute('aria-label', 'Jump to scale');
  scalePop.innerHTML = `<div class="sp-head"><span>SCALE LAYERS</span><span class="sp-hint">Tap to jump</span></div><div class="sp-stepper" role="group" aria-label="Step through 17 physical scales"><button id="scale-step-out" type="button" class="sp-step-btn" aria-label="Zoom out one scale stop">‹ Out</button><span id="scale-step-pos" class="sp-step-pos" aria-live="polite">6/17 · Planet</span><button id="scale-step-in" type="button" class="sp-step-btn" aria-label="Zoom in one scale stop">In ›</button></div><div class="sp-scroll"></div>`;
  const spStepOut = scalePop.querySelector('#scale-step-out');
  const spStepPos = scalePop.querySelector('#scale-step-pos');
  const spStepIn = scalePop.querySelector('#scale-step-in');
  const spScroll = scalePop.querySelector('.sp-scroll');
  const spButtons = [];
  for (const group of SCALE_GROUPS) {
    const sec = Object.assign(document.createElement('div'), {className: 'sp-group'});
    sec.innerHTML = `<div class="sp-group-title">${group.title}</div><div class="sp-grid"></div>`;
    const grid = sec.querySelector('.sp-grid');
    for (const stop of group.stops) {
      const b = Object.assign(document.createElement('button'), {
        type: 'button', className: 'sp-stop',
      });
      b.dataset.l = String(stop.L);
      b.innerHTML = `<b>${stop.label}</b><small>${stop.sub}</small>`;
      b.addEventListener('click', () => {
        const w = globalThis.worldSim || world;
        closeScalePop();
        // The Body Atlas stop always opens the human atlas, not the last organ or matter sample picked.
        if (stop.layer === 'body') w?.micro?.setBioSystem?.('atlas');
        if (w?.enterLayer) w.enterLayer(stop.layer, {L: stop.L});
        else if (w?.flyToL) w.flyToL(stop.L);
      });
      grid.append(b);
      spButtons.push({stop, b});
    }
    spScroll.append(sec);
  }
  document.body.append(scalePop);

  // ---- Floating Depth & 3D Navigation Cluster: Step Out / Layer Badge / Dive In + Move/Orbit + Recenter ----
  const navControls = Object.assign(document.createElement('div'), {
    id: 'nav-controls', hidden: true,
  });
  const depthOutPill = Object.assign(document.createElement('button'), {
    id: 'depth-out-pill', type: 'button', className: 'glass', hidden: true,
  });
  depthOutPill.setAttribute('aria-label', 'Step out one depth layer');
  depthOutPill.addEventListener('click', () => {
    const w = globalThis.worldSim || world;
    w?.stepOut?.();
  });
  const depthBadge = Object.assign(document.createElement('span'), {
    id: 'depth-badge', className: 'glass', hidden: true,
  });
  const depthInPill = Object.assign(document.createElement('button'), {
    id: 'depth-in-pill', type: 'button', className: 'glass', hidden: true,
  });
  depthInPill.setAttribute('aria-label', 'Dive deeper into next depth layer');
  depthInPill.addEventListener('click', () => {
    const w = globalThis.worldSim || world;
    w?.diveDeeper?.();
  });
  const navModePill = Object.assign(document.createElement('button'), {
    id: 'nav-mode-pill', type: 'button', className: 'glass', hidden: true,
  });
  navModePill.setAttribute('aria-label', 'Toggle 1-finger Move or Orbit');
  navModePill.addEventListener('click', () => {
    const w = globalThis.worldSim || world;
    const nextMode = w?.toggleNavMode?.();
    if (nextMode) {
      navModePill.dataset.mode = nextMode;
      navModePill.textContent = nextMode === 'move' ? 'Move' : 'Orbit';
      toast(nextMode === 'move' ? '1-finger drag moves freely' : '1-finger drag orbits', 1600);
    }
  });
  const recenterPill = Object.assign(document.createElement('button'), {
    id: 'recenter-pill', type: 'button', className: 'glass', hidden: true,
  });
  recenterPill.setAttribute('aria-label', 'Recenter view');
  recenterPill.addEventListener('click', () => {
    const w = globalThis.worldSim || world;
    w?.recenter?.();
  });
  navControls.append(depthOutPill, depthBadge, depthInPill, navModePill, recenterPill);
  document.body.append(navControls);

  // ---- Floating Universal Matter & Biological Systems Switcher ----
  const bioBar = Object.assign(document.createElement('div'), {
    id: 'bio-system-bar', className: 'glass', hidden: true,
  });
  bioBar.setAttribute('role', 'tablist');
  bioBar.setAttribute('aria-label', 'Matter & human biological systems');
  const matterBtns = [];
  for (const id of NON_HUMAN_MATTER_IDS) {
    const m = MATTER_TYPES[id];
    const b = Object.assign(document.createElement('button'), {
      type: 'button', className: 'bio-pill matter-pill', textContent: m.shortLabel,
    });
    b.dataset.matter = id;
    b.style.setProperty('--sys-accent', m.accent);
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', 'false');
    b.addEventListener('click', () => {
      const w = globalThis.worldSim || world;
      if (!w?.micro?.setMatter) return;
      w.micro.setMatter(id);
      w.discover?.clearInspect?.();
      w.discover?.sync?.();
      update();
    });
    bioBar.append(b);
    matterBtns.push({id, b});
  }
  const bioSep = Object.assign(document.createElement('span'), {className: 'bio-sep'});
  bioSep.setAttribute('aria-hidden', 'true');
  bioBar.append(bioSep);
  const bioBtns = [];
  for (const id of BIO_SYSTEM_ORDER) {
    const sys = BIO_SYSTEMS[id];
    const b = Object.assign(document.createElement('button'), {
      type: 'button', className: 'bio-pill', textContent: sys.shortLabel,
    });
    b.dataset.system = id;
    b.style.setProperty('--sys-accent', sys.accent);
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', id === 'atlas' ? 'true' : 'false');
    b.addEventListener('click', () => {
      const w = globalThis.worldSim || world;
      if (!w?.micro?.setBioSystem) return;
      w.micro.setBioSystem(id);
      w.discover?.clearInspect?.();
      w.discover?.sync?.();
      update();
    });
    bioBar.append(b);
    bioBtns.push({id, b});
  }
  document.body.append(bioBar);

  const syncScalePop = () => {
    const w = globalThis.worldSim || world;
    const cursor = w?.scaleCursor?.();
    const curL = Number.isFinite(cursor?.L) ? cursor.L : parseFloat(readout.dataset.l || '7.1');
    const curLayer = cursor?.layer || readout.dataset.layer || '';
    const st = scaleStepperState(curLayer, curL);
    let best = spButtons[0], bestD = Infinity;
    for (const item of spButtons) {
      if (item.stop.layer !== st.stop.layer) continue;
      const d = Math.abs(item.stop.L - st.stop.L);
      if (d < bestD) { bestD = d; best = item; }
    }
    for (const item of spButtons) item.b.classList.toggle('active', item === best);
    if (spStepPos && spStepPos.textContent !== st.badge) spStepPos.textContent = st.badge;
    if (spStepOut) {
      spStepOut.disabled = !st.canStepOut;
      spStepOut.title = st.canStepOut ? `Zoom out to ${st.outLabel}` : 'At Observable Universe';
    }
    if (spStepIn) {
      spStepIn.disabled = !st.canStepIn;
      spStepIn.title = st.canStepIn ? `Zoom in to ${st.inLabel}` : 'At Planck Scale';
    }
  };
  spStepOut?.addEventListener('click', e => {
    e.stopPropagation();
    const w = globalThis.worldSim || world;
    w?.stepScale?.(-1);
    syncScalePop();
  });
  spStepIn?.addEventListener('click', e => {
    e.stopPropagation();
    const w = globalThis.worldSim || world;
    w?.stepScale?.(1);
    syncScalePop();
  });
  let allScalesBtn = null;
  let scalePopOpener = null;
  const openScalePop = (opener = null, focusFirst = false) => {
    scalePopOpener = opener;
    syncScalePop();
    scalePop.hidden = false;
    readout.setAttribute('aria-expanded', 'true');
    readout.classList.add('open');
    allScalesBtn?.setAttribute('aria-expanded', 'true');
    if (focusFirst) {
      const target = (spStepOut && !spStepOut.disabled) ? spStepOut : spStepIn;
      target?.focus?.();
    }
  };
  const closeScalePop = (restoreFocus = false) => {
    scalePop.hidden = true;
    readout.setAttribute('aria-expanded', 'false');
    readout.classList.remove('open');
    allScalesBtn?.setAttribute('aria-expanded', 'false');
    if (restoreFocus && scalePopOpener && typeof scalePopOpener.focus === 'function') {
      scalePopOpener.focus();
    }
    scalePopOpener = null;
  };
  scalePop.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeScalePop(true);
    }
  });
  readout.addEventListener('click', e => {
    e.stopPropagation();
    if (scalePop.hidden) openScalePop(readout, e.detail === 0); else closeScalePop();
  });
  readout.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (scalePop.hidden) openScalePop(readout, true); else closeScalePop(true); }
  });
  document.addEventListener('pointerdown', e => {
    if (!scalePop.hidden && !scalePop.contains(e.target) && !readout.contains(e.target) && !(allScalesBtn && allScalesBtn.contains(e.target))) closeScalePop();
  });

  // ---- Top-right Search + Menu trigger (aligned on ONE single top row!) ----
  const help = $('help');
  help.innerHTML = iconHtml('menu');
  help.setAttribute('aria-label', 'Menu and controls');
  document.body.append(help);

  const bar = $('search-bar'), input = $('search');
  const open = Object.assign(document.createElement('button'), {
    id: 'search-open', type: 'button', innerHTML: iconHtml('search'),
  });
  open.setAttribute('aria-label', 'Search for a place');
  bar.querySelector('svg')?.remove();
  bar.prepend(open);

  // Quick-jump city chips shown cleanly below search bar while open
  const quickRow = Object.assign(document.createElement('div'), {id: 'search-quick', className: 'glass', hidden: true});
  for (const c of QUICK_CITIES) {
    const chip = Object.assign(document.createElement('button'), {type: 'button', className: 'sq-chip', textContent: c.name});
    chip.addEventListener('pointerdown', e => {
      e.preventDefault();
      const w = globalThis.worldSim || world;
      const C = globalThis.Cesium;
      if (w?.viewer && C) {
        w.micro?.leavePerson?.();
        if (w.space?.active) w.exitSpace?.();
        w.viewer.camera.flyTo({
          destination: C.Cartesian3.fromDegrees(c.lon, c.lat - 0.008, c.h),
          orientation: {heading: 0, pitch: C.Math.toRadians(-38), roll: 0},
          duration: 2.0,
        });
        toast(`Flying to ${c.name}`);
      }
      closeSearch();
    });
    quickRow.append(chip);
  }
  document.body.append(quickRow);

  const openSearch = () => {
    closeScalePop();
    (globalThis.worldSim || world)?.biomeFlyer?.close?.({notify: false});
    bar.classList.add('open');
    quickRow.hidden = false;
    input.focus();
  };
  const closeSearch = () => {
    bar.classList.remove('open');
    quickRow.hidden = true;
    input.blur();
  };

  // ---- ADR 0054 Fun-First Crisis Bar + Persistent 1-Tap Scale Strip ----
  const installToolbarKeys = toolbar => {
    if ('focusGroup' in HTMLElement.prototype) return;
    const items = () => [...toolbar.querySelectorAll('button')];
    const init = () => items().forEach((b, i) => { b.tabIndex = i === 0 ? 0 : -1; });
    init();
    toolbar.addEventListener('focusin', ({target}) => {
      const list = items();
      if (list.includes(target)) list.forEach(b => { b.tabIndex = b === target ? 0 : -1; });
    });
    toolbar.addEventListener('keydown', e => {
      const list = items();
      if (!list.length) return;
      const rtl = getComputedStyle(toolbar).direction === 'rtl';
      const idx = list.indexOf(document.activeElement);
      if (idx < 0) return;
      let nextIdx = -1;
      if (e.key === 'ArrowRight') nextIdx = (idx + (rtl ? -1 : 1) + list.length) % list.length;
      else if (e.key === 'ArrowLeft') nextIdx = (idx + (rtl ? 1 : -1) + list.length) % list.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = list.length - 1;
      if (nextIdx >= 0) {
        e.preventDefault();
        list.forEach((b, i) => { b.tabIndex = i === nextIdx ? 0 : -1; });
        list[nextIdx].focus();
      }
    });
  };

  const funCard = Object.assign(document.createElement('section'), {
    id: 'fun-crisis-card', className: 'glass',
  });
  funCard.setAttribute('aria-label', 'Crisis response and scale jumps');
  funCard.innerHTML = `
    <div id="fun-crisis-body" class="fc-body" hidden>
      <div class="fc-gauges" aria-label="Crisis metrics">
        <div class="fc-gauge"><span class="fc-g-lbl">Spread</span><span class="fc-g-bar"><i id="fc-bar-spread" class="g-red"></i></span><b id="fc-val-spread">1.00×</b></div>
        <div class="fc-gauge"><span class="fc-g-lbl">Cure</span><span class="fc-g-bar"><i id="fc-bar-cure" class="g-green"></i></span><b id="fc-val-cure">0.20×</b></div>
        <div class="fc-gauge"><span class="fc-g-lbl">Trust</span><span class="fc-g-bar"><i id="fc-bar-trust" class="g-cyan"></i></span><b id="fc-val-trust">75%</b></div>
      </div>
      <div id="fun-crisis-outcome" class="fc-outcome" role="status" hidden>
        <div class="fc-out-copy">
          <strong id="fun-crisis-outcome-text"></strong>
          <small id="fun-crisis-outcome-meta"></small>
        </div>
        <button id="fun-crisis-retry" type="button" class="fc-retry">Play Again</button>
      </div>
    </div>
    <p id="fun-crisis-effect" class="fc-effect" role="status" hidden></p>
    <div id="fun-crisis-head" class="fc-head">
      <span id="fun-crisis-badge" class="fc-title">CRISIS</span>
      <span id="fun-crisis-goal" class="fc-goal">0/3 cured · 1/6 sick</span>
      <span id="fun-crisis-ap" class="fc-ap" title="Response Action Points">AP ●●</span>
      <button id="fun-crisis-toggle" class="fc-toggle" type="button" aria-expanded="false" aria-label="Toggle crisis details">▾</button>
    </div>
    <div id="fun-crisis-actions" class="fc-actions" role="toolbar" focusgroup="toolbar wrap" aria-label="Crisis world actions"></div>
    <div id="fun-sub-scale-bar" class="fc-sub-scales" role="toolbar" focusgroup="toolbar wrap" aria-label="Sub-scale stops" hidden></div>
    <div id="fun-scale-bar" class="fc-scales" role="toolbar" focusgroup="toolbar wrap" aria-label="Jump to scale"></div>
  `;
  const fcHead = funCard.querySelector('#fun-crisis-head');
  const fcBadge = funCard.querySelector('#fun-crisis-badge');
  const fcAp = funCard.querySelector('#fun-crisis-ap');
  const fcActions = funCard.querySelector('#fun-crisis-actions');
  const fcSubScales = funCard.querySelector('#fun-sub-scale-bar');
  const fcScales = funCard.querySelector('#fun-scale-bar');
  const fcGoal = funCard.querySelector('#fun-crisis-goal');
  const fcEffect = funCard.querySelector('#fun-crisis-effect');
  const fcOutcome = funCard.querySelector('#fun-crisis-outcome');
  const fcOutcomeText = funCard.querySelector('#fun-crisis-outcome-text');
  const fcOutcomeMeta = funCard.querySelector('#fun-crisis-outcome-meta');
  const fcRetry = funCard.querySelector('#fun-crisis-retry');
  const fcToggle = funCard.querySelector('#fun-crisis-toggle');
  const fcBody = funCard.querySelector('#fun-crisis-body');
  const fcBarSpread = funCard.querySelector('#fc-bar-spread');
  const fcBarCure = funCard.querySelector('#fc-bar-cure');
  const fcBarTrust = funCard.querySelector('#fc-bar-trust');
  const fcValSpread = funCard.querySelector('#fc-val-spread');
  const fcValCure = funCard.querySelector('#fc-val-cure');
  const fcValTrust = funCard.querySelector('#fc-val-trust');

  const SHORT_LABELS = {
    quarantine: {title: 'Quarantine', cost: '1', sub: '−0.35 Spread'},
    vaccine_airlift: {title: 'Vaccine', cost: '2', sub: '+0.38 Cure'},
    field_hospital: {title: 'Hospital', cost: '1', sub: '+0.25 Cure'},
    public_alert: {title: 'Alert', cost: '1', sub: '−0.20 Spread'},
  };
  const fcActionBtns = new Map();
  for (const id of ACTION_ORDER) {
    const meta = WORLD_ACTIONS[id];
    const lbl = SHORT_LABELS[id] || {title: meta.label, cost: '1 AP', sub: ''};
    const btn = Object.assign(document.createElement('button'), {
      type: 'button', className: 'fc-act',
    });
    btn.dataset.funAction = id;
    btn.title = `${meta.label} (${lbl.cost}): ${meta.summary}`;
    btn.setAttribute('aria-disabled', 'false');
    btn.innerHTML = `<span class="fc-act-top"><span class="fc-act-lbl">${lbl.title}</span><span class="fc-act-cost">${lbl.cost}</span></span><span class="fc-act-sub">${lbl.sub}</span><span class="fc-act-cd" hidden></span>`;
    btn.addEventListener('click', () => {
      if (btn.getAttribute('aria-disabled') === 'true') return;
      const w = globalThis.worldSim || world;
      const ctrl = w?.funCrisis;
      if (!ctrl) return;
      const res = ctrl.applyActionWithFx ? ctrl.applyActionWithFx(id) : ctrl.triggerAction(id);
      if (res.applied) {
        w?.sfx?.start?.();
        syncFunCrisis();
      }
    });
    fcActions.append(btn);
    fcActionBtns.set(id, btn);
  }

  const fcScaleBtns = new Map();
  for (const key of SCALE_ORDER) {
    const t = SCALE_JUMP_TARGETS[key];
    const btn = Object.assign(document.createElement('button'), {
      type: 'button', className: 'fc-scale', textContent: t.label,
    });
    btn.dataset.funScale = key;
    btn.addEventListener('click', e => {
      closeSearch();
      closeScalePop();
      if (e.detail > 0) btn.blur(); // clear lingering pointer focus while preserving keyboard :focus-visible
      fcManualOverride = null;
      fcStatsOpen = false;
      const w = globalThis.worldSim || world;
      if (w?.biomeFlyer?.isOpen) w.biomeFlyer.close({notify: false});
      if (w?.funCrisis) w.funCrisis.jumpTo(key);
      else if (w?.enterLayer) w.enterLayer(t.depthLayer, {L: t.targetL, instant: false});
      else if (w?.flyToL) w.flyToL(t.targetL);
      update();
    });
    fcScales.append(btn);
    fcScaleBtns.set(key, btn);
  }
  const biomeBtn = Object.assign(document.createElement('button'), {
    type: 'button', className: 'fc-scale', textContent: 'Biome',
  });
  biomeBtn.dataset.funScale = 'biome';
  biomeBtn.setAttribute('aria-label', 'Toggle Planet Physics and Biome Flyer dock');
  biomeBtn.addEventListener('click', e => {
    closeSearch();
    closeScalePop();
    if (e.detail > 0) biomeBtn.blur();
    const w = globalThis.worldSim || world;
    if (w?.biomeFlyer?.isOpen) w.biomeFlyer.close();
    else w?.biomeFlyer?.open?.();
    update();
  });
  fcScales.append(biomeBtn);
  fcScaleBtns.set('biome', biomeBtn);
  allScalesBtn = Object.assign(document.createElement('button'), {
    id: 'fun-scale-all', type: 'button', className: 'fc-scale', textContent: '17×',
  });
  allScalesBtn.setAttribute('aria-haspopup', 'true');
  allScalesBtn.setAttribute('aria-expanded', 'false');
  allScalesBtn.setAttribute('aria-label', 'Open 17-scale ladder and stepper');
  allScalesBtn.title = 'Open all 17 physical scales and Out/In stepper';
  allScalesBtn.addEventListener('click', e => {
    e.stopPropagation();
    closeSearch();
    if (e.detail > 0) allScalesBtn.blur();
    if (scalePop.hidden) openScalePop(allScalesBtn, e.detail === 0); else closeScalePop(e.detail === 0);
  });
  fcScales.append(allScalesBtn);
  installToolbarKeys(fcActions);
  installToolbarKeys(fcSubScales);
  installToolbarKeys(fcScales);

  // Contextual sub-scale stepper for Space (>Earth), Body/Cellular, and Quantum (<Cell)
  const SUB_SCALE_STOPS = {
    space: [
      {layer: 'space', L: 13.1, label: 'Solar'},
      {layer: 'space', L: 17.2, label: 'Stars'},
      {layer: 'space', L: 21.0, label: 'Galaxy'},
      {layer: 'space', L: 24.3, label: 'Cluster'},
      {layer: 'space', L: 26.9, label: 'Universe'},
    ],
    cellular: [
      {layer: 'body', L: -0.38, label: 'Body'},
      {layer: 'cellular', L: -2.55, label: 'Capillary'},
      {layer: 'cellular', L: -4.2, label: 'Cell'},
      {layer: 'cellular', L: -6.6, label: 'Pathogen'},
    ],
    quantum: [
      {layer: 'quantum', L: -8.7, label: 'DNA'},
      {layer: 'quantum', L: -10.2, label: 'Atom'},
      {layer: 'quantum', L: -14.2, label: 'Nucleus'},
      {layer: 'quantum', L: -15.1, label: 'Proton'},
      {layer: 'quantum', L: -34.8, label: 'Planck'},
    ],
  };
  let renderedSubGroup = '';
  let subScaleBtns = [];
  function syncSubScaleBar(layer, curL, biomeOpen) {
    const groupKey = biomeOpen ? '' : (layer === 'space' ? 'space' : (layer === 'quantum' ? 'quantum' : ((layer === 'body' || layer === 'cellular') ? 'cellular' : '')));
    fcSubScales.hidden = !groupKey;
    if (!groupKey) return;
    const stops = SUB_SCALE_STOPS[groupKey];
    if (renderedSubGroup !== groupKey) {
      renderedSubGroup = groupKey;
      fcSubScales.innerHTML = '';
      subScaleBtns = stops.map(stop => {
        const b = Object.assign(document.createElement('button'), {
          type: 'button', className: 'fc-sub-scale', textContent: stop.label,
        });
        b.dataset.subL = String(stop.L);
        b.addEventListener('click', e => {
          closeSearch();
          closeScalePop();
          if (e.detail > 0) b.blur();
          const w = globalThis.worldSim || world;
          if (stop.layer === 'body') w?.micro?.setBioSystem?.('atlas');
          if (w?.enterLayer) w.enterLayer(stop.layer, {L: stop.L, instant: false});
          else if (w?.flyToL) w.flyToL(stop.L);
          update();
        });
        fcSubScales.append(b);
        return {stop, b};
      });
    }
    let best = null, bestD = Infinity;
    for (const item of subScaleBtns) {
      const d = Math.abs(curL - item.stop.L);
      if (d < bestD) { bestD = d; best = item; }
    }
    for (const item of subScaleBtns) {
      const on = item === best;
      item.b.classList.toggle('active', on);
      if (on) item.b.setAttribute('aria-current', 'true');
      else item.b.removeAttribute('aria-current');
    }
  }

  // Persistent World Physics HUD pill (visible when planet physics != Earth OR a Space planet is focused).
  const physPill = Object.assign(document.createElement('div'), {
    id: 'planet-physics-pill', hidden: true,
  });
  physPill.setAttribute('role', 'region');
  physPill.setAttribute('aria-label', 'Active planet physics');
  const ppOpenBtn = Object.assign(document.createElement('button'), {
    type: 'button', className: 'pp-open',
  });
  const ppResetBtn = Object.assign(document.createElement('button'), {
    type: 'button', className: 'pp-reset', textContent: '↺ Earth',
  });
  ppResetBtn.setAttribute('aria-label', 'Reset planet physics to Earth baseline');
  ppOpenBtn.addEventListener('click', () => {
    const w = globalThis.worldSim || world;
    const body = physPill.dataset.spaceBody || '';
    if (body) w?.biomeFlyer?.open?.({ spaceBody: body });
    else w?.biomeFlyer?.open?.();
    update();
  });
  ppResetBtn.addEventListener('click', () => {
    const w = globalThis.worldSim || world;
    w?.biomeFlyer?.resetEarth?.();
    update();
  });
  physPill.append(ppOpenBtn, ppResetBtn);
  document.body.append(physPill);

  let fcManualOverride = null; // null = auto (actions on Planet/Region, compact on City/Street; stats hidden unless expanded)
  let fcStatsOpen = false;
  fcToggle.addEventListener('click', () => {
    const w = globalThis.worldSim || world;
    const curL = parseFloat(readout.dataset.l || '7.1');
    const curLayer = readout.dataset.layer || 'earth';
    const inSubView = document.body.classList.contains('micro') || document.body.classList.contains('space');
    const autoCompact = !inSubView && curLayer === 'earth' && curL <= 4.5;
    if (autoCompact && fcManualOverride !== false) {
      fcManualOverride = false;
      fcStatsOpen = true;
    } else if (!autoCompact && fcManualOverride === true) {
      fcManualOverride = null;
      fcStatsOpen = true;
    } else {
      fcStatsOpen = !fcStatsOpen;
      if (!fcStatsOpen && autoCompact) fcManualOverride = true;
    }
    syncFunCrisis();
    update();
  });
  fcRetry.addEventListener('click', () => {
    const w = globalThis.worldSim || world;
    fcManualOverride = null;
    fcStatsOpen = false;
    w?.plague?.reset?.();
    w?.funCrisis?.startOpeningOutbreak?.();
    syncFunCrisis();
  });
  document.body.append(funCard);

  function syncFunCrisis() {
    const w = globalThis.worldSim || world;
    const ctrl = w?.funCrisis;
    const vm = ctrl?.viewModel?.();
    const inCampaign = !!(w?.goals?.side || document.body.dataset.campaign);
    const suspended = !!ctrl?.isSuspended?.();
    const hideCard = inCampaign || suspended;
    funCard.hidden = hideCard;
    const curL = parseFloat(readout.dataset.l || '7.1');
    const curLayer = readout.dataset.layer || 'earth';
    const inSubView = document.body.classList.contains('micro') || document.body.classList.contains('space');
    const biomeOpen = !!w?.biomeFlyer?.isOpen;
    const ended = !!vm && vm.status !== 'active';
    const autoCompact = !inSubView && !ended && curLayer === 'earth' && curL <= 4.5;
    if (!autoCompact && fcManualOverride === true) fcManualOverride = null;
    const compactActions = biomeOpen || inSubView || ended || (fcManualOverride !== null ? fcManualOverride : autoCompact);
    const showBody = !biomeOpen && !inSubView && (ended || fcStatsOpen);
    fcHead.hidden = biomeOpen || inSubView;
    fcBody.hidden = !showBody;
    fcActions.hidden = compactActions;
    fcToggle.hidden = biomeOpen || inSubView || ended;
    fcToggle.setAttribute('aria-expanded', String(showBody));
    fcToggle.textContent = showBody ? '▾' : '▴';
    funCard.classList.toggle('compact', compactActions);
    document.body.classList.toggle('scale-strip-bottom', !hideCard && (biomeOpen || inSubView));
    document.body.classList.toggle('fun-crisis-bar', !hideCard && !ended && !inSubView);
    document.body.classList.toggle('fun-crisis-open', !hideCard && !compactActions && !inSubView);
    document.body.classList.toggle('fun-crisis-actions-open', !hideCard && !compactActions && !inSubView && !ended);
    if (hideCard) {
      ctrl?.syncBeacons?.();
      return;
    }

    if (vm) {
      const shownCured = Math.min(vm.curedRegions, vm.targetCuredRegions);
      const shownInf = Math.min(vm.infectedCities, vm.lossThreshold);
      const dpt = vm.daysPerTick || 2;
      const elapsed = ctrl?.daysSinceLastTick?.() ?? 0;
      fcBadge.dataset.status = vm.status;
      fcBadge.textContent = vm.status === 'won' ? 'VICTORY' : vm.status === 'lost' ? 'DEFEAT' : 'CRISIS';
      const subViewName = document.body.classList.contains('space') ? 'Space' : 'Cell';
      fcGoal.textContent = inSubView
        ? `${subViewName} · ${shownCured}/${vm.targetCuredRegions} cured · Tap Planet`
        : vm.status === 'won'
          ? `${shownCured}/${vm.targetCuredRegions} regions saved`
          : vm.status === 'lost'
            ? `${shownInf}/${vm.lossThreshold} cities overwhelmed`
            : `${shownCured}/${vm.targetCuredRegions} cured · ${shownInf}/${vm.lossThreshold} sick`;

      fcAp.hidden = inSubView || ended;
      if (!fcAp.hidden) {
        const pips = '●'.repeat(vm.ap) + '○'.repeat(Math.max(0, vm.maxAp - vm.ap));
        const regenDays = Math.max(1, vm.apRegenIn * dpt - elapsed);
        fcAp.textContent = vm.ap < vm.maxAp ? `AP ${pips} · ${regenDays}d` : `AP ${pips}`;
      }

      // Live visual gauges for Spread, Cure, and Trust
      const spreadPct = Math.min(100, Math.max(5, Math.round((vm.spreadRate / 1.5) * 100)));
      const curePct = Math.min(100, Math.max(5, Math.round((vm.recoveryRate / 1.5) * 100)));
      const trustPct = Math.min(100, Math.max(0, Math.round(vm.trust * 100)));
      fcBarSpread.style.width = `${spreadPct}%`;
      fcBarCure.style.width = `${curePct}%`;
      fcBarTrust.style.width = `${trustPct}%`;
      fcValSpread.textContent = `${vm.spreadRate.toFixed(2)}×`;
      fcValSpread.classList.toggle('warn', !!vm.spreadOverloaded);
      fcValCure.textContent = `${vm.recoveryRate.toFixed(2)}×`;
      fcValTrust.textContent = `${trustPct}%`;

      for (const a of vm.actions) {
        const b = fcActionBtns.get(a.id);
        if (!b) continue;
        b.setAttribute('aria-disabled', String(!a.ready));
        const sub = b.querySelector('.fc-act-sub');
        const cd = b.querySelector('.fc-act-cd');
        const costEl = b.querySelector('.fc-act-cost');
        const cdDays = a.cooldown > 0 ? Math.max(1, a.cooldown * dpt - elapsed) : 0;
        const blockedMsg = cdDays > 0 ? `${cdDays}d` : a.insufficientAp ? `${a.cost} AP` : '';
        if (costEl) costEl.hidden = !!blockedMsg;
        if (cd) {
          cd.hidden = !blockedMsg;
          cd.textContent = blockedMsg;
        }
        if (sub) sub.hidden = true;
      }
      const alertMsg = !ended
        ? (vm.lastEvent?.message || (vm.spreadOverloaded ? 'Spread overloaded! Use Quarantine or Alert so cures hold.' : ''))
        : '';
      fcEffect.hidden = biomeOpen || inSubView || ended || (!fcStatsOpen && !alertMsg);
      if (!ended) {
        fcEffect.classList.toggle('alert', !!alertMsg);
        if (alertMsg) {
          fcEffect.textContent = alertMsg;
        } else if (vm.lastEffect) {
          const parts = [];
          if (vm.lastEffect.spreadDelta) parts.push(`Spread ${vm.lastEffect.spreadDelta > 0 ? '+' : ''}${vm.lastEffect.spreadDelta}`);
          if (vm.lastEffect.recoveryDelta) parts.push(`Cure ${vm.lastEffect.recoveryDelta > 0 ? '+' : ''}${vm.lastEffect.recoveryDelta}`);
          if (vm.lastEffect.trustDelta) parts.push(`Trust ${vm.lastEffect.trustDelta > 0 ? '+' : ''}${Math.round(vm.lastEffect.trustDelta * 100)}%`);
          fcEffect.textContent = `${vm.lastEffect.label} · ${parts.join(' · ') || vm.lastEffect.summary}`;
        } else {
          fcEffect.textContent = 'Pick your first response to start the clock and save 3 regions.';
        }
      }
      fcOutcome.hidden = !ended;
      fcOutcome.dataset.status = vm.status;
      if (ended) {
        const simDay = ctrl?.endedSimDay?.() ?? (w?.plague?.snapshot?.day ?? 0);
        fcOutcomeText.textContent = vm.status === 'won'
          ? `Victory! ${shownCured}/${vm.targetCuredRegions} regions cured.`
          : `Outbreak overwhelmed ${shownInf}/${vm.lossThreshold} cities.`;
        fcOutcomeMeta.textContent = `Trust ${trustPct}% · Cure ${vm.recoveryRate.toFixed(2)}× · Day ${simDay}`;
      }
    }
    let activeKey = 'planet';
    if (w?.biomeFlyer?.isOpen) activeKey = 'biome';
    else if (curLayer === 'space') activeKey = 'space';
    else if (curLayer === 'quantum') activeKey = 'quantum';
    else if (curLayer === 'cellular' || curLayer === 'body') activeKey = 'cell';
    else if (curL <= 2.6) activeKey = 'street';
    else if (curL <= 4.3) activeKey = 'city';
    for (const [k, b] of fcScaleBtns) {
      const on = k === activeKey;
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    }
    syncSubScaleBar(curLayer, curL, !!w?.biomeFlyer?.isOpen);
  }
  open.addEventListener('click', () => { if (bar.classList.contains('open')) closeSearch(); else openSearch(); });
  input.addEventListener('focus', () => { quickRow.hidden = false; });
  input.addEventListener('blur', () => setTimeout(() => { bar.classList.remove('open'); quickRow.hidden = true; }, 160));
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeSearch();
    else if (e.key === 'Enter' && narrow()) setTimeout(closeSearch, 60);
  });

  // ---- Unified Control Menu Sheet ----
  const menu = Object.assign(document.createElement('div'), {id: 'menu-sheet', className: 'sheet', hidden: true});
  menu.setAttribute('role', 'dialog');
  menu.setAttribute('aria-modal', 'true');
  menu.setAttribute('aria-labelledby', 'menu-title');
  menu.innerHTML = `
    <div class="card glass menu-card">
      <div class="menu-head">
        <div>
          <p class="ws-eyebrow">WORLD SIMULATOR</p>
          <h1 id="menu-title">Controls &amp; Mode</h1>
        </div>
        <button id="menu-close" class="icon-btn" type="button" aria-label="Close menu">${iconHtml('close')}</button>
      </div>
      <div class="menu-section">
        <span class="menu-label">Simulation Mode</span>
        <div class="menu-modes">
          <button type="button" class="menu-mode" data-mode="order"><span class="ico">${iconHtml('order')}</span><b>Order</b><small>Defend 1 year</small></button>
          <button type="button" class="menu-mode" data-mode="disorder"><span class="ico">${iconHtml('disorder')}</span><b>Disorder</b><small>Beat the cure</small></button>
          <button type="button" class="menu-mode" data-mode="explore"><span class="ico">${iconHtml('sandbox')}</span><b>Sandbox</b><small>No limits</small></button>
        </div>
      </div>
      <div class="menu-section menu-actions">
        <button id="menu-reset" type="button" class="secondary menu-row-btn"><span class="ico">${iconHtml('reset')}</span><span>Start fresh world</span></button>
        <button id="menu-sound" type="button" class="secondary menu-row-btn"><span class="ico" id="menu-sound-ico"></span><span id="menu-sound-lbl">Sound: On</span></button>
      </div>
      <div class="menu-tips">
        <span><b>Tap the scale pill</b> in the bottom-left to jump across all 17 scales (Planck to Universe)</span>
        <span><b>Free 3D roam:</b> drag to orbit · right-drag / 2-finger pan / WASD to fly · tap labels or double-tap to focus · press R to recenter</span>
      </div>
    </div>`;
  document.body.append(menu);

  function syncMenu() {
    const w = globalThis.worldSim || world;
    const activeMode = w?.goals?.side || 'explore';
    for (const b of menu.querySelectorAll('.menu-mode')) {
      b.classList.toggle('active', b.dataset.mode === activeMode);
    }
    const muted = !!w?.sfx?.muted;
    const lbl = $('menu-sound-lbl');
    if (lbl) lbl.textContent = muted ? 'Sound: Off' : 'Sound: On';
    const mBtn = $('mute');
    const ico = $('menu-sound-ico');
    if (ico && mBtn) ico.innerHTML = mBtn.innerHTML;
  }

  function openMenu() {
    closeScalePop();
    (globalThis.worldSim || world)?.biomeFlyer?.close?.({notify: false});
    const w = $('welcome');
    if (w) w.hidden = true;
    syncMenu();
    menu.hidden = false;
  }
  function closeMenu() { menu.hidden = true; }

  help.addEventListener('click', e => {
    e.stopImmediatePropagation();
    openMenu();
  }, true);
  menu.addEventListener('click', e => { if (e.target === menu) closeMenu(); });
  $('menu-close')?.addEventListener('click', closeMenu);
  addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (!menu.hidden) closeMenu();
      else if (!scalePop.hidden) closeScalePop();
    }
  });

  for (const b of menu.querySelectorAll('.menu-mode')) {
    b.addEventListener('click', () => {
      const w = globalThis.worldSim || world;
      const m = b.dataset.mode;
      closeMenu();
      if (m === 'explore') {
        w?.goals?.explore?.();
        update();
        toast('Free Sandbox active');
      } else {
        w?.goals?.replay?.(m);
        w?.funCrisis?.syncBeacons?.();
        update();
      }
    });
  }
  $('menu-reset')?.addEventListener('click', () => {
    const w = globalThis.worldSim || world;
    closeMenu();
    if (w?.goals?.side) w.goals.replay(w.goals.side);
    else {
      w?.plague?.reset?.();
      w?.funCrisis?.startOpeningOutbreak?.();
      syncFunCrisis();
      toast('Fresh world ready');
    }
  });
  $('menu-sound')?.addEventListener('click', () => {
    const w = globalThis.worldSim || world;
    if (w?.sfx) {
      w.sfx.start?.();
      w.sfx.setMuted?.(!w.sfx.muted);
      syncMenu();
    }
  });

  // ---- Top status capsule: single-row collapsed by default on mobile, tap to expand ----
  const st = $('status');
  const stTop = st.querySelector('.st-top');
  const stDot = Object.assign(document.createElement('span'), {className: 'st-dot'});
  stDot.setAttribute('aria-hidden', 'true');
  stTop.prepend(stDot);

  // Compact inline summary counters shown on the 1-row collapsed bar when an outbreak is active
  const stInline = Object.assign(document.createElement('span'), {id: 'st-inline'});
  stInline.innerHTML = '<b class="si-inf">0</b><span class="si-sep">·</span><b class="si-dead">0</b>';
  stInline.hidden = true;
  $('st-level').after(stInline);

  const more = Object.assign(document.createElement('button'), {id: 'st-more', type: 'button', innerHTML: iconHtml('chevron')});
  stTop.append(more);
  const setOpen = on => {
    st.classList.toggle('open', on);
    more.setAttribute('aria-expanded', String(on));
    more.setAttribute('aria-label', on ? 'Show less' : 'Show more');
  };
  setOpen(false);
  more.addEventListener('click', e => { e.stopPropagation(); setOpen(!st.classList.contains('open')); });
  st.addEventListener('click', e => { if (!e.target.closest('button')) setOpen(!st.classList.contains('open')); });

  // ---- Subject Inspector vitals bar (for #resident street card; #host-card is a compact 1-row strip) ----
  const resCard = $('resident');
  const resMeta = resCard?.querySelector('p');
  if (resCard && resMeta && !resCard.querySelector('.subj-vitals')) {
    const vitals = Object.assign(document.createElement('div'), {className: 'subj-vitals'});
    vitals.innerHTML = '<span class="subj-bar"><i></i></span><span class="subj-state"></span>';
    resMeta.after(vitals);
  }
  function syncSubjectVitals() {
    if (resCard && !resCard.hidden) {
      const health = resCard.dataset.health || 'healthy';
      const fill = resCard.querySelector('.subj-bar i');
      const label = resCard.querySelector('.subj-state');
      if (fill) fill.style.width = health === 'dead' ? '0%' : health === 'sick' ? '38%' : '100%';
      if (label) label.textContent = health === 'dead' ? 'Deceased' : health === 'sick' ? 'Infected' : 'Healthy';
    }
  }

  // ---- Whisper-thin Zoom Scrubber Rail feedback ----
  const rb = $('ruler-bar');
  let rulerTimer = null;
  function pulseRuler() {
    document.body.classList.add('ruler-active');
    clearTimeout(rulerTimer);
    rulerTimer = setTimeout(() => document.body.classList.remove('ruler-active'), 1400);
  }
  rb.addEventListener('pointerdown', () => { document.body.classList.add('ruler-touch', 'ruler-active'); clearTimeout(rulerTimer); });
  addEventListener('pointerup', () => { document.body.classList.remove('ruler-touch'); pulseRuler(); });
  addEventListener('pointercancel', () => { document.body.classList.remove('ruler-touch'); pulseRuler(); });

  // ---- Scroll overflow fade detection on horizontal dock trays ----
  function syncScrollFade() {
    for (const el of [$('powers'), $('scale-bar')]) {
      if (!el || el.hidden) continue;
      const canScroll = el.scrollWidth > el.clientWidth + 4;
      const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4;
      el.classList.toggle('fade-right', canScroll && !atEnd);
    }
  }
  $('powers')?.addEventListener('scroll', syncScrollFade, {passive: true});

  // ---- One context slot above dock ----
  const next = Object.assign(document.createElement('div'), {id: 'next', className: 'glass'});
  next.setAttribute('role', 'status');
  next.hidden = true;
  document.body.append(next);
  const slot = ['hint', 'resident', 'host-card', 'streets-banner'].map($);
  const shown = el => el && !el.hidden && el.getClientRects().length > 0;

  const thumb = $('ruler-thumb'), scaleRef = $('scale-ref');
  const infEl = $('st-infected'), deadEl = $('st-dead');
  const siInf = stInline.querySelector('.si-inf'), siDead = stInline.querySelector('.si-dead');
  let last = null, lastCtxH = '', lastStBot = '', lastScaleName = '', lastBioSys = '', lastToastTop = '', syncingCampaignEnv = false;
  function update() {
    if (thumb.dataset.name !== scaleRef.textContent) {
      thumb.dataset.name = scaleRef.textContent;
      if (lastScaleName && lastScaleName !== scaleRef.textContent) pulseRuler();
      lastScaleName = scaleRef.textContent;
    }
    const stBot = `${Math.ceil(st.getBoundingClientRect().bottom)}px`;
    if (stBot !== lastStBot) { lastStBot = stBot; document.documentElement.style.setProperty('--status-bottom', stBot); }
    const w = globalThis.worldSim || world;
    const goals = w?.goals?.goals || null;
    const buttons = [...document.querySelectorAll('#powers button[data-power]')];
    const usable = buttons.filter(b => powerState(goals, b.dataset.power).visible);
    const snap = w?.plague?.snapshot;
    const hasActivity = !!snap && (snap.infected > 0 || snap.dead > 0);
    stInline.hidden = !hasActivity;
    if (hasActivity) {
      const showDead = (snap?.dead ?? 0) > 0;
      if (siInf && infEl) siInf.textContent = showDead ? infEl.textContent : `${infEl.textContent} sick`;
      const siSep = stInline.querySelector('.si-sep');
      if (siSep) siSep.hidden = !showDead;
      if (siDead) {
        siDead.hidden = !showDead;
        if (showDead && deadEl) siDead.textContent = `${deadEl.textContent}†`;
      }
      stInline.title = `${infEl?.textContent || 0} infected · ${deadEl?.textContent || 0} deceased`;
    }
    const state = {
      ready: !!w?.plague,
      where: document.body.classList.contains('micro') ? 'micro' : document.body.classList.contains('space') ? 'space' : document.body.classList.contains('person') ? 'person' : 'earth',
      side: w?.goals?.side || null,
      over: !!goals && goals.outcome !== 'playing',
      affordable: usable.some(b => powerState(goals, b.dataset.power).affordable),
      goalLines: goals && w?.sim ? goalsHud(goals, w.sim.snapshot()).lines : [],
      started: hasActivity,
    };
    last = state;
    const text = nextStep(state);
    const busy = slot.some(shown) || !scalePop.hidden;
    const quiet = state.where === 'space' || state.where === 'micro' || (!state.side && state.where === 'earth');
    const hide = busy || quiet || !text;
    if (next.hidden !== hide) next.hidden = hide;
    if (next.textContent !== text) next.textContent = text;
    const aside = el => el?.id === 'resident' && document.body.classList.contains('person') && matchMedia('(min-width:1250px)').matches;
    const vis = [...slot, next].find(el => shown(el) && !aside(el));
    const ctxH = `${vis ? Math.ceil(vis.getBoundingClientRect().height) + 6 : 0}px`;
    if (ctxH !== lastCtxH) { lastCtxH = ctxH; document.documentElement.style.setProperty('--ctx-h', ctxH); }
    const ts = w?.traversalState?.();
    const dn = w?.depthNavState?.();
    const showOut = !!dn?.canStepOut && !!dn.outLabel;
    const showIn = !!dn?.canDiveIn && !!dn.inLabel;
    const showBadge = !!dn?.badge;
    if (depthOutPill.hidden !== !showOut) depthOutPill.hidden = !showOut;
    if (showOut && depthOutPill.textContent !== dn.outLabel) depthOutPill.textContent = dn.outLabel;
    if (depthBadge.hidden !== !showBadge) depthBadge.hidden = !showBadge;
    if (showBadge && depthBadge.textContent !== dn.badge) depthBadge.textContent = dn.badge;
    if (depthInPill.hidden !== !showIn) depthInPill.hidden = !showIn;
    if (showIn && depthInPill.textContent !== dn.inLabel) depthInPill.textContent = dn.inLabel;
    const showMode = !!ts?.in3D;
    const showRecenter = !!ts?.offCenter;
    const activeLayer = dn?.layerId || 'earth';
    // Keep Earth clean: hide redundant "↑ Space | Earth" chrome on Earth orbit; show navControls in Space/Body/Cell/Quantum.
    const showCluster = (activeLayer !== 'earth' && (showOut || showBadge || showIn)) || showMode || showRecenter;
    if (navControls.hidden !== !showCluster) navControls.hidden = !showCluster;
    if (!scalePop.hidden) syncScalePop();
    if (navModePill.hidden !== !showMode) navModePill.hidden = !showMode;
    if (showMode) {
      const mode = ts.navMode === 'move' ? 'move' : 'orbit';
      if (navModePill.dataset.mode !== mode) navModePill.dataset.mode = mode;
      const mTxt = mode === 'move' ? 'Move' : 'Orbit';
      if (navModePill.textContent !== mTxt) navModePill.textContent = mTxt;
    }
    if (recenterPill.hidden !== !showRecenter) recenterPill.hidden = !showRecenter;
    if (showRecenter) {
      const txt = ts.label ? `Focused: ${ts.label} · Recenter` : 'Recenter';
      if (recenterPill.textContent !== txt) recenterPill.textContent = txt;
    }
    const activeMatter = w?.micro?.matter || 'human';
    const showBio = activeLayer === 'body' || (activeLayer === 'cellular' && activeMatter !== 'human');
    if (bioBar.hidden !== !showBio) bioBar.hidden = !showBio;
    if (showBio) {
      const activeSys = w?.micro?.bioSystem || 'atlas';
      const activeKey = activeMatter === 'human' ? `human:${activeSys}` : `matter:${activeMatter}`;
      const changed = activeKey !== lastBioSys;
      lastBioSys = activeKey;
      for (const item of matterBtns) {
        const on = activeMatter === item.id;
        item.b.classList.toggle('active', on);
        item.b.setAttribute('aria-selected', String(on));
        if (on && changed) item.b.scrollIntoView?.({inline: 'center', block: 'nearest'});
      }
      for (const item of bioBtns) {
        const on = activeMatter === 'human' && item.id === activeSys;
        item.b.classList.toggle('active', on);
        item.b.setAttribute('aria-selected', String(on));
        if (on && changed) item.b.scrollIntoView?.({inline: 'center', block: 'nearest'});
      }
    }
    let maxPreCrisis = Math.ceil(st.getBoundingClientRect().bottom);
    for (const el of [navControls, bioBar, $('streets-banner')]) {
      if (!shown(el)) continue;
      maxPreCrisis = Math.max(maxPreCrisis, Math.ceil(el.getBoundingClientRect().bottom));
    }
    document.documentElement.style.setProperty('--crisis-top', `${maxPreCrisis + 6}px`);
    syncFunCrisis();
    let maxTopBot = maxPreCrisis;
    // Sync persistent Planet Physics pill (hidden during Order/Disorder campaigns so campaign balance stays locked).
    const inCampaignNow = !!(w?.goals?.side || document.body.dataset.campaign);
    const bfState = w?.biomeFlyer?.getState?.();
    if (inCampaignNow) {
      if (w?.biomeFlyer?.isOpen) w.biomeFlyer.close({ notify: false });
      if (bfState && !isEarthBaseline(bfState.gEarth, bfState.rhoAir) && !syncingCampaignEnv) {
        syncingCampaignEnv = true;
        try { w?.biomeFlyer?.syncFromSim?.(); } finally { syncingCampaignEnv = false; }
      }
    }
    const spaceFocusName = w?.space?.active ? (w.space.focus?.name || '') : '';
    const spaceSpec = spaceFocusName && spaceFocusName !== 'Earth' ? SPACE_BODY_PHYSICS[spaceFocusName] : null;
    const customEarth = !!bfState && !isEarthBaseline(bfState.gEarth, bfState.rhoAir);
    const showPhysPill = !inCampaignNow && !w?.biomeFlyer?.isOpen && (customEarth || !!spaceSpec);
    physPill.hidden = !showPhysPill;
    if (showPhysPill) {
      document.documentElement.style.setProperty('--physics-pill-top', `${maxTopBot + 6}px`);
      if (spaceSpec) {
        physPill.dataset.spaceBody = spaceFocusName;
        physPill.dataset.tone = 'ok';
        ppOpenBtn.textContent = `${spaceSpec.label} · ${spaceSpec.g.toFixed(2)}g · Test Flight`;
        ppResetBtn.hidden = true;
      } else {
        physPill.dataset.spaceBody = '';
        const hab = formatHabitability(bfState.planetCoupling?.habitability);
        physPill.dataset.tone = hab.tone;
        ppOpenBtn.textContent = `${bfState.gEarth.toFixed(2)}g · ${hab.label} · ${formatAirTravel(bfState.planetCoupling?.airSpreadMultiplier)}`;
        ppResetBtn.hidden = false;
      }
      maxTopBot = Math.max(maxTopBot, Math.ceil(physPill.getBoundingClientRect().bottom));
    }
    const toastTop = maxTopBot > 0 ? `${maxTopBot + 8}px` : '';
    if (toastTop !== lastToastTop) {
      lastToastTop = toastTop;
      if (toastTop) document.documentElement.style.setProperty('--toast-top', toastTop);
      else document.documentElement.style.removeProperty('--toast-top');
    }
    syncSubjectVitals();
    syncScrollFade();
  }
  update();
  setInterval(update, 200);
  const mo = new MutationObserver(() => update());
  mo.observe(document.body, {attributes: true, attributeFilter: ['class']});
  for (const el of slot) if (el) mo.observe(el, {attributes: true, attributeFilter: ['hidden', 'data-health']});
  return {update, syncFunCrisis, setOpen, openMenu, closeMenu, openScalePop, closeScalePop, get state() { return last; }, get next() { return next.hidden ? '' : next.textContent; }};
}

if (typeof document !== 'undefined') {
  const start = () => {
    const h = initHud();
    const wait = setInterval(() => {
      if (globalThis.worldSim) { clearInterval(wait); globalThis.worldSim.hud = h; }
    }, 100);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
}
