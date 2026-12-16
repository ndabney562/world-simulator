// Every cast reacts (ADR 0049, item 2): the pure rules behind fx.js and sfx.js, kept free of
// Cesium, three.js and the DOM so node tests can check them. Presentation only (ADR 0008).

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// What a cast looks and sounds like: the power, and for a disaster the kind the planet sim picked.
const DISASTER_KINDS = {Earthquake: 'quake', Hurricane: 'storm', Wildfire: 'fire', Flood: 'flood'};
export function effectKind(power, disaster = '') {
  if (power === 'outbreak') return 'outbreak';
  if (power === 'aid') return 'aid';
  return DISASTER_KINDS[disaster] || 'quake';
}

// One recipe per kind. Sizes are in units of the effect size S (effectSizeM), times in seconds.
//   rings: shockwaves on the ground; burst: particles thrown out; column: smoke, steam or mist rising;
//   mark: the scar left on the ground for `days` game days (null: none); shake 0..1; hitStopMs 60..120.
export const RECIPES = {
  quake: {label: 'Earthquake', flash: '#ffe3b0', rings: {n: 3, color: '#ffc861', gap: 0.28, reach: 1.5, dur: 1.9},
    burst: {n: 26, tex: 'shard', colors: ['#8a6a48', '#b8946a', '#5e4630'], speed: 0.9, up: 0.9, gravity: 1.8, size: 0.07, dur: 1.8},
    column: {n: 12, color: '#a07a4e', rise: 0.55, size: [0.25, 0.75], dur: 4.5},
    mark: {color: '#3d2a18', alpha: 0.5, days: 45}, shake: 1, hitStopMs: 120},
  storm: {label: 'Hurricane', flash: '#dff3ff', rings: {n: 3, color: '#bfe6ff', gap: 0.22, reach: 1.7, dur: 2.2},
    burst: {n: 28, tex: 'soft', colors: ['#e8f6ff', '#9ccbec', '#6f9fc4'], speed: 1.2, up: 0.35, gravity: 0.2, size: 0.06, dur: 2.0, swirl: 2.4},
    column: {n: 12, color: '#8c9aa8', rise: 0.5, size: [0.35, 0.9], dur: 5},
    mark: {color: '#3a5b78', alpha: 0.45, days: 30}, shake: 0.75, hitStopMs: 90},
  fire: {label: 'Wildfire', flash: '#fff1b8', rings: {n: 2, color: '#ffb347', gap: 0.25, reach: 1.3, dur: 1.6},
    burst: {n: 30, tex: 'soft', colors: ['#fff3a0', '#ffb02e', '#ff5a1f', '#c4250f'], speed: 0.8, up: 1.4, gravity: -0.15, size: 0.11, dur: 1.6},
    column: {n: 14, color: '#2b2622', rise: 0.7, size: [0.25, 0.95], dur: 5.5},
    mark: {color: '#120c08', alpha: 0.6, days: 60}, shake: 0.85, hitStopMs: 110},
  flood: {label: 'Flood', flash: '#e3f6ff', rings: {n: 3, color: '#6ec8ff', gap: 0.3, reach: 1.4, dur: 2.0},
    burst: {n: 28, tex: 'soft', colors: ['#e8fbff', '#7fd3ff', '#2f8fe0'], speed: 0.7, up: 1.6, gravity: 2.6, size: 0.06, dur: 1.7},
    column: {n: 8, color: '#e6f2f8', rise: 0.45, size: [0.2, 0.6], dur: 3.5},
    mark: {color: '#1f6fc9', alpha: 0.5, days: 40}, shake: 0.55, hitStopMs: 80},
  outbreak: {label: 'Outbreak', flash: '#d8ffb0', rings: {n: 2, color: '#8dff5a', gap: 0.35, reach: 1.2, dur: 1.8},
    burst: {n: 26, tex: 'spore', colors: ['#c8ff7a', '#7ee03c', '#3f9a1e'], speed: 0.65, up: 0.8, gravity: 0.25, size: 0.07, dur: 2.0},
    column: {n: 9, color: '#7fbf4a', rise: 0.35, size: [0.3, 0.8], dur: 4},
    mark: {color: '#5fd12a', alpha: 0.35, days: 30}, shake: 0.4, hitStopMs: 70},
  aid: {label: 'Aid', flash: '#ffffff', rings: {n: 2, color: '#7dffc4', gap: 0.3, reach: 1.1, dur: 1.6},
    burst: {n: 22, tex: 'spark', colors: ['#ffffff', '#b8ffe0', '#ffe98a'], speed: 0.35, up: 1.3, gravity: -0.3, size: 0.05, dur: 2.2},
    column: null, mark: null, shake: 0, hitStopMs: 60},
  volcano: {label: 'Volcano', flash: '#ffcf70', rings: {n: 3, color: '#ff6a1f', gap: 0.22, reach: 1.55, dur: 1.9},
    burst: {n: 36, tex: 'soft', colors: ['#fff3a0', '#ff8c1a', '#e62e00', '#5c0e06'], speed: 1.1, up: 2.0, gravity: 1.9, size: 0.12, dur: 2.1},
    column: {n: 16, color: '#241e1c', rise: 0.95, size: [0.3, 1.15], dur: 6.0},
    mark: {color: '#2b0d06', alpha: 0.65, days: 75}, shake: 1.0, hitStopMs: 120},
  tsunami: {label: 'Tsunami', flash: '#d8f8ff', rings: {n: 4, color: '#38bdf8', gap: 0.24, reach: 1.9, dur: 2.3},
    burst: {n: 32, tex: 'soft', colors: ['#f0fbff', '#7dd3fc', '#0284c7'], speed: 1.15, up: 1.5, gravity: 2.2, size: 0.08, dur: 1.9},
    column: {n: 10, color: '#d8eef8', rise: 0.5, size: [0.25, 0.75], dur: 3.8},
    mark: {color: '#0369a1', alpha: 0.52, days: 45}, shake: 0.72, hitStopMs: 95},
  lightning: {label: 'Lightning', flash: '#e0f7ff', rings: {n: 2, color: '#67e8f9', gap: 0.16, reach: 1.25, dur: 1.2},
    burst: {n: 26, tex: 'spark', colors: ['#ffffff', '#bae6fd', '#38bdf8', '#fde047'], speed: 1.35, up: 1.2, gravity: 1.4, size: 0.06, dur: 1.1},
    column: {n: 6, color: '#64748b', rise: 0.4, size: [0.15, 0.45], dur: 2.6},
    mark: {color: '#0f172a', alpha: 0.55, days: 25}, shake: 0.8, hitStopMs: 95},
  quarantine: {label: 'Quarantine', flash: '#fef08a', rings: {n: 3, color: '#f59e0b', gap: 0.28, reach: 1.35, dur: 2.2},
    burst: {n: 16, tex: 'spark', colors: ['#fef08a', '#f59e0b', '#fb923c'], speed: 0.45, up: 0.7, gravity: -0.1, size: 0.05, dur: 1.8},
    column: null, mark: {color: '#d97706', alpha: 0.34, days: 35}, shake: 0.15, hitStopMs: 60},
};

