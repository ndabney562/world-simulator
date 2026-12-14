// Plague layer on the real Earth (ADR 0044): arm a power, tap anywhere, watch the Rust planet
// simulation spread it. Cesium draws the layer near Earth; spaceLayer() draws it on the three.js
// Earth once the camera is out in space, so the outbreak stays visible at every zoom.
import {STATUS} from './sim.js';
import {PATHOGEN_NAMES, PATHOGEN_INFO} from './pathogen-rules.js';

export const DAY_RATES = [0, 1, 4];        // simulated days per real second: paused, 1x, 4x
const SPEED_LABELS = ['Paused', '1 day per second', '4 days per second'];
const fmt = n => n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : `${Math.round(n)}`;
// Discs grow in FIELD_STEPS fixed steps: Cesium builds ground geometry asynchronously, so a radius
// that changed every sim tick was rebuilt before any build finished and never drew.
export const FIELD_STEPS = 8;
export const fieldLevel = (infected, population) => infected > 0 ? Math.max(1, Math.ceil(FIELD_STEPS * Math.sqrt(Math.min(1, infected / Math.max(1, population))))) : 0;
export const fieldRadiusM = (infected, population) => { const l = fieldLevel(infected, population); return l ? 45e3 + 900e3 * l / FIELD_STEPS : 0; };

