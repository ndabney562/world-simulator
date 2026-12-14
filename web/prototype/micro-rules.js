// Micro scales (issue #227, ADR 0046): the pure parts of the person / cell / virus zoom, kept
// free of Cesium and three.js so Node tests can run them. micro.js draws; this file decides.

export const AU = 1.495978707e11, LY = 9.4607e15;
// Person mode: the Cesium camera orbits one resident at this range (metres). Zooming in past
// ENTER dives into the micro view; leaving it comes back at BACK; past MAX the follow ends.
export const PERSON_RANGE = {enter: 2.2, back: 3.2, start: 5, max: 60};
export const MICRO_MIN_L = -7.2;     // log10 of the narrowest view, metres (60 nm across)
export const PERSON_MAX_L = 1.2;     // a ruler stop below this needs a person to look at
// Micro view units are micrometres (the Rust micro sim's); 1 m = 1e6 units.
export const UM = 1e-6;
export const CELL_R_UM = 10, VIRION_R_UM = 0.06, ANTIBODY_UM = 0.015;
export const MIN_VIRION_PX = 4, MIN_ANTIBODY_PX = 3;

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

// The street's health code (0 well, 1 sick, 2 dead) as the micro view's palette.
export function palette(health) {
  if (health === 2) return {bg: 0x2a2c30, skin: 0x8c8f94, cell: 0x9a9da3, focus: 0xb0b3b8, virion: 0x8d939c, bound: 0x8d939c, antibody: 0x9aa0a8};
  if (health === 1) return {bg: 0x3a1418, skin: 0xd9a58f, cell: 0xe0868c, focus: 0x9fd8a6, virion: 0xff4a3d, bound: 0x3fdc6a, antibody: 0x5be3a0};
  return {bg: 0x3b1a20, skin: 0xe8b8a0, cell: 0xf09aa0, focus: 0xf6b2b8, virion: 0xff6a4d, bound: 0xff6a4d, antibody: 0x5be3a0};
}

// One line under the resident's card while the micro view shows: counts from the Rust sim.
export function infoLine(s) {
  if (!s) return '';
  const n = s.live, v = `${n} ${n === 1 ? 'virion' : 'virions'}`;
  if (s.health === 2) return `${v}, still: this person has died`;
  if (s.aidDays > 0) return `Aid: ${s.antibodyCount} antibodies hunting · ${v} left · ${s.neutralisedTotal} neutralised`;
  if (s.health === 1) return `${v} · ${s.bound} inside the cell · sick`;
  return `${v} drifting by · healthy cell`;
}