// Caps: effects are pooled, a phone gets about half.
export function budget(phone) {
  return phone
    ? {billboards: 150, effects: 3, particleScale: 0.5, sparks: 3, glows: 24, marks: 6, floats: 4, panicMarks: 6}
    : {billboards: 360, effects: 6, particleScale: 1, sparks: 6, glows: 64, marks: 12, floats: 6, panicMarks: 12};
}
// Particles of one part of a recipe under a budget (never fewer than 3, so a phone still sees a burst).
export const particleCount = (n, scale) => n ? Math.max(3, Math.round(n * scale)) : 0;

// The effect size S in metres follows the camera height, so a cast fills about the same part of the
// screen at street level and from orbit; capped so from far out it stays a regional blast.
export const EFFECT_MIN_M = 120, EFFECT_MAX_M = 6e5;
export const effectSizeM = h => clamp(h * 0.35, EFFECT_MIN_M, EFFECT_MAX_M);

// A ground circle seen in perspective is an ellipse. Given the screen vectors (y down) of its east and
// north radii, return the ellipse's full width and height and its rotation for a Cesium billboard
// (radians, counter-clockwise on screen).
export function ellipseFromConjugate(ax, ay, bx, by) {
  // M = [[ax, bx], [ay, by]] maps the unit circle onto the ellipse; its singular values are the semi-axes.
  const e = (ax + by) / 2, f = (ax - by) / 2, g = (ay + bx) / 2, h = (ay - bx) / 2;
  const q = Math.hypot(e, h), r = Math.hypot(f, g);
  const s1 = q + r, s2 = Math.abs(q - r);
  const a1 = Math.atan2(g, f), a2 = Math.atan2(h, e);
  const theta = (a2 + a1) / 2; // direction of the major axis in y-down screen space
  return {w: 2 * s1, h: 2 * s2, rot: -theta};
}

