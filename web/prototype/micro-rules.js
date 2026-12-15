// Micro scales (issue #227, ADR 0046): the pure parts of the person / cell / virus zoom, kept
// free of Cesium and three.js so Node tests can run them. micro.js draws; this file decides.

import {PATHOGEN_INFO, nounFor} from './pathogen-rules.js';
export const AU = 1.495978707e11, LY = 9.4607e15;
// Person mode: the Cesium camera orbits one resident at this range (metres). Zooming in past
// ENTER dives into the micro view; leaving it comes back at BACK; past MAX the follow ends.
export const PERSON_RANGE = {enter: 2.2, back: 3.2, start: 5, max: 60};
export const MICRO_MIN_L = -7.2;     // log10 of the narrowest view, metres (60 nm across)
export const PERSON_MAX_L = 1.2;     // a ruler stop below this needs a person to look at
// Micro view units are micrometres (the Rust micro sim's); 1 m = 1e6 units.
export const UM = 1e-6;
export const CELL_R_UM = 10, VIRION_R_UM = 0.06, ANTIBODY_UM = 0.015;
export const MIN_VIRION_PX = 6, MIN_ANTIBODY_PX = 4;

// Plain-words width for the readout, from galaxies down to viruses.
export function fmtWidth(m) {
  if (m < 1e-6) return `${Math.round(m * 1e9)} nm across`;
  if (m < 1e-3) { const um = m * 1e6; return `${um < 10 ? um.toFixed(1) : Math.round(um)} µm across`; }
  if (m < 1e-2) return `${(m * 1e3).toFixed(1)} mm across`;
  if (m < 1) { const cm = m * 100; return `${cm < 10 ? cm.toFixed(1) : Math.round(cm)} cm across`; }
  if (m < 1000) return `${m < 10 ? m.toFixed(1) : Math.round(m)} m across`;
  if (m < 1e9) { const km = m / 1000; return `${km < 10 ? km.toFixed(1) : Math.round(km).toLocaleString()} km across`; }
  if (m < 0.05 * LY) { const au = m / AU; return `${au < 10 ? au.toFixed(2) : Math.round(au).toLocaleString()} AU across`; }
  const ly = m / LY;
  if (ly < 1e3) return `${ly < 10 ? ly.toFixed(1) : Math.round(ly)} light-years across`;
  if (ly < 1e6) return `${(ly / 1e3).toFixed(ly < 1e4 ? 1 : 0)} thousand light-years across`;
  if (ly < 1e9) return `${(ly / 1e6).toFixed(ly < 1e7 ? 1 : 0)} million light-years across`;
  return `${(ly / 1e9).toFixed(1)} billion light-years across`;
}

// Visible width (metres) at `range` for a horizontal field of view `hfov` (radians), and back.
export const LForRange = (range, hfov) => Math.log10(2 * range * Math.tan(hfov / 2));
export const rangeForL = (L, hfov) => 10 ** L / (2 * Math.tan(hfov / 2));

// The resident to look at: the one already selected if on screen, else the one nearest the
// middle of the screen (`onScreen`: [{id, x, y}] as streets.onScreen() gives). -1 when nobody.
export function pickResident(onScreen, width, height, selected = -1) {
  if (selected >= 0 && onScreen.some(p => p.id === selected)) return selected;
  let best = -1, bd = Infinity;
  for (const p of onScreen) { const d = (p.x - width / 2) ** 2 + (p.y - height / 2) ** 2; if (d < bd) { bd = d; best = p.id; } }
  return best;
}

// World size (same units as `dist`) that covers `px` CSS pixels at distance `dist`.
export const worldPerPx = (dist, fovy, cssH) => 2 * dist * Math.tan(fovy / 2) / cssH;
export const shownSize = (real, px, dist, fovy, cssH) => Math.max(real, px * worldPerPx(dist, fovy, cssH));

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export {smooth};
// How far the zoom centre has moved from the cell's centre to the focus virion (0..1).
export const focusBlend = L => smooth(-5.3, -6.3, L);
// Layer opacities by zoom: the skin surface, the tissue of cells, the far tissue backdrop.
export const layers = L => ({skin: 1 - smooth(-1.6, -2.6, L), tissue: smooth(-1.4, -2.4, L), cells: smooth(-2.2, -3.0, L)});

