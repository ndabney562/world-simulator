// Micro scales (issue #227, ADR 0046): the zoom below the street. Person: the Cesium camera
// follows one living-streets resident. Below them a three.js view (sharing the space view's
// renderer, like the space hand-off) dives continuously from a grounded full-body human through
// 3D macro skin, subdermal vessels, a living capillary lumen, endothelial tissue, one cell and
// one virion, at real size. What it shows comes from the Rust micro sim (ws-wasm ws_micro_*).
import {PERSON_RANGE, MICRO_MIN_L, UM, CELL_R_UM, ANTIBODY_UM, MIN_VIRION_PX, MIN_ANTIBODY_PX,
  LForRange, rangeForL, pickResident, shownSize, focusBlend, layers, palette, infoLine, smooth, figureColours, shirtOf, ARCADE} from './micro-rules.js';
import {PATHOGEN_INFO, minLFor, hostKey, hostShares, cityPathogen} from './pathogen-rules.js';
import {MICRO_HEADER_LEN, VIRION_STRIDE, ANTIBODY_STRIDE} from './sim.js';
import {horizontalFov} from './view-math.js';
import {humanSkinMaterial, humanFabricMaterial, macroSkinMaterial, vesselMaterial,
  capillaryWallMaterial, rbcMaterial, plasmaShaftMaterial, leukocyteMaterial,
  mitochondriaMaterial, tissueMaterial, virionMaterial, floaters} from './micro-look.js';
import {AREAS, conditionsFor, cardOf} from './streets-rules.js';
import {DEEP_MIN_L} from './deep-scales-rules.js';
import {DEPTH_LAYERS, layerForState, hostIdentityFor} from './depth-lock-rules.js';
import {initDeepScales} from './deep-scales.js';
import {initBioSystems} from './bio-systems.js';
import {bioSystemById, bioPortalSpecFor} from './bio-systems-rules.js';
import {initMatterWorlds} from './matter-worlds.js';
import {matterById} from './matter-rules.js';
import {createTwilightEnv, createHeroHumanManager} from './hero-human.js';

const PERSON_TOP_L = 0.3;   // the Person stop's log10 width when no street resident is followed (a 3D figure in the micro scene)
const MAX_V = 36 + 24, MAX_AB = 24;

// ---- procedural textures ----
function canvasTex(THREE, size, draw, repeat) {
  const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); t.anisotropy = 4;
  return t;
}
// Natural grounded floor ambient occlusion and subtle atmospheric depth backdrop (zero sci-fi radar rings).
function streetTextures(THREE) {
  const tex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  const ground = tex(512, 512, (g, w, h) => {
    const cx = w * 0.5, cy = h * 0.5;
    const bg = g.createRadialGradient(cx, cy, 0, cx, cy, w * 0.44);
    bg.addColorStop(0, 'rgba(14,15,18,0.44)');
    bg.addColorStop(0.38, 'rgba(14,15,18,0.16)');
    bg.addColorStop(1, 'rgba(14,15,18,0)');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
  });
  const facade = tex(512, 256, (g, w, h) => {
    const rg = g.createRadialGradient(w * 0.5, h * 0.52, 8, w * 0.5, h * 0.52, w * 0.46);
    rg.addColorStop(0, 'rgba(38,44,54,0.20)');
    rg.addColorStop(0.55, 'rgba(20,24,32,0.08)');
    rg.addColorStop(1, 'rgba(10,12,16,0)');
    g.fillStyle = rg; g.fillRect(0, 0, w, h);
  });
  const shadow = tex(128, 128, (g, w) => { const rg = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    rg.addColorStop(0, 'rgba(6,7,10,0.72)'); rg.addColorStop(0.52, 'rgba(6,7,10,0.28)'); rg.addColorStop(1, 'rgba(6,7,10,0)'); g.fillStyle = rg; g.fillRect(0, 0, w, w); });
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
function dermisBackdropTex(THREE) {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
  const bg = g.createRadialGradient(256, 256, 20, 256, 256, 256);
  bg.addColorStop(0, '#5c1822');
  bg.addColorStop(0.45, '#3b0e16');
  bg.addColorStop(1, '#1a060b');
  g.fillStyle = bg; g.fillRect(0, 0, 512, 512);
  // Subtle organic dermal collagen fiber texture.
  let s = 41; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.strokeStyle = 'rgba(220,120,130,0.08)'; g.lineWidth = 2;
  for (let i = 0; i < 64; i++) {
    const x = r() * 512, y = r() * 512, a = r() * Math.PI * 2, len = 60 + r() * 140;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a + 0.4) * len * 0.5, y + Math.sin(a + 0.4) * len * 0.5, x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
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
  const parts = [[new THREE.SphereGeometry(0.72, 40, 28), new THREE.Matrix4(), 0xd9cfca]];
  const up = new THREE.Vector3(0, 1, 0), n = 34, golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i + 0.5) / n * 2, r = Math.sqrt(1 - y * y), t = golden * i, d = new THREE.Vector3(Math.cos(t) * r, y, Math.sin(t) * r);
    const q = new THREE.Quaternion().setFromUnitVectors(up, d);
    parts.push([new THREE.CylinderGeometry(0.026, 0.045, 0.2, 7), new THREE.Matrix4().compose(d.clone().multiplyScalar(0.8), q, new THREE.Vector3(1, 1, 1)), 0xb9aca6]);
    parts.push([new THREE.SphereGeometry(0.07, 10, 6), new THREE.Matrix4().compose(d.clone().multiplyScalar(0.92), q, new THREE.Vector3(1.15, 0.75, 1.15)), 0xffffff]);
  }
  return merge(THREE, parts);
}
function tube(THREE, pts, r, seg = 24, radial = 6) { return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, radial, false); }
const ID = THREE => new THREE.Matrix4();
function bacteriumGeometry(THREE) {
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
function fungusGeometry(THREE) {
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
function prionGeometry(THREE) {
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
// Organic curved bean-shaped mitochondrion geometry (replaces plastic CapsuleGeometry hot dogs).
function beanMitoGeometry(THREE) {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.95, 0.16, 0),
    new THREE.Vector3(-0.35, -0.14, 0.08),
    new THREE.Vector3(0.35, -0.14, -0.06),
    new THREE.Vector3(0.95, 0.18, 0),
  ]);
  const g = new THREE.TubeGeometry(curve, 18, 0.34, 12, false);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const t = Math.min(1, Math.abs(x) / 0.98);
    const taper = Math.sqrt(Math.max(0.06, 1 - t * t * 0.85));
    const cy = 0.16 * t * t - 0.14 * (1 - t * t);
    pos.setY(i, cy + (pos.getY(i) - cy) * taper);
    pos.setZ(i, pos.getZ(i) * taper);
  }
  g.computeVertexNormals();
  return g;
}

