// Rules for the graphics bar (ADR 0049 item 6), kept free of Cesium and three.js so node tests can load them.

// The lit globe (day/night, city lights, clouds) draws the planet from far away; the Google photoreal tiles take
// over close in. Hysteresis keeps them from flickering at the edge.
export const TILES_ON_BELOW_M = 2.0e6, TILES_OFF_ABOVE_M = 2.6e6;
export function tilesShown(height, wasShown) {
  if (height < TILES_ON_BELOW_M) return true;
  if (height > TILES_OFF_ABOVE_M) return false;
  return wasShown;
}

// Street-view readiness latch. Cesium computes tilesLoaded while it renders, for the camera of that frame, so the
// flag is only trusted AFTER render (scene.postRender): the preRender step passes tilesLoaded false and can only keep or
// reset the latch, never set it from the previous view's flag. A reset (tiles switched off, or the camera jumped away
// from where the view was ready) happens before render, so the jump's first frame already shows the globe and haze.
// Once ready it stays ready until a reset, so streaming in more detail while panning never brings the globe back.
export const VIEW_START = Object.freeze({ready: false});
export const VIEW_READY = Object.freeze({ready: true});
// Has the view changed enough that the tiles loaded for the old one say nothing about it? A jump of more than
// max(250 m, 0.6 x height) from where the view last finished loading, or a turn of more than ~35 degrees. Small pans
// that only stream finer detail stay under it.
export const VIEW_TURN_DOT = Math.cos(35 * Math.PI / 180);
export function viewChanged({dist, height, dirDot = 1}) {
  return dist > Math.max(250, 0.6 * Math.max(0, height)) || dirDot < VIEW_TURN_DOT;
}

// still: the camera has not moved for the last two rendered frames. While it moves, Cesium (cullRequestsWhileMoving)
// may skip requesting the missing tiles, and tilesLoaded only counts requests in flight, so it reads true too early.
// Cesium's foveated loading also defers off-centre requests for foveatedTimeDelay after the camera stops, so
// globe-look only reports still once the camera has rested longer than that.
export function viewReadyStep(s, {tilesOn, tilesLoaded, moved, still = false}) {
  if (!tilesOn) return VIEW_START;
  if (s.ready && !moved) return s;
  return tilesLoaded && still ? VIEW_READY : VIEW_START;
}

// Clouds fade in as the camera climbs past the tiles, and are full from a whole-globe view.
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const cloudAlpha = height => 0.92 * smooth(TILES_OFF_ABOVE_M, 6e6, height);

// The sun's clock follows the sim: the real start time plus the days the sim has run (whole days keep the time of
// day, so the night side only moves with the seasons and never spins while the sim runs fast).
export const DAY_MS = 86400000;
export const simClockMs = (startMs, simDay) => startMs + Math.max(0, Math.floor(simDay || 0)) * DAY_MS;
// Where the globe opens (app.js), and the sun the sim starts under: today's UTC date at mid-afternoon local solar
// time for that longitude, so the side the camera faces is lit whatever the real hour is (the real clock left the
// opening view pitch black at night UTC). Solar time runs 1 h ahead of UTC per 15 degrees east.
export const OPENING_VIEW = Object.freeze({lon: -22, lat: 42, height: 11.5e6});
export const SIM_START_SOLAR_HOUR = 14.5;
export function simStartMs(nowMs, viewLonDeg) {
  const day = Math.floor(nowMs / DAY_MS) * DAY_MS;
  return day + Math.round((SIM_START_SOLAR_HOUR - viewLonDeg / 15) * 3600e3);
}

// Planets are tiny at Solar System scale (Jupiter is 1/180,000 of the view): each is drawn at least minPx CSS
// pixels in radius, so it reads as a lit disc, and at its true size once the camera is close.
export function shownRadius(r, dist, fovy, cssH, minPx) {
  const metresPerPx = 2 * dist * Math.tan(fovy / 2) / cssH;
  return Math.max(r, minPx * metresPerPx);
}

// Galactic longitude and latitude (radians) of a unit direction, given the frame's centre and north axes
// (unit vectors, plain {x, y, z}); the third axis is north x centre (l = 90 deg).
export function galactic(d, centre, n0) {
  const k = n0.x * centre.x + n0.y * centre.y + n0.z * centre.z; // make the pole exactly square to the centre
  let north = {x: n0.x - k * centre.x, y: n0.y - k * centre.y, z: n0.z - k * centre.z};
  const m = Math.hypot(north.x, north.y, north.z); north = {x: north.x / m, y: north.y / m, z: north.z / m};
  const y = {x: north.y * centre.z - north.z * centre.y, y: north.z * centre.x - north.x * centre.z, z: north.x * centre.y - north.y * centre.x};
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  return {l: Math.atan2(dot(d, y), dot(d, centre)), b: Math.asin(Math.max(-1, Math.min(1, dot(d, north))))};
}
// Texture coordinates of the sky panorama (an equirectangular galactic map, l = 0 in the middle and increasing to
// the left, south at the top of the image; three.js flips rows, so v = 1 is the image's top).
export function skyUv(l, b) {
  let u = 0.5 - l / (2 * Math.PI); u -= Math.floor(u);
  return {u, v: 0.5 - b / Math.PI};
}

