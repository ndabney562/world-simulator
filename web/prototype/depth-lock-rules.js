// Pure depth-locked environment rules (ADR 0052, DOM-free):
// Five canonical depth layers with soft camera bounds and explicit-intent transitions.

export const DEPTH_ORDER = ['space', 'earth', 'body', 'cellular', 'quantum'];

export const DEPTH_LAYERS = {
  space: {
    id: 'space',
    label: 'Space',
    shortLabel: 'Space',
    minL: 8.15,
    maxL: 27.0,
    entryL: 13.1,
    parent: null,
    child: 'earth',
  },
  earth: {
    id: 'earth',
    label: 'World & Street',
    shortLabel: 'Earth',
    minL: 0.35,
    maxL: 8.15,
    entryL: 2.4,
    parent: 'space',
    child: 'body',
  },
  body: {
    id: 'body',
    label: 'Body & Matter',
    shortLabel: 'Body',
    minL: -2.20,
    maxL: -0.15,
    entryL: -1.35,
    parent: 'earth',
    child: 'cellular',
  },
  cellular: {
    id: 'cellular',
    label: 'Cellular',
    shortLabel: 'Cell',
    minL: -7.25,
    maxL: -2.25,
    entryL: -4.2,
    parent: 'body',
    child: 'quantum',
  },
  quantum: {
    id: 'quantum',
    label: 'Quantum',
    shortLabel: 'Atom',
    minL: -35.2,
    maxL: -7.45,
    entryL: -8.7,
    parent: 'cellular',
    child: null,
  },
};

export function layerForState({spaceActive = false, microActive = false, L = 2.4} = {}) {
  if (spaceActive) return 'space';
  if (!microActive) {
    if (Number.isFinite(L) && L > DEPTH_LAYERS.earth.maxL) return 'space';
    if (!Number.isFinite(L) || L >= -0.15) return 'earth';
  }
  if (!Number.isFinite(L)) return 'body';
  if (L < -7.35) return 'quantum';
  if (L < -2.22) return 'cellular';
  if (L < -0.15) return 'body';
  return 'earth';
}

export function clampLForLayer(layerId, L) {
  const layer = DEPTH_LAYERS[layerId] || DEPTH_LAYERS.earth;
  if (!Number.isFinite(L)) return layer.entryL;
  return Math.max(layer.minL, Math.min(layer.maxL, L));
}

export function parentLayerOf(layerId) {
  return DEPTH_LAYERS[layerId]?.parent ?? null;
}

export function childLayerOf(layerId) {
  return DEPTH_LAYERS[layerId]?.child ?? null;
}

export function depthNavState({
  layerId = 'earth',
  hasResident = false,
  streetActive = false,
  matterId = 'human',
  bioSystemLabel = '',
} = {}) {
  const id = DEPTH_LAYERS[layerId] ? layerId : 'earth';
  let badge = DEPTH_LAYERS[id].shortLabel;
  let outLabel = null;
  let inLabel = null;

  if (id === 'space') {
    badge = 'Space';
    inLabel = '↓ Earth';
  } else if (id === 'earth') {
    badge = streetActive ? 'Street' : 'Earth';
    outLabel = '↑ Space';
    inLabel = (hasResident || streetActive) ? '↓ Body' : null;
  } else if (id === 'body') {
    badge = matterId && matterId !== 'human' ? matterId : (bioSystemLabel || 'Body');
    outLabel = '← Street';
    inLabel = '↓ Cell';
  } else if (id === 'cellular') {
    badge = 'Cellular';
    outLabel = '← Body';
    inLabel = '↓ Atom';
  } else if (id === 'quantum') {
    badge = 'Quantum';
    outLabel = '← Cell';
  }

  return {
    layerId: id,
    badge,
    outLabel,
    inLabel,
    canStepOut: outLabel !== null,
    canDiveIn: inLabel !== null,
  };
}
