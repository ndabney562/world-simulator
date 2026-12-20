// Living streets (issue #221): the pure parts of the street layer, kept free of Cesium so Node
// tests can run them. streets.js draws; this file decides what and where.

// Street areas, one per planet city (ids follow PlanetSimulation's city order). Mirrors CITIES in
// scripts/build_street_graph.py; tests/web/streets-rules.test.cjs checks the two agree.
export const AREAS = [
  {id: 1, name: 'Bay Ridge, New York', lat: 40.6335, lon: -74.0255},
  {id: 2, name: 'Shibuya, Tokyo', lat: 35.6595, lon: 139.7004},
  {id: 3, name: 'Soho, London', lat: 51.5136, lon: -0.1340},
  {id: 4, name: 'Le Marais, Paris', lat: 48.8590, lon: 2.3600},
  {id: 5, name: 'Paulista, Sao Paulo', lat: -23.5614, lon: -46.6559},
  {id: 6, name: 'Victoria Island, Lagos', lat: 6.4281, lon: 3.4219},
  {id: 7, name: 'Zamalek, Cairo', lat: 30.0609, lon: 31.2197},
  {id: 8, name: 'Colaba, Mumbai', lat: 18.9067, lon: 72.8147},
  {id: 9, name: 'Surry Hills, Sydney', lat: -33.8861, lon: 151.2111},
  {id: 10, name: 'Downtown, Los Angeles', lat: 34.0480, lon: -118.2510},
  {id: 11, name: 'Raffles Place, Singapore', lat: 1.2830, lon: 103.8500},
  {id: 12, name: 'Grunerlokka, Oslo', lat: 59.9225, lon: 10.7590},
];
export const EARTH_R = 6371008.8;
// The streets load when the camera is below LOAD.height metres and within LOAD.radius metres
// (ground distance) of an area's centre; they stay until it leaves the wider UNLOAD box.
export const LOAD = {height: 2500, radius: 1200};
export const UNLOAD = {height: 3200, radius: 1600};
export const PERSON_M = 1.7;            // drawn height of a resident, metres
export const MIN_PX = 9, MAX_PX = 140;  // on-screen height limits, CSS pixels
export const INDOORS = new Set([0, 2, 4]); // at home, at work, at the shops (sim.js ACTIVITY)
export const FLEEING = 7, DEAD = 2, SICK = 1;
export const DISASTER_KINDS = ['', 'Earthquake', 'Hurricane', 'Wildfire', 'Flood'];

// Metres east and north of (lat0, lon0): the same local plane the street graphs use.
export function toLocal(lat0, lon0, lat, lon) {
  const r = Math.PI / 180;
  return [(lon - lon0) * r * EARTH_R * Math.cos(lat0 * r), (lat - lat0) * r * EARTH_R];
}
export function toLatLon(lat0, lon0, east, north) {
  const r = Math.PI / 180;
  return [lat0 + north / EARTH_R / r, lon0 + east / (EARTH_R * Math.cos(lat0 * r)) / r];
}

// The area the camera is over, or null. `current` (an area) is kept while inside UNLOAD.
export function areaNear(lat, lon, height, current = null) {
  const inside = (a, box) => height < box.height && Math.hypot(...toLocal(a.lat, a.lon, lat, lon)) < box.radius;
  if (current && inside(current, UNLOAD)) return current;
  return AREAS.find(a => inside(a, LOAD)) || null;
}

// What the planet says about a city, in the units ws_streets_conditions takes.
export function conditionsFor(city) {
  if (!city) return {infectedPpm: 0, deadPpm: 0, kind: 0, days: 0};
  const pop = Math.max(1, city.population);
  const ppm = n => Math.min(1e6, Math.max(0, Math.round(n / pop * 1e6)));
  const kind = city.disasterDays > 0 ? Math.max(0, DISASTER_KINDS.indexOf(city.disaster)) : 0;
  return {infectedPpm: ppm(city.infected), deadPpm: ppm(city.dead), kind, days: kind ? city.disasterDays : 0};
}
export const sameConditions = (a, b) => !!a && !!b && a.infectedPpm === b.infectedPpm && a.deadPpm === b.deadPpm && a.kind === b.kind && a.days === b.days;