// Equatorial unit vectors (J2000) of the galactic centre and the north galactic pole.
const unit = (raDeg, decDeg) => { const a = raDeg * Math.PI / 180, d = decDeg * Math.PI / 180; return {x: Math.cos(d) * Math.cos(a), y: Math.cos(d) * Math.sin(a), z: Math.sin(d)}; };
export const GAL_CENTRE_EQ = unit(266.405, -28.936), GAL_NORTH_EQ = unit(192.859, 27.128);

// Space labels: of labels closer than minPx on screen, only the most important one shows (lower prio first; ties
// keep list order). items: [{x, y, prio}] in CSS pixels; returns a Set of the indices to show. With box {w, h}, two
// labels also clash when their anchors are within w across and h up or down (labels are wide pills).
export function declutter(items, minPx, box = null) {
  const order = items.map((it, i) => i).sort((a, b) => (items[a].prio - items[b].prio) || a - b), kept = [];
  const clear = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) >= minPx && (!box || Math.abs(a.x - b.x) >= box.w || Math.abs(a.y - b.y) >= box.h);
  for (const i of order) if (kept.every(j => clear(items[i], items[j]))) kept.push(i);
  return new Set(kept);
}

// Space framing (graphics bar): each band of space scales has a showcase view that a ruler tap or zoom eases into.
// Planets ('ecl', from the Moon's orbit out to the Oort Cloud) are seen from 36 deg off the ecliptic normal (54 deg
// elevation) so orbits read rounder and inner/outer planets separate cleanly; the nearest stars ('stars') from the
// side that frames the most named neighbours; the galaxy ('gal') from 52 deg above its disc.
export const SHOWCASE = {ecl: {from: 10.6, to: 15.8, tilt: 36 * Math.PI / 180}, stars: {from: 15.8, to: 18.4}, gal: {from: 18.4, to: 23.5, tilt: 52 * Math.PI / 180}};
export function showcaseBand(L) {
  for (const [k, b] of Object.entries(SHOWCASE)) if (L >= b.from && L < b.to) return k;
  return null;
}
// The pose looking at a disc (unit normal n, unit in-plane axis e1) tilted by `tilt` about the disc's other in-plane
// axis e2 = n x e1, which is kept upright on screen: on a phone held upright the disc's long axis runs up the screen
// and its short axis (along e1, foreshortened) across it. Returns unit {dir, up} (dir from the camera to the centre).
export function discPose(n, e1, tilt) {
  const c = Math.cos(tilt), s = Math.sin(tilt);
  const dir = {x: -(n.x * c + e1.x * s), y: -(n.y * c + e1.y * s), z: -(n.z * c + e1.z * s)};
  const up = {x: n.y * e1.z - n.z * e1.y, y: n.z * e1.x - n.x * e1.z, z: n.x * e1.y - n.y * e1.x};
  return {dir, up};
}
// Ease a unit direction toward a target (k in 0..1 per frame); returns a unit vector. Opposite vectors jump straight.
export function easeDir(a, b, k) {
  if (a.x * b.x + a.y * b.y + a.z * b.z < -0.95) return {...b};
  const x = a.x + (b.x - a.x) * k, y = a.y + (b.y - a.y) * k, z = a.z + (b.z - a.z) * k, m = Math.hypot(x, y, z) || 1;
  return {x: x / m, y: y / m, z: z / m};
}

// Named neighbours (RA, Dec in degrees, J2000; distance in light-years; colour by spectral type).
export const NAMED_STARS = [
  ['Alpha Centauri', 219.90, -60.83, 4.37, 0xfff1dc], ["Barnard's Star", 269.45, 4.69, 5.96, 0xffa36b],
  ['Wolf 359', 164.12, 7.01, 7.86, 0xff9a62], ['Sirius', 101.29, -16.72, 8.6, 0xcfdcff],
  ['Epsilon Eridani', 53.23, -9.46, 10.5, 0xffcf9e], ['Procyon', 114.83, 5.22, 11.46, 0xf6f8ff],
  ['Tau Ceti', 26.02, -15.94, 11.9, 0xfff1dc], ['Altair', 297.70, 8.87, 16.7, 0xf6f8ff],
  ['Vega', 279.23, 38.78, 25.0, 0xcfdcff], ['Arcturus', 213.92, 19.18, 36.7, 0xffcf9e],
];
export const equatorialUnit = (raDeg, decDeg) => { const a = raDeg * Math.PI / 180, d = decDeg * Math.PI / 180; return {x: Math.cos(d) * Math.cos(a), y: Math.cos(d) * Math.sin(a), z: Math.sin(d)}; };
