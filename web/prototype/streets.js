// Living streets on the real Earth (issue #221, ADR 0044): when the camera comes down over one of
// the walkable street areas (each stands in its nearest real place on the planet board, ADR 0050),
// its real OpenStreetMap street graph loads into the Rust street walker
// (ws-wasm ws_streets_*), and its residents walk the streets as billboards on the photoreal
// tiles' ground. The planet sim's outbreak and disasters for that city show up in the street:
// sick residents, the dead, people fleeing, damaged spots. Tap a resident to meet them.
import {STREET_HEADER_LEN, RESIDENT_STRIDE} from './sim.js';
import {areaNear, conditionsFor, sameConditions, samplePlan, cleanCorridorHeights, fillHeights, clampEdgeGrades, constrainToCorridor, clampStreetElevation, shouldShowResidents, lookOf, pixelHeight, bannerText, liveBannerText, populationCrowdCount, buildProceduralStreetGraph, cardOf, toLocal, toLatLon, PERSON_M, streetStepMs, GROUND_WAIT_MS} from './streets-rules.js';
import {figureTiers, crowdBudget, figureColours, shirtOf, mixShirts, sickColourFor, ARCADE, CROWD} from './micro-rules.js';
import {cityPathogen} from './pathogen-rules.js';

const DAMAGE_COLORS = ['#7a5a3a', '#6b4a2b', '#5a6b7d', '#2b1a10', '#2f6fb5']; // by disaster kind
const TAP_PX = 30;           // a tap this close (CSS px) to a resident picks them
const SAMPLE_TIMEOUT_MS = 8000;
const MAX_STEP_MS = 250;
const EASE_MS = 700;         // exact ground arriving late: everyone settles onto it over this long, no jump
const FALLBACK_SAMPLES = 120; // synchronous ground reads on the main thread while the exact ones load

// A standing person (head and body) or a lying one, drawn once per pose into a canvas in look B's
// (Arcade) style: a white body with a chunky navy outline, tinted per resident by the billboard's
// colour (their shirt, or the sick / fleeing / dead colour), so the far crowd matches the 3D figures.
const hex = n => `#${n.toString(16).padStart(6, '0')}`;
function personImage(lying, female = false) {
  const c = document.createElement('canvas'), w = lying ? 96 : 40, h = lying ? 30 : 96, g = c.getContext('2d');
  c.width = w; c.height = h;
  g.fillStyle = '#fff'; g.strokeStyle = hex(ARCADE.navy); g.lineWidth = 5; g.lineJoin = 'round';
  g.beginPath();
  if (female) { // long hair and a flared dress, so women read as women even as a few pixels
    if (lying) { g.ellipse(16, 15, 14, 11, 0, 0, 7); g.moveTo(30, 9); g.lineTo(70, 3); g.lineTo(70, 27); g.lineTo(30, 21); g.closePath(); g.roundRect(68, 9, 26, 12, 5); }
    else { g.ellipse(20, 16, 12, 14, 0, 0, 7); g.moveTo(13, 30); g.lineTo(27, 30); g.lineTo(37, 72); g.lineTo(3, 72); g.closePath(); g.roundRect(10, 68, 20, 25, 6); }
  } else if (lying) { g.arc(14, 15, 10, 0, 7); g.roundRect(28, 6, 64, 18, 8); }
  else { g.arc(20, 14, 11, 0, 7); g.roundRect(6, 28, 28, 64, 11); }
  g.stroke(); g.fill();
  return c;
}
function ringImage() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  g.strokeStyle = '#7cc4ff'; g.lineWidth = 6; g.shadowColor = '#7cc4ff'; g.shadowBlur = 8;
  g.beginPath(); g.arc(32, 32, 24, 0, 7); g.stroke();
  return c;
}
function damageImage(kind) {
  const c = document.createElement('canvas'); c.width = c.height = 48; const g = c.getContext('2d');
  g.fillStyle = ['#ffb347', '#d98c4a', '#9fb3c8', '#ff6a2b', '#4a9be8'][kind] || '#ffb347';
  g.strokeStyle = '#000'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(24, 4); g.lineTo(45, 42); g.lineTo(3, 42); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#000'; g.font = 'bold 26px sans-serif'; g.textAlign = 'center'; g.fillText('!', 24, 38);
  return c;
}

