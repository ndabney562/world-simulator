// Pure rules for unified 17-stop physical scale ladder stepping & layer-transition warp cues.
// Covers the full physical spectrum from Observable Universe (10^26.9 m) down to Planck Length (10^-34.8 m).

export const SCALE_LADDER = Object.freeze([
  Object.freeze({ id: 'universe',  label: 'Universe',  layer: 'space',    L: 26.9  }),
  Object.freeze({ id: 'cluster',   label: 'Cluster',   layer: 'space',    L: 24.3  }),
  Object.freeze({ id: 'galaxy',    label: 'Galaxy',    layer: 'space',    L: 21.0  }),
  Object.freeze({ id: 'stars',     label: 'Stars',     layer: 'space',    L: 17.2  }),
  Object.freeze({ id: 'solar',     label: 'Solar',     layer: 'space',    L: 13.1  }),
  Object.freeze({ id: 'planet',    label: 'Planet',    layer: 'earth',    L: 7.12  }),
  Object.freeze({ id: 'city',      label: 'City',      layer: 'earth',    L: 3.9   }),
  Object.freeze({ id: 'street',    label: 'Street',    layer: 'earth',    L: 2.1   }),
  Object.freeze({ id: 'body',      label: 'Body',      layer: 'body',     L: -0.38 }),
  Object.freeze({ id: 'capillary', label: 'Capillary', layer: 'cellular', L: -2.55 }),
  Object.freeze({ id: 'cell',      label: 'Cell',      layer: 'cellular', L: -4.2  }),
  Object.freeze({ id: 'pathogen',  label: 'Pathogen',  layer: 'cellular', L: -6.6  }),
  Object.freeze({ id: 'dna',       label: 'DNA',       layer: 'quantum',  L: -8.7  }),
  Object.freeze({ id: 'atom',      label: 'Atom',      layer: 'quantum',  L: -10.2 }),
  Object.freeze({ id: 'nucleus',   label: 'Nucleus',   layer: 'quantum',  L: -14.2 }),
  Object.freeze({ id: 'proton',    label: 'Proton',    layer: 'quantum',  L: -15.1 }),
  Object.freeze({ id: 'planck',    label: 'Planck',    layer: 'quantum',  L: -34.8 }),
]);

const LAYER_ORDER = Object.freeze({
  space: 0,
  earth: 1,
  body: 2,
  cellular: 3,
  quantum: 4,
});

export function nearestScaleIndex(layer, L) {
  const numL = Number.isFinite(L) ? L : 7.12;
  let bestIdx = 0;
  let bestDist = Infinity;
  let foundInLayer = false;

  for (let i = 0; i < SCALE_LADDER.length; i++) {
    const stop = SCALE_LADDER[i];
    if (layer && stop.layer !== layer) continue;
    foundInLayer = true;
    const d = Math.abs(stop.L - numL);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  if (foundInLayer) return bestIdx;

  for (let i = 0; i < SCALE_LADDER.length; i++) {
    const d = Math.abs(SCALE_LADDER[i].L - numL);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function stepScaleStop(layer, L, delta) {
  const curIdx = nearestScaleIndex(layer, L);
  const step = delta > 0 ? 1 : (delta < 0 ? -1 : 0);
  const nextIdx = Math.max(0, Math.min(SCALE_LADDER.length - 1, curIdx + step));
  const stop = SCALE_LADDER[nextIdx];
  return {
    stop,
    index: nextIdx,
    prevIndex: curIdx,
    changed: nextIdx !== curIdx,
    layerChanged: !!layer && stop.layer !== layer,
  };
}

export function scaleStepperState(layer, L) {
  const index = nearestScaleIndex(layer, L);
  const total = SCALE_LADDER.length;
  const stop = SCALE_LADDER[index];
  const prev = index > 0 ? SCALE_LADDER[index - 1] : null;
  const next = index < total - 1 ? SCALE_LADDER[index + 1] : null;
  return {
    index,
    total,
    stop,
    label: stop.label,
    canStepOut: prev !== null,
    canStepIn: next !== null,
    outLabel: prev ? prev.label : '',
    inLabel: next ? next.label : '',
    badge: `${index + 1}/${total} · ${stop.label}`,
  };
}

export function warpDirection(fromLayer, toLayer, fromL = 0, toL = 0) {
  if (!fromLayer || !toLayer || fromLayer === toLayer) return 'none';
  const a = LAYER_ORDER[fromLayer];
  const b = LAYER_ORDER[toLayer];
  if (a !== undefined && b !== undefined && a !== b) {
    return b > a ? 'in' : 'out';
  }
  if (Number.isFinite(fromL) && Number.isFinite(toL) && fromL !== toL) {
    return toL < fromL ? 'in' : 'out';
  }
  return 'in';
}

const SUP_DIGITS = {
  '-': '⁻',
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
};

export function formatScaleOrder(L) {
  const exp = Number.isFinite(L) ? Math.round(L) : 0;
  const sup = String(exp).split('').map(ch => SUP_DIGITS[ch] || ch).join('');
  return `10${sup} m`;
}

export function scaleTransitionCue(fromLayer, fromL, toLayer, toL) {
  const fromIdx = nearestScaleIndex(fromLayer, fromL);
  const toIdx = nearestScaleIndex(toLayer, toL);
  const toStop = SCALE_LADDER[toIdx];
  const layerChanged = !!fromLayer && !!toLayer && fromLayer !== toLayer;
  let direction = warpDirection(fromLayer, toLayer, fromL, toL);
  if (direction === 'none' && fromIdx !== toIdx) {
    direction = toIdx > fromIdx ? 'in' : 'out';
  }
  const arrow = direction === 'out' ? '↑' : (direction === 'in' ? '↓' : '·');
  const effL = Number.isFinite(toL) ? toL : toStop.L;
  const orderText = formatScaleOrder(effL);
  const label = (toLayer === 'space' && Number.isFinite(toL) && toL < 11.0) ? 'Orbit' : toStop.label;
  return {
    direction,
    layerChanged,
    changed: fromIdx !== toIdx || layerChanged,
    stop: toStop,
    label,
    index: toIdx,
    total: SCALE_LADDER.length,
    orderText,
    text: `${arrow} ${label} · ${orderText}`,
  };
}
