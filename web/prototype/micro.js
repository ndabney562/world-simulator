// Micro scales (issue #227, ADR 0046): the zoom below the street. Person: the Cesium camera
// follows one living-streets resident. Below them a three.js view (sharing the space view's
// renderer, like the space hand-off) dives through the skin into tissue, one cell and one virion,
// at real size. What it shows comes from the Rust micro sim (ws-wasm ws_micro_*): how many
// virions, where they are, whether they are bound, neutralised or still, and the antibodies
// Aid sends. Drawing never changes the sim.
import {PERSON_RANGE, MICRO_MIN_L, UM, CELL_R_UM, ANTIBODY_UM, MIN_VIRION_PX, MIN_ANTIBODY_PX,
  LForRange, rangeForL, pickResident, shownSize, focusBlend, layers, palette, infoLine, smooth, figureColours, shirtOf, ARCADE} from './micro-rules.js';
import {PATHOGEN_INFO, minLFor, hostKey, hostShares, cityPathogen} from './pathogen-rules.js';
import {MICRO_HEADER_LEN, VIRION_STRIDE, ANTIBODY_STRIDE} from './sim.js';
import {horizontalFov} from './view-math.js';
import {tissueMaterial, virionMaterial, floaters} from './micro-look.js';
import {conditionsFor} from './streets-rules.js';

const PERSON_TOP_L = 0.3;   // the Person stop's log10 width when no street resident is followed (a 3D figure in the micro scene)
const MAX_V = 36 + 24, MAX_AB = 24;