// Node indices to sample ground height at: all of them up to `max`, else an even spread.
export function samplePlan(nodeCount, max = 500) {
  if (nodeCount <= max) return Array.from({length: nodeCount}, (_, i) => i);
  const out = [];
  for (let k = 0; k < max; k++) out.push(Math.floor(k * nodeCount / max));
  return out;
}

const median = v => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// Ground heights sampled from the photoreal tiles hit whatever is highest: a tree, a bus, an
// awning. A sample more than `wide` metres from the area's median (a roof or a hole) or more than
// `tol` metres from the median of its `k` nearest good neighbours is replaced by that local
// median. Missing samples (undefined, NaN) stay missing. Returns null when nothing usable was sampled.
export const GROUND_MIN = -500, GROUND_MAX = 6000;
// Residents walk PAVEMENT_M from the centreline (the Rust walker, ws-sim streets.rs); the corridor clamp never pulls
// them inside it and only caps extra displacement (impact nudges, panic) beyond it.
export const PAVEMENT_M = 3.0;
export const CORRIDOR_MAX_OFFSET_M = 3.6;
export const CORRIDOR_NODE_MAX_M = 3.2;
export const GROUND_WAIT_MS = 8000;
export const ELEVATION_MAX_ABOVE_M = 0.9;
export const ELEVATION_MAX_BELOW_M = 1.5;

const quantile = (v, q) => {
  const s = [...v].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) * q)];
};

export function corridorOffsetCap(edgeLenM, maxOffsetM = CORRIDOR_MAX_OFFSET_M) {
  return Math.min(maxOffsetM, Math.max(PAVEMENT_M, edgeLenM * 0.12));
}

export function constrainToCorridor(east, north, ax, ay, bx, by, maxOffsetM = CORRIDOR_MAX_OFFSET_M) {
  const vx = bx - ax;
  const vy = by - ay;
  const len = Math.hypot(vx, vy);
  if (len < 1e-3) {
    const cap = Math.min(CORRIDOR_NODE_MAX_M, maxOffsetM);
    const dx = east - ax;
    const dy = north - ay;
    const d = Math.hypot(dx, dy);
    if (d <= cap || d === 0) return [east, north];
    return [ax + (dx / d) * cap, ay + (dy / d) * cap];
  }
  const u = Math.max(0, Math.min(1, ((east - ax) * vx + (north - ay) * vy) / (len * len)));
  const nx = -vy / len;
  const ny = vx / len;
  const perp = (east - ax) * nx + (north - ay) * ny;
  const taper = len > 6 ? Math.min(1, Math.min(u, 1 - u) / 0.08) : 0.65;
  const cap = Math.max(Math.min(PAVEMENT_M, maxOffsetM), corridorOffsetCap(len, maxOffsetM) * taper);
  const clampedPerp = Math.max(-cap, Math.min(cap, perp));
  return [ax + vx * u + nx * clampedPerp, ay + vy * u + ny * clampedPerp];
}

// Ground height at point p from its neighbours [[point, height], ...]: a plane fitted to them, so a street's grade is
// kept (a lower quartile would drag uphill samples down to the downhill neighbours). Roof hits sit high above the
// plane: the fit starts from the lowest samples and is refitted without points far from it. Ridge-regularised, so
// neighbours along one straight street (collinear) still give a grade along it.
// Principal axes of a point set: [[ux, uy, variance], ...] for the major and minor axis.
function spreadAxes(pts) {
  const n = pts.length; let mx = 0, my = 0;
  for (const [x, y] of pts) { mx += x / n; my += y / n; }
  let sxx = 0, syy = 0, sxy = 0;
  for (const [x, y] of pts) { sxx += (x - mx) ** 2 / n; syy += (y - my) ** 2 / n; sxy += (x - mx) * (y - my) / n; }
  const tr = sxx + syy, disc = Math.sqrt(Math.max(0, ((sxx - syy) / 2) ** 2 + sxy * sxy));
  const l1 = tr / 2 + disc, l2 = tr / 2 - disc, th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return [[Math.cos(th), Math.sin(th), l1], [-Math.sin(th), Math.cos(th), Math.max(0, l2)]];
}