// Pixel size of something `meters` across at `dist` metres, clamped so it neither vanishes nor floods.
export function pxSize(meters, dist, fovy, cssH, min = 2, max = 4000) {
  return clamp(meters / (2 * Math.max(1, dist) * Math.tan(fovy / 2)) * cssH, min, max);
}

// Ease-out ring: radius 0 -> reach over dur seconds, alpha fading after the first fifth.
export function ringAt(t, dur, reach) {
  if (t < 0 || t > dur) return null;
  const u = t / dur, r = reach * (1 - (1 - u) ** 3);
  return {r, alpha: u < 0.2 ? 1 : 1 - (u - 0.2) / 0.8};
}

// Camera shake: strongest at the impact, weaker the further the impact is from the point the camera looks at
// (measured in effect sizes), decaying over `dur` seconds. Returns small angles in radians.
export const SHAKE_MAX_RAD = 0.012;
export function shakeAmp(strength, distM, sizeM) {
  if (!strength) return 0;
  const k = distM / Math.max(1, 3 * sizeM);
  return SHAKE_MAX_RAD * strength / (1 + k * k);
}
export function shakeOffset(amp, t, dur = 0.55) {
  if (!amp || t < 0 || t > dur) return {yaw: 0, pitch: 0};
  const decay = (1 - t / dur) ** 2;
  return {yaw: amp * decay * Math.sin(t * 71 + 1.3), pitch: amp * decay * Math.sin(t * 53 + 0.4) * 0.8};
}
export const hitStopMs = kind => clamp(RECIPES[kind]?.hitStopMs ?? 80, 60, 120);

// A lasting mark fades in steps (Cesium rebuilds ground geometry on a change, so few changes) and goes
// after its days. Returns the alpha for days since the cast, or 0 once gone.
export const MARK_STEPS = 4;
export function markAlpha(daysSince, lifeDays, base) {
  if (daysSince >= lifeDays) return 0;
  const left = 1 - Math.max(0, daysSince) / lifeDays;
  return base * Math.ceil(left * MARK_STEPS) / MARK_STEPS;
}

// Floating numbers when the world's counts jump: "+12,400 infected", "-3,100 lives".
const num = n => Math.round(n).toLocaleString('en-US');
export function jumpLabels(prev, next, {minAbs = 500, minShare = 0.02} = {}) {
  if (!prev || !next) return [];
  const out = [];
  const dI = next.infected - prev.infected, dD = next.dead - prev.dead;
  if (dI >= Math.max(minAbs, prev.infected * minShare)) out.push({key: 'infected', delta: dI, text: `+${num(dI)} infected`});
  if (dD >= Math.max(minAbs, prev.dead * minShare)) out.push({key: 'dead', delta: dD, text: `−${num(dD)} lives`});
  // Deaths also leave the infected count, so only the drop beyond the new deaths is cured.
  const cured = -dI - Math.max(0, dD);
  if (cured >= Math.max(minAbs, prev.infected * 0.1)) out.push({key: 'cured', delta: cured, text: `${num(cured)} cured`});
  return out;
}
// The place whose count moved most between two snapshots (where a floating number goes), or null.
export function biggestMover(prevCities, cities, key) {
  const before = new Map((prevCities || []).map(c => [c.id, c[key]]));
  let best = null, bd = 0;
  for (const c of cities || []) { const d = Math.abs(c[key] - (before.get(c.id) ?? 0)); if (d > bd) { bd = d; best = c; } }
  return best;
}

