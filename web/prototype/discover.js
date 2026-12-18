// Box-free integrated interactive discovery controller (ADR 0051):
// Displays a single borderless cinematic whisper caption above the bottom dock as you explore
// or directly tap 3D subjects across all 14 scales, with zero boxy popup cards over the 3D view.
import {discoverForL, deepBandForL} from './deep-scales-rules.js';
import {bioDiscoveryFor} from './bio-systems-rules.js';
import {matterDiscoveryFor} from './matter-rules.js';

export function initDiscover(w) {
  const root = document.createElement('aside');
  root.id = 'discover-whisper';
  root.setAttribute('aria-live', 'polite');

  const head = document.createElement('div');
  head.className = 'dw-head';
  const titleEl = document.createElement('span');
  const actionBtn = document.createElement('button');
  actionBtn.type = 'button';
  actionBtn.className = 'dw-dive';
  actionBtn.hidden = true;
  head.append(titleEl, actionBtn);

  const factEl = document.createElement('p');
  factEl.className = 'dw-fact';
  root.append(head, factEl);
  document.body.append(root);

  let currentEntry = null;
  let inspected = null; // {entry, band}
  let lastKey = '';

  actionBtn.addEventListener('click', () => {
    if (inspected?.entry?.action) {
      w.scaleVerbs?.triggerVerb?.(inspected.entry.action);
      return;
    }
    if (currentEntry && Number.isFinite(currentEntry.diveL)) {
      w.flyToL?.(currentEntry.diveL);
    }
  });

  function renderEntry(entry, isInspected) {
    currentEntry = entry;
    titleEl.textContent = entry.title;
    factEl.textContent = entry.fact;
    if (isInspected && entry.action && entry.actionLabel) {
      actionBtn.textContent = `[${entry.actionLabel} →]`;
      actionBtn.hidden = false;
    } else if (!isInspected && Number.isFinite(entry.diveL) && entry.diveLabel) {
      actionBtn.textContent = `[Dive to ${entry.diveLabel} →]`;
      actionBtn.hidden = false;
    } else {
      actionBtn.hidden = true;
    }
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

    if (inspected) {
      const activeBand = deepBandForL(L);
      if (activeBand === inspected.band) {
        root.hidden = false;
        return;
      }
      inspected = null;
      lastKey = '';
    }

    const matterId = w.micro?.active && L >= -7.5 ? (w.micro.matter || 'human') : 'human';
    const matterEntry = matterId !== 'human' ? matterDiscoveryFor(matterId, L) : null;
    const bioSys = !matterEntry && w.micro?.active && L >= -7.5 ? w.micro.bioSystem : null;
    const useBioDiscovery = bioSys && !(bioSys === 'atlas' && L < -1.85) && !((bioSys === 'cardiovascular' || bioSys === 'lymphatic') && L < -5.2);
    const entry = matterEntry || (useBioDiscovery ? bioDiscoveryFor(bioSys, L) : discoverForL(L));
    const key = entry.id;
    root.hidden = false;
    if (key === lastKey) return;
    lastKey = key;
    renderEntry(entry, false);
  }

  sync();
  setInterval(sync, 280);
  return {sync, inspect, clearInspect, get current() { return currentEntry; }, get inspected() { return inspected?.entry || null; }};
}

if (typeof document !== 'undefined') {
  const wait = setInterval(() => {
    const w = globalThis.worldSim;
    if (!w || !w.flyToL) return;
    clearInterval(wait);
    w.discover = initDiscover(w);
  }, 160);
}