function localGroundAt(p, nbrs, upTol, downTol) {
  if (nbrs.length < 3) return NaN;
  const fit = pts => {
    let n = 0, sx = 0, sy = 0, sh = 0, sxx = 0, syy = 0, sxy = 0, sxh = 0, syh = 0;
    for (const [[x0, y0], hh] of pts) {
      const x = x0 - p[0], y = y0 - p[1];
      n++; sx += x; sy += y; sh += hh; sxx += x * x; syy += y * y; sxy += x * y; sxh += x * hh; syh += y * hh;
    }
    const lam = 1e-3 * (sxx + syy + 1);
    // Normal equations for h = a + b*x + c*y, solved by Cramer's rule.
    const m = [[n, sx, sy], [sx, sxx + lam, sxy], [sy, sxy, syy + lam]], r = [sh, sxh, syh];
    const det = M => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0])
      + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
    const d = det(m);
    if (!Number.isFinite(d) || Math.abs(d) < 1e-9) return {a: median(pts.map(q => q[1])), b: 0, c: 0};
    const col = (k) => m.map((row, i) => row.map((v, j) => (j === k ? r[i] : v)));
    return {a: det(col(0)) / d, b: det(col(1)) / d, c: det(col(2)) / d};
  };
  const at = (f, [x0, y0]) => f.a + f.b * (x0 - p[0]) + f.c * (y0 - p[1]);
  // Seed from the low samples: a cluster of roof hits, even most of the neighbours, cannot tilt the seed, and on a real
  // grade the downhill seed's plane still runs through the uphill samples, which rejoin in the refits below. The seed's
  // floor is the third-lowest sample, so one or two stray low hits (a hole, a tunnel) need support from other samples.
  // On a 2D grid the lowest samples can all sit in one downhill column, which leaves the seed no slope across it: the
  // seed grows with the next-lowest samples until it spans every direction the neighbours span.
  const byH = [...nbrs].sort((a, b) => a[1] - b[1]);
  const lo = byH[2][1];
  const seed = byH.filter(q => q[1] >= lo - downTol && q[1] <= lo + upTol);
  const minorNbr = spreadAxes(nbrs.map(q => q[0]))[1][2];
  // Spans when its narrowest spread is a fair share of the neighbours' narrowest (a line of neighbours needs none).
  const spans = pts => minorNbr < 25 || spreadAxes(pts.map(q => q[0]))[1][2] >= 0.05 * minorNbr;
  const grown = seed.slice();
  for (let m = 0; m < byH.length && !spans(grown); m++) if (!grown.includes(byH[m])) grown.push(byH[m]);
  const refine = f0 => {
    let f = f0;
    for (let pass = 0; pass < 3; pass++) {
      const next = nbrs.filter(q => { const res = q[1] - at(f, q[0]); return res <= upTol && res >= -downTol; });
      if (next.length < 3) break;
      f = fit(next);
    }
    // Score (MSAC): each neighbour inside the band adds 1 - (residual / tolerance)^2.
    let score = 0;
    for (const q of nbrs) { const res = q[1] - at(f, q[0]), t = res >= 0 ? upTol : downTol; if (Math.abs(res) <= t) score += 1 - (res / t) ** 2; }
    return {f, score};
  };
  // The grown seed may have taken in a roof just to gain spread, and the plain seed may have no slope across a column:
  // both are refitted and the plane that fits the neighbours more tightly wins (ties: the lower one).
  const plain = refine(fit(seed.length >= 3 ? seed : byH.slice(0, 3)));
  const wide = grown.length > seed.length ? refine(fit(grown)) : plain;
  const f = wide.score > plain.score + 1e-6 || (Math.abs(wide.score - plain.score) <= 1e-6 && wide.f.a < plain.f.a) ? wide.f : plain.f;
  return f.a;
}