export function initMicro({THREE, renderer, C, viewer, sim, streets, plague, toast, cityName = id => `City ${id}`, groundDist}) {
  const ccam = viewer.camera, ctl = viewer.scene.screenSpaceCameraController;
  const getGroundDist = groundDist || (() => ccam.positionCartographic?.height ?? Infinity);
  const body = document.body;
  const P = {id: -1, range: PERSON_RANGE.start, ease: false, locked: false, dive: null, pitch: -0.30};
  const pathHooks = [];

  // ---------- the three.js micro scene (units: micrometres) ----------
  const ms = new THREE.Scene();
  const mcam = new THREE.PerspectiveCamera(55, 1, 1e-3, 1e9);
  ms.environment = createTwilightEnv(THREE, renderer);
  ms.add(new THREE.AmbientLight(0xdce6f2, 0.65));
  const sunL = new THREE.DirectionalLight(0xfff4e4, 1.55); sunL.position.set(-0.65, 1.1, 0.95); ms.add(sunL);
  const rim = new THREE.DirectionalLight(0xdbeafe, 0.55); rim.position.set(0.95, 0.45, -0.5); ms.add(rim);
  const heroHuman = createHeroHumanManager(THREE, ms);

  // ---- 1. 3D Displaced Macro Skin Surface + 3D Vellus Hairs (L = -0.25 -> -2.0, 56 cm -> 1.0 cm) ----
  const macroSkinMat = macroSkinMaterial(THREE);
  const macroSkin = new THREE.Mesh(new THREE.PlaneGeometry(9.5e5, 9.5e5, 96, 96), macroSkinMat);
  macroSkin.position.z = 0;
  macroSkin.renderOrder = 3;
  macroSkin.visible = false;
  ms.add(macroSkin);

  // 220 delicate 3D curved vellus hairs rooted across the central 18 cm skin patch.
  const hairCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(420, 780, 1150),
    new THREE.Vector3(1280, 1950, 2050),
    new THREE.Vector3(2350, 3100, 2500),
  ]);
  const hairGeo = new THREE.TubeGeometry(hairCurve, 7, 26, 5, false);
  const vellusMat = new THREE.MeshStandardMaterial({
    color: 0x735240, roughness: 0.72, metalness: 0.0, transparent: true, opacity: 0, depthWrite: false,
  });
  const HAIR_N = 220;
  const vellusHairs = new THREE.InstancedMesh(hairGeo, vellusMat, HAIR_N);
  {
    let s = 137; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let i = 0; i < HAIR_N; i++) {
      const a = r() * Math.PI * 2, rad = Math.sqrt(r()) * 92000;
      const x = Math.cos(a) * rad, y = Math.sin(a) * rad;
      const h = Math.sin(x * 0.000045) * Math.cos(y * 0.000045) * 1800 + Math.sin(x * 0.00018 + y * 0.00012) * 420;
      e.set((r() - 0.5) * 0.25, (r() - 0.5) * 0.25, 0.35 + (r() - 0.5) * 0.55);
      q.setFromEuler(e);
      const sc = 0.65 + r() * 0.75;
      m.compose(new THREE.Vector3(x, y, h), q, new THREE.Vector3(sc, sc, sc));
      vellusHairs.setMatrixAt(i, m);
    }
  }
  vellusHairs.frustumCulled = false; vellusHairs.renderOrder = 4; vellusHairs.visible = false;
  ms.add(vellusHairs);

  // ---- 2. 3D Subdermal Vascular Plexus + Warm Dermal Collagen Bed (L = -0.9 -> -3.1, 12 cm -> 0.8 mm) ----
  const subdermalGroup = new THREE.Group();
  subdermalGroup.visible = false;
  ms.add(subdermalGroup);

  const dermisBedMat = new THREE.MeshBasicMaterial({map: dermisBackdropTex(THREE), transparent: true, opacity: 0, depthWrite: false});
  const dermisBed = new THREE.Mesh(new THREE.PlaneGeometry(7.2e5, 7.2e5), dermisBedMat);
  dermisBed.position.z = -18000;
  subdermalGroup.add(dermisBed);

  const arteryMat = vesselMaterial(THREE, {color: 0x991b1b, glow: 0xef4444, opacity: 0});
  const veinMat = vesselMaterial(THREE, {color: 0x5b1633, glow: 0xb91c52, opacity: 0});
  {
    const addVessel = (pts, radius, mat, seg = 22) => {
      const m = new THREE.Mesh(tube(THREE, pts.map(p => new THREE.Vector3(...p)), radius, seg, 9), mat);
      subdermalGroup.add(m);
    };
    // Primary dermal arterioles & venules spanning +-8 cm (fills 12 cm & 2 cm frames).
    addVessel([[-85000, -52000, -7500], [-36000, -24000, -5200], [-8500, -4000, -3400], [18000, 14000, -4800], [78000, 46000, -7200]], 1900, arteryMat, 28);
    addVessel([[-72000, 48000, -8200], [-28000, 22000, -5600], [6000, 3500, -4100], [34000, -18000, -5400], [82000, -44000, -7800]], 1700, veinMat, 28);
    addVessel([[12000, -76000, -6800], [6000, -30000, -4600], [-2200, -4200, -3200], [-14000, 28000, -5200], [-38000, 72000, -7600]], 1450, arteryMat, 24);
    addVessel([[-48000, -62000, -7000], [-18000, -22000, -4900], [9500, 8000, -3900], [42000, 56000, -6800]], 1250, veinMat, 22);
    // Secondary continuous edge-to-edge dermal vessels spanning +-3.2 cm (zero cut ends in frame).
    let s = 211; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI + (r() - 0.5) * 0.18;
      const ux = Math.cos(a), uy = Math.sin(a), px = -uy, py = ux;
      const off = (r() - 0.5) * 14000, bend = (r() - 0.5) * 6500;
      const zMid = -2600 - r() * 2000, zEdge = -5200 - r() * 2600;
      addVessel([
        [-ux * 32000 + px * (off + bend), -uy * 32000 + py * (off + bend), zEdge],
        [-ux * 11000 + px * (off - bend * 0.4), -uy * 11000 + py * (off - bend * 0.4), (zEdge + zMid) * 0.5],
        [px * off, py * off, zMid],
        [ux * 11000 + px * (off + bend * 0.45), uy * 11000 + py * (off + bend * 0.45), (zEdge + zMid) * 0.5],
        [ux * 32000 + px * (off - bend), uy * 32000 + py * (off - bend), zEdge],
      ], 340 + r() * 340, i % 3 === 0 ? veinMat : arteryMat, 26);
    }
    // Tertiary continuous capillary arcade spanning +-1.8 cm sweeping smoothly past the central lumen (zero cut ends in 2 cm frame).
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI + (r() - 0.5) * 0.22;
      const ux = Math.cos(a), uy = Math.sin(a), px = -uy, py = ux;
      const off = (i % 2 === 0 ? 1 : -1) * (620 + r() * 1500), bend = (r() - 0.5) * 2200;
      const zMid = -460 - r() * 520, zEdge = -2200 - r() * 1100;
      addVessel([
        [-ux * 18000 + px * (off + bend), -uy * 18000 + py * (off + bend), zEdge],
        [-ux * 5800 + px * (off - bend * 0.35), -uy * 5800 + py * (off - bend * 0.35), (zEdge + zMid) * 0.5],
        [px * off, py * off, zMid],
        [ux * 5800 + px * (off + bend * 0.35), uy * 5800 + py * (off + bend * 0.35), (zEdge + zMid) * 0.5],
        [ux * 18000 + px * (off - bend), uy * 18000 + py * (off - bend), zEdge],
      ], 85 + r() * 95, i % 4 === 0 ? veinMat : arteryMat, 24);
    }
  }

  // ---- 3. Curved Scale-Adaptive Voronoi Capillary Lumen + Volumetric Plasma Shafts (L = -1.9 -> -5.3) ----
  const capCorridor = new THREE.Group();
  capCorridor.visible = false;
  ms.add(capCorridor);

  const capWallMat = capillaryWallMaterial(THREE);
  const capTunnelGeo = new THREE.CylinderGeometry(1.0, 0.92, 6.2, 56, 40, true);
  capTunnelGeo.rotateX(Math.PI / 2);
  capTunnelGeo.translate(0, 0, -0.7);
  {
    const pos = capTunnelGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      pos.setX(i, pos.getX(i) + Math.sin(z * 0.48) * 0.14);
      pos.setY(i, pos.getY(i) + Math.cos(z * 0.36) * 0.08);
    }
    capTunnelGeo.computeVertexNormals();
  }
  const capTunnel = new THREE.Mesh(capTunnelGeo, capWallMat);
  capTunnel.renderOrder = -2;
  capCorridor.add(capTunnel);

  // 3 layered diagonal volumetric plasma light shafts streaming down through the lumen.
  const shaftMat = plasmaShaftMaterial(THREE);
  const plasmaShafts = new THREE.Group();
  [
    {x: 0.18, y: 0.16, z: -0.25, w: 1.35, h: 3.1, rz: -0.58},
    {x: -0.08, y: 0.10, z: -1.05, w: 1.55, h: 3.4, rz: -0.52},
    {x: 0.12, y: -0.04, z: -1.85, w: 1.65, h: 3.6, rz: -0.64},
  ].forEach(s => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), shaftMat);
    m.position.set(s.x, s.y, s.z);
    m.rotation.z = s.rz;
    m.renderOrder = -1;
    plasmaShafts.add(m);
  });
  capCorridor.add(plasmaShafts);

  // Subtle warm interstitial tissue backdrop bridging capillary -> cellular tissue.
  const tissueTex = canvasTex(THREE, 256, (g, n) => cellPattern(g, n, {fill: '#3c1b2c', edge: '#14080f', dots: '#5e2943'}, 5), 2e5 / 170);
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

  // ---- 4. Focus Cell: Translucent Icy-Blue Amoeboid Leukocyte (Macrophage) with Pseudopodia & Organelles ----
  const focus = new THREE.Group(); ms.add(focus);
  const membraneMat = leukocyteMaterial(THREE, {opacity: 0.76, wobble: 0.048});
  const membraneGeo = new THREE.SphereGeometry(CELL_R_UM * 0.92, 64, 42);
  {
    const pos = membraneGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const n = Math.sin(x * 0.34 + 0.4) * Math.cos(y * 0.31 - 0.3) * 0.095 + Math.cos(z * 0.38 + x * 0.22) * 0.065;
      const s = 1.0 + n;
      pos.setXYZ(i, x * s, y * s, z * s * 0.92);
    }
    membraneGeo.computeVertexNormals();
  }
  const membrane = new THREE.Mesh(membraneGeo, membraneMat);
  membrane.renderOrder = 2;
  focus.add(membrane);

  // 14 organic curved pseudopodia arms radiating out of the macrophage body with rounded club tips.
  {
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < 14; i++) {
      const y0 = 1 - (i + 0.5) / 14 * 2;
      const r0 = Math.sqrt(Math.max(0.05, 1 - y0 * y0));
      const th = golden * i;
      const dir = new THREE.Vector3(Math.cos(th) * r0, y0 * 0.85, Math.sin(th) * r0).normalize();
      const perp = new THREE.Vector3(-dir.y, dir.x, 0.25).normalize();
      const reach = i % 3 === 0 ? 17.8 : 13.8 + (i % 4) * 1.15;
      const bend = (i % 2 === 0 ? 1 : -1) * (1.8 + (i % 3) * 0.75);
      const pts = [
        dir.clone().multiplyScalar(CELL_R_UM * 0.72),
        dir.clone().multiplyScalar(CELL_R_UM * 1.02).addScaledVector(perp, bend * 0.45),
        dir.clone().multiplyScalar((CELL_R_UM + reach) * 0.54).addScaledVector(perp, bend),
        dir.clone().multiplyScalar(reach).addScaledVector(perp, bend * 0.55),
      ];
      const curve = new THREE.CatmullRomCurve3(pts);
      const segs = 18, radSegs = 12;
      const armGeo = new THREE.TubeGeometry(curve, segs, 1.32, radSegs, false);
      const apos = armGeo.attributes.position;
      for (let sIdx = 0; sIdx <= segs; sIdx++) {
        const u = sIdx / segs;
        const center = curve.getPointAt(u);
        // Smooth organic taper closing cleanly to a rounded biological tip (zero seam ring).
        const tipClose = u > 0.86 ? Math.sqrt(Math.max(0.01, 1.0 - Math.pow((u - 0.86) / 0.14, 2))) : 1.0;
        const taper = (1.0 - 0.58 * u + 0.12 * Math.sin(u * Math.PI)) * tipClose;
        for (let rIdx = 0; rIdx <= radSegs; rIdx++) {
          const k = sIdx * (radSegs + 1) + rIdx;
          const v = new THREE.Vector3(apos.getX(k), apos.getY(k), apos.getZ(k));
          v.sub(center).multiplyScalar(taper).add(center);
          apos.setXYZ(k, v.x, v.y, v.z);
        }
      }
      armGeo.computeVertexNormals();
      const armMesh = new THREE.Mesh(armGeo, membraneMat);
      armMesh.renderOrder = 2;
      focus.add(armMesh);
    }
  }

  // Translucent multi-lobed leukocyte nucleus + nucleolus + 3D chromatin fibers centered at (0, 0, 0)
  // so zooming deep into the macrophage physically enters the nuclear interior and resolves onto chromatin -> DNA!
  const nucleusMat = tissueMaterial(THREE, {opacity: 0.88, rim: 0x7dd3fc, nucleusAmount: 0, wobble: 0.022});
  const nucleus = new THREE.Mesh(new THREE.SphereGeometry(CELL_R_UM * 0.36, 36, 26), nucleusMat);
  nucleus.renderOrder = 0;
  nucleus.position.set(0, 0, 0); focus.add(nucleus);
  const lobe2 = new THREE.Mesh(new THREE.SphereGeometry(CELL_R_UM * 0.27, 28, 20), nucleusMat);
  lobe2.position.set(-2.3, 0.95, 0.35); lobe2.renderOrder = 0; focus.add(lobe2);
  const lobe3 = new THREE.Mesh(new THREE.SphereGeometry(CELL_R_UM * 0.24, 24, 18), nucleusMat);
  lobe3.position.set(2.1, 1.45, -0.45); lobe3.renderOrder = 0; focus.add(lobe3);

  // Mesoscale 3D Nuclear Interior & Chromatin Territory Loops (0.35 um - 3.4 um)
  // Bridges the 2.8 um -> 282 nm gap (L = -4.8 -> -6.9) so entering the nucleus never drops into a black void.
  function makeChromatinBioMat(THREE, {color, rim, deep, depthWrite = false, freq = 140.0}) {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite,
      uniforms: {
        uTime: {value: 0},
        uOpacity: {value: 0},
        uFreq: {value: freq},
        uColor: {value: new THREE.Color(color)},
        uRim: {value: new THREE.Color(rim)},
        uDeep: {value: new THREE.Color(deep)},
      },
      vertexShader: `
        varying vec3 vN, vV, vLocal;
        void main() {
          vLocal = position;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying vec3 vN, vV, vLocal;
        uniform float uTime, uOpacity, uFreq;
        uniform vec3 uColor, uRim, uDeep;
        void main() {
          vec3 N = normalize(vN), V = normalize(vV);
          float ndv = clamp(dot(N, V), 0.0, 1.0);
          float grain = 0.5 + 0.5 * sin(vLocal.x * uFreq + uTime * 0.35) * cos(vLocal.y * uFreq - vLocal.z * uFreq * 0.78);
          float core = pow(ndv, 1.25);
          float fres = pow(1.0 - ndv, 2.15);
          vec3 col = mix(uDeep, uColor, 0.24 + 0.62 * core + 0.14 * grain) + uRim * (fres * 0.92 + 0.08 * grain);
          gl_FragColor = vec4(col, uOpacity);
          #include <colorspace_fragment>
        }
      `,
    });
  }

  const nuclearInteriorGroup = new THREE.Group();
  const laminaMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a2540, emissive: 0x072642, emissiveIntensity: 0.55,
    roughness: 0.55, side: THREE.BackSide, transparent: true, opacity: 0, depthWrite: false,
  });
  const laminaShell = new THREE.Mesh(new THREE.SphereGeometry(CELL_R_UM * 0.34, 32, 24), laminaMat);
  nuclearInteriorGroup.add(laminaShell);
  const mesoChromMatA = makeChromatinBioMat(THREE, {color: 0x38bdf8, rim: 0xbae6fd, deep: 0x082742, depthWrite: false, freq: 14.0});
  const mesoChromMatB = makeChromatinBioMat(THREE, {color: 0x818cf8, rim: 0xc7d2fe, deep: 0x1e1b4b, depthWrite: false, freq: 14.0});
  for (let i = 0; i < 14; i++) {
    const a0 = (i / 14) * Math.PI * 2 + 0.25;
    const rad = 0.78 + (i % 4) * 0.46; // route territories around central viewing corridor so central chromatin stays clear
    const zSpan = 0.35 + (i % 3) * 0.52;
    const pts = [];
    for (let k = 0; k <= 16; k++) {
      const u = (k / 16) * 2 - 1;
      const a = a0 + u * 1.15;
      const rr = rad + Math.sin(u * 4.5 + i) * 0.16;
      pts.push(new THREE.Vector3(Math.cos(a) * rr, Math.sin(a) * rr * 0.86, u * zSpan + Math.cos(u * 3 + i) * 0.18));
    }
    const rTube = 0.045 + (i % 3) * 0.022;
    nuclearInteriorGroup.add(new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 76, rTube, 14, false),
      i % 2 === 0 ? mesoChromMatA : mesoChromMatB,
    ));
  }
  nuclearInteriorGroup.visible = false;
  focus.add(nuclearInteriorGroup);

  // High-resolution 30 nm chromatin fiber & 11 nm nucleosome octamers physically inside the central cell nucleus
  // Scaled to true nanometer dimensions (0.012 um = 12 nm nucleosome) so at L = -6.75 (178 nm across)
  // the coiled solenoid fills the center of the viewport smoothly and resolves straight into DNA!
  const chromatinGroup = new THREE.Group();
  const chromatinMat = makeChromatinBioMat(THREE, {color: 0x38bdf8, rim: 0xbae6fd, deep: 0x0c2d4d, depthWrite: true, freq: 180.0});
  const chromatinStrandBMat = makeChromatinBioMat(THREE, {color: 0x818cf8, rim: 0xc7d2fe, deep: 0x1e1b4b, depthWrite: true, freq: 180.0});
  const histoneMat = makeChromatinBioMat(THREE, {color: 0x7c5cff, rim: 0xddd6fe, deep: 0x241654, depthWrite: true, freq: 180.0});
  {
    const linkerA = [], linkerB = [];
    const N_SPOOL = 18;
    const spoolGeo = new THREE.SphereGeometry(0.0115, 22, 16);
    {
      const p = spoolGeo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i) * 0.72, z = p.getZ(i);
        const lobe = 1.0 + 0.11 * Math.cos(Math.atan2(z, x) * 4.0) * Math.cos(y * 180.0);
        p.setXYZ(i, x * lobe, y * lobe, z * lobe);
      }
      spoolGeo.computeVertexNormals();
    }
    for (let i = 0; i < N_SPOOL; i++) {
      const u = (i / (N_SPOOL - 1)) * 2 - 1;
      const x = u * 0.24;
      const a = i * 1.15;
      const solR = 0.018 * (0.25 + 0.75 * Math.min(1, Math.abs(u) * 2.4));
      const spool = new THREE.Mesh(spoolGeo, histoneMat);
      spool.position.set(x, Math.sin(a) * solR, Math.cos(a) * solR);
      spool.rotation.set(a * 0.6, 0.4, Math.PI / 2 + Math.sin(a) * 0.35);
      chromatinGroup.add(spool);
    }
    for (let k = 0; k <= 120; k++) {
      const u = (k / 120) * 2 - 1;
      const x = u * 0.26;
      const a = u * 26.0;
      const r = 0.014 + 0.010 * Math.min(1, Math.abs(u) * 2.0);
      linkerA.push(new THREE.Vector3(x, Math.sin(a) * r, Math.cos(a) * r));
      linkerB.push(new THREE.Vector3(x, -Math.sin(a) * r, -Math.cos(a) * r));
    }
    chromatinGroup.add(
      new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(linkerA), 140, 0.0032, 14, false), chromatinMat),
      new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(linkerB), 140, 0.0032, 14, false), chromatinStrandBMat),
    );
  }
  for (let sIdx = 0; sIdx < 8; sIdx++) {
    const pts = [];
    const ang0 = (sIdx / 8) * Math.PI * 2 + 0.35;
    const rad = 0.085 + (sIdx % 3) * 0.055;
    const zOff = (sIdx % 2 === 0 ? -0.065 : -0.115) - (sIdx % 3) * 0.025;
    for (let k = 0; k <= 40; k++) {
      const u = (k / 40) * 2 - 1;
      const a = ang0 + u * 1.45;
      pts.push(new THREE.Vector3(
        Math.cos(a) * rad + Math.sin(u * 9 + sIdx) * 0.014,
        Math.sin(a) * rad * 0.72 + Math.cos(u * 7 + sIdx) * 0.012,
        zOff + Math.sin(u * 4 + sIdx) * 0.022,
      ));
    }
    chromatinGroup.add(new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 64, 0.0036, 12, false),
      sIdx % 2 === 0 ? chromatinMat : chromatinStrandBMat,
    ));
  }
  chromatinGroup.visible = false;
  focus.add(chromatinGroup);

  const rimMat = new THREE.MeshBasicMaterial({color: 0xbae6fd, side: THREE.BackSide, transparent: true, opacity: 0.32, depthWrite: false});
  const rimShell = new THREE.Mesh(new THREE.SphereGeometry(CELL_R_UM * 1.01, 56, 36), rimMat); rimShell.visible = false; focus.add(rimShell);
  const nucleolusMat = tissueMaterial(THREE, {color: 0x0c4a6e, rim: 0x7dd3fc, opacity: 0.72, nucleusAmount: 0, wobble: 0.04});
  const nucleolus = new THREE.Mesh(new THREE.SphereGeometry(CELL_R_UM * 0.125, 24, 16), nucleolusMat);
  nucleolus.position.set(1.4, -0.35, 0.35); focus.add(nucleolus);

  // Sinuous closed-loop Endoplasmic Reticulum (ER) cisternal ribbons wrapping the nucleus.
  const erMat = new THREE.MeshPhysicalMaterial({
    color: 0x56c2eb, emissive: 0x0c4a6e, roughness: 0.42, clearcoat: 0.28, transparent: true, opacity: 0.28, depthWrite: false,
  });
  for (let k = 0; k < 4; k++) {
    const pts = [];
    const baseR = 4.15 + k * 0.42, tilt = (k - 1.5) * 0.42;
    for (let i = 0; i < 16; i++) {
      const u = i / 16, a = u * Math.PI * 2;
      const rad = baseR + Math.sin(a * 3 + k) * 0.35;
      pts.push(new THREE.Vector3(0.4 + Math.cos(a) * rad, 0.2 + Math.sin(a) * rad * Math.cos(tilt), Math.sin(a) * rad * Math.sin(tilt) + Math.cos(a * 2 + k) * 0.8));
    }
    focus.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 44, 0.095, 8, true), erMat));
  }

  // 6 organic bean-shaped mitochondria with folded cristae shader.
  const mitoMat = mitochondriaMaterial(THREE);
  const beanGeo = beanMitoGeometry(THREE);
  for (let i = 0; i < 6; i++) {
    const o = new THREE.Mesh(beanGeo, mitoMat);
    const a = i * 1.08 + 0.4, rr = 5.6 + (i % 2) * 1.05;
    o.position.set(Math.cos(a) * rr, Math.sin(a) * rr, ((i % 3) - 1) * 2.0);
    o.rotation.set(a * 0.5, i * 0.9, a + 0.8);
    o.scale.setScalar(0.82 + (i % 3) * 0.12);
    focus.add(o);
  }

  // Delicate icy-cyan cytoskeletal actin filaments radiating to the amoeboid membrane.
  const cytoMat = new THREE.MeshBasicMaterial({color: 0xbae6fd, transparent: true, opacity: 0.12, depthWrite: false});
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.2, z0 = ((i % 3) - 1) * 1.6;
    const pts = [
      new THREE.Vector3(0.4 + Math.cos(a) * 3.6, 0.2 + Math.sin(a) * 3.6, z0 * 0.5),
      new THREE.Vector3(Math.cos(a + 0.12) * 6.5, Math.sin(a + 0.12) * 6.5, z0),
      new THREE.Vector3(Math.cos(a - 0.05) * 8.9, Math.sin(a - 0.05) * 8.9, z0 * 0.7),
    ];
    focus.add(new THREE.Mesh(tube(THREE, pts, 0.03, 12, 5), cytoMat));
  }

  const vMat = virionMaterial(THREE);
  const floatTex = glowTex(THREE), drift = floaters(THREE, floatTex); ms.add(drift.pts);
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
  const glowPos = new Float32Array(MAX_V * 3), glowCol = new Float32Array(MAX_V * 3);
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.BufferAttribute(glowPos, 3).setUsage(THREE.DynamicDrawUsage));
  glowGeo.setAttribute('color', new THREE.BufferAttribute(glowCol, 3).setUsage(THREE.DynamicDrawUsage));
  const glows = new THREE.Points(glowGeo, new THREE.PointsMaterial({size: 16, sizeAttenuation: false, map: glowTex(THREE), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending}));
  glows.frustumCulled = false; ms.add(glows);

  // ---- 3D Capillary Bloodstream Layer: 96 smooth Evans-Fung biconcave RBCs inside capCorridor ----
  function rbcGeometry() {
    const pts = [], steps = 28;
    const evansY = u => {
      const s = Math.sqrt(Math.max(0, 1 - u * u));
      return 0.5 * s * (0.207 + 2.003 * u * u - 1.123 * u * u * u * u) * 2.75;
    };
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      pts.push(new THREE.Vector2(Math.max(0.015, u * 3.6), evansY(u)));
    }
    for (let i = steps - 1; i >= 0; i--) {
      const u = i / steps;
      pts.push(new THREE.Vector2(Math.max(0.015, u * 3.6), -evansY(u)));
    }
    const geo = new THREE.LatheGeometry(pts, 36);
    geo.computeVertexNormals();
    return geo;
  }
  const RBC_N = 96;
  const rbcMat = rbcMaterial(THREE);
  const rbcs = new THREE.InstancedMesh(rbcGeometry(), rbcMat, RBC_N);
  const rbcData = [];
  { let s = 73; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < RBC_N; i++) {
      const a = (i / RBC_N) * Math.PI * 2 + (r() - 0.5) * 0.45;
      const zNorm = -2.85 + (i / RBC_N) * 3.45 + (r() - 0.5) * 0.25;
      const nearCenter = Math.abs(zNorm) < 0.65;
      const rNorm = nearCenter ? (0.42 + r() * 0.42) : (0.14 + Math.sqrt(r()) * 0.68);
      rbcData.push({ang: a, rNorm, zNorm, rx: r() * 6, ry: r() * 6, sp: 0.22 + r() * 0.34, sc: 0.78 + r() * 0.48});
    }
  }
  rbcs.frustumCulled = false; rbcs.visible = false; capCorridor.add(rbcs);

  // ---- Interactive Micro FX: Homing Y-shaped Antibodies, Antiviral Sterilization Wave, Fever Thermal Surge ----
  const FX_AB_N = 12;
  const fxAbMat = new THREE.MeshStandardMaterial({color: 0x67e8f9, emissive: 0x06b6d4, emissiveIntensity: 0.85, roughness: 0.25, transparent: true, opacity: 0.95});
  const fxAbsMesh = new THREE.InstancedMesh(antibodyGeometry(THREE), fxAbMat, FX_AB_N);
  fxAbsMesh.count = 0; fxAbsMesh.frustumCulled = false; ms.add(fxAbsMesh);
  const fxAbs = [];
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

  // ---- 5. Grounded Articulated Full-Body Human Figure (zero hologram, zero scanlines, zero radar rings) ----
  const FIG_SCALE = 1e6;
  const V = {id: -1, health: 0, female: false, city: 0, name: '', picks: 0, fig: null};
  const NATURAL_SHIRTS = [0x334e68, 0x485648, 0x5c4038, 0x3e4c59, 0x7a5c4d, 0x4a5568, 0x6b4c5e, 0x3b5958];
  const NATURAL_PANTS = [0x242c38, 0x2a2e33, 0x36302a, 0x1e293b];

  function buildFigure(female) {
    const g = new THREE.Group(), mats = {};
    const skinM = mats.skin = humanSkinMaterial(THREE, {color: 0xd9a07a, opacity: 1});
    const shirtM = mats.shirt = humanFabricMaterial(THREE, {color: 0x334e68, opacity: 1});
    const pantsM = mats.pants = humanFabricMaterial(THREE, {color: 0x242c38, opacity: 1});
    const hairM = mats.hair = humanFabricMaterial(THREE, {color: 0x261a14, opacity: 1});
    const shoeM = mats.shoe = humanFabricMaterial(THREE, {color: 0x1e2128, opacity: 1});
    const eyeM = mats.eye = new THREE.MeshStandardMaterial({color: 0x1a1614, roughness: 0.25, transparent: true, opacity: 1});
    const addTo = (parent, geo, m, x, y, z, sx = 1, sy = 1, sz = 1) => {
      const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); parent.add(o); return o;
    };
    const lathe = (parent, prof, m, sx = 1, sz = 1, y = 0, seg = 36) =>
      addTo(parent, new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r, h)), seg), m, 0, y, 0, sx, 1, sz);

    const person = new THREE.Group(); g.add(person);
    const sw = female ? 0.93 : 1.07;

    // Pelvis / hips (y = 0.84 -> 0.96 m, tucked cleanly inside shirt hem).
    lathe(person, [[0.001, 0.81], [0.138, 0.85], [0.145, 0.90], [0.134, 0.95], [0.001, 0.96]], pantsM, female ? 1.02 : 0.96, 0.52, 0, 32);

    // Articulated Left & Right Legs (hip at y = 0.86 down to shoes at y = 0.0).
    const legs = [];
    for (const sx of [-1, 1]) {
      const legG = new THREE.Group();
      legG.position.set(sx * 0.092, 0.86, 0);
      person.add(legG);
      // Thigh (0 -> -0.43)
      lathe(legG, [[0.056, -0.43], [0.062, -0.34], [0.074, -0.18], [0.082, -0.02], [0.068, 0.02]], pantsM, 0.96, 1.04, 0, 24);
      const kneeG = new THREE.Group();
      kneeG.position.set(0, -0.43, 0);
      legG.add(kneeG);
      // Calf / shin (0 -> -0.39)
      lathe(kneeG, [[0.042, -0.39], [0.046, -0.30], [0.058, -0.14], [0.055, -0.02], [0.054, 0.02]], pantsM, 0.94, 1.0, 0, 24);
      // Ankle & sculpted shoe resting flat on y = 0
      addTo(kneeG, new THREE.CylinderGeometry(0.036, 0.034, 0.05, 16), skinM, 0, -0.40, 0);
      addTo(kneeG, new THREE.SphereGeometry(0.046, 18, 12), shoeM, 0, -0.425, 0.015, 0.95, 0.68, 1.65);
      addTo(kneeG, new THREE.BoxGeometry(0.084, 0.022, 0.16), shoeM, 0, -0.445, 0.025);
      legs.push({legG, kneeG, sx});
    }
    // Natural relaxed contrapposto stance.
    legs[0].legG.rotation.set(0.02, -0.04, 0.025);
    legs[1].legG.rotation.set(-0.07, 0.10, -0.04);
    legs[1].kneeG.rotation.x = 0.09;

    // Upper torso (pivot at waist y = 0.92 m, hem draping cleanly over hips).
    const upper = new THREE.Group(); upper.position.set(0, 0.92, 0); person.add(upper);
    const torsoProf = female
      ? [[0.001, -0.07], [0.168, -0.05], [0.146, 0.03], [0.132, 0.13], [0.158, 0.27], [0.184, 0.40], [0.168, 0.47], [0.118, 0.51], [0.068, 0.525]]
      : [[0.001, -0.07], [0.172, -0.05], [0.158, 0.03], [0.156, 0.15], [0.184, 0.30], [0.204, 0.42], [0.188, 0.475], [0.125, 0.515], [0.072, 0.53]];
    lathe(upper, torsoProf, shirtM, sw, 0.66, 0, 40);

    // Exposed open-collar upper chest skin + clavicle + neck (exact warm skin dive target at y = 1.46 m!).
    addTo(upper, new THREE.SphereGeometry(0.105, 28, 20), skinM, 0, 0.455, 0.052, 1.24 * sw, 0.92, 0.68);
    lathe(upper, [[0.066, 0.47], [0.054, 0.535], [0.052, 0.595], [0.055, 0.635]], skinM, 0.98, 1.02, 0, 28);

    // Head (pivot at y = 0.595 on upper -> 1.515 m from feet, crown at ~1.75 m).
    const headG = new THREE.Group(); headG.position.set(0, 0.595, 0.008); upper.add(headG);
    lathe(headG, [[0.001, 0.0], [0.044, 0.015], [0.068, 0.052], [0.084, 0.105], [0.088, 0.155], [0.078, 0.200], [0.048, 0.226], [0.001, 0.234]], skinM, 0.94, 1.08, 0, 36);
    // Subtle sculpted facial landmarks: nose, brow, ears, eyes.
    const nose = addTo(headG, new THREE.ConeGeometry(0.014, 0.038, 12), skinM, 0, 0.098, 0.092, 0.82, 1.0, 0.88);
    nose.rotation.x = 0.28;
    addTo(headG, new THREE.SphereGeometry(0.016, 12, 10), skinM, 0, 0.125, 0.084, 2.2, 0.48, 0.52); // brow ridge
    for (const sx of [-1, 1]) {
      addTo(headG, new THREE.SphereGeometry(0.018, 12, 10), skinM, sx * 0.084, 0.105, -0.004, 0.45, 1.35, 0.72); // ear
      addTo(headG, new THREE.SphereGeometry(0.0082, 10, 8), eyeM, sx * 0.028, 0.115, 0.084, 1.15, 0.78, 0.6); // eye
    }
    // Natural sculpted hair cap tilted cleanly above the forehead so eyes & brow are 100% clear.
    const hairCap = addTo(headG, new THREE.SphereGeometry(0.093, 28, 22, 0, Math.PI * 2, 0, Math.PI * 0.46), hairM, 0, 0.145, -0.004, 0.98, 1.04, 1.12);
    hairCap.rotation.x = -0.26;
    addTo(headG, new THREE.SphereGeometry(0.084, 22, 16), hairM, 0, 0.148, -0.028, 0.98, 1.04, 0.95);
    if (female) {
      addTo(headG, new THREE.SphereGeometry(0.094, 22, 16), hairM, 0, 0.055, -0.045, 1.08, 1.42, 0.78);
    }

    // Both Articulated Arms (smoothly blended deltoid sleeve + bare upper arm + elbow + bare forearm + sculpted hand).
    const arms = [];
    for (const sx of [-1, 1]) {
      const armG = new THREE.Group();
      armG.position.set(sx * (0.184 * sw), 0.425, 0.004);
      upper.add(armG);
      // Shoulder cap + short shirt sleeve (0 -> -0.15)
      addTo(armG, new THREE.SphereGeometry(0.052, 18, 14), shirtM, 0, 0.005, 0, 1.02, 1.04, 0.98);
      lathe(armG, [[0.046, -0.155], [0.051, -0.06], [0.049, 0.01]], shirtM, 0.96, 0.98, 0, 20);
      // Bare lower upper-arm (-0.15 -> -0.29)
      lathe(armG, [[0.036, -0.29], [0.042, -0.20], [0.045, -0.145]], skinM, 0.96, 1.0, 0, 20);
      // Elbow + bare forearm + sculpted hand
      const foreG = new THREE.Group();
      foreG.position.set(0, -0.29, 0);
      foreG.rotation.x = -0.14;
      armG.add(foreG);
      addTo(foreG, new THREE.SphereGeometry(0.036, 14, 10), skinM, 0, 0, 0);
      lathe(foreG, [[0.025, -0.25], [0.032, -0.14], [0.037, -0.02], [0.034, 0.01]], skinM, 0.95, 1.02, 0, 20);
      // Sculpted palm & fingers silhouette
      addTo(foreG, new THREE.SphereGeometry(0.032, 14, 10), skinM, 0, -0.295, 0.006, 0.62, 1.48, 1.05);
      addTo(foreG, new THREE.SphereGeometry(0.014, 10, 8), skinM, -sx * 0.016, -0.275, 0.026, 0.72, 1.35, 0.85);
      armG.rotation.z = sx * 0.085;
      arms.push({armG, foreG, sx});
    }

    // Soft grounded floor AO shadow and subtle atmospheric depth backdrop (zero cyan radar rings).
    const street = streetTextures(THREE);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.6), new THREE.MeshBasicMaterial({map: street.ground, transparent: true, depthWrite: false}));
    ground.rotation.x = -Math.PI / 2; ground.position.set(0, 0.0, 0); g.add(ground); mats.ground = ground.material;
    const facade = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 3.8), new THREE.MeshBasicMaterial({map: street.facade, transparent: true, depthWrite: false}));
    facade.position.set(0, 1.05, -1.8); g.add(facade); mats.facade = facade.material;
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.38, 32), new THREE.MeshBasicMaterial({map: street.shadow, transparent: true, depthWrite: false}));
    shadow.rotation.x = -Math.PI / 2; shadow.position.set(0, 0.002, 0); shadow.scale.set(1.05, 0.75, 1); g.add(shadow); mats.shadow = shadow.material;

    const root = new THREE.Group(); root.add(g); g.position.set(0, -0.88, -0.07);
    root.scale.setScalar(FIG_SCALE);
    return {root, mats, body: g, rig: {person, upper, head: headG, arms, legs}};
  }
  function dressFigure(f, id, health) {
    const fc = figureColours(id, health, false, shirtOf(id), M.pathogen);
    const dead = health === 2, sick = health === 1;
    const skinHex = dead ? 0x8f9296 : sick ? 0xc89e8c : fc.skin;
    const sssHex = dead ? 0x52565c : sick ? 0xb43c3c : 0xb84a39;
    const shirtHex = dead ? 0x4b5158 : NATURAL_SHIRTS[shirtOf(id) % NATURAL_SHIRTS.length];
    const pantsHex = dead ? 0x2d3136 : NATURAL_PANTS[(id >> 3) % NATURAL_PANTS.length];
    f.mats.skin.uniforms.uColor.value.set(skinHex);
    f.mats.skin.uniforms.uSss.value.set(sssHex);
    f.mats.shirt.uniforms.uColor.value.set(shirtHex);
    f.mats.pants.uniforms.uColor.value.set(pantsHex);
    f.mats.hair.uniforms.uColor.value.set(dead ? 0x3b3d40 : 0x261a14);
    // Sync macro skin surface color to match the exact human skin tone seamlessly!
    macroSkinMat.uniforms.uColor.value.set(skinHex);
    macroSkinMat.uniforms.uDermis.value.set(dead ? 0x4b3f44 : sick ? 0x9e1b28 : 0x8f2428);
  }
  const figs = {};

  const deepScales = initDeepScales({THREE, renderer});
  const bioSystems = initBioSystems({THREE, renderer});
  const matterWorlds = initMatterWorlds({THREE, renderer});
  const M = {active: false, virtual: false, resident: null, matter: 'human', bioSystem: 'atlas', minL: MICRO_MIN_L, layerMinL: DEEP_MIN_L, layerMaxL: -0.15, pathogen: 'virus', L: 0, targetL: -0.38, top: 0.5, dir: new THREE.Vector3(0, -0.04, -1).normalize(), up: new THREE.Vector3(0, 1, 0),
    pan: new THREE.Vector3(), focusPos: new THREE.Vector3(), atlasFocus: new THREE.Vector3(), atlasDist: 72, focusTarget: null, focusLabel: '',
    snap: null, shown: [], focusIdx: -1, lastCond: '', lastSend: 0, lastInfo: 0, health: 0};
  function readStreetResident(id) {
    if (!(id >= 0) || !streets?.active) return null;
    const info = sim.streets?.resident?.(id);
    const card = cardOf(info, streets.graph?.streets);
    if (!card) return null;
    const rawCity = streets.area?.name || cityName(streets.place || 0) || '';
    return {id, name: card.name, meta: card.meta, city: rawCity.split(',')[0].trim()};
  }
  function resetBodyFraming() {
    bioSystems.resetFraming?.();
    M.pan.set(0, 0, 0); M.focusTarget = null; M.focusLabel = '';
    M.dir.set(0, -0.04, -1).normalize(); M.up.set(0, 1, 0);
  }
  function setMatter(id) {
    const next = matterById(id).id;
    M.matter = next;
    M.pan.set(0, 0, 0); M.focusTarget = null; M.focusLabel = '';
    hostCard();
    return next;
  }
  function setBioSystem(id) {
    const next = bioSystemById(id).id;
    M.matter = 'human';
    M.bioSystem = next;
    bioSystems.resetAnchor?.();
    M.pan.set(0, 0, 0); M.focusTarget = null; M.focusLabel = '';
    if (M.active) {
      if (next === 'atlas') {
        M.targetL = DEPTH_LAYERS.body.entryL;
        bioSystems.resetFraming?.();
      } else if (M.L < -1.20) {
        M.targetL = -0.45;
      }
    }
    hostCard();
    return next;
  }
  const hfov = () => 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(mcam.fov) / 2) * mcam.aspect);
  const distForL = L => rangeForL(L, hfov()) / UM; // micrometres
  const mRay = new THREE.Raycaster(), mRight = new THREE.Vector3();
  function panBy(rightNorm, upNorm) {
    if (!M.active) return;
    if (M.L < -7.6) { deepScales.panBy(rightNorm, upNorm, M.dir, M.up); return; }
    const inMatter = M.matter !== 'human';
    const inAtlas = !inMatter && M.L > -2.35;
    const dist = inMatter ? matterWorlds.dist : (inAtlas ? bioSystems.dist : distForL(M.L));
    mRight.crossVectors(M.dir, M.up).normalize();
    const fovRad = THREE.MathUtils.degToRad(inMatter ? 50 : (inAtlas ? 55 : mcam.fov));
    const stepY = 2 * dist * Math.tan(fovRad / 2);
    const stepX = stepY * mcam.aspect;
    M.pan.addScaledVector(mRight, -rightNorm * stepX).addScaledVector(M.up, upNorm * stepY);
    const maxPan = inMatter ? Math.max(6, dist * 2.2) : (inAtlas ? 42 : Math.max(250, dist * 8.0));
    if (M.pan.length() > maxPan) M.pan.setLength(maxPan);
  }
  function pickMicro(clientX, clientY) {
    if (!M.active) return null;
    if (M.L < -7.25) return deepScales.pick(clientX, clientY, M.L);
    if (M.matter !== 'human') return null;
    const useBioPick = M.L > -2.35;
    if (useBioPick) {
      const hit = bioSystems.pick(M.bioSystem, M.L, clientX, clientY);
      if (hit) {
        if (hit.sysId) {
          setBioSystem(hit.sysId);
          M.focusLabel = hit.label;
        } else {
          M.focusTarget = hit.point.clone();
          M.pan.set(0, 0, 0);
          M.focusLabel = hit.label;
        }
      }
      return hit;
    }
    const ndc = new THREE.Vector2((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
    mRay.setFromCamera(ndc, mcam);
    const checks = [
      [virions.visible && virions.count > 0 ? virions : null, PATHOGEN_INFO[M.pathogen]?.label || 'Pathogen'],
      [rbcs.visible ? rbcs : null, 'Red Blood Cell'],
      [focus.visible ? focus : null, 'Macrophage'],
      [cells.visible ? cells : null, 'Tissue Cell'],
    ];
    for (const [obj, label] of checks) {
      if (!obj) continue;
      const hits = mRay.intersectObject(obj, true);
      if (hits.length) {
        M.focusTarget = hits[0].point.clone();
        M.pan.set(0, 0, 0);
        M.focusLabel = label;
        return {label, point: hits[0].point};
      }
    }
    return null;
  }
  function resetView() {
    M.pan.set(0, 0, 0); M.focusTarget = null; M.focusLabel = '';
    deepScales.resetView();
  }

  // ---------- person mode (Cesium) ----------
  const hfovE = () => horizontalFov(ccam.frustum.fov, ccam.frustum.aspectRatio);
  function enterPerson(id, range = PERSON_RANGE.start) {
    if (P.id !== id) { P.locked = false; }
    P.id = id; streets.follow(id); streets.select(id);
    P.range = personStopRange(range); P.ease = true; P.dive = null;
    ctl.minimumZoomDistance = 0.5;
    ctl.enableCollisionDetection = false;
    body.classList.add('person');
    const zb = document.getElementById('resident-zoom');
    if (zb) zb.textContent = 'Explore Body';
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
    ctl.enableCollisionDetection = true;
    body.classList.remove('person');
    const zb = document.getElementById('resident-zoom');
    if (zb) zb.textContent = 'Follow';
  }
  const target = new C.Cartesian3(), aimUp = new C.Cartesian3();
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
    const band = clearBand(), vh = 2 * r * Math.tan(ccam.frustum.fovy / 2);
    const lift = (band.foot - 0.5) * vh;
    C.Cartesian3.add(target, C.Cartesian3.multiplyByScalar(C.Ellipsoid.WGS84.geodeticSurfaceNormal(target, aimUp), lift, aimUp), target);
    ccam.lookAt(target, new C.HeadingPitchRange(h, p, r));
    const L = LForRange(r, hfovE());
    if (P.dive !== null && !P.ease) { const want = P.dive; P.dive = null; enter(L); M.targetL = want; }
    return L;
  }
  function clearBand() {
    const cv = viewer.scene.canvas, W = cv.clientWidth, H = cv.clientHeight, mid = W / 2;
    const over = id => { const e = document.getElementById(id); if (!e || e.hidden || !e.getClientRects().length) return null;
      const r = e.getBoundingClientRect(); return r.left < mid + W * 0.12 && r.right > mid - W * 0.12 ? r : null; };
    let bottom = H * 0.8, top = H * 0.08;
    for (const id of ['resident', 'dock', 'powers']) { const r = over(id); if (r) bottom = Math.min(bottom, r.top - 14); }
    for (const id of ['status', 'search-bar']) { const r = over(id); if (r) top = Math.max(top, r.bottom + 10); }
    return {foot: bottom / H, top: top / H};
  }
  function personStopRange(rL) {
    const band = clearBand();
    const span = Math.max(0.2, band.foot - band.top);
    return Math.max(rL, 2.1 / span / (2 * Math.tan(ccam.frustum.fovy / 2)));
  }
  let lastExitAt = 0, microPauseTimer = null;
  function pickStreetOverride() {
    if (!streets.active) return null;
    const rid = pickResident(streets.onScreen(), viewer.scene.canvas.clientWidth, viewer.scene.canvas.clientHeight, streets.selected);
    if (rid < 0) return null;
    return {resident: rid, health: streets.healthOf(rid), female: (rid & 1) === 1, city: streets.place || 0};
  }
  function nearestStreetArea() {
    const cp = ccam.positionCartographic;
    const lat = cp ? C.Math.toDegrees(cp.latitude) : AREAS[0].lat;
    const lon = cp ? C.Math.toDegrees(cp.longitude) : AREAS[0].lon;
    let best = AREAS[0], bd = Infinity;
    for (const a of AREAS) {
      const d = (a.lat - lat) ** 2 + (a.lon - lon) ** 2;
      if (d < bd) { bd = d; best = a; }
    }
    return best;
  }
  function zoomIn() {
    if (M.active || P.ease || descentTimer) return false;
    if (P.id >= 0) {
      if (C.Cartesian3.magnitude(ccam.position) > PERSON_RANGE.enter + 0.55) return false;
      enter(-0.22);
      return true;
    }
    if (performance.now() - lastExitAt < 1200) return false;
    const h = getGroundDist();
    // At street ground level (<= 28 m above ground), lock onto the nearest walking 3D human in the real 3D street.
    if (h > 28 || !plague.snapshot?.placeCount) return false;
    const override = pickStreetOverride();
    if (override) {
      enterPerson(override.resident, 3.8);
      return true;
    }
    return false;
  }
  const grab = () => { cancelDescent(); P.ease = false; P.dive = null; };
  viewer.scene.canvas.addEventListener('pointerdown', grab, true);
  viewer.scene.canvas.addEventListener('wheel', grab, {capture: true, passive: true});

  function goDown(L, instant) {
    L = Math.max(DEEP_MIN_L, L);
    cancelDescent();
    // Human scale (L >= -0.15) stays natively inside the real 3D Cesium street following a walking 3D human.
    if (L >= -0.15) {
      if (M.active) exit(true);
      if (streets.active) {
        const ov = pickStreetOverride();
        const rid = ov?.resident ?? (streets.selected >= 0 ? streets.selected : 0);
        enterPerson(rid, 3.8);
        return;
      }
      const area = nearestStreetArea();
      ccam.flyTo({
        destination: C.Cartesian3.fromDegrees(area.lon, area.lat - 0.00042, 26),
        orientation: {heading: 0, pitch: C.Math.toRadians(-16), roll: 0},
        duration: instant ? 0 : 0.9,
      });
      let tries = 0;
      const waitForStreet = () => {
        descentTimer = null;
        if (M.active) return;
        if (streets.active) {
          const ov = pickStreetOverride();
          if (ov) { enterPerson(ov.resident, 3.8); return; }
        }
        if (++tries < 25) descentTimer = setTimeout(waitForStreet, 180);
      };
      descentTimer = setTimeout(waitForStreet, instant ? 180 : 650);
      return;
    }
    // Sub-human scales (Macro Skin -> Capillary -> Cell -> Deep Quantum)
    if (M.active) {
      M.targetL = Math.max(M.layerMinL, Math.min(M.layerMaxL, L));
      if (instant) M.L = M.targetL;
      return;
    }
    if (P.id >= 0) {
      enter(-0.22);
      M.targetL = L;
      if (instant) M.L = L;
      return;
    }
    const override = pickStreetOverride();
    enterVirtual(L, instant, false, override);
  }

  // ---------- the micro view ----------
  const cityOf = id => plague.snapshot?.place(id);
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
    microPauseTimer = setTimeout(() => { if (M.active && M.L <= -0.88 && !body.classList.contains('micro-person')) viewer.useDefaultRenderLoop = false; }, 450);
  }
  function enterVirtual(L, instant, fromDive = false, override = null) {
    if (!plague.snapshot?.placeCount) { toast('The planet simulation is still loading.'); return; }
    const cp = viewer.camera.positionCartographic;
    const id = override?.city ?? sim.nearestPlace(C.Math.toDegrees(cp.latitude), C.Math.toDegrees(cp.longitude));
    const near = cityOf(id);
    const share = hostShares(near), pick = sim.micro.pick(hostKey(id, V.picks++), share.infectedPpm, share.deadPpm);
    Object.assign(V, {
      id: override?.resident ?? pick.resident,
      health: override?.health ?? pick.health,
      manualHealth: false,
      female: override?.female ?? pick.female,
      city: id,
      name: cityName(id),
    });
    M.virtual = true;
    M.resident = override?.resident >= 0 ? readStreetResident(override.resident) : null;
    M.health = V.health;
    open();
    M.active = true; M.top = -0.15;
    M.targetL = Math.max(M.layerMinL, Math.min(M.layerMaxL, Math.min(L, M.top)));
    M.L = instant ? M.targetL : Math.min(M.top, M.targetL + 0.25);
    M.dir.set(0, -0.04, -1).normalize(); M.up.set(0, 1, 0);
    M.pan.set(0, 0, 0); M.focusPos.set(0, 0, 0); M.focusTarget = null; M.focusLabel = '';
    bioSystems.resetFraming?.(); deepScales.resetView();
    body.classList.add('micro');
    if (instant && M.L <= -0.88) viewer.useDefaultRenderLoop = false; else scheduleCesiumPause();
    hostCard();
  }
  function enterVirtualForResident(residentId, L = -1.5) {
    const health = streets.active ? streets.healthOf(residentId) : 0;
    const city = streets.active && streets.place != null ? streets.place : undefined;
    enterVirtual(L, false, true, {resident: residentId, health, female: (residentId & 1) === 1, city});
  }
  const hostEl = {card: document.getElementById('host-card'), name: document.getElementById('host-name'), meta: document.getElementById('host-meta'), note: document.getElementById('host-note'), dive: document.getElementById('host-dive'), close: document.getElementById('host-close')};
  hostEl.close?.addEventListener('click', () => {
    if (globalThis.worldSim?.enterLayer) globalThis.worldSim.enterLayer('earth');
    else exit(true);
  });
  hostEl.dive?.addEventListener('click', () => {
    if (!M.active) return;
    const w = globalThis.worldSim;
    if (w?.diveDeeper && w.depthLayer?.() !== 'quantum') w.diveDeeper();
    else exit(true);
  });
  function hostCard(note = '') {
    if (!hostEl.card) return;
    const layerId = globalThis.worldSim?.depthLayer?.() || layerForState({spaceActive: false, microActive: M.active, L: M.L});
    const info = hostIdentityFor({
      resident: M.resident,
      cityName: V.name,
      health: M.health ?? 0,
      pathogenLabel: PATHOGEN_INFO[M.pathogen]?.label || 'Virus',
      layerId,
    });
    const show = M.active && M.matter === 'human' && info.visible;
    hostEl.card.hidden = !show;
    body.classList.toggle('host-open', show);
    if (!show) return;
    hostEl.card.dataset.health = info.healthAttr;
    hostEl.name.textContent = info.name;
    hostEl.meta.textContent = info.meta;
    hostEl.note.textContent = note; hostEl.note.hidden = !note;
    if (hostEl.dive) {
      hostEl.dive.hidden = !info.diveLabel;
      if (info.diveLabel) hostEl.dive.textContent = info.diveLabel;
    }
  }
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
    hostCard(infoLine(M.snap));
    if (!M.virtual) streets.setNote(infoLine(M.snap));
    return true;
  }
  function enter(fromL) {
    if (P.id < 0 || M.active) return;
    M.resident = readStreetResident(P.id);
    M.health = streets.healthOf(P.id);
    open();
    M.active = true; M.top = -0.15; M.L = DEPTH_LAYERS.body.entryL;
    M.targetL = Math.max(M.layerMinL, Math.min(M.layerMaxL, DEPTH_LAYERS.body.entryL));
    M.dir.set(0, -0.04, -1).normalize(); M.up.set(0, 1, 0);
    M.pan.set(0, 0, 0); M.focusPos.set(0, 0, 0); M.focusTarget = null; M.focusLabel = '';
    bioSystems.resetFraming?.(); deepScales.resetView();
    body.classList.add('micro');
    hostCard();
    scheduleCesiumPause();
  }
  function exit(backToPerson = true) {
    if (!M.active) return;
    clearTimeout(microPauseTimer); microPauseTimer = null;
    lastExitAt = performance.now();
    const virtual = M.virtual;
    viewer.useDefaultRenderLoop = true;
    M.active = false; M.virtual = false; M.resident = null; lastHostLayer = '';
    M.pan.set(0, 0, 0); M.focusPos.set(0, 0, 0); M.focusTarget = null; M.focusLabel = ''; deepScales.resetView();
    body.classList.remove('micro', 'host-open', 'micro-person');
    document.documentElement.style.setProperty('--human-dof', '0');
    lastDof = -1;
    renderer.setClearColor(0x000000, 1);
    sim.micro.close(); streets.setNote(''); hostCard();
    if (virtual) {
      for (const m of Object.values(heroHuman.cache)) m.root.visible = false;
      setPathogen('virus');
      if (backToPerson && streets.active) {
        const ov = pickStreetOverride();
        if (ov) { enterPerson(ov.resident, 3.8); return; }
      }
      const cp = ccam.positionCartographic;
      if (backToPerson && cp && cp.height < 18) {
        ccam.flyTo({destination: C.Cartesian3.fromRadians(cp.longitude, cp.latitude, 45), orientation: {heading: ccam.heading, pitch: C.Math.toRadians(-22), roll: 0}, duration: 0.45});
      }
      return;
    }
    if (backToPerson) { P.range = PERSON_RANGE.back; P.ease = true; }
    setPathogen('virus');
  }
  plague.onReset?.(() => { if (M.active) { if (M.virtual) V.health = 0; open(); } });

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3(), col = new THREE.Color(), bg = new THREE.Color(), tmpC = new THREE.Color();
  const look = new THREE.Vector3(0, 0, 1);
  const rbcEul = new THREE.Euler();
  let lastDof = -1, wasInAtlas = false, lastHostLayer = '';
  function setLayerBounds(minL = DEEP_MIN_L, maxL = -0.15) {
    M.layerMinL = minL;
    M.layerMaxL = maxL;
    if (M.active) M.targetL = Math.max(minL, Math.min(maxL, M.targetL));
  }
  function microFrame(dt, t, simDt = dt) {
    M.targetL = Math.max(M.layerMinL, Math.min(M.layerMaxL, Math.max(M.targetL, DEEP_MIN_L)));
    M.L += (M.targetL - M.L) * (1 - Math.exp(-dt * 6));
    const curHostLayer = globalThis.worldSim?.depthLayer?.() || layerForState({spaceActive: false, microActive: M.active, L: M.L});
    if (curHostLayer !== lastHostLayer) {
      lastHostLayer = curHostLayer;
      hostCard(M.snap ? infoLine(M.snap) : '');
    }
    if (M.L < -7.35) {
      deepScales.render(M.L, M.dir, M.up, dt, t);
      return M.L;
    }
    if (!M.virtual && (P.id < 0 || !streets.active)) { exit(false); leavePerson(); return null; }

    const c = hostConditions(), key = `${c.health}|${c.ppm}|${c.city}`;
    if (key !== M.lastCond || t - M.lastSend > 500) { M.lastCond = key; M.lastSend = t; sim.micro.conditions(c.health, c.ppm, c.city); }
    sim.micro.step(Math.min(0.25, simDt) * 1000);
    const a = sim.micro.view();
    if (!a.length) return M.L;
    const health = a[1], live = a[2], fading = a[4], nAb = a[5], n = live + fading;
    const pal = palette(health, M.pathogen), info = PATHOGEN_INFO[M.pathogen], Lf = M.L - (M.minL - MICRO_MIN_L);
    M.health = health;
    if (t - M.lastInfo > 400) { M.lastInfo = t; M.snap = sim.micro.snapshot(); hostCard(infoLine(M.snap)); if (!M.virtual) streets.setNote(infoLine(M.snap)); }

    // ---- True Physical Spatial Nesting (ZERO ghosting, ZERO crossfades) ----
    mcam.aspect = innerWidth / innerHeight;
    let dist = distForL(M.L), lay = layers(M.L);
    const sec = t / 1000, dead = health === 2, sick = health === 1;

    // Inside the human body (L < -0.15): hide CesiumJS cleanly (no floating body over blurred top-down map)
    for (const m of Object.values(heroHuman.cache)) m.root.visible = false;
    body.classList.remove('micro-person');
    if (lastDof !== 0) {
      lastDof = 0;
      document.documentElement.style.setProperty('--human-dof', '0');
    }
    if (viewer.useDefaultRenderLoop && M.active) viewer.useDefaultRenderLoop = false;

    macroSkin.visible = vellusHairs.visible = subdermalGroup.visible = false;

    // 0) Non-Human Cityscape Matter Worlds (Plant/Tree, Concrete, Water, Rock/Soil: L = -0.15 -> -7.50)
    if (M.matter !== 'human' && M.L >= -7.5) {
      const mRes = matterWorlds.update(M.matter, M.L, sec);
      if (mRes) {
        matterWorlds.render(mRes, M.dir, M.up, M.pan, dt);
        return M.L;
      }
    }

    // 1) Solid 100%-Opaque NIH Visible Human Atlas + Hollow Organ Stencil Portals (L = -0.15 -> -2.22)
    const bioRes = bioSystems.update(M.bioSystem, M.L, sec, dead);
    if (bioRes) {
      wasInAtlas = true;
      bioSystems.render(bioRes, M.dir, M.up, M.pan, dt);
      return M.L;
    }
    if (wasInAtlas) {
      wasInAtlas = false;
      M.pan.set(0, 0, 0);
      M.focusPos.set(0, 0, 0);
      M.focusTarget = null;
    }

    // 2) Inside the Organ/Capillary Lumen -> Capillary Bed (L <= -2.22 -> -5.35)
    // Fixed physical lumen radius (anchored at L = -2.55) so zooming past L = -2.55 physically expands
    // the capillary wall and RBCs past all 4 edges of the viewport onto the focus macrophage cell!
    const capAlpha = 1 - smooth(-3.65, -4.45, M.L);
    const capBaseDist = distForL(-2.55);
    const tunnelR = capBaseDist * 0.5206 * Math.max(0.95, mcam.aspect * 0.92);
    capCorridor.visible = capAlpha > 0.01;
    if (capCorridor.visible) {
      const orgSpec = bioPortalSpecFor(bioSystems.activeSysId || M.bioSystem);
      const orgToCap = smooth(-2.22, -2.85, M.L);
      capWallMat.uniforms.uColor.value.setHex(orgSpec.wallA).lerp(tmpC.setHex(0x7c182c), orgToCap);
      capWallMat.uniforms.uSeam.value.setHex(orgSpec.wallB).lerp(tmpC.setHex(0x28060e), orgToCap);
      capWallMat.uniforms.uHighlight.value.setHex(orgSpec.wallRim).lerp(tmpC.setHex(0xf6a1b0), orgToCap);
      capCorridor.position.set(0, 0, 0);
      capCorridor.up.copy(M.up);
      capCorridor.lookAt(v3.copy(M.dir).multiplyScalar(-10));
      capCorridor.scale.setScalar(tunnelR);
      capWallMat.uniforms.uOpacity.value = capAlpha * (0.98 - 0.35 * smooth(-3.25, -4.05, M.L));
      capWallMat.uniforms.uTime.value = sec;
      shaftMat.uniforms.uOpacity.value = smooth(-2.35, -2.95, M.L) * (1 - smooth(-3.65, -4.35, M.L)) * 0.34;
      shaftMat.uniforms.uTime.value = sec;
    }

    // 3) 96 Smooth Evans-Fung Biconcave Red Blood Cells flowing inside the capillary lumen
    const rbcAlpha = smooth(-2.18, -2.58, M.L) * (1 - smooth(-3.45, -4.15, M.L));
    rbcs.visible = capCorridor.visible && rbcAlpha > 0.02;
    if (rbcs.visible) {
      rbcMat.uniforms.uOpacity.value = rbcAlpha * 0.96;
      rbcMat.uniforms.uFogNear.value = capBaseDist * 0.85;
      rbcMat.uniforms.uFogFar.value = capBaseDist * 3.35;
      const pushOut = smooth(-2.85, -3.65, M.L);
      for (let i = 0; i < RBC_N; i++) {
        const d = rbcData[i];
        const span = 3.55;
        const flowZ = ((d.zNorm - sec * 0.14 * d.sp + 2.85) % span + span) % span - 2.85;
        const curveX = Math.sin(flowZ * 0.48) * 0.14;
        const curveY = Math.cos(flowZ * 0.36) * 0.08;
        const rr = Math.min(0.86, d.rNorm + pushOut * 0.22);
        const ang = d.ang + Math.sin(sec * 0.35 + i) * 0.08;
        rbcEul.set(d.rx + sec * 0.45 * d.sp, d.ry + sec * 0.32 * d.sp, d.rx * 0.5);
        q.setFromEuler(rbcEul);
        const sc = 0.036 * d.sc * (1 - 0.18 * pushOut);
        m4.compose(v3.set(curveX + Math.cos(ang) * rr, curveY + Math.sin(ang) * rr, flowZ), q, s3.setScalar(sc));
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
      fxAbsMesh.visible = kept > 0 && M.L > -6.1;
      if (kept > 0) fxAbsMesh.instanceMatrix.needsUpdate = true;
    } else { fxAbsMesh.visible = false; }
    if (fxWaveT >= 0) {
      fxWaveT += dt;
      if (fxWaveT > 1.25) { fxWaveT = -1; fxWave.visible = false; }
      else {
        const u = fxWaveT / 1.25;
        fxWave.visible = M.L > -6.1;
        fxWave.position.set(0, 0, CELL_R_UM * 0.45);
        fxWave.scale.setScalar(CELL_R_UM * (0.5 + u * 2.6));
        fxWaveMat.color.setHex(fxWaveColor);
        fxWaveMat.opacity = (1 - u) * 0.65;
      }
    }

    // 4) Macrophage -> Cell Nucleus -> Coiled 3D Chromatin Fibers (L = -2.30 -> -7.35)
    // Extracellular virions stay outside the nucleus (hidden once camera enters nuclear envelope at L < -6.35)
    const inNucleus = smooth(-5.85, -6.65, M.L);
    const cellAlpha = smooth(-2.85, -3.55, M.L);
    virions.visible = glows.visible = antibodies.visible = M.L < -3.05 && M.L > -6.35;
    tissue.material.opacity = smooth(-3.6, -4.4, M.L) * (1 - lay.cells) * 0.16 * (1 - inNucleus);
    tissue.visible = tissue.material.opacity > 0.01;
    const U = cellMat.uniforms;
    const bgCellsAlpha = smooth(-3.75, -4.65, M.L) * 0.26 * (1 - inNucleus);
    U.uTime.value = sec; membraneMat.uniforms.uTime.value = sec; nucleusMat.uniforms.uTime.value = sec;
    U.uOpacity.value = bgCellsAlpha; cells.visible = bgCellsAlpha > 0.01;
    U.uColor.value.set(dead ? 0x1e222a : feverK > 0.1 ? 0x451818 : 0x182b38);
    U.uRim.value.set(dead ? 0x64748b : feverK > 0.1 ? 0xfbbf24 : 0x4b7b94);
    U.uNucleus.value.set(dead ? 0x2a2e38 : 0x12202c);
    focus.visible = cellAlpha > 0.01;
    membraneMat.uniforms.uCore.value.set(dead ? 0x2a3441 : feverK > 0.1 ? 0x5c2b1e : 0x164e63);
    membraneMat.uniforms.uAccent.value.set(dead ? 0x64748b : feverK > 0.1 ? 0xf59e0b : 0x38bdf8);
    membraneMat.uniforms.uRim.value.set(dead ? 0x94a3b8 : feverK > 0.1 ? 0xfde68a : 0xbae6fd);
    membraneMat.uniforms.uOpacity.value = 0.78 * cellAlpha * (1 - inNucleus * 0.85);
    const fs = M.fightState;
    const pulse = fs && !dead ? 1 + Math.sin(sec * (fs.pulseHz + feverK * 1.4) * Math.PI * 2) * (0.014 + fs.stress * 0.03 + feverK * 0.018) : 1 + Math.sin(sec * (1.4 + feverK * 1.6)) * (0.014 + feverK * 0.015);
    focus.scale.setScalar((fs && !dead ? fs.swellScale : 1) * pulse);
    const shieldTint = fs && fs.defense > 0.15 && !dead;
    rimMat.opacity = (0.26 + (shieldTint ? 0.18 * fs.defense : 0) + feverK * 0.16) * cellAlpha * (1 - inNucleus);
    rimMat.color.set(dead ? 0x64748b : feverK > 0.1 ? 0xf59e0b : 0x7dd3fc);
    nucleusMat.uniforms.uColor.value.set(dead ? 0x334155 : 0x164e63);
    nucleusMat.uniforms.uRim.value.set(dead ? 0x94a3b8 : 0x7dd3fc);
    nucleusMat.uniforms.uOpacity.value = 0.86 * cellAlpha * (1 - inNucleus * 0.65);
    nucleolusMat.uniforms.uTime.value = sec;
    nucleolusMat.uniforms.uOpacity.value = 0.72 * cellAlpha * (1 - inNucleus);
    mitoMat.uniforms.uOpacity.value = cellAlpha * 0.88 * (1 - inNucleus);
    mitoMat.uniforms.uOuter.value.set(dead ? 0x52525b : 0x9a3412);
    mitoMat.uniforms.uCristae.value.set(dead ? 0x71717a : 0xfbbf24);
    erMat.opacity = 0.36 * cellAlpha * (1 - inNucleus);
    cytoMat.opacity = 0.16 * cellAlpha * (1 - inNucleus);

    // Mesoscale nuclear lamina + 3D chromatin territory loops (L = -4.8 -> -6.9)
    const mesoNucAlpha = smooth(-4.85, -5.55, M.L) * (1 - smooth(-6.55, -7.25, M.L));
    nuclearInteriorGroup.visible = mesoNucAlpha > 0.01;
    if (nuclearInteriorGroup.visible) {
      laminaMat.opacity = mesoNucAlpha * 0.52;
      mesoChromMatA.uniforms.uOpacity.value = mesoNucAlpha * 0.85;
      mesoChromMatB.uniforms.uOpacity.value = mesoNucAlpha * 0.82;
      mesoChromMatA.uniforms.uTime.value = sec;
      mesoChromMatB.uniforms.uTime.value = sec;
      nuclearInteriorGroup.rotation.z = Math.sin(sec * 0.18) * 0.04;
    }

    // 3D Chromatin strands inside the macrophage nucleus become crystal-clear as we enter the nucleus (L = -4.95 -> -7.35)
    const chromAlpha = smooth(-4.95, -5.85, M.L);
    chromatinGroup.visible = chromAlpha > 0.01;
    if (chromatinGroup.visible) {
      chromatinMat.uniforms.uOpacity.value = chromAlpha;
      chromatinStrandBMat.uniforms.uOpacity.value = chromAlpha;
      histoneMat.uniforms.uOpacity.value = chromAlpha;
      chromatinMat.uniforms.uTime.value = sec;
      chromatinStrandBMat.uniforms.uTime.value = sec;
      histoneMat.uniforms.uTime.value = sec;
      chromatinGroup.rotation.z = Math.sin(sec * 0.25) * 0.03;
    }

    // Continuous physiological background: Crimson Arterial Lumen -> Plasma Fluid -> Deep Nuclear Sapphire -> Quantum
    const vascularBgHex = dead ? 0x1a1518 : bioPortalSpecFor(bioSystems.activeSysId || M.bioSystem).lumenBgHex;
    const fluidBgHex = dead ? 0x0a0d12 : feverK > 0.1 ? 0x1c0b09 : sick ? 0x081620 : 0x071822;
    const nuclearBgHex = 0x03060d;
    const fluidMix = smooth(-3.15, -3.95, M.L);
    const nucMix = smooth(-5.65, -7.10, M.L);
    bg.setHex(vascularBgHex)
      .lerp(tmpC.setHex(fluidBgHex), fluidMix)
      .lerp(tmpC.setHex(nuclearBgHex), nucMix);
    capWallMat.uniforms.uLumenFog.value.copy(bg);
    rbcMat.uniforms.uFogColor.value.copy(bg);
    for (const m of [cellMat, nucleusMat]) { m.uniforms.uFogColor.value.copy(bg); m.uniforms.uFogNear.value = dist * 0.85; m.uniforms.uFogFar.value = dist * 3.2; }

    // Virions & Antibodies (outside the nucleus)
    const fovy = THREE.MathUtils.degToRad(mcam.fov), cssH = innerHeight;
    if (M.shown.length !== n * 3) M.shown = Array.from(a.subarray(MICRO_HEADER_LEN, MICRO_HEADER_LEN + n * VIRION_STRIDE)).filter((_, i) => i % VIRION_STRIDE < 3);
    const ease = 1 - Math.exp(-dt * 10);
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
      q.setFromAxisAngle(look.set(0.3, 1, 0.2).normalize(), still ? i : (t / 1000) * 0.6 + i);
      m4.compose(v3, q, s3.setScalar(size)); virions.setMatrixAt(i, m4);
      col.set(st === 2 ? 0x9fb8a8 : st === 1 ? pal.bound : 0xe11d58); virions.setColorAt(i, col);
      glowPos.set([v3.x, v3.y, v3.z], i * 3);
      const g = st === 2 ? 0.3 * (1 - fade) : still ? 0.12 : 0.85;
      glowCol.set([col.r * g, col.g * g, col.b * g], i * 3);
    }
    virions.count = n; virions.instanceMatrix.needsUpdate = true; if (virions.instanceColor) virions.instanceColor.needsUpdate = true;
    glowGeo.setDrawRange(0, n); glowGeo.attributes.position.needsUpdate = true; glowGeo.attributes.color.needsUpdate = true;
    glows.material.size = 24 * Math.min(1, renderer.getPixelRatio()) * (1 - focusBlend(Lf) * 0.9);
    const ab0 = MICRO_HEADER_LEN + n * VIRION_STRIDE;
    for (let i = 0; i < nAb; i++) {
      const o = ab0 + i * ANTIBODY_STRIDE; v3.set(a[o], a[o + 1], a[o + 2]);
      const size = shownSize(ANTIBODY_UM, MIN_ANTIBODY_PX, Math.max(dist * 0.5, v3.distanceTo(mcam.position)), fovy, cssH) * 1.6;
      q.setFromAxisAngle(look.set(Math.sin(i), Math.cos(i), 0.4).normalize(), t / 700 + i);
      m4.compose(v3, q, s3.setScalar(size)); antibodies.setMatrixAt(i, m4);
      antibodies.setColorAt(i, col.set(a[o + 3] ? pal.antibody : 0x7dd3fc));
    }
    antibodies.count = nAb; antibodies.instanceMatrix.needsUpdate = true; if (antibodies.instanceColor) antibodies.instanceColor.needsUpdate = true;

    // Camera aims straight into the central Cell Nucleus -> Central Chromatin Strand (0, 0, 0)
    const centre = new THREE.Vector3();
    if (M.focusTarget) M.focusPos.lerp(M.focusTarget, 1 - Math.exp(-dt * 5.5));
    else M.focusPos.multiplyScalar(Math.exp(-dt * 5.5));
    centre.add(M.focusPos).add(M.pan);
    mcam.position.copy(centre).addScaledVector(M.dir, -dist);
    mcam.up.copy(M.up); mcam.lookAt(centre);
    mcam.near = Math.max(1e-4, dist * 0.015); mcam.far = Math.max(dist * 50, 1e7); mcam.updateProjectionMatrix();
    drift.frame(centre, dist, t, 0.45 * Math.max(capAlpha, cellAlpha) * (1 - inNucleus));

    ms.background = bg;
    renderer.setClearColor(bg, 1);
    renderer.render(ms, mcam);
    return M.L;
  }

  return {
    personFrame, microFrame, goDown, leavePerson, enterPerson, enterVirtualForResident, zoomIn, exit, applyAction,
    panBy, pickMicro, resetView, resetBodyFraming, syncHostCard: () => hostCard(M.snap ? infoLine(M.snap) : ''),
    setBioSystem, setMatter, setLayerBounds,
    get resident() { return M.resident; },
    get bioSystem() { return M.bioSystem; },
    get matter() { return M.matter; },
    pickDeep: (x, y) => (M.active && M.L < -7.25 ? deepScales.pick(x, y, M.L) : null),
    get hasOffset() { return !M.active ? false : M.L < -7.6 ? deepScales.hasOffset : (M.pan.lengthSq() > 1e-4 || !!M.focusTarget); },
    get focusLabel() { return !M.active ? '' : M.L < -7.6 ? deepScales.focusLabel : M.focusLabel; },
    state: M,
    get active() { return M.active; }, get person() { return P.id; }, get following() { return P.id >= 0; },
    onPathogen(f) { pathHooks.push(f); },
    get street() { const f = Object.values(heroHuman.cache).find(m => m.root.visible); return f ? {ground: f.mats.ground.opacity, textured: true, facade: f.mats.facade.opacity} : null; },
    get host() { return M.virtual ? V : null; },
    get pending() { return false; }, get easing() { return P.ease || P.dive !== null; },
    snapshot: () => (M.active ? sim.micro.snapshot() : null),
    setFightState(s) { M.fightState = s; },
    virionsOnScreen() {
      const out = [], a = sim.micro.view(); if (!M.active || !a.length) return out;
      const n = a[2] + a[4];
      for (let i = 0; i < n; i++) { v3.set(M.shown[i * 3], M.shown[i * 3 + 1], M.shown[i * 3 + 2]).project(mcam);
        if (v3.z < 1 && Math.abs(v3.x) < 1 && Math.abs(v3.y) < 1) out.push({x: (v3.x + 1) / 2 * innerWidth, y: (1 - v3.y) / 2 * innerHeight, state: a[MICRO_HEADER_LEN + i * VIRION_STRIDE + 3]}); }
      return out;
    },
  };
}
