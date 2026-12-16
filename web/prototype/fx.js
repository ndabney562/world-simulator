// Every cast reacts (ADR 0049 item 2): an impact drawn on the real Earth (shockwave rings, a burst of
// fire, spray, debris or spores, a rising column of smoke, steam or mist), a mark left on the ground for
// some game days, camera shake, a short hit-stop, sound (sfx.js), floating numbers when the counts
// jump, glowing infected and burning places, and a spark that travels along the route when the
// outbreak reaches a new place. Residents of a loaded street run from the impact.
// Presentation only (ADR 0008): it reads the planet snapshot, never changes the simulation.
// Everything drawn is pooled in one BillboardCollection and capped (smaller caps on a phone).
import {RECIPES, budget, particleCount, effectKind, effectSizeM, ellipseFromConjugate, pxSize, ringAt, shakeAmp, shakeOffset,
  hitStopMs, markAlpha, jumpLabels, biggestMover, biggestMoverPlace, newlyReached, newlyReachedPlaces, glowList, glowListPlaces, panicPush, panicDone} from './fx-rules.js';

// ---- textures, drawn once on small canvases ----
function canvas(size, draw) { const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size); return c; }
const TEX = {
  ring: () => canvas(256, (g, s) => {
    const r = s / 2;
    const gr = g.createRadialGradient(r, r, r * 0.78, r, r, r);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.84, 'rgba(255,255,255,0.18)'); gr.addColorStop(0.92, 'rgba(255,255,255,0.92)');
    gr.addColorStop(0.97, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  }),
  soft: () => canvas(64, (g, s) => { const r = s / 2, gr = g.createRadialGradient(r, r, 0, r, r, r); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, s, s); }),
  puff: () => canvas(96, (g, s) => {
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 9; i++) {
      const x = s * (0.3 + 0.4 * rnd()), y = s * (0.3 + 0.4 * rnd()), r = s * (0.16 + 0.14 * rnd());
      const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
  }),
  shard: () => canvas(32, g => { g.fillStyle = '#fff'; g.beginPath(); g.moveTo(5, 9); g.lineTo(24, 4); g.lineTo(28, 20); g.lineTo(12, 28); g.closePath(); g.fill(); g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 2; g.stroke(); }),
  spore: () => canvas(48, (g, s) => { const r = s / 2; g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.arc(r, r, r - 2, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(r, r, r * 0.55, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 3; for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; g.beginPath(); g.moveTo(r + Math.cos(a) * r * 0.5, r + Math.sin(a) * r * 0.5); g.lineTo(r + Math.cos(a) * r * 0.9, r + Math.sin(a) * r * 0.9); g.stroke(); } }),
  spark: () => canvas(48, (g, s) => { const r = s / 2, gr = g.createRadialGradient(r, r, 0, r, r, r); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, s, s); g.fillStyle = '#fff'; g.fillRect(r - 1.5, 2, 3, s - 4); g.fillRect(2, r - 1.5, s - 4, 3); }),
  // Arcade-style "!" over a panicking resident (navy outline, yellow fill: look B).
  alarm: () => canvas(64, g => { g.fillStyle = '#ffd23f'; g.strokeStyle = '#151b31'; g.lineWidth = 5; g.beginPath(); g.arc(32, 32, 26, 0, 7); g.fill(); g.stroke(); g.fillStyle = '#151b31'; g.fillRect(28, 14, 8, 23); g.beginPath(); g.arc(32, 46, 5, 0, 7); g.fill(); }),
};