function areaBand(points, heights, ok, valid, wide) {
  const idx = heights.map((_, i) => i).filter(i => ok[i]);
  // Seeded no lower than the third-lowest sample, so one or two stray low hits cannot be the whole seed.
  const q25 = Math.max(quantile(valid, 0.25), [...valid].sort((a, b) => a - b)[Math.min(2, valid.length - 1)]);
  let keep = idx.filter(i => heights[i] <= q25 + 1.8 && heights[i] >= q25 - 3.5);
  let f = {a: q25, b: 0, c: 0};
  const [cx, cy] = points.reduce(([x, y], p) => [x + p[0] / points.length, y + p[1] / points.length], [0, 0]);
  const planeAt = (g, i) => g.a + g.b * (points[i][0] - cx) + g.c * (points[i][1] - cy);
  for (let pass = 0; pass < 12 && keep.length >= 3; pass++) {
    let n = 0, sx = 0, sy = 0, sh = 0, sxx = 0, syy = 0, sxy = 0, sxh = 0, syh = 0;
    for (const i of keep) {
      const x = points[i][0] - cx, y = points[i][1] - cy, hh = heights[i];
      n++; sx += x; sy += y; sh += hh; sxx += x * x; syy += y * y; sxy += x * y; sxh += x * hh; syh += y * hh;
    }
    const lam = 1e-3 * (sxx + syy + 1);
    const m = [[n, sx, sy], [sx, sxx + lam, sxy], [sy, sxy, syy + lam]], r = [sh, sxh, syh];
    const det = M => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0])
      + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
    const d = det(m);
    if (!Number.isFinite(d) || Math.abs(d) < 1e-9) break;
    const col = k => m.map((row, i) => row.map((v, j) => (j === k ? r[i] : v)));
    f = {a: det(col(0)) / d, b: det(col(1)) / d, c: det(col(2)) / d};
    // Each pass admits samples a little above the plane (a grade's next step up), never a whole roof layer at once.
    const next = idx.filter(i => { const res = heights[i] - planeAt(f, i); return res <= Math.min(wide, 8) && res >= -wide; });
    if (next.length === keep.length && next.every((v, j) => v === keep[j])) break;
    keep = next;
  }
  return heights.map((v, i) => { if (!ok[i]) return NaN; const res = v - planeAt(f, i); return res <= wide && res >= -wide ? v : NaN; });
}
export function cleanCorridorHeights(points, heights, {k = 12, upTol = 1.8, downTol = 3.5, wide = 25} = {}) {
  const ok = heights.map(h => typeof h === 'number' && Number.isFinite(h) && h > GROUND_MIN && h < GROUND_MAX);
  const valid = heights.filter((h, i) => ok[i]);
  if (!valid.length) return null;
  // Area-wide sanity band around the area's own ground plane, not a flat level: the plane starts from the low quarter
  // of the samples and widens pass by pass, so a long steep grade keeps its uphill side while a layer of roof hits
  // well above the ground (even most of the samples) stays out.
  // Few samples: a repeated-median line along the street (robust to one stray hit, exact on a clean grade) judges them;
  // with under four there is no telling a grade from a stray hit, so the median does. Failed samples stay empty for
  // the local fill (a fitted line is never stretched to a distant miss).
  if (valid.length < 4) {
    const mid = median(valid);
    return heights.map((v, i) => (!ok[i] ? NaN : v <= mid + upTol && v >= mid - downTol ? v : mid));
  }
  if (valid.length < 6) {
    const idx = heights.map((_, i) => i).filter(i => ok[i]);
    const [[ux, uy]] = spreadAxes(idx.map(i => points[i]));
    const t = i => points[i][0] * ux + points[i][1] * uy;
    const slope = median(idx.map(i => median(idx.filter(j => j !== i && Math.abs(t(j) - t(i)) > 1e-6)
      .map(j => (heights[j] - heights[i]) / (t(j) - t(i)))) || 0).map(v => (Number.isFinite(v) ? v : 0)));
    const icept = median(idx.map(i => heights[i] - slope * t(i)));
    return heights.map((v, i) => {
      if (!ok[i]) return NaN;
      const ref = icept + slope * t(i);
      return v <= ref + upTol && v >= ref - downTol ? v : ref;
    });
  }
  const h = areaBand(points, heights, ok, valid, wide);
  const out = h.slice();
  for (let i = 0; i < points.length; i++) {
    if (!ok[i]) continue;
    const nearAll = [];
    for (let j = 0; j < points.length; j++) {
      if (j === i || !Number.isFinite(h[j])) continue;
      nearAll.push([Math.hypot(points[i][0] - points[j][0], points[i][1] - points[j][1]), h[j], points[j]]);
    }
    if (nearAll.length < 3) continue;
    const within160 = nearAll.filter(n => n[0] <= 160);
    const pool = within160.length >= 3 ? within160 : nearAll;
    pool.sort((a, b) => a[0] - b[0]);
    const ref = localGroundAt(points[i], pool.slice(0, k).map(([, hj], m) => [pool[m][2], hj]), upTol, downTol);
    if (!Number.isFinite(ref)) continue;
    if (!Number.isFinite(h[i]) || h[i] > ref + upTol || h[i] < ref - downTol) out[i] = ref;
  }
  return out.some(Number.isFinite) ? out : null;
}

