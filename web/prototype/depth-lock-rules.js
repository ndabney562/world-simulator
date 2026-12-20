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
    entryL: -0.38,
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

function pickNearestLandmark(landmarks, clampedL, predicate, fallbackName) {
  let best = null;
  let bestDist = Infinity;
  for (const m of landmarks) {
    if (!m || m.off || !predicate(m)) continue;
    const d = Math.abs(m.L - clampedL);
    if (d < bestDist) {
      bestDist = d;
      best = m;
    }
  }
  if (!best) return fallbackName;
  return bestDist < 1.2 ? best.name : `Near ${best.name.replace(/^The /, '')}`;
}

export function readoutForLayer({
  layerId = 'earth',
  L = 2.4,
  landmarks = [],
  matterId = 'human',
  matterLabel = '',
  bioSystemId = 'atlas',
  bioSystemLabel = '',
  personFollowing = false,
} = {}) {
  const id = DEPTH_LAYERS[layerId] ? layerId : 'earth';
  const clampedL = clampLForLayer(id, L);

  if (id === 'body') {
    const name = matterId && matterId !== 'human'
      ? (matterLabel || matterId)
      : (bioSystemLabel || 'Body Atlas');
    return {layerId: 'body', L: clampedL, name, useDeepFmt: false};
  }
  if (id === 'space') {
    const name = pickNearestLandmark(landmarks, clampedL, m => m.L >= DEPTH_LAYERS.space.minL, 'Space');
    return {layerId: 'space', L: clampedL, name, useDeepFmt: false};
  }
  if (id === 'earth') {
    const minLandmarkL = personFollowing ? 0.0 : 1.2;
    const name = pickNearestLandmark(
      landmarks,
      clampedL,
      m => m.L <= DEPTH_LAYERS.earth.maxL && m.L >= minLandmarkL,
      personFollowing ? 'Human' : 'Earth',
    );
    return {layerId: 'earth', L: clampedL, name, useDeepFmt: false};
  }
  if (id === 'cellular') {
    if (matterId && matterId !== 'human') {
      return {layerId: 'cellular', L: clampedL, name: matterLabel || matterId, useDeepFmt: false};
    }
    const name = pickNearestLandmark(landmarks, clampedL, m => m.L <= -1.9 && m.L >= -7.35, 'Cell');
    return {layerId: 'cellular', L: clampedL, name, useDeepFmt: false};
  }
  const name = pickNearestLandmark(landmarks, clampedL, m => m.L <= -7.45, 'Molecular');
  return {layerId: 'quantum', L: clampedL, name, useDeepFmt: true};
}

