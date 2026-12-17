// Medical-Grade Unified Human Organism Atlas (NIH / HuBMAP Visible Human Project, CC BY 4.0)
// with True Physical Spatial Nesting (ZERO crossfades / ZERO ghosted organs):
//   - All active organs stay 100% opaque solid 3D tissue (depthWrite = true).
//   - A real 3D Coronary Artery Ostium & Hollow Crimson Arterial Lumen is mounted directly
//     on the anterior wall of the NIH heart.
//   - Zooming from L = -0.35 -> -2.25 flies the camera straight INTO that circular artery mouth
//     so the solid myocardium & lungs naturally expand past the viewport edges while the
//     crimson arterial lumen surrounds the camera and narrows directly into the capillary bed.

import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {bioSystemById} from './bio-systems-rules.js';

function smooth(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Per-organ photorealistic wet-tissue PBR specifications (calibrated for ACES / sRGB studio lighting)
const ORGAN_SPECS = {
  'integumentary__skin':        {sys: 'integumentary', label: 'Integumentary Skin Envelope', skinEnvelope: true, color: 0xd9b8a6, roughness: 0.45, clearcoat: 0.25},
  'nervous__brain':             {sys: 'nervous',       label: 'Cerebral Cortex & Brain',     color: 0xc49588, emissive: 0x210e0a, roughness: 0.36, clearcoat: 0.62, sheen: 0.24},
  'nervous__spinal_cord':       {sys: 'nervous',       label: 'Spinal Cord',                 color: 0xd9cfba, emissive: 0x19150e, roughness: 0.40, clearcoat: 0.48},
  'nervous__eyes':              {sys: 'nervous',       label: 'Optic Globes & Nerves',       color: 0xd2dce6, emissive: 0x0f172a, roughness: 0.18, clearcoat: 0.92},
  'cardiovascular__heart':      {sys: 'cardiovascular',label: 'Heart & Myocardium',          color: 0x7d141d, emissive: 0x260408, roughness: 0.28, clearcoat: 0.88, sheen: 0.30},
  'cardiovascular__vasculature':{sys: 'cardiovascular',label: 'Arterial & Venous Tree',      color: 0x8c1824, emissive: 0x240509, roughness: 0.30, clearcoat: 0.80},
  'respiratory__lungs':         {sys: 'respiratory',   label: 'Pulmonary Lobes',             color: 0xb0636e, emissive: 0x240b10, roughness: 0.44, clearcoat: 0.45, sheen: 0.26},
  'respiratory__trachea':       {sys: 'respiratory',   label: 'Tracheobronchial Tree',       color: 0xc7aea4, emissive: 0x19110f, roughness: 0.46, clearcoat: 0.38},
  'digestive__liver':           {sys: 'digestive',     label: 'Liver & Biliary Tree',        color: 0x5c1917, emissive: 0x1d0605, roughness: 0.24, clearcoat: 0.92, sheen: 0.20},
  'digestive__small_intestine': {sys: 'digestive',     label: 'Small Intestine',             color: 0xb57567, emissive: 0x220e0a, roughness: 0.36, clearcoat: 0.65},
  'digestive__colon':           {sys: 'digestive',     label: 'Large Intestine (Colon)',     color: 0xa1665b, emissive: 0x1d0d0a, roughness: 0.40, clearcoat: 0.56},
  'endocrine__pancreas':        {sys: 'endocrine',     label: 'Pancreas (Endocrine Islets)', color: 0xc49458, emissive: 0x221608, roughness: 0.48, clearcoat: 0.34},
  'urinary__kidneys':           {sys: 'urinary',       label: 'Kidneys & Ureters',           color: 0x6e2321, emissive: 0x1d0707, roughness: 0.30, clearcoat: 0.82},
  'urinary__bladder':           {sys: 'urinary',       label: 'Urinary Bladder',             color: 0xb37560, emissive: 0x1d0d09, roughness: 0.42, clearcoat: 0.50},
  'lymphatic__spleen':          {sys: 'lymphatic',     label: 'Spleen',                      color: 0x52172d, emissive: 0x1a060e, roughness: 0.28, clearcoat: 0.84},
  'lymphatic__thymus':          {sys: 'lymphatic',     label: 'Thymus Gland',                color: 0xc7ab85, emissive: 0x1e170d, roughness: 0.46, clearcoat: 0.36},
  'lymphatic__nodes':           {sys: 'lymphatic',     label: 'Lymph Nodes & Ducts',         color: 0xbaa37c, emissive: 0x1a140a, roughness: 0.44, clearcoat: 0.40},
  'lymphatic__tonsils':         {sys: 'lymphatic',     label: 'Palatine Tonsils',            color: 0xb87775, emissive: 0x1e0d0d, roughness: 0.42, clearcoat: 0.46},
  'skeletal__vertebrae':        {sys: 'skeletal',      label: 'Vertebral Column',            color: 0xd2c8b4, emissive: 0x181612, roughness: 0.60, clearcoat: 0.12},
  'skeletal__pelvis':           {sys: 'skeletal',      label: 'Pelvic Girdle',               color: 0xcfc5b1, emissive: 0x171511, roughness: 0.60, clearcoat: 0.12},
  'skeletal__lower_limb':       {sys: 'skeletal',      label: 'Femur & Lower Limb Skeleton', color: 0xcdc3ae, emissive: 0x161410, roughness: 0.62, clearcoat: 0.10},
  'muscular__muscles':          {sys: 'muscular',      label: 'Striated Skeletal Muscles',   color: 0x7d2521, emissive: 0x200807, roughness: 0.46, clearcoat: 0.34},
  'reproductive__gonads':       {sys: 'reproductive',  label: 'Reproductive Tract & Prostate',color: 0xad6b65, emissive: 0x1d0d0c, roughness: 0.40, clearcoat: 0.52},
};

function createTissueBumpTexture(THREE) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const img = g.createImageData(256, 256);
  let s = 1337;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const n = Math.sin(x * 0.14) * Math.cos(y * 0.14) * 28
              + Math.sin((x + y) * 0.29) * 18
              + (r() - 0.5) * 32;
      const v = Math.max(0, Math.min(255, Math.round(128 + n)));
      const i = (y * 256 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  return tex;
}

function createSkinEnvelopeMaterial(THREE) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    uniforms: {
      uColor: {value: new THREE.Color(0xdcc2b4)},
      uRimColor: {value: new THREE.Color(0xf5e6dc)},
      uOpacity: {value: 0.34},
    },
    vertexShader: `
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform vec3 uRimColor;
      uniform float uOpacity;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        float ndv = clamp(abs(dot(normalize(vNormalW), normalize(vViewDir))), 0.0, 1.0);
        float fresnel = pow(1.0 - ndv, 2.35);
        vec3 col = mix(uColor, uRimColor, fresnel);
        float alpha = (0.045 + fresnel * 0.42) * uOpacity;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

// Endothelial arterial intima shader for the inside of the Coronary Artery Ostium / Lumen
// (matches micro-look.js capillaryWallMaterial palette so entering the artery turns directly into the capillary).
function createArteryIntimaMaterial(THREE) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: false,
    depthWrite: true,
    uniforms: {
      uTime: {value: 0},
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * (-normal));
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      uniform float uTime;
      vec2 hash2(vec2 p) {
        p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
        return fract(sin(p) * 43758.5453);
      }
      float voronoi(vec2 x) {
        vec2 n = floor(x), f = fract(x);
        float md = 8.0;
        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = hash2(n + g);
            o = 0.5 + 0.38 * sin(uTime * 0.35 + 6.2831 * o);
            vec2 r = g + o - f;
            float d = dot(r, r);
            if (d < md) md = d;
          }
        }
        return sqrt(md);
      }
      void main() {
        vec2 uv = vec2(vUv.x * 16.0, vUv.y * 10.0);
        float cell = voronoi(uv);
        float seam = smoothstep(0.42, 0.72, cell);
        float ndv = clamp(abs(dot(normalize(vNormal), normalize(vViewDir))), 0.0, 1.0);
        float rim = pow(1.0 - ndv, 1.8);
        vec3 base = mix(vec3(0.48, 0.09, 0.14), vec3(0.24, 0.04, 0.07), seam);
        vec3 col = base + vec3(0.45, 0.12, 0.16) * rim * 0.55;
        // Deep lumen darkening further down the artery into the capillary bed
        float depthDark = smoothstep(0.0, 0.85, vUv.y);
        col = mix(col, vec3(0.16, 0.03, 0.05), depthDark * 0.65);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

export function initBioSystems({THREE, renderer}) {
  const bioScene = new THREE.Scene();
  const bioCam = new THREE.PerspectiveCamera(55, 1, 0.02, 1200);

  // Dedicated 3-point medical-atlas studio lighting
  const keyLight = new THREE.DirectionalLight(0xfff4e6, 1.65);
  keyLight.position.set(28, 36, 48);
  const rimLight = new THREE.DirectionalLight(0x9ec5fe, 1.15);
  rimLight.position.set(-34, 18, -28);
  const fillLight = new THREE.DirectionalLight(0xffd6cc, 0.55);
  fillLight.position.set(-22, -16, 30);
  const hemi = new THREE.HemisphereLight(0xeef4ff, 0x1a1216, 0.42);
  bioScene.add(keyLight, rimLight, fillLight, hemi);

  const atlasHolder = new THREE.Group();
  bioScene.add(atlasHolder);

  const tissueBump = createTissueBumpTexture(THREE);
  const skinEnvMat = createSkinEnvelopeMaterial(THREE);
  const arteryIntimaMat = createArteryIntimaMaterial(THREE);

  // ---- Physical 3D Coronary Artery Ostium & Hollow Arterial Lumen (True Stencil 3D Portal) ----
  // 1) ostiumRimGroup sits on the anterior surface of the NIH heart inside bioScene.
  // 2) maskScene writes stencil = 1 strictly inside the circular opening of the ostium lip.
  // 3) lumenScene renders the unobstructed Voronoi crimson arterial intima + 36 flowing Evans-Fung RBCs
  //    ONLY through that circular opening (or full-screen once the camera passes inside the lumen),
  //    so ZERO heart/spine/lung polygons can EVER poke through the hollow artery walls!
  const ostiumRimGroup = new THREE.Group();
  ostiumRimGroup.visible = false;
  const ostiumLipMat = new THREE.MeshPhysicalMaterial({
    color: 0x991b27,
    emissive: 0x33060c,
    emissiveIntensity: 0.42,
    roughness: 0.26,
    clearcoat: 0.90,
    bumpMap: tissueBump,
    bumpScale: 0.03,
  });
  const ostiumCollarGeo = new THREE.CylinderGeometry(0.62, 0.94, 0.85, 48, 8, true);
  ostiumCollarGeo.rotateX(Math.PI / 2);
  ostiumCollarGeo.translate(0, 0, -0.40);
  ostiumRimGroup.add(new THREE.Mesh(ostiumCollarGeo, ostiumLipMat));
  ostiumRimGroup.add(new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.14, 24, 56), ostiumLipMat));
  atlasHolder.add(ostiumRimGroup);

  const maskScene = new THREE.Scene();
  const ostiumMaskMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilFail: THREE.KeepStencilOp,
    stencilZFail: THREE.KeepStencilOp,
    stencilZPass: THREE.ReplaceStencilOp,
  });
  const ostiumMaskMesh = new THREE.Mesh(new THREE.CircleGeometry(0.60, 48), ostiumMaskMat);
  ostiumMaskMesh.position.set(0, 0, 0.02);
  maskScene.add(ostiumMaskMesh);

  const lumenScene = new THREE.Scene();
  const lumenKey = new THREE.DirectionalLight(0xffe4e6, 1.35);
  lumenKey.position.set(6, 12, 16);
  const lumenHemi = new THREE.HemisphereLight(0xffb4be, 0x26050a, 0.65);
  lumenScene.add(lumenKey, lumenHemi);

  const arteryPortal = new THREE.Group();
  lumenScene.add(arteryPortal);

  // Hollow Voronoi-textured crimson endothelial intima lining extending inward (-Z)
  const arteryTubeGeo = new THREE.CylinderGeometry(0.60, 0.44, 7.6, 56, 28, true);
  arteryTubeGeo.rotateX(Math.PI / 2);
  arteryTubeGeo.translate(0, 0, -3.8);
  const arteryTube = new THREE.Mesh(arteryTubeGeo, arteryIntimaMat);
  arteryPortal.add(arteryTube);

  // Deep crimson lumen end-cap so the far tunnel fades into dark arterial depth
  const lumenCapMat = new THREE.MeshBasicMaterial({color: 0x1a0306, side: THREE.DoubleSide});
  const lumenCap = new THREE.Mesh(new THREE.CircleGeometry(0.46, 32), lumenCapMat);
  lumenCap.position.set(0, 0, -7.58);
  arteryPortal.add(lumenCap);

  // Warm intravascular point lights illuminating the flowing RBCs inside the coronary lumen
  const lumenLight = new THREE.PointLight(0xffa6b0, 3.6, 10.0, 1.2);
  lumenLight.position.set(0, 0.08, -1.6);
  arteryPortal.add(lumenLight);
  const lumenLightDeep = new THREE.PointLight(0xff6b7a, 2.8, 9.0, 1.3);
  lumenLightDeep.position.set(0, -0.05, -4.5);
  arteryPortal.add(lumenLightDeep);

  // Miniature Evans-Fung red blood cells physically flowing inside the artery lumen!
  const miniRbcPts = [];
  for (let i = 0; i <= 14; i++) {
    const u = i / 14, s = Math.sqrt(Math.max(0, 1 - u * u));
    const y = 0.5 * s * (0.207 + 2.003 * u * u - 1.123 * u * u * u * u) * 0.085;
    miniRbcPts.push(new THREE.Vector2(Math.max(0.002, u * 0.105), y));
  }
  for (let i = 14; i >= 0; i--) {
    const u = i / 14, s = Math.sqrt(Math.max(0, 1 - u * u));
    const y = -0.5 * s * (0.207 + 2.003 * u * u - 1.123 * u * u * u * u) * 0.085;
    miniRbcPts.push(new THREE.Vector2(Math.max(0.002, u * 0.105), y));
  }
  const miniRbcGeo = new THREE.LatheGeometry(miniRbcPts, 24);
  const miniRbcMat = new THREE.MeshPhysicalMaterial({
    color: 0xd61a2a, emissive: 0x520810, emissiveIntensity: 0.48, roughness: 0.20, clearcoat: 0.88,
  });
  const MINI_RBC_N = 36;
  const miniRbcs = new THREE.InstancedMesh(miniRbcGeo, miniRbcMat, MINI_RBC_N);
  const miniRbcSeeds = [];
  {
    let s = 409; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < MINI_RBC_N; i++) {
      miniRbcSeeds.push({
        ang: r() * Math.PI * 2,
        rad: 0.08 + r() * 0.27,
        z0: -0.55 - (i / MINI_RBC_N) * 6.2,
        rx: r() * 6, ry: r() * 6, sp: 0.35 + r() * 0.45,
      });
    }
  }
  miniRbcs.frustumCulled = false;
  arteryPortal.add(miniRbcs);
  const lumenMats = [arteryIntimaMat, lumenCapMat, miniRbcMat];

  const state = {
    loaded: false,
    loading: false,
    organs: [],
    sysBounds: {},
    heartMesh: null,
    lungsMesh: null,
    heartCenter: new THREE.Vector3(0.4, 8.2, 1.2),
    vesselMouth: new THREE.Vector3(0.4, 8.35, 3.85),
  };

  function ensureLoaded() {
    if (state.loaded || state.loading) return;
    state.loading = true;
    const loader = new GLTFLoader();
    loader.load('./assets/anatomy/vh_male_atlas.glb', gltf => {
      const model = gltf.scene;
      model.updateMatrixWorld(true);

      const sysBox = {};
      const tmpBox = new THREE.Box3();
      const tmpCenter = new THREE.Vector3();
      const tmpSize = new THREE.Vector3();
      let thoraxFrontZ = 3.2;

      model.traverse(obj => {
        if (!obj.isMesh) return;
        obj.frustumCulled = false;
        const key = ORGAN_SPECS[obj.name] ? obj.name : (obj.parent && ORGAN_SPECS[obj.parent.name] ? obj.parent.name : '');
        const spec = ORGAN_SPECS[key] || {sys: 'skeletal', label: obj.name || 'Anatomical Structure', color: 0xcbd5e1, roughness: 0.45, clearcoat: 0.3};

        let mat;
        if (spec.skinEnvelope) {
          mat = skinEnvMat;
          obj.renderOrder = 10;
        } else {
          mat = new THREE.MeshPhysicalMaterial({
            color: spec.color,
            emissive: spec.emissive ?? 0x140a0a,
            emissiveIntensity: 0.30,
            roughness: spec.roughness ?? 0.38,
            metalness: 0.0,
            clearcoat: spec.clearcoat ?? 0.60,
            clearcoatRoughness: 0.20,
            sheen: spec.sheen ?? 0.20,
            sheenColor: new THREE.Color(0xffd6cc),
            bumpMap: tissueBump,
            bumpScale: 0.04,
            envMapIntensity: 0.90,
            transparent: false,
            opacity: 1.0,
          });
          mat.userData.baseEmissive = mat.emissiveIntensity;
        }
        obj.material = mat;
        obj.userData.bioSystemId = spec.sys;
        obj.userData.bioLabel = spec.label;

        tmpBox.setFromObject(obj);
        tmpBox.getCenter(tmpCenter);
        tmpBox.getSize(tmpSize);
        const radius = Math.max(2.0, tmpSize.length() * 0.5);

        if (!spec.skinEnvelope) {
          if (!sysBox[spec.sys]) sysBox[spec.sys] = new THREE.Box3();
          sysBox[spec.sys].union(tmpBox);
        } else {
          sysBox.integumentary = tmpBox.clone();
        }

        state.organs.push({
          mesh: obj,
          name: key || obj.name,
          sys: spec.sys,
          label: spec.label,
          mat,
          skinEnvelope: !!spec.skinEnvelope,
          center: tmpCenter.clone(),
          radius,
        });

        if (key === 'cardiovascular__heart') {
          state.heartMesh = obj;
          state.heartCenter.copy(tmpCenter);
          thoraxFrontZ = Math.max(thoraxFrontZ, tmpBox.max.z);
        } else if (key === 'cardiovascular__vasculature') {
          thoraxFrontZ = Math.max(thoraxFrontZ, tmpBox.max.z);
        } else if (key === 'respiratory__lungs') {
          state.lungsMesh = obj;
        }
      });

      // Anchor the Coronary Artery Ostium cleanly on the anterior-most surface of the heart (+Z)
      state.vesselMouth.set(state.heartCenter.x + 0.12, state.heartCenter.y + 0.15, thoraxFrontZ + 0.35);
      ostiumRimGroup.position.copy(state.vesselMouth);
      ostiumMaskMesh.position.set(state.vesselMouth.x, state.vesselMouth.y, state.vesselMouth.z + 0.02);
      arteryPortal.position.copy(state.vesselMouth);

      for (const [sysId, box] of Object.entries(sysBox)) {
        const c = new THREE.Vector3(), sz = new THREE.Vector3();
        box.getCenter(c);
        box.getSize(sz);
        state.sysBounds[sysId] = {center: c, radius: Math.max(4.5, sz.length() * 0.5)};
      }

      atlasHolder.add(model);
      state.loaded = true;
      state.loading = false;
    }, undefined, err => {
      state.loading = false;
      console.error('Failed to load NIH HuBMAP anatomy GLB:', err);
    });
  }

  const ray = new THREE.Raycaster();
  const fullCenter = new THREE.Vector3(0, 5.2, 0);
  const focusCur = new THREE.Vector3(0, 5.2, 0);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3(1, 1, 1);
  const eul = new THREE.Euler();
  const straightDir = new THREE.Vector3(0, 0, -1);
  const effDir = new THREE.Vector3();
  let distCur = 58;
  let lastActive = false;

  // True Physical Dive Update (ZERO ghosted organ crossfade!):
  // - L = -0.15 .. -2.22: NIH Visible Human stays 100% opaque solid geometry.
  // - Camera flies from full body (L = -0.38) -> thorax/heart (L = -1.35) -> straight into
  //   the circular Coronary Artery Ostium (L = -1.75) -> DEEP INSIDE the hollow crimson arterial lumen (L = -2.12).
  // - At L <= -2.22, the camera is already deep inside the circular arterial tube and hands off seamlessly
  //   to micro.js's identically-styled crimson endothelial capillary corridor!
  function update(systemId, L, sec, dead) {
    const active = L > -2.22;
    lastActive = active;
    if (!active) return null;

    ensureLoaded();
    atlasHolder.scale.setScalar(1.0);

    // Physiological motion: subtle cardiac beat + respiratory lung expansion
    if (state.loaded && !dead) {
      const beatPhase = (sec * 1.13) % 1;
      const beat = 1.0 + 0.022 * Math.exp(-Math.pow((beatPhase - 0.14) / 0.055, 2));
      if (state.heartMesh) state.heartMesh.scale.setScalar(beat);
      const breath = 1.0 + 0.016 * Math.sin(sec * 1.35);
      if (state.lungsMesh) state.lungsMesh.scale.set(breath, 1.0 + 0.008 * Math.sin(sec * 1.35), breath);
    }

    const focusAll = systemId === 'atlas';
    const diveT = Math.min(1, Math.max(0, (-0.38 - L) / 1.80));

    // Skin envelope dissolves early as camera enters the thoracic cavity
    const skinDiveFade = 1 - smooth(0.05, 0.42, diveT);
    skinEnvMat.uniforms.uOpacity.value = systemId === 'integumentary' ? 0.92 : (focusAll ? 0.44 * skinDiveFade : 0.20 * skinDiveFade);

    // All active organs stay 100% OPAQUE (never ghosted!)
    for (const o of state.organs) {
      if (o.skinEnvelope) continue;
      const selected = focusAll || o.sys === systemId;
      const isContextVessel = !focusAll && o.sys === 'cardiovascular' && systemId !== 'cardiovascular';
      const targetOp = selected ? 1.0 : (isContextVessel ? 0.24 : 0.13);
      const wantTransparent = targetOp < 0.99;
      if (o.mat.transparent !== wantTransparent) {
        o.mat.transparent = wantTransparent;
        o.mat.depthWrite = !wantTransparent;
        o.mat.needsUpdate = true;
      }
      o.mat.opacity = targetOp;
      o.mat.emissiveIntensity = selected ? (o.mat.userData.baseEmissive ?? 0.30) * (focusAll ? 1.0 : 1.25) : 0.07;
    }

    // Show & animate the Coronary Artery Ostium + internal RBCs once diving into the heart/organ
    const showPortal = state.loaded && diveT > 0.22;
    ostiumRimGroup.visible = showPortal;
    arteryPortal.visible = showPortal;
    if (showPortal) {
      arteryIntimaMat.uniforms.uTime.value = sec;
      for (let i = 0; i < MINI_RBC_N; i++) {
        const d = miniRbcSeeds[i];
        const span = 6.2;
        const z = -0.55 - (((-d.z0 - 0.55 + sec * 0.65 * d.sp) % span) + span) % span;
        eul.set(d.rx + sec * 0.6 * d.sp, d.ry + sec * 0.45 * d.sp, d.rx);
        q.setFromEuler(eul);
        m4.compose(v3.set(Math.cos(d.ang) * d.rad, Math.sin(d.ang) * d.rad, z), q, s3);
        miniRbcs.setMatrixAt(i, m4);
      }
      miniRbcs.instanceMatrix.needsUpdate = true;
    }

    const sys = bioSystemById(systemId);
    const b = (!focusAll && state.sysBounds[systemId]) ? state.sysBounds[systemId] : null;
    // Aim straight down the centerline of the Coronary Artery Ostium (-Z) so the camera passes cleanly THROUGH the circular mouth!
    const intoLumen = smooth(0.55, 1.0, diveT);
    const vesselTarget = state.vesselMouth.clone().add(new THREE.Vector3(0, 0, -4.4 * intoLumen));
    const focusPos = focusAll
      ? fullCenter.clone().lerp(state.heartCenter, smooth(0.05, 0.42, diveT)).lerp(vesselTarget, smooth(0.38, 0.78, diveT))
      : (b ? b.center.clone().lerp(vesselTarget, smooth(0.45, 0.85, diveT)) : vesselTarget);

    const isPortrait = typeof innerWidth !== 'undefined' && typeof innerHeight !== 'undefined' && innerWidth < innerHeight;
    // Ease portrait aspectBoost back to 1.0 as we enter the artery lumen so phone enters the exact same depth as desktop!
    const aspectBoost = isPortrait ? (1.0 + 0.32 * (1 - smooth(0.55, 0.85, diveT))) : 1.0;

    let baseDist;
    if (focusAll) {
      baseDist = 58 * aspectBoost;
    } else if (b) {
      baseDist = Math.max(12, Math.min(46, b.radius * 2.15)) * aspectBoost;
    } else {
      baseDist = 34 * aspectBoost;
    }

    const zoomMult = Math.pow(0.032, Math.pow(diveT, 1.05));
    const idealDist = Math.max(1.85, baseDist * zoomMult);

    return {
      bgHex: dead ? 0x0a0d12 : (diveT > 0.78 ? 0x26060b : 0x0b0f17),
      system: sys,
      mode: 'atlas',
      focusPos,
      idealDist,
      alpha: 1.0,
      diveT,
      showPortal,
    };
  }

  function render(bioRes, dir, up, pan, dt) {
    if (!bioRes) return;
    const kCam = 1 - Math.exp(-Math.min(0.1, dt || 0.016) * 7.5);
    focusCur.lerp(bioRes.focusPos, kCam);
    distCur += (bioRes.idealDist - distCur) * kCam;

    // Align camera smoothly along the centerline (-Z) of the Coronary Artery Ostium as we fly inside
    const alignT = smooth(0.55, 0.88, bioRes.diveT);
    effDir.copy(dir).lerp(straightDir, alignT).normalize();

    bioCam.aspect = innerWidth / innerHeight;
    const target = focusCur.clone().add(pan.clone().multiplyScalar(1 - alignT));
    bioCam.position.copy(target).addScaledVector(effDir, -distCur);
    bioCam.up.copy(up);
    bioCam.lookAt(target);
    bioCam.near = Math.max(0.02, distCur * 0.015);
    bioCam.far = 1200;
    bioCam.updateProjectionMatrix();

    const insideLumen = bioRes.showPortal && bioCam.position.z <= state.vesselMouth.z + 0.08;
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setClearColor(bioRes.bgHex, 1);
    renderer.clear(true, true, true);

    if (insideLumen) {
      // Camera is INSIDE the circular coronary artery lumen: render pure unobstructed arterial wall + flowing RBCs!
      for (const m of lumenMats) {
        m.stencilWrite = false;
        m.stencilFunc = THREE.AlwaysStencilFunc;
      }
      lumenScene.background = new THREE.Color(bioRes.bgHex);
      renderer.render(lumenScene, bioCam);
    } else {
      // Camera is OUTSIDE the ostium: render 100% solid NIH body + heart, then render unobstructed hollow lumen strictly inside the circular opening via stencil!
      bioScene.background = new THREE.Color(bioRes.bgHex);
      renderer.render(bioScene, bioCam);
      if (bioRes.showPortal) {
        renderer.render(maskScene, bioCam);
        renderer.clearDepth();
        for (const m of lumenMats) {
          m.stencilWrite = true;
          m.stencilRef = 1;
          m.stencilFunc = THREE.EqualStencilFunc;
          m.stencilFail = THREE.KeepStencilOp;
          m.stencilZFail = THREE.KeepStencilOp;
          m.stencilZPass = THREE.KeepStencilOp;
        }
        lumenScene.background = null;
        renderer.render(lumenScene, bioCam);
      }
    }
    renderer.autoClear = prevAutoClear;
  }

  function pick(systemId, L, clientX, clientY) {
    if (!state.loaded || !lastActive) return null;
    const ndc = new THREE.Vector2((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
    bioCam.updateMatrixWorld();
    ray.setFromCamera(ndc, bioCam);
    const pickTargets = state.organs.filter(o => !o.skinEnvelope).map(o => o.mesh);
    const hits = ray.intersectObjects(pickTargets, false);
    if (!hits.length) return null;
    const found = state.organs.find(o => o.mesh === hits[0].object);
    return found ? {label: found.label, sysId: found.sys, point: hits[0].point} : null;
  }

  return {
    update, render, pick,
    get loaded() { return state.loaded; },
    get dist() { return distCur; },
  };
}