export function clampEdgeGrades(nodesDm, edges, heights, {maxGrade = 0.22, slack = 0.8, passes = 6} = {}) {
  const out = Float64Array.from(heights);
  for (let pass = 0; pass < passes; pass++) {
    for (let i = 0; i < edges.length; i += 3) {
      const a = edges[i];
      const b = edges[i + 1];
      const len = Math.hypot((nodesDm[2 * b] - nodesDm[2 * a]) / 10, (nodesDm[2 * b + 1] - nodesDm[2 * a + 1]) / 10);
      const maxDiff = len * maxGrade + slack;
      if (out[a] > out[b] + maxDiff) out[a] = out[b] + maxDiff;
      else if (out[b] > out[a] + maxDiff) out[b] = out[a] + maxDiff;
    }
  }
  return out;
}

export function clampStreetElevation(sampleH, corridorH, {maxAboveM = ELEVATION_MAX_ABOVE_M, maxBelowM = ELEVATION_MAX_BELOW_M} = {}) {
  if (typeof sampleH !== 'number' || !Number.isFinite(sampleH)) return corridorH;
  if (sampleH > corridorH + maxAboveM || sampleH < corridorH - maxBelowM) return corridorH;
  return sampleH;
}

// Residents wait for the tile ground while samples are pending, but never for good: a browser that cannot sample tile
// heights, or an area where every sample fails for GROUND_WAIT_MS, falls back to the fallback ground (ADR 0050).
export function shouldShowResidents({wantsTiles = false, hasGround = false, sampleSupported = true, waitedMs = 0} = {}) {
  return !wantsTiles || Boolean(hasGround) || !sampleSupported || waitedMs >= GROUND_WAIT_MS;
}
export function cleanHeights(points, heights, {k = 8, tol = 2.5, wide = 35} = {}) {
  // Street level lies between the Dead Sea shore and the highest town, above the ellipsoid.
  const ok = heights.map(h => typeof h === 'number' && isFinite(h) && h > GROUND_MIN && h < GROUND_MAX);
  const valid = heights.filter((h, i) => ok[i]);
  if (!valid.length) return null;
  const mid = median(valid);
  const h = heights.map((v, i) => ok[i] && Math.abs(v - mid) <= wide ? v : NaN);
  const out = h.slice();
  for (let i = 0; i < points.length; i++) {
    if (!ok[i]) continue;
    const near = [];
    for (let j = 0; j < points.length; j++) {
      if (j === i || !isFinite(h[j])) continue;
      near.push([Math.hypot(points[i][0] - points[j][0], points[i][1] - points[j][1]), h[j]]);
    }
    if (near.length < 3) continue;
    near.sort((a, b) => a[0] - b[0]);
    const m = median(near.slice(0, k).map(n => n[1]));
    if (!isFinite(h[i]) || Math.abs(h[i] - m) > tol) out[i] = m;
  }
  return out.some(isFinite) ? out : null;
}

// A height for every node: its own clean sample, else the inverse-distance mean of the four
// nearest clean samples. nodesDm: flat [east_dm, north_dm, ...]. Missing everywhere: 0.
export function fillHeights(nodesDm, sampled, heights) {
  const n = nodesDm.length / 2, out = new Float64Array(n);
  const pts = [];
  sampled.forEach((idx, s) => { if (isFinite(heights?.[s])) pts.push([nodesDm[2 * idx] / 10, nodesDm[2 * idx + 1] / 10, heights[s]]); });
  if (!pts.length) return out;
  for (let i = 0; i < n; i++) {
    const e = nodesDm[2 * i] / 10, no = nodesDm[2 * i + 1] / 10;
    const best = [];
    for (const p of pts) {
      const d = Math.hypot(p[0] - e, p[1] - no);
      if (best.length < 4 || d < best[3][0]) { best.push([d, p[2]]); best.sort((a, b) => a[0] - b[0]); if (best.length > 4) best.pop(); }
    }
    if (best[0][0] < 0.05) { out[i] = best[0][1]; continue; }
    let w = 0, s = 0;
    for (const [d, hv] of best) { const wi = 1 / (d * d); w += wi; s += wi * hv; }
    out[i] = s / w;
  }
  return out;
}