// The street's health code (0 well, 1 sick, 2 dead) as the micro view's palette; the pathogen
// (ADR 0048) sets the particles' colours.
export function palette(health, pathogen = 'virus') {
  const p = PATHOGEN_INFO[pathogen] ?? PATHOGEN_INFO.virus;
  if (health === 2) return {bg: 0x2a2c30, skin: 0x8c8f94, cell: 0x9a9da3, focus: 0xb0b3b8, virion: 0x8d939c, bound: 0x8d939c, antibody: 0x9aa0a8};
  if (health === 1) return {bg: 0x3a1418, skin: 0xd9a58f, cell: 0xe0868c, focus: 0x9fd8a6, virion: p.free, bound: p.sickBound, antibody: 0x5be3a0};
  return {bg: 0x3b1a20, skin: 0xe8b8a0, cell: 0xf09aa0, focus: 0xf6b2b8, virion: p.free, bound: p.bound, antibody: 0x5be3a0};
}

// One line under the resident's card while the micro view shows: counts from the Rust sim.
export function infoLine(s) {
  if (!s) return '';
  const n = s.live, noun = nounFor(s.pathogen ?? 'virus', n), v = `${n} ${noun}`;
  if (s.health === 2) return `${v}, still: this person has died`;
  if (s.aidDays > 0) return `Aid: ${s.antibodyCount} antibodies hunting · ${v} left · ${s.neutralisedTotal} neutralised`;
  if (s.health === 1) return `${v} · ${s.bound} inside the cell · sick`;
  return `${v} drifting by · healthy cell`;
}

// ---- the followed person's 3D figure (person-figure.js draws it) ----
// Body proportions (metres) for a 1.7 m adult; joints in the body frame: x right, y forward, z up.
export const BODY = {hip: 0.88, shoulder: 1.42, head: 1.58, thigh: 0.44, shin: 0.42, upperArm: 0.3, forearm: 0.27, hipW: 0.1, shoulderW: 0.19};
// Walk cycle angles (radians) from the stride phase (radians) and walking speed (m/s): legs and
// arms swing opposite, knees and elbows bend; standing still is a straight idle pose. A sick person
// walks hunched and slow; the dead lie still (the caller lays the body flat).
export function walkPose(phase, speed, health) {
  const k = health === 2 ? 0 : Math.min(1, speed / 1.2), s = Math.sin(phase);
  const amp = (health === 1 ? 0.35 : 0.5) * k;
  return {
    legL: amp * s, legR: -amp * s,
    kneeL: k * 0.6 * Math.max(0, -Math.cos(phase)), kneeR: k * 0.6 * Math.max(0, Math.cos(phase)),
    armL: -amp * 0.8 * s, armR: amp * 0.8 * s, elbow: 0.25 + 0.2 * k,
    lean: health === 1 ? 0.22 : 0.04 * k, bob: 0.025 * k * Math.abs(Math.cos(phase)),
  };
}
// A stride advances the phase by 2π every 1.4 m walked.
export const STRIDE_M = 1.4;
// Colours by resident id (shirt, trousers, skin), in look B's (Arcade) bold palette: the HUD's
// blue, red, yellow, purple, teal and pink shirts over navy trousers. Status reads at a glance, as
// the street icons did: the sick wear sick green and look green, people fleeing wear warning
// orange, the dead are grey.
export const ARCADE = {navy: 0x0a0f22, sick: 0x3fdc6a, fleeing: 0xff8a1f, dead: 0x8d939c};
export const SICK_BY_PATHOGEN = {virus: 0x3fdc6a, bacterium: 0xe8f25a, fungus: 0xc08cff, prion: 0x5fe0ff};
export const sickColourFor = (pathogen = 'virus') => SICK_BY_PATHOGEN[pathogen] ?? ARCADE.sick;
const SHIRTS = [0x2f6fe0, 0xd93a3a, 0xffd23f, 0x8a4fd8, 0x1fb5c4, 0xff5a8a, 0xeef3fb, 0x5a6fd0];
const TROUSERS = [0x1d2547, 0x151b31, 0x3a2a1c, 0x2e3b6b];
const SKINS = [0xf1c7a8, 0xd9a07a, 0xa86b45, 0x6e4329, 0xe8b48f];
const mix = (a, b, t) => [16, 8, 0].reduce((c, sh) => c | Math.round(((a >> sh) & 255) * (1 - t) + ((b >> sh) & 255) * t) << sh, 0);
// A resident's starting shirt (an index into SHIRTS): an integer hash of their id, so the colours
// are well mixed (with `id % 8` every eighth resident wore the same blue).
export function shirtOf(id) {
  let h = (id + 0x9e37) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) % SHIRTS.length;
}
// Residents standing this close wear different shirts.
export const NEIGHBOUR_M = 4;
// Gives everyone in `people` ([{id, p: {x, y, z}}], nearest the camera first) a shirt no one
// within `near` metres before them wears, kept in `shirts` (Map id -> index) so it stays put: the
// nearer resident keeps theirs and the further one changes. Returns `shirts`.
export function mixShirts(people, shirts = new Map(), near = NEIGHBOUR_M) {
  const n2 = near * near, d2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
  for (let i = 0; i < people.length; i++) {
    const me = people[i], taken = new Set();
    for (let j = 0; j < i; j++) if (d2(me.p, people[j].p) < n2) taken.add(shirts.get(people[j].id));
    let s = shirts.get(me.id) ?? shirtOf(me.id);
    if (taken.has(s)) for (let k = 1; k < SHIRTS.length; k++) { const t = (s + k * 3) % SHIRTS.length; if (!taken.has(t)) { s = t; break; } }
    shirts.set(me.id, s);
  }
  return shirts;
}

