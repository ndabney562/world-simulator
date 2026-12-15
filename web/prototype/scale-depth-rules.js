// Pure rules for ADR 0049 Item 5 (Real depth in every section):
// - Persistent impact craters & city scars visible from orbit and ground
// - Crowded / stressed cell interior reacting to infection & Cell Fight actions
// - Persistent street mood (Panicked, Blessed, Infected, Calm)
// Zero DOM, Cesium, or Three.js dependencies so every rule is unit-tested in Node.

export const MAX_CRATERS = 16;
export const R_EARTH_M = 6371000;

export function createDepthState() {
  return {
    craters: [], // {id, kind, lat, lon, day, radiusM}
    nextId: 1,
    street: {
      panickedUntil: 0,
      blessedUntil: 0,
      smittenCount: 0,
      infectedUntil: 0,
    },
    cell: {
      abHits: 0,
      virionHits: 0,
    },
  };
}

// Convert geodetic (latDeg, lonDeg) to Earth-fixed Cartesian [x, y, z] matching Cesium/Three.js.
export function craterPosition(latDeg, lonDeg, radius = R_EARTH_M * 1.012) {
  const lat = latDeg * Math.PI / 180;
  const lon = lonDeg * Math.PI / 180;
  const cosLat = Math.cos(lat);
  return [
    radius * cosLat * Math.cos(lon),
    radius * cosLat * Math.sin(lon),
    radius * Math.sin(lat),
  ];
}

// Record a persistent impact crater (asteroid, comet, volcano, tsunami, meteor).
export function recordImpact(state, {kind = 'asteroid', lat = 0, lon = 0, day = 0} = {}) {
  const radiusM = kind === 'asteroid' || kind === 'comet' ? 22000 : kind === 'volcano' ? 15000 : 12000;
  // Deduplicate if within ~1.2 degrees of an existing crater of the same kind.
  const dup = state.craters.find(c => c.kind === kind && Math.hypot(c.lat - lat, c.lon - lon) < 1.2);
  if (dup) {
    dup.day = day;
    dup.radiusM = Math.max(dup.radiusM, radiusM);
    return dup;
  }
  const item = {id: state.nextId++, kind, lat, lon, day, radiusM};
  state.craters.push(item);
  if (state.craters.length > MAX_CRATERS) state.craters.shift();
  return item;
}

// Compute reactive cell interior state from host infection and Cell Fight hits.
export function cellStressState({infectedPpm = 0, abHits = 0, virionHits = 0} = {}) {
  const baseStress = Math.min(1, Math.max(0, infectedPpm / 40000));
  const fightStress = Math.min(1, virionHits * 0.12);
  const defense = Math.min(1, abHits * 0.12);
  const stress = Math.max(0, Math.min(1, baseStress + fightStress - defense * 0.45));
  const pulseHz = 0.65 + stress * 1.9;
  const swellScale = 1 + stress * 0.11 - defense * 0.03;
  return {stress, defense, pulseHz, swellScale};
}

// Compute persistent street mood from recent god verbs and local place conditions.
export function streetMood({panickedUntil = 0, blessedUntil = 0, infectedUntil = 0, infectedPpm = 0, disasterKind = 0, nowMs = 0} = {}) {
  if (nowMs < panickedUntil) return {id: 'panicked', badge: '😱 Panicked', tone: 'warn'};
  if (nowMs < blessedUntil) return {id: 'blessed', badge: '✨ Blessed', tone: 'good'};
  if (nowMs < infectedUntil || infectedPpm > 15000) return {id: 'infected', badge: '🦠 Outbreak', tone: 'danger'};
  if (disasterKind > 0) return {id: 'tense', badge: '⚠️ Damaged', tone: 'warn'};
  return {id: 'calm', badge: '', tone: 'neutral'};
}