// Which look a resident gets: null (indoors, not drawn), 'dead', 'fleeing', 'sick' or 'well'.
export function lookOf(health, activity) {
  if (health === DEAD) return 'dead';
  if (INDOORS.has(activity)) return null;
  if (activity === FLEEING) return 'fleeing';
  return health === SICK ? 'sick' : 'well';
}

// On-screen height in CSS pixels of something `metres` tall at `dist` metres from a camera with
// vertical field of view `fovy` (radians) on a canvas `cssHeight` pixels tall.
export function pixelHeight(metres, dist, fovy, cssHeight) {
  const px = metres * cssHeight / (2 * Math.max(0.5, dist) * Math.tan(fovy / 2));
  return Math.min(MAX_PX, Math.max(MIN_PX, px));
}

export const bannerText = (area, residents) => `${area.name.split(',')[0]} · ${residents} residents · tap one`;

function fmtPop(n) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}k`;
  return String(Math.max(0, Math.round(n)));
}

// Real-time visible street crowd count derived from the area's live surviving population,
// distance from the place centre, and active shelter/quarantine state.
export function populationCrowdCount({population = 0, dead = 0, distanceKm = 0, shelterFactor = 1} = {}) {
  const alive = Math.max(0, (population || 0) - (dead || 0));
  if (alive <= 0 || distanceKm > 38) return 0;
  const distAtten = distanceKm <= 1.5 ? 1 : Math.max(0.22, 1 - ((distanceKm - 1.5) / 36.5) * 0.78);
  const logSpan = Math.max(0, Math.log10(Math.max(10, alive)) - 1.5);
  const base = 8 + Math.pow(logSpan, 2.15) * 9.5;
  const scaled = Math.round(base * distAtten * Math.max(0.08, Math.min(1, shelterFactor)));
  return Math.max(4, Math.min(360, scaled));
}

// Deterministic local street graph for ANY inhabited place on Earth (when outside the 12
// prebuilt OSM downtown graphs) so residents walk visibly in every town, suburb, and city.
export function buildProceduralStreetGraph(lat, lon, placeName = 'Local District', cityId = 9001) {
  const cols = 7, rows = 7, stepDm = 900; // 90 m blocks -> 540 m × 540 m walkable grid
  let seed = Math.abs(Math.round(lat * 10000) * 73856093 ^ Math.round(lon * 10000) * 19349663) || 42;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const nodes = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const e = (c - (cols - 1) / 2) * stepDm + Math.round((rnd() - 0.5) * 140);
      const n = (r - (rows - 1) / 2) * stepDm + Math.round((rnd() - 0.5) * 140);
      nodes.push(e, n);
    }
  }
  const hNames = ['Main Street', 'Central Avenue', 'Market Road', 'Park Boulevard', 'Civic Way', 'Station Street', 'Harbor Lane'];
  const vNames = ['1st Avenue', '2nd Avenue', '3rd Avenue', '4th Avenue', '5th Avenue', '6th Avenue', '7th Avenue'];
  const streets = [...hNames, ...vNames];
  const edges = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (c + 1 < cols) edges.push(i, i + 1, r);
      if (r + 1 < rows) edges.push(i, i + cols, rows + c);
    }
  }
  return {city: cityId, name: placeName, lat, lon, radius_m: 380, procedural: true, nodes, edges, streets};
}

export function liveBannerText(placeName, visibleCount, alivePop, sheltered = false) {
  const short = (placeName || 'Local Area').split(',')[0];
  const popStr = alivePop > 0 ? `${fmtPop(alivePop)} alive` : 'Uninhabited';
  const suffix = sheltered ? ' · Shelter' : '';
  return `${short} · ${popStr} · ${visibleCount} nearby${suffix}`;
}

const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
// The resident card: info from sim.streets.resident(id), street names from the graph.
export function cardOf(info, streets) {
  if (!info) return null;
  const street = i => (streets && streets[i]) || 'an unnamed street';
  return {
    name: info.name,
    meta: `${info.age} · ${cap(info.job)}`,
    health: info.health,
    rows: [['Health', cap(info.health)], ['Now', cap(info.activity)], ['Lives on', street(info.homeStreet)]],
  };
}

export function streetStepMs(dtMs, simRate = 1) {
  if (!Number.isFinite(dtMs) || dtMs <= 0 || !Number.isFinite(simRate) || simRate <= 0) return 0;
  return dtMs;
}
