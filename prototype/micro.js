// Micro scales (issue #227, ADR 0046): the zoom below the street. Person: the Cesium camera
// follows one living-streets resident. Below them a three.js view (sharing the space view's
// renderer, like the space hand-off) dives through the skin into tissue, one cell and one virion,
// at real size. What it shows comes from the Rust micro sim (ws-wasm ws_micro_*): how many
// virions, where they are, whether they are bound, neutralised or still, and the antibodies
// Aid sends. Drawing never changes the sim.
import {PERSON_RANGE, MICRO_MIN_L, UM, CELL_R_UM, VIRION_R_UM, ANTIBODY_UM, MIN_VIRION_PX, MIN_ANTIBODY_PX,
  LForRange, rangeForL, pickResident, shownSize, focusBlend, layers, palette, infoLine} from './micro-rules.js';
import {MICRO_HEADER_LEN, VIRION_STRIDE, ANTIBODY_STRIDE} from './sim.js';
import {horizontalFov} from './view-math.js';
import {conditionsFor} from './streets-rules.js';

const BAY_RIDGE = {lon: -74.0262, lat: 40.6330, h: 260, heading: 35, pitch: -28};
const MAX_V = 36 + 24, MAX_AB = 24;

// ---- procedural textures ----
function canvasTex(THREE, size, draw, repeat) {
  const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); t.anisotropy = 4;
  return t;
}
function cellPattern(g, n, {fill, edge, dots}, seed) {
  let s = seed; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = edge; g.fillRect(0, 0, n, n);
  const k = 8, step = n / k;
  for (let i = -1; i <= k; i++) for (let j = -1; j <= k; j++) {
    const x = (i + 0.5 + (j % 2) * 0.5) * step + (r() - 0.5) * step * 0.25, y = (j + 0.5) * step + (r() - 0.5) * step * 0.25;
    g.fillStyle = fill; g.beginPath(); g.ellipse(x, y, step * 0.46, step * 0.42, r() * 3, 0, 7); g.fill();
    if (dots) { g.fillStyle = dots; g.beginPath(); g.arc(x + (r() - 0.5) * 6, y + (r() - 0.5) * 6, step * 0.12, 0, 7); g.fill(); }
  }
}
function glowTex(THREE) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}

// ---- geometry: a spiked virion and a Y-shaped antibody, merged by hand into one buffer each ----
function merge(THREE, parts) {
  const pos = [], nor = [];
  for (const [geo, m] of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo; g.applyMatrix4(m);
    pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
}
function virionGeometry(THREE) { // radius 1 including spikes
  const parts = [[new THREE.IcosahedronGeometry(0.72, 2), new THREE.Matrix4()]];
  const up = new THREE.Vector3(0, 1, 0), n = 26, golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i + 0.5) / n * 2, r = Math.sqrt(1 - y * y), t = golden * i, d = new THREE.Vector3(Math.cos(t) * r, y, Math.sin(t) * r);
    const q = new THREE.Quaternion().setFromUnitVectors(up, d);
    parts.push([new THREE.CylinderGeometry(0.03, 0.05, 0.2, 5), new THREE.Matrix4().compose(d.clone().multiplyScalar(0.8), q, new THREE.Vector3(1, 1, 1))]);
    parts.push([new THREE.SphereGeometry(0.075, 6, 4), new THREE.Matrix4().compose(d.clone().multiplyScalar(0.92), q, new THREE.Vector3(1, 1, 1))]);
  }
  return merge(THREE, parts);
}
function antibodyGeometry(THREE) { // a Y about 1 unit tall
  const arm = (x, z, ang) => [new THREE.CylinderGeometry(0.09, 0.09, 0.55, 6), new THREE.Matrix4().compose(new THREE.Vector3(x, z, 0), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), ang), new THREE.Vector3(1, 1, 1))];
  return merge(THREE, [arm(0, -0.25, 0), arm(-0.2, 0.2, 0.75), arm(0.2, 0.2, -0.75)]);
}