export function initStreets({C, viewer, sim, plague, toast, tileset = () => null, wantsTiles = () => false, blockHeight = () => null, phone = globalThis.matchMedia?.('(pointer: coarse)').matches}) {
  const scene = viewer.scene, cam = viewer.camera;
  const ui = {
    banner: document.getElementById('streets-banner'),
    card: document.getElementById('resident'), name: document.getElementById('resident-name'),
    meta: document.getElementById('resident-meta'), rows: document.getElementById('resident-rows'),
    note: document.getElementById('resident-note'),
  };
  const icons = female => { const standing = personImage(false, female), lying = personImage(true, female); return {well: standing, sick: standing, fleeing: standing, dead: lying}; };
  const imagesBy = {male: icons(false), female: icons(true)};
  // A resident's icon colour: their shirt when well, pathogen tint when sick, else the status colour.
  const iconColour = (id, look, pathogen = 'virus') => { const n = look === 'well' ? figureColours(id, 0, false, shirt(id)).shirt : look === 'sick' ? sickColourFor(pathogen) : ARCADE[look]; return C.Color.fromBytes((n >> 16) & 255, (n >> 8) & 255, n & 255, 255); };
  const budget = crowdBudget(!!phone);
  let tiers = new Map(), exclude = () => [];
  let shirts = new Map(); // id -> shirt index, once a resident has been drawn as a figure (mixShirts)
  const shirt = id => shirts.get(id) ?? shirtOf(id);
  const ring = ringImage();
  const people = scene.primitives.add(new C.BillboardCollection({scene}));
  const marks = scene.primitives.add(new C.BillboardCollection({scene}));
  const osm = new C.Credit('© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors', true);
  const graphs = new Map();     // city id -> fetched graph (kept: a second visit loads at once)
  const grounds = new Map();    // city id -> exact ground heights (kept: a second visit samples the tiles no more)
  // Each street area stands in the real place nearest its centre (ADR 0050), looked up once.
  const places = new Map(), placeOf = a => { if (a.placeId) return a.placeId; if (!places.has(a.id)) places.set(a.id, sim.nearestPlace(a.lat, a.lon)); return places.get(a.id); };
  const S = {area: null, loading: null, graph: null, heights: null, hasGround: false, lastFastGroundAt: 0, bbs: [], selected: -1, selRing: null,
    cond: null, pathogen: 'virus', damageKey: '', damageEnts: [], origin: null, east: null, north: null, up: null, lastCard: 0, credited: false,
    follow: -1, followH: null, followSampleAt: 0, closeHooks: [], selectHooks: [], hFrom: null, hTo: null, hT: 0, figureDrawn: () => true, sheltered: false, visibleCap: 240, lastBanner: ''};
  const candPool = [], cands = [], distOf = new Float32Array(1024), drawnPool = [];
  const EYE = new C.Cartesian3(0, 0, -1.5), NO_EYE = new C.Cartesian3(0, 0, 0);
  const scratch = new C.Cartesian3(), tmp = new C.Cartesian3(), diff = new C.Cartesian3();

  async function graphFor(area) {
    if (area.procedural) return buildProceduralStreetGraph(area.lat, area.lon, area.name, area.id);
    if (!graphs.has(area.id)) graphs.set(area.id, fetch(new URL(`./streets/${area.id}.json`, import.meta.url)).then(r => { if (!r.ok) throw new Error(`streets/${area.id}.json: ${r.status}`); return r.json(); }));
    return graphs.get(area.id);
  }

  function resolveArea(lat, lon, height, current) {
    const osmArea = areaNear(lat, lon, height, current && !current.procedural ? current : null);
    if (osmArea) return osmArea;
    if (current?.procedural) {
      if (height < 2800 && Math.hypot(...toLocal(current.lat, current.lon, lat, lon)) < 700) return current;
    }
    if (height >= 2000 || !plague.snapshot?.placeCount) return null;
    const pid = sim.nearestPlace(lat, lon);
    const city = plague.snapshot.place(pid);
    if (!city || city.population <= 0) return null;
    const distKm = Math.hypot(...toLocal(city.lat, city.lon, lat, lon)) / 1000;
    if (distKm > 38) return null;
    const snapLat = Math.round(lat * 200) / 200, snapLon = Math.round(lon * 200) / 200;
    return {id: 10000 + pid, placeId: pid, name: sim.placeName(pid) || `District ${pid}`, lat: snapLat, lon: snapLon, distKm, procedural: true};
  }

  function targetCrowdFor(area, city) {
    if (!city) return 120;
    const distKm = area.distKm ?? (Math.hypot(...toLocal(city.lat, city.lon, area.lat, area.lon)) / 1000);
    return populationCrowdCount({population: city.population, dead: city.dead, distanceKm: distKm, shelterFactor: S.sheltered ? 0.24 : 1});
  }

  // Fast synchronous initial ground estimate, followed by non-blocking exact tile height sampling
  // that smoothly eases residents onto true street corridor ground.
  function fastGroundHeights(area, graph) {
    if (grounds.has(area.id)) return {heights: grounds.get(area.id), ok: true};
    const nodes = graph.nodes, none = new Float64Array(nodes.length / 2);
    const set = wantsTiles() ? tileset() : null;
    if (!set || !scene.sampleHeightSupported) return {heights: none, ok: false};
    const plan = samplePlan(nodes.length / 2);
    // Keep synchronous sampleHeight GPU readbacks bounded (10 on phone, 16 on desktop) to avoid frame stalls.
    const idx = samplePlan(plan.length, Math.min(phone ? 10 : 16, FALLBACK_SAMPLES));
    const pts = idx.map(k => { const i = plan[k]; return [nodes[2 * i] / 10, nodes[2 * i + 1] / 10]; });
    const got = idx.map(k => {
      const i = plan[k], [lat, lon] = toLatLon(area.lat, area.lon, nodes[2 * i] / 10, nodes[2 * i + 1] / 10);
      return scene.sampleHeight(C.Cartographic.fromDegrees(lon, lat), [people, marks, ...exclude()]);
    });
    const clean = cleanCorridorHeights(pts, got);
    if (!clean) return {heights: none, ok: false};
    const filled = fillHeights(nodes, idx.map(k => plan[k]), clean);
    return {heights: clampEdgeGrades(nodes, graph.edges, filled), ok: true};
  }

  async function refineGroundHeights(area, graph, force = false) {
    if (grounds.has(area.id) && !force) return true;
    let set = wantsTiles() ? tileset() : null;
    for (let waited = 0; wantsTiles() && !set && waited < 15000; waited += 500) {
      await new Promise(r => setTimeout(r, 500));
      if (S.area !== area) return false;
      set = tileset();
    }
    if (!set || !scene.sampleHeightSupported || S.area !== area) return false;
    const nodes = graph.nodes, plan = samplePlan(nodes.length / 2, phone ? 48 : 96);
    const carto = plan.map(i => { const [lat, lon] = toLatLon(area.lat, area.lon, nodes[2 * i] / 10, nodes[2 * i + 1] / 10); return C.Cartographic.fromDegrees(lon, lat); });
    const pts = plan.map(i => [nodes[2 * i] / 10, nodes[2 * i + 1] / 10]);
    const exact = await scene.sampleHeightMostDetailed(carto, [people, marks, ...exclude()]).catch(e => { console.warn('street heights', e); return null; });
    if (!exact || S.area !== area) return false;
    const clean = cleanCorridorHeights(pts, Array.isArray(exact) ? exact.map(c => (c instanceof C.Cartographic ? c.height : c)) : []);
    const filled = clean && fillHeights(nodes, plan, clean);
    const h = filled && clampEdgeGrades(nodes, graph.edges, filled);
    if (!h) return false;
    grounds.set(area.id, h);
    if (!S.hasGround) {
      setFirstGround(h);
    } else {
      S.hFrom = S.heights.slice(); S.hTo = h; S.hT = 0; S.damageKey = '';
    }
    return true;
  }

  // First real ground for the area: snap while residents are hidden, ease (the 700 ms transition) when the fallback
  // already showed them, so the crowd never jumps metres in one frame.
  function setFirstGround(h) {
    S.hasGround = true; S.damageKey = '';
    if (S.fallbackShown && S.heights && S.heights.length === h.length) { S.hFrom = S.heights.slice(); S.hTo = h; S.hT = 0; }
    else { S.heights = h; S.hFrom = S.hTo = null; }
  }

  async function enter(area) {
    const token = S.loading = {area};
    let graph;
    try { graph = await graphFor(area); } catch (e) { console.error(e); graphs.delete(area.id); S.loading = null; return; }
    if (S.loading !== token) return;
    const city = plague.snapshot?.place(placeOf(area));
    const initialPop = Math.max(12, targetCrowdFor(area, city));
    if (!sim.streets.load(area.id, graph, initialPop)) { S.loading = null; return; }
    sim.streets.step(1500); // a moment in, so people are already out on the street
    const frame = C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(area.lon, area.lat, 0));
    S.origin = C.Matrix4.getColumn(frame, 3, new C.Cartesian4());
    S.east = C.Matrix4.getColumn(frame, 0, new C.Cartesian4());
    S.north = C.Matrix4.getColumn(frame, 1, new C.Cartesian4());
    S.up = C.Matrix4.getColumn(frame, 2, new C.Cartesian4());
    const fast = fastGroundHeights(area, graph);
    S.loading = null; S.area = area; S.graph = graph; S.heights = fast.heights; S.hasGround = fast.ok || !wantsTiles(); S.lastFastGroundAt = S.groundSince = performance.now(); S.fallbackShown = false; S.hFrom = S.hTo = null; S.cond = null;
    S.followH = null; S.followSampleAt = 0;
    S.visibleCap = initialPop; S.lastBanner = '';
    const n = sim.streets.snapshot().residents;
    S.bbs = [];
    for (let i = 0; i < n; i++) {
      const sex = sim.streets.resident(i)?.sex === 'female' ? 'female' : 'male'; // fixed for life: read once
      const b = people.add({id: {resident: i}, show: false, image: imagesBy[sex].well, verticalOrigin: C.VerticalOrigin.BOTTOM,
        eyeOffset: new C.Cartesian3(0, 0, -1.5), width: 8, height: 18});
      b._sex = sex; S.bbs.push(b);
    }
    S.selRing = people.add({show: false, image: ring, verticalOrigin: C.VerticalOrigin.CENTER, width: 40, height: 40, eyeOffset: new C.Cartesian3(0, 0, -1)});
    if (!S.credited && !area.procedural) { viewer.creditDisplay.addStaticCredit(osm); S.credited = true; }
    const alivePop = city ? Math.max(0, city.population - city.dead) : 0;
    ui.banner.textContent = alivePop > 0 ? liveBannerText(area.name, n, alivePop, S.sheltered) : bannerText(area, n);
    ui.banner.hidden = false;
    document.body.classList.add('streets-on');
    // Refine heights once asynchronously when tiles settle (or via one 2.4 s fallback), with one backed-off retry on transient failure.
    let refineInFlight = false, refineDone = false, refineFailures = 0;
    const runRefineOnce = async () => {
      if (refineDone || refineInFlight || S.area !== area) return;
      refineInFlight = true;
      if (S.refineTimer) { clearTimeout(S.refineTimer); S.refineTimer = null; }
      if (S.unsubTiles) { S.unsubTiles(); S.unsubTiles = null; }
      const ok = await refineGroundHeights(area, graph, true);
      refineInFlight = false;
      if (ok) {
        refineDone = true;
      } else if (S.area === area && refineFailures < 1) {
        refineFailures++;
        S.refineTimer = setTimeout(runRefineOnce, 3500);
      }
    };
    const set = wantsTiles() ? tileset() : null;
    if (set?.tilesLoaded) {
      runRefineOnce();
    } else {
      if (set?.allTilesLoaded?.addEventListener) {
        S.unsubTiles = set.allTilesLoaded.addEventListener(runRefineOnce);
      }
      S.refineTimer = setTimeout(runRefineOnce, 2400);
    }
  }

  function leave() {
    S.loading = null;
    if (S.refineTimer) { clearTimeout(S.refineTimer); S.refineTimer = null; }
    if (S.unsubTiles) { S.unsubTiles(); S.unsubTiles = null; }
    if (!S.area) return;
    closeCard();
    people.removeAll(); marks.removeAll(); S.bbs = []; S.selRing = null; tiers = new Map(); shirts = new Map();
    for (const e of S.damageEnts) viewer.entities.remove(e);
    S.damageEnts = []; S.damageKey = '';
    if (S.credited) { viewer.creditDisplay.removeStaticCredit(osm); S.credited = false; }
    S.area = null; S.graph = null; S.hFrom = S.hTo = null; S.hasGround = false; S.fallbackShown = false;
    ui.banner.hidden = true;
    document.body.classList.remove('streets-on');
  }

  // A fresh world (Play again): the same street starts over, with its ground heights kept.
  function restart() {
    if (!S.area) return;
    closeCard();
    sim.streets.load(S.area.id, S.graph, 240);
    sim.streets.step(1500);
    S.cond = null;
    for (const e of S.damageEnts) viewer.entities.remove(e);
    marks.removeAll(); S.damageEnts = []; S.damageKey = '';
  }
  plague.onReset?.(restart);

  // Local metres (east, north, up) to Earth-fixed, into `out`.
  function place(e, n, h, out) {
    out.x = S.origin.x + e * S.east.x + n * S.north.x + h * S.up.x;
    out.y = S.origin.y + e * S.east.y + n * S.north.y + h * S.up.y;
    out.z = S.origin.z + e * S.east.z + n * S.north.z + h * S.up.z;
    return out;
  }
  const groundAt = (from, to, t) => { const H = S.heights, a = H[from] ?? 0, b = H[to] ?? a; return a + (b - a) * Math.min(1, Math.max(0, t)); };

  function syncDamage(snap) {
    const key = snap.damage.map(d => `${d.east.toFixed(0)},${d.north.toFixed(0)},${d.radius.toFixed(0)},${d.kind}`).join(';');
    if (key === S.damageKey) return;
    S.damageKey = key;
    for (const e of S.damageEnts) viewer.entities.remove(e);
    marks.removeAll(); S.damageEnts = [];
    for (const d of snap.damage) {
      const [lat, lon] = toLatLon(S.area.lat, S.area.lon, d.east, d.north);
      S.damageEnts.push(viewer.entities.add({position: C.Cartesian3.fromDegrees(lon, lat, 0), ellipse: {semiMajorAxis: d.radius, semiMinorAxis: d.radius,
        material: C.Color.fromCssColorString(DAMAGE_COLORS[d.kind] || DAMAGE_COLORS[0]).withAlpha(0.6), classificationType: C.ClassificationType.BOTH}}));
      const h = nearestGround(d.east, d.north);
      marks.add({position: place(d.east, d.north, h + 6, new C.Cartesian3()), image: damageImage(d.kind), width: 26, height: 26, verticalOrigin: C.VerticalOrigin.BOTTOM, eyeOffset: new C.Cartesian3(0, 0, -3)});
    }
  }
  function nearestGround(e, n) {
    const nodes = S.graph.nodes; let best = 0, bd = Infinity;
    for (let i = 0; i < nodes.length / 2; i++) { const d = (nodes[2 * i] / 10 - e) ** 2 + (nodes[2 * i + 1] / 10 - n) ** 2; if (d < bd) { bd = d; best = i; } }
    return S.heights[best] ?? 0;
  }

  // ---- the resident card ----
  function openCard(id) {
    S.selected = id; S.lastCard = 0;
    ui.card.hidden = false; document.body.classList.add('resident-open');
    const zb = document.getElementById('resident-zoom');
    if (zb) zb.textContent = S.follow === id ? 'Explore Body' : 'Follow';
    paintCard(true);
    for (const f of S.selectHooks) f(id);
  }
  function closeCard() {
    if (S.selected >= 0) for (const f of S.closeHooks) f();
    S.selected = -1; ui.card.hidden = true; document.body.classList.remove('resident-open');
    if (S.selRing) S.selRing.show = false;
  }
  function paintCard(force) {
    const now = performance.now();
    if (S.selected < 0 || (!force && now - S.lastCard < 500)) return;
    S.lastCard = now;
    const c = cardOf(sim.streets.resident(S.selected), S.graph?.streets);
    if (!c) { closeCard(); return; }
    ui.name.textContent = c.name; ui.meta.textContent = c.meta; ui.card.dataset.health = c.health;
    ui.rows.replaceChildren(...c.rows.flatMap(([k, v]) => [Object.assign(document.createElement('dt'), {textContent: k}), Object.assign(document.createElement('dd'), {textContent: v})]));
    const h = ui.card.offsetHeight; if (h !== S.cardH) { S.cardH = h; document.documentElement.style.setProperty('--resident-h', `${h}px`); } // toasts sit above the card
  }
  document.getElementById('resident-close').addEventListener('click', closeCard);

  // ---- taps: the nearest drawn resident within TAP_PX ----
  let armedAtPress = null;
  scene.canvas.addEventListener('pointerdown', () => { armedAtPress = plague.armed; }, true);
  const handler = new C.ScreenSpaceEventHandler(scene.canvas);
  handler.setInputAction(click => {
    if (!S.area || armedAtPress || plague.armed) return;
    const id = residentAt(click.position.x, click.position.y);
    if (id >= 0) openCard(id); else if (S.selected >= 0) closeCard();
  }, C.ScreenSpaceEventType.LEFT_CLICK);
  function residentAt(x, y) {
    let best = -1, bd = TAP_PX * TAP_PX;
    const win = new C.Cartesian2();
    for (let i = 0; i < S.bbs.length; i++) {
      const b = S.bbs[i]; if (!b.show) continue;
      // Aim at the middle of the figure, not its feet.
      const mid = C.Cartesian3.add(b.position, C.Cartesian3.multiplyByScalar(S.up, PERSON_M / 2, tmp), tmp);
      if (!C.SceneTransforms.worldToWindowCoordinates(scene, mid, win)) continue;
      const d = (win.x - x) ** 2 + (win.y - y) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  // ---- per frame ----
  let lastT = performance.now();
  function update() {
    const t = performance.now(), dt = Math.min(MAX_STEP_MS, t - lastT); lastT = t;
    const c = cam.positionCartographic;
    const cur = S.area || S.loading?.area || null;
    const want = document.body.classList.contains('space') ? null : resolveArea(C.Math.toDegrees(c.latitude), C.Math.toDegrees(c.longitude), c.height, cur);
    if (want !== cur) { leave(); if (want) enter(want); }
    if (!S.area) return;
    // The planet's state for this city drives the street: outbreak, deaths, disaster, pathogen, and live population density.
    const city = plague.snapshot?.place(placeOf(S.area)); // the real place this street stands in
    S.pathogen = cityPathogen(city);
    const cond = conditionsFor(city);
    if (!sameConditions(cond, S.cond)) { S.cond = cond; sim.streets.conditions(cond.infectedPpm, cond.deadPpm, cond.kind, cond.days); }
    S.visibleCap = city ? targetCrowdFor(S.area, city) : S.bbs.length;
    const stepMs = streetStepMs(dt, plague?.paused ? 0 : (plague?.dayRate ?? 1));
    if (stepMs > 0) sim.streets.step(stepMs);
    if (S.hTo) { // late exact ground: ease every node's height onto it
      S.hT = Math.min(1, S.hT + dt / EASE_MS); const e = S.hT * S.hT * (3 - 2 * S.hT);
      for (let k = 0; k < S.heights.length; k++) S.heights[k] = S.hFrom[k] + (S.hTo[k] - S.hFrom[k]) * e;
      if (S.hT >= 1) { S.heights = S.hTo; S.hFrom = S.hTo = null; S.damageKey = ''; } // damage marks sit on the final ground
    }
    // Retry every 1.5 s while residents wait; once the fallback shows, every 5 s so missing coverage can't stall frames.
    if (wantsTiles() && !S.hasGround && t - S.lastFastGroundAt > (t - (S.groundSince ?? t) < GROUND_WAIT_MS ? 1500 : 5000)) {
      S.lastFastGroundAt = t;
      const fast = fastGroundHeights(S.area, S.graph);
      if (fast.ok) { setFirstGround(fast.heights); }
    }
    if (!shouldShowResidents({wantsTiles: wantsTiles(), hasGround: S.hasGround, sampleSupported: !!scene.sampleHeightSupported, waitedMs: t - (S.groundSince ?? t)})) {
      for (let i = 0; i < S.bbs.length; i++) if (S.bbs[i].show) S.bbs[i].show = false;
      if (S.selRing) S.selRing.show = false;
      return;
    }
    if (!S.hasGround) S.fallbackShown = true; // drawn on the fallback ground: late real ground eases in
    const a = sim.streets.view(), n = Math.min(a[1], S.bbs.length);
    const fovy = cam.frustum.fovy, cssH = scene.canvas.clientHeight, eye = cam.positionWC;
    // Only residents who could get a figure are candidates (the rest stay icons), in pooled records: no garbage per frame.
    const near = CROWD.simpleM / CROWD.keep; let nc = 0; cands.length = 0;
    const dists = n <= distOf.length ? distOf : new Float32Array(n);
    const gNodes = S.graph.nodes;
    let drawnNow = 0;
    for (let i = 0; i < n; i++) {
      const o = STREET_HEADER_LEN + i * RESIDENT_STRIDE, b = S.bbs[i];
      const followed = i === S.follow;
      // Live real-time population & shelter cap: excess residents stay indoors when population drops or shelter is active.
      if (!followed && i >= S.visibleCap && a[o + 5] !== 2) { if (b.show) b.show = false; continue; }
      // The resident the camera follows stays drawn indoors too (micro scales, ADR 0046).
      const look = lookOf(a[o + 5], a[o + 6]) || (followed ? ['well', 'sick', 'dead'][a[o + 5]] : null);
      if (!look) { if (b.show) b.show = false; continue; }
      drawnNow++;
      const from = a[o + 7], to = a[o + 8], frac = a[o + 9];
      const ax = (gNodes[2 * from] ?? 0) / 10, ay = (gNodes[2 * from + 1] ?? 0) / 10;
      const bx = (gNodes[2 * to] ?? gNodes[2 * from] ?? 0) / 10, by = (gNodes[2 * to + 1] ?? gNodes[2 * from + 1] ?? 0) / 10;
      const [ce, cn] = constrainToCorridor(a[o + 1], a[o + 2], ax, ay, bx, by);
      const baseH = groundAt(from, to, frac);
      const bh = blockHeight(ce, cn);
      let useH = baseH;
      if (bh != null && isFinite(bh)) {
        useH = bh;
        if (followed) S.followH = bh;
      } else if (followed) {
        if (t - S.followSampleAt > 250 && scene.sampleHeightSupported && (wantsTiles() ? tileset() : null)) {
          S.followSampleAt = t;
          const [fLat, fLon] = toLatLon(S.area.lat, S.area.lon, ce, cn);
          const sh = scene.sampleHeight(C.Cartographic.fromDegrees(fLon, fLat), [people, marks, ...exclude()]);
          const targetH = clampStreetElevation(sh, baseH);
          S.followH = S.followH == null ? targetH : S.followH + (targetH - S.followH) * 0.55;
        }
        if (S.followH != null) useH = clampStreetElevation(S.followH, baseH);
      }
      const p = place(ce, cn, useH + 0.05, scratch);
      if (S.nudge && look !== 'dead') {
        S.nudge(i, p); // fx.js: residents run from an impact (presentation only)
        C.Cartesian3.subtract(p, S.origin, diff);
        const [ce2, cn2] = constrainToCorridor(C.Cartesian3.dot(diff, S.east), C.Cartesian3.dot(diff, S.north), ax, ay, bx, by);
        place(ce2, cn2, useH + 0.05, p);
      }
      b.position = p;
      const dist = C.Cartesian3.distance(eye, p); dists[i] = dist;
      if (!followed && dist < near) { const c = candPool[nc] || (candPool[nc] = {id: 0, dist: 0}); c.id = i; c.dist = dist; cands.push(c); nc++; }
      // Up close the followed resident is drawn at true size, not clamped, and not pulled toward the eye.
      const px = followed ? PERSON_M / (2 * Math.max(0.1, dist) * Math.tan(fovy / 2)) * cssH : pixelHeight(PERSON_M, dist, fovy, cssH);
      if (b._eye !== followed) { b._eye = followed; b.eyeOffset = followed ? NO_EYE : EYE; }
      if (b._look !== look) { b._look = look; b.image = imagesBy[b._sex][look]; b._tint = null; }
      if (look === 'dead') { b.width = px; b.height = px * 0.31; } else { b.height = px; b.width = px * 0.42; }
      b.show = true;
    }
    // Who is near enough for a 3D figure (person-figure.js draws them after this update). The
    // followed resident and they lose their flat icon, which keeps its place so taps still find them.
    tiers = figureTiers(cands, budget, tiers);
    // Figures standing next to each other wear different shirts (the followed resident first, then nearest out).
    drawnPool.length = 0;
    for (const id of tiers.keys()) drawnPool.push({id, d: dists[id]});
    if (S.follow >= 0 && S.bbs[S.follow]?.show) drawnPool.push({id: S.follow, d: -1});
    drawnPool.sort((x, y) => x.d - y.d);
    mixShirts(drawnPool.map(({id}) => ({id, p: S.bbs[id].position})), shirts);
    for (let i = 0; i < n; i++) {
      const b = S.bbs[i]; if (!b.show) continue;
      // The flat icon goes only once the 3D figure is really on screen (a figure is a frame late, and unpainted for its first), so nobody flickers out.
      const hidden = i === S.follow || (tiers.has(i) && S.figureDrawn(i, tiers.get(i)));
      const tint = hidden ? 'none' : (b._look === 'sick' ? `sick:${S.pathogen}` : b._look);
      if (b._tint !== tint) { b._tint = tint; b.color = tint === 'none' ? C.Color.TRANSPARENT : iconColour(i, b._look, S.pathogen); }
    }
    if (S.selected >= 0 && S.selRing) {
      const b = S.bbs[S.selected];
      S.selRing.show = !!b?.show && S.selected !== S.follow; // a followed resident needs no ring
      if (b?.show) { S.selRing.position = C.Cartesian3.add(b.position, C.Cartesian3.multiplyByScalar(S.up, PERSON_M / 2, tmp), tmp); S.selRing.width = S.selRing.height = Math.max(28, b.height * 1.5); }
      paintCard(false);
    }
    // Damage and live population banner update twice a second.
    if (t - (S.lastDamage || 0) > 500) {
      S.lastDamage = t; syncDamage(sim.streets.snapshot());
      if (city) {
        const alivePop = Math.max(0, city.population - city.dead);
        const txt = liveBannerText(S.area.name, drawnNow, alivePop, S.sheltered);
        if (txt !== S.lastBanner) { S.lastBanner = txt; ui.banner.textContent = txt; }
      }
    }
  }

  return {
    update, leave,
    setShelter(on) { S.sheltered = !!on; S.lastBanner = ''; },
    get sheltered() { return S.sheltered; },
    get active() { return !!S.area; }, get area() { return S.area; }, get areaId() { return S.area?.id ?? 0; }, get place() { return S.area ? placeOf(S.area) : 0; }, get pathogen() { return S.pathogen; }, get loading() { return !!S.loading; },
    get hasGround() { return S.hasGround; },
    get fallbackGround() { return !!(S.area && S.fallbackShown && !S.hasGround); },
    corridorGroundAtLatLon(lat, lon) {
      if (!S.area || !S.hasGround || !S.graph) return null;
      return nearestGround(...toLocal(S.area.lat, S.area.lon, lat, lon));
    },
    groundHeightAt(localX, localY) {
      if (!S.area || !S.graph) return null;
      const [lat, lon] = toLatLon(S.area.lat, S.area.lon, localX, localY);
      if (scene.sampleHeightSupported && (wantsTiles() ? tileset() : null)) {
        const sh = scene.sampleHeight(C.Cartographic.fromDegrees(lon, lat), [people, marks, ...exclude()]);
        if (typeof sh === 'number' && isFinite(sh)) return sh;
      }
      return S.heights?.[0] ?? 0;
    },
    get selected() { return S.selected; }, get graph() { return S.graph; },
    snapshot: () => S.area ? sim.streets.snapshot() : null,
    // Screen positions (CSS px) of the residents on screen, for tests and debugging.
    onScreen() {
      const out = [], win = new C.Cartesian2();
      for (let i = 0; i < S.bbs.length; i++) {
        const b = S.bbs[i]; if (!b.show) continue;
        const mid = C.Cartesian3.add(b.position, C.Cartesian3.multiplyByScalar(S.up, PERSON_M / 2, tmp), tmp);
        if (C.SceneTransforms.worldToWindowCoordinates(scene, mid, win) && win.x > 0 && win.y > 0 && win.x < scene.canvas.clientWidth && win.y < scene.canvas.clientHeight) out.push({id: i, x: win.x, y: win.y, look: b._look});
      }
      return out;
    },
    select: openCard, close: closeCard,
    // Micro scales (ADR 0046): the resident the camera follows (-1 for none).
    follow(id) { if (S.follow !== id) { S.follow = id; S.followH = null; S.followSampleAt = 0; } },
    // Middle of resident `id`'s figure (Earth-fixed) into `out`; false when not drawn.
    positionOf(id, out) {
      const b = S.bbs[id]; if (!b || !b.show) return false;
      C.Cartesian3.add(b.position, C.Cartesian3.multiplyByScalar(S.up, PERSON_M / 2, tmp), out); return true;
    },
    // Feet of resident `id` (Earth-fixed, on the ground) into `out`; false when not drawn.
    footOf(id, out) { const b = S.bbs[id]; if (!b || !b.show) return false; C.Cartesian3.clone(b.position, out); return true; },
    lookOf(id) { return S.bbs[id]?._look ?? null; },
    // 'female' or 'male' (from the Rust card, read once per street); null for no such resident.
    sexOf(id) { return S.bbs[id]?._sex ?? null; },
    // Resident `id`'s shirt (an index into the palette): neighbours wear different ones.
    shirtOf: shirt,
    // A resident's flat icon (for tests): shown, its colour (alpha 0 while a 3D figure stands there).
    iconOf(id) { const b = S.bbs[id]; return b ? {shown: b.show, look: b._look, sex: b._sex, rgba: b.color ? [b.color.red, b.color.green, b.color.blue, b.color.alpha] : null} : null; },
    // Nearby residents drawn as 3D figures: Map id -> 'full' | 'simple' (streets picks, person-figure draws).
    tiers: () => tiers, budget,
    // Primitives the ground sampling must look through (the 3D figures).
    excludeFromGround(f) { exclude = f; },
    // person-figure.js: is resident `id`'s 3D figure of this tier on screen? (their flat icon stays until it is)
    figureProbe(f) { S.figureDrawn = f; },
    // fx.js: f(id, position) may move a resident's drawn position (in place) this frame.
    nudge(f) { S.nudge = f; },
    healthOf(id) { const a = sim.streets.view(); return id >= 0 && id < a[1] ? a[STREET_HEADER_LEN + id * RESIDENT_STRIDE + 5] : 0; },
    // A line of micro-scale counts under the card.
    setNote(text) { if (ui.note.textContent !== text) { ui.note.textContent = text; ui.note.hidden = !text; } },
    onClose(f) { S.closeHooks.push(f); },
    onSelect(f) { S.selectHooks.push(f); },
  };
}
