// Three.js continuous sub-cellular & quantum renderer (ADR 0051, Phase 10 realism shaders):
// Smoothly extends micro.js below Virus (L < -7.2) with zero cuts into:
//   1. Molecular (Cryo-EM IFITM3 DNA double helix + multi-lobe RNA Pol II + nascent mRNA + solvent mist · 2.0 nm)
//   2. Atomic (G≡C covalent rings + volumetric electron-density clouds + pulsing H-bond fields · 0.29 nm)
//   3. Carbon-12 Nucleus (exact 6p + 6n in 3×⁴He alpha clusters + meson exchange halo · 5.4 fm)
//   4. Proton (Lattice QCD: u-u-d valence quarks + volumetric Y gluon flux + sea · 0.84 fm)
//   5. Planck Scale (THEORETICAL: smooth 4-octave fBM volumetric spacetime foam · 1.6×10⁻³⁵ m)
// Shares the existing WebGLRenderer (zero extra WebGL context) and supports live tap-to-inspect & causal verbs.
import {deepLayerWeights, deepBandForL, inspectEntryFor} from './deep-scales-rules.js';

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

// Organic cryo-EM / quantum subsurface-scattering surface shader (eliminates plastic sphere look).
function makeBioSurfaceMat(THREE, {color, rim, deep, bump = 0.08, freq = 3.6, speed = 0.7}) {
  return new THREE.ShaderMaterial({
    transparent: true,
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
        float diff = max(dot(N, L1), 0.0);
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

// Soft volumetric electron probability cloud (fades smoothly to zero at boundary—no hard sphere edge).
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
        // Gaussian-like orbital radial falloff: dense core fading smoothly to 0 at edge
        float core = pow(ndv, 2.35);
        float shell = pow(ndv, 0.9) * smoothstep(0.0, 0.55, ndv) * 0.45;
        float wave = 0.86 + 0.14 * sin(vPos.x * 7.0 + vPos.y * 6.0 - uTime * (2.6 + uIon * 5.0));
        float alpha = (core * 0.72 + shell * 0.42) * wave * uOpacity;
        gl_FragColor = vec4(uColor * (1.0 + uIon * 0.45), alpha);
      }
    `,
  });
}

// Pulsing electrostatic hydrogen-bond field shader (soft dotted/wave energy bridge, never a flat bar).
function makeHBondMat(THREE) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: {value: 0},
      uOpacity: {value: 0.8},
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
  ds.background = new THREE.Color(0x03060d);
  const dcam = new THREE.PerspectiveCamera(46, 1, 0.05, 200);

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

  // ---- 1. MOLECULAR: Cryo-EM IFITM3 DNA Double Helix + Multi-Lobe RNA Pol II + mRNA + Solvent ----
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
  const polMat = mkMolBio({color: 0xe08e36, rim: 0xfde68a, deep: 0x451a03, bump: 0.14, freq: 2.8, speed: 0.85});
  const mrnaMat = mkMolBio({color: 0x34d399, rim: 0xa7f3d0, deep: 0x064e3b, bump: 0.035, freq: 7.0, speed: 0.9});

  const dnaRoot = new THREE.Group();
  molGroup.add(dnaRoot);
  const yAxis = new THREE.Vector3(0, 1, 0);
  const ptsA = [], ptsB = [];
  const beadGeo = new THREE.SphereGeometry(0.155, 16, 12);
  const halfRungGeo = new THREE.CylinderGeometry(0.048, 0.062, 0.78, 10);

  for (let i = -14; i <= 14; i++) {
    const x = i * 0.42;
    const ang = i * 0.46;
    const r = 0.88;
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

    // Complementary paired half-rungs meeting at the central hydrogen-bond cleft
    const dirVec = new THREE.Vector3(0, y1, z1).normalize();
    const rA = new THREE.Mesh(halfRungGeo, rungAMat);
    rA.position.set(x, y1 * 0.46, z1 * 0.46);
    rA.quaternion.setFromUnitVectors(yAxis, dirVec);
    rA.userData.inspectId = 'dna_helix';
    dnaRoot.add(rA);

    const rB = new THREE.Mesh(halfRungGeo, rungBMat);
    rB.position.set(x, -y1 * 0.46, -z1 * 0.46);
    rB.quaternion.setFromUnitVectors(yAxis, dirVec.clone().negate());
    rB.userData.inspectId = 'dna_helix';
    dnaRoot.add(rB);
  }
  // Continuous helical sugar-phosphate backbone ribbons
  const ribbonA = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ptsA), 112, 0.072, 10, false), strandAMat);
  ribbonA.userData.inspectId = 'dna_helix';
  const ribbonB = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ptsB), 112, 0.072, 10, false), strandBMat);
  ribbonB.userData.inspectId = 'dna_helix';
  dnaRoot.add(ribbonA, ribbonB);

  // Multi-subunit cryo-EM RNA Polymerase II complex (clamp, jaw, wall, funnel, stalk lobes)
  const polGroup = new THREE.Group();
  const polLobes = [
    [0.0, 0.0, 0.0, 0.88, 0.78, 0.82],
    [-0.68, 0.34, 0.24, 0.62, 0.56, 0.58],
    [0.64, -0.26, 0.28, 0.66, 0.54, 0.56],
    [0.18, 0.54, -0.32, 0.58, 0.52, 0.54],
    [-0.36, -0.48, -0.24, 0.55, 0.48, 0.52],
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

  // Ambient aqueous solvent / ion micro-particles for cryo-EM depth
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

  // ---- 2. ATOMIC: G≡C Base Pair with Covalent Rings, Volumetric Orbitals & Pulsing H-Bond Fields ----
  const atomGroup = new THREE.Group();
  ds.add(atomGroup);
  const atomBioMats = [];
  const mkAtomBio = opts => {
    const m = makeBioSurfaceMat(THREE, opts);
    atomBioMats.push(m);
    return m;
  };
  const cMat = mkAtomBio({color: 0x475569, rim: 0x94a3b8, deep: 0x0f172a, bump: 0.025, freq: 5.5, speed: 0.6});
  const nMat = mkAtomBio({color: 0x3b82f6, rim: 0x93c5fd, deep: 0x172554, bump: 0.025, freq: 5.5, speed: 0.6});
  const oMat = mkAtomBio({color: 0xef4444, rim: 0xfca5a5, deep: 0x450a0a, bump: 0.025, freq: 5.5, speed: 0.6});
  const hMat = mkAtomBio({color: 0xe2e8f0, rim: 0xffffff, deep: 0x475569, bump: 0.018, freq: 6.5, speed: 0.9});
  const covMat = mkAtomBio({color: 0x334155, rim: 0x64748b, deep: 0x0f172a, bump: 0.012, freq: 7.0, speed: 0.4});
  const cloudMat = makeElectronCloudMat(THREE);
  const hbondMat = makeHBondMat(THREE);

  const leftHalf = new THREE.Group(), rightHalf = new THREE.Group();
  atomGroup.add(leftHalf, rightHalf);
  const atomSpecsLeft = [
    [-2.4, 0.9, 0, cMat, 0.32, 'carbon_atom'],     // 0
    [-1.3, 1.5, 0, oMat, 0.34, 'oxygen_atom'],     // 1
    [-1.3, 0.1, 0, nMat, 0.32, 'nitrogen_atom'],   // 2
    [-2.4, -0.7, 0, cMat, 0.32, 'carbon_atom'],    // 3
    [-1.3, -1.4, 0, nMat, 0.32, 'nitrogen_atom'],  // 4
    [-3.5, 0.2, 0, nMat, 0.32, 'nitrogen_atom'],   // 5
    [-0.45, 0.1, 0, hMat, 0.19, 'hydrogen_atom'],  // 6
    [-0.45, -1.4, 0, hMat, 0.19, 'hydrogen_atom'], // 7
  ];
  const covLinksLeft = [[0, 1], [0, 2], [0, 5], [2, 3], [3, 4], [3, 5], [2, 6], [4, 7]];
  const atomSpecsRight = [
    [2.4, 0.8, 0, cMat, 0.32, 'carbon_atom'],      // 0
    [1.3, 1.5, 0, nMat, 0.32, 'nitrogen_atom'],    // 1
    [1.3, 0.1, 0, nMat, 0.32, 'nitrogen_atom'],    // 2
    [2.4, -0.8, 0, cMat, 0.32, 'carbon_atom'],     // 3
    [1.3, -1.4, 0, oMat, 0.34, 'oxygen_atom'],     // 4
    [3.5, 0.0, 0, cMat, 0.32, 'carbon_atom'],      // 5
    [0.45, 1.5, 0, hMat, 0.19, 'hydrogen_atom'],   // 6
  ];
  const covLinksRight = [[0, 1], [0, 2], [0, 5], [2, 3], [3, 4], [3, 5], [1, 6]];

  const atomCloudMeshes = [];
  const addAtomsAndBonds = (specs, links, parent) => {
    for (const [x, y, z, mat, r, inspectId] of specs) {
      const a = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 3), mat);
      a.position.set(x, y, z);
      a.userData.inspectId = inspectId;
      parent.add(a);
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
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, diff.length(), 10), covMat);
      strut.position.copy(p1).addScaledVector(diff, 0.5);
      strut.quaternion.setFromUnitVectors(yAxis, diff.normalize());
      strut.userData.inspectId = 'carbon_atom';
      parent.add(strut);
    }
  };
  addAtomsAndBonds(atomSpecsLeft, covLinksLeft, leftHalf);
  addAtomsAndBonds(atomSpecsRight, covLinksRight, rightHalf);

  const hbonds = [];
  for (const hy of [1.5, 0.1, -1.4]) {
    const hb = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.95, 16, 1, true), hbondMat);
    hb.rotation.z = Math.PI / 2;
    hb.position.set(0, hy, 0);
    hb.userData.inspectId = 'hbond';
    atomGroup.add(hb);
    hbonds.push(hb);
  }

  // ---- 3. CARBON-12 NUCLEUS: Textured Quark-Bag Nucleons (6p + 6n in 3×⁴He) + Meson Halo ----
  const nucGroup = new THREE.Group();
  nucGroup.position.y = 0.45;
  ds.add(nucGroup);
  const nucBioMats = [];
  const pMat = makeBioSurfaceMat(THREE, {color: 0xea580c, rim: 0xfdba74, deep: 0x431407, bump: 0.085, freq: 4.8, speed: 1.4});
  const nNucMat = makeBioSurfaceMat(THREE, {color: 0x3b82f6, rim: 0x93c5fd, deep: 0x172554, bump: 0.085, freq: 4.8, speed: 1.4});
  nucBioMats.push(pMat, nNucMat);

  const alphaClusters = [];
  const tet = [
    [0.42, 0.42, 0.42, true], [-0.42, -0.42, 0.42, true],
    [-0.42, 0.42, -0.42, false], [0.42, -0.42, -0.42, false],
  ];
  const nucGeo = new THREE.IcosahedronGeometry(0.47, 3);
  for (let c = 0; c < 3; c++) {
    const cl = new THREE.Group();
    const ang = (c / 3) * Math.PI * 2;
    cl.userData.baseDir = new THREE.Vector3(Math.cos(ang), Math.sin(ang) * 0.85, (c - 1) * 0.25).normalize();
    for (const [x, y, z, isP] of tet) {
      const m = new THREE.Mesh(nucGeo, isP ? pMat : nNucMat);
      m.position.set(x, y, z);
      m.userData.inspectId = isP ? 'proton_nuc' : 'neutron_nuc';
      cl.add(m);
    }
    nucGroup.add(cl);
    alphaClusters.push(cl);
  }
  // Residual strong-force pion/meson exchange cloud enveloping the 3 alpha clusters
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

  // ---- 4. PROTON (Lattice QCD): Volumetric Y gluon flux filaments + glowing R/G/B quarks + turbulent sea ----
  const protGroup = new THREE.Group();
  ds.add(protGroup);
  const quarkColors = [0xff4d6d, 0x34d399, 0x38bdf8];
  const quarkDirs = [
    new THREE.Vector3(-0.88, 0.46, 0.08).normalize(),
    new THREE.Vector3(0.86, 0.50, -0.06).normalize(),
    new THREE.Vector3(0.02, -0.96, 0.05).normalize(),
  ];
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
    const c = new THREE.Color(0xf8fafc).lerp(new THREE.Color(quarkColors[arm]), t * 0.65);
    fluxCol.set([c.r, c.g, c.b], i * 3);
  }
  const fluxGeo = new THREE.BufferGeometry();
  fluxGeo.setAttribute('position', new THREE.BufferAttribute(fluxPos, 3));
  fluxGeo.setAttribute('color', new THREE.BufferAttribute(fluxCol, 3));
  const fluxPtsMat = new THREE.PointsMaterial({
    size: 0.52, map: glowMap, vertexColors: true, transparent: true, opacity: 0.72,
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
        float mask = smoothstep(1.0, 0.18, r);
        vec3 p = vec3(uv * (2.6 + uSpike * 0.8), uTime * 0.35);
        float n1 = fbm(p);
        float n2 = fbm(p * 1.9 + vec3(n1 * 2.2, -n1 * 1.8, uTime * 0.25));
        float ridges = pow(1.0 - abs(n2 * 2.0 - 1.0), 3.2);
        vec3 deep = vec3(0.03, 0.06, 0.16);
        vec3 violet = vec3(0.42, 0.26, 0.88);
        vec3 cyan = mix(vec3(0.22, 0.84, 1.0), vec3(1.0, 0.72, 0.30), uSpike);
        vec3 col = mix(deep, violet, smoothstep(0.25, 0.78, n1)) + cyan * ridges * (0.95 + uSpike * 0.75);
        gl_FragColor = vec4(col, uOpacity * mask);
      }
    `,
  });
  const foamQuad = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 8.2), foamMat);
  foamQuad.userData.inspectId = 'planck_foam';
  planckGroup.add(foamQuad);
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

  // ---- Free 3D Pan & Tap-to-Focus State for Deep Scales ----
  const panVec = new THREE.Vector3();
  const focusTarget = new THREE.Vector3();
  const focusCur = new THREE.Vector3();
  const panRight = new THREE.Vector3();
  const camTarget = new THREE.Vector3();
  let focusLabel = '';
  let lastBand = null;
  let lastCamDist = 9.2;

  function camDistForL(L, aspect) {
    const base = aspect < 0.85 ? 14.0 : 9.2;
    const clamp01 = v => Math.min(1, Math.max(0, v));
    let zoomFactor = 1.0;
    if (L > -9.1) {
      zoomFactor = 1.25 - 0.67 * clamp01((-7.5 - L) / 1.5);
    } else if (L > -12.0) {
      zoomFactor = 1.18 - 0.62 * clamp01((-9.1 - L) / 2.2);
    } else if (L > -14.7) {
      zoomFactor = 1.18 - 0.56 * clamp01((-12.0 - L) / 2.6);
    } else if (L > -21.0) {
      zoomFactor = 1.15 - 0.53 * clamp01((-14.7 - L) / 2.8);
    } else {
      zoomFactor = 1.05 - 0.30 * clamp01((-21.0 - L) / 14.0);
    }
    return base * zoomFactor;
  }

  function panBy(rightDelta, upDelta, dir, up) {
    panRight.crossVectors(dir, up).normalize();
    const step = lastCamDist * 1.05;
    panVec.addScaledVector(panRight, -rightDelta * step).addScaledVector(up, upDelta * step);
    panVec.x = Math.max(-10.5, Math.min(10.5, panVec.x));
    panVec.y = Math.max(-7.0, Math.min(7.0, panVec.y));
    panVec.z = Math.max(-7.0, Math.min(7.0, panVec.z));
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
    if (band && band !== lastBand) {
      if (lastBand) resetView();
      lastBand = band;
    }

    for (const k of Object.keys(fx)) if (fx[k] > 0) fx[k] = Math.max(0, fx[k] - dt);
    const sec = t / 1000;

    molGroup.visible = w.molecular > 0.01;
    if (molGroup.visible) {
      const tr = Math.min(1, fx.transcribe);
      const uv = Math.min(1, fx.uv);
      dnaRoot.rotation.x = sec * (0.40 + tr * 1.35);
      polGroup.position.x = Math.sin(sec * (0.48 + tr * 1.15)) * 2.05;
      polGroup.rotation.y = sec * 0.45;
      polGroup.rotation.z = Math.sin(sec * 1.3) * 0.08;
      polMat.uniforms.uRim.value.setHex(uv > 0.1 ? 0xfb7185 : tr > 0.1 ? 0x34d399 : 0xfde68a);
      polMat.uniforms.uPulse.value = Math.max(tr, uv);
      for (let i = 0; i < mrnaBeads.length; i++) {
        const u = i / mrnaBeads.length;
        mrnaBeads[i].position.set(
          polGroup.position.x + 0.18 + u * 2.55,
          0.95 + u * 1.75 + Math.sin(sec * (3 + tr * 5) + i * 0.65) * 0.16,
          Math.cos(sec * 2.1 + i * 0.55) * 0.36,
        );
      }
      solvPts.rotation.y = sec * 0.06;
      solvMat.opacity = w.molecular * 0.24;
      for (const m of molBioMats) {
        m.uniforms.uTime.value = sec;
        m.uniforms.uOpacity.value = w.molecular;
        m.depthWrite = w.molecular > 0.92;
      }
    }

    atomGroup.visible = w.atomic > 0.01;
    if (atomGroup.visible) {
      const hb = Math.min(1, fx.hbond);
      const ion = Math.min(1, fx.ionize);
      const sep = hb * (0.42 + Math.sin(sec * 18) * 0.11);
      leftHalf.position.x = -sep;
      rightHalf.position.x = sep;
      atomGroup.rotation.y = Math.sin(sec * 0.32) * 0.24;
      cloudMat.uniforms.uTime.value = sec;
      cloudMat.uniforms.uOpacity.value = w.atomic * (0.34 + ion * 0.34);
      cloudMat.uniforms.uColor.value.setHex(ion > 0.1 ? 0xfbbf24 : 0x38bdf8);
      cloudMat.uniforms.uIon.value = ion;
      for (const cl of atomCloudMeshes) cl.scale.setScalar(1 + ion * 0.32);
      hbondMat.uniforms.uTime.value = sec;
      hbondMat.uniforms.uOpacity.value = w.atomic * (0.82 + hb * 0.18);
      hbondMat.uniforms.uColor.value.setHex(hb > 0.1 ? 0xfb7185 : 0x67e8f9);
      hbondMat.uniforms.uExcite.value = hb;
      for (const b of hbonds) b.scale.y = 1 + sep * 0.85;
      for (const m of atomBioMats) {
        m.uniforms.uTime.value = sec;
        m.uniforms.uOpacity.value = w.atomic;
        m.uniforms.uPulse.value = ion * 0.7;
        m.depthWrite = w.atomic > 0.92;
      }
    }

    nucGroup.visible = w.nucleus > 0.01;
    if (nucGroup.visible) {
      const hoy = Math.min(1, fx.hoyle);
      const neu = Math.min(1, fx.neutron);
      nucGroup.rotation.y = sec * (0.38 + neu * 1.7);
      nucGroup.rotation.x = sec * 0.22;
      const spread = 1.02 + hoy * (0.65 + Math.sin(sec * 9) * 0.15) + neu * 0.24;
      for (let c = 0; c < alphaClusters.length; c++) {
        const cl = alphaClusters[c];
        const jitter = Math.sin(sec * 7.5 + c * 2.1) * 0.04;
        cl.position.copy(cl.userData.baseDir).multiplyScalar(spread + jitter);
        cl.rotation.z = sec * 0.55 + c;
      }
      mesonPts.rotation.y = -sec * (0.35 + hoy * 1.1);
      mesonMat.opacity = w.nucleus * (0.34 + Math.max(hoy, neu) * 0.36);
      for (const m of nucBioMats) {
        m.uniforms.uTime.value = sec;
        m.uniforms.uOpacity.value = w.nucleus;
        m.uniforms.uPulse.value = Math.max(hoy, neu);
        m.depthWrite = w.nucleus > 0.92;
      }
    }

    protGroup.visible = w.proton > 0.01;
    if (protGroup.visible) {
      const qcd = Math.min(1, fx.qcd);
      const pull = Math.min(1, fx.quarkPull);
      protGroup.rotation.y = sec * (0.32 + qcd * 1.1);
      seaPts.rotation.z = -sec * (0.25 + qcd * 1.1);
      seaMat.opacity = w.proton * (0.50 + qcd * 0.34);
      fluxPtsMat.opacity = w.proton * (0.72 + qcd * 0.28);
      fluxPtsMat.size = 0.52 + qcd * 0.28;
      for (let i = 0; i < 3; i++) {
        const stretch = 2.15 + (i === 0 ? pull * 1.25 : 0) + Math.sin(sec * (4 + qcd * 8) + i * 2) * 0.10;
        quarkSprites[i].position.copy(quarkDirs[i]).multiplyScalar(stretch);
        quarkSprites[i].material.opacity = w.proton;
        quarkSprites[i].scale.setScalar(1.45 + qcd * 0.45);
      }
    }

    planckGroup.visible = w.planck > 0.01;
    if (planckGroup.visible) {
      const vac = Math.min(1, fx.vacuum);
      const wh = Math.min(1, fx.wormhole);
      foamMat.uniforms.uTime.value = sec * (1 + vac * 1.8);
      foamMat.uniforms.uOpacity.value = w.planck;
      foamMat.uniforms.uSpike.value = vac;
      wormholeTorus.visible = wh > 0.02;
      wormholeTorus.rotation.x = sec * 1.1;
      wormholeTorus.rotation.y = sec * 0.8;
      wormholeTorus.scale.setScalar(0.85 + Math.sin(wh * Math.PI) * 0.55);
      wormholeMat.opacity = w.planck * wh * 0.78;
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
    }

    if (w.cellFade > 0.02) {
      const prevAuto = renderer.autoClear;
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(ds, dcam);
      renderer.autoClear = prevAuto;
    } else {
      renderer.setClearColor(0x03060d, 1);
      renderer.render(ds, dcam);
    }
    return w;
  }

  // Zero-allocation 3D raycast picker for direct tap-to-inspect & tap-to-focus on the active deep scale.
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
