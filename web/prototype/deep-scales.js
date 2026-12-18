// Three.js TRUE Parent-Child Physically Nested Sub-Cellular & Quantum Renderer (ZERO crossfades!):
// Every child scale lives physically at its exact 3D coordinate INSIDE its parent structure:
//   1. Molecular DNA Double Helix (100% opaque solid strands, RNA Pol II transcribing on the left arm)
//   2. Atomic G≡C Base Pair — physically mounted AS RUNG i=0 inside the DNA double helix!
//   3. Carbon-12 Nucleus (6p + 6n) — physically mounted INSIDE Guanine's Carbon-12 atom (-2.4, 0.9, 0)!
//   4. Proton (u-u-d Quarks + Y Gluon Flux) — physically mounted INSIDE Carbon-12's central Proton (0, 0, 0)!
//   5. Planck Scale (THEORETICAL spacetime foam) — zooming straight into the red Up Quark!
// Zero alpha-dissolve between unrelated layers: zooming in naturally expands each solid parent
// past all 4 edges of the viewport while the child structure already inside it resolves to full detail.
import {deepLayerWeights, deepBandForL, inspectEntryFor} from './deep-scales-rules.js';
import {computeDnaRungSpec} from './asset-quality-rules.js';

function smooth(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function radialTex(THREE, inner = 'rgba(255,255,255,1)', mid = 'rgba(255,255,255,0.42)') {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, inner);
  gr.addColorStop(0.32, mid);
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

// Organic cryo-EM / quantum subsurface-scattering surface shader (100% solid opaque by default).
function makeBioSurfaceMat(THREE, {color, rim, deep, bump = 0.08, freq = 3.6, speed = 0.7}) {
  return new THREE.ShaderMaterial({
    transparent: false,
    depthWrite: true,
    uniforms: {
      uTime: {value: 0},
      uOpacity: {value: 1},
      uPulse: {value: 0},
      uColor: {value: new THREE.Color(color)},
      uRim: {value: new THREE.Color(rim)},
      uDeep: {value: new THREE.Color(deep)},
      uBump: {value: bump},
      uFreq: {value: freq},
      uSpeed: {value: speed},
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocal;
      varying float vNoise;
      uniform float uTime;
      uniform float uBump;
      uniform float uFreq;
      uniform float uSpeed;
      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      float vnoise(vec3 x) {
        vec3 i = floor(x), f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
              mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
              mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      void main() {
        vec3 p = position * uFreq + vec3(0.0, uTime * uSpeed, uTime * uSpeed * 0.5);
        float n = vnoise(p) * 0.65 + vnoise(p * 2.15) * 0.35;
        vNoise = n;
        vLocal = position;
        vec3 displaced = position + normal * (n - 0.5) * uBump;
        vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocal;
      varying float vNoise;
      uniform float uOpacity;
      uniform float uPulse;
      uniform vec3 uColor;
      uniform vec3 uRim;
      uniform vec3 uDeep;
      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(vViewDir);
        vec3 L1 = normalize(vec3(0.52, 0.72, 0.85));
        vec3 L2 = normalize(vec3(-0.65, -0.35, -0.55));
        float wrap = clamp((dot(N, L1) + 0.55) / 1.55, 0.0, 1.0);
        float back = pow(clamp(dot(-L2, V), 0.0, 1.0), 2.0) * 0.32;
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.4);
        float spec = pow(max(dot(reflect(-L1, N), V), 0.0), 18.0) * 0.24;
        float micro = 0.84 + vNoise * 0.34;
        vec3 base = mix(uDeep, uColor, wrap * micro);
        vec3 col = base + uRim * (fresnel * (0.78 + uPulse * 0.55) + back) + vec3(1.0, 0.97, 0.92) * spec;
        col += uRim * uPulse * 0.22;
        gl_FragColor = vec4(col, uOpacity);
      }
    `,
  });
}

// Soft volumetric electron probability cloud (fades smoothly to zero at boundary).
function makeElectronCloudMat(THREE) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: {value: 0},
      uOpacity: {value: 0.35},
      uColor: {value: new THREE.Color(0x38bdf8)},
      uIon: {value: 0},
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vPos;
      void main() {
        vPos = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vPos;
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColor;
      uniform float uIon;
      void main() {
        float ndv = max(dot(normalize(vNormal), normalize(vViewDir)), 0.0);
        float core = pow(ndv, 2.35);
        float shell = pow(ndv, 0.9) * smoothstep(0.0, 0.55, ndv) * 0.45;
        float wave = 0.86 + 0.14 * sin(vPos.x * 7.0 + vPos.y * 6.0 - uTime * (2.6 + uIon * 5.0));
        float alpha = (core * 0.72 + shell * 0.42) * wave * uOpacity;
        gl_FragColor = vec4(uColor * (1.0 + uIon * 0.45), alpha);
      }
    `,
  });
}

// Volumetric quantum charge-density shader for protons & neutrons (replaces flat polka-dot spheres).
function makeNucleonQuantumMat(THREE, {color, rim, deep}) {
  return new THREE.ShaderMaterial({
    transparent: false,
    depthWrite: true,
    uniforms: {
      uTime: {value: 0},
      uOpacity: {value: 1},
      uPulse: {value: 0},
      uColor: {value: new THREE.Color(color)},
      uRim: {value: new THREE.Color(rim)},
      uDeep: {value: new THREE.Color(deep)},
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocal;
      uniform float uTime;
      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1); p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      float vnoise(vec3 x) {
        vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      void main() {
        vec3 p = position * 4.2 + vec3(uTime * 1.1, -uTime * 0.8, uTime * 0.6);
        float n = vnoise(p) * 0.6 + vnoise(p * 2.2) * 0.4;
        vLocal = position;
        vec3 disp = position + normal * (n - 0.5) * 0.095;
        vec4 mv = modelViewMatrix * vec4(disp, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocal;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uPulse;
      uniform vec3 uColor;
      uniform vec3 uRim;
      uniform vec3 uDeep;
      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1); p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      float vnoise(vec3 x) {
        vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      void main() {
        vec3 N = normalize(vNormal), V = normalize(vViewDir);
        vec3 q = vLocal * 5.2 + vec3(uTime * 1.4, uTime * 0.9, -uTime * 1.1);
        float f1 = vnoise(q);
        float f2 = vnoise(q * 2.1 + vec3(f1 * 1.8));
        float turb = clamp(f1 * 0.55 + f2 * 0.45, 0.0, 1.0);
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float core = pow(ndv, 1.35);
        float fresnel = pow(1.0 - ndv, 2.2);
        vec3 col = mix(uDeep, uColor, turb * 0.78 + core * 0.32);
        col += uRim * (fresnel * (0.95 + uPulse * 0.55) + pow(turb, 2.6) * 0.35);
        gl_FragColor = vec4(col, uOpacity);
      }
    `,
  });
}

// Pulsing electrostatic hydrogen-bond field shader.
function makeHBondMat(THREE) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: {value: 0},
      uOpacity: {value: 0.85},
      uColor: {value: new THREE.Color(0x67e8f9)},
      uExcite: {value: 0},
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColor;
      uniform float uExcite;
      void main() {
        float ndv = abs(dot(normalize(vNormal), normalize(vViewDir)));
        float radial = pow(ndv, 1.6);
        float ends = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
        float pulses = 0.42 + 0.58 * pow(0.5 + 0.5 * sin(vUv.y * 22.0 - uTime * (4.2 + uExcite * 9.0)), 2.2);
        float alpha = radial * ends * pulses * uOpacity;
        gl_FragColor = vec4(uColor * (1.1 + uExcite * 0.55), alpha);
      }
    `,
  });
}

export function initDeepScales({THREE, renderer}) {
  const ds = new THREE.Scene();
  const deepBgColor = new THREE.Color(0x03060d);
  ds.background = deepBgColor;
  const dcam = new THREE.PerspectiveCamera(46, 1, 0.02, 260);

  ds.add(new THREE.AmbientLight(0x8bb4e8, 0.58));
  const key = new THREE.DirectionalLight(0xfff4e6, 1.9);
  key.position.set(6, 9, 10);
  ds.add(key);
  const rim = new THREE.DirectionalLight(0x38bdf8, 1.15);
  rim.position.set(-8, -4, -6);
  ds.add(rim);

  const glowMap = radialTex(THREE);
  const fx = {
    transcribe: 0, uv: 0, hbond: 0, ionize: 0,
    hoyle: 0, neutron: 0, qcd: 0, quarkPull: 0, vacuum: 0, wormhole: 0,
  };
  let seed = 1337;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  // ---- 1. MOLECULAR: Solid 100%-Opaque Cryo-EM IFITM3 DNA Double Helix ----
  const molGroup = new THREE.Group();
  ds.add(molGroup);
  const molBioMats = [];
  const mkMolBio = opts => {
    const m = makeBioSurfaceMat(THREE, opts);
    molBioMats.push(m);
    return m;
  };
  const strandAMat = mkMolBio({color: 0x38bdf8, rim: 0xbae6fd, deep: 0x0c2d4d, bump: 0.032, freq: 6.2, speed: 0.5});
  const strandBMat = mkMolBio({color: 0x818cf8, rim: 0xc7d2fe, deep: 0x1e1b4b, bump: 0.032, freq: 6.2, speed: 0.5});
  const rungAMat = mkMolBio({color: 0x64748b, rim: 0x93c5fd, deep: 0x1e293b, bump: 0.02, freq: 8.0, speed: 0.4});
  const rungBMat = mkMolBio({color: 0x475569, rim: 0xa5b4fc, deep: 0x0f172a, bump: 0.02, freq: 8.0, speed: 0.4});
  const rungCouplerMat = mkMolBio({color: 0x67b8e8, rim: 0xe0f2fe, deep: 0x16324f, bump: 0.012, freq: 10.0, speed: 0.55});
  const polMat = mkMolBio({color: 0x9e5c38, rim: 0xd9a77e, deep: 0x26120a, bump: 0.22, freq: 14.0, speed: 0.65});
  const mrnaMat = mkMolBio({color: 0x34d399, rim: 0xa7f3d0, deep: 0x064e3b, bump: 0.035, freq: 7.0, speed: 0.9});

  const dnaRoot = new THREE.Group();
  molGroup.add(dnaRoot);
  const yAxis = new THREE.Vector3(0, 1, 0);
  const ptsA = [], ptsB = [], nearRungs = [];
  const beadGeo = new THREE.SphereGeometry(0.155, 16, 12);
  const rungSpec = computeDnaRungSpec(0.96);
  const halfRungAGeo = new THREE.CylinderGeometry(rungSpec.rungA.radiusTop, rungSpec.rungA.radiusBottom, rungSpec.rungA.length, 10);
  const halfRungBGeo = new THREE.CylinderGeometry(rungSpec.rungB.radiusTop, rungSpec.rungB.radiusBottom, rungSpec.rungB.length, 10);
  const rungCouplerGeo = new THREE.CylinderGeometry(rungSpec.coupler.radius, rungSpec.coupler.radius, rungSpec.coupler.length, 10);

  // Offset phase by +PI/2 so at i=0 Strand A sits at (0, +0.96, 0) and Strand B at (0, -0.96, 0),
  // presenting the central G≡C base-pair rung dead-on to the camera!
  for (let i = -14; i <= 14; i++) {
    const x = i * 0.46;
    const ang = i * 0.44 + Math.PI / 2;
    const r = 0.96;
    const y1 = Math.sin(ang) * r, z1 = Math.cos(ang) * r;
    ptsA.push(new THREE.Vector3(x, y1, z1));
    ptsB.push(new THREE.Vector3(x, -y1, -z1));

    const b1 = new THREE.Mesh(beadGeo, strandAMat);
    b1.position.set(x, y1, z1);
    b1.userData.inspectId = 'dna_helix';
    dnaRoot.add(b1);

    const b2 = new THREE.Mesh(beadGeo, strandBMat);
    b2.position.set(x, -y1, -z1);
    b2.userData.inspectId = 'dna_helix';
    dnaRoot.add(b2);

    // Skip the generic cylinder rung at i = 0 because the REAL atomic G≡C base pair IS rung i = 0!
    if (i === 0) continue;

    const dirVec = new THREE.Vector3(0, y1, z1).normalize();
    const rA = new THREE.Mesh(halfRungAGeo, rungAMat);
    rA.position.set(x, dirVec.y * rungSpec.rungA.center, dirVec.z * rungSpec.rungA.center);
    rA.quaternion.setFromUnitVectors(yAxis, dirVec);
    rA.userData.inspectId = 'dna_helix';
    dnaRoot.add(rA);

    const rB = new THREE.Mesh(halfRungBGeo, rungBMat);
    rB.position.set(x, dirVec.y * rungSpec.rungB.center, dirVec.z * rungSpec.rungB.center);
    rB.quaternion.setFromUnitVectors(yAxis, dirVec.clone().negate());
    rB.userData.inspectId = 'dna_helix';
    dnaRoot.add(rB);

    const rC = new THREE.Mesh(rungCouplerGeo, rungCouplerMat);
    rC.position.set(x, 0, 0);
    rC.quaternion.setFromUnitVectors(yAxis, dirVec);
    rC.userData.inspectId = 'dna_helix';
    dnaRoot.add(rC);
    if (Math.abs(i) === 1) nearRungs.push(rA, rB, rC);
  }
  const ribbonA = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ptsA), 112, 0.072, 10, false), strandAMat);
  ribbonA.userData.inspectId = 'dna_helix';
  const ribbonB = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ptsB), 112, 0.072, 10, false), strandBMat);
  ribbonB.userData.inspectId = 'dna_helix';
  dnaRoot.add(ribbonA, ribbonB);

  // Multi-subunit cryo-EM RNA Polymerase II positioned downstream on the LEFT arm (x ≈ -3.15)
  // so it actively transcribes IFITM3 without ever blocking the central G≡C zoom target at x = 0!
  const polGroup = new THREE.Group();
  const polLobes = [
    [0.0, 0.0, 0.0, 0.82, 0.72, 0.78],
    [-0.68, 0.34, 0.24, 0.58, 0.52, 0.54],
    [0.64, -0.26, 0.28, 0.62, 0.50, 0.52],
    [0.18, 0.54, -0.32, 0.54, 0.48, 0.50],
    [-0.36, -0.48, -0.24, 0.52, 0.45, 0.48],
    [0.42, 0.42, 0.36, 0.42, 0.38, 0.40],
    [-0.58, -0.18, 0.52, 0.38, 0.36, 0.38],
    [-0.12, 0.28, -0.62, 0.44, 0.40, 0.42],
    [0.24, -0.52, 0.14, 0.38, 0.34, 0.36],
  ];
  const lobeGeo = new THREE.IcosahedronGeometry(1, 3);
  for (const [lx, ly, lz, sx, sy, sz] of polLobes) {
    const lobe = new THREE.Mesh(lobeGeo, polMat);
    lobe.position.set(lx, ly, lz);
    lobe.scale.set(sx, sy, sz);
    lobe.userData.inspectId = 'rna_pol';
    polGroup.add(lobe);
  }
  molGroup.add(polGroup);

  const mrnaBeads = [];
  const mrnaGeo = new THREE.IcosahedronGeometry(0.115, 2);
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Mesh(mrnaGeo, mrnaMat);
    m.userData.inspectId = 'mrna_chain';
    molGroup.add(m);
    mrnaBeads.push(m);
  }
  const mrnaLinePos = new Float32Array(14 * 3);
  const mrnaLineGeo = new THREE.BufferGeometry();
  mrnaLineGeo.setAttribute('position', new THREE.BufferAttribute(mrnaLinePos, 3));
  const mrnaLine = new THREE.Line(mrnaLineGeo, new THREE.LineBasicMaterial({color: 0x34d399, transparent: true, opacity: 0.85}));
  molGroup.add(mrnaLine);

  // Ambient aqueous solvent micro-particles for cryo-EM depth
  const SOLV_N = 220;
  const solvPos = new Float32Array(SOLV_N * 3);
  for (let i = 0; i < SOLV_N; i++) {
    solvPos.set([(rnd() - 0.5) * 14, (rnd() - 0.5) * 8, (rnd() - 0.5) * 8], i * 3);
  }
  const solvGeo = new THREE.BufferGeometry();
  solvGeo.setAttribute('position', new THREE.BufferAttribute(solvPos, 3));
  const solvMat = new THREE.PointsMaterial({
    size: 0.14, map: glowMap, color: 0x7dd3fc, transparent: true, opacity: 0.22,
    depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const solvPts = new THREE.Points(solvGeo, solvMat);
  molGroup.add(solvPts);

  // ---- 2. ATOMIC: G≡C Base Pair — PHYSICALLY MOUNTED AS RUNG i=0 OF dnaRoot! ----
  // Because atomGroup is a direct child of dnaRoot at (0, 0, 0), zooming into the DNA
  // literally enlarges rung i=0 into full-screen C/N/O/H atoms while the solid sugar-phosphate
  // backbones expand past the top/bottom edges of the viewport. ZERO crossfade!
  const ATOM_IN_DNA_SCALE = 0.235;
  const atomGroup = new THREE.Group();
  atomGroup.scale.setScalar(ATOM_IN_DNA_SCALE);
  dnaRoot.add(atomGroup);

  const atomBioMats = [];
  const mkAtomBio = opts => {
    const m = makeBioSurfaceMat(THREE, opts);
    atomBioMats.push(m);
    return m;
  };
  const cMat = mkAtomBio({color: 0x475569, rim: 0x94a3b8, deep: 0x0f172a, bump: 0.025, freq: 5.5, speed: 0.6});
  const targetCarbonMat = makeBioSurfaceMat(THREE, {color: 0x475569, rim: 0x94a3b8, deep: 0x0f172a, bump: 0.025, freq: 5.5, speed: 0.6});
  const nMat = mkAtomBio({color: 0x3b82f6, rim: 0x93c5fd, deep: 0x172554, bump: 0.025, freq: 5.5, speed: 0.6});
  const oMat = mkAtomBio({color: 0xef4444, rim: 0xfca5a5, deep: 0x450a0a, bump: 0.025, freq: 5.5, speed: 0.6});
  const hMat = mkAtomBio({color: 0xe2e8f0, rim: 0xffffff, deep: 0x475569, bump: 0.018, freq: 6.5, speed: 0.9});
  const covMat = mkAtomBio({color: 0x334155, rim: 0x64748b, deep: 0x0f172a, bump: 0.012, freq: 7.0, speed: 0.4});
  const cloudMat = makeElectronCloudMat(THREE);
  const hbondMat = makeHBondMat(THREE);

  const leftHalf = new THREE.Group(), rightHalf = new THREE.Group();
  atomGroup.add(leftHalf, rightHalf);

  // Target Carbon-12 atom sits at (-2.4, 0.9, 0) in leftHalf — the Nucleus is physically nested INSIDE it!
  const TARGET_CARBON_POS = new THREE.Vector3(-2.4, 0.9, 0);
  const atomSpecsLeft = [
    [-2.4, 0.9, 0, targetCarbonMat, 0.34, 'carbon_atom', true], // 0: Target Carbon-12 atom!
    [-1.3, 1.5, 0, oMat, 0.34, 'oxygen_atom', false],           // 1
    [-1.3, 0.1, 0, nMat, 0.32, 'nitrogen_atom', false],         // 2
    [-2.4, -0.7, 0, cMat, 0.32, 'carbon_atom', false],          // 3
    [-1.3, -1.4, 0, nMat, 0.32, 'nitrogen_atom', false],        // 4
    [-3.5, 0.2, 0, nMat, 0.32, 'nitrogen_atom', false],         // 5
    [-0.45, 0.1, 0, hMat, 0.19, 'hydrogen_atom', false],        // 6
    [-0.45, -1.4, 0, hMat, 0.19, 'hydrogen_atom', false],       // 7
  ];
  const covLinksLeft = [[0, 1], [0, 2], [0, 5], [2, 3], [3, 4], [3, 5], [2, 6], [4, 7]];
  const atomSpecsRight = [
    [2.4, 0.8, 0, cMat, 0.32, 'carbon_atom', false],            // 0
    [1.3, 1.5, 0, nMat, 0.32, 'nitrogen_atom', false],          // 1
    [1.3, 0.1, 0, nMat, 0.32, 'nitrogen_atom', false],          // 2
    [2.4, -0.8, 0, cMat, 0.32, 'carbon_atom', false],           // 3
    [1.3, -1.4, 0, oMat, 0.34, 'oxygen_atom', false],           // 4
    [3.5, 0.0, 0, cMat, 0.32, 'carbon_atom', false],            // 5
    [0.45, 1.5, 0, hMat, 0.19, 'hydrogen_atom', false],         // 6
  ];
  const covLinksRight = [[0, 1], [0, 2], [0, 5], [2, 3], [3, 4], [3, 5], [1, 6]];

  let targetCarbonMesh = null;
  const atomCloudMeshes = [];
  const addAtomsAndBonds = (specs, links, parent) => {
    for (const [x, y, z, mat, r, inspectId, isTarget] of specs) {
      const a = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 3), mat);
      a.position.set(x, y, z);
      a.userData.inspectId = inspectId;
      parent.add(a);
      if (isTarget) targetCarbonMesh = a;
      const cl = new THREE.Mesh(new THREE.SphereGeometry(r * 2.45, 22, 16), cloudMat);
      cl.position.set(x, y, z);
      cl.userData.inspectId = inspectId;
      parent.add(cl);
      atomCloudMeshes.push(cl);
    }
    for (const [i, j] of links) {
      const p1 = new THREE.Vector3(specs[i][0], specs[i][1], specs[i][2]);
      const p2 = new THREE.Vector3(specs[j][0], specs[j][1], specs[j][2]);
      const diff = p2.clone().sub(p1);
      const len = diff.length();
      const dir = diff.clone().normalize();
      // Stop covalent rods at the outer valence shell of the target Carbon-12 atom
      // so flying inside the Carbon-12 electron cloud to view the Carbon-12 nucleus is 100% unobstructed!
      const trimA = specs[i][6] ? 0.42 : 0;
      const trimB = specs[j][6] ? 0.42 : 0;
      const effLen = Math.max(0.05, len - trimA - trimB);
      const mid = p1.clone().addScaledVector(dir, trimA + effLen * 0.5);
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, effLen, 10), covMat);
      strut.position.copy(mid);
      strut.quaternion.setFromUnitVectors(yAxis, dir);
      strut.userData.inspectId = 'carbon_atom';
      parent.add(strut);
    }
  };
  addAtomsAndBonds(atomSpecsLeft, covLinksLeft, leftHalf);
  addAtomsAndBonds(atomSpecsRight, covLinksRight, rightHalf);

  // Glycosidic covalent anchor struts physically bolting the G≡C pair to Strand A (+0.96) & Strand B (-0.96)
  {
    const topEnd = new THREE.Vector3(0, 0.96 / ATOM_IN_DNA_SCALE, 0);
    const botEnd = new THREE.Vector3(0, -0.96 / ATOM_IN_DNA_SCALE, 0);
    for (const [a, b] of [[new THREE.Vector3(-1.3, 1.5, 0), topEnd], [new THREE.Vector3(1.3, -1.4, 0), botEnd]]) {
      const diff = b.clone().sub(a);
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, diff.length(), 10), covMat);
      strut.position.copy(a).addScaledVector(diff, 0.5);
      strut.quaternion.setFromUnitVectors(yAxis, diff.normalize());
      atomGroup.add(strut);
    }
  }

  const hbonds = [];
  for (const hy of [1.5, 0.1, -1.4]) {
    const hb = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, rungSpec.hbondSpan, 16, 1, true), hbondMat);
    hb.rotation.z = Math.PI / 2;
    hb.position.set(0, hy, 0);
    hb.userData.inspectId = 'hbond';
    atomGroup.add(hb);
    hbonds.push(hb);
  }

  // ---- 3. CARBON-12 NUCLEUS (6p + 6n in 3×⁴He) — PHYSICALLY NESTED INSIDE CARBON-12 ATOM! ----
  const nucGroup = new THREE.Group();
  ds.add(nucGroup);
  const nucBioMats = [];
  const pMat = makeNucleonQuantumMat(THREE, {color: 0xd9480f, rim: 0xfdba74, deep: 0x3b0d06});
  const targetProtonMat = makeNucleonQuantumMat(THREE, {color: 0xd9480f, rim: 0xfdba74, deep: 0x3b0d06});
  const nNucMat = makeNucleonQuantumMat(THREE, {color: 0x2563eb, rim: 0x93c5fd, deep: 0x0f172a});
  nucBioMats.push(pMat, nNucMat);

  const nucAuraMat = new THREE.SpriteMaterial({
    map: glowMap, color: 0xfb923c, transparent: true, opacity: 0.32,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const nucAura = new THREE.Sprite(nucAuraMat);
  nucAura.scale.setScalar(6.2);
  nucGroup.add(nucAura);

  const nucGeo = new THREE.IcosahedronGeometry(0.47, 4);
  // Central target Proton at (0, 0, 0) — the 3 Quarks + Gluon Flux Tube live physically INSIDE it!
  const targetProtonMesh = new THREE.Mesh(nucGeo, targetProtonMat);
  targetProtonMesh.position.set(0, 0, 0);
  targetProtonMesh.userData.inspectId = 'proton_nuc';
  nucGroup.add(targetProtonMesh);

  // Remaining 11 nucleons (5 protons + 6 neutrons) arranged in tight 3×⁴He alpha cluster geometry around (0, 0, 0)
  const alphaClusters = [];
  const tet = [
    [0.44, 0.44, 0.44, true], [-0.44, -0.44, 0.44, true],
    [-0.44, 0.44, -0.44, false], [0.44, -0.44, -0.44, false],
  ];
  const pionMat = new THREE.LineBasicMaterial({
    color: 0xfdba74, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  for (let c = 0; c < 3; c++) {
    const cl = new THREE.Group();
    const ang = (c / 3) * Math.PI * 2 + 0.35;
    cl.userData.baseDir = new THREE.Vector3(Math.cos(ang), Math.sin(ang) * 0.85, (c - 1) * 0.25).normalize();
    for (let k = 0; k < tet.length; k++) {
      if (c === 0 && k === 0) continue; // replaced by targetProtonMesh at (0, 0, 0)
      const [x, y, z, isP] = tet[k];
      const m = new THREE.Mesh(nucGeo, isP ? pMat : nNucMat);
      m.position.set(x, y, z);
      m.userData.inspectId = isP ? 'proton_nuc' : 'neutron_nuc';
      cl.add(m);
    }
    const pionPts = [];
    for (let a = 0; a < tet.length; a++) {
      for (let b = a + 1; b < tet.length; b++) {
        pionPts.push(tet[a][0], tet[a][1], tet[a][2], tet[b][0], tet[b][1], tet[b][2]);
      }
    }
    const pionGeo = new THREE.BufferGeometry();
    pionGeo.setAttribute('position', new THREE.Float32BufferAttribute(pionPts, 3));
    cl.add(new THREE.LineSegments(pionGeo, pionMat));
    nucGroup.add(cl);
    alphaClusters.push(cl);
  }
  const MESON_N = 420;
  const mesonPos = new Float32Array(MESON_N * 3), mesonCol = new Float32Array(MESON_N * 3);
  for (let i = 0; i < MESON_N; i++) {
    const u = rnd() * 2 - 1, t = rnd() * Math.PI * 2, r = 0.55 + Math.pow(rnd(), 0.7) * 2.15;
    const s = Math.sqrt(1 - u * u);
    mesonPos.set([r * s * Math.cos(t), r * s * Math.sin(t), r * u], i * 3);
    const mc = new THREE.Color(i % 2 === 0 ? 0xfb923c : 0x60a5fa).lerp(new THREE.Color(0xe2e8f0), 0.35);
    mesonCol.set([mc.r, mc.g, mc.b], i * 3);
  }
  const mesonGeo = new THREE.BufferGeometry();
  mesonGeo.setAttribute('position', new THREE.BufferAttribute(mesonPos, 3));
  mesonGeo.setAttribute('color', new THREE.BufferAttribute(mesonCol, 3));
  const mesonMat = new THREE.PointsMaterial({
    size: 0.42, map: glowMap, vertexColors: true, transparent: true, opacity: 0.34,
    depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const mesonPts = new THREE.Points(mesonGeo, mesonMat);
  nucGroup.add(mesonPts);

  // ---- 4. PROTON (Lattice QCD): Physically mounted INSIDE targetProtonMesh at (0, 0, 0)! ----
  const protGroup = new THREE.Group();
  ds.add(protGroup);
  const quarkColors = [0xff4d6d, 0x34d399, 0x38bdf8];
  const quarkDirs = [
    new THREE.Vector3(-0.85, 0.44, 0.30).normalize(),
    new THREE.Vector3(0.84, 0.48, -0.26).normalize(),
    new THREE.Vector3(0.04, -0.94, 0.22).normalize(),
  ];
  const fluxTubeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: {value: 0},
      uOpacity: {value: 0.45},
      uColor: {value: new THREE.Color(0xc4b5fd)},
      uSurge: {value: 0},
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColor;
      uniform float uSurge;
      void main() {
        float ndv = abs(dot(normalize(vNormal), normalize(vViewDir)));
        float radial = pow(ndv, 2.35);
        float ends = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
        float waves = 0.62 + 0.38 * sin(vUv.x * 26.0 - uTime * (4.5 + uSurge * 8.0));
        float alpha = radial * ends * waves * uOpacity;
        gl_FragColor = vec4(uColor * (1.1 + uSurge * 0.55), alpha);
      }
    `,
  });
  const fluxTubes = [];
  const quarkSprites = [];
  for (let i = 0; i < 3; i++) {
    const sm = new THREE.SpriteMaterial({
      map: glowMap, color: quarkColors[i], transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const sp = new THREE.Sprite(sm);
    sp.scale.setScalar(1.45);
    sp.position.copy(quarkDirs[i]).multiplyScalar(2.15);
    sp.userData.inspectId = i < 2 ? 'up_quark' : 'down_quark';
    protGroup.add(sp);
    quarkSprites.push(sp);

    const endPt = quarkDirs[i].clone().multiplyScalar(2.15);
    const midPt = endPt.clone().multiplyScalar(0.5);
    midPt.z += (i % 2 === 0 ? 0.14 : -0.14);
    const tubeGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), midPt, endPt]), 18, 0.16, 10, false);
    const tube = new THREE.Mesh(tubeGeo, fluxTubeMat);
    tube.userData.inspectId = 'gluon_flux';
    protGroup.add(tube);
    fluxTubes.push(tube);
  }
  const FLUX_N = 540;
  const fluxPos = new Float32Array(FLUX_N * 3), fluxCol = new Float32Array(FLUX_N * 3);
  for (let i = 0; i < FLUX_N; i++) {
    const arm = i % 3;
    const t = Math.pow(rnd(), 0.85);
    const p = quarkDirs[arm].clone().multiplyScalar(t * 2.15);
    const spread = 0.22 * (1 - t * 0.45);
    p.x += (rnd() - 0.5) * spread * 2;
    p.y += (rnd() - 0.5) * spread * 2;
    p.z += (rnd() - 0.5) * spread * 2;
    fluxPos.set([p.x, p.y, p.z], i * 3);
    const c = new THREE.Color(0xc4b5fd).lerp(new THREE.Color(quarkColors[arm]), t * 0.72);
    fluxCol.set([c.r, c.g, c.b], i * 3);
  }
  const fluxGeo = new THREE.BufferGeometry();
  fluxGeo.setAttribute('position', new THREE.BufferAttribute(fluxPos, 3));
  fluxGeo.setAttribute('color', new THREE.BufferAttribute(fluxCol, 3));
  const fluxPtsMat = new THREE.PointsMaterial({
    size: 0.44, map: glowMap, vertexColors: true, transparent: true, opacity: 0.52,
    depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const fluxPts = new THREE.Points(fluxGeo, fluxPtsMat);
  fluxPts.userData.inspectId = 'gluon_flux';
  protGroup.add(fluxPts);

  const SEA_N = 1800;
  const seaPos = new Float32Array(SEA_N * 3), seaCol = new Float32Array(SEA_N * 3);
  const seaPalette = [new THREE.Color(0xff4d6d), new THREE.Color(0x34d399), new THREE.Color(0x38bdf8), new THREE.Color(0xfbbf24)];
  for (let i = 0; i < SEA_N; i++) {
    const u = rnd() * 2 - 1, t = rnd() * Math.PI * 2, r = (0.35 + Math.pow(rnd(), 0.6) * 3.1);
    const s = Math.sqrt(1 - u * u);
    seaPos.set([r * s * Math.cos(t), r * s * Math.sin(t), r * u], i * 3);
    const sc = seaPalette[i % seaPalette.length];
    seaCol.set([sc.r * 0.75, sc.g * 0.75, sc.b * 0.75], i * 3);
  }
  const seaGeo = new THREE.BufferGeometry();
  seaGeo.setAttribute('position', new THREE.BufferAttribute(seaPos, 3));
  seaGeo.setAttribute('color', new THREE.BufferAttribute(seaCol, 3));
  const seaMat = new THREE.PointsMaterial({
    size: 0.34, map: glowMap, vertexColors: true, transparent: true, opacity: 0.52,
    depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const seaPts = new THREE.Points(seaGeo, seaMat);
  protGroup.add(seaPts);

  // ---- 5. PLANCK SCALE (THEORETICAL): Smooth Volumetric Spacetime Quantum Foam Shader ----
  const planckGroup = new THREE.Group();
  ds.add(planckGroup);
  const foamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: {value: 0},
      uOpacity: {value: 0},
      uSpike: {value: 0},
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uSpike;
      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      float noise(vec3 x) {
        vec3 i = floor(x), f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
              mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
              mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      float fbm(vec3 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
        return v;
      }
      void main() {
        vec2 uv = (vUv - 0.5) * 2.0;
        float r = length(uv);
        float mask = smoothstep(1.45, 0.35, r);
        vec3 p = vec3(uv * (3.2 + uSpike * 0.9), uTime * 0.32);
        float n1 = fbm(p);
        float n2 = fbm(p * 2.1 + vec3(n1 * 2.4, -n1 * 1.9, uTime * 0.25));
        float n3 = fbm(p * 3.8 - vec3(n2 * 1.6, n1 * 1.4, uTime * 0.4));
        float ridges = pow(1.0 - abs(n2 * 2.0 - 1.0), 2.8);
        float bubbles = smoothstep(0.56, 0.86, n3);
        vec3 deep = vec3(0.02, 0.04, 0.11);
        vec3 violet = vec3(0.45, 0.24, 0.92);
        vec3 cyan = mix(vec3(0.22, 0.84, 1.0), vec3(1.0, 0.72, 0.30), uSpike);
        vec3 gold = vec3(0.98, 0.80, 0.42);
        vec3 col = mix(deep, violet, smoothstep(0.22, 0.78, n1))
                 + cyan * ridges * (0.78 + uSpike * 0.65)
                 + gold * bubbles * 0.32;
        gl_FragColor = vec4(col, uOpacity * mask);
      }
    `,
  });
  const foamQuad = new THREE.Mesh(new THREE.PlaneGeometry(26.0, 26.0), foamMat);
  foamQuad.userData.inspectId = 'planck_foam';
  planckGroup.add(foamQuad);

  // 3D displaced spacetime-foam geodesic shells & virtual-pair fluctuations for true 3D orbit parallax
  const foamShellMatA = new THREE.MeshBasicMaterial({
    color: 0x67e8f9, wireframe: true, transparent: true, opacity: 0.24,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const foamShellMatB = new THREE.MeshBasicMaterial({
    color: 0xa78bfa, wireframe: true, transparent: true, opacity: 0.18,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const foamShellA = new THREE.Mesh(new THREE.IcosahedronGeometry(3.2, 2), foamShellMatA);
  const foamShellB = new THREE.Mesh(new THREE.IcosahedronGeometry(4.6, 2), foamShellMatB);
  foamShellA.userData.inspectId = foamShellB.userData.inspectId = 'planck_foam';
  planckGroup.add(foamShellA, foamShellB);

  const FOAM_N = 1400;
  const foamPos = new Float32Array(FOAM_N * 3), foamCol = new Float32Array(FOAM_N * 3);
  const foamPalette = [new THREE.Color(0x38bdf8), new THREE.Color(0xa78bfa), new THREE.Color(0xfbbf24), new THREE.Color(0xf472b6)];
  for (let i = 0; i < FOAM_N; i++) {
    const u = rnd() * 2 - 1, t = rnd() * Math.PI * 2, r = 0.6 + Math.pow(rnd(), 0.55) * 6.8;
    const s = Math.sqrt(1 - u * u);
    foamPos.set([r * s * Math.cos(t), r * s * Math.sin(t), r * u], i * 3);
    const fc = foamPalette[i % foamPalette.length];
    foamCol.set([fc.r, fc.g, fc.b], i * 3);
  }
  const foamPtsGeo = new THREE.BufferGeometry();
  foamPtsGeo.setAttribute('position', new THREE.BufferAttribute(foamPos, 3));
  foamPtsGeo.setAttribute('color', new THREE.BufferAttribute(foamCol, 3));
  const foamPtsMat = new THREE.PointsMaterial({
    size: 0.28, map: glowMap, vertexColors: true, transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const foamPts = new THREE.Points(foamPtsGeo, foamPtsMat);
  foamPts.userData.inspectId = 'planck_foam';
  planckGroup.add(foamPts);
  const wormholeMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const wormholeTorus = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.16, 20, 64), wormholeMat);
  wormholeTorus.userData.inspectId = 'planck_foam';
  planckGroup.add(wormholeTorus);

  function triggerAction(kind) {
    if (kind === 'transcribe') fx.transcribe = 3.5;
    else if (kind === 'uv_mutate') fx.uv = 3.0;
    else if (kind === 'hbond_excite') fx.hbond = 3.2;
    else if (kind === 'ionize') fx.ionize = 2.8;
    else if (kind === 'hoyle_res') fx.hoyle = 3.2;
    else if (kind === 'neutron_cap') fx.neutron = 2.6;
    else if (kind === 'qcd_surge') fx.qcd = 3.2;
    else if (kind === 'quark_pull') fx.quarkPull = 3.0;
    else if (kind === 'vacuum_spike') fx.vacuum = 3.5;
    else if (kind === 'wormhole') fx.wormhole = 3.2;
    else return false;
    return true;
  }

  // ---- Free 3D Pan & Tap-to-Focus State ----
  const panVec = new THREE.Vector3();
  const focusTarget = new THREE.Vector3();
  const focusCur = new THREE.Vector3();
  const panRight = new THREE.Vector3();
  const camTarget = new THREE.Vector3();
  const targetCarbonWorld = new THREE.Vector3();
  let focusLabel = '';
  let lastBand = null;
  let lastCamDist = 9.0;

  function camDistForL(_L, aspect) {
    return aspect < 0.85 ? 13.8 : 9.0;
  }

  function panBy(rightDelta, upDelta, dir, up) {
    panRight.crossVectors(dir, up).normalize();
    const fovRad = THREE.MathUtils.degToRad(46);
    const stepY = 2 * lastCamDist * Math.tan(fovRad / 2);
    const stepX = stepY * dcam.aspect;
    panVec.addScaledVector(panRight, -rightDelta * stepX).addScaledVector(up, upDelta * stepY);
    panVec.x = Math.max(-24.0, Math.min(24.0, panVec.x));
    panVec.y = Math.max(-16.0, Math.min(16.0, panVec.y));
    panVec.z = Math.max(-16.0, Math.min(16.0, panVec.z));
  }

  function focusAt(point, label = '') {
    focusTarget.copy(point);
    panVec.set(0, 0, 0);
    focusLabel = label;
  }

  function resetView() {
    panVec.set(0, 0, 0);
    focusTarget.set(0, 0, 0);
    focusLabel = '';
  }

  function render(L, dir, up, dt, t) {
    const w = deepLayerWeights(L);
    if (!w.active) return w;

    const band = deepBandForL(L);
    if (band && band !== lastBand) lastBand = band;

    for (const k of Object.keys(fx)) if (fx[k] > 0) fx[k] = Math.max(0, fx[k] - dt);
    const sec = t / 1000;

    // ---- 1 & 2. CONTINUOUS DNA -> ATOMIC (G≡C Rung i=0) -> SINGLE CARBON-12 ATOM ----
    // molGroup contains BOTH the 100%-opaque DNA double helix AND atomGroup mounted physically as rung i=0!
    // L = -7.35 (chromatin->DNA entry) -> L = -8.45 (DNA scale 1.0) -> L = -9.65 (DNA scale 4.25 => G≡C fills screen at 1.0!) -> L = -12.6 (single Carbon-12 atom expands off screen!)
    const showMolAtom = L > -13.2;
    molGroup.visible = showMolAtom;
    if (showMolAtom) {
      // Exponential scale: 1.0 at L=-8.45, 4.25 at L=-9.65 (so atomGroup = 4.25 * 0.235 = 1.0!), ~26x at L=-11.8
      const molScale = Math.max(0.32, Math.min(52.0, Math.pow(3.35, -(L - (-8.45)))));
      molGroup.scale.setScalar(molScale);

      // Gentle helix roll at DNA scale that smoothly locks flat (0 rad) as we fly into rung i=0 (L < -8.65)
      const tr = Math.min(1, fx.transcribe);
      const uv = Math.min(1, fx.uv);
      const lockFlat = smooth(-8.50, -9.05, L);
      dnaRoot.rotation.x = Math.sin(sec * (0.42 + tr * 1.1)) * 0.28 * (1 - lockFlat);

      // RNA Polymerase II transcribes on the left arm (x ≈ -3.15), never overlapping rung i=0!
      polGroup.position.set(-3.15 + Math.sin(sec * (0.48 + tr * 1.15)) * 0.42, 0.15, 0.05);
      polGroup.rotation.y = sec * 0.45;
      polGroup.rotation.z = Math.sin(sec * 1.3) * 0.08;
      polMat.uniforms.uRim.value.setHex(uv > 0.1 ? 0xfb7185 : tr > 0.1 ? 0x34d399 : 0xd9a77e);
      polMat.uniforms.uPulse.value = Math.max(tr, uv);
      for (let i = 0; i < mrnaBeads.length; i++) {
        const u = i / mrnaBeads.length;
        mrnaBeads[i].position.set(
          polGroup.position.x - 0.15 - u * 1.85,
          0.95 + u * 1.75 + Math.sin(sec * (3 + tr * 5) + i * 0.65) * 0.16,
          Math.cos(sec * 2.1 + i * 0.55) * 0.36,
        );
        mrnaLinePos[i * 3] = mrnaBeads[i].position.x;
        mrnaLinePos[i * 3 + 1] = mrnaBeads[i].position.y;
        mrnaLinePos[i * 3 + 2] = mrnaBeads[i].position.z;
      }
      mrnaLineGeo.attributes.position.needsUpdate = true;
      solvPts.rotation.y = sec * 0.06;
      solvMat.opacity = 0.22 * (1 - smooth(-9.2, -10.5, L));

      // Keep ALL DNA & Atomic materials 100% OPAQUE (zero ghosting!)
      // Once deep inside the single Carbon-12 atom (L < -10.8), hide outer DNA strands (already past viewport edges)
      const showOuterDna = L > -10.8;
      ribbonA.visible = ribbonB.visible = polGroup.visible = mrnaLine.visible = showOuterDna;
      for (const ch of dnaRoot.children) { if (ch !== atomGroup) ch.visible = showOuterDna; }
      if (L < -8.95) for (const r of nearRungs) r.visible = false;
      for (const m of molBioMats) {
        m.uniforms.uTime.value = sec;
        m.uniforms.uOpacity.value = 1.0;
      }

      const hb = Math.min(1, fx.hbond);
      const ion = Math.min(1, fx.ionize);
      const sep = hb * (0.42 + Math.sin(sec * 18) * 0.11);
      leftHalf.position.x = -sep;
      rightHalf.position.x = sep;

      // As we dive straight into the target Carbon-12 atom (L < -10.0), smoothly steer molGroup
      // so TARGET_CARBON_POS (-2.4, 0.9, 0) stays locked dead-center at (0, 0, 0)!
      const toCarbon = smooth(-10.0, -11.3, L);
      molGroup.position.set(
        -TARGET_CARBON_POS.x * ATOM_IN_DNA_SCALE * molScale * toCarbon,
        -TARGET_CARBON_POS.y * ATOM_IN_DNA_SCALE * molScale * toCarbon,
        0,
      );

      // Open the outer solid shell of the single target Carbon-12 atom once we fly inside its electron cloud (L < -10.9)
      const enterCarbonCore = smooth(-10.8, -11.6, L);
      if (targetCarbonMesh) {
        targetCarbonMesh.visible = enterCarbonCore < 0.96;
        targetCarbonMat.transparent = enterCarbonCore > 0.02;
        targetCarbonMat.depthWrite = enterCarbonCore <= 0.02;
        targetCarbonMat.uniforms.uTime.value = sec;
        targetCarbonMat.uniforms.uOpacity.value = 1 - enterCarbonCore;
      }

      const atomDetail = smooth(-8.35, -9.05, L);
      cloudMat.uniforms.uTime.value = sec;
      cloudMat.uniforms.uOpacity.value = (0.14 + 0.24 * atomDetail + ion * 0.30) * (1 - smooth(-12.2, -13.3, L));
      cloudMat.uniforms.uColor.value.setHex(ion > 0.1 ? 0xfbbf24 : 0x38bdf8);
      cloudMat.uniforms.uIon.value = ion;
      for (const cl of atomCloudMeshes) cl.scale.setScalar(1 + ion * 0.32);

      hbondMat.uniforms.uTime.value = sec;
      hbondMat.uniforms.uOpacity.value = 0.85 + hb * 0.15;
      hbondMat.uniforms.uColor.value.setHex(hb > 0.1 ? 0xfb7185 : 0x67e8f9);
      hbondMat.uniforms.uExcite.value = hb;
      for (const b of hbonds) b.scale.y = 1 + sep * 0.85;
      for (const m of atomBioMats) {
        m.uniforms.uTime.value = sec;
        m.uniforms.uOpacity.value = 1.0;
        m.uniforms.uPulse.value = ion * 0.7;
      }
    }

    // ---- 3. CARBON-12 NUCLEUS (6p + 6n): Physically sitting at the center of that Carbon-12 atom! ----
    // Visible from L = -10.6 (crisp glowing core inside the Carbon-12 electron cloud) -> L = -14.15 (1.0x) -> fades out cleanly by -15.05 as Proton QCD takes over
    const showNuc = L < -10.6 && L > -15.05;
    nucGroup.visible = showNuc;
    if (showNuc) {
      const nucScale = Math.max(0.05, Math.min(11.5, Math.pow(1.62, -(L - (-14.15)))));
      nucGroup.scale.setScalar(nucScale);
      const nucFade = 1 - smooth(-14.65, -15.02, L);
      nucAuraMat.opacity = 0.32 * smooth(-10.6, -11.8, L) * nucFade;
      const hoy = Math.min(1, fx.hoyle);
      const neu = Math.min(1, fx.neutron);
      const lockNuc = smooth(-14.35, -14.90, L);
      nucGroup.rotation.y = sec * (0.38 + neu * 1.7) * (1 - lockNuc);
      nucGroup.rotation.x = sec * 0.22 * (1 - lockNuc);
      const spread = 1.08 + hoy * (0.65 + Math.sin(sec * 9) * 0.15) + neu * 0.24;
      for (let c = 0; c < alphaClusters.length; c++) {
        const cl = alphaClusters[c];
        const jitter = Math.sin(sec * 7.5 + c * 2.1) * 0.04;
        cl.position.copy(cl.userData.baseDir).multiplyScalar(spread + jitter);
        cl.rotation.z = sec * 0.55 + c;
      }
      mesonPts.rotation.y = -sec * (0.35 + hoy * 1.1);
      mesonMat.size = 0.42 * Math.min(1.0, nucScale * 0.95);
      mesonMat.opacity = (0.30 + Math.max(hoy, neu) * 0.36) * Math.min(1.0, nucScale * 1.2) * (1 - smooth(-14.6, -15.2, L));

      // All 11 surrounding nucleons stay 100% OPAQUE; only the single central target Proton opens as we enter it (L < -14.55)!
      const enterProton = smooth(-14.45, -14.95, L);
      targetProtonMesh.visible = enterProton < 0.96;
      targetProtonMat.transparent = enterProton > 0.02;
      targetProtonMat.depthWrite = enterProton <= 0.02;
      targetProtonMat.uniforms.uTime.value = sec;
      targetProtonMat.uniforms.uOpacity.value = 1 - enterProton;
      targetProtonMat.uniforms.uPulse.value = Math.max(hoy, neu);
      for (const m of nucBioMats) {
        m.uniforms.uTime.value = sec;
        m.uniforms.uOpacity.value = 1.0;
        m.uniforms.uPulse.value = Math.max(hoy, neu);
      }
    }

    // ---- 4. PROTON (Lattice QCD): Physically sitting inside targetProtonMesh at (0, 0, 0)! ----
    const showProt = L < -14.35 && L > -26.0;
    protGroup.visible = showProt;
    if (showProt) {
      const protScale = Math.max(0.10, Math.min(14.0, Math.pow(1.65, -(L - (-15.20)))));
      protGroup.scale.setScalar(protScale);
      const qcd = Math.min(1, fx.qcd);
      const pull = Math.min(1, fx.quarkPull);
      // Bounded 3D precession + in-plane roll so the 3-quark Y-flux never collapses into an edge-on line
      protGroup.rotation.y = Math.sin(sec * 0.45) * 0.40;
      protGroup.rotation.x = Math.cos(sec * 0.35) * 0.26;
      protGroup.rotation.z = sec * (0.28 + qcd * 0.85);
      seaPts.rotation.z = -sec * (0.25 + qcd * 1.1);
      const protOut = 1 - smooth(-17.5, -24.5, L);
      seaMat.opacity = (0.50 + qcd * 0.34) * protOut;
      fluxPtsMat.opacity = (0.52 + qcd * 0.25) * protOut;
      fluxPtsMat.size = 0.44 + qcd * 0.24;
      fluxTubeMat.uniforms.uTime.value = sec;
      fluxTubeMat.uniforms.uOpacity.value = (0.36 + qcd * 0.30) * protOut;
      fluxTubeMat.uniforms.uSurge.value = qcd;
      for (let i = 0; i < 3; i++) {
        const stretch = 2.15 + (i === 0 ? pull * 1.25 : 0) + Math.sin(sec * (4 + qcd * 8) + i * 2) * 0.10;
        quarkSprites[i].position.copy(quarkDirs[i]).multiplyScalar(stretch);
        quarkSprites[i].material.opacity = protOut;
        quarkSprites[i].scale.setScalar(1.45 + qcd * 0.45);
      }
    }

    // ---- 5. PLANCK SCALE (THEORETICAL): Deepening smoothly from the QCD vacuum ----
    const planckVis = Math.max(w.planck, smooth(-16.5, -22.5, L) * 0.45);
    planckGroup.visible = planckVis > 0.01;
    if (planckGroup.visible) {
      const vac = Math.min(1, fx.vacuum);
      const wh = Math.min(1, fx.wormhole);
      foamMat.uniforms.uTime.value = sec * (1 + vac * 1.8);
      foamMat.uniforms.uOpacity.value = planckVis;
      foamMat.uniforms.uSpike.value = vac;
      foamShellA.rotation.set(sec * 0.18, sec * 0.24, 0);
      foamShellB.rotation.set(-sec * 0.14, sec * 0.16, sec * 0.11);
      foamShellMatA.opacity = planckVis * 0.045;
      foamShellMatB.opacity = planckVis * 0.032;
      foamPts.rotation.y = sec * 0.12;
      foamPtsMat.opacity = planckVis * 0.72;
      wormholeTorus.visible = wh > 0.02;
      wormholeTorus.rotation.x = sec * 1.1;
      wormholeTorus.rotation.y = sec * 0.8;
      wormholeTorus.scale.setScalar(0.85 + Math.sin(wh * Math.PI) * 0.55);
      wormholeMat.opacity = planckVis * wh * 0.78;
    }

    dcam.aspect = innerWidth / innerHeight;
    const easeK = 1 - Math.exp(-Math.min(0.1, dt || 0.016) * 6.5);
    focusCur.lerp(focusTarget, easeK);
    camTarget.copy(focusCur).add(panVec);
    const camDist = camDistForL(L, dcam.aspect);
    lastCamDist = camDist;
    dcam.position.copy(camTarget).addScaledVector(dir, -camDist);
    dcam.up.copy(up);
    dcam.lookAt(camTarget);
    dcam.updateProjectionMatrix();
    if (planckGroup.visible) {
      foamQuad.position.copy(camTarget);
      foamQuad.quaternion.copy(dcam.quaternion);
      foamQuad.scale.setScalar(0.65 + 0.55 * Math.min(1, planckVis));
    }

    ds.background = deepBgColor;
    renderer.setClearColor(0x03060d, 1);
    renderer.render(ds, dcam);
    return w;
  }

  const raycaster = new THREE.Raycaster();
  raycaster.params.Points.threshold = 0.45;
  const ndc = new THREE.Vector2();
  const groupByBand = {molecular: molGroup, atomic: atomGroup, nucleus: nucGroup, proton: protGroup, planck: planckGroup};

  function pick(clientX, clientY, L) {
    const band = deepBandForL(L);
    const grp = band ? groupByBand[band] : null;
    if (!grp || !grp.visible) return null;
    ndc.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
    dcam.updateMatrixWorld();
    raycaster.setFromCamera(ndc, dcam);
    const hits = raycaster.intersectObjects(grp.children, true);
    for (const h of hits) {
      const id = h.object?.userData?.inspectId;
      if (id) {
        const entry = inspectEntryFor(id);
        if (entry) {
          const shortName = entry.title.split('·')[0].trim();
          if (band !== 'planck') focusAt(h.point, shortName);
          return {id, entry, point: h.point.clone()};
        }
      }
    }
    return null;
  }

  return {
    render, triggerAction, pick, panBy, focusAt, resetView,
    get hasOffset() { return panVec.lengthSq() > 0.01 || focusTarget.lengthSq() > 0.01; },
    get focusLabel() { return focusLabel; },
  };
}
