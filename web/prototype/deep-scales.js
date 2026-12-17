// Three.js continuous sub-cellular & quantum renderer (ADR 0051):
// Smoothly extends micro.js below Virus (L < -7.2) with zero cuts into:
//   1. Molecular (IFITM3 DNA double helix + RNA Pol II + nascent mRNA · 2.0 nm)
//   2. Atomic (G≡C triple hydrogen bonds + translucent electron clouds · 0.29 nm)
//   3. Carbon-12 Nucleus (exact 6p + 6n in 3×⁴He alpha-cluster geometry · 5.4 fm)
//   4. Proton (Lattice QCD: u-u-d valence quarks + volumetric Y gluon flux + sea · 0.84 fm)
//   5. Planck Scale (THEORETICAL: smooth volumetric spacetime quantum foam · 1.6×10⁻³⁵ m)
// Shares the existing WebGLRenderer (zero extra WebGL context) and supports live interactive verbs.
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

  // ---- 1. MOLECULAR: IFITM3 DNA Double Helix + RNA Pol II + nascent mRNA ----
  const molGroup = new THREE.Group();
  ds.add(molGroup);
  const molMats = [];
  const mkStd = (opts, list) => {
    const m = new THREE.MeshStandardMaterial({transparent: true, opacity: 1, ...opts});
    list.push(m);
    return m;
  };
  const strandA = mkStd({color: 0x38bdf8, emissive: 0x0c4a6e, roughness: 0.30}, molMats);
  const strandB = mkStd({color: 0x818cf8, emissive: 0x1e1b4b, roughness: 0.30}, molMats);
  const rungMat = mkStd({color: 0x94a3b8, emissive: 0x1e293b, roughness: 0.42}, molMats);
  const polMat = mkStd({color: 0xf59e0b, emissive: 0x78350f, roughness: 0.36, metalness: 0.08}, molMats);
  const mrnaMat = mkStd({color: 0x34d399, emissive: 0x065f46, roughness: 0.28}, molMats);

  const beadGeo = new THREE.SphereGeometry(0.16, 16, 12);
  const rungGeo = new THREE.CylinderGeometry(0.052, 0.052, 1.72, 10);
  const dnaRoot = new THREE.Group();
  molGroup.add(dnaRoot);
  const yAxis = new THREE.Vector3(0, 1, 0);
  for (let i = -14; i <= 14; i++) {
    const x = i * 0.42;
    const ang = i * 0.46;
    const r = 0.88;
    const y1 = Math.sin(ang) * r, z1 = Math.cos(ang) * r;
    const b1 = new THREE.Mesh(beadGeo, strandA); b1.position.set(x, y1, z1); b1.userData.inspectId = 'dna_helix'; dnaRoot.add(b1);
    const b2 = new THREE.Mesh(beadGeo, strandB); b2.position.set(x, -y1, -z1); b2.userData.inspectId = 'dna_helix'; dnaRoot.add(b2);
    // Perpendicular base-pair rung connecting strandA directly to strandB
    const rung = new THREE.Mesh(rungGeo, rungMat);
    rung.position.set(x, 0, 0);
    const dirVec = new THREE.Vector3(0, y1, z1).normalize();
    rung.quaternion.setFromUnitVectors(yAxis, dirVec);
    rung.userData.inspectId = 'dna_helix';
    dnaRoot.add(rung);
  }
  const polMesh = new THREE.Mesh(new THREE.SphereGeometry(1.12, 32, 24), polMat);
  polMesh.scale.set(1.25, 0.90, 0.92);
  polMesh.userData.inspectId = 'rna_pol';
  molGroup.add(polMesh);
  const mrnaBeads = [];
  for (let i = 0; i < 12; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), mrnaMat);
    m.userData.inspectId = 'mrna_chain';
    molGroup.add(m);
    mrnaBeads.push(m);
  }

  // ---- 2. ATOMIC: G≡C Base Pair with Triple Hydrogen Bonds + Electron Clouds ----
  const atomGroup = new THREE.Group();
  ds.add(atomGroup);
  const atomMats = [];
  const cMat = mkStd({color: 0x475569, emissive: 0x0f172a, roughness: 0.24}, atomMats);
  const nMat = mkStd({color: 0x60a5fa, emissive: 0x1d4ed8, roughness: 0.24}, atomMats);
  const oMat = mkStd({color: 0xf87171, emissive: 0x991b1b, roughness: 0.24}, atomMats);
  const hMat = mkStd({color: 0xf8fafc, emissive: 0x64748b, roughness: 0.20}, atomMats);
  const cloudMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8, transparent: true, opacity: 0.20, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const hbondMat = new THREE.MeshBasicMaterial({
    color: 0x67e8f9, transparent: true, opacity: 0.68, blending: THREE.AdditiveBlending, depthWrite: false,
  });

  const leftHalf = new THREE.Group(), rightHalf = new THREE.Group();
  atomGroup.add(leftHalf, rightHalf);
  const atomSpecsLeft = [
    [-2.4, 0.9, 0, cMat, 0.34, 'carbon_atom'], [-1.3, 1.5, 0, oMat, 0.36, 'oxygen_atom'], [-1.3, 0.1, 0, nMat, 0.34, 'nitrogen_atom'],
    [-2.4, -0.7, 0, cMat, 0.34, 'carbon_atom'], [-1.3, -1.4, 0, nMat, 0.34, 'nitrogen_atom'], [-3.5, 0.2, 0, nMat, 0.34, 'nitrogen_atom'],
    [-0.45, 0.1, 0, hMat, 0.20, 'hydrogen_atom'], [-0.45, -1.4, 0, hMat, 0.20, 'hydrogen_atom'],
  ];
  const atomSpecsRight = [
    [2.4, 0.8, 0, cMat, 0.34, 'carbon_atom'], [1.3, 1.5, 0, nMat, 0.34, 'nitrogen_atom'], [1.3, 0.1, 0, nMat, 0.34, 'nitrogen_atom'],
    [2.4, -0.8, 0, cMat, 0.34, 'carbon_atom'], [1.3, -1.4, 0, oMat, 0.36, 'oxygen_atom'], [3.5, 0.0, 0, cMat, 0.34, 'carbon_atom'],
    [0.45, 1.5, 0, hMat, 0.20, 'hydrogen_atom'],
  ];
  const atomCloudMeshes = [];
  const addAtoms = (specs, parent) => {
    for (const [x, y, z, mat, r, inspectId] of specs) {
      const a = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), mat);
      a.position.set(x, y, z);
      a.userData.inspectId = inspectId;
      parent.add(a);
      const cl = new THREE.Mesh(new THREE.SphereGeometry(r * 2.1, 20, 14), cloudMat);
      cl.position.set(x, y, z);
      cl.userData.inspectId = inspectId;
      parent.add(cl);
      atomCloudMeshes.push(cl);
    }
  };
  addAtoms(atomSpecsLeft, leftHalf);
  addAtoms(atomSpecsRight, rightHalf);
  const hbonds = [];
  for (const hy of [1.5, 0.1, -1.4]) {
    const hb = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.75, 12), hbondMat);
    hb.rotation.z = Math.PI / 2;
    hb.position.set(0, hy, 0);
    hb.userData.inspectId = 'hbond';
    atomGroup.add(hb);
    hbonds.push(hb);
  }

  // ---- 3. CARBON-12 NUCLEUS: Exact 6 protons + 6 neutrons in 3×⁴He alpha clusters ----
  const nucGroup = new THREE.Group();
  ds.add(nucGroup);
  const nucMats = [];
  const pMat = mkStd({color: 0xf97316, emissive: 0x9a3412, roughness: 0.28}, nucMats);
  const nNucMat = mkStd({color: 0x60a5fa, emissive: 0x1e3a8a, roughness: 0.32}, nucMats);
  const alphaClusters = [];
  const tet = [
    [0.42, 0.42, 0.42, true], [-0.42, -0.42, 0.42, true],
    [-0.42, 0.42, -0.42, false], [0.42, -0.42, -0.42, false],
  ];
  const nucGeo = new THREE.SphereGeometry(0.46, 22, 16);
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
  // Volumetric point-cloud Y-shaped gluon flux tube (no hard yellow cylinder bars)
  const FLUX_N = 540;
  const fluxPos = new Float32Array(FLUX_N * 3), fluxCol = new Float32Array(FLUX_N * 3);
  let seed = 1337;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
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

  function render(L, dir, up, dt, t) {
    const w = deepLayerWeights(L);
    if (!w.active) return w;

    for (const k of Object.keys(fx)) if (fx[k] > 0) fx[k] = Math.max(0, fx[k] - dt);
    const sec = t / 1000;

    molGroup.visible = w.molecular > 0.01;
    if (molGroup.visible) {
      const tr = Math.min(1, fx.transcribe);
      const uv = Math.min(1, fx.uv);
      dnaRoot.rotation.x = sec * (0.45 + tr * 1.4);
      polMesh.position.x = Math.sin(sec * (0.55 + tr * 1.2)) * 2.1;
      polMesh.rotation.y = sec * 0.6;
      polMat.emissive.setHex(uv > 0.1 ? 0xef4444 : tr > 0.1 ? 0x10b981 : 0x78350f);
      for (let i = 0; i < mrnaBeads.length; i++) {
        const u = i / mrnaBeads.length;
        mrnaBeads[i].position.set(
          polMesh.position.x + u * 2.4,
          1.05 + u * 1.65 + Math.sin(sec * (3 + tr * 5) + i * 0.7) * 0.16,
          Math.cos(sec * 2.2 + i * 0.6) * 0.35,
        );
      }
      for (const m of molMats) { m.opacity = w.molecular; m.depthWrite = w.molecular > 0.92; }
    }

    atomGroup.visible = w.atomic > 0.01;
    if (atomGroup.visible) {
      const hb = Math.min(1, fx.hbond);
      const ion = Math.min(1, fx.ionize);
      const sep = hb * (0.45 + Math.sin(sec * 18) * 0.12);
      leftHalf.position.x = -sep;
      rightHalf.position.x = sep;
      atomGroup.rotation.y = Math.sin(sec * 0.35) * 0.25;
      cloudMat.opacity = w.atomic * (0.20 + ion * 0.36);
      cloudMat.color.setHex(ion > 0.1 ? 0xfbbf24 : 0x38bdf8);
      for (const cl of atomCloudMeshes) cl.scale.setScalar(1 + ion * 0.38);
      hbondMat.opacity = w.atomic * (0.68 + hb * 0.32);
      hbondMat.color.setHex(hb > 0.1 ? 0xfb7185 : 0x67e8f9);
      for (const b of hbonds) b.scale.y = 1 + sep * 0.9;
      for (const m of atomMats) { m.opacity = w.atomic; m.depthWrite = w.atomic > 0.92; }
    }

    nucGroup.visible = w.nucleus > 0.01;
    if (nucGroup.visible) {
      const hoy = Math.min(1, fx.hoyle);
      const neu = Math.min(1, fx.neutron);
      nucGroup.rotation.y = sec * (0.42 + neu * 1.8);
      nucGroup.rotation.x = sec * 0.24;
      const spread = 1.05 + hoy * (0.68 + Math.sin(sec * 9) * 0.16) + neu * 0.26;
      for (const cl of alphaClusters) {
        cl.position.copy(cl.userData.baseDir).multiplyScalar(spread);
        cl.rotation.z = sec * 0.6;
      }
      for (const m of nucMats) { m.opacity = w.nucleus; m.depthWrite = w.nucleus > 0.92; }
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
    const camDist = dcam.aspect < 0.85 ? 14.5 : 9.6;
    dcam.position.copy(dir).multiplyScalar(-camDist);
    dcam.up.copy(up);
    dcam.lookAt(0, 0, 0);
    dcam.updateProjectionMatrix();
    if (planckGroup.visible) foamQuad.quaternion.copy(dcam.quaternion);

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

  // Zero-allocation 3D raycast picker for direct tap-to-inspect on the active deep scale.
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
        if (entry) return {id, entry};
      }
    }
    return null;
  }

  return {render, triggerAction, pick};
}
