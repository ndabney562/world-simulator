// Pure, DOM-free rules for World Simulator Planet Physics & Biome Flyer integration.
// Pairs with Rust `core/crates/ws-exo` + `ws-sim` via `sim.exo.*` (O₂ fixed at 21%).

export const FLYER_FIXTURE = Object.freeze({
  version: '2.0',
  provenance: 'Hypothetical 2 kg Flyer · O₂ fixed 21%',
  earthG: 1.0,
  earthRho: 1.225,
  startG: 1.0,
  startRho: 1.225,
  minG: 0.10,
  maxG: 3.50,
  minRho: 0.05,
  maxRho: 5.00,
  maxSpeedMs: 12.0,
  maxPowerW: 30.0,
  scaleHeightM: 8500,
});

export const VERDICT_LABELS = Object.freeze({
  airborne: 'AIRBORNE',
  power_exceeded: 'GROUNDED (Power Exceeded)',
  stall_exceeded: 'GROUNDED (Stall Speed Exceeded)',
  both_exceeded: 'GROUNDED (Power & Stall Exceeded)',
});

export const HABITABILITY_META = Object.freeze({
  breathable: { label: 'Breathable', tone: 'ok', summary: 'Normal biosphere & global flights' },
  thin_air: { label: 'Thin Air', tone: 'warn', summary: 'Hypoxic atmosphere — thin lift & slowed flights' },
  crushed: { label: 'Crushed', tone: 'danger', summary: 'Hypergravity — heavy takeoff & reduced flights' },
  hostile: { label: 'Hostile', tone: 'danger', summary: 'Uninhabitable — global air travel grounded' },
});

// Known Earth elevation landmarks used when terrain tiles are unloaded or unavailable.
export const EARTH_ELEVATION_SITES = Object.freeze([
  { name: 'Mt. Everest', lat: 27.9881, lon: 86.9250, elevationM: 8849 },
  { name: 'La Paz', lat: -16.4897, lon: -68.1193, elevationM: 3640 },
  { name: 'Quito', lat: -0.1807, lon: -78.4678, elevationM: 2850 },
  { name: 'Mexico City', lat: 19.4326, lon: -99.1332, elevationM: 2240 },
  { name: 'Nairobi', lat: -1.2921, lon: 36.8219, elevationM: 1795 },
  { name: 'Denver', lat: 39.7392, lon: -104.9903, elevationM: 1609 },
  { name: 'Lisbon', lat: 38.7223, lon: -9.1393, elevationM: 15 },
  { name: 'Tokyo', lat: 35.6762, lon: 139.6503, elevationM: 40 },
  { name: 'New York', lat: 40.7128, lon: -74.0060, elevationM: 10 },
]);

// Calibrated Solar System bodies synced with Space view clicks & world presets.
export const SPACE_BODY_PHYSICS = Object.freeze({
  Earth: { g: 1.0, rho: 1.225, label: 'Earth', note: 'Measured sea level · 1.00 g · 1.225 kg/m³' },
  Moon: { g: 0.16, rho: 0.05, label: 'Moon', note: 'Measured 0.16 g · vacuum clamped to 0.05 kg/m³' },
  Mercury: { g: 0.38, rho: 0.05, label: 'Mercury', note: 'Measured 0.38 g · exosphere clamped to 0.05 kg/m³' },
  Venus: { g: 0.90, rho: 5.00, label: 'Venus', note: 'Measured 0.90 g · super-dense clamped to 5.00 kg/m³' },
  Mars: { g: 0.38, rho: 0.05, label: 'Mars', note: 'Measured 0.38 g · thin CO₂ clamped to 0.05 kg/m³' },
  Jupiter: { g: 2.53, rho: 1.225, label: 'Jupiter', note: 'Measured 2.53 g cloud deck · crushing gravity' },
  Saturn: { g: 0.14, rho: 5.00, label: 'Titan (Saturn)', note: 'Measured Titan 0.14 g · dense N₂ clamped to 5.00 kg/m³' },
});

export const FLYER_PRESETS = Object.freeze([
  { id: 'earth', label: 'Earth', g: 1.0, rho: 1.225, spaceBody: 'Earth', note: 'Earth sea level · 1.00 g · 1.225 kg/m³' },
  {
    id: 'everest',
    label: 'Everest',
    g: 1.0,
    rho: 1.225,
    earthSite: { name: 'Mt. Everest', lat: 27.9881, lon: 86.9250, elevationM: 8849 },
    note: 'Fly to Mt. Everest (8,849 m) — real barometric thin air',
  },
  { id: 'high_g', label: 'High-g 2×', g: 2.0, rho: 1.225, note: '2.00 g Super-Earth — power exceeded & air travel slowed' },
  { id: 'mars', label: 'Mars', g: 0.38, rho: 0.05, spaceBody: 'Mars', note: 'Mars 0.38 g · thin air — stalled & flights grounded' },
  { id: 'titan', label: 'Titan', g: 0.14, rho: 5.00, spaceBody: 'Saturn', note: 'Titan 0.14 g · thick air — effortless flight & 1.60× travel' },
]);

export function formatVerdictLabel(verdict) {
  return VERDICT_LABELS[verdict] ?? VERDICT_LABELS.both_exceeded;
}

export function formatHabitability(habitability) {
  return HABITABILITY_META[habitability] ?? HABITABILITY_META.hostile;
}

export function formatAirTravel(airSpreadMultiplier) {
  const m = Number.isFinite(airSpreadMultiplier) ? airSpreadMultiplier : 1;
  if (m <= 0.005) return 'Air Grounded';
  return `Air ×${m.toFixed(2)}`;
}

