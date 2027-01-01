// Plague layer on the real Earth (ADR 0044, ADR 0050): arm a power, tap anywhere, watch the Rust
// planet simulation spread it over the whole Earth's places. Near Earth, Cesium draws every place as
// one dot in a single PointPrimitiveCollection (a density layer, not thousands of entities), with
// arcs only for live air spread; spaceLayer() draws the same places on the three.js Earth once the
// camera is out in space, so the outbreak stays visible at every zoom.
import {STATUS} from './sim.js';
import {PATHOGEN_NAMES, PATHOGEN_INFO} from './pathogen-rules.js';
import {iconHtml} from './icons.js';

export const DAY_RATES = [0, 1, 4];        // simulated days per real second: paused, 1x, 4x
const SPEED_LABELS = ['Paused', '1 day per second', '4 days per second'];
const fmt = n => n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : `${Math.round(n)}`;
// How hard a place is hit, in FIELD_STEPS steps of its infected share (0 = not infected).
export const FIELD_STEPS = 8;
export const fieldLevel = (infected, population) => infected > 0 ? Math.max(1, Math.ceil(FIELD_STEPS * Math.sqrt(Math.min(1, infected / Math.max(1, population))))) : 0;
// Dot style for one place: [kind, size px]. Kinds: 0 quiet, 1 infected, 2 dead (outbreak passed),
// 3 disaster, 4 immune. Bigger metros draw bigger; an outbreak grows the dot with its share.
export function dotStyle(p, metro) {
  const base = 1.6 + Math.min(3.4, Math.max(0, Math.log10(Math.max(1, metro) / 2e4)) * 1.3);
  if (p.disasterDays > 0) return [3, base + 5];
  const level = fieldLevel(p.infected, p.population);
  if (level > 0) return [1, base + 2.5 + level * 1.1];
  if (p.dead > 0) return [2, base + 1.5];
  if (p.immune) return [4, base + 0.5];
  return [0, base];
}
// Air spread shows as an arc for this many days after it flew.
export const FLIGHT_SHOW_DAYS = 10;
// Most place names drawn at once (the worst-hit places, then disasters).
export const MAX_LABELS = 5;

