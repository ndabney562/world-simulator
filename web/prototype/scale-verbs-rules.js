// Pure rules for ADR 0049 Item 3 & ADR 0051 (More verbs on every scale):
// Cosmic Web, Milky Way, Solar System, Globe/City, Streets/Person, Cell/Virus, and Deep Quantum scales.
// Zero DOM, Cesium, or Three.js dependencies so every rule is unit-tested in Node.

export const SCALE_VERBS = {
  globe: [
    {id: 'tsunami', icon: '🌊', name: 'Tsunami', basePower: 'disaster', fxKind: 'tsunami', sfx: 'flood', desc: 'Send a massive coastal surge wave'},
    {id: 'volcano', icon: '🌋', name: 'Volcano', basePower: 'disaster', fxKind: 'volcano', sfx: 'quake', desc: 'Trigger an eruption with magma and tremors'},
    {id: 'vaccine', icon: '💉', name: 'Vaccine', basePower: 'aid', fxKind: 'aid', sfx: 'aid', desc: 'Immunize a wide region against spread'},
    {id: 'quarantine', icon: '🚧', name: 'Quarantine', basePower: 'aid', fxKind: 'quarantine', sfx: 'calm', desc: 'Seal off a hotspot and shelter street crowds'},
  ],
  street: [
    {id: 'smite', icon: '⚡', name: 'Strike', sfx: 'smite', desc: 'Call down lightning and scatter the street'},
    {id: 'bless', icon: '✨', name: 'Heal', sfx: 'bless', desc: 'Cure the subject and restore calm'},
    {id: 'infect', icon: '🦠', name: 'Infect', sfx: 'outbreak', desc: 'Seed an outbreak right on this block'},
    {id: 'panic', icon: '😱', name: 'Evacuate', sfx: 'panic', desc: 'Trigger emergency evacuation across the street'},
    {id: 'calm', icon: '🕊️', name: 'Shelter', sfx: 'calm', desc: 'Move residents indoors to reduce exposure'},
  ],
  body: [
    {id: 'bless', icon: '✨', name: 'Heal', sfx: 'bless', desc: 'Heal this host and restore healthy vitals'},
    {id: 'infect', icon: '🦠', name: 'Infect', sfx: 'outbreak', desc: 'Introduce pathogen into this host'},
    {id: 'fever', icon: '🌡️', name: 'Fever', sfx: 'quake', desc: 'Run a fever: the host\'s immune response steps forward (dive to Cell to watch)'},
    {id: 'antiviral', icon: '💊', name: 'Antiviral', sfx: 'aid', desc: 'Administer systemic antiviral treatment'},
  ],
  micro: [
    {id: 'antibodies', icon: '🛡️', name: 'Antibodies', sfx: 'shoot', desc: 'Launch homing Y-shaped antibodies at virions'},
    {id: 'virions', icon: '🦠', name: 'Surge', sfx: 'outbreak', desc: 'Drive pathogens aggressively into the cell membrane'},
    {id: 'fever', icon: '🌡️', name: 'Fever', sfx: 'quake', desc: 'Raise thermal immunity to speed up clearance'},
    {id: 'antiviral', icon: '💊', name: 'Antiviral', sfx: 'aid', desc: 'Sweep the membrane with an antiviral sterilization wave'},
  ],
  molecular: [
    {id: 'transcribe', icon: '🧬', name: 'Transcribe', sfx: 'aid', desc: 'Accelerate RNA Pol II antiviral IFITM3 transcription'},
    {id: 'uv_mutate', icon: '☀️', name: 'UV Strike', sfx: 'smite', desc: 'Trigger a UV photon hit and base-pair repair response'},
  ],
  atomic: [
    {id: 'hbond_excite', icon: '⚛️', name: 'Thermal Pulse', sfx: 'shoot', desc: 'Excite G≡C hydrogen bonds toward thermal unzipping'},
    {id: 'ionize', icon: '⚡', name: 'Ionize', sfx: 'smite', desc: 'Strike outer electron shells with a high-energy photon'},
  ],
  nucleus: [
    {id: 'hoyle_res', icon: '☢️', name: 'Hoyle State', sfx: 'quake', desc: 'Excite the Carbon-12 triple-alpha nuclear resonance'},
    {id: 'neutron_cap', icon: '💥', name: 'Neutron Hit', sfx: 'comet', desc: 'Fire a fast neutron into the 6p+6n cluster'},
  ],
  proton: [
    {id: 'qcd_surge', icon: '🔥', name: 'Gluon Surge', sfx: 'quake', desc: 'Spike strong-force confinement energy across the Y flux tube'},
    {id: 'quark_pull', icon: '⚡', name: 'Quark Pull', sfx: 'smite', desc: 'Stretch a valence quark until color confinement snaps'},
  ],
  planck: [
    {id: 'vacuum_spike', icon: '🌌', name: 'Vacuum Spike', sfx: 'comet', desc: 'Amplify theoretical spacetime metric fluctuations'},
    {id: 'wormhole', icon: '🌀', name: 'Foam Handle', sfx: 'calm', desc: 'Form and collapse a transient virtual topology handle'},
  ],
  space: [
    {id: 'asteroid', icon: '☄️', name: 'Asteroid', sfx: 'comet', impactPower: 'disaster', impactFx: 'volcano', desc: 'Hurl a flaming asteroid straight at Earth'},
    {id: 'comet', icon: '🌠', name: 'Comet', sfx: 'comet', impactPower: 'disaster', impactFx: 'tsunami', desc: 'Launch an icy comet for a planetary surge'},
    {id: 'solar_flare', icon: '☀️', name: 'Solar Flare', sfx: 'smite', impactPower: 'disaster', impactFx: 'lightning', desc: 'Unleash a coronal mass ejection & polar aurora'},
  ],
  galaxy: [
    {id: 'supernova', icon: '💥', name: 'Supernova', sfx: 'comet', desc: 'Detonate a core-collapse supernova in the Orion Spur'},
    {id: 'sgr_flare', icon: '🌀', name: 'Sgr A* Flare', sfx: 'quake', desc: 'Trigger an accretion burst from the galactic core'},
  ],
  cosmic: [
    {id: 'dark_energy', icon: '🌌', name: 'Expand', sfx: 'calm', desc: 'Accelerate dark-energy cosmic void expansion'},
    {id: 'filament_merge', icon: '✨', name: 'Cluster Merge', sfx: 'quake', desc: 'Trigger gravitational infall along supercluster filaments'},
  ],
};

