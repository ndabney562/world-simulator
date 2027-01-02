// Box-free integrated interactive discovery controller (ADR 0051):
// Displays a single borderless cinematic whisper caption above the bottom dock as you explore
// or directly tap 3D subjects across all 14 scales, with zero boxy popup cards over the 3D view.
import {discoverForL, deepBandForL} from './deep-scales-rules.js';
import {bioDiscoveryFor} from './bio-systems-rules.js';
import {matterDiscoveryFor} from './matter-rules.js';
import {discoverForLayer, formatWhisperAction, layerForState} from './depth-lock-rules.js';
import {enrichDiscoveryEntry} from './scale-discovery-rules.js';
import {CAUSAL_EXPERIMENTS, getCausalExperiment, evaluateCausalRipple, listExperimentsForScale} from './causal-experiments-rules.js';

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

  const factEl = document.createElement('p');
  factEl.className = 'dw-fact';
  const rippleEl = document.createElement('p');
  rippleEl.className = 'dw-ripple';
  rippleEl.hidden = true;
  root.append(head, factEl, rippleEl);
  document.body.append(root);

  let currentEntry = null;
  let inspected = null; // {entry, band}
  let activeExperimentId = null;
  let lastKey = '';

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

  function renderEntry(entry, isInspected) {
    currentEntry = entry;
    titleEl.textContent = entry.title;
    const rippleEval = activeExperimentId && entry.scaleRuleId
      ? evaluateCausalRipple(activeExperimentId, entry.scaleRuleId)
      : null;
    const isTheoretical = entry.status === 'THEORETICAL' || !!rippleEval?.theoretical;
    statusEl.hidden = !isTheoretical;
    factEl.textContent = entry.fact;
    const expBlurb = rippleEval?.activeImpact?.blurb || '';
    const ripple = expBlurb
      ? `${rippleEval.perturbationLabel}: ${expBlurb}`
      : (entry.causalRipple || '');
    rippleEl.textContent = ripple ? `Ripple: ${ripple}` : '';
    rippleEl.hidden = !ripple;
    const actText = formatWhisperAction(entry, isInspected);
    actionBtn.textContent = actText;
    actionBtn.hidden = !actText;
  }

  function setExperiment(experimentId) {
    const exp = getCausalExperiment(experimentId);
    if (!exp) return null;
    activeExperimentId = exp.id;
    lastKey = '';
    sync();
    return evaluateCausalRipple(exp.id, currentEntry?.scaleRuleId || '');
  }

  function clearExperiment() {
    if (!activeExperimentId) return;
    activeExperimentId = null;
    lastKey = '';
    sync();
  }

  function inspect(entry, band) {
    if (!entry) {
      clearInspect();
      return;
    }
    inspected = {entry, band};
    lastKey = `inspect:${entry.id}`;
    root.hidden = false;
    renderEntry(entry, true);
  }

  function clearInspect() {
    if (!inspected) return;
    inspected = null;
    lastKey = '';
    sync();
  }

  function sync() {
    const modalOpen = !document.getElementById('welcome')?.hidden
      || !document.getElementById('gameover')?.hidden
      || !document.getElementById('resident')?.hidden
      || !!document.querySelector('.sheet:not([hidden])');
    if (modalOpen) {
      root.hidden = true;
      return;
    }
    const readout = document.getElementById('readout');
    const L = Number(readout?.dataset?.l ?? 2.4);
    if (!Number.isFinite(L)) return;
    const layerId = w.depthLayer?.() || readout?.dataset?.layer || layerForState({
      spaceActive: !!w.space?.active,
      microActive: !!w.micro?.active,
      L,
    });

    if (inspected) {
      const activeBand = deepBandForL(L);
      if (layerId === 'quantum' && activeBand === inspected.band) {
        root.hidden = false;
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
    const key = `${layerId}:${entry.id}:${entry.scaleRuleId || ''}:${entry.status || ''}:${entry.diveLabel || ''}:${activeExperimentId || ''}`;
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