export function figureColours(id, health, fleeing = false, shirt = shirtOf(id), pathogen = 'virus') {
  let c = {shirt: SHIRTS[shirt % SHIRTS.length], trousers: TROUSERS[(id >> 3) % TROUSERS.length], skin: SKINS[(id * 7) % SKINS.length], hair: 0x2a1d16};
  if (health === 1) { const sc = sickColourFor(pathogen); c = {...c, shirt: sc, skin: mix(c.skin, sc, 0.38)}; }
  if (fleeing && health !== 2) c = {...c, shirt: ARCADE.fleeing};
  if (health === 2) c = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, mix(v, 0x8c8f94, 0.85)]));
  return c;
}

// ---- nearby residents as figures too (the crowd) ----
// Residents near the camera are drawn as 3D figures like the followed person: the nearest few as
// full figures, the next ring as simple ones (head, body, two legs), everyone further as the
// street's flat icon. Budgets keep a phone's frame cheap: draw calls grow with each figure's parts.
export const CROWD = {fullM: 45, simpleM: 140, keep: 0.85};
export const crowdBudget = phone => phone ? {full: 8, simple: 16} : {full: 16, simple: 32};
// Which residents get which figure. `cands`: [{id, dist}] for residents on the street (not the
// followed one); `prev`: Map id -> 'full' | 'simple' from last frame. A resident keeps its tier a
// little longer (its distance counts as `keep` times itself) so nobody flickers at the edge.
export function figureTiers(cands, budget, prev = new Map(), limits = CROWD) {
  const out = new Map();
  const ranked = cands.map(c => ({id: c.id, dist: c.dist, d: c.dist * (prev.has(c.id) ? limits.keep : 1)})).sort((a, b) => a.d - b.d);
  let full = 0, simple = 0;
  for (const c of ranked) {
    if (c.d < limits.fullM && full < budget.full) { out.set(c.id, 'full'); full++; }
    else if (c.d < limits.simpleM && simple < budget.simple) { out.set(c.id, 'simple'); simple++; }
    else if (c.d >= limits.simpleM) break;
  }
  return out;
}
