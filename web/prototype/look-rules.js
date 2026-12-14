// Rules for the graphics bar (ADR 0049 item 6), kept free of Cesium and three.js so node tests can load them.

// The lit globe (day/night, city lights, clouds) draws the planet from far away; the Google photoreal tiles take
// over close in. Hysteresis keeps them from flickering at the edge.
export const TILES_ON_BELOW_M = 2.0e6, TILES_OFF_ABOVE_M = 2.6e6;
export function tilesShown(height, wasShown) {
  if (height < TILES_ON_BELOW_M) return true;
  if (height > TILES_OFF_ABOVE_M) return false;
  return wasShown;
}

// Clouds fade in as the camera climbs past the tiles, and are full from a whole-globe view.
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const cloudAlpha = height => 0.92 * smooth(TILES_OFF_ABOVE_M, 6e6, height);

// The sun's clock follows the sim: the real start time plus the days the sim has run (whole days keep the time of
// day, so the night side only moves with the seasons and never spins while the sim runs fast).
export const DAY_MS = 86400000;
export const simClockMs = (startMs, simDay) => startMs + Math.max(0, Math.floor(simDay || 0)) * DAY_MS;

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
// keep list order). items: [{x, y, prio}] in CSS pixels; returns a Set of the indices to show.
export function declutter(items, minPx) {
  const order = items.map((it, i) => i).sort((a, b) => (items[a].prio - items[b].prio) || a - b), kept = [];
  for (const i of order) if (kept.every(j => Math.hypot(items[i].x - items[j].x, items[i].y - items[j].y) >= minPx)) kept.push(i);
  return new Set(kept);
}