// Determine which scale verb set applies right now.
export function scaleModeFor({depthLayer = null, spaceActive = false, spaceL = 12, microActive = false, microL = 0, streetsActive = false, personFollowing = false} = {}) {
  if (depthLayer === 'space') {
    if (spaceL >= 23.4) return 'cosmic';
    if (spaceL >= 18.4) return 'galaxy';
    return 'space';
  }
  if (depthLayer === 'earth') {
    return (streetsActive || personFollowing) ? 'street' : 'globe';
  }
  if (depthLayer === 'body') return 'body';
  if (depthLayer === 'cellular') return 'micro';
  if (depthLayer === 'quantum') {
    if (microL <= -22.0) return 'planck';
    if (microL <= -14.7) return 'proton';
    if (microL <= -11.8) return 'nucleus';
    if (microL <= -9.1) return 'atomic';
    return 'molecular';
  }
  if (spaceActive) {
    if (spaceL >= 23.4) return 'cosmic';
    if (spaceL >= 18.4) return 'galaxy';
    return 'space';
  }
  if (microActive) {
    if (microL <= -22.0) return 'planck';
    if (microL <= -14.7) return 'proton';
    if (microL <= -11.8) return 'nucleus';
    if (microL <= -9.1) return 'atomic';
    if (microL <= -7.6) return 'molecular';
    if (microL < -1.0) return 'micro';
    return 'street';
  }
  if (streetsActive || personFollowing) return 'street';
  return 'globe';
}

// Which verbs show in the contextual #scale-bar.
// In campaign mode on the globe, keep the 3 core campaign powers clean so campaign balance stays intact.
export function verbsForScale(mode, {inCampaign = false, matterId = 'human'} = {}) {
  if (mode === 'globe' && inCampaign) return [];
  if ((mode === 'body' || mode === 'micro') && matterId && matterId !== 'human') return [];
  return SCALE_VERBS[mode] || [];
}

// Cellular combat taps count only in the human Cell layer: matter samples (Water, ...) hide the
// combat verbs, so their canvas must not score hits or seed outbreaks either.
export function cellTapAllowed({microActive = false, layerId = null, microL = 0, matterId = 'human'} = {}) {
  if (!microActive) return false;
  if (matterId && matterId !== 'human') return false;
  return layerId ? layerId === 'cellular' : microL < -1.0;
}

// ---- Space projectile (Asteroid / Comet) pure trajectory ----
const IMPACT_SPOTS = [
  [40.71, -74.01], [51.51, -0.13], [35.68, 139.69], [-23.55, -46.63],
  [28.61, 77.21], [-33.87, 151.21], [30.04, 31.24], [19.43, -99.13],
  [48.86, 2.35], [1.35, 103.82], [-1.29, 36.82], [34.05, -118.24],
];

export function pickImpactLatLon(shotIndex, aimedLat = null, aimedLon = null) {
  if (Number.isFinite(aimedLat) && Number.isFinite(aimedLon)) {
    return {lat: Math.max(-80, Math.min(80, aimedLat)), lon: Math.max(-180, Math.min(180, aimedLon))};
  }
  const idx = Math.abs(Math.floor(shotIndex)) % IMPACT_SPOTS.length;
  const [lat, lon] = IMPACT_SPOTS[idx];
  return {lat, lon};
}

