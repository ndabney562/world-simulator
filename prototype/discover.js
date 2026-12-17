// Box-free integrated interactive discovery controller (ADR 0051):
// Displays a single borderless cinematic whisper caption above the bottom dock as you explore
// or interact across all 12 scales, with zero boxy popup cards over the 3D subject.
import {discoverForL} from './deep-scales-rules.js';

export function initDiscover(w) {
  const root = document.createElement('aside');
  root.id = 'discover-whisper';
  root.setAttribute('aria-live', 'polite');

  const head = document.createElement('div');
  head.className = 'dw-head';
  const titleEl = document.createElement('span');
  const diveBtn = document.createElement('button');
  diveBtn.type = 'button';
  diveBtn.className = 'dw-dive';
  diveBtn.hidden = true;
  head.append(titleEl, diveBtn);

  const factEl = document.createElement('p');
  factEl.className = 'dw-fact';
  root.append(head, factEl);
  document.body.append(root);

  let currentEntry = null;
  let lastKey = '';

  diveBtn.addEventListener('click', () => {
    if (currentEntry && Number.isFinite(currentEntry.diveL)) {
      w.flyToL?.(currentEntry.diveL);
    }
  });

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

    const entry = discoverForL(L);
    const key = entry.id;
    root.hidden = false;
    if (key === lastKey) return;
    lastKey = key;
    currentEntry = entry;
    titleEl.textContent = entry.title;
    factEl.textContent = entry.fact;
    if (Number.isFinite(entry.diveL) && entry.diveLabel) {
      diveBtn.textContent = `[Dive to ${entry.diveLabel} →]`;
      diveBtn.hidden = false;
    } else {
      diveBtn.hidden = true;
    }
  }

  sync();
  setInterval(sync, 280);
  return {sync, get current() { return currentEntry; }};
}

if (typeof document !== 'undefined') {
  const wait = setInterval(() => {
    const w = globalThis.worldSim;
    if (!w || !w.flyToL) return;
    clearInterval(wait);
    w.discover = initDiscover(w);
  }, 160);
}