export function initFx({C, viewer, sfx, streets = null, phone = false, plague = null}) {
  const scene = viewer.scene, cam = viewer.camera;
  const B = budget(phone);
  const images = {}; for (const k of Object.keys(TEX)) images[k] = TEX[k]();
  const bbs = scene.primitives.add(new C.BillboardCollection({blendOption: C.BlendOption.TRANSLUCENT}));
  const bolts = scene.primitives.add(new C.PolylineCollection());
  const activeBolts = []; // {line, halo, t0, dur}
  const pool = [];        // free billboards
  let live = 0;           // billboards in use
  const counts = {spreads: 0, effects: 0, sparks: 0, marks: 0, floats: 0, panics: 0, shakes: 0, holds: 0}; // totals, for tests
  function take(tex) {
    let b = pool.pop();
    if (!b) { if (live >= B.billboards) return null; b = bbs.add({show: false, disableDepthTestDistance: Number.POSITIVE_INFINITY}); b._tex = null; }
    if (b._tex !== tex) { b._tex = tex; b.setImage(`fx-${tex}`, images[tex]); }
    b.rotation = 0; b.show = false; live++;
    return b;
  }
  function give(b) { if (!b) return; b.show = false; pool.push(b); live--; }

  // ---- scratch ----
  const win = new C.Cartesian2(), win2 = new C.Cartesian2(), win3 = new C.Cartesian3(), tmp = new C.Cartesian3(), tmp2 = new C.Cartesian3();
  const colorCache = new Map();
  const col = (css, a = 1) => { let c = colorCache.get(css); if (!c) { c = C.Color.fromCssColorString(css); colorCache.set(css, c); } return new C.Color(c.red, c.green, c.blue, a); };
  const scratchColor = new C.Color();
  // Billboards copy the colour they are given, so one scratch colour serves every call (no garbage per frame).
  const setColor = (b, css, a) => {
    let c = colorCache.get(css); if (!c) { col(css); c = colorCache.get(css); }
    scratchColor.red = c.red; scratchColor.green = c.green; scratchColor.blue = c.blue; scratchColor.alpha = Math.max(0, Math.min(1, a));
    b.color = scratchColor;
  };
  let occ = null, occFrame = -1;
  const visible = p => { if (occFrame !== scene.frameState.frameNumber) { occFrame = scene.frameState.frameNumber; occ = new C.EllipsoidalOccluder(C.Ellipsoid.WGS84, cam.positionWC); } return occ.isPointVisible(p); };
  const camH = () => Math.max(1, cam.positionCartographic.height);
  const fovy = () => cam.frustum.fovy ?? cam.frustum.fov;
  const cssH = () => scene.canvas.clientHeight || innerHeight;

  // Effect clock: stops during a hit-stop, so the whole impact freezes for a beat.
  let clock = 0, holdUntil = 0;
  const holding = () => performance.now() < holdUntil;

  // ---- one impact ----
  const effects = [];
  function enu(lat, lon) {
    const c = C.Cartesian3.fromDegrees(lon, lat, 0), m = C.Transforms.eastNorthUpToFixedFrame(c);
    return {c, e: C.Cartesian3.fromElements(m[0], m[1], m[2]), n: C.Cartesian3.fromElements(m[4], m[5], m[6]), u: C.Cartesian3.fromElements(m[8], m[9], m[10])};
  }
  // ENU (in effect sizes) to a world position, into out.
  function at(f, x, y, z, S, out) {
    out.x = f.c.x + (f.e.x * x + f.n.x * y + f.u.x * z) * S;
    out.y = f.c.y + (f.e.y * x + f.n.y * y + f.u.y * z) * S;
    out.z = f.c.z + (f.e.z * x + f.n.z * y + f.u.z * z) * S;
    return out;
  }
  function spawn(kind, lat, lon) {
    const R = RECIPES[kind]; if (!R) return null;
    while (effects.length >= B.effects) endEffect(effects[0]);
    const f = enu(lat, lon), fx = {kind, R, f, t0: clock, parts: [], rings: [], flash: null, lat, lon};
    for (let i = 0; i < R.rings.n; i++) { const b = take('ring'); if (b) fx.rings.push({b, delay: i * R.rings.gap}); }
    fx.flash = take('soft');
    const n = particleCount(R.burst.n, B.particleScale);
    for (let i = 0; i < n; i++) {
      const b = take(R.burst.tex); if (!b) break;
      const a = Math.random() * Math.PI * 2, sp = R.burst.speed * (0.45 + Math.random() * 0.75);
      fx.parts.push({b, type: 'burst', vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: R.burst.up * (0.3 + Math.random() * 0.9), size: R.burst.size * (0.6 + Math.random() * 0.9),
        color: R.burst.colors[i % R.burst.colors.length], delay: Math.random() * 0.12, dur: R.burst.dur * (0.6 + Math.random() * 0.5), spin: (Math.random() - 0.5) * 8, a});
    }
    if (R.column) {
      const m = particleCount(R.column.n, B.particleScale);
      for (let i = 0; i < m; i++) {
        const b = take('puff'); if (!b) break;
        fx.parts.push({b, type: 'column', delay: 0.1 + i * (R.column.dur * 0.45 / m), dur: R.column.dur * 0.55, ox: (Math.random() - 0.5) * 0.12, oy: (Math.random() - 0.5) * 0.12, drift: (Math.random() - 0.5) * 0.2, color: R.column.color, spin: (Math.random() - 0.5) * 0.6});
      }
    }
    fx.end = Math.max(R.rings.dur + R.rings.gap * R.rings.n, R.burst.dur * 1.2 + 0.2, R.column ? R.column.dur + 0.2 : 0);
    effects.push(fx); counts.effects++;
    return fx;
  }
  function endEffect(fx) {
    for (const r of fx.rings) give(r.b);
    for (const p of fx.parts) give(p.b);
    give(fx.flash);
    fx.rings.length = fx.parts.length = 0; fx.flash = null;
    const i = effects.indexOf(fx); if (i >= 0) effects.splice(i, 1);
  }
  function drawEffect(fx) {
    const t = clock - fx.t0, R = fx.R;
    if (t > fx.end) { endEffect(fx); return; }
    const S = effectSizeM(camH()), fy = fovy(), H = cssH(), eye = cam.positionWC;
    const show = visible(fx.f.c);
    const centreWin = show && C.SceneTransforms.worldToWindowCoordinates(scene, fx.f.c, win);
    // shockwave rings, laid on the ground
    for (const r of fx.rings) {
      const ring = ringAt(t - r.delay, R.rings.dur, R.rings.reach);
      if (!ring || !centreWin) { r.b.show = false; continue; }
      const cx = win.x, cy = win.y;
      const ok1 = C.SceneTransforms.worldToWindowCoordinates(scene, at(fx.f, ring.r, 0, 0, S, tmp), win2);
      const ax = win2.x - cx, ay = win2.y - cy;
      const ok2 = C.SceneTransforms.worldToWindowCoordinates(scene, at(fx.f, 0, ring.r, 0, S, tmp), win2);
      if (!ok1 || !ok2) { r.b.show = false; continue; }
      const el = ellipseFromConjugate(ax, ay, win2.x - cx, win2.y - cy);
      const minPx = 10 + 60 * (ring.r / R.rings.reach); // from far out a ring still grows to a readable size
      const k = el.w < minPx ? minPx / Math.max(1, el.w) : 1;
      if (el.w * k > 6 * H) { r.b.show = false; continue; } // passed the camera
      r.b.position = fx.f.c; r.b.width = el.w * k; r.b.height = Math.max(2, el.h * k); r.b.rotation = el.rot;
      setColor(r.b, R.rings.color, ring.alpha * 0.95); r.b.show = true;
    }
    // the flash at the moment of impact
    if (fx.flash) {
      const u = t / 0.5;
      if (u > 1 || !show) fx.flash.show = false;
      else { fx.flash.position = at(fx.f, 0, 0, 0.08, S, tmp); const px = pxSize(S * 1.6, C.Cartesian3.distance(eye, fx.f.c), fy, H, 60, 2.5 * H); fx.flash.width = fx.flash.height = px * (0.6 + 0.8 * u); setColor(fx.flash, R.flash, 1 - u); fx.flash.show = true; }
    }
    // particles: the burst flies out and falls (or rises, for fire), the column rises and spreads
    for (const p of fx.parts) {
      const tp = t - p.delay, u = tp / p.dur;
      if (!show || tp < 0 || u > 1) { p.b.show = false; continue; }
      let size, alpha;
      if (p.type === 'burst') {
        const sw = R.burst.swirl || 0, a = p.a + sw * tp;
        const rad = Math.hypot(p.vx, p.vy) * tp;
        const x = sw ? Math.cos(a) * rad : p.vx * tp, y = sw ? Math.sin(a) * rad : p.vy * tp;
        const z = Math.max(0, p.vz * tp - 0.5 * R.burst.gravity * tp * tp);
        p.b.position = at(fx.f, x, y, z + 0.02, S, tmp2);
        size = p.size * (1 + u * 0.6); alpha = u < 0.15 ? 1 : 1 - (u - 0.15) / 0.85;
        p.b.rotation = p.spin * tp;
        const c = R.burst.colors; setColor(p.b, R.burst.tex === 'soft' && c.length > 2 ? c[Math.min(c.length - 1, Math.floor(u * c.length))] : p.color, alpha);
      } else {
        const z = R.column.rise * 2.2 * (1 - (1 - u) ** 2);
        p.b.position = at(fx.f, p.ox + p.drift * u, p.oy, z + 0.05, S, tmp2);
        size = R.column.size[0] + (R.column.size[1] - R.column.size[0]) * u; alpha = u < 0.15 ? u / 0.15 : 1 - (u - 0.15) / 0.85;
        p.b.rotation = p.spin * tp;
        setColor(p.b, p.color, alpha);
      }
      const px = pxSize(size * S, C.Cartesian3.distance(eye, p.b.position), fy, H, p.type === 'burst' ? 7 : 14, 1.5 * H); // never specks
      p.b.width = p.b.height = px; p.b.show = true;
    }
  }

  // ---- lasting marks: a scar on the ground (real size) and a far sprite so it reads from orbit ----
  const MARK_M = 9000;
  const marks = [];
  function addMark(kind, lat, lon, day) {
    const R = RECIPES[kind]; if (!R.mark) return;
    while (marks.length >= B.marks) dropMark(marks[0]);
    const pos = C.Cartesian3.fromDegrees(lon, lat, 0);
    const ent = viewer.entities.add({position: pos, ellipse: {semiMajorAxis: MARK_M, semiMinorAxis: MARK_M, material: col(R.mark.color, R.mark.alpha), classificationType: C.ClassificationType.BOTH}});
    const far = take('soft');
    const m = {kind, R, ent, far, pos, day, alpha: R.mark.alpha};
    marks.push(m); counts.marks++;
  }
  function dropMark(m) { viewer.entities.remove(m.ent); give(m.far); const i = marks.indexOf(m); if (i >= 0) marks.splice(i, 1); }
  function drawMarks(day) {
    const h = camH(), H = cssH(), fy = fovy();
    for (let i = marks.length - 1; i >= 0; i--) {
      const m = marks[i], a = markAlpha(day - m.day, m.R.mark.days, m.R.mark.alpha);
      if (a <= 0) { dropMark(m); continue; }
      if (a !== m.alpha) { m.alpha = a; m.ent.ellipse.material = col(m.R.mark.color, a); }
      if (!m.far) continue;
      // The far sprite fades in once the real scar is too small to see.
      const realPx = pxSize(2 * MARK_M, C.Cartesian3.distance(cam.positionWC, m.pos), fy, H, 0, 1e6);
      const farA = realPx > 24 ? 0 : (1 - realPx / 24);
      if (farA <= 0 || !visible(m.pos)) { m.far.show = false; continue; }
      m.far.position = m.pos; m.far.width = m.far.height = Math.max(12, Math.min(30, 12 + h / 1e6));
      setColor(m.far, m.R.mark.color, Math.min(1, a * 1.6) * farA); m.far.show = true;
    }
  }

  // ---- glowing places and the next to fall ----
  const glows = new Map(); // id -> billboard
  const posOf = new Map();
  const placeOf = (snap, id) => (snap?.place ? snap.place(id) : snap?.cities?.find(c => c.id === id)) || null;
  const cityPos = c => { let p = posOf.get(c.id); if (!p) { p = C.Cartesian3.fromDegrees(c.lon, c.lat, 2000); posOf.set(c.id, p); } return p; };
  let glowSnap = null, glowCache = [], glowById = new Map(), glowWant = new Set();
  const EMPTY = new Set();
  const GLOW = {sick: '#ff3b3b', fire: '#ff8a1f', disaster: '#ffb347', next: '#ffd23f'};
  function drawGlows(snap, now) {
    const h = camH();
    const fade = Math.min(1, Math.max(0, (h - 30e3) / 120e3)); // gone near the ground, where the city itself shows
    // The list changes only with the snapshot (a few times a second), not every frame.
    if (snap !== glowSnap) {
      glowSnap = snap;
      if (snap?.data && snap?.table) {
        glowCache = glowListPlaces(snap.data, snap.placeCount, snap.flights, B.glows);
        glowById = new Map(glowCache.map(g => [g.id, snap.place(g.id)]));
      } else {
        glowCache = snap ? glowList(snap.cities || [], snap.corridors, B.glows) : [];
        glowById = new Map((snap?.cities || []).map(c => [c.id, c]));
      }
      glowWant = new Set(glowCache.map(g => g.id));
    }
    const list = fade > 0 ? glowCache : [];
    const want = fade > 0 ? glowWant : EMPTY;
    for (const [id, b] of glows) if (!want.has(id)) { give(b); glows.delete(id); }
    if (!list.length) return;
    const byId = glowById;
    for (const g of list) {
      let b = glows.get(g.id);
      if (!b) { b = take('soft'); if (!b) continue; glows.set(g.id, b); }
      const c = byId.get(g.id); if (!c) { b.show = false; continue; }
      const p = cityPos(c);
      if (!visible(p)) { b.show = false; continue; }
      const speed = g.kind === 'fire' ? 90 : g.kind === 'next' ? 160 : 420;
      const pulse = g.kind === 'fire' ? 0.75 + 0.25 * Math.sin(now / speed + g.id) * Math.sin(now / 37 + g.id * 3) : 0.7 + 0.3 * Math.sin(now / speed + g.id);
      const base = g.kind === 'next' ? 12 : 14 + 14 * Math.min(1.4, g.weight - 1);
      b.position = p; b.width = b.height = base * (0.88 + 0.24 * pulse);
      setColor(b, GLOW[g.kind], (g.kind === 'next' ? 0.2 + 0.42 * Math.max(0, Math.sin(now / speed + g.id)) : 0.32 + 0.28 * pulse) * fade);
      b.show = true;
    }
  }

  // ---- sparks: the outbreak travelling to a new place ----
  const sparks = [];
  function addSpark(from, to) {
    // Full: the newest spread replaces the oldest spark, so fresh spread always shows.
    if (sparks.length >= B.sparks) { const o = sparks.shift(); give(o.head); o.trail.forEach(give); }
    const g = new C.EllipsoidGeodesic(C.Cartographic.fromDegrees(from.lon, from.lat), C.Cartographic.fromDegrees(to.lon, to.lat));
    const pts = [];
    for (let i = 0; i <= 24; i++) { const t = i / 24, p = g.interpolateUsingFraction(t); pts.push(C.Cartesian3.fromRadians(p.longitude, p.latitude, Math.sin(Math.PI * t) * g.surfaceDistance * 0.12 + 2e4)); }
    const head = take('spark'), trail = [take('soft'), take('soft'), take('soft')];
    sparks.push({pts, head, trail, t0: clock, dur: 1.1 + Math.min(1, g.surfaceDistance / 8e6), to}); counts.sparks++;
  }
  const along = (pts, f, out) => { f = Math.max(0, Math.min(1, f)); const i = f * (pts.length - 1), j = Math.floor(i); return C.Cartesian3.lerp(pts[j], pts[Math.min(pts.length - 1, j + 1)], i - j, out); };
  const pops = [];
  function drawSparks() {
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i], u = (clock - s.t0) / s.dur;
      if (u >= 1) {
        give(s.head); s.trail.forEach(give); sparks.splice(i, 1);
        pop(s.to); continue;
      }
      const all = [s.head, ...s.trail];
      all.forEach((b, k) => {
        if (!b) return;
        const p = along(s.pts, u - k * 0.035, tmp);
        if (!visible(p)) { b.show = false; return; }
        b.position = p; b.width = b.height = k ? 14 - 3 * k : 22; setColor(b, k ? '#ff6a4a' : '#fff4d6', k ? 0.7 - 0.18 * k : 1); b.show = true;
      });
    }
    for (let i = pops.length - 1; i >= 0; i--) {
      const p = pops[i], u = (clock - p.t0) / 0.7;
      if (u >= 1 || !visible(p.pos)) { give(p.b); pops.splice(i, 1); continue; }
      p.b.position = p.pos; p.b.width = p.b.height = 14 + 60 * (1 - (1 - u) ** 3); setColor(p.b, '#ff5a4a', 1 - u); p.b.show = true;
    }
  }
  function pop(c) {
    const b = take('ring'); if (b) pops.push({b, pos: cityPos(c), t0: clock});
    sfx?.play('pop');
  }

  // ---- floating numbers (DOM, pooled) and the status panel flash ----
  const layer = Object.assign(document.createElement('div'), {id: 'fx-floats'});
  layer.setAttribute('aria-hidden', 'true');
  document.body.append(layer);
  const floats = [];
  const lastFloat = {};
  function clearFloats() {
    for (const f of floats) { clearTimeout(f.h); f.busy = false; f.node.classList.remove('go'); }
  }
  function float(text, kind, x, y) {
    let el = floats.find(f => !f.busy);
    if (!el) { if (floats.length >= B.floats) el = floats.reduce((a, b) => (a.t < b.t ? a : b)); else { el = {node: document.createElement('div')}; el.node.className = 'fx-float'; layer.append(el.node); floats.push(el); } }
    el.busy = true; el.t = performance.now();
    const n = el.node; n.textContent = text; n.dataset.kind = kind;
    const stBot = document.getElementById('status')?.getBoundingClientRect().bottom || 90;
    const toastBot = document.querySelector('#toast.show')?.getBoundingClientRect().bottom || 0;
    const minY = Math.max(96, Math.ceil(Math.max(stBot, toastBot)) + 52);
    const maxY = Math.max(minY + 40, innerHeight - 160);
    const lx = Math.round(Math.max(72, Math.min(innerWidth - 72, x)));
    let ty = Math.round(Math.max(minY, Math.min(maxY, y)));
    let guard = 0;
    while (guard++ < 8 && floats.some(f => f !== el && f.busy && Math.abs((f.x ?? 0) - lx) < 160 && Math.abs((f.y ?? 0) - ty) < 34) && ty + 34 <= maxY) {
      ty += 34;
    }
    el.x = lx; el.y = ty;
    n.style.left = `${lx}px`;
    n.style.top = `${ty}px`;
    n.classList.remove('go'); void n.offsetWidth; n.classList.add('go');
    clearTimeout(el.h); el.h = setTimeout(() => { el.busy = false; n.classList.remove('go'); }, 1600);
    counts.floats++;
  }
  function flash(id) { const el = document.getElementById(id); if (!el) return; el.classList.remove('fx-flash'); void el.offsetWidth; el.classList.add('fx-flash'); }
  // Where on screen a place is, or under the status panel when it is off screen.
  function screenOf(lat, lon) {
    const p = C.Cartesian3.fromDegrees(lon, lat, 0);
    if (!document.body.classList.contains('space') && visible(p) && C.SceneTransforms.worldToWindowCoordinates(scene, p, win) && win.x > 0 && win.y > 0 && win.x < innerWidth && win.y < innerHeight) return {x: win.x, y: win.y - 30};
    const r = document.getElementById('status')?.getBoundingClientRect();
    return r ? {x: r.left + r.width / 2, y: r.bottom + 46} : {x: innerWidth / 2, y: 140};
  }
  function showJumps(prev, snap, at = null) {
    if (camH() < 25000) return;
    const now = performance.now();
    for (const l of jumpLabels(prev, snap)) {
      if (!at && now - (lastFloat[l.key] || 0) < 900) continue;
      lastFloat[l.key] = now;
      const k = l.key === 'dead' ? 'dead' : 'infected';
      const c = at || (snap?.data && prev?.data ? placeOf(snap, biggestMoverPlace(prev.data, snap.data, snap.placeCount, k)) : biggestMover(prev.cities, snap.cities, k));
      const s = c ? screenOf(c.lat, c.lon) : screenOf(0, 0);
      float(l.text, l.key, s.x, s.y + (l.key === 'dead' ? 26 : 0));
      flash(l.key === 'dead' ? 'st-dead' : 'st-infected');
    }
  }

  // ---- camera shake: applied just before Cesium draws, taken back just after ----
  let shake = null, applied = null;
  scene.preRender.addEventListener(() => {
    applied = null;
    if (!shake) return;
    const o = shakeOffset(shake.amp, (performance.now() - shake.t0) / 1000, shake.dur);
    if (!o.yaw && !o.pitch) { if ((performance.now() - shake.t0) / 1000 > shake.dur) shake = null; return; }
    cam.lookRight(o.yaw); cam.lookUp(o.pitch); applied = o;
  });
  scene.postRender.addEventListener(() => { if (applied) { cam.lookUp(-applied.pitch); cam.lookRight(-applied.yaw); applied = null; } });

  // ---- street panic: residents near the impact run from it ----
  let panic = null;
  const up = new C.Cartesian3(), off = new C.Cartesian3();
  streets?.nudge?.((i, p) => {
    if (!panic) return;
    const t = (performance.now() - panic.t0) / 1000;
    if (panicDone(t)) { panic = null; return; }
    C.Cartesian3.subtract(p, panic.c, off);
    const vert = C.Cartesian3.dot(off, panic.up);
    C.Cartesian3.subtract(off, C.Cartesian3.multiplyByScalar(panic.up, vert, up), off);
    const d = C.Cartesian3.magnitude(off); if (d < 0.5) return;
    const m = panicPush(d, t); if (!m) return;
    C.Cartesian3.add(p, C.Cartesian3.multiplyByScalar(off, m / d, off), p);
  });
  const alarms = [];
  function startPanic(lat, lon, cityId) {
    if (!streets?.active) return false;
    const c = C.Cartesian3.fromDegrees(lon, lat, 0), a = streets.area;
    const distM = a && Number.isFinite(a.lat) ? C.Cartesian3.distance(C.Cartesian3.fromDegrees(a.lon, a.lat, 0), c) : Infinity;
    if (a?.id !== cityId && distM > 30000) return false;
    panic = {c, up: C.Ellipsoid.WGS84.geodeticSurfaceNormal(c, new C.Cartesian3()), t0: performance.now()};
    if (distM > 3000) { panic.c = streetCentre() || c; }
    counts.panics++;
    for (const al of alarms) give(al.b); alarms.length = 0;
    const seen = (streets.onScreen?.() || []).filter(r => r.look !== 'dead').slice(0, B.panicMarks);
    for (const r of seen) { const b = take('alarm'); if (b) alarms.push({b, id: r.id, t0: clock, delay: Math.random() * 0.25}); }
    return true;
  }
  function streetCentre() { // the middle of the drawn crowd, when the cast landed far from the street (its city is the nearest one)
    const ids = (streets.onScreen?.() || []).map(r => r.id), sum = new C.Cartesian3(), p = new C.Cartesian3(); let n = 0;
    for (const id of ids) if (streets.footOf(id, p)) { C.Cartesian3.add(sum, p, sum); n++; }
    return n ? C.Cartesian3.divideByScalar(sum, n, sum) : null;
  }
  function drawAlarms() {
    const H = cssH(), fy = fovy();
    for (let i = alarms.length - 1; i >= 0; i--) {
      const a = alarms[i], u = (clock - a.t0 - a.delay) / 1.6;
      if (u > 1 || !streets?.positionOf(a.id, tmp)) { give(a.b); alarms.splice(i, 1); continue; }
      if (u < 0) { a.b.show = false; continue; }
      C.Cartesian3.add(tmp, C.Cartesian3.multiplyByScalar(C.Ellipsoid.WGS84.geodeticSurfaceNormal(tmp, tmp2), 1.6 + u * 0.8, tmp2), tmp);
      const px = Math.max(18, Math.min(46, pxSize(1.2, C.Cartesian3.distance(cam.positionWC, tmp), fy, H, 0, 100)));
      a.b.position = tmp; a.b.width = a.b.height = px * (u < 0.15 ? u / 0.15 * 1.3 : 1); setColor(a.b, '#ffffff', u > 0.75 ? (1 - u) / 0.25 : 1); a.b.show = true;
    }
  }

  // ---- UI clicks ----
  document.getElementById('powers')?.addEventListener('click', e => { const b = e.target.closest('button[data-power]'); if (b) sfx?.play(b.classList.contains('armed') ? 'arm' : 'click'); });
  for (const id of ['speed', 'zoom-in', 'zoom-out', 'hint-cancel', 'help']) document.getElementById(id)?.addEventListener('click', () => sfx?.play('click'));

  // ---- the snapshot watcher: jumps, spread, the drone ----
  let prev = null, castSkip = new Set(), lastMode = 'earth';
  function watch(snap, mode = 'earth') {
    if (!snap || snap === prev) return;
    if (prev && snap.day >= prev.day) {
      if (mode === 'earth') showJumps(prev, snap);
      const reached = snap.data && prev.data
        ? newlyReachedPlaces(prev.data, snap.data, snap.placeCount, snap.table, snap.flights, castSkip)
        : newlyReached(prev.cities, snap.cities, snap.corridors, castSkip);
      counts.spreads += reached.length;
      for (const s of reached.slice(-B.sparks)) {
        const to = placeOf(snap, s.to), from = s.from ? placeOf(snap, s.from) : null;
        if (from && to) addSpark(from, to); else if (to) pop(to);
      }
    }
    castSkip = new Set();
    sfx?.setDrone(snap.statusLevel, snap.day > 0 || snap.infected > 0 || snap.dead > 0);
    prev = snap;
  }

  return {
    // A cast landed (plague.js castAt -> app.js onCast). `snap` is the snapshot right after it.
    cast(power, lat, lon, cityId, snap) {
      const city = placeOf(snap, cityId);
      const kind = effectKind(power, city?.disaster);
      const R = RECIPES[kind];
      const space = document.body.classList.contains('space') || document.body.classList.contains('micro');
      if (!space) spawn(kind, lat, lon);
      if (R.mark) addMark(kind, lat, lon, snap?.day ?? 0);
      // Shake by strength and by how far the impact is from where the camera looks.
      if (!space && R.shake) {
        const S = effectSizeM(camH());
        const look = cam.pickEllipsoid(new C.Cartesian2(scene.canvas.clientWidth / 2, scene.canvas.clientHeight / 2)) || cam.positionWC;
        const amp = shakeAmp(R.shake, C.Cartesian3.distance(look, C.Cartesian3.fromDegrees(lon, lat, 0)), Math.max(S, camH()));
        if (amp > 1e-4) { shake = {amp, t0: performance.now() + hitStopMs(kind), dur: 0.35 + 0.35 * R.shake}; counts.shakes++; }
      }
      holdUntil = performance.now() + hitStopMs(kind); counts.holds++;
      sfx?.play(kind);
      if (power !== 'outbreak' && !space) startPanic(lat, lon, cityId);
      // The cast itself: a number at the impact when the counts jumped, and no travelling spark for the cast place.
      if (prev && snap) { showJumps(prev, snap, {lat, lon}); prev = snap; }
      castSkip.add(cityId);
      return kind;
    },
    // Every frame (app.js): the effect clock (frozen during a hit-stop), then draw. `mode`: 'earth', 'space' or 'micro'.
    frame(rawDt, mode = 'earth') {
      if (mode !== lastMode) { lastMode = mode; clearFloats(); }
      if (!holding()) clock += Math.min(0.5, rawDt); // real frame time: a slow device does not play the impact in slow motion
      const snap = plague?.snapshot;
      watch(snap, mode);
      if (mode !== 'earth') { for (const fx of [...effects]) if (clock - fx.t0 > fx.end) endEffect(fx); return; }
      const now = performance.now();
      for (const fx of [...effects]) drawEffect(fx);
      for (let i = activeBolts.length - 1; i >= 0; i--) {
        const b = activeBolts[i], u = (clock - b.t0) / b.dur;
        if (u >= 1) { bolts.remove(b.line); bolts.remove(b.halo); activeBolts.splice(i, 1); continue; }
        const flick = u < 0.35 ? 1 : Math.max(0, (1 - u) * (0.65 + 0.35 * Math.sin(u * 48)));
        b.line.material.uniforms.color = C.Color.fromCssColorString('#ffffff').withAlpha(flick);
        b.halo.material.uniforms.color = C.Color.fromCssColorString('#38bdf8').withAlpha(flick * 0.72);
      }
      drawMarks(snap?.day ?? 0);
      drawGlows(snap, now);
      drawSparks();
      drawAlarms();
    },
    // True during a hit-stop: plague.js holds the sim clock.
    hold: holding,
    // A fresh world: no marks, sparks or effects.
    clear() {
      for (const fx of [...effects]) endEffect(fx);
      for (const m of [...marks]) dropMark(m);
      for (const s of sparks) { give(s.head); s.trail.forEach(give); } sparks.length = 0;
      for (const p of pops) give(p.b); pops.length = 0;
      for (const a of alarms) give(a.b); alarms.length = 0;
      for (const b of glows.values()) give(b); glows.clear();
      panic = null; shake = null; prev = null;
    },
    // For tests: what is drawn right now, and totals since load.
    stats() {
      let shown = 0; for (let i = 0; i < bbs.length; i++) if (bbs.get(i).show) shown++;
      return {clock, live, pooled: pool.length, made: bbs.length, shown, effects: effects.length, marks: marks.length, sparks: sparks.length, glows: glows.size,
        alarms: alarms.length, panic: !!panic, shaking: !!shake, holding: holding(), floatsBusy: floats.filter(f => f.busy).length, cap: B.billboards, totals: {...counts}};
    },
    budget: B,
    spark: (fromId, toId) => { const s = plague?.snapshot; const a = placeOf(s, fromId), b = placeOf(s, toId); if (a && b) addSpark(a, b); },
    // Scale-verb hooks (ADR 0049 item 3): custom burst, branching lightning, quarantine perimeter, street panic/calm, shake.
    spawn(kind, lat, lon) { if (!document.body.classList.contains('space') && !document.body.classList.contains('micro')) return spawn(kind, lat, lon); return null; },
    spawnLightning(lat, lon) {
      if (document.body.classList.contains('space') || document.body.classList.contains('micro')) return null;
      const f = enu(lat, lon), topH = Math.max(260, Math.min(180000, camH() * 1.15));
      const pts = [];
      const segs = 11;
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const jitter = i === 0 || i === segs ? 0 : (1 - Math.abs(u - 0.5) * 1.6) * topH * 0.14;
        const ox = (Math.random() - 0.5) * jitter, oy = (Math.random() - 0.5) * jitter;
        const h = topH * (1 - u);
        pts.push(new C.Cartesian3(
          f.c.x + f.e.x * ox + f.n.x * oy + f.u.x * h,
          f.c.y + f.e.y * ox + f.n.y * oy + f.u.y * h,
          f.c.z + f.e.z * ox + f.n.z * oy + f.u.z * h,
        ));
      }
      const halo = bolts.add({positions: pts, width: 9, material: C.Material.fromType('Color', {color: C.Color.fromCssColorString('#38bdf8').withAlpha(0.75)})});
      const line = bolts.add({positions: pts, width: 3.2, material: C.Material.fromType('Color', {color: C.Color.WHITE})});
      activeBolts.push({line, halo, t0: clock, dur: 0.52});
      return spawn('lightning', lat, lon);
    },
    spawnQuarantine(lat, lon) {
      if (document.body.classList.contains('space') || document.body.classList.contains('micro')) return null;
      addMark('quarantine', lat, lon, plague?.snapshot?.day ?? 0);
      return spawn('quarantine', lat, lon);
    },
    float(text, kind, x, y) { float(text, kind, x, y); },
    panicStreet(lat, lon, cityId) { return startPanic(lat, lon, cityId); },
    calmStreet() { panic = null; for (const al of alarms) give(al.b); alarms.length = 0; },
    shake(strength = 0.6) { shake = {amp: Math.min(0.02, 0.012 * strength), t0: performance.now(), dur: 0.35 + 0.25 * strength}; counts.shakes++; },
  };
}