// ---- procedural textures ----
function canvasTex(THREE, size, draw, repeat) {
  const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); t.anisotropy = 4;
  return t;
}
// The Person stop's Obsidian Bio-Scan Stage: radial metric floor rings, a volumetric depth halo behind the figure,
// and a soft dark contact shadow, keeping visual cohesion from orbit into cellular scale.
function streetTextures(THREE) {
  const tex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  const ground = tex(1024, 1024, (g, w, h) => {
    const cx = w * 0.5, cy = h * 0.5;
    const bg = g.createRadialGradient(cx, cy, 0, cx, cy, w * 0.48);
    bg.addColorStop(0, 'rgba(26,42,72,0.78)');
    bg.addColorStop(0.32, 'rgba(14,24,44,0.62)');
    bg.addColorStop(0.68, 'rgba(9,15,30,0.28)');
    bg.addColorStop(1, 'rgba(9,15,30,0)');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    // Concentric metric scale rings around the subject.
    for (const [rad, alpha, lw, dash] of [[0.09, 0.45, 2.2, []], [0.18, 0.28, 1.5, [8, 8]], [0.29, 0.18, 1.2, []], [0.42, 0.09, 1.0, [4, 12]]]) {
      g.save(); g.strokeStyle = `rgba(125,211,252,${alpha})`; g.lineWidth = lw; g.setLineDash(dash);
      g.beginPath(); g.arc(cx, cy, w * rad, 0, Math.PI * 2); g.stroke(); g.restore();
    }
    // Subtle cardinal calibration ticks.
    g.strokeStyle = 'rgba(148,197,255,0.22)'; g.lineWidth = 1.4;
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, r0 = w * 0.09, r1 = w * (i % 2 === 0 ? 0.34 : 0.21);
      g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.stroke();
    }
  });
  const facade = tex(1024, 512, (g, w, h) => {
    // Soft volumetric depth halo behind the silhouette (no painted buildings or signage).
    const rg = g.createRadialGradient(w * 0.5, h * 0.62, 16, w * 0.5, h * 0.62, w * 0.44);
    rg.addColorStop(0, 'rgba(56,120,210,0.34)');
    rg.addColorStop(0.42, 'rgba(24,52,102,0.16)');
    rg.addColorStop(1, 'rgba(9,15,30,0)');
    g.fillStyle = rg; g.fillRect(0, 0, w, h);
  });
  const shadow = tex(128, 128, (g, w) => { const rg = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    rg.addColorStop(0, 'rgba(2,5,12,0.95)'); rg.addColorStop(0.55, 'rgba(2,5,12,0.48)'); rg.addColorStop(1, 'rgba(2,5,12,0)'); g.fillStyle = rg; g.fillRect(0, 0, w, w); });
  return {ground, facade, shadow};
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
function merge(THREE, parts) { // [geometry, matrix, colour (optional, white)]: one buffer with per-part vertex colours
  const pos = [], nor = [], col = [], c = new THREE.Color();
  for (const [geo, m, hex = 0xffffff] of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo; g.applyMatrix4(m);
    pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
    c.set(hex); for (let i = 0; i < g.attributes.position.count; i++) col.push(c.r, c.g, c.b);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}
function virionGeometry(THREE) { // radius 1 including spikes
  const parts = [[new THREE.SphereGeometry(0.72, 40, 28), new THREE.Matrix4(), 0xd9cfca]]; // a smooth envelope, a touch darker than the spikes
  const up = new THREE.Vector3(0, 1, 0), n = 34, golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i + 0.5) / n * 2, r = Math.sqrt(1 - y * y), t = golden * i, d = new THREE.Vector3(Math.cos(t) * r, y, Math.sin(t) * r);
    const q = new THREE.Quaternion().setFromUnitVectors(up, d);
    parts.push([new THREE.CylinderGeometry(0.026, 0.045, 0.2, 7), new THREE.Matrix4().compose(d.clone().multiplyScalar(0.8), q, new THREE.Vector3(1, 1, 1)), 0xb9aca6]);
    parts.push([new THREE.SphereGeometry(0.07, 10, 6), new THREE.Matrix4().compose(d.clone().multiplyScalar(0.92), q, new THREE.Vector3(1.15, 0.75, 1.15)), 0xffffff]); // club-shaped crowns
  }
  return merge(THREE, parts);
}
function tube(THREE, pts, r, seg = 24, radial = 5) { return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, radial, false); }
const ID = THREE => new THREE.Matrix4();
function bacteriumGeometry(THREE) { // a rod about 2 long (half-length 1) with three flagella trailing behind and pili
  const parts = [[new THREE.CapsuleGeometry(0.34, 1.3, 4, 12), new THREE.Matrix4().makeRotationZ(Math.PI / 2)]];
  for (let k = 0; k < 3; k++) {
    const pts = [], ph = k * 2.1;
    for (let i = 0; i <= 14; i++) { const t = i / 14, amp = 0.18 * (0.4 + t); pts.push(new THREE.Vector3(-1 - t * 2.6, Math.sin(t * 9 + ph) * amp + (k - 1) * 0.12, Math.cos(t * 9 + ph) * amp)); }
    parts.push([tube(THREE, pts, 0.045, 28), ID(THREE)]);
  }
  for (let i = 0; i < 18; i++) {
    const a = i * 2.4, x = -0.85 + (i % 6) * 0.34, d = new THREE.Vector3(0, Math.cos(a), Math.sin(a));
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    parts.push([new THREE.CylinderGeometry(0.018, 0.018, 0.3, 4), new THREE.Matrix4().compose(new THREE.Vector3(x, d.y * 0.46, d.z * 0.46), q, new THREE.Vector3(1, 1, 1))]);
  }
  return merge(THREE, parts);
}
function fungusGeometry(THREE) { // a round spore with two buds, warts and three hyphae ending in spore heads
  const T = (x, y, z, k = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(k, k, k));
  const parts = [[new THREE.IcosahedronGeometry(0.7, 2), ID(THREE)], [new THREE.IcosahedronGeometry(0.38, 1), T(0.78, 0.5, 0.1)], [new THREE.IcosahedronGeometry(0.3, 1), T(-0.62, 0.62, -0.2)]];
  for (let i = 0; i < 12; i++) { const y = 1 - (i + 0.5) / 12 * 2, r = Math.sqrt(1 - y * y), t = i * 2.4; parts.push([new THREE.SphereGeometry(0.09, 6, 4), T(Math.cos(t) * r * 0.72, y * 0.72, Math.sin(t) * r * 0.72)]); }
  for (let k = 0; k < 3; k++) {
    const a = k * 2.1 + 0.6, dir = new THREE.Vector3(Math.cos(a), -0.45 - 0.2 * k, Math.sin(a)).normalize(), pts = [];
    for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push(dir.clone().multiplyScalar(0.65 + t * 1.5).add(new THREE.Vector3(Math.sin(t * 5 + k) * 0.12, Math.cos(t * 4 + k) * 0.1, 0))); }
    parts.push([tube(THREE, pts, 0.06, 20), ID(THREE)]);
    parts.push([new THREE.SphereGeometry(0.17, 8, 6), T(pts[8].x, pts[8].y, pts[8].z)]);
  }
  return merge(THREE, parts);
}
function prionGeometry(THREE) { // a fibril of angular, misfolded shards
  const parts = [];
  for (let i = 0; i < 7; i++) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(Math.sin(i * 1.7) * 0.12, (i - 3) * 0.3, Math.cos(i * 1.3) * 0.1),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(i * 0.9, i * 1.7, i * 0.4)), new THREE.Vector3(1, 0.62, 0.85));
    parts.push([new THREE.OctahedronGeometry(0.33 + (i % 3) * 0.05, 0), m]);
  }
  for (let i = 0; i < 4; i++) parts.push([new THREE.TetrahedronGeometry(0.2, 0), new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(i * 1.6) * 0.5, (i - 1.5) * 0.45, Math.sin(i * 1.6) * 0.4), new THREE.Quaternion().setFromEuler(new THREE.Euler(i, i * 2, 0)), new THREE.Vector3(1, 1, 1))]);
  return merge(THREE, parts);
}
function antibodyGeometry(THREE) { // a Y about 1 unit tall
  const arm = (x, z, ang) => [new THREE.CylinderGeometry(0.09, 0.09, 0.55, 6), new THREE.Matrix4().compose(new THREE.Vector3(x, z, 0), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), ang), new THREE.Vector3(1, 1, 1))];
  return merge(THREE, [arm(0, -0.25, 0), arm(-0.2, 0.2, 0.75), arm(0.2, 0.2, -0.75)]);
}