// Places the outbreak reached since the last snapshot, each with where it most likely came from: an
// infected place with a carrying route to it, else the nearest infected place. `skip` holds ids just cast on.
export function newlyReached(prevCities, cities, corridors = [], skip = new Set()) {
  if (!prevCities) return [];
  const was = new Map(prevCities.map(c => [c.id, c.infected > 0]));
  const sick = cities.filter(c => c.infected > 0 && was.get(c.id));
  const out = [];
  for (const c of cities) {
    if (!(c.infected > 0) || was.get(c.id) || skip.has(c.id) || !was.has(c.id)) continue;
    let from = null;
    for (const k of corridors) {
      const other = k.to === c.id ? k.from : k.from === c.id ? k.to : null;
      if (other !== null && sick.some(s => s.id === other) && (k.carrying || from === null)) { from = other; if (k.carrying) break; }
    }
    if (from === null && sick.length) from = sick.reduce((b, s) => (dist2(s, c) < dist2(b, c) ? s : b)).id;
    out.push({to: c.id, from});
  }
  return out;
}
const dist2 = (a, b) => (a.lat - b.lat) ** 2 + ((a.lon - b.lon) * Math.cos(a.lat * Math.PI / 180)) ** 2;

// What glows on the globe: infected places (red, by share sick), places on fire or under a disaster
// (orange), and the next places to fall (yellow: an uninfected end of a carrying route). Capped, worst first.
export function glowList(cities, corridors = [], cap = 64) {
  const out = [], byId = new Map(cities.map(c => [c.id, c]));
  for (const c of cities) {
    if (c.disasterDays > 0) out.push({id: c.id, kind: c.disaster === 'Wildfire' ? 'fire' : 'disaster', weight: 2 + c.disasterDays / 10});
    else if (c.infected > 0) out.push({id: c.id, kind: 'sick', weight: 1 + Math.sqrt(Math.min(1, c.infected / Math.max(1, c.population)))});
  }
  const next = new Set();
  for (const k of corridors) {
    if (!k.carrying) continue;
    for (const [a, b] of [[k.from, k.to], [k.to, k.from]]) {
      const src = byId.get(a), dst = byId.get(b);
      if (src?.infected > 0 && dst && !(dst.infected > 0) && !(dst.immuneDays > 0) && !next.has(b)) { next.add(b); out.push({id: b, kind: 'next', weight: 0.5}); }
    }
  }
  return out.sort((x, y) => y.weight - x.weight || x.id - y.id).slice(0, cap);
}

// Whole-Earth packed snapshot helpers (ADR 0050: PLACE_STRIDE = 6 -> [pop, infected, dead, disasterDays, flags, pathogen]).
const PLACE_STRIDE = 6, FLAG_IMMUNE = 8;
export function biggestMoverPlace(prevData, nextData, placeCount, key) {
  if (!prevData || !nextData || !placeCount) return null;
  const off = key === 'dead' ? 2 : 1;
  let best = null, bd = 0;
  for (let i = 0; i < placeCount; i++) {
    const o = i * PLACE_STRIDE, d = Math.abs(nextData[o + off] - prevData[o + off]);
    if (d > bd) { bd = d; best = i + 1; }
  }
  return best;
}