export function isEarthBaseline(gEarth, rhoAir) {
  return Math.abs(Number(gEarth) - FLYER_FIXTURE.earthG) < 0.01
    && Math.abs(Number(rhoAir) - FLYER_FIXTURE.earthRho) < 0.01;
}

export function isPresetMatch(preset, gEarth, rhoAir, siteName = '') {
  if (!preset) return false;
  if (preset.id === 'everest') {
    return siteName === 'Mt. Everest' && isEarthBaseline(gEarth, rhoAir);
  }
  if (preset.id === 'earth' && siteName === 'Mt. Everest') return false;
  return Math.abs(Number(gEarth) - preset.g) < 0.01 && Math.abs(Number(rhoAir) - preset.rho) < 0.01;
}

export function estimateElevationM({ lat = 38.7223, lon = -9.1393, sampledHeightM = null } = {}) {
  if (Number.isFinite(sampledHeightM) && sampledHeightM > 5 && sampledHeightM < 12000) {
    return Math.round(sampledHeightM);
  }
  let best = null;
  let bestDeg = Infinity;
  const cosLat = Math.cos((Number(lat) || 0) * Math.PI / 180);
  for (const site of EARTH_ELEVATION_SITES) {
    const d = Math.hypot(site.lat - lat, (site.lon - lon) * cosLat);
    if (d < bestDeg) {
      bestDeg = d;
      best = site;
    }
  }
  if (best && bestDeg < 1.2) return best.elevationM;
  return 15;
}

export function computeAtmosphereVisuals({ gEarth = 1.0, rhoAir = 1.225, habitability = 'breathable' } = {}) {
  const g = Math.max(FLYER_FIXTURE.minG, Math.min(FLYER_FIXTURE.maxG, Number.isFinite(gEarth) ? gEarth : 1.0));
  const rho = Math.max(FLYER_FIXTURE.minRho, Math.min(FLYER_FIXTURE.maxRho, Number.isFinite(rhoAir) ? rhoAir : 1.225));
  if (isEarthBaseline(g, rho)) {
    return {
      brightnessShift: 0,
      saturationShift: 0,
      hueShift: 0,
      atmosphereLightIntensity: 12,
      cloudMult: 1.0,
      customSky: false,
      streetDayHex: '#7eb4e6',
      streetNightHex: '#2b4162',
    };
  }
  const rhoRatio = rho / FLYER_FIXTURE.earthRho;
  const thinT = Math.max(0, Math.min(1, (1.0 - rhoRatio) / 0.96));
  const denseT = Math.max(0, Math.min(1, (rhoRatio - 1.0) / 3.0));
  const heavyT = Math.max(0, Math.min(1, (g - 1.2) / 2.3));

  const brightnessShift = Number((-0.24 * thinT + 0.22 * denseT - 0.10 * heavyT).toFixed(3));
  const saturationShift = Number((-0.22 * thinT + 0.28 * denseT + 0.18 * heavyT).toFixed(3));
  const hueShift = Number((0.08 * denseT - 0.08 * heavyT + (habitability === 'hostile' ? -0.04 : 0)).toFixed(3));
  const atmosphereLightIntensity = Number((12 * (0.32 + 0.68 * (1 - thinT) + 0.60 * denseT)).toFixed(2));
  const cloudMult = Number(Math.max(0.04, Math.min(1.5, 0.04 + 0.96 * Math.pow(Math.min(rhoRatio, 1), 0.75) + 0.45 * denseT)).toFixed(3));

  let streetDayHex = '#7eb4e6';
  let streetNightHex = '#2b4162';
  if (thinT > 0.55) {
    streetDayHex = '#1e2c4d';
    streetNightHex = '#0b1020';
  } else if (denseT > 0.35) {
    streetDayHex = '#c89b56';
    streetNightHex = '#3a2b1d';
  } else if (heavyT > 0.25) {
    streetDayHex = '#9e7a6e';
    streetNightHex = '#2f1c24';
  }

  return {
    brightnessShift,
    saturationShift,
    hueShift,
    atmosphereLightIntensity,
    cloudMult,
    customSky: true,
    streetDayHex,
    streetNightHex,
  };
}

export function verdictCoaching(outcome, coupling = null, siteLabel = '') {
  if (!outcome) return 'Adjust planet gravity or air density to watch the live world react.';
  const v = outcome.vMinMs.toFixed(1);
  const p = outcome.pReqW.toFixed(1);
  const where = siteLabel ? ` over ${siteLabel}` : '';
  if (outcome.verdict === 'airborne') {
    return `Soaring${where}! ${v} m/s stall · ${p} W power.`;
  }
  if (outcome.verdict === 'power_exceeded') {
    return `${p} W needed (> 30 W cap) — lower g or thicken air.`;
  }
  if (outcome.verdict === 'stall_exceeded') {
    return `Thin air: ${v} m/s stall (> 12 m/s) — thicken air.`;
  }
  return `Extreme: ${v} m/s & ${p} W both over limit.`;
}

export function createFlyerChallengeState(evalFn) {
  const outcome = evalFn(FLYER_FIXTURE.startG, FLYER_FIXTURE.startRho);
  return {
    gEarth: outcome.gClamped,
    rhoAir: outcome.rhoClamped,
    outcome,
    attempts: 0,
    solvedOnce: outcome.airborne,
  };
}

export function applyFlyerInputs(state, gEarth, rhoAir, evalFn) {
  const outcome = evalFn(gEarth, rhoAir);
  return {
    gEarth: outcome.gClamped,
    rhoAir: outcome.rhoClamped,
    outcome,
    attempts: (state?.attempts ?? 0) + 1,
    solvedOnce: Boolean(state?.solvedOnce || outcome.airborne),
  };
}

export function retryFlyerChallenge(evalFn) {
  return createFlyerChallengeState(evalFn);
}