export function createSpaceProjectile({kind = 'asteroid', start, end, dur = 1.35, lat, lon}) {
  return {
    kind,
    start: [start[0], start[1], start[2]],
    end: [end[0], end[1], end[2]],
    t: 0,
    dur: Math.max(0.4, dur),
    lat,
    lon,
    impacted: false,
  };
}

// Advance a projectile by dt seconds; returns current [x, y, z] and whether it just impacted.
export function stepSpaceProjectile(p, dt) {
  if (p.impacted) return {pos: p.end.slice(), progress: 1, justImpacted: false};
  p.t = Math.min(1, p.t + Math.max(0, dt) / p.dur);
  // Ease-in acceleration as gravity pulls the asteroid toward Earth.
  const u = p.t * p.t * (0.4 + 0.6 * p.t);
  const arc = Math.sin(p.t * Math.PI) * 0.14;
  const dx = p.end[0] - p.start[0], dy = p.end[1] - p.start[1], dz = p.end[2] - p.start[2];
  const dist = Math.hypot(dx, dy, dz) || 1;
  const pos = [
    p.start[0] + dx * u,
    p.start[1] + dy * u + arc * dist * 0.25,
    p.start[2] + dz * u,
  ];
  const justImpacted = p.t >= 1;
  if (justImpacted) {
    p.impacted = true;
    return {pos: p.end.slice(), progress: 1, justImpacted: true};
  }
  return {pos, progress: p.t, justImpacted: false};
}

// ---- Cell / Virus interactive fight ----
export const CELL_COMBO_WINDOW_MS = 3500;
export const CELL_BASE_POINTS = 25;

export function createCellFight(mode = 'antibodies') {
  return {
    mode: mode === 'virions' ? 'virions' : 'antibodies',
    score: 0,
    hits: 0,
    shots: 0,
    combo: 0,
    bestCombo: 0,
    lastHitMs: -1e9,
  };
}

export function findCellTargets(tapX, tapY, virions, radiusPx = 58) {
  if (!Array.isArray(virions) || !virions.length) return [];
  const r2 = radiusPx * radiusPx;
  const hits = [];
  for (let i = 0; i < virions.length; i++) {
    const v = virions[i];
    if (v.state === 2) continue; // already neutralized
    const dx = v.x - tapX, dy = v.y - tapY;
    const d2 = dx * dx + dy * dy;
    if (d2 <= r2) hits.push({index: i, x: v.x, y: v.y, d2});
  }
  hits.sort((a, b) => a.d2 - b.d2);
  return hits;
}

export function scoreCellShot(state, hitCount, nowMs) {
  state.shots += 1;
  if (hitCount <= 0) {
    state.combo = 0;
    return {points: 0, combo: 0, triggerWorldEffect: false};
  }
  const withinWindow = (nowMs - state.lastHitMs) <= CELL_COMBO_WINDOW_MS;
  state.combo = withinWindow ? Math.min(10, state.combo + 1) : 1;
  state.bestCombo = Math.max(state.bestCombo, state.combo);
  state.lastHitMs = nowMs;
  const prevMilestone = Math.floor(state.hits / 4);
  state.hits += hitCount;
  const nextMilestone = Math.floor(state.hits / 4);
  const points = CELL_BASE_POINTS * hitCount * state.combo;
  state.score += points;
  return {points, combo: state.combo, triggerWorldEffect: nextMilestone > prevMilestone};
}

// ---- Street / Person verb targeting & feedback ----
export function pickStreetTarget(onScreen, tapX, tapY, {selectedId = -1, followId = -1, maxDistPx = 68} = {}) {
  if (Number.isFinite(tapX) && Number.isFinite(tapY) && Array.isArray(onScreen) && onScreen.length) {
    let best = null, bd = maxDistPx * maxDistPx;
    for (const r of onScreen) {
      const d2 = (r.x - tapX) ** 2 + (r.y - tapY) ** 2;
      if (d2 < bd) { bd = d2; best = r; }
    }
    if (best) return best.id;
  }
  if (selectedId >= 0) return selectedId;
  if (followId >= 0) return followId;
  if (Array.isArray(onScreen) && onScreen.length) return onScreen[0].id;
  return -1;
}

export function streetVerbMeta(verbId) {
  const map = {
    smite: {label: '⚡ SMITTEN!', kind: 'dead', sfx: 'smite', fxKind: 'fire', points: 40},
    bless: {label: '✨ BLESSED', kind: 'aid', sfx: 'bless', fxKind: 'aid', points: 40},
    infect: {label: '🦠 PATIENT ZERO', kind: 'infected', sfx: 'outbreak', fxKind: 'outbreak', points: 45},
    panic: {label: '😱 MASS PANIC!', kind: 'dead', sfx: 'panic', fxKind: 'quake', points: 35},
    calm: {label: '🕊️ STREET CALMED', kind: 'aid', sfx: 'calm', fxKind: 'aid', points: 35},
  };
  return map[verbId] || null;
}