export function newlyReachedPlaces(prevData, nextData, placeCount, table, flights = [], skip = new Set()) {
  if (!prevData || !nextData || !placeCount) return [];
  const newly = [], prevSick = [];
  for (let i = 0; i < placeCount; i++) {
    const o = i * PLACE_STRIDE, id = i + 1;
    const was = prevData[o + 1] > 0, now = nextData[o + 1] > 0;
    if (was) prevSick.push(i);
    else if (now && !skip.has(id)) newly.push(i);
  }
  if (!newly.length) return [];
  const flightFrom = new Map();
  for (const f of flights || []) {
    if (f.from >= 1 && f.from <= placeCount && prevData[(f.from - 1) * PLACE_STRIDE + 1] > 0) flightFrom.set(f.to, f.from);
  }
  const out = [];
  for (const idx of newly) {
    const id = idx + 1;
    let from = flightFrom.get(id) ?? null;
    if (from === null && prevSick.length && table) {
      const la = table.lat[idx], lo = table.lon[idx], cl = Math.cos(la * Math.PI / 180);
      let best = -1, bd = Infinity;
      const step = prevSick.length > 160 ? Math.ceil(prevSick.length / 160) : 1;
      for (let j = 0; j < prevSick.length; j += step) {
        const s = prevSick[j], d = (table.lat[s] - la) ** 2 + ((table.lon[s] - lo) * cl) ** 2;
        if (d < bd) { bd = d; best = s; }
      }
      if (best >= 0) from = best + 1;
    }
    out.push({to: id, from});
  }
  return out;
}

export function glowListPlaces(data, placeCount, flights = [], cap = 64) {
  if (!data || !placeCount) return [];
  const out = [];
  for (let i = 0; i < placeCount; i++) {
    const o = i * PLACE_STRIDE, pop = data[o], inf = data[o + 1], dd = data[o + 3], flags = data[o + 4];
    if (dd > 0) out.push({id: i + 1, kind: (flags & 7) === 3 ? 'fire' : 'disaster', weight: 2 + dd / 10});
    else if (inf > 0) out.push({id: i + 1, kind: 'sick', weight: 1 + Math.sqrt(Math.min(1, inf / Math.max(1, pop)))});
  }
  const next = new Set();
  for (const f of flights || []) {
    if (!(f.from >= 1 && f.from <= placeCount && f.to >= 1 && f.to <= placeCount)) continue;
    const so = (f.from - 1) * PLACE_STRIDE, to = (f.to - 1) * PLACE_STRIDE;
    if (data[so + 1] > 0 && !(data[to + 1] > 0) && (data[to + 4] & FLAG_IMMUNE) === 0 && !next.has(f.to)) {
      next.add(f.to); out.push({id: f.to, kind: 'next', weight: 0.5});
    }
  }
  return out.sort((x, y) => y.weight - x.weight || x.id - y.id).slice(0, cap);
}

// The tension drone: almost silent while the world is stable, louder, higher and brighter toward collapse.
export function droneParams(level, started) {
  const l = clamp(level | 0, 0, 3);
  return {gain: started ? [0.012, 0.03, 0.05, 0.075][l] : 0, freq: [55, 58.27, 61.74, 65.41][l], cutoff: [260, 420, 700, 1100][l], wobble: [0.1, 0.25, 0.5, 0.9][l]};
}

// Street panic: residents near the impact are pushed away from it (on top of the street sim's own
// fleeing), quickly at first, held, then eased back. Returns metres for one resident.
export const PANIC = {radiusM: 420, pushM: 32, rush: 2.2, hold: 7, back: 6};
export function panicPush(distM, t) {
  if (t < 0 || distM >= PANIC.radiusM) return 0;
  const near = Math.sqrt(1 - distM / PANIC.radiusM);
  let e;
  if (t < PANIC.rush) e = 1 - (1 - t / PANIC.rush) ** 2;
  else if (t < PANIC.rush + PANIC.hold) e = 1;
  else e = Math.max(0, 1 - (t - PANIC.rush - PANIC.hold) / PANIC.back);
  return PANIC.pushM * near * e;
}
export const panicDone = t => t >= PANIC.rush + PANIC.hold + PANIC.back;