export function initPlague({C, viewer, sim, toast, onCast = () => {}, onCollapse = () => {}}) {
  const scene = viewer.scene, T = sim.places;
  const ui = {
    dock: document.getElementById('powers'), status: document.getElementById('status'),
    day: document.getElementById('st-day'), level: document.getElementById('st-level'),
    infected: document.getElementById('st-infected'), dead: document.getElementById('st-dead'),
    reach: document.getElementById('st-reach'), reachSub: document.getElementById('st-reach-sub'), reachMore: document.getElementById('st-reach-more'), feed: document.getElementById('st-feed'),
    speed: document.getElementById('speed'),
    hint: document.getElementById('hint'), hintText: document.getElementById('hint-text'), picker: document.getElementById('pathogens'),
  };
  const state = {armed: null, pathogen: 'virus', rate: 1, acc: 0, started: false, snap: sim.snapshot(), casts: []};
  const nameOf = id => sim.placeLabel(id) || `Place ${id}`;
  const shortName = id => T.names[id - 1] || `Place ${id}`;

  // ---- density layer: one dot per place ----
  const RED = C.Color.fromCssColorString('#ff3b3b'), ORANGE = C.Color.ORANGE;
  const KIND_COLOR = [C.Color.WHITE.withAlpha(0.32), RED.withAlpha(0.95), C.Color.fromCssColorString('#a01818').withAlpha(0.9), ORANGE.withAlpha(0.95), C.Color.fromCssColorString('#7fe0d0').withAlpha(0.6)];
  const dots = scene.primitives.add(new C.PointPrimitiveCollection({blendOption: C.BlendOption.TRANSLUCENT}));
  const pos = [], dot = [], styleKey = new Int32Array(T.count).fill(-1);
  for (let i = 0; i < T.count; i++) {
    pos.push(C.Cartesian3.fromDegrees(T.lon[i], T.lat[i], 1500));
    dot.push(dots.add({position: pos[i], pixelSize: 2, color: KIND_COLOR[0], outlineWidth: 0, disableDepthTestDistance: Number.POSITIVE_INFINITY}));
  }
  // Dots draw over the photoreal tiles (no depth test), so hide the ones behind the planet. Quiet dots
  // also hide close to the ground, where the streets take over.
  const visible = new Uint8Array(T.count);
  let lastCam = null, close = false, lastOccAt = 0, hasAlertDots = false;
  function occlude(force = false) {
    const cam = viewer.camera.positionWC;
    const height = viewer.camera.positionCartographic.height;
    const minSq = Math.max(25, (height * 0.005) ** 2);
    const now = performance.now();
    if (!force && lastCam && (now - lastOccAt < 110 || C.Cartesian3.distanceSquared(cam, lastCam) < minSq)) return;
    lastOccAt = now;
    lastCam = C.Cartesian3.clone(cam, lastCam);
    close = height < 1.5e5;
    if (close && !hasAlertDots) {
      if (dots.show) dots.show = false;
      declutter();
      return;
    }
    if (!dots.show) dots.show = true;
    const occ = new C.EllipsoidalOccluder(C.Ellipsoid.WGS84, cam);
    for (let i = 0; i < T.count; i++) visible[i] = occ.isPointVisible(pos[i]) ? 1 : 0;
    applyShow();
    declutter();
  }
  // Labels in priority order (worst hit first); one that would overlap a label already shown
  // stays hidden, so neighbouring towns never print over each other.
  const scratch = new C.Cartesian2();
  function declutter() {
    const shown = [];
    for (const l of labels) {
      l.show = false;
      if (!(l.id > 0 && visible[l.id - 1] === 1)) continue;
      const at = scene.cartesianToCanvasCoordinates(l.position, scratch);
      if (!at) continue;
      const w = 7.5 * l.text.length;
      if (shown.some(o => Math.abs(o.y - at.y) < 28 && Math.abs(o.x - at.x) < (o.w + w) / 2 + 16)) continue;
      shown.push({x: at.x, y: at.y, w}); l.show = true;
    }
  }
  function applyShow() {
    for (let i = 0; i < T.count; i++) {
      const want = visible[i] === 1 && !(close && styleKey[i] < 1000);
      if (dot[i].show !== want) dot[i].show = want;
    }
  }

  // ---- labels: the worst-hit places only (dark glass pill badges, crisp on iOS/Metal) ----
  const LABEL_BG = C.Color.fromCssColorString('rgba(10,14,24,0.88)');
  const labelColl = scene.primitives.add(new C.LabelCollection());
  const labels = Array.from({length: MAX_LABELS}, () => Object.assign(labelColl.add({show: false, text: ' ', font: '600 13px -apple-system, system-ui, sans-serif',
    fillColor: C.Color.WHITE, style: C.LabelStyle.FILL, showBackground: true, backgroundColor: LABEL_BG, backgroundPadding: new C.Cartesian2(8, 5), pixelOffset: new C.Cartesian2(0, -18),
    horizontalOrigin: C.HorizontalOrigin.CENTER, verticalOrigin: C.VerticalOrigin.CENTER,
    disableDepthTestDistance: Number.POSITIVE_INFINITY}), {id: 0}));
  function placeLabel(p) {
    const name = shortName(p.id);
    if (p.disasterDays > 0) return `${name} · ${p.disaster}`;
    if (p.infected > 0) return `${name} · ${fmt(p.infected)} sick`;
    return name;
  }

  // ---- air spread: an arc per recent flight, with a dot travelling along it ----
  const lines = scene.primitives.add(new C.PolylineCollection());
  const travellers = scene.primitives.add(new C.PointPrimitiveCollection());
  const arcs = new Map(); // "day-from-to" -> {line, pts, dot}
  function arcPoints(a, b) {
    const g = new C.EllipsoidGeodesic(C.Cartographic.fromDegrees(T.lon[a - 1], T.lat[a - 1]), C.Cartographic.fromDegrees(T.lon[b - 1], T.lat[b - 1]));
    const pts = [];
    for (let i = 0; i <= 40; i++) { const t = i / 40, p = g.interpolateUsingFraction(t); pts.push(C.Cartesian3.fromRadians(p.longitude, p.latitude, Math.sin(Math.PI * t) * g.surfaceDistance * 0.12 + 2e4)); }
    return pts;
  }
  const GROUNDED_ARC = C.Color.fromCssColorString('#fbbf24').withAlpha(0.24);
  const LIVE_ARC = RED.withAlpha(0.8);
  let planetCoupling = { airSpreadPermille: 1000, airSpreadMultiplier: 1.0, habitability: 'breathable' };
  function syncFlights(s) {
    const live = new Set();
    const grounded = planetCoupling.airSpreadPermille <= 0;
    const arcColor = grounded ? GROUNDED_ARC : LIVE_ARC;
    const dotColor = grounded ? C.Color.fromCssColorString('#fbbf24') : RED;
    for (const f of s.flights) {
      if (s.day - f.day > FLIGHT_SHOW_DAYS) continue;
      const k = `${f.day}-${f.from}-${f.to}`; live.add(k);
      if (arcs.has(k)) continue;
      const pts = arcPoints(f.from, f.to);
      arcs.set(k, {pts, line: lines.add({positions: pts, width: 2.2, material: C.Material.fromType('Color', {color: arcColor})}),
        dot: travellers.add({position: pts[0], pixelSize: 6, color: dotColor, outlineColor: C.Color.WHITE, outlineWidth: 1, disableDepthTestDistance: Number.POSITIVE_INFINITY}), seed: f.from * 0.13});
    }
    for (const [k, a] of arcs) if (!live.has(k)) { lines.remove(a.line); travellers.remove(a.dot); arcs.delete(k); }
  }
  const here = new C.Cartesian3();
  let flightPhase = 0;
  let lastFlightT = performance.now();
  function habitabilityOutline() {
    if (planetCoupling.habitability === 'hostile' || planetCoupling.habitability === 'crushed') {
      return [C.Color.fromCssColorString('#fb7185'), 1.5];
    }
    if (planetCoupling.habitability === 'thin_air') {
      return [C.Color.fromCssColorString('#fbbf24'), 1.5];
    }
    return [C.Color.TRANSPARENT, 0];
  }
  function setPlanetCoupling(c) {
    planetCoupling = c
      ? {
          airSpreadPermille: c.airSpreadPermille ?? 1000,
          airSpreadMultiplier: c.airSpreadMultiplier ?? 1,
          habitability: c.habitability || 'breathable',
        }
      : { airSpreadPermille: 1000, airSpreadMultiplier: 1.0, habitability: 'breathable' };
    const grounded = planetCoupling.airSpreadPermille <= 0;
    for (const a of arcs.values()) {
      a.line.material.uniforms.color = grounded ? GROUNDED_ARC : LIVE_ARC;
      a.dot.color = grounded ? C.Color.fromCssColorString('#fbbf24') : RED;
    }
    const [outline, outlineW] = habitabilityOutline();
    for (let i = 0; i < T.count; i++) {
      const isHot = styleKey[i] >= 1000;
      dot[i].outlineColor = isHot ? outline : C.Color.TRANSPARENT;
      dot[i].outlineWidth = isHot ? outlineW : 0;
    }
  }
  scene.preRender.addEventListener(() => {
    const nowT = performance.now();
    const dt = Math.min(0.1, Math.max(0, (nowT - lastFlightT) / 1000));
    lastFlightT = nowT;
    occlude();
    if (!arcs.size) return;
    const mult = Math.max(0, planetCoupling.airSpreadMultiplier);
    flightPhase = (flightPhase + (dt * mult) / 2.6) % 1;
    const occ = new C.EllipsoidalOccluder(C.Ellipsoid.WGS84, viewer.camera.positionWC);
    for (const a of arcs.values()) {
      const f = (flightPhase + a.seed) % 1, i = f * (a.pts.length - 1), j = Math.floor(i);
      a.dot.position = C.Cartesian3.lerp(a.pts[j], a.pts[Math.min(a.pts.length - 1, j + 1)], i - j, here);
      a.dot.show = occ.isPointVisible(a.dot.position) && mult > 0;
    }
  });

  // ---- casting ----
  // Each power says what it does while it is armed, in the hint bar above the dock.
  const POWERS = {
    outbreak: {verb: 'Outbreak', run: (lat, lon) => sim.castOutbreak(lat, lon, PATHOGEN_INFO[state.pathogen].tag),
      hint: 'Tap any place to start a disease there. It spreads to the towns around it, and flies between big cities.'},
    disaster: {verb: 'Disaster', run: (lat, lon) => sim.disaster(lat, lon, 0),
      hint: 'Tap a place to strike the nearest town with an earthquake, storm, fire or flood that fits its climate.'},
    aid: {verb: 'Aid', run: (lat, lon) => sim.aid(lat, lon),
      hint: 'Tap a place to send doctors and supplies there. It cures the outbreak in the towns around it and calms the streets.'},
  };
  // What an Outbreak spreads (ADR 0048): a campaign always casts the virus its balance is tuned for, so the picker only shows in the sandbox.
  const canPick = () => state.armed === 'outbreak' && !sim.goals?.();
  for (const n of PATHOGEN_NAMES) {
    const i = PATHOGEN_INFO[n], b = document.createElement('button');
    b.type = 'button'; b.dataset.pathogen = n; b.setAttribute('role', 'radio'); b.title = `${i.label}: ${i.blurb} Best counter: ${i.controlLever}.`;
    b.innerHTML = `<span class="ico">${iconHtml(n, i.icon)}</span>${i.label}`;
    ui.picker.appendChild(b);
  }
  function showHint() {
    ui.hintText.innerHTML = '';
    const b = document.createElement('b'); b.textContent = POWERS[state.armed].verb;
    if (canPick()) {
      const i = PATHOGEN_INFO[state.pathogen], r = document.createElement('span'); r.id = 'pathogen-blurb';
      r.textContent = `${i.label}: ${i.blurb} Best counter: ${i.controlLever}. Tap Earth to seed.`;
      ui.hintText.append(b, r);
    } else ui.hintText.append(b, POWERS[state.armed].hint);
    ui.picker.hidden = !canPick();
    for (const x of ui.picker.children) x.setAttribute('aria-checked', String(x.dataset.pathogen === state.pathogen));
  }
  ui.picker.addEventListener('click', e => { const b = e.target.closest('button[data-pathogen]'); if (b) { state.pathogen = b.dataset.pathogen; showHint(); } });
  // Toggling the armed power again (or Cancel, or Escape) disarms it; arm(null) always disarms.
  function arm(name) {
    state.armed = name && state.armed !== name ? name : null;
    for (const b of ui.dock.querySelectorAll('button[data-power]')) { const on = b.dataset.power === state.armed; b.classList.toggle('armed', on); b.setAttribute('aria-pressed', String(on)); }
    document.body.classList.toggle('arming', !!state.armed);
    ui.hint.hidden = !state.armed;
    ui.picker.hidden = true;
    if (state.armed) { ui.hint.dataset.power = state.armed; showHint(); }
  }
  ui.dock.addEventListener('click', e => { const b = e.target.closest('button[data-power]'); if (b) arm(b.dataset.power); });
  document.getElementById('hint-cancel').addEventListener('click', () => arm(null));
  function showSpeed() {
    ui.speed.textContent = ['▶︎', '1×', '4×'][state.rate];
    ui.speed.setAttribute('aria-label', `Speed: ${SPEED_LABELS[state.rate]}. Tap to change.`);
    ui.speed.title = `${SPEED_LABELS[state.rate]} (tap to change)`;
    ui.speed.classList.toggle('paused', state.rate === 0);
  }
  ui.speed.addEventListener('click', () => {
    state.rate = (state.rate + 1) % DAY_RATES.length;
    if (state.rate > 0 && (state.snap.infected > 0 || state.snap.disasters > 0)) state.started = true;
    showSpeed();
  });
  showSpeed();

  // A cast lands on the real place nearest the tap (Rust decides; on open ocean the nearest coast or island).
  function castAt(lat, lon) {
    if (!state.armed) return false;
    const power = state.armed, placeId = POWERS[power].run(lat, lon);
    if (!(placeId >= 1 && placeId <= T.count)) { arm(null); toast('Not enough points for that power yet.'); return false; } // refused by campaign rules
    const km = Math.round(greatCircleKm(lat, lon, T.lat[placeId - 1], T.lon[placeId - 1]));
    markCast(power, lat, lon, placeId, km);
    state.started = true; if (state.rate === 0) ui.speed.click();
    arm(null);
    const verb = power === 'outbreak' && state.pathogen !== 'virus' && !sim.goals?.() ? `${PATHOGEN_INFO[state.pathogen].label} outbreak` : POWERS[power].verb;
    toast(km > 60 ? `${verb} hits ${nameOf(placeId)}, the nearest town (${km.toLocaleString()} km away)` : `${verb} hits ${nameOf(placeId)}`, 3600);
    refresh();
    onCast(power, lat, lon, placeId);
    for (const f of castHooks) f(power, lat, lon, placeId);
    return true;
  }
  function markCast(power, lat, lon, placeId, km) {
    const color = power === 'aid' ? C.Color.fromCssColorString('#5be3a0') : power === 'disaster' ? ORANGE : RED;
    const born = performance.now(), at = C.Cartesian3.fromDegrees(lon, lat, 300);
    let occ = null, occFrame = -1;
    const facing = new C.CallbackProperty(() => {
      if (occFrame !== scene.frameState.frameNumber) { occFrame = scene.frameState.frameNumber; occ = new C.EllipsoidalOccluder(C.Ellipsoid.WGS84, viewer.camera.positionWC); }
      return occ.isPointVisible(at);
    }, false);
    const ents = [viewer.entities.add({position: at,
      point: {show: facing, pixelSize: new C.CallbackProperty(() => 8 + 4 * Math.abs(Math.sin((performance.now() - born) / 360)), false), color: color.withAlpha(0.95), outlineColor: C.Color.WHITE, outlineWidth: 1.5, disableDepthTestDistance: Number.POSITIVE_INFINITY}})];
    if (km > 60) ents.push(viewer.entities.add({polyline: {positions: C.Cartesian3.fromDegreesArray([lon, lat, T.lon[placeId - 1], T.lat[placeId - 1]]), width: 2, arcType: C.ArcType.GEODESIC,
      material: new C.PolylineDashMaterialProperty({color: color.withAlpha(0.85), dashLength: 14}), clampToGround: false}}));
    state.casts.push({power, lat, lon, placeId, ents, born});
    if (state.casts.length > 6) for (const e of state.casts.shift().ents) viewer.entities.remove(e);
  }

  const handler = new C.ScreenSpaceEventHandler(scene.canvas);
  handler.setInputAction(click => {
    if (!state.armed) return;
    let p = scene.pickPositionSupported ? scene.pickPosition(click.position) : undefined;
    if (!p || !isFinite(p.x)) p = viewer.camera.pickEllipsoid(click.position, C.Ellipsoid.WGS84);
    if (!p) { toast('Tap on the Earth itself.'); return; }
    const g = C.Cartographic.fromCartesian(p);
    castAt(C.Math.toDegrees(g.latitude), C.Math.toDegrees(g.longitude));
  }, C.ScreenSpaceEventType.LEFT_CLICK);

  // ---- clock + HUD ----
  function refresh() {
    const s = state.snap = sim.snapshot();
    const hot = [];
    let anyAlert = false;
    const [habOutline, habOutlineW] = habitabilityOutline();
    for (let i = 0; i < T.count; i++) {
      const o = i * 6, flags = s.data[o + 4];
      const p = {population: s.data[o], infected: s.data[o + 1], dead: s.data[o + 2], disasterDays: s.data[o + 3], immune: (flags & 8) !== 0};
      const [kind, size] = dotStyle(p, T.metro[i]), key = kind * 1000 + Math.round(size * 10);
      if (kind > 0) anyAlert = true;
      if (key !== styleKey[i]) {
        styleKey[i] = key; dot[i].color = KIND_COLOR[kind]; dot[i].pixelSize = size;
        dot[i].outlineColor = kind > 0 ? habOutline : C.Color.TRANSPARENT;
        dot[i].outlineWidth = kind > 0 ? habOutlineW : 0;
        const want = visible[i] === 1 && !(close && kind === 0);
        if (dot[i].show !== want) dot[i].show = want;
      }
      if (p.infected > 0 || p.disasterDays > 0) hot.push(i);
    }
    hasAlertDots = anyAlert;
    if (hasAlertDots && !dots.show) { dots.show = true; occlude(true); }
    // Disasters first, then the most people sick.
    hot.sort((a, b) => (s.data[b * 6 + 3] > 0) - (s.data[a * 6 + 3] > 0) || s.data[b * 6 + 1] - s.data[a * 6 + 1] || a - b);
    labels.forEach((l, k) => {
      const i = hot[k];
      l.id = i === undefined ? 0 : i + 1;
      if (!l.id) { l.show = false; return; }
      const p = s.place(l.id);
      l.position = C.Cartesian3.fromDegrees(T.lon[i], T.lat[i], 1500);
      l.text = placeLabel(p); l.fillColor = p.disasterDays > 0 ? ORANGE : C.Color.WHITE;
    });
    declutter();
    syncFlights(s);
    ui.day.textContent = `Day ${s.day}`;
    ui.level.textContent = s.status; ui.status.dataset.level = s.statusLevel;
    ui.infected.textContent = fmt(s.infected); ui.dead.textContent = fmt(s.dead);
    ui.reach.textContent = s.placesReached.toLocaleString();
    ui.reachSub.textContent = s.placesReached === 1 ? 'place' : 'places'; ui.reachMore.textContent = ` · ${s.countriesReached} ${s.countriesReached === 1 ? 'country' : 'countries'} · ${s.continentsReached} ${s.continentsReached === 1 ? 'continent' : 'continents'}`;
    if (s.statusLevel === 3 && !state.collapsed) { state.collapsed = true; onCollapse(s); }
    for (const ev of sim.newEvents(s.eventCount).slice(-3)) {
      const li = document.createElement('li'); li.textContent = describe(ev); ui.feed.prepend(li);
      while (ui.feed.children.length > 3) ui.feed.lastChild.remove();
    }
  }
  function describe(ev) {
    const d = ev.detail.replace(/_/g, ' ');
    return `Day ${ev.day} · ${d.length > 70 || d.includes('{') ? ev.kind.replace(/_/g, ' ') : d}`;
  }
  let lastTick = performance.now();
  // hold: a hit-stop (fx.js) freezes the clock for a beat; the held time is skipped, not caught up.
  function tick(hold = false) {
    const now = performance.now(), dt = Math.min(1, (now - lastTick) / 1000); lastTick = now;
    if (hold) return;
    if (!state.started || !DAY_RATES[state.rate] || state.snap.statusLevel === 3) return;
    state.acc += dt * DAY_RATES[state.rate];
    const days = Math.floor(state.acc);
    if (days > 0) { state.acc -= days; sim.step(days); refresh(); }
  }
  function clearCasts() { for (const c of state.casts) for (const e of c.ents) viewer.entities.remove(e); }
  // A fresh world: same seed, no casts, clock stopped until the next cast.
  function reset() {
    arm(null);
    sim.reset();
    clearCasts();
    Object.assign(state, {casts: [], started: false, acc: 0, collapsed: false});
    ui.feed.innerHTML = '';
    setPlanetCoupling(null);
    refresh();
    for (const f of resetHooks) f('reset');
  }
  // Continue a saved game (ADR 0047): Rust replays the save; the layer redraws from the new state.
  // Returns sim.load's {ok} or {error}; a refused load leaves the running world as it was.
  function resume(bytes, savedCasts = []) {
    const r = sim.load(bytes);
    if (r.error) return r;
    arm(null);
    clearCasts();
    Object.assign(state, {casts: [], acc: 0, collapsed: false, started: false});
    ui.feed.innerHTML = '';
    const s = sim.snapshot();
    // Anything already happening (even on day 0) means the clock was running.
    if (s.day > 0 || s.infected > 0 || s.disasters > 0) state.started = true;
    // Redraw patient-zero / cast pins after Continue (from saved envelope, or inferred from worst-hit place).
    const restored = Array.isArray(savedCasts) ? savedCasts.filter(c => c && POWERS[c.power] && c.placeId >= 1 && c.placeId <= T.count) : [];
    if (restored.length) {
      for (const c of restored.slice(-6)) markCast(c.power, c.lat, c.lon, c.placeId, 0);
    } else {
      let topInf = -1, topInfN = 0, topDis = -1;
      for (let i = 0; i < T.count; i++) {
        const o = i * 6, inf = s.data[o + 1], dis = s.data[o + 3];
        if (inf > topInfN) { topInfN = inf; topInf = i; }
        if (dis > 0 && topDis < 0) topDis = i;
      }
      if (topInf >= 0) markCast('outbreak', T.lat[topInf], T.lon[topInf], topInf + 1, 0);
      if (topDis >= 0) markCast('disaster', T.lat[topDis], T.lon[topDis], topDis + 1, 0);
    }
    if (sim.exo?.getPlanetEnv) setPlanetCoupling(sim.exo.getPlanetEnv());
    refresh();
    for (const f of resetHooks) f('resume');
    return r;
  }
  // Layers that keep their own copy of the world (streets.js) start over with it.
  const resetHooks = [], castHooks = [];
  const onReset = f => { resetHooks.push(f); };
  const addCastHook = f => { castHooks.push(f); };
  occlude();
  refresh();
  // Campaign hooks (goals.js): run the clock before any cast, stop it when a campaign ends.
  const setRate = r => { if (state.rate !== r) { state.rate = (r + DAY_RATES.length - 1) % DAY_RATES.length; ui.speed.click(); } };
  const start = (keepRate = false) => { state.started = true; if (!keepRate && state.rate === 0) setRate(1); refresh(); };
  // A cast Rust accepted outside castAt (the Body dock): start the clock, refresh, and tell the cast hooks
  // (missions, goals) so it counts like a globe cast, without the globe marker or camera flight.
  // meta.source = 'body' tells hooks this was no armed Globe power (missions skips Globe bonus effects for it).
  const acceptCast = (power, lat, lon, placeId) => { start(); for (const f of castHooks) f(power, lat, lon, placeId, {source: 'body'}); };
  return {tick, castAt, arm, reset, resume, onReset, onCast: addCastHook, start, acceptCast, setRate, refresh, nameOf, setPlanetCoupling,
    get planetCoupling() { return planetCoupling; },
    get rate() { return state.rate; }, get dayRate() { return DAY_RATES[state.rate] ?? 0; }, get paused() { return DAY_RATES[state.rate] === 0; },
    get armed() { return state.armed; }, get reached() { return state.snap.placesReached; }, get snapshot() { return state.snap; },
    get casts() { return state.casts.map(({power, lat, lon, placeId}) => ({power, lat, lon, placeId})); }, get flightArcs() { return arcs.size; }, get dotsShown() { return dots.show ? dot.reduce((n, d) => n + (d.show ? 1 : 0), 0) : 0; }, get hotDots() { return styleKey.reduce((n, k) => n + (k >= 1000 ? 1 : 0), 0); }, get lastCast() { const c = state.casts.at(-1); return c && {power: c.power, lat: c.lat, lon: c.lon, place: c.placeId}; }, get labelled() { return labels.filter(l => l.show).map(l => shortName(l.id)); }, STATUS};
}