export function initPlague({C, viewer, sim, toast, cityNames, onCast = () => {}, onCollapse = () => {}}) {
  const scene = viewer.scene;
  const ui = {
    dock: document.getElementById('powers'), status: document.getElementById('status'),
    day: document.getElementById('st-day'), level: document.getElementById('st-level'),
    infected: document.getElementById('st-infected'), dead: document.getElementById('st-dead'),
    cities: document.getElementById('st-cities'), feed: document.getElementById('st-feed'),
    speed: document.getElementById('speed'),
    hint: document.getElementById('hint'), hintText: document.getElementById('hint-text'), picker: document.getElementById('pathogens'),
  };
  // reached: ids of cities the outbreak has infected this run (deaths from disasters do not count; Aid curing a city does not erase it).
  const state = {armed: null, pathogen: 'virus', rate: 1, acc: 0, started: false, snap: sim.snapshot(), casts: [], reached: new Set()};
  const nameOf = id => cityNames[id] || `City ${id}`;
  // Markers draw over the photoreal tiles (no depth test), so hide the ones behind the planet.
  let occ = null, occFrame = -1;
  const facing = pos => new C.CallbackProperty(() => {
    if (occFrame !== scene.frameState.frameNumber) { occFrame = scene.frameState.frameNumber; occ = new C.EllipsoidalOccluder(C.Ellipsoid.WGS84, viewer.camera.positionWC); }
    return occ.isPointVisible(pos);
  }, false);

  // ---- entities per city ----
  const RED = C.Color.fromCssColorString('#ff3b3b'), DARK = C.Color.fromCssColorString('#2a0505');
  const byId = new Map();
  const GOLD = C.Color.fromCssColorString('#ffd23f'), NAVY = C.Color.fromCssColorString('#151b31');
  const active = c => c.disasterDays > 0 || c.infected > 0 || c.dead > 0 || c.immuneDays > 0;
  const shown = facing; // (one occluder per frame, shared)
  const named = (pos, e) => { const f = shown(pos); return new C.CallbackProperty(t => f.getValue(t) && (active(e.c) || viewer.camera.positionCartographic.height < 9e6), false); };
  // Cesium writes label glyphs into a texture atlas as new characters first appear; a glyph first
  // needed mid-run (the "M" of "1.6M sick") could come out blank. One label holding every character
  // the HUD labels use puts them all in the atlas before the run starts.
  viewer.entities.add({position: C.Cartesian3.fromDegrees(0, -89.9, 0), label: {text: `${Object.values(cityNames).join('')}0123456789.KMB·sicklostimmune EarthquakeHurricaneWildfireFlood()-`,
    font: '600 13px -apple-system, system-ui, sans-serif', style: C.LabelStyle.FILL_AND_OUTLINE, outlineWidth: 3, fillColor: C.Color.WHITE.withAlpha(0.004), outlineColor: C.Color.BLACK.withAlpha(0.004)}});
  for (const c of state.snap.cities) {
    const pos = C.Cartesian3.fromDegrees(c.lon, c.lat, 0);
    const e = {c};
    e.field = viewer.entities.add({position: pos, show: false, ellipse: {semiMajorAxis: 1, semiMinorAxis: 1, material: RED.withAlpha(0.3), classificationType: C.ClassificationType.BOTH}});
    e.level = 0;
    const top = C.Cartesian3.fromDegrees(c.lon, c.lat, 400);
    e.pin = viewer.entities.add({position: top,
      // Graphics bar (ADR 0049): small gold pins on a navy ring; from a whole-globe view a calm city shows only its pin, and
      // its name comes back closer in or once something happens there (fewer white labels over the lit globe).
      point: {show: facing(top), pixelSize: 6, color: GOLD, outlineColor: NAVY, outlineWidth: 2, disableDepthTestDistance: Number.POSITIVE_INFINITY},
      label: {show: named(top, e), text: new C.CallbackProperty(() => cityLabel(e.c), false), font: '700 13px ui-rounded, "SF Pro Rounded", -apple-system, system-ui, sans-serif', fillColor: C.Color.WHITE,
        showBackground: true, backgroundColor: NAVY.withAlpha(0.82), backgroundPadding: new C.Cartesian2(7, 4), pixelOffset: new C.Cartesian2(0, -17),
        disableDepthTestDistance: Number.POSITIVE_INFINITY, scaleByDistance: new C.NearFarScalar(2e5, 1.0, 2e7, 0.8)},
    });
    e.ring = viewer.entities.add({position: C.Cartesian3.fromDegrees(c.lon, c.lat, 600), show: false,
      point: {show: facing(top), pixelSize: new C.CallbackProperty(() => 14 + 10 * Math.abs(Math.sin(performance.now() / 260)), false), color: C.Color.ORANGE.withAlpha(0.0),
        outlineColor: C.Color.ORANGE, outlineWidth: 3, disableDepthTestDistance: Number.POSITIVE_INFINITY}});
    byId.set(c.id, e);
  }
  function cityLabel(c) {
    const name = nameOf(c.id);
    if (c.disasterDays > 0) return `${name} · ${c.disaster}`;
    if (c.infected > 0) return `${name} · ${fmt(c.infected)} sick`;
    if (c.dead > 0) return `${name} · ${fmt(c.dead)} lost`;
    if (c.immuneDays > 0) return `${name} · immune`;
    return name;
  }

  // ---- corridors: raised great-circle arcs, red while the outbreak can cross them ----
  const arcs = state.snap.corridors.map(k => {
    const a = byId.get(k.from).c, b = byId.get(k.to).c;
    const g = new C.EllipsoidGeodesic(C.Cartographic.fromDegrees(a.lon, a.lat), C.Cartographic.fromDegrees(b.lon, b.lat));
    const pts = [];
    for (let i = 0; i <= 48; i++) { const t = i / 48, p = g.interpolateUsingFraction(t); pts.push(C.Cartesian3.fromRadians(p.longitude, p.latitude, Math.sin(Math.PI * t) * g.surfaceDistance * 0.12 + 2e4)); }
    const arc = {k, pts};
    arc.line = viewer.entities.add({polyline: {positions: pts, width: new C.CallbackProperty(() => arc.k.carrying ? 3 : 1.2, false),
      material: new C.ColorMaterialProperty(new C.CallbackProperty(() => arc.k.carrying ? RED.withAlpha(0.9) : C.Color.fromCssColorString('#9fd0ff').withAlpha(0.1), false)), arcType: C.ArcType.NONE}});
    const here = new C.Cartesian3();
    arc.traveller = viewer.entities.add({show: false, position: new C.CallbackProperty(() => {
      const f = (performance.now() / 2600 + arc.k.from * 0.13) % 1, i = f * (pts.length - 1), j = Math.floor(i);
      return C.Cartesian3.lerp(pts[j], pts[Math.min(pts.length - 1, j + 1)], i - j, here);
    }, false), point: {show: new C.CallbackProperty(() => !occ || occ.isPointVisible(here), false), pixelSize: 6, color: RED, outlineColor: C.Color.WHITE, outlineWidth: 1, disableDepthTestDistance: Number.POSITIVE_INFINITY}});
    return arc;
  });

  // ---- casting ----
  // Each power says what it does while it is armed, in the hint bar above the dock.
  const POWERS = {
    outbreak: {verb: 'Outbreak', run: (lat, lon) => sim.castOutbreak(lat, lon, PATHOGEN_INFO[state.pathogen].tag),
      hint: 'Tap any place to start a disease there. It travels to other cities along trade and travel routes.'},
    disaster: {verb: 'Disaster', run: (lat, lon) => sim.disaster(lat, lon, 0),
      hint: 'Tap a place to strike the nearest city with an earthquake, storm, fire or flood that fits its climate.'},
    aid: {verb: 'Aid', run: (lat, lon) => sim.aid(lat, lon),
      hint: 'Tap a place to send doctors and supplies to the nearest city. It cures the outbreak there and calms the streets.'},
  };
  // What an Outbreak spreads (ADR 0048): a campaign always casts the virus its balance is tuned for, so the picker only shows in the sandbox.
  const canPick = () => state.armed === 'outbreak' && !sim.goals?.();
  for (const n of PATHOGEN_NAMES) {
    const i = PATHOGEN_INFO[n], b = document.createElement('button');
    b.type = 'button'; b.dataset.pathogen = n; b.setAttribute('role', 'radio'); b.title = `${i.label}: ${i.blurb}`;
    b.innerHTML = `<span class="ico">${i.icon}</span>${i.label}`;
    ui.picker.appendChild(b);
  }
  function showHint() {
    ui.hintText.innerHTML = '';
    const b = document.createElement('b'); b.textContent = POWERS[state.armed].verb;
    if (canPick()) {
      const i = PATHOGEN_INFO[state.pathogen], r = document.createElement('span'); r.id = 'pathogen-blurb';
      r.textContent = `Tap any place to start ${i.label === 'Virus' ? 'a virus' : `a ${i.label.toLowerCase()}`} there. ${i.blurb}`;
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
  ui.speed.addEventListener('click', () => { state.rate = (state.rate + 1) % DAY_RATES.length; showSpeed(); });
  showSpeed();

  function castAt(lat, lon) {
    if (!state.armed) return false;
    const power = state.armed, cityId = POWERS[power].run(lat, lon);
    if (!byId.has(cityId)) { arm(null); toast('Not enough points for that power yet.'); return false; } // refused by campaign rules
    const city = byId.get(cityId).c;
    const km = Math.round(greatCircleKm(lat, lon, city.lat, city.lon));
    markCast(power, lat, lon, cityId, km);
    state.started = true; if (state.rate === 0) ui.speed.click();
    arm(null);
    const verb = power === 'outbreak' && state.pathogen !== 'virus' && !sim.goals?.() ? `${PATHOGEN_INFO[state.pathogen].label} outbreak` : POWERS[power].verb;
    toast(km > 60 ? `${verb} hits ${nameOf(cityId)}, the nearest city (${km.toLocaleString()} km away)` : `${POWERS[power].verb} hits ${nameOf(cityId)}`, 3600);
    refresh();
    onCast(power, lat, lon, cityId);
    return true;
  }
  function markCast(power, lat, lon, cityId, km) {
    const color = power === 'aid' ? C.Color.fromCssColorString('#5be3a0') : power === 'disaster' ? C.Color.ORANGE : RED;
    const city = byId.get(cityId).c, born = performance.now();
    const at = C.Cartesian3.fromDegrees(lon, lat, 300);
    const ents = [viewer.entities.add({position: at,
      point: {show: facing(at), pixelSize: new C.CallbackProperty(() => 10 + 6 * Math.abs(Math.sin((performance.now() - born) / 300)), false), color: color.withAlpha(0.95), outlineColor: C.Color.WHITE, outlineWidth: 2, disableDepthTestDistance: Number.POSITIVE_INFINITY},
      label: {show: facing(at), text: power === 'outbreak' ? 'Patient zero' : POWERS[power].verb, font: '600 12px -apple-system, system-ui, sans-serif', fillColor: color, outlineColor: C.Color.BLACK, outlineWidth: 3, style: C.LabelStyle.FILL_AND_OUTLINE, pixelOffset: new C.Cartesian2(0, 18), disableDepthTestDistance: Number.POSITIVE_INFINITY}})];
    if (km > 60) ents.push(viewer.entities.add({polyline: {positions: C.Cartesian3.fromDegreesArray([lon, lat, city.lon, city.lat]), width: 2, arcType: C.ArcType.GEODESIC,
      material: new C.PolylineDashMaterialProperty({color: color.withAlpha(0.85), dashLength: 14}), clampToGround: false}}));
    state.casts.push({power, lat, lon, cityId, ents, born});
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
    for (const c of s.cities) {
      const e = byId.get(c.id); e.c = c;
      const level = fieldLevel(c.infected, c.population);
      e.field.show = level > 0;
      if (level > 0 && level !== e.level) {
        e.level = level;
        const r = fieldRadiusM(c.infected, c.population);
        e.field.ellipse.semiMajorAxis = r; e.field.ellipse.semiMinorAxis = r;
        e.field.ellipse.material = RED.withAlpha(0.3 + 0.3 * level / FIELD_STEPS);
      }
      e.ring.show = c.disasterDays > 0;
      e.pin.point.color = c.infected > 0 ? RED : c.dead > 0 ? C.Color.fromCssColorString('#ff9b9b') : C.Color.WHITE.withAlpha(0.85);
    }
    const carrying = new Map(s.corridors.map(k => [`${k.from}-${k.to}`, k]));
    for (const a of arcs) { a.k = carrying.get(`${a.k.from}-${a.k.to}`) || a.k; a.traveller.show = a.k.carrying; }
    ui.day.textContent = `Day ${s.day}`;
    ui.level.textContent = s.status; ui.status.dataset.level = s.statusLevel;
    ui.infected.textContent = fmt(s.infected); ui.dead.textContent = fmt(s.dead);
    for (const c of s.cities) if (c.infected > 0) state.reached.add(c.id);
    ui.cities.textContent = `${state.reached.size}/${s.cities.length}`;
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
  // A fresh world: same seed, no casts, clock stopped until the next cast.
  function reset() {
    arm(null);
    sim.reset();
    for (const c of state.casts) for (const e of c.ents) viewer.entities.remove(e);
    Object.assign(state, {casts: [], started: false, acc: 0, collapsed: false, reached: new Set()});
    for (const e of byId.values()) e.level = 0;
    ui.feed.innerHTML = '';
    refresh();
    for (const f of resetHooks) f();
  }
  // Continue a saved game (ADR 0047): Rust replays the save; the layer redraws from the new state.
  // Returns sim.load's {ok} or {error}; a refused load leaves the running world as it was.
  function resume(bytes) {
    const r = sim.load(bytes);
    if (r.error) return r;
    arm(null);
    for (const c of state.casts) for (const e of c.ents) viewer.entities.remove(e);
    Object.assign(state, {casts: [], acc: 0, collapsed: false, reached: new Set(), started: false});
    for (const e of byId.values()) e.level = 0;
    ui.feed.innerHTML = '';
    const s = sim.snapshot();
    // Cities the outbreak ever reached come from the replayed event log (a recovered city is no longer infected or immune).
    for (let i = 0; i < s.eventCount; i++) {
      const e = sim.event(i);
      if (e && (e.kind === 'pandemic_outbreak' || e.kind === 'pandemic_spread')) state.reached.add(e.subject);
    }
    // Anything already happening (even on day 0) means the clock was running.
    if (s.day > 0 || s.infected > 0 || s.disasters > 0) state.started = true;
    refresh();
    for (const f of resetHooks) f();
    return r;
  }
  // Layers that keep their own copy of the world (streets.js) start over with it.
  const resetHooks = [];
  const onReset = f => { resetHooks.push(f); };
  refresh();
  // Campaign hooks (goals.js): run the clock before any cast, stop it when a campaign ends.
  const setRate = r => { if (state.rate !== r) { state.rate = (r + DAY_RATES.length - 1) % DAY_RATES.length; ui.speed.click(); } };
  const start = (keepRate = false) => { state.started = true; if (!keepRate && state.rate === 0) setRate(1); refresh(); };
  return {tick, castAt, arm, reset, resume, onReset, start, setRate, refresh, get armed() { return state.armed; }, get reached() { return state.reached.size; }, get snapshot() { return state.snap; }, STATUS};
}

export function greatCircleKm(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180, dlat = (lat2 - lat1) * r, dlon = (lon2 - lon1) * r;
  const a = Math.sin(dlat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dlon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Red glow per infected city on the three.js Earth, so the outbreak is visible from space.
export function spaceLayer(THREE, sscene, C) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,70,60,1)'); gr.addColorStop(.45, 'rgba(255,40,40,.55)'); gr.addColorStop(1, 'rgba(255,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c), sprites = new Map();
  return function update(snap, dist, L) {
    for (const city of snap.cities) {
      let s = sprites.get(city.id);
      if (!s) {
        s = new THREE.Sprite(new THREE.SpriteMaterial({map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true}));
        const p = C.Cartesian3.fromDegrees(city.lon, city.lat, 30000); s.position.set(p.x, p.y, p.z); sscene.add(s); sprites.set(city.id, s);
      }
      const r = fieldRadiusM(city.infected, city.population);
      s.visible = r > 0 && L < 13.5;
      s.scale.setScalar(Math.max(r * 2.4, dist * 0.012));
      s.material.opacity = 1 - Math.min(1, Math.max(0, (L - 12) / 1.5));
    }
  };
}
