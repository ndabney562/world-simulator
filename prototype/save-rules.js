// Saves in the browser (ADR 0047): pure helpers for the localStorage envelope, the autosave
// policy and the "Continue" text. The bytes themselves come from Rust (sim.save() / sim.load()).

export const SAVE_KEY = 'worldsim.save';
export const ENVELOPE_VERSION = 1;
// Autosave after this many game days, or this long after something else changed (a cast, a strike).
export const SAVE_EVERY_DAYS = 5;
export const SAVE_EVERY_MS = 2000;

export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromBase64(text) {
  const s = atob(text), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const modeOf = goals => goals ? goals.side : 'explore';

// The stored text: what the Continue button shows, plus the Rust save as base64 (and optional cast pins).
export function makeEnvelope({bytes, snap, goals, now, casts = []}) {
  const savedCasts = Array.isArray(casts)
    ? casts.slice(-6).filter(c => c && typeof c.power === 'string' && Number.isFinite(c.lat) && Number.isFinite(c.lon) && Number.isInteger(c.placeId))
      .map(({power, lat, lon, placeId}) => ({power, lat, lon, placeId}))
    : [];
  const env = {v: ENVELOPE_VERSION, at: now, mode: modeOf(goals), day: snap.day,
    played: goals ? goals.daysPlayed : snap.day, limit: goals ? goals.dayLimit : 0, data: toBase64(bytes)};
  if (savedCasts.length) env.casts = savedCasts;
  return JSON.stringify(env);
}

// {env} for a readable save, else {error: 'empty' | 'unreadable' | 'version'}.
export function parseEnvelope(text) {
  if (text == null || text === '') return {error: 'empty'};
  let env;
  try { env = JSON.parse(text); } catch (e) { return {error: 'unreadable'}; }
  if (!env || typeof env !== 'object' || typeof env.data !== 'string') return {error: 'unreadable'};
  if (env.v !== ENVELOPE_VERSION) return {error: 'version'};
  if (!['order', 'disorder', 'explore'].includes(env.mode) || !Number.isFinite(env.day)) return {error: 'unreadable'};
  return {env};
}

export function describe(env) {
  if (env.mode === 'order') return `Order · day ${env.played} of ${env.limit}`;
  if (env.mode === 'disorder') return `Disorder · day ${env.played}`;
  return `Free play · day ${env.day}`;
}

// Is there anything worth keeping? A brand-new world with no campaign is not.
export const worthSaving = (snap, goals) => !!goals || snap.day > 0 || snap.eventCount > 0;

// Autosave policy. `last` is {day, events, at} of the previous save (null before the first).
export function shouldSave({snap, goals, last, now, force = false}) {
  if (!worthSaving(snap, goals)) return false;
  if (goals && goals.outcome !== 'playing') return false; // a finished run has nothing to continue
  if (!goals && snap.statusLevel === 3) return false;      // so has a collapsed free-play world
  if (!last) return true;
  const moved = snap.day !== last.day || snap.eventCount !== last.events;
  if (!moved) return false;
  if (force) return true;
  return snap.day - last.day >= SAVE_EVERY_DAYS || (snap.eventCount !== last.events && now - last.at >= SAVE_EVERY_MS);
}

export const MESSAGES = {
  version: 'Your saved game is from an older version and cannot be loaded. Starting fresh.',
  unreadable: 'Your saved game is damaged and cannot be loaded. Starting fresh.',
  mismatch: 'Your saved game is from an older version and cannot be loaded. Starting fresh.',
  format: 'Your saved game is damaged and cannot be loaded. Starting fresh.',
};