export function initMicro({THREE, renderer, C, viewer, sim, streets, plague, toast, cityName = id => `City ${id}`}) {
  const ccam = viewer.camera, ctl = viewer.scene.screenSpaceCameraController;
  const body = document.body;
  const P = {id: -1, range: PERSON_RANGE.start, ease: false, locked: false, dive: null, pitch: -0.14};
  const pathHooks = [];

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
  const cellMat = tissueMaterial(THREE); // translucent, glowing from inside (micro-look.js)
  const cellGeo = new THREE.SphereGeometry(1, 40, 28);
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
  const membraneMat = tissueMaterial(THREE, {opacity: 0.42, nucleusAmount: 0}); membraneMat.depthWrite = false;
  const membrane = new THREE.Mesh(new THREE.SphereGeometry(CELL_R_UM, 64, 40), membraneMat);
  const nucleusMat = tissueMaterial(THREE, {opacity: 0.92, rim: 0xd9b8ff, nucleusAmount: 0});
  const nucleus = new THREE.Mesh(new THREE.SphereGeometry(CELL_R_UM * 0.38, 40, 28), nucleusMat);
  nucleus.renderOrder = -1;
  nucleus.position.set(1.2, -0.8, 0); focus.add(membrane, nucleus);
  // A bright rim (a slightly larger back-facing shell) so the focus cell's edge reads against the tissue.
  const rimMat = new THREE.MeshBasicMaterial({color: 0xffe3e6, side: THREE.BackSide, transparent: true, opacity: 0.85});
  const rimShell = new THREE.Mesh(new THREE.SphereGeometry(CELL_R_UM * 1.035, 64, 40), rimMat); focus.add(rimShell);
  const nucleolus = new THREE.Mesh(new THREE.SphereGeometry(CELL_R_UM * 0.12, 20, 14), new THREE.MeshStandardMaterial({color: 0x4a2a6e, roughness: 0.6}));
  nucleolus.position.set(2.2, -0.2, 2.4); focus.add(nucleolus);
  const mito = new THREE.MeshStandardMaterial({color: 0xd86a4a, roughness: 0.7});
  for (let i = 0; i < 9; i++) { const o = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 1.4, 4, 8), mito); const a = i * 2.39, rr = 5.5 + (i % 3);
    o.position.set(Math.cos(a) * rr, Math.sin(a) * rr, ((i % 4) - 1.5) * 2); o.rotation.set(a, i, a * 0.5); focus.add(o); }

  const vMat = virionMaterial(THREE);
  // Floating particles in the fluid around the zoom centre (depth at every zoom).
  const floatTex = glowTex(THREE), drift = floaters(THREE, floatTex); ms.add(drift.pts);
  // One instanced mesh per pathogen (ADR 0048), made the first time it is shown: virions, rods with flagella, spores with
  // hyphae, prion shards. Only the host's pathogen is visible.
  const GEO = {virus: virionGeometry, bacterium: bacteriumGeometry, fungus: fungusGeometry, prion: prionGeometry};
  const kindMesh = {};
  function meshOf(name) {
    if (!kindMesh[name]) {
      const m = new THREE.InstancedMesh(GEO[name](THREE), vMat, MAX_V); m.count = 0;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.setColorAt(0, new THREE.Color()); m.frustumCulled = false; m.visible = false; ms.add(m);
      kindMesh[name] = m;
    }
    return kindMesh[name];
  }
  let virions = meshOf('virus');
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

  // The Person stop where no street resident is followed: a figure standing in the micro scene (metres scaled to micrometres),
  // chest at the origin so the dive goes through their skin. Built on first use.
  const FIG_SCALE = 1e6;
  const V = {id: -1, health: 0, female: false, city: 0, name: '', picks: 0, fig: null};
  function buildFigure(female) {
    const g = new THREE.Group(), mats = {};
    const mat = k => (mats[k] = new THREE.MeshStandardMaterial({color: 0xffffff, roughness: 0.6, transparent: true}));
    const addTo = (parent, geo, m, x, y, z, sx = 1, sy = 1, sz = 1) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); parent.add(o); return o; };
    const skin = mat('skin'), shirt = mat('shirt'), legs = mat('trousers'), hair = mat('hair'), eye = mat('eye'), brow = mat('brow'), lip = mat('lip'), white = mat('white'), shoe = mat('shoe'), trim = mat('trim'), sole = mat('sole');
    eye.color.set(0x231914); white.color.set(0xffffff); shoe.color.set(0x24272f); trim.color.set(0x2c2e36); sole.color.set(0xe7e3da);
    // Articulated stylized character with natural contrapposto weight shift, articulated torso/head/arms, and clothing trim.
    const person = new THREE.Group(); g.add(person);
    const upper = new THREE.Group(); upper.position.set(0.012, 0.9, 0); upper.rotation.z = -0.025; person.add(upper);
    const lathe = (parent, prof, m, sx = 1, sz = 0.7, y = 0) => addTo(parent, new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r, h)), 40), m, 0, y, 0, sx, 1, sz);
    const sw = female ? 0.96 : 1.1;
    if (female) {
      lathe(upper, [[0, -0.4], [0.28, -0.4], [0.25, -0.28], [0.19, -0.08], [0.135, 0.08], [0.122, 0.17], [0.145, 0.31], [0.16, 0.41], [0.15, 0.5], [0.095, 0.545], [0, 0.55]], shirt, sw, 0.7);
      addTo(upper, new THREE.TorusGeometry(0.122 * sw, 0.012, 10, 28), trim, 0, 0.14, 0, 1, 1, 0.72).rotation.x = Math.PI / 2; // subtle waist sash
    } else {
      lathe(upper, [[0, -0.04], [0.162, -0.03], [0.166, 0.08], [0.174, 0.22], [0.192, 0.38], [0.194, 0.48], [0.115, 0.545], [0, 0.55]], shirt, sw, 0.65);
      lathe(person, [[0, 0.79], [0.158, 0.795], [0.168, 0.905], [0, 0.91]], legs, sw, 0.67); // trousers seat
      addTo(upper, new THREE.TorusGeometry(0.162 * sw, 0.014, 10, 28), trim, 0, -0.02, 0, 1, 1, 0.67).rotation.x = Math.PI / 2; // belt
    }
    addTo(upper, new THREE.TorusGeometry(0.064, 0.013, 10, 24), shirt, 0, 0.542, 0.005, 1.05, 1, 0.92).rotation.x = Math.PI / 2; // neckline collar
    // Head & neck group for subtle idle glances and breathing.
    const headG = new THREE.Group(); headG.position.set(0, 0.56, 0.006); upper.add(headG);
    addTo(headG, new THREE.CylinderGeometry(0.042, 0.052, 0.11, 16), skin, 0, 0.04, 0); // neck
    const head = addTo(headG, new THREE.SphereGeometry(0.104, 32, 24), skin, 0, 0.155, 0.006, 0.88, 1.08, 0.96); head.rotation.x = -0.04;
    addTo(headG, new THREE.SphereGeometry(0.056, 16, 12), skin, 0, 0.088, 0.038, 0.92, 0.68, 0.88); // soft jaw & chin
    // Stylized, warm face (clean dark eyes with tiny catchlights, soft rounded nose bridge, gentle mouth).
    for (const sx of [-1, 1]) {
      addTo(headG, new THREE.SphereGeometry(0.02, 10, 8), skin, sx * 0.091, 0.145, -0.002, 0.45, 1, 0.78); // ears
      addTo(headG, new THREE.SphereGeometry(0.0115, 12, 10), eye, sx * 0.034, 0.16, 0.095, 1.05, 1.15, 0.48); // stylized eyes
      addTo(headG, new THREE.SphereGeometry(0.0032, 8, 6), white, sx * 0.034 + 0.004, 0.164, 0.101); // subtle catchlight
      addTo(headG, new THREE.CapsuleGeometry(0.0042, 0.026, 4, 8), brow, sx * 0.035, 0.186, 0.094).rotation.set(0, 0, Math.PI / 2 - sx * 0.1);
    }
    addTo(headG, new THREE.CapsuleGeometry(0.0085, 0.022, 4, 10), skin, 0, 0.132, 0.103).rotation.x = -0.2; // soft nose bridge
    addTo(headG, new THREE.CapsuleGeometry(0.0048, 0.024, 4, 10), lip, 0, 0.094, 0.092).rotation.z = Math.PI / 2; // subtle relaxed mouth
    if (female) {
      addTo(headG, new THREE.SphereGeometry(0.114, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.44), hair, 0, 0.17, -0.004, 0.96, 1.05, 1.05);
      addTo(headG, new THREE.LatheGeometry([[0, -0.14], [0.1, -0.13], [0.122, -0.02], [0.118, 0.12], [0.088, 0.22], [0, 0.24]].map(([r, h]) => new THREE.Vector2(r, h)), 28, Math.PI * 0.3, Math.PI * 1.4), hair, 0, 0, -0.012, 1, 1, 0.88);
    } else {
      addTo(headG, new THREE.SphereGeometry(0.112, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.42), hair, 0, 0.175, -0.006, 0.94, 1.06, 1.05);
      addTo(headG, new THREE.SphereGeometry(0.105, 20, 14), hair, 0, 0.155, -0.028, 0.91, 0.9, 0.88);
    }
    // Asymmetric relaxed arms attached to upper torso.
    const arms = [];
    for (const sx of [-1, 1]) {
      const sh = new THREE.Group(); sh.position.set(sx * 0.172 * sw, 0.485, 0); sh.rotation.set(sx < 0 ? 0.06 : -0.08, 0, sx * (sx < 0 ? 0.09 : 0.13)); upper.add(sh);
      addTo(sh, new THREE.CylinderGeometry(0.05, 0.042, 0.28, 16), skin, 0, -0.14, 0);
      addTo(sh, new THREE.CylinderGeometry(0.058, 0.053, 0.135, 16), shirt, 0, -0.05, 0);
      addTo(sh, new THREE.SphereGeometry(0.058, 16, 12), shirt, 0, 0, 0);
      const el = new THREE.Group(); el.position.y = -0.28; el.rotation.set(sx < 0 ? -0.18 : -0.34, 0, -sx * 0.06); sh.add(el);
      addTo(el, new THREE.SphereGeometry(0.039, 12, 10), skin, 0, 0, 0);
      addTo(el, new THREE.CylinderGeometry(0.041, 0.031, 0.25, 16), skin, 0, -0.125, 0);
      addTo(el, new THREE.SphereGeometry(0.037, 14, 10), skin, 0, -0.28, 0.008, 0.72, 1.3, 0.52);
      arms.push({sh, el, sx});
    }
    // Contrapposto legs: left leg supports weight, right leg relaxed slightly forward with soft knee bend.
    for (const sx of [-1, 1]) {
      const lx = sx * (female ? 0.076 : 0.088), r0 = female ? 0.068 : 0.08, legM = female ? skin : legs;
      const hip = new THREE.Group(); hip.position.set(lx + (sx < 0 ? 0.005 : 0.012), 0.86, 0); hip.rotation.set(sx > 0 ? -0.09 : 0.02, sx > 0 ? 0.12 : -0.04, -sx * 0.02); person.add(hip);
      addTo(hip, new THREE.CylinderGeometry(r0, r0 * 0.78, 0.42, 16), legM, 0, -0.21, 0);
      const knee = new THREE.Group(); knee.position.set(0, -0.42, 0.004); knee.rotation.x = sx > 0 ? 0.13 : 0.02; hip.add(knee);
      addTo(knee, new THREE.SphereGeometry(r0 * 0.78, 14, 10), legM, 0, 0, 0);
      addTo(knee, new THREE.CylinderGeometry(r0 * 0.75, r0 * 0.54, 0.39, 16), legM, 0, -0.195, 0);
      const ankle = new THREE.Group(); ankle.position.set(0, -0.4, 0.042); ankle.rotation.x = sx > 0 ? -0.04 : -0.04; knee.add(ankle);
      addTo(ankle, new THREE.CapsuleGeometry(0.04, 0.125, 6, 14), shoe, 0, 0.015, 0, 1.02, 1, 0.72).rotation.x = Math.PI / 2;
      addTo(ankle, new THREE.CapsuleGeometry(0.042, 0.13, 6, 14), sole, 0, -0.012, 0, 1.04, 0.38, 0.74).rotation.x = Math.PI / 2;
    }
    for (const m of [hair]) m.side = THREE.DoubleSide;
    skin.roughness = 0.62; hair.roughness = 0.78; shirt.roughness = 0.88; legs.roughness = 0.86; eye.roughness = 0.18; white.roughness = 0.2; shoe.roughness = 0.48; trim.roughness = 0.65; sole.roughness = 0.85;
    // Sculpted 3-point studio rim lighting for the Obsidian Bio-Scan Stage.
    g.add(new THREE.HemisphereLight(0xbcd8ff, 0x0d1424, 0.65));
    const keyL = new THREE.DirectionalLight(0xfff5e8, 1.35); keyL.position.set(1.8, 2.6, 2.2); g.add(keyL);
    const rimL = new THREE.DirectionalLight(0x58c4ff, 1.15); rimL.position.set(-2.0, 2.2, -1.8); g.add(rimL);
    // Obsidian Bio-Scan Stage: metric floor rings, volumetric depth halo, and contact shadow.
    const street = streetTextures(THREE);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 7.2), new THREE.MeshBasicMaterial({map: street.ground, transparent: true, depthWrite: false}));
    ground.rotation.x = -Math.PI / 2; ground.position.set(0, 0, 0); g.add(ground); mats.ground = ground.material;
    const facade = new THREE.Mesh(new THREE.PlaneGeometry(10, 6), new THREE.MeshBasicMaterial({map: street.facade, transparent: true, depthWrite: false}));
    facade.position.set(0, 1.5, -2.4); g.add(facade); mats.facade = facade.material;
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.46, 32), new THREE.MeshBasicMaterial({map: street.shadow, transparent: true, depthWrite: false}));
    shadow.rotation.x = -Math.PI / 2; shadow.position.set(0.03, 0.003, -0.02); shadow.scale.set(1.05, 0.72, 1); g.add(shadow); mats.shadow = shadow.material;
    // Pulsing biometric dive reticle on the chest (origin of the zoom into skin -> tissue -> cell).
    const reticle = new THREE.Group(); reticle.position.set(0, 1.12, 0.145); g.add(reticle);
    const rInner = new THREE.Mesh(new THREE.RingGeometry(0.032, 0.044, 32), new THREE.MeshBasicMaterial({color: 0x67e8f9, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false}));
    const rOuter = new THREE.Mesh(new THREE.RingGeometry(0.068, 0.075, 32), new THREE.MeshBasicMaterial({color: 0x38bdf8, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false}));
    reticle.add(rInner, rOuter); mats.reticleIn = rInner.material; mats.reticleOut = rOuter.material;
    const root = new THREE.Group(); root.add(g); g.position.set(0, -1.12, -0.116); // chest front (z = +0.115 of the torso) lands on the origin
    root.scale.setScalar(FIG_SCALE);
    return {root, mats, body: g, rig: {person, upper, head: headG, arms, reticle}};
  }
  function dressFigure(f, id, health, female) {
    const c = figureColours(id, health, false, shirtOf(id));
    f.mats.skin.color.set(c.skin); f.mats.shirt.color.set(c.shirt); f.mats.trousers.color.set(c.trousers); f.mats.hair.color.set(c.hair);
    f.mats.brow.color.set(c.hair); f.mats.lip.color.set(health === 2 ? 0x7d7f84 : 0xb8676a);
    for (const k of ['ground', 'facade']) f.mats[k].color.set(health === 2 ? 0x6e7482 : health === 1 ? 0xffc6be : 0xffffff);
    const rc = health === 2 ? 0x94a3b8 : health === 1 ? 0xfb7185 : 0x67e8f9;
    f.mats.reticleIn.color.set(rc); f.mats.reticleOut.color.set(rc);
  }
  const figs = {};

  const M = {active: false, virtual: false, minL: MICRO_MIN_L, pathogen: 'virus', L: 0, targetL: -1, top: 0.5, dir: new THREE.Vector3(0, 0.42, -1).normalize(), up: new THREE.Vector3(0, 1, 0),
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
  let descentTimer = null;
  function cancelDescent() { if (descentTimer) { clearTimeout(descentTimer); descentTimer = null; } }
  function leavePerson() {
    cancelDescent();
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
  let lastExitAt = 0, microPauseTimer = null;
  // The user zoomed in past the ground or past the followed person: dive seamlessly into Person -> Skin -> Cell.
  function zoomIn() {
    if (M.active || P.ease || descentTimer) return false;
    if (P.id >= 0) {
      if (C.Cartesian3.magnitude(ccam.position) > PERSON_RANGE.enter + 0.15) return false;
      enter(LForRange(C.Cartesian3.magnitude(ccam.position), hfovE()));
      return true;
    }
    // Anywhere on Earth: pinching down below 140 m smoothly dives into Person instead of hitting a dead wall.
    if (performance.now() - lastExitAt < 1200) return false;
    const h = ccam.positionCartographic?.height ?? Infinity;
    if (h > 140 || !plague.snapshot?.placeCount) return false;
    if (streets.active) {
      const id = pickResident(streets.onScreen(), viewer.scene.canvas.clientWidth, viewer.scene.canvas.clientHeight, streets.selected);
      if (id >= 0) { enterPerson(id); return true; }
    }
    enterVirtual(PERSON_TOP_L, false, true);
    return true;
  }
  // Cancel the programmatic fly-in when the user grabs the camera.
  const grab = () => { cancelDescent(); P.ease = false; P.dive = null; };
  viewer.scene.canvas.addEventListener('pointerdown', grab, true);
  viewer.scene.canvas.addEventListener('wheel', grab, {capture: true, passive: true});

  // A ruler stop (or button) at or below Person: follow someone, then dive to L. Where no street resident can be followed, a
  // plausible one from the nearest city stands in (enterVirtual), so a stop is never a dead end.
  function goDown(L, instant) {
    L = Math.max(MICRO_MIN_L, L);
    cancelDescent();
    if (M.active) {
      if (M.virtual) { M.targetL = Math.max(M.minL, Math.min(L, M.top)); if (instant) M.L = M.targetL; return; }
      if (L < 0) { M.targetL = L; if (instant) M.L = L; return; }
      exit(true); // the Person stop leaves the micro view and frames the person (M.top can sit above 0)
    }
    if (P.id < 0 && streets.active) {
      const id = pickResident(streets.onScreen(), viewer.scene.canvas.clientWidth, viewer.scene.canvas.clientHeight, streets.selected);
      if (id >= 0) enterPerson(id);
    }
    if (P.id < 0) {
      // From orbital or city altitude, plunge smoothly toward the nearest city before crossfading into the Bio-Scan Stage.
      const h = ccam.positionCartographic?.height ?? 0;
      if (!instant && h > 1200 && plague.snapshot?.placeCount) {
        const cp = ccam.positionCartographic;
        const id = sim.nearestPlace(C.Math.toDegrees(cp.latitude), C.Math.toDegrees(cp.longitude));
        const near = cityOf(id);
        const destLon = near?.lon ?? C.Math.toDegrees(cp.longitude), destLat = near?.lat ?? C.Math.toDegrees(cp.latitude);
        ccam.flyTo({destination: C.Cartesian3.fromDegrees(destLon, destLat, 260), orientation: {heading: ccam.heading, pitch: C.Math.toRadians(-58), roll: 0}, duration: 0.72});
        descentTimer = setTimeout(() => { descentTimer = null; if (!M.active && P.id < 0) enterVirtual(L, false, true); }, 520);
        return;
      }
      enterVirtual(L, instant, false);
      return;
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
  const cityOf = id => plague.snapshot?.place(id); // a place on the planet board (ADR 0050)
  function hostConditions() {
    if (M.virtual) {
      const ppm = conditionsFor(cityOf(V.city)).infectedPpm;
      return {health: V.health === 1 && ppm === 0 && !V.manualHealth ? 0 : V.health, ppm: V.health === 1 ? Math.max(ppm, 120000) : ppm, city: V.city};
    }
    const place = streets.place, city = cityOf(place);
    return {health: streets.healthOf(P.id), ppm: conditionsFor(city).infectedPpm, city: place || 0};
  }
  function setPathogen(name) {
    M.pathogen = name; M.minL = minLFor(name);
    virions = meshOf(name);
    for (const [k, m] of Object.entries(kindMesh)) m.visible = k === name;
    for (const f of pathHooks) f(name);
  }
  function open() {
    const c = hostConditions(), name = cityPathogen(cityOf(c.city));
    setPathogen(name);
    sim.micro.open(M.virtual ? V.id : P.id, c.health, c.ppm, c.city, undefined, PATHOGEN_INFO[name].tag);
    M.lastCond = `${c.health}|${c.ppm}|${c.city}`; M.shown = []; M.focusIdx = -1;
  }
  function scheduleCesiumPause() {
    clearTimeout(microPauseTimer);
    microPauseTimer = setTimeout(() => { if (M.active) viewer.useDefaultRenderLoop = false; }, 450);
  }
  // No living street here (a town without street data, or open country): meet a plausible resident of the nearest real place,
  // picked by Rust from that place's infected and dead shares, and show the same Person, Cell and Virus stops.
  function enterVirtual(L, instant, fromDive = false) {
    if (!plague.snapshot?.placeCount) { toast('The planet simulation is still loading.'); return; }
    const cp = viewer.camera.positionCartographic, id = sim.nearestPlace(C.Math.toDegrees(cp.latitude), C.Math.toDegrees(cp.longitude)), near = cityOf(id);
    const share = hostShares(near), pick = sim.micro.pick(hostKey(id, V.picks++), share.infectedPpm, share.deadPpm);
    Object.assign(V, {id: pick.resident, health: pick.health, manualHealth: false, female: pick.female, city: id, name: cityName(id)});
    M.virtual = true;
    open();
    M.active = true; M.top = PERSON_TOP_L;
    M.targetL = Math.max(M.minL, Math.min(L, PERSON_TOP_L));
    // Carry forward zoom momentum across the crossfade when diving in from Earth.
    M.L = instant ? M.targetL : (fromDive ? PERSON_TOP_L + 0.55 : PERSON_TOP_L + 0.25);
    M.dir.set(0, -0.05, -1).normalize(); M.up.set(0, 1, 0);
    body.classList.add('micro'); body.classList.add('host-open');
    if (instant) viewer.useDefaultRenderLoop = false; else scheduleCesiumPause();
    hostCard();
  }
  const hostEl = {card: document.getElementById('host-card'), name: document.getElementById('host-name'), meta: document.getElementById('host-meta'), note: document.getElementById('host-note'), dive: document.getElementById('host-dive'), close: document.getElementById('host-close')};
  hostEl.close?.addEventListener('click', () => exit(true));
  hostEl.dive?.addEventListener('click', () => { if (M.active) M.targetL = M.L > -1.0 ? -4.2 : PERSON_TOP_L; });
  function hostCard(note = '') {
    if (!hostEl.card) return;
    hostEl.card.hidden = !M.virtual;
    if (!M.virtual) return;
    hostEl.card.dataset.health = ['well', 'sick', 'dead'][M.health ?? 0];
    hostEl.name.textContent = `${V.female ? 'A woman' : 'A man'} in ${V.name.split(',')[0]}`;
    hostEl.meta.textContent = `${PATHOGEN_INFO[M.pathogen].label} · ${['healthy', 'sick', 'dead'][M.health ?? 0]}`;
    hostEl.note.textContent = note; hostEl.note.hidden = !note;
    if (hostEl.dive) hostEl.dive.textContent = M.L > -1.0 ? 'Dive into cells' : 'Back to person';
  }
  // Immediate local cause-and-effect when a scale verb fires while viewing a Person or Cell.
  function applyAction(kind) {
    if (!M.active) return false;
    if (M.virtual) {
      if (kind === 'infect' || kind === 'surge') { V.health = 1; V.manualHealth = true; }
      else if (kind === 'bless') { V.health = 0; V.manualHealth = true; }
      else if (kind === 'smite') { V.health = 2; V.manualHealth = true; }
    }
    const c = hostConditions();
    sim.micro.conditions(c.health, c.ppm, c.city);
    sim.micro.step(kind === 'antibodies' ? 400 : 600);
    M.lastCond = `${c.health}|${c.ppm}|${c.city}`;
    M.snap = sim.micro.snapshot();
    M.health = M.snap?.health ?? c.health;
    if (M.virtual) hostCard(infoLine(M.snap)); else streets.setNote(infoLine(M.snap));
    return true;
  }
  function enter(fromL) {
    if (P.id < 0 || M.active) return;
    open();
    M.active = true; M.top = fromL; M.L = fromL; M.targetL = Math.min(fromL - 0.9, -0.3); // dive a little way in
    M.dir.set(0, 0.42, -1).normalize(); M.up.set(0, 1, 0);
    body.classList.add('micro');
    scheduleCesiumPause();
  }
  function exit(backToPerson = true) {
    if (!M.active) return;
    clearTimeout(microPauseTimer); microPauseTimer = null;
    lastExitAt = performance.now();
    const virtual = M.virtual;
    viewer.useDefaultRenderLoop = true; // wake Cesium BEFORE removing body.micro so the crossfade never pops
    M.active = false; M.virtual = false;
    body.classList.remove('micro', 'host-open');
    sim.micro.close(); streets.setNote(''); hostCard();
    if (virtual) {
      for (const m of Object.values(figs)) m.root.visible = false;
      setPathogen('virus');
      // Gently pull back above the rooftops so zooming out from Person feels continuous.
      const cp = ccam.positionCartographic;
      if (backToPerson && cp && cp.height < 600) {
        ccam.flyTo({destination: C.Cartesian3.fromRadians(cp.longitude, cp.latitude, 950), orientation: {heading: ccam.heading, pitch: C.Math.toRadians(-45), roll: 0}, duration: 0.55});
      }
      return;
    }
    if (backToPerson) { P.range = PERSON_RANGE.back; P.ease = true; }
    setPathogen('virus');
  }
  plague.onReset?.(() => { if (M.active) { if (M.virtual) V.health = 0; open(); } });

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3(), col = new THREE.Color(), bg = new THREE.Color(), tmpC = new THREE.Color();
  const look = new THREE.Vector3(0, 0, 1);
  // dt (the real frame time, up to 0.5 s) eases the camera and simDt steps the sim, so a slow phone runs both at speed.
  function microFrame(dt, t, simDt = dt) {
    M.targetL = Math.max(M.targetL, M.minL); // never inside the particle
    M.L += (M.targetL - M.L) * (1 - Math.exp(-dt * 6));
    if (M.targetL > M.top && M.L > M.top - 0.03) { exit(true); return null; }
    if (!M.virtual && (P.id < 0 || !streets.active)) { exit(false); leavePerson(); return null; }
    // Sim: the host's health and city, Aid from the planet; then step and read.
    const c = hostConditions(), key = `${c.health}|${c.ppm}|${c.city}`;
    if (key !== M.lastCond || t - M.lastSend > 500) { M.lastCond = key; M.lastSend = t; sim.micro.conditions(c.health, c.ppm, c.city); }
    sim.micro.step(Math.min(0.25, simDt) * 1000);
    const a = sim.micro.view();
    if (!a.length) return M.L;
    const health = a[1], live = a[2], fading = a[4], nAb = a[5], n = live + fading;
    const pal = palette(health, M.pathogen), info = PATHOGEN_INFO[M.pathogen], Lf = M.L - (M.minL - MICRO_MIN_L);
    M.health = health;
    if (t - M.lastInfo > 400) { M.lastInfo = t; M.snap = sim.micro.snapshot(); if (M.virtual) hostCard(infoLine(M.snap)); else streets.setNote(infoLine(M.snap)); }
    // Camera and layers.
    mcam.aspect = innerWidth / innerHeight;
    let dist = distForL(M.L), lay = layers(M.L);
    // The Person stop of a made-up host: a figure, fading into the skin as the dive starts.
    const fig = M.virtual ? smooth(-1.0, -0.3, M.L) : 0;
    let f = figs[V.female ? 'f' : 'm'];
    if (M.virtual && !f) f = figs[V.female ? 'f' : 'm'] = (() => { const x = buildFigure(V.female); ms.add(x.root); return x; })();
    for (const k of Object.keys(figs)) figs[k].root.visible = M.virtual && figs[k] === f && fig > 0.01;
    if (f && M.virtual) {
      dressFigure(f, V.id, health, V.female);
      for (const m of Object.values(f.mats)) m.opacity = fig;
      f.mats.shadow.opacity = 0.85 * fig;
      const alive = health !== 2, sick = health === 1, breath = alive ? Math.sin(t / 1150) : 0;
      const rPulse = 0.5 + 0.5 * Math.sin(t / 700);
      f.mats.reticleIn.opacity = (0.5 + 0.35 * rPulse) * fig;
      f.mats.reticleOut.opacity = (0.2 + 0.3 * (1 - rPulse)) * fig;
      f.rig.reticle.scale.setScalar(0.94 + 0.12 * rPulse);
      f.rig.person.rotation.y = 0.16 + (alive ? Math.sin(t / 3400) * 0.05 : 0);
      f.rig.upper.position.y = 0.9 + breath * 0.006;
      f.rig.upper.rotation.x = (sick ? 0.14 : 0) + breath * 0.015;
      f.rig.head.rotation.y = alive ? Math.sin(t / 2400) * 0.12 : 0.1;
      f.rig.head.rotation.x = (sick ? 0.16 : -0.02) + (alive ? Math.sin(t / 1900) * 0.03 : 0.08);
      for (const a of f.rig.arms) a.sh.rotation.x = (a.sx < 0 ? 0.06 : -0.08) + (alive ? breath * 0.03 * a.sx : 0);
    }
    lay = {...lay, skin: lay.skin * (1 - fig)};
    virions.visible = glows.visible = antibodies.visible = fig < 0.35; // a person standing: the particles inside them are too small to show
    if (fig > 0) dist = Math.max(dist, 3.3e6 / (2 * Math.tan(THREE.MathUtils.degToRad(mcam.fov) / 2)) * fig); // the whole body in frame
    skin.material.opacity = lay.skin; skin.visible = lay.skin > 0.01; skin.material.color.set(pal.skin === 0x8c8f94 ? 0xaaaaaa : 0xffffff);
    tissue.material.opacity = lay.tissue * (1 - lay.cells); tissue.visible = tissue.material.opacity > 0.01; // the 3D cells take over from the flat tissue tissue.material.color.set(health === 2 ? 0x9a9a9a : 0xffffff);
    const U = cellMat.uniforms, dead = health === 2;
    U.uOpacity.value = lay.cells; cells.visible = lay.cells > 0.01; U.uColor.value.set(pal.cell);
    U.uRim.value.set(dead ? 0xb4b7bc : 0xffe6ea); U.uNucleus.value.set(dead ? 0x55575c : health === 1 ? 0x4f7a55 : 0x6a3f8f);
    focus.visible = lay.cells > 0.01; membraneMat.uniforms.uColor.value.set(pal.focus); membraneMat.uniforms.uOpacity.value = 0.42 * lay.cells;
    const fs = M.fightState;
    const pulse = fs && !dead ? 1 + Math.sin(t / 1000 * fs.pulseHz * Math.PI * 2) * (0.015 + fs.stress * 0.035) : 1;
    focus.scale.setScalar((fs && !dead ? fs.swellScale : 1) * pulse);
    const shieldTint = fs && fs.defense > 0.15 && !dead;
    membraneMat.uniforms.uRim.value.set(dead ? 0xc4c7cc : shieldTint ? 0x7efce0 : fs?.stress > 0.35 ? 0xff9b7a : 0xfff2f4);
    rimMat.opacity = (0.5 + (shieldTint ? 0.25 * fs.defense : 0)) * lay.cells * (1 - focusBlend(Lf));
    rimMat.color.set(dead ? 0x9a9da3 : shieldTint ? 0x5ef2d6 : fs?.stress > 0.35 ? 0xff7a66 : 0xffe3e6);
    nucleusMat.uniforms.uColor.value.set(dead ? 0x6c6e73 : 0x7a4fa0); nucleusMat.uniforms.uOpacity.value = 0.92 * lay.cells;
    mito.color.set(health === 2 ? 0x77797e : 0xd86a4a);
    bg.set(0x3a141c).lerp(tmpC.set(pal.bg), lay.tissue).lerp(tmpC.set(health === 2 ? 0x10131a : 0x090f1e), fig); ms.background = bg;
    for (const m of [cellMat, membraneMat, nucleusMat]) { m.uniforms.uFogColor.value.copy(bg); m.uniforms.uFogNear.value = dist * 1.1; m.uniforms.uFogFar.value = dist * 4.5; }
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
      const size = shownSize(info.radiusUm, MIN_VIRION_PX, Math.max(dist * 0.5, v3.distanceTo(mcam.position)), fovy, cssH) * (st === 2 ? 1 - fade * 0.5 : 1);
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
    glows.material.size = 30 * Math.min(1, renderer.getPixelRatio()) * (1 - focusBlend(Lf) * 0.9);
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
    if (M.focusIdx >= 0) centre.set(M.shown[M.focusIdx * 3], M.shown[M.focusIdx * 3 + 1], M.shown[M.focusIdx * 3 + 2]).multiplyScalar(focusBlend(Lf));
    centre.y -= 0.42e6 * fig; // the person stands high in the frame, clear of the card at the bottom
    mcam.position.copy(centre).addScaledVector(M.dir, -dist);
    mcam.up.copy(M.up); mcam.lookAt(centre);
    mcam.near = Math.max(1e-4, dist * 0.02); mcam.far = Math.max(dist * 50, 1e7); mcam.updateProjectionMatrix();
    drift.frame(centre, dist, t, 0.4 * lay.cells * (1 - fig));
    renderer.render(ms, mcam);
    return M.L;
  }

  return {
    personFrame, microFrame, goDown, leavePerson, enterPerson, zoomIn, exit, applyAction, state: M,
    get active() { return M.active; }, get person() { return P.id; }, get following() { return P.id >= 0; },
    onPathogen(f) { pathHooks.push(f); },
    get street() { const f = figs[V.female ? 'f' : 'm']; return f && f.root.visible ? {ground: f.mats.ground.opacity, textured: !!f.mats.ground.map, facade: f.mats.facade.opacity} : null; }, // the Person stop's street (tests)
    get host() { return M.virtual ? V : null; }, // the made-up resident of a place without streets (tests read it)
    get pending() { return false; }, get easing() { return P.ease || P.dive !== null; },
    snapshot: () => (M.active ? sim.micro.snapshot() : null),
    setFightState(s) { M.fightState = s; },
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
