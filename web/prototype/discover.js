// Box-free integrated interactive discovery controller (ADR 0051):
// Displays a single borderless cinematic whisper caption above the bottom dock as you explore
// or directly tap 3D subjects across all 14 scales, with zero boxy popup cards over the 3D view.
import {discoverForL, deepBandForL} from './deep-scales-rules.js';
import {bioDiscoveryFor} from './bio-systems-rules.js';
import {matterDiscoveryFor} from './matter-rules.js';
import {discoverForLayer, formatWhisperAction, layerForState} from './depth-lock-rules.js';
import {enrichDiscoveryEntry} from './scale-discovery-rules.js';
import {CAUSAL_EXPERIMENTS, getCausalExperiment, evaluateCausalRipple, listExperimentsForScale, isScaleTheoretical, formatCausalRippleText, resolveCausalScaleRungId} from './causal-experiments-rules.js';

export function initDiscover(w) {
  const root = document.createElement('aside');
  root.id = 'discover-whisper';
  root.setAttribute('aria-live', 'polite');

  const head = document.createElement('div');
  head.className = 'dw-head';
  const titleEl = document.createElement('span');
  const statusEl = document.createElement('span');
  statusEl.className = 'dw-status';
  statusEl.textContent = 'THEORETICAL';
  statusEl.hidden = true;
  const actionBtn = document.createElement('button');
  actionBtn.type = 'button';
  actionBtn.className = 'dw-dive';
  actionBtn.hidden = true;
  head.append(titleEl, statusEl, actionBtn);

  // Separate top-center What-If dock so causal experiments remain reachable across
  // Explore mode (Earth, Space, Body, Cell, Quantum) without showing #discover-whisper
  // over #host-card or the bottom scale strip (ADR 0051).
  const whatIfDock = document.createElement('div');
  whatIfDock.id = 'what-if-dock';
  whatIfDock.setAttribute('aria-live', 'polite');

  const whatIfBar = document.createElement('div');
  whatIfBar.className = 'dw-exp-bar';
  const expToggleBtn = document.createElement('button');
  expToggleBtn.type = 'button';
  expToggleBtn.className = 'dw-exp-toggle';
  expToggleBtn.textContent = 'What-If';
  expToggleBtn.setAttribute('aria-expanded', 'false');
  expToggleBtn.setAttribute('aria-controls', 'dw-exp-tray');
  expToggleBtn.setAttribute('aria-label', 'Toggle What-If causal experiments');
  const dockStatusEl = document.createElement('span');
  dockStatusEl.className = 'dw-status';
  dockStatusEl.textContent = 'THEORETICAL';
  dockStatusEl.hidden = true;
  whatIfBar.append(expToggleBtn, dockStatusEl);

  const expTray = document.createElement('div');
  expTray.id = 'dw-exp-tray';
  expTray.className = 'dw-exp-tray';
  expTray.setAttribute('role', 'group');
  expTray.setAttribute('aria-label', 'What-If causal experiments');
  expTray.hidden = true;

  const expButtons = new Map();
  for (const exp of CAUSAL_EXPERIMENTS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dw-exp-pill';
    btn.dataset.experimentId = exp.id;
    btn.textContent = exp.perturbationLabel;
    btn.title = exp.title;
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => {
      toggleExperiment(exp.id);
      setTrayOpen(false);
      expToggleBtn.focus?.();
    });
    expTray.append(btn);
    expButtons.set(exp.id, btn);
  }
  const expClearBtn = document.createElement('button');
  expClearBtn.type = 'button';
  expClearBtn.className = 'dw-exp-pill dw-exp-clear';
  expClearBtn.textContent = 'Off';
  expClearBtn.hidden = true;
  expClearBtn.addEventListener('click', () => {
    clearExperiment();
    setTrayOpen(false);
    expToggleBtn.focus?.();
  });
  expTray.append(expClearBtn);

  const dockRippleEl = document.createElement('p');
  dockRippleEl.className = 'dw-dock-ripple';
  dockRippleEl.hidden = true;
  whatIfDock.append(whatIfBar, expTray, dockRippleEl);

  const factEl = document.createElement('p');
  factEl.className = 'dw-fact';
  const rippleEl = document.createElement('p');
  rippleEl.className = 'dw-ripple';
  rippleEl.hidden = true;
  root.append(head, factEl, rippleEl);
  document.body.append(root, whatIfDock);

  let currentEntry = null;
  let inspected = null; // {entry, band}
  let activeExperimentId = null;
  let lastKey = '';
  let lastL = 2.4;
  let lastLayerId = 'earth';

  function setTrayOpen(open) {
    expTray.hidden = !open;
    expToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function isWhatIfVisible() {
    if (whatIfDock.hidden) return false;
    if (typeof getComputedStyle === 'function') {
      return getComputedStyle(whatIfDock).display !== 'none';
    }
    return true;
  }

  function isVisibleById(id) {
    const el = document.getElementById(id);
    return !!el && !el.hidden;
  }

  function isModalOpen() {
    return isVisibleById('welcome')
      || isVisibleById('gameover')
      || isVisibleById('resident')
      || !!document.querySelector('.sheet:not([hidden])')
      || !!document.querySelector('.goals-sheet:not([hidden])');
  }

  function hasBlockingOverlay() {
    return isModalOpen()
      || isVisibleById('scale-popover')
      || !!document.body?.classList?.contains('biome-flyer-open');
  }

  expToggleBtn.addEventListener('click', () => {
    setTrayOpen(expTray.hidden);
  });

  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || expTray.hidden || !isWhatIfVisible() || hasBlockingOverlay()) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setTrayOpen(false);
      expToggleBtn.focus?.();
    }, true);
  }

  actionBtn.addEventListener('click', () => {
    if (inspected?.entry?.action) {
      w.scaleVerbs?.triggerVerb?.(inspected.entry.action);
      return;
    }
    if (currentEntry?.diveLayer && w.enterLayer) {
      w.enterLayer(currentEntry.diveLayer, {L: currentEntry.diveL});
      return;
    }
    if (currentEntry && Number.isFinite(currentEntry.diveL)) {
      w.flyToL?.(currentEntry.diveL);
    }
  });

  function syncExperimentControls(scaleRuleId) {
    const activeExp = getCausalExperiment(activeExperimentId);
    expToggleBtn.classList.toggle('active', !!activeExp);
    expToggleBtn.textContent = activeExp ? 'What-If: On' : 'What-If';
    expClearBtn.hidden = !activeExp;
    const relevantIds = new Set(listExperimentsForScale(scaleRuleId || '').map((e) => e.id));
    for (const [id, btn] of expButtons.entries()) {
      const isActive = id === activeExperimentId;
      btn.classList.toggle('active', isActive);
      btn.classList.toggle('affects-here', relevantIds.has(id));
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    }
  }

  function currentCausalCtx() {
    return {L: lastL, layerId: lastLayerId, matterId: w.micro?.matter || 'human'};
  }

  function renderEntry(entry, isInspected, ctxOverride) {
    currentEntry = entry;
    titleEl.textContent = entry.title;
    const causalRungId = resolveCausalScaleRungId(entry, ctxOverride || currentCausalCtx());
    const rippleEval = activeExperimentId && causalRungId
      ? evaluateCausalRipple(activeExperimentId, causalRungId)
      : null;
    const isTheoretical = isScaleTheoretical(entry.status, rippleEval);
    statusEl.hidden = !isTheoretical;
    dockStatusEl.hidden = !(activeExperimentId && isTheoretical);
    factEl.textContent = entry.fact;
    const ripple = formatCausalRippleText(rippleEval, entry.causalRipple || '');
    rippleEl.textContent = ripple ? `Ripple: ${ripple}` : '';
    rippleEl.hidden = !ripple;
    const activeExpLine = activeExperimentId ? formatCausalRippleText(rippleEval, '') : '';
    dockRippleEl.textContent = activeExpLine;
    dockRippleEl.hidden = !activeExpLine;
    const actText = formatWhisperAction(entry, isInspected);
    actionBtn.textContent = actText;
    actionBtn.hidden = !actText;
    syncExperimentControls(causalRungId);
  }

  function setExperiment(experimentId) {
    const exp = getCausalExperiment(experimentId);
    if (!exp) return null;
    activeExperimentId = exp.id;
    lastKey = '';
    sync();
    return evaluateCausalRipple(exp.id, resolveCausalScaleRungId(currentEntry, currentCausalCtx()) || '');
  }

  function clearExperiment() {
    if (!activeExperimentId) return;
    activeExperimentId = null;
    lastKey = '';
    sync();
  }

  function toggleExperiment(experimentId) {
    if (activeExperimentId === experimentId) {
      clearExperiment();
      return null;
    }
    return setExperiment(experimentId);
  }

  function inspect(entry, band) {
    if (!entry) {
      clearInspect();
      return;
    }
    const ctx = {...currentCausalCtx(), layerId: 'quantum'};
    const resolvedRung = resolveCausalScaleRungId(entry, ctx)
      || (ctx.matterId === 'human' && band === 'planck' ? 'planck' : undefined);
    const normalized = {
      ...entry,
      scaleRuleId: resolvedRung || entry.scaleRuleId,
      status: entry.status || (entry.scale === 'planck' || band === 'planck' ? 'THEORETICAL' : undefined),
    };
    inspected = {entry: normalized, band};
    lastKey = `inspect:${normalized.id}:${activeExperimentId || ''}`;
    root.hidden = false;
    whatIfDock.hidden = false;
    renderEntry(normalized, true, ctx);
  }

  function clearInspect() {
    if (!inspected) return;
    inspected = null;
    lastKey = '';
    sync();
  }

  function sync() {
    if (isModalOpen()) {
      setTrayOpen(false);
      root.hidden = true;
      whatIfDock.hidden = true;
      return;
    }
    const readout = document.getElementById('readout');
    const L = Number(readout?.dataset?.l ?? 2.4);
    if (!Number.isFinite(L)) return;
    lastL = L;
    whatIfDock.hidden = false;
    if (!expTray.hidden && (!isWhatIfVisible() || hasBlockingOverlay())) {
      setTrayOpen(false);
    }
    const layerId = w.depthLayer?.() || readout?.dataset?.layer || layerForState({
      spaceActive: !!w.space?.active,
      microActive: !!w.micro?.active,
      L,
    });
    lastLayerId = layerId;

    if (inspected) {
      const activeBand = deepBandForL(L);
      if (layerId === 'quantum' && activeBand === inspected.band) {
        root.hidden = false;
        if (lastKey === '') {
          lastKey = `inspect:${inspected.entry.id}:${activeExperimentId || ''}`;
          renderEntry(inspected.entry, true);
        }
        return;
      }
      inspected = null;
      lastKey = '';
    }

    const matterId = w.micro?.matter || 'human';
    const bioSystemId = w.micro?.bioSystem || 'atlas';
    const baseEntry = discoverForLayer({
      layerId,
      L,
      matterId,
      bioSystemId,
      streetActive: !!w.streets?.active,
      personFollowing: !!w.micro?.following,
      discoverForL,
      bioDiscoveryFor,
      matterDiscoveryFor,
    });
    const entry = enrichDiscoveryEntry(baseEntry, {layerId, L, matterId, bioSystemId});
    const causalRungId = resolveCausalScaleRungId(entry, currentCausalCtx());
    const key = `${layerId}:${entry.id}:${entry.scaleRuleId || ''}:${causalRungId || ''}:${entry.status || ''}:${entry.diveLabel || ''}:${activeExperimentId || ''}`;
    root.hidden = false;
    if (key === lastKey) return;
    lastKey = key;
    renderEntry(entry, false);
  }

  sync();
  setInterval(sync, 280);
  return {
    sync,
    inspect,
    clearInspect,
    setExperiment,
    clearExperiment,
    toggleExperiment,
    get experiments() { return CAUSAL_EXPERIMENTS; },
    get activeExperiment() { return getCausalExperiment(activeExperimentId); },
    listExperimentsForScale,
    evaluateCausalRipple,
    get current() { return currentEntry; },
    get inspected() { return inspected?.entry || null; },
  };
}

if (typeof document !== 'undefined') {
  const wait = setInterval(() => {
    const w = globalThis.worldSim;
    if (!w || !w.flyToL) return;
    clearInterval(wait);
    w.discover = initDiscover(w);
  }, 160);
}
