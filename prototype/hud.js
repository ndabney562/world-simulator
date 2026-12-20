// One HUD (#228 + World-Class Obsidian Spatial Design System):
// Single-row top telemetry bar, interactive Scale Switcher popover, whisper-thin scrubber rail,
// unified matte obsidian bottom dock, compact 1-row diagnostic strip, and Control Menu sheet.
// Presentation only: reads sim state, never mutates simulation rules (ADR 0008).
import {powerState, hud as goalsHud} from './goals-rules.js';
import {nextStep} from './hud-rules.js';
import {iconHtml} from './icons.js';
import {BIO_SYSTEM_ORDER, BIO_SYSTEMS} from './bio-systems-rules.js';
import {NON_HUMAN_MATTER_IDS, MATTER_TYPES} from './matter-rules.js';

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
  scalePop.innerHTML = `<div class="sp-head"><span>SCALE LAYERS</span><span class="sp-hint">Tap to jump</span></div><div class="sp-scroll"></div>`;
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

  const openScalePop = () => {
    const curL = parseFloat(readout.dataset.l || '7.1');
    const curLayer = readout.dataset.layer || '';
    let best = spButtons[0], bestD = Infinity;
    for (const item of spButtons) {
      if (curLayer && item.stop.layer !== curLayer) continue;
      const d = Math.abs(item.stop.L - curL);
      if (d < bestD) { bestD = d; best = item; }
    }
    for (const item of spButtons) item.b.classList.toggle('active', item === best);
    scalePop.hidden = false;
    readout.setAttribute('aria-expanded', 'true');
    readout.classList.add('open');
  };
  const closeScalePop = () => {
    scalePop.hidden = true;
    readout.setAttribute('aria-expanded', 'false');
    readout.classList.remove('open');
  };
  readout.addEventListener('click', e => {
    e.stopPropagation();
    if (scalePop.hidden) openScalePop(); else closeScalePop();
  });
  readout.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (scalePop.hidden) openScalePop(); else closeScalePop(); }
  });
  document.addEventListener('pointerdown', e => {
    if (!scalePop.hidden && !scalePop.contains(e.target) && !readout.contains(e.target)) closeScalePop();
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
    bar.classList.add('open');
    quickRow.hidden = false;
    input.focus();
  };
  const closeSearch = () => {
    bar.classList.remove('open');
    quickRow.hidden = true;
    input.blur();
  };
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
        toast('Free Sandbox active');
      } else {
        w?.goals?.replay?.(m);
      }
    });
  }
  $('menu-reset')?.addEventListener('click', () => {
    const w = globalThis.worldSim || world;
    closeMenu();
    if (w?.goals?.side) w.goals.replay(w.goals.side);
    else {
      w?.plague?.reset?.();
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
  let last = null, lastCtxH = '', lastStBot = '', lastScaleName = '', lastBioSys = '', lastToastTop = '';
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
      if (siInf && infEl) siInf.textContent = infEl.textContent;
      if (siDead && deadEl) siDead.textContent = deadEl.textContent;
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
    const showCluster = showOut || showBadge || showIn || showMode || showRecenter;
    if (navControls.hidden !== !showCluster) navControls.hidden = !showCluster;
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
    const activeLayer = dn?.layerId || 'earth';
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
    let maxTopBot = 0;
    for (const el of [navControls, bioBar, $('streets-banner')]) {
      if (!shown(el)) continue;
      maxTopBot = Math.max(maxTopBot, Math.ceil(el.getBoundingClientRect().bottom));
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
  return {update, setOpen, openMenu, closeMenu, openScalePop, closeScalePop, get state() { return last; }, get next() { return next.hidden ? '' : next.textContent; }};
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