export function greatCircleKm(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180, dlat = (lat2 - lat1) * r, dlon = (lon2 - lon1) * r;
  const a = Math.sin(dlat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dlon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Red glow per infected place on the three.js Earth, so the outbreak is visible from space: one
// THREE.Points cloud over every place, coloured from each snapshot (black adds nothing).
export function spaceLayer(THREE, sscene, C) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.45, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  let pts = null, colors = null, last = null;
  return function update(snap, dist, L) {
    const T = snap?.table; if (!T) return;
    if (!pts) {
      const p = new Float32Array(T.count * 3);
      for (let i = 0; i < T.count; i++) { const v = C.Cartesian3.fromDegrees(T.lon[i], T.lat[i], 30000); p.set([v.x, v.y, v.z], i * 3); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
      colors = new Float32Array(T.count * 3); geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      pts = new THREE.Points(geo, new THREE.PointsMaterial({size: 9, sizeAttenuation: false, map: tex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending}));
      sscene.add(pts);
    }
    if (snap !== last) {
      last = snap;
      for (let i = 0; i < T.count; i++) {
        const o = i * 6, pop = Math.max(1, snap.data[o]), inf = snap.data[o + 1];
        const v = inf > 0 ? 0.45 + 0.55 * Math.sqrt(Math.min(1, inf / pop * 8)) : snap.data[o + 2] > 0 ? 0.12 : 0;
        colors[i * 3] = v; colors[i * 3 + 1] = v * 0.18; colors[i * 3 + 2] = v * 0.14;
      }
      pts.geometry.attributes.color.needsUpdate = true;
    }
    pts.visible = L < 13.5;
    pts.material.opacity = 1 - Math.min(1, Math.max(0, (L - 12) / 1.5));
  };
}
