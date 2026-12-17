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
import {glassBodyMaterial, organCoreMaterial, tissueMaterial, virionMaterial, floaters} from './micro-look.js';
import {conditionsFor} from './streets-rules.js';
import {DEEP_MIN_L} from './deep-scales-rules.js';
import {initDeepScales} from './deep-scales.js';

const PERSON_TOP_L = 0.3;   // the Person stop's log10 width when no street resident is followed (a 3D figure in the micro scene)
const MAX_V = 36 + 24, MAX_AB = 24;

// ---- procedural textures ----
function canvasTex(THREE, size, draw, repeat) {
  const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); t.anisotropy = 4;
  return t;
}
// Minimal Obsidian Diagnostic Stage: whisper-thin concentric metric hairlines and soft atmospheric halo.
function streetTextures(THREE) {
  const tex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  const ground = tex(1024, 1024, (g, w, h) => {
    const cx = w * 0.5, cy = h * 0.5;
    const bg = g.createRadialGradient(cx, cy, 0, cx, cy, w * 0.44);
    bg.addColorStop(0, 'rgba(30,52,86,0.36)');
    bg.addColorStop(0.36, 'rgba(12,20,38,0.18)');
    bg.addColorStop(1, 'rgba(6,10,20,0)');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    for (const [rad, alpha, lw, dash] of [[0.10, 0.32, 1.3, []], [0.21, 0.16, 1.0, [6, 10]], [0.34, 0.08, 0.9, []]]) {
      g.save(); g.strokeStyle = `rgba(148,210,255,${alpha})`; g.lineWidth = lw; g.setLineDash(dash);
      g.beginPath(); g.arc(cx, cy, w * rad, 0, Math.PI * 2); g.stroke(); g.restore();
    }
  });
  const facade = tex(1024, 512, (g, w, h) => {
    const rg = g.createRadialGradient(w * 0.5, h * 0.56, 12, w * 0.5, h * 0.56, w * 0.42);
    rg.addColorStop(0, 'rgba(56,140,220,0.22)');
    rg.addColorStop(0.45, 'rgba(18,38,76,0.10)');
    rg.addColorStop(1, 'rgba(6,10,20,0)');
    g.fillStyle = rg; g.fillRect(0, 0, w, h);
  });
  const shadow = tex(128, 128, (g, w) => { const rg = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    rg.addColorStop(0, 'rgba(2,5,12,0.85)'); rg.addColorStop(0.55, 'rgba(2,5,12,0.35)'); rg.addColorStop(1, 'rgba(2,5,12,0)'); g.fillStyle = rg; g.fillRect(0, 0, w, w); });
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

  // Dark-field translucent epidermal / vascular transition layers matching the Obsidian bio-scan palette.
  const skinTex = canvasTex(THREE, 256, (g, n) => cellPattern(g, n, {fill: '#1b2c46', edge: '#0a1220'}, 11), 4e6 / 400);
  const skin = new THREE.Mesh(new THREE.PlaneGeometry(4e6, 4e6), new THREE.MeshBasicMaterial({map: skinTex, transparent: true}));
  skin.position.z = 80; ms.add(skin);
  const tissueTex = canvasTex(THREE, 256, (g, n) => cellPattern(g, n, {fill: '#233658', edge: '#090f1c', dots: '#3b4a7a'}, 5), 2e5 / 170);
  const tissue = new THREE.Mesh(new THREE.PlaneGeometry(2e5, 2e5), new THREE.MeshBasicMaterial({map: tissueTex, transparent: true}));
  tissue.position.z = -18; ms.add(tissue);

  // Neighbouring cells: multi-layer 3D depth field (foreground, mid, and deep background) with organic non-uniform shapes.
  const cellMat = tissueMaterial(THREE, {wobble: 0.055});
  const cellGeo = new THREE.SphereGeometry(1, 36, 24);
  const spots = []; { let s = 99; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647); const step = 22.5;
    for (let i = -14; i <= 14; i++) for (let j = -14; j <= 14; j++) {
      const x = (i + (j % 2) * 0.5) * step, y = j * step * 0.88;
      const d = Math.hypot(x, y);
      if (d > 310 || d < 17) continue;
      const zLayer = (r() < 0.28 ? -26 - r() * 14 : r() < 0.72 ? -8 - r() * 12 : 4 + r() * 6);
      const rx = 6.8 + r() * 2.4, ry = rx * (0.84 + r() * 0.32), rz = rx * (0.68 + r() * 0.25);
      spots.push([x + (r() - 0.5) * 6, y + (r() - 0.5) * 6, zLayer, rx, ry, rz, r() * Math.PI, 0.52 + r() * 0.38]);
    } }
  const cells = new THREE.InstancedMesh(cellGeo, cellMat, spots.length);
  { const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
    spots.forEach(([x, y, z, rx, ry, rz, ang, k], i) => {
      e.set(ang * 0.3, ang * 0.5, ang); q.setFromEuler(e);
      m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(rx, ry, rz));
      cells.setMatrixAt(i, m); cells.setColorAt(i, c.setScalar(k));
    }); }
  ms.add(cells);
  // The focus cell: crystal-clear dark-field membrane, luminous nucleus, and drifting organelles.
  const focus = new THREE.Group(); ms.add(focus);
  const membraneMat = tissueMaterial(THREE, {opacity: 0.44, nucleusAmount: 0, wobble: 0.032}); membraneMat.depthWrite = false;
  const membrane = new THREE.Mesh(new THREE.SphereGeometry(CELL_R_UM, 64, 40), membraneMat);
  const nucleusMat = tissueMaterial(THREE, {opacity: 0.88, rim: 0x93c5fd, nucleusAmount: 0, wobble: 0.02});
  const nucleus = new THREE.Mesh(new THREE.SphereGeometry(CELL_R_UM * 0.36, 40, 28), nucleusMat);
  nucleus.renderOrder = -1;
  nucleus.position.set(1.1, -0.7, 0); focus.add(membrane, nucleus);
  const rimMat = new THREE.MeshBasicMaterial({color: 0x7dd3fc, side: THREE.BackSide, transparent: true, opacity: 0.55});
  const rimShell = new THREE.Mesh(new THREE.SphereGeometry(CELL_R_UM * 1.028, 64, 40), rimMat); focus.add(rimShell);
  const nucleolus = new THREE.Mesh(new THREE.SphereGeometry(CELL_R_UM * 0.11, 20, 14), new THREE.MeshStandardMaterial({color: 0x38bdf8, emissive: 0x0c4a6e, roughness: 0.45}));
  nucleolus.position.set(2.0, -0.2, 2.2); focus.add(nucleolus);
  const mito = new THREE.MeshStandardMaterial({color: 0xf59e0b, emissive: 0x451a03, roughness: 0.55});
  for (let i = 0; i < 9; i++) { const o = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 1.35, 4, 8), mito); const a = i * 2.39, rr = 5.4 + (i % 3);
    o.position.set(Math.cos(a) * rr, Math.sin(a) * rr, ((i % 4) - 1.5) * 2.1); o.rotation.set(a, i, a * 0.5); focus.add(o); }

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

  // ---- 3D Capillary Bloodstream Layer (L = -1.2 -> -3.5): drifting biconcave red blood cells ----
  function rbcGeometry() {
    const pts = [];
    for (let i = 0; i <= 14; i++) {
      const u = i / 14;
      const r = u * 3.8;
      // Classic biconcave erythrocyte cross-section (thin dimpled center, plump toroidal rim)
      const y = (0.35 + 1.15 * Math.sin(u * Math.PI) * Math.sin(u * Math.PI)) * (u < 0.98 ? 1 : 0);
      pts.push(new THREE.Vector2(Math.max(0.01, r), y * 0.55));
    }
    for (let i = 14; i >= 0; i--) {
      const u = i / 14;
      const r = u * 3.8;
      const y = (0.35 + 1.15 * Math.sin(u * Math.PI) * Math.sin(u * Math.PI)) * (u < 0.98 ? 1 : 0);
      pts.push(new THREE.Vector2(Math.max(0.01, r), -y * 0.55));
    }
    return new THREE.LatheGeometry(pts, 28);
  }
  const RBC_N = 44;
  const rbcMat = new THREE.MeshPhysicalMaterial({
    color: 0xbe123c, emissive: 0x3b0714, roughness: 0.36, metalness: 0.04,
    clearcoat: 0.55, clearcoatRoughness: 0.25, transparent: true, opacity: 0,
  });
  const rbcs = new THREE.InstancedMesh(rbcGeometry(), rbcMat, RBC_N);
  const rbcData = [];
  { let s = 73; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < RBC_N; i++) {
      const a = r() * Math.PI * 2, rad = 18 + r() * 240;
      rbcData.push({x: Math.cos(a) * rad, y: Math.sin(a) * rad, z: (r() - 0.5) * 180 + 40, rx: r() * 6, ry: r() * 6, sp: 0.4 + r() * 0.9, sc: 0.78 + r() * 0.55});
    }
  }
  rbcs.frustumCulled = false; rbcs.visible = false; ms.add(rbcs);

  // ---- Interactive Micro FX: Homing Y-shaped Antibodies, Antiviral Sterilization Wave, Fever Thermal Surge ----
  const FX_AB_N = 12;
  const fxAbMat = new THREE.MeshStandardMaterial({color: 0x67e8f9, emissive: 0x06b6d4, emissiveIntensity: 0.85, roughness: 0.25, transparent: true, opacity: 0.95});
  const fxAbsMesh = new THREE.InstancedMesh(antibodyGeometry(THREE), fxAbMat, FX_AB_N);
  fxAbsMesh.count = 0; fxAbsMesh.frustumCulled = false; ms.add(fxAbsMesh);
  const fxAbs = []; // {sx, sy, sz, tx, ty, tz, t, dur}
  const fxWaveMat = new THREE.MeshBasicMaterial({color: 0x34d399, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false});
  const fxWave = new THREE.Mesh(new THREE.RingGeometry(0.78, 1.0, 48), fxWaveMat);
  fxWave.visible = false; ms.add(fxWave);
  let fxWaveT = -1, fxWaveColor = 0x34d399, fxFeverT = 0;

  function triggerMicroFx(kind) {
    if (kind === 'antibodies') {
      const a = sim.micro.view();
      const nv = a.length ? (a[2] + a[4]) : 0;
      for (let k = 0; k < 5; k++) {
        if (fxAbs.length >= FX_AB_N) fxAbs.shift();
        const ang = (k / 5) * Math.PI * 2 + Math.random() * 0.6;
        const rad = CELL_R_UM * 2.2;
        let tx = (Math.random() - 0.5) * 14, ty = (Math.random() - 0.5) * 14, tz = CELL_R_UM * 0.7;
        if (nv > 0) {
          const vi = Math.floor(Math.random() * nv);
          const o = MICRO_HEADER_LEN + vi * VIRION_STRIDE;
          tx = a[o]; ty = a[o + 1]; tz = a[o + 2];
        }
        fxAbs.push({sx: Math.cos(ang) * rad, sy: Math.sin(ang) * rad, sz: CELL_R_UM * 1.4, tx, ty, tz, t: 0, dur: 0.85 + Math.random() * 0.35});
      }
    } else if (kind === 'antiviral') {
      fxWaveT = 0; fxWaveColor = 0x34d399;
    } else if (kind === 'surge' || kind === 'infect') {
      fxWaveT = 0; fxWaveColor = 0xf43f5e;
    } else if (kind === 'fever') {
      fxFeverT = 5.5;
      fxWaveT = 0; fxWaveColor = 0xf59e0b;
    }
  }

  // Single continuous sculpted Obsidian Glass anatomical bust-to-torso with branching 3D vascular tree.
  const FIG_SCALE = 1e6;
  const V = {id: -1, health: 0, female: false, city: 0, name: '', picks: 0, fig: null};
  function buildFigure(female) {
    const g = new THREE.Group(), mats = {};
    const shell = mats.shell = glassBodyMaterial(THREE, {opacity: 0.86});
    const organ = mats.organ = organCoreMaterial(THREE, {color: 0x0ea5e9, glow: 0x67e8f9, opacity: 0.56});
    const heartM = mats.heart = organCoreMaterial(THREE, {color: 0x38bdf8, glow: 0xbae6fd, opacity: 0.92});
    const addTo = (parent, geo, m, x, y, z, sx = 1, sy = 1, sz = 1) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); parent.add(o); return o; };
    const lathe = (parent, prof, m, sx = 1, sz = 0.68, y = 0) => addTo(parent, new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r, h)), 56), m, 0, y, 0, sx, 1, sz);

    const person = new THREE.Group(); g.add(person);
    const upper = new THREE.Group(); upper.position.set(0, 0.72, 0); person.add(upper);
    const sw = female ? 0.96 : 1.08;

    // Seamless museum-grade anatomical bust & torso silhouette (zero bolted capsule joints!).
    const bustProfile = female
      ? [[0.001, -0.14], [0.175, -0.11], [0.164, 0.02], [0.135, 0.14], [0.155, 0.28], [0.215, 0.42], [0.228, 0.495], [0.165, 0.555], [0.068, 0.595], [0.056, 0.64]]
      : [[0.001, -0.14], [0.168, -0.11], [0.166, 0.04], [0.162, 0.17], [0.194, 0.33], [0.242, 0.46], [0.238, 0.515], [0.172, 0.56], [0.072, 0.60], [0.060, 0.64]];
    lathe(upper, bustProfile, shell, sw, 0.62, 0);

    // Continuous sculpted cranium & jawline.
    const headG = new THREE.Group(); headG.position.set(0, 0.615, 0.006); upper.add(headG);
    lathe(headG, [[0.056, -0.02], [0.052, 0.055], [0.058, 0.10], [0.084, 0.145], [0.104, 0.205], [0.106, 0.265], [0.092, 0.315], [0.058, 0.352], [0.001, 0.365]], shell, 0.92, 1.02, 0);

    // Internal branching 3D arterial & pulmonary vascular tree (directly leads into Capillary dive!).
    const coreGroup = new THREE.Group(); coreGroup.position.set(0, 0.34, 0.004); upper.add(coreGroup);
    const vBranch = (pts, r) => coreGroup.add(new THREE.Mesh(tube(THREE, pts.map(p => new THREE.Vector3(...p)), r, 22, 8), organ));
    // Central aorta + descending trunk
    vBranch([[0, -0.36, -0.015], [0.006, -0.15, -0.01], [0.012, 0.04, 0.005], [-0.008, 0.14, 0.002], [0, 0.28, -0.004]], 0.013);
    // Left & right carotid branches rising into head
    for (const sx of [-1, 1]) {
      vBranch([[sx * 0.012, 0.12, 0.004], [sx * 0.026, 0.24, 0.002], [sx * 0.032, 0.38, 0.006], [sx * 0.022, 0.49, 0.008]], 0.0065);
      // Subclavian & shoulder vascular arcs
      vBranch([[sx * 0.015, 0.09, 0.006], [sx * 0.085, 0.135, 0.002], [sx * 0.155, 0.115, -0.004], [sx * 0.195, 0.05, -0.01]], 0.007);
      // Pulmonary lobes + capillary branching
      const lung = addTo(coreGroup, new THREE.SphereGeometry(0.068, 22, 18), organ, sx * 0.072, 0.025, -0.006, 0.82, 1.62, 0.72);
      lung.rotation.z = -sx * 0.14;
      vBranch([[sx * 0.018, 0.02, 0.01], [sx * 0.068, 0.045, 0.004], [sx * 0.11, 0.01, -0.004]], 0.006);
      vBranch([[sx * 0.018, 0.01, 0.01], [sx * 0.072, -0.035, 0.002], [sx * 0.105, -0.085, -0.006]], 0.0055);
    }
    const heart = addTo(coreGroup, new THREE.SphereGeometry(0.042, 22, 18), heartM, 0.018, 0.018, 0.024, 0.92, 1.18, 0.88);

    // Minimal floating diagnostic halo (transparent background lets the real blurred street show through!).
    const street = streetTextures(THREE);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.6), new THREE.MeshBasicMaterial({map: street.ground, transparent: true, depthWrite: false}));
    ground.rotation.x = -Math.PI / 2; ground.position.set(0, 0.56, 0); g.add(ground); mats.ground = ground.material;
    const facade = new THREE.Mesh(new THREE.PlaneGeometry(6, 4), new THREE.MeshBasicMaterial({map: street.facade, transparent: true, depthWrite: false}));
    facade.position.set(0, 1.15, -1.8); g.add(facade); mats.facade = facade.material;
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.36, 32), new THREE.MeshBasicMaterial({map: street.shadow, transparent: true, depthWrite: false}));
    shadow.rotation.x = -Math.PI / 2; shadow.position.set(0, 0.562, 0); shadow.scale.set(1.0, 0.72, 1); g.add(shadow); mats.shadow = shadow.material;

    const root = new THREE.Group(); root.add(g); g.position.set(0, -1.16, -0.04);
    root.scale.setScalar(FIG_SCALE);
    return {root, mats, body: g, rig: {person, upper, head: headG, arms: [], heart, coreGroup}};
  }
  function dressFigure(f, id, health) {
    const dead = health === 2, sick = health === 1;
    const rimHex = dead ? 0x64748b : sick ? 0xfb7185 : 0x67e8f9;
    const accHex = dead ? 0x334155 : sick ? 0xf43f5e : 0x38bdf8;
    const coreHex = dead ? 0x0b0e14 : sick ? 0x1a0b12 : 0x091326;
    f.mats.shell.uniforms.uCore.value.set(coreHex);
    f.mats.shell.uniforms.uRim.value.set(rimHex);
    f.mats.shell.uniforms.uAccent.value.set(accHex);
    f.mats.organ.uniforms.uColor.value.set(dead ? 0x334155 : sick ? 0xe11d48 : 0x0284c7);
    f.mats.organ.uniforms.uGlow.value.set(rimHex);
    f.mats.heart.uniforms.uColor.value.set(dead ? 0x475569 : sick ? 0xf43f5e : 0x38bdf8);
    f.mats.heart.uniforms.uGlow.value.set(dead ? 0x64748b : sick ? 0xfda4af : 0xbae6fd);
    f.mats.ground.color.set(dead ? 0x525a68 : sick ? 0xfda4af : 0xffffff);
    f.mats.facade.color.set(dead ? 0x475569 : sick ? 0xfb7185 : 0xffffff);
  }
  const figs = {};

  const deepScales = initDeepScales({THREE, renderer});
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
    L = Math.max(DEEP_MIN_L, L);
    cancelDescent();
    if (M.active) {
      if (M.virtual) { M.targetL = Math.max(DEEP_MIN_L, Math.min(L, M.top)); if (instant) M.L = M.targetL; return; }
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
    microPauseTimer = setTimeout(() => { if (M.active && !body.classList.contains('micro-person')) viewer.useDefaultRenderLoop = false; }, 450);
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
    M.targetL = Math.max(DEEP_MIN_L, Math.min(L, PERSON_TOP_L));
    // Carry forward zoom momentum across the crossfade when diving in from Earth.
    M.L = instant ? M.targetL : (fromDive ? PERSON_TOP_L + 0.55 : PERSON_TOP_L + 0.25);
    M.dir.set(0, -0.05, -1).normalize(); M.up.set(0, 1, 0);
    body.classList.add('micro'); body.classList.add('host-open');
    if (M.targetL <= -0.8) { if (instant) viewer.useDefaultRenderLoop = false; else scheduleCesiumPause(); }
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
    const city = V.name.split(',')[0];
    const status = ['Healthy', 'Infected', 'Deceased'][M.health ?? 0];
    hostEl.name.textContent = `Subject · ${city}`;
    hostEl.meta.textContent = `${status} · ${PATHOGEN_INFO[M.pathogen].label}`;
    hostEl.note.textContent = note; hostEl.note.hidden = !note;
    if (hostEl.dive) hostEl.dive.textContent = M.L > -1.0 ? 'Cells' : 'Body';
  }
  // Immediate local cause-and-effect when a scale verb fires while viewing a Person or Cell.
  function applyAction(kind) {
    if (!M.active) return false;
    if (deepScales.triggerAction(kind)) return true;
    triggerMicroFx(kind);
    if (M.virtual) {
      if (kind === 'infect' || kind === 'surge') { V.health = 1; V.manualHealth = true; }
      else if (kind === 'bless' || kind === 'antiviral') { V.health = 0; V.manualHealth = true; }
      else if (kind === 'smite') { V.health = 2; V.manualHealth = true; }
    }
    const c = hostConditions();
    sim.micro.conditions(c.health, c.ppm, c.city);
    sim.micro.step(kind === 'antibodies' || kind === 'antiviral' || kind === 'fever' ? 500 : 650);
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
    body.classList.remove('micro', 'host-open', 'micro-person');
    renderer.setClearColor(0x000000, 1);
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
    M.targetL = Math.max(M.targetL, DEEP_MIN_L);
    M.L += (M.targetL - M.L) * (1 - Math.exp(-dt * 6));
    if (hostEl.card && M.virtual) hostEl.card.hidden = M.L < -7.5;
    if (M.L < -8.1) {
      if (M.targetL > M.top && M.L > M.top - 0.03) { exit(true); return null; }
      deepScales.render(M.L, M.dir, M.up, dt, t);
      return M.L;
    }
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
    const sec = t / 1000, dead = health === 2;
    if (f && M.virtual) {
      dressFigure(f, V.id, health);
      const alive = !dead, sick = health === 1;
      const bpm = sick ? 112 : 68;
      const beatPhase = ((sec * bpm / 60) % 1);
      const heartbeat = alive ? Math.exp(-Math.pow((beatPhase - 0.14) / 0.06, 2)) + 0.45 * Math.exp(-Math.pow((beatPhase - 0.30) / 0.07, 2)) : 0;
      const breath = alive ? Math.sin(sec * 1.15) : 0;
      f.mats.shell.uniforms.uOpacity.value = 0.90 * fig;
      f.mats.shell.uniforms.uTime.value = sec;
      f.mats.shell.uniforms.uPulse.value = heartbeat;
      f.mats.organ.uniforms.uOpacity.value = (dead ? 0.18 : 0.46) * fig;
      f.mats.organ.uniforms.uPulse.value = heartbeat * 0.5;
      f.mats.heart.uniforms.uOpacity.value = (dead ? 0.15 : 0.85) * fig;
      f.mats.heart.uniforms.uPulse.value = heartbeat;
      f.mats.ground.opacity = fig;
      f.mats.facade.opacity = fig;
      f.mats.shadow.opacity = 0.85 * fig;
      f.rig.person.rotation.y = 0.22 + (alive ? Math.sin(sec * 0.28) * 0.08 : 0);
      f.rig.upper.position.y = 0.72 + breath * 0.005;
      f.rig.head.rotation.y = alive ? Math.sin(sec * 0.42) * 0.06 : 0;
      f.rig.heart.scale.setScalar(1 + heartbeat * 0.16);
    }
    // Seamless Street -> Human blend: keep real blurred street softly visible behind translucent Glass-Body.
    const showStreetBehind = fig > 0.12;
    body.classList.toggle('micro-person', showStreetBehind);
    if (showStreetBehind && !viewer.useDefaultRenderLoop) viewer.useDefaultRenderLoop = true;
    else if (!showStreetBehind && viewer.useDefaultRenderLoop && M.active) viewer.useDefaultRenderLoop = false;
    // 3D Capillary red blood cells bridge Human vascular tree -> Tissue/Cell cleanly.
    const rbcAlpha = smooth(-3.6, -2.9, M.L) * (1 - smooth(-1.5, -0.7, M.L));
    rbcs.visible = rbcAlpha > 0.02;
    if (rbcs.visible) {
      rbcMat.opacity = rbcAlpha * 0.88;
      const eul = new THREE.Euler();
      for (let i = 0; i < RBC_N; i++) {
        const d = rbcData[i];
        const flowY = ((d.y + sec * 18 * d.sp + 260) % 520) - 260;
        eul.set(d.rx + sec * 0.55 * d.sp, d.ry + sec * 0.4 * d.sp, d.rx * 0.5);
        q.setFromEuler(eul);
        m4.compose(v3.set(d.x + Math.sin(sec * 0.7 + i) * 6, flowY, d.z), q, s3.setScalar(d.sc));
        rbcs.setMatrixAt(i, m4);
      }
      rbcs.instanceMatrix.needsUpdate = true;
    }
    // Interactive homing Y-shaped antibodies + antiviral/fever sweep animation.
    if (fxFeverT > 0) fxFeverT = Math.max(0, fxFeverT - dt);
    const feverK = Math.min(1, fxFeverT / 1.5);
    if (fxAbs.length) {
      let kept = 0;
      for (let i = 0; i < fxAbs.length; i++) {
        const ab = fxAbs[i];
        ab.t += dt * (1 + feverK * 0.55);
        if (ab.t >= ab.dur) continue;
        const u = ab.t / ab.dur;
        const easeU = u < 0.75 ? 1 - Math.pow(1 - u / 0.75, 3) : 1;
        const arc = Math.sin(easeU * Math.PI) * 5.5;
        const px = ab.sx + (ab.tx - ab.sx) * easeU;
        const py = ab.sy + (ab.ty - ab.sy) * easeU + arc;
        const pz = ab.sz + (ab.tz - ab.sz) * easeU;
        v3.set(px, py, pz);
        q.setFromAxisAngle(look.set(0.2, 0.3, 1).normalize(), Math.atan2(ab.ty - py, ab.tx - px) - Math.PI / 2);
        const sc = (u > 0.75 ? 1 - (u - 0.75) / 0.25 : 1) * 1.95;
        m4.compose(v3, q, s3.setScalar(sc));
        fxAbsMesh.setMatrixAt(kept, m4);
        fxAbs[kept++] = ab;
      }
      fxAbs.length = kept;
      fxAbsMesh.count = kept;
      fxAbsMesh.visible = kept > 0 && fig < 0.35;
      if (kept > 0) fxAbsMesh.instanceMatrix.needsUpdate = true;
    } else { fxAbsMesh.visible = false; }
    if (fxWaveT >= 0) {
      fxWaveT += dt;
      if (fxWaveT > 1.25) { fxWaveT = -1; fxWave.visible = false; }
      else {
        const u = fxWaveT / 1.25;
        fxWave.visible = fig < 0.35;
        fxWave.position.set(0, 0, CELL_R_UM * 0.45);
        fxWave.scale.setScalar(CELL_R_UM * (0.5 + u * 2.6));
        fxWaveMat.color.setHex(fxWaveColor);
        fxWaveMat.opacity = (1 - u) * 0.65;
      }
    }
    lay = {...lay, skin: lay.skin * (1 - fig)};
    virions.visible = glows.visible = antibodies.visible = fig < 0.35;
    if (fig > 0) dist = Math.max(dist, 1.92e6 / (2 * Math.tan(THREE.MathUtils.degToRad(mcam.fov) / 2)) * fig);
    skin.material.opacity = lay.skin * 0.32; skin.visible = lay.skin > 0.01;
    tissue.material.opacity = lay.tissue * (1 - lay.cells) * 0.55; tissue.visible = tissue.material.opacity > 0.01;
    const U = cellMat.uniforms;
    U.uTime.value = sec; membraneMat.uniforms.uTime.value = sec; nucleusMat.uniforms.uTime.value = sec;
    U.uOpacity.value = lay.cells; cells.visible = lay.cells > 0.01;
    U.uColor.value.set(dead ? 0x1f242e : feverK > 0.1 ? 0x4c1d18 : health === 1 ? 0x3b1f32 : 0x1a2d4c);
    U.uRim.value.set(dead ? 0x64748b : feverK > 0.1 ? 0xfbbf24 : health === 1 ? 0xfb7185 : 0x7dd3fc);
    U.uNucleus.value.set(dead ? 0x333842 : health === 1 ? 0x7c2d52 : 0x4338ca);
    focus.visible = lay.cells > 0.01;
    membraneMat.uniforms.uColor.value.set(dead ? 0x262b36 : feverK > 0.1 ? 0x5c1d14 : health === 1 ? 0x451a2b : 0x16324f);
    membraneMat.uniforms.uOpacity.value = 0.46 * lay.cells;
    const fs = M.fightState;
    const pulse = fs && !dead ? 1 + Math.sin(sec * (fs.pulseHz + feverK * 1.4) * Math.PI * 2) * (0.014 + fs.stress * 0.03 + feverK * 0.018) : 1 + Math.sin(sec * (1.4 + feverK * 1.6)) * (0.012 + feverK * 0.015);
    focus.scale.setScalar((fs && !dead ? fs.swellScale : 1) * pulse);
    const shieldTint = fs && fs.defense > 0.15 && !dead;
    membraneMat.uniforms.uRim.value.set(dead ? 0x94a3b8 : feverK > 0.1 ? 0xfbbf24 : shieldTint ? 0x5eead4 : health === 1 || fs?.stress > 0.35 ? 0xfb7185 : 0x67e8f9);
    rimMat.opacity = (0.38 + (shieldTint ? 0.22 * fs.defense : 0) + feverK * 0.2) * lay.cells * (1 - focusBlend(Lf));
    rimMat.color.set(dead ? 0x64748b : feverK > 0.1 ? 0xf59e0b : shieldTint ? 0x5eead4 : health === 1 || fs?.stress > 0.35 ? 0xf43f5e : 0x67e8f9);
    nucleusMat.uniforms.uColor.value.set(dead ? 0x3f444f : health === 1 ? 0x881337 : 0x312e81);
    nucleusMat.uniforms.uRim.value.set(dead ? 0x94a3b8 : health === 1 ? 0xfda4af : 0x93c5fd);
    nucleusMat.uniforms.uOpacity.value = 0.90 * lay.cells;
    mito.color.set(dead ? 0x64748b : 0xf59e0b);
    const fluidBg = dead ? 0x0a0c12 : feverK > 0.1 ? 0x1c0a08 : health === 1 ? 0x13070d : 0x060b16;
    const stageBg = dead ? 0x090b10 : 0x060a14;
    bg.set(fluidBg).lerp(tmpC.set(stageBg), fig);
    if (fig > 0.05) { ms.background = null; renderer.setClearColor(bg, 1 - fig * 0.78); }
    else { ms.background = bg; renderer.setClearColor(bg, 1); }
    for (const m of [cellMat, membraneMat, nucleusMat]) { m.uniforms.uFogColor.value.copy(bg); m.uniforms.uFogNear.value = dist * 0.85; m.uniforms.uFogFar.value = dist * 3.2; }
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
    centre.y -= 0.14e6 * fig; // centered cleanly above the compact diagnostic strip
    mcam.position.copy(centre).addScaledVector(M.dir, -dist);
    mcam.up.copy(M.up); mcam.lookAt(centre);
    mcam.near = Math.max(1e-4, dist * 0.02); mcam.far = Math.max(dist * 50, 1e7); mcam.updateProjectionMatrix();
    drift.frame(centre, dist, t, 0.4 * lay.cells * (1 - fig));
    renderer.render(ms, mcam);
    if (M.L < -7.25) deepScales.render(M.L, M.dir, M.up, dt, t);
    return M.L;
  }

  return {
    personFrame, microFrame, goDown, leavePerson, enterPerson, zoomIn, exit, applyAction,
    pickDeep: (x, y) => (M.active && M.L < -7.25 ? deepScales.pick(x, y, M.L) : null),
    state: M,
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