export function discoverForLayer({
  layerId = 'earth',
  L = 2.4,
  matterId = 'human',
  bioSystemId = 'atlas',
  streetActive = false,
  personFollowing = false,
  discoverForL,
  bioDiscoveryFor,
  matterDiscoveryFor,
} = {}) {
  const id = DEPTH_LAYERS[layerId] ? layerId : 'earth';
  const clampedL = clampLForLayer(id, L);

  if (id === 'space') {
    if (clampedL < 9.6) {
      return {
        id: 'earth_orbit',
        title: 'EARTH ORBIT · SPACE',
        fact: 'High above Earth’s atmosphere—orbit freely, launch orbital strikes, or descend back to the planet surface.',
        diveLayer: 'earth',
        diveL: 7.1,
        diveLabel: 'Earth',
      };
    }
    const entry = discoverForL(clampedL);
    if (Number.isFinite(entry.diveL) && entry.diveL < DEPTH_LAYERS.space.minL) {
      return {...entry, diveLayer: 'earth', diveLabel: 'Earth'};
    }
    return {...entry, diveLayer: Number.isFinite(entry.diveL) ? 'space' : null};
  }

  if (id === 'earth') {
    if (personFollowing || streetActive) {
      return {
        id: 'street_district',
        title: 'LIVING STREET · URBAN NETWORK',
        fact: 'Every resident follows daily home, work, and transit routines—localized outbreaks and disasters ripple outward along real streets.',
        diveLayer: 'body',
        diveL: DEPTH_LAYERS.body.entryL,
        diveLabel: 'Body',
      };
    }
    const entry = discoverForL(Math.max(1.2, Math.min(8.15, clampedL)));
    if (entry.id === 'street_district' || (Number.isFinite(entry.diveL) && entry.diveL < 1.2)) {
      if (clampedL > 2.6) {
        return {...entry, diveLayer: 'earth', diveL: 2.4, diveLabel: 'Street Level'};
      }
      return {...entry, diveLayer: null, diveL: null, diveLabel: null};
    }
    return {...entry, diveLayer: 'earth'};
  }

  if (id === 'body') {
    if (matterId && matterId !== 'human' && matterDiscoveryFor) {
      const entry = matterDiscoveryFor(matterId, clampedL);
      if (entry) return {...entry, diveLayer: 'cellular', diveL: DEPTH_LAYERS.cellular.entryL};
    }
    const entry = bioDiscoveryFor(bioSystemId || 'atlas', DEPTH_LAYERS.body.entryL);
    return {
      ...entry,
      diveLayer: 'cellular',
      diveL: DEPTH_LAYERS.cellular.entryL,
      diveLabel: (!bioSystemId || bioSystemId === 'atlas') ? 'Cellular' : entry.diveLabel,
    };
  }

  if (id === 'cellular') {
    if (matterId && matterId !== 'human' && matterDiscoveryFor) {
      const entry = matterDiscoveryFor(matterId, Math.min(-2.3, clampedL));
      if (entry) return {...entry, diveLayer: 'quantum', diveL: DEPTH_LAYERS.quantum.entryL};
    }
    const entry = discoverForL(Math.min(-2.25, Math.max(-7.25, clampedL)));
    // Dived from an organ: the 3D scene is still the shared immune cell in an organ-tinted capillary, so the title
    // names that scene plus the organ, and the organ's own cell fact (alveoli, neurons, ...) is the context line
    // (ADR 0051: the caption describes what is drawn). The pathogen band and the dive to it stay shared.
    if (bioSystemId && bioSystemId !== 'atlas' && entry.id === 'cellular_capillary') {
      const organ = bioDiscoveryFor(bioSystemId, clampedL);
      const system = bioDiscoveryFor(bioSystemId, DEPTH_LAYERS.body.entryL).title.split(' · ')[0]; // e.g. RESPIRATORY SYSTEM
      return {...entry, id: `${entry.id}:${bioSystemId}`, title: `${entry.title} · ${system}`, fact: organ.fact,
        diveLayer: 'cellular'};
    }
    return {
      ...entry,
      diveLayer: Number.isFinite(entry.diveL) && entry.diveL < -7.35 ? 'quantum' : 'cellular',
    };
  }

  const entry = discoverForL(Math.min(-7.65, clampedL));
  return {
    ...entry,
    diveLayer: Number.isFinite(entry.diveL) ? 'quantum' : null,
  };
}

export function formatWhisperAction(entry, isInspected = false) {
  if (isInspected && entry?.action && entry?.actionLabel) {
    return `${entry.actionLabel} →`;
  }
  if (!isInspected && Number.isFinite(entry?.diveL) && entry?.diveLabel) {
    return `Dive to ${entry.diveLabel} →`;
  }
  return '';
}

export function hostIdentityFor({
  resident = null,
  cityName = '',
  health = 0,
  pathogenLabel = 'Virus',
  layerId = 'body',
} = {}) {
  const visible = layerId === 'body' || layerId === 'cellular';
  const healthAttr = ['healthy', 'sick', 'dead'][health] || 'healthy';
  const status = ['Healthy', 'Infected', 'Deceased'][health] || 'Healthy';
  const shortCity = (resident?.city || cityName || '').split(',')[0].trim();
  const name = resident?.name ? resident.name : (shortCity ? `Resident · ${shortCity}` : 'Resident');
  const metaParts = [];
  if (resident?.meta) metaParts.push(resident.meta);
  metaParts.push(status);
  if (health === 1 && pathogenLabel) metaParts.push(pathogenLabel);
  if (!resident?.meta && shortCity && resident?.name) metaParts.push(shortCity);
  const diveLabel = layerId === 'body' ? 'Cells' : (layerId === 'cellular' ? 'Atoms' : null);
  return {
    visible,
    name,
    meta: metaParts.join(' · '),
    healthAttr,
    diveLabel,
  };
}