export function initMicro({THREE, renderer, C, viewer, sim, streets, plague, toast}) {
  const ccam = viewer.camera, ctl = viewer.scene.screenSpaceCameraController;
  const body = document.body;
  const P = {id: -1, range: PERSON_RANGE.start, ease: false, locked: false, dive: null, pending: null, pitch: -0.14};

  // ---------- the three.js micro scene (units: micrometres) ----------
  const ms = new THREE.Scene();
  const mcam = new THREE.PerspectiveCamera(55, 1, 1e-3, 1e9);
  ms.add(new THREE.AmbientLight(0xffffff, 0.75));
  const sunL = new THREE.DirectionalLight(0xfff4ea, 1.8); sunL.position.set(0.4, 0.8, 1); ms.add(sunL);
  const rim = new THREE.DirectionalLight(0x9fc4ff, 0.7); rim.position.set(-1, -0.4, 0.3); ms.add(rim);

  const skinTex = canvasTex(THREE, 256, (g, n) => cellPattern(g, n, {fill: '#f3c9b4', edge: '#c98f7c'}, 11), 4e6 / 400); // corneocytes ~50 µm
  const skin = new THREE.Mesh(new THREE.PlaneGeometry(4e6, 4e6), new THREE.MeshBasicMaterial({map: skinTex, transparent: true}));
  skin.position.z = 80; ms.add(skin);
  const tissueTex = canvasTex(THREE, 256, (g, n) => cellPattern(g, n, {fill: '#e7848e', edge: '#7c2433', dots: '#8b3b6e'}, 5), 2e5 / 170);
  const tissue = new THREE.Mesh(new THREE.PlaneGeometry(2e5, 2e5), new THREE.MeshBasicMaterial({map: tissueTex, transparent: true}));
  tissue.position.z = -14; ms.add(tissue);

  // Neighbouring cells: one packed layer around the focus cell, a fixed seeded layout.
  const cellMat = new THREE.MeshStandardMaterial({color: 0xffffff, roughness: 0.55, metalness: 0, transparent: true});
  const cellGeo = new THREE.IcosahedronGeometry(1, 3);
  const spots = []; { let s = 99; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647); const step = 21.5;
    for (let i = -16; i <= 16; i++) for (let j = -16; j <= 16; j++) {
      const x = (i + (j % 2) * 0.5) * step, y = j * step * 0.87;
      if (Math.hypot(x, y) > 330 || Math.hypot(x, y) < 15) continue;
      spots.push([x + (r() - 0.5) * 4, y + (r() - 0.5) * 4, -4 + (r() - 0.5) * 3, 7.5 + r() * 1.5, 0.62 + r() * 0.25]);
    } }
  const cells = new THREE.InstancedMesh(cellGeo, cellMat, spots.length);
  { const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    spots.forEach(([x, y, z, r, k], i) => { m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(r, r, r * 0.75)); cells.setMatrixAt(i, m); cells.setColorAt(i, c.setScalar(k)); }); }
  ms.add(cells);
  // The focus cell: a see-through membrane, its nucleus and a few mitochondria.
  const focus = new THREE.Group(); ms.add(focus);
  const membrane = new THREE.Mesh(new THREE.SphereGeometry(CELL_R_UM, 64, 40), new THREE.MeshStandardMaterial({color: 0xf6b2b8, roughness: 0.4, transparent: true, opacity: 0.55, depthWrite: false}));
  const nucleus = new THREE.Mesh(new THREE.SphereGeometry(CELL_R_UM * 0.38, 40, 28), new THREE.MeshStandardMaterial({color: 0x7a4fa0, roughness: 0.6}));
  nucleus.position.set(1.2, -0.8, 0); focus.add(membrane, nucleus);
  // A bright rim (a slightly larger back-facing shell) so the focus cell's edge reads against the tissue.
  const rimMat = new THREE.MeshBasicMaterial({color: 0xffe3e6, side: THREE.BackSide, transparent: true, opacity: 0.85});
  const rimShell = new THREE.Mesh(new THREE.SphereGeometry(CELL_R_UM * 1.035, 64, 40), rimMat); focus.add(rimShell);
  const nucleolus = new THREE.Mesh(new THREE.SphereGeometry(CELL_R_UM * 0.12, 20, 14), new THREE.MeshStandardMaterial({color: 0x4a2a6e, roughness: 0.6}));
  nucleolus.position.set(2.2, -0.2, 2.4); focus.add(nucleolus);
  const mito = new THREE.MeshStandardMaterial({color: 0xd86a4a, roughness: 0.7});
  for (let i = 0; i < 9; i++) { const o = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 1.4, 4, 8), mito); const a = i * 2.39, rr = 5.5 + (i % 3);
    o.position.set(Math.cos(a) * rr, Math.sin(a) * rr, ((i % 4) - 1.5) * 2); o.rotation.set(a, i, a * 0.5); focus.add(o); }

  const vMat = new THREE.MeshStandardMaterial({color: 0xffffff, roughness: 0.45, emissive: 0x220000});
  const virions = new THREE.InstancedMesh(virionGeometry(THREE), vMat, MAX_V); virions.count = 0;
  virions.instanceMatrix.setUsage(THREE.DynamicDrawUsage); virions.setColorAt(0, new THREE.Color()); virions.frustumCulled = false; ms.add(virions);
  const abMat = new THREE.MeshStandardMaterial({color: 0xffffff, roughness: 0.4, emissive: 0x0a2a1a});
  const antibodies = new THREE.InstancedMesh(antibodyGeometry(THREE), abMat, MAX_AB); antibodies.count = 0;
  antibodies.instanceMatrix.setUsage(THREE.DynamicDrawUsage); antibodies.setColorAt(0, new THREE.Color()); antibodies.frustumCulled = false; ms.add(antibodies);
  // Glows: from far away a virion is a few pixels; a soft dot keeps every one of them visible.
  const glowPos = new Float32Array(MAX_V * 3), glowCol = new Float32Array(MAX_V * 3);
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.BufferAttribute(glowPos, 3).setUsage(THREE.DynamicDrawUsage));
  glowGeo.setAttribute('color', new THREE.BufferAttribute(glowCol, 3).setUsage(THREE.DynamicDrawUsage));
  const glows = new THREE.Points(glowGeo, new THREE.PointsMaterial({size: 16, sizeAttenuation: false, map: glowTex(THREE), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending}));
  glows.frustumCulled = false; ms.add(glows);

  const M = {active: false, L: 0, targetL: -1, top: 0.5, dir: new THREE.Vector3(0, 0.42, -1).normalize(), up: new THREE.Vector3(0, 1, 0),
    snap: null, shown: [], focusIdx: -1, lastCond: '', lastSend: 0, lastInfo: 0, health: 0};
  const hfov = () => 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(mcam.fov) / 2) * mcam.aspect);
  const distForL = L => rangeForL(L, hfov()) / UM; // micrometres

  // ---------- person mode (Cesium) ----------
  const hfovE = () => horizontalFov(ccam.frustum.fov, ccam.frustum.aspectRatio);
  function enterPerson(id) {
    if (P.id !== id) { P.locked = false; }
    P.id = id; streets.follow(id); streets.select(id);
    P.range = PERSON_RANGE.start; P.ease = true; P.dive = null; // fly in to them (goDown may change the range)
    ctl.minimumZoomDistance = PERSON_RANGE.enter - 0.3;
    body.classList.add('person');
  }
  function leavePerson() {
    if (M.active) exit(false);
    if (P.id < 0) return;
    P.id = -1; P.locked = false; P.dive = null; P.ease = false;
    streets.follow(-1);
    ccam.lookAtTransform(C.Matrix4.IDENTITY);
    ctl.minimumZoomDistance = 2;
    body.classList.remove('person');
  }
  const target = new C.Cartesian3(), aimUp = new C.Cartesian3();
  // Keeps the camera on the person; returns the readout's L, or null when not following.
  function personFrame(dt) {
    if (P.pending !== null && streets.active && streets.onScreen().length) { const L = P.pending; P.pending = null; goDown(L, false); }
    if (P.id < 0) return null;
    if (!streets.active || !streets.footOf(P.id, target)) { leavePerson(); return null; }
    let h, p, r;
    if (!P.locked) { r = C.Cartesian3.distance(ccam.positionWC, target); h = ccam.heading; p = Math.min(-0.05, Math.max(-0.9, ccam.pitch)); P.locked = true; }
    else { h = ccam.heading; p = ccam.pitch; r = C.Cartesian3.magnitude(ccam.position); }
    if (P.ease) {
      const k = 1 - Math.exp(-dt * 3.2);
      r += (P.range - r) * k; p += (P.pitch - p) * k;
      if (Math.abs(P.range - r) < 0.04 * Math.max(1, P.range)) { P.ease = false; r = P.range; }
    }
    if (r > PERSON_RANGE.max * 1.05 && !P.ease) { leavePerson(); return null; }
    // Frame them in the clear band: their feet sit just above the card or the dock, whatever the screen.
    const band = clearBand(), vh = 2 * r * Math.tan(ccam.frustum.fovy / 2);
    const lift = (band.foot - 0.5) * vh;
    C.Cartesian3.add(target, C.Cartesian3.multiplyByScalar(C.Ellipsoid.WGS84.geodeticSurfaceNormal(target, aimUp), lift, aimUp), target);
    ccam.lookAt(target, new C.HeadingPitchRange(h, p, r));
    const L = LForRange(r, hfovE());
    if (P.dive !== null && !P.ease) { const want = P.dive; P.dive = null; enter(L); M.targetL = want; }
    return L;
  }
  // The screen band (fractions of the height) left clear for the person: under whatever HUD sits over the middle of
  // the screen on top, above whatever sits there at the bottom (the resident card, the dock).
  function clearBand() {
    const cv = viewer.scene.canvas, W = cv.clientWidth, H = cv.clientHeight, mid = W / 2;
    const over = id => { const e = document.getElementById(id); if (!e || e.hidden || !e.getClientRects().length) return null;
      const r = e.getBoundingClientRect(); return r.left < mid + W * 0.12 && r.right > mid - W * 0.12 ? r : null; };
    let bottom = H * 0.8, top = H * 0.08;
    for (const id of ['resident', 'dock', 'powers']) { const r = over(id); if (r) bottom = Math.min(bottom, r.top - 14); }
    for (const id of ['status', 'search-bar']) { const r = over(id); if (r) top = Math.max(top, r.bottom + 10); }
    return {foot: bottom / H, top: top / H};
  }
  // The Person stop's range: far enough that their whole body (2 m with margin) fits the clear band.
  function personStopRange(rL) {
    const band = clearBand();
    const span = Math.max(0.2, band.foot - band.top);
    return Math.max(rL, 2.1 / span / (2 * Math.tan(ccam.frustum.fovy / 2)));
  }
  // The user zoomed in on the person past the closest range: dive in. True when it did.
  function zoomIn() {
    if (P.id < 0 || M.active || P.ease) return false;
    if (C.Cartesian3.magnitude(ccam.position) > PERSON_RANGE.enter + 0.15) return false;
    enter(LForRange(C.Cartesian3.magnitude(ccam.position), hfovE()));
    return true;
  }
  // Cancel the programmatic fly-in when the user grabs the camera.
  const grab = () => { P.ease = false; P.dive = null; };
  viewer.scene.canvas.addEventListener('pointerdown', grab, true);
  viewer.scene.canvas.addEventListener('wheel', grab, {capture: true, passive: true});

  // A ruler stop (or button) at or below Person: follow someone, then dive to L.
  function goDown(L, instant) {
    L = Math.max(MICRO_MIN_L, L);
    if (M.active) {
      if (L < 0) { M.targetL = L; if (instant) M.L = L; return; }
      exit(true); // the Person stop leaves the micro view and frames the person (M.top can sit above 0)
    }
    if (!streets.active) {
      if (P.pending === null) {
        toast('Going down to Bay Ridge, New York, to meet someone.', 3200);
        ccam.flyTo({destination: C.Cartesian3.fromDegrees(BAY_RIDGE.lon, BAY_RIDGE.lat, BAY_RIDGE.h),
          orientation: {heading: C.Math.toRadians(BAY_RIDGE.heading), pitch: C.Math.toRadians(BAY_RIDGE.pitch), roll: 0}, duration: 2.6});
      }
      P.pending = L; return;
    }
    if (P.id < 0) {
      const id = pickResident(streets.onScreen(), viewer.scene.canvas.clientWidth, viewer.scene.canvas.clientHeight, streets.selected);
      if (id < 0) { toast('Nobody is out on the street here. Try another spot.'); return; }
      enterPerson(id);
    }
    const rL = rangeForL(L, hfovE());
    // L >= 0 is the Person stop: stay in Cesium, never closer than BACK (a wide screen gives a short range).
    if (L >= 0 || rL >= PERSON_RANGE.enter) { P.range = Math.min(PERSON_RANGE.max, Math.max(PERSON_RANGE.back, L >= 0 ? personStopRange(rL) : rL)); P.dive = null; }
    else { P.range = PERSON_RANGE.enter; P.dive = L; }
    P.ease = true;
    if (instant && P.locked) { P.ease = false; const h = ccam.heading, p = ccam.pitch; streets.footOf(P.id, target); ccam.lookAt(target, new C.HeadingPitchRange(h, p, P.range));
      if (P.dive !== null) { const want = P.dive; P.dive = null; enter(LForRange(P.range, hfovE())); M.targetL = M.L = want; } }
  }

  // ---------- the micro view ----------
  function hostConditions() {
    const a = streets.area, city = plague.snapshot?.cities.find(k => k.id === a?.id);
    return {health: streets.healthOf(P.id), ppm: conditionsFor(city).infectedPpm, city: a?.id ?? 0};
  }
  function open() {
    const c = hostConditions();
    sim.micro.open(P.id, c.health, c.ppm, c.city);
    M.lastCond = `${c.health}|${c.ppm}|${c.city}`; M.shown = []; M.focusIdx = -1;
  }
  function enter(fromL) {
    if (P.id < 0 || M.active) return;
    open();
    M.active = true; M.top = fromL; M.L = fromL; M.targetL = Math.min(fromL - 0.9, -0.3); // dive a little way in
    M.dir.set(0, 0.42, -1).normalize(); M.up.set(0, 1, 0);
    body.classList.add('micro');
    viewer.useDefaultRenderLoop = false; // Cesium idles while it is hidden (smooth on the phone)
  }
  function exit(backToPerson = true) {
    if (!M.active) return;
    M.active = false;
    body.classList.remove('micro');
    viewer.useDefaultRenderLoop = true;
    sim.micro.close(); streets.setNote('');
    if (backToPerson) { P.range = PERSON_RANGE.back; P.ease = true; }
  }
  plague.onReset?.(() => { if (M.active) open(); });

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3(), col = new THREE.Color(), bg = new THREE.Color(), tmpC = new THREE.Color();
  const look = new THREE.Vector3(0, 0, 1);
  // dt (the real frame time, up to 0.5 s) eases the camera and simDt steps the sim, so a slow phone runs both at speed.
  function microFrame(dt, t, simDt = dt) {
    M.L += (M.targetL - M.L) * (1 - Math.exp(-dt * 6));
    if (M.targetL > M.top && M.L > M.top - 0.03) { exit(true); return null; }
    if (P.id < 0 || !streets.active) { exit(false); leavePerson(); return null; }
    // Sim: the host's health and city, Aid from the planet; then step and read.
    const c = hostConditions(), key = `${c.health}|${c.ppm}|${c.city}`;
    if (key !== M.lastCond || t - M.lastSend > 500) { M.lastCond = key; M.lastSend = t; sim.micro.conditions(c.health, c.ppm, c.city); }
    sim.micro.step(Math.min(0.25, simDt) * 1000);
    const a = sim.micro.view();
    if (!a.length) return M.L;
    const health = a[1], live = a[2], fading = a[4], nAb = a[5], n = live + fading;
    const pal = palette(health);
    if (t - M.lastInfo > 400) { M.lastInfo = t; M.snap = sim.micro.snapshot(); streets.setNote(infoLine(M.snap)); }
    // Camera and layers.
    mcam.aspect = innerWidth / innerHeight;
    const dist = distForL(M.L), lay = layers(M.L);
    skin.material.opacity = lay.skin; skin.visible = lay.skin > 0.01; skin.material.color.set(pal.skin === 0x8c8f94 ? 0xaaaaaa : 0xffffff);
    tissue.material.opacity = lay.tissue; tissue.visible = lay.tissue > 0.01; tissue.material.color.set(health === 2 ? 0x9a9a9a : 0xffffff);
    cellMat.opacity = lay.cells; cells.visible = lay.cells > 0.01; cellMat.color.set(pal.cell);
    focus.visible = lay.cells > 0.01; membrane.material.color.set(pal.focus); membrane.material.opacity = 0.42 * lay.cells; rimMat.opacity = 0.85 * lay.cells * (1 - focusBlend(M.L)); rimMat.color.set(health === 2 ? 0x9a9da3 : 0xffe3e6); nucleus.material.color.set(health === 2 ? 0x6c6e73 : 0x7a4fa0);
    mito.color.set(health === 2 ? 0x77797e : 0xd86a4a);
    bg.set(0xd99a86).lerp(tmpC.set(pal.bg), lay.tissue); ms.background = bg;
    // Virions: eased toward the sim's positions (it moves in 100 ms steps); snap when the list changes.
    const fovy = THREE.MathUtils.degToRad(mcam.fov), cssH = innerHeight;
    if (M.shown.length !== n * 3) M.shown = Array.from(a.subarray(MICRO_HEADER_LEN, MICRO_HEADER_LEN + n * VIRION_STRIDE)).filter((_, i) => i % VIRION_STRIDE < 3);
    const ease = 1 - Math.exp(-dt * 10);
    // Focus virion for the deepest zoom: keep the one we have while it lives, prefer a bound one.
    if (M.focusIdx >= n || (M.focusIdx >= 0 && a[MICRO_HEADER_LEN + M.focusIdx * VIRION_STRIDE + 3] === 2)) M.focusIdx = -1;
    if (M.focusIdx < 0 && n) {
      let best = 0, bd = Infinity;
      for (let i = 0; i < n; i++) { const o = MICRO_HEADER_LEN + i * VIRION_STRIDE; if (a[o + 3] === 2) continue; const d = Math.hypot(a[o], a[o + 1], a[o + 2] - CELL_R_UM) - (a[o + 3] === 1 ? 100 : 0); if (d < bd) { bd = d; best = i; } }
      M.focusIdx = best;
    }
    const still = health === 2;
    for (let i = 0; i < n; i++) {
      const o = MICRO_HEADER_LEN + i * VIRION_STRIDE, st = a[o + 3], fade = a[o + 4];
      for (let k = 0; k < 3; k++) M.shown[i * 3 + k] += (a[o + k] - M.shown[i * 3 + k]) * (still ? 1 : ease);
      v3.set(M.shown[i * 3], M.shown[i * 3 + 1], M.shown[i * 3 + 2]);
      const size = shownSize(VIRION_R_UM, MIN_VIRION_PX, Math.max(dist * 0.5, v3.distanceTo(mcam.position)), fovy, cssH) * (st === 2 ? 1 - fade * 0.5 : 1);
      // Spin slowly while alive (a visual only: the sim has no orientation).
      q.setFromAxisAngle(look.set(0.3, 1, 0.2).normalize(), still ? i : (t / 1000) * 0.6 + i);
      m4.compose(v3, q, s3.setScalar(size)); virions.setMatrixAt(i, m4);
      col.set(st === 2 ? 0x9fb8a8 : st === 1 ? pal.bound : pal.virion); virions.setColorAt(i, col);
      glowPos.set([v3.x, v3.y, v3.z], i * 3);
      const g = st === 2 ? 0.3 * (1 - fade) : still ? 0.12 : 0.9;
      glowCol.set([col.r * g, col.g * g, col.b * g], i * 3);
    }
    virions.count = n; virions.instanceMatrix.needsUpdate = true; if (virions.instanceColor) virions.instanceColor.needsUpdate = true;
    glowGeo.setDrawRange(0, n); glowGeo.attributes.position.needsUpdate = true; glowGeo.attributes.color.needsUpdate = true;
    glows.material.size = 30 * Math.min(1, renderer.getPixelRatio()) * (1 - focusBlend(M.L) * 0.9);
    const ab0 = MICRO_HEADER_LEN + n * VIRION_STRIDE;
    for (let i = 0; i < nAb; i++) {
      const o = ab0 + i * ANTIBODY_STRIDE; v3.set(a[o], a[o + 1], a[o + 2]);
      const size = shownSize(ANTIBODY_UM, MIN_ANTIBODY_PX, Math.max(dist * 0.5, v3.distanceTo(mcam.position)), fovy, cssH) * 1.6;
      q.setFromAxisAngle(look.set(Math.sin(i), Math.cos(i), 0.4).normalize(), t / 700 + i);
      m4.compose(v3, q, s3.setScalar(size)); antibodies.setMatrixAt(i, m4);
      antibodies.setColorAt(i, col.set(a[o + 3] ? pal.antibody : 0x9ff0c8));
    }
    antibodies.count = nAb; antibodies.instanceMatrix.needsUpdate = true; if (antibodies.instanceColor) antibodies.instanceColor.needsUpdate = true;
    // Zoom centre: the cell, then the focus virion.
    const centre = new THREE.Vector3();
    if (M.focusIdx >= 0) centre.set(M.shown[M.focusIdx * 3], M.shown[M.focusIdx * 3 + 1], M.shown[M.focusIdx * 3 + 2]).multiplyScalar(focusBlend(M.L));
    mcam.position.copy(centre).addScaledVector(M.dir, -dist);
    mcam.up.copy(M.up); mcam.lookAt(centre);
    mcam.near = Math.max(1e-4, dist * 0.02); mcam.far = Math.max(dist * 50, 1e7); mcam.updateProjectionMatrix();
    renderer.render(ms, mcam);
    return M.L;
  }

  return {
    personFrame, microFrame, goDown, leavePerson, enterPerson, zoomIn, exit, state: M,
    get active() { return M.active; }, get person() { return P.id; }, get following() { return P.id >= 0; },
    get pending() { return P.pending !== null; }, get easing() { return P.ease || P.dive !== null; },
    snapshot: () => (M.active ? sim.micro.snapshot() : null),
    // Screen position (CSS px) of every virion, for tests.
    virionsOnScreen() {
      const out = [], a = sim.micro.view(); if (!M.active || !a.length) return out;
      const n = a[2] + a[4];
      for (let i = 0; i < n; i++) { v3.set(M.shown[i * 3], M.shown[i * 3 + 1], M.shown[i * 3 + 2]).project(mcam);
        if (v3.z < 1 && Math.abs(v3.x) < 1 && Math.abs(v3.y) < 1) out.push({x: (v3.x + 1) / 2 * innerWidth, y: (1 - v3.y) / 2 * innerHeight, state: a[MICRO_HEADER_LEN + i * VIRION_STRIDE + 3]}); }
      return out;
    },
  };
}
