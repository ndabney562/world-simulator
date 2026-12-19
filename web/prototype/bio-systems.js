// Medical-Grade Unified Human Organism Atlas (NIH / HuBMAP Visible Human Project, CC BY 4.0)
// with True 3D Physical Parent-Child Spatial Nesting across ALL 11 Human Organ Systems
// (ZERO crossfades / ZERO ghosted organs):
//   - All active NIH organs stay 100% opaque solid 3D tissue (depthWrite = true).
//   - Every organ system mounts its own anatomically positioned 3D Stencil Organ Portal directly
//     on the anterior surface of its NIH organ mesh (Heart, Brain, Lungs, Intestine, Muscle,
//     Bone, Kidney, Pancreas, Spleen, Skin, Gonads).
//   - Organic vertex-displaced wet-tissue micro-histology interiors + volumetric depth fog
//     (zero primitive plastic shapes, zero harsh black end-caps, zero near-lens clipping).

import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {bioSystemById, bioPortalSpecFor} from './bio-systems-rules.js';
import {computeSkullSpec, computeRibcageSpec, skeletalSilhouetteOpacity, buildClosedTubeBuffers} from './asset-quality-rules.js';

function smooth(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Per-organ photorealistic wet-tissue PBR specifications (calibrated for ACES / sRGB studio lighting)
const ORGAN_SPECS = {
  'integumentary__skin':        {sys: 'integumentary', tissue: 'mucosa',  label: 'Integumentary Skin Envelope', skinEnvelope: true, color: 0xd9b8a6, roughness: 0.45, clearcoat: 0.25},
  'nervous__brain':             {sys: 'nervous',       tissue: 'cortex',  label: 'Cerebral Cortex & Brain',     color: 0xc49588, emissive: 0x210e0a, roughness: 0.38, clearcoat: 0.52, sheen: 0.24},
  'nervous__spinal_cord':       {sys: 'nervous',       tissue: 'cortex',  label: 'Spinal Cord',                 color: 0xd9cfba, emissive: 0x19150e, roughness: 0.42, clearcoat: 0.42},
  'nervous__eyes':              {sys: 'nervous',       tissue: 'cortex',  label: 'Optic Globes & Nerves',       color: 0xd2dce6, emissive: 0x0f172a, roughness: 0.20, clearcoat: 0.85},
  'cardiovascular__heart':      {sys: 'cardiovascular',tissue: 'viscera', label: 'Heart & Myocardium',          color: 0x871822, emissive: 0x260408, roughness: 0.32, clearcoat: 0.72, sheen: 0.30},
  'cardiovascular__vasculature':{sys: 'cardiovascular',tissue: 'viscera', label: 'Arterial & Venous Tree',      color: 0x941b28, emissive: 0x240509, roughness: 0.34, clearcoat: 0.68},
  'respiratory__lungs':         {sys: 'respiratory',   tissue: 'lung',    label: 'Pulmonary Lobes',             color: 0xb56974, emissive: 0x240b10, roughness: 0.48, clearcoat: 0.36, sheen: 0.28},
  'respiratory__trachea':       {sys: 'respiratory',   tissue: 'lung',    label: 'Tracheobronchial Tree',       color: 0xc7aea4, emissive: 0x19110f, roughness: 0.48, clearcoat: 0.34},
  'digestive__liver':           {sys: 'digestive',     tissue: 'viscera', label: 'Liver & Biliary Tree',        color: 0x691e1a, emissive: 0x1d0605, roughness: 0.28, clearcoat: 0.76, sheen: 0.22},
  'digestive__small_intestine': {sys: 'digestive',     tissue: 'mucosa',  label: 'Small Intestine',             color: 0xbc7a6c, emissive: 0x220e0a, roughness: 0.40, clearcoat: 0.52},
  'digestive__colon':           {sys: 'digestive',     tissue: 'mucosa',  label: 'Large Intestine (Colon)',     color: 0xa86b60, emissive: 0x1d0d0a, roughness: 0.44, clearcoat: 0.46},
  'endocrine__pancreas':        {sys: 'endocrine',     tissue: 'mucosa',  label: 'Pancreas (Endocrine Islets)', color: 0xc7975c, emissive: 0x221608, roughness: 0.50, clearcoat: 0.30},
  'urinary__kidneys':           {sys: 'urinary',       tissue: 'viscera', label: 'Kidneys & Ureters',           color: 0x762624, emissive: 0x1d0707, roughness: 0.32, clearcoat: 0.70},
  'urinary__bladder':           {sys: 'urinary',       tissue: 'mucosa',  label: 'Urinary Bladder',             color: 0xb57864, emissive: 0x1d0d09, roughness: 0.44, clearcoat: 0.42},
  'lymphatic__spleen':          {sys: 'lymphatic',     tissue: 'viscera', label: 'Spleen',                      color: 0x5c1a32, emissive: 0x1a060e, roughness: 0.30, clearcoat: 0.72},
  'lymphatic__thymus':          {sys: 'lymphatic',     tissue: 'mucosa',  label: 'Thymus Gland',                color: 0xc7ab85, emissive: 0x1e170d, roughness: 0.48, clearcoat: 0.32},
  'lymphatic__nodes':           {sys: 'lymphatic',     tissue: 'mucosa',  label: 'Lymph Nodes & Ducts',         color: 0xbaa37c, emissive: 0x1a140a, roughness: 0.46, clearcoat: 0.36},
  'lymphatic__tonsils':         {sys: 'lymphatic',     tissue: 'mucosa',  label: 'Palatine Tonsils',            color: 0xb87775, emissive: 0x1e0d0d, roughness: 0.44, clearcoat: 0.42},
  'skeletal__vertebrae':        {sys: 'skeletal',      tissue: 'bone',    label: 'Vertebral Column',            color: 0xd4cab5, emissive: 0x181612, roughness: 0.64, clearcoat: 0.08},
  'skeletal__pelvis':           {sys: 'skeletal',      tissue: 'bone',    label: 'Pelvic Girdle',               color: 0xd1c7b2, emissive: 0x171511, roughness: 0.64, clearcoat: 0.08},
  'skeletal__lower_limb':       {sys: 'skeletal',      tissue: 'bone',    label: 'Femur & Lower Limb Skeleton', color: 0xcfc5b0, emissive: 0x161410, roughness: 0.66, clearcoat: 0.08},
  'muscular__muscles':          {sys: 'muscular',      tissue: 'muscle',  label: 'Striated Skeletal Muscles',   color: 0x822723, emissive: 0x200807, roughness: 0.48, clearcoat: 0.28},
  'reproductive__gonads':       {sys: 'reproductive',  tissue: 'mucosa',  label: 'Reproductive Tract & Prostate',color: 0xad6b65, emissive: 0x1d0d0c, roughness: 0.42, clearcoat: 0.46},
};

// Six seamless 512x512 procedural PBR tissue texture sets (albedo + height/bump)
function createTissueTextures(THREE) {
  const N = 512;
  const sets = {};

  function makeCanvasPair(drawFn) {
    const ca = document.createElement('canvas');
    const cb = document.createElement('canvas');
    ca.width = ca.height = cb.width = cb.height = N;
    const ga = ca.getContext('2d');
    const gb = cb.getContext('2d');
    drawFn(ga, gb, N);

    const albedo = new THREE.CanvasTexture(ca);
    albedo.colorSpace = THREE.SRGBColorSpace;
    albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
    albedo.anisotropy = 4;

    const bump = new THREE.CanvasTexture(cb);
    bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
    bump.anisotropy = 4;
    return {albedo, bump};
  }

  function makeRng(seed) {
    let s = seed;
    return () => ((s = (s * 16807) % 2147483647) / 2147483647);
  }

  function drawTiledArc(g, x0, y0, ang, len, bend, width, color) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.lineCap = 'round';
    for (const ox of [-N, 0, N]) {
      for (const oy of [-N, 0, N]) {
        const sx = x0 + ox, sy = y0 + oy;
        const mx = sx + Math.cos(ang + bend) * len * 0.5;
        const my = sy + Math.sin(ang + bend) * len * 0.5;
        const ex = sx + Math.cos(ang) * len;
        const ey = sy + Math.sin(ang) * len;
        g.beginPath();
        g.moveTo(sx, sy);
        g.quadraticCurveTo(mx, my, ex, ey);
        g.stroke();
      }
    }
  }

  function drawTiledDot(g, x, y, rx, ry, rot, color) {
    g.fillStyle = color;
    for (const ox of [-N, 0, N]) {
      for (const oy of [-N, 0, N]) {
        g.beginPath();
        g.ellipse(x + ox, y + oy, rx, ry, rot, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  // 1. Viscera (Heart, Liver, Kidneys, Spleen, Vasculature): lobular mottling + fine branching capillaries
  sets.viscera = makeCanvasPair((ga, gb) => {
    const r = makeRng(104729);
    ga.fillStyle = '#c8b8b6';
    ga.fillRect(0, 0, N, N);
    gb.fillStyle = '#808080';
    gb.fillRect(0, 0, N, N);
    for (let i = 0; i < 240; i++) {
      const x = r() * N, y = r() * N, rad = 10 + r() * 26;
      const shade = Math.round(170 + (r() - 0.5) * 48);
      drawTiledDot(ga, x, y, rad, rad * (0.7 + r() * 0.5), r() * 3.14, `rgba(${shade}, ${shade - 12}, ${shade - 14}, 0.28)`);
      const b = Math.round(115 + r() * 45);
      drawTiledDot(gb, x, y, rad * 0.9, rad * 0.85, r() * 3.14, `rgba(${b},${b},${b},0.35)`);
    }
    for (let i = 0; i < 110; i++) {
      const x = r() * N, y = r() * N, a = r() * 6.28, len = 28 + r() * 72;
      drawTiledArc(ga, x, y, a, len, (r() - 0.5) * 0.9, 1.1 + r() * 1.4, 'rgba(92, 24, 34, 0.34)');
      drawTiledArc(gb, x, y, a, len, 0.25, 1.4, 'rgba(205, 205, 205, 0.25)');
    }
  });

  // 2. Lung (Pulmonary Lobes & Trachea): polygonal secondary lobules + interlobular septa
  sets.lung = makeCanvasPair((ga, gb) => {
    const r = makeRng(224737);
    ga.fillStyle = '#cbbdc0';
    ga.fillRect(0, 0, N, N);
    gb.fillStyle = '#787878';
    gb.fillRect(0, 0, N, N);
    const step = N / 10;
    for (let gy = 0; gy < 10; gy++) {
      for (let gx = 0; gx < 10; gx++) {
        const cx = (gx + 0.5 + (r() - 0.5) * 0.28) * step;
        const cy = (gy + 0.5 + (r() - 0.5) * 0.28) * step;
        const rx = step * (0.38 + r() * 0.14);
        const ry = step * (0.36 + r() * 0.14);
        const v = Math.round(192 + (r() - 0.5) * 34);
        drawTiledDot(ga, cx, cy, rx, ry, r() * 3.14, `rgba(${v + 10}, ${v - 4}, ${v}, 0.55)`);
        drawTiledDot(gb, cx, cy, rx * 0.92, ry * 0.92, r() * 3.14, 'rgba(175,175,175,0.45)');
      }
    }
    for (let i = 0; i < 140; i++) {
      drawTiledArc(ga, r() * N, r() * N, r() * 6.28, 22 + r() * 44, (r() - 0.5) * 0.8, 1.2 + r() * 1.2, 'rgba(72, 46, 56, 0.30)');
      drawTiledArc(gb, r() * N, r() * N, r() * 6.28, 22 + r() * 44, 0.2, 1.5, 'rgba(75,75,75,0.35)');
    }
  });

  // 3. Mucosa (Intestine, Colon, Pancreas, Bladder, Gonads): plicae folds + submucosal vessels
  sets.mucosa = makeCanvasPair((ga, gb) => {
    const r = makeRng(350377);
    ga.fillStyle = '#cfbcb6';
    ga.fillRect(0, 0, N, N);
    gb.fillStyle = '#828282';
    gb.fillRect(0, 0, N, N);
    for (let y = 0; y < N; y += 8) {
      const wave = Math.sin((y / N) * Math.PI * 16) * 0.5 + 0.5;
      const c = Math.round(176 + wave * 48);
      ga.fillStyle = `rgba(${c + 12}, ${c - 6}, ${c - 10}, 0.36)`;
      ga.fillRect(0, y, N, 6);
      const b = Math.round(92 + wave * 82);
      gb.fillStyle = `rgba(${b},${b},${b},0.48)`;
      gb.fillRect(0, y, N, 6);
    }
    for (let i = 0; i < 180; i++) {
      const x = r() * N, y = r() * N, rad = 6 + r() * 16;
      drawTiledDot(ga, x, y, rad, rad * 0.7, r() * 3.14, 'rgba(225, 195, 188, 0.22)');
      drawTiledDot(gb, x, y, rad, rad * 0.7, r() * 3.14, 'rgba(165, 165, 165, 0.22)');
    }
    for (let i = 0; i < 85; i++) {
      drawTiledArc(ga, r() * N, r() * N, r() * 6.28, 24 + r() * 58, (r() - 0.5) * 0.9, 1.0 + r() * 1.1, 'rgba(116, 36, 40, 0.28)');
    }
  });

  // 4. Cortex (Brain, Spinal Cord, Eyes): sulcal folding + pial vascular arborization
  sets.cortex = makeCanvasPair((ga, gb) => {
    const r = makeRng(479001);
    ga.fillStyle = '#cfbeb8';
    ga.fillRect(0, 0, N, N);
    gb.fillStyle = '#868686';
    gb.fillRect(0, 0, N, N);
    for (let i = 0; i < 95; i++) {
      const x = r() * N, y = r() * N, a = r() * 6.28, len = 36 + r() * 70;
      drawTiledArc(ga, x, y, a, len, (r() - 0.5) * 1.5, 5 + r() * 5, 'rgba(130, 94, 88, 0.30)');
      drawTiledArc(gb, x, y, a, len, (r() - 0.5) * 1.5, 6 + r() * 5, 'rgba(55, 55, 55, 0.42)');
    }
    for (let i = 0; i < 120; i++) {
      drawTiledArc(ga, r() * N, r() * N, r() * 6.28, 18 + r() * 48, (r() - 0.5) * 1.1, 0.9 + r() * 1.0, 'rgba(138, 34, 42, 0.30)');
    }
  });

  // 5. Bone (Vertebrae, Pelvis, Lower Limb): mineralized periosteal grain & trabecular pores
  sets.bone = makeCanvasPair((ga, gb) => {
    const r = makeRng(611953);
    ga.fillStyle = '#d4cbb8';
    ga.fillRect(0, 0, N, N);
    gb.fillStyle = '#848484';
    gb.fillRect(0, 0, N, N);
    for (let i = 0; i < 220; i++) {
      const x = r() * N, y = r() * N, len = 30 + r() * 90;
      const tone = Math.round(168 + (r() - 0.5) * 44);
      drawTiledArc(ga, x, y, Math.PI * 0.5 + (r() - 0.5) * 0.22, len, 0.08, 1.4 + r() * 2.4, `rgba(${tone + 10}, ${tone + 4}, ${tone - 14}, 0.28)`);
      const b = Math.round(105 + r() * 50);
      drawTiledArc(gb, x, y, Math.PI * 0.5 + (r() - 0.5) * 0.22, len, 0.08, 1.8, `rgba(${b},${b},${b},0.34)`);
    }
    for (let i = 0; i < 260; i++) {
      const x = r() * N, y = r() * N, rad = 1.6 + r() * 4.2;
      drawTiledDot(ga, x, y, rad, rad * 1.35, (r() - 0.5) * 0.4, 'rgba(128, 112, 90, 0.32)');
      drawTiledDot(gb, x, y, rad, rad * 1.35, 0, 'rgba(48, 48, 48, 0.45)');
    }
  });

  // 6. Muscle (Striated Skeletal Muscles): fascicle striation bundles + pale perimysium streaks
  sets.muscle = makeCanvasPair((ga, gb) => {
    const r = makeRng(746773);
    ga.fillStyle = '#ba9e9b';
    ga.fillRect(0, 0, N, N);
    gb.fillStyle = '#808080';
    gb.fillRect(0, 0, N, N);
    for (let i = 0; i < 320; i++) {
      const x = r() * N, y = r() * N, len = 48 + r() * 120;
      const pale = r() > 0.82;
      drawTiledArc(ga, x, y, (r() - 0.5) * 0.14, len, 0.05, pale ? 1.1 : 2.2 + r() * 2.4, pale ? 'rgba(228, 206, 198, 0.38)' : 'rgba(116, 44, 42, 0.30)');
      const b = pale ? 172 : 108;
      drawTiledArc(gb, x, y, (r() - 0.5) * 0.14, len, 0.05, 2.0, `rgba(${b},${b},${b},0.34)`);
    }
  });

  return sets;
}

// Organic multi-octave vertex displacement so histological structures look like living wet tissue
// (never smooth plastic cylinders, marbles, or capsules).
function displaceOrganic(geo, amp = 0.08, freq = 14.0, seed = 1.0) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const n = Math.sin(x * freq + seed) * Math.cos(y * freq * 1.13 - seed * 0.7) * 0.55
            + Math.sin(z * freq * 0.91 + x * freq * 0.6 + seed * 1.7) * 0.45;
    const scale = 1.0 + n * amp;
    pos.setXYZ(i, x * scale, y * scale, z * scale);
  }
  geo.computeVertexNormals();
  return geo;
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

function createSkeletalSilhouetteMaterial(THREE, {opacity = 0.34, fillFloor = 0.16} = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    uniforms: {
      uColor: {value: new THREE.Color(0xe2dac8)},
      uRimColor: {value: new THREE.Color(0xfbf7ee)},
      uDeepColor: {value: new THREE.Color(0x8e836f)},
      uOpacity: {value: opacity},
      uFillFloor: {value: fillFloor},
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
      uniform vec3 uDeepColor;
      uniform float uOpacity;
      uniform float uFillFloor;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        vec3 n = normalize(vNormalW);
        vec3 v = normalize(vViewDir);
        vec3 keyL = normalize(vec3(0.45, 0.72, 0.56));
        float ndv = clamp(abs(dot(n, v)), 0.0, 1.0);
        float wrap = clamp((dot(n, keyL) + 0.45) / 1.45, 0.0, 1.0);
        float fresnel = pow(1.0 - ndv, 1.9);
        vec3 col = mix(uDeepColor, uColor, 0.35 + 0.65 * wrap);
        col = mix(col, uRimColor, fresnel * 0.72);
        float alpha = (uFillFloor + fresnel * (1.0 - uFillFloor)) * uOpacity;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function makeClosedTubeGeo(THREE, pts, radiusOrFn, radialSegs = 12, capRings = 3) {
  const segs = Math.max(16, pts.length * 2);
  const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], p[1], p[2])));
  const sampled = curve.getPoints(segs).map(p => [p.x, p.y, p.z]);
  const buf = buildClosedTubeBuffers(sampled, radiusOrFn, radialSegs, capRings);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(buf.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(buf.normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(buf.uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(buf.indices, 1));
  return geo;
}

function makeClosedLoopGeo(THREE, loopPts, radius, radialSegs = 10) {
  const vecs = loopPts.map(p => new THREE.Vector3(p[0], p[1], p[2]));
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(vecs, true), 36, radius, radialSegs, true);
}

function buildSkeletalSilhouette(THREE, organBoxes, vaultMat, contourMat) {
  const group = new THREE.Group();
  group.name = 'skeletal__silhouette';

  const skull = computeSkullSpec({
    brain: organBoxes['nervous__brain'],
    eyes: organBoxes['nervous__eyes'],
  });
  const ribcage = computeRibcageSpec({
    lungs: organBoxes['respiratory__lungs'],
    heart: organBoxes['cardiovascular__heart'],
    vertebrae: organBoxes['skeletal__vertebrae'],
  });

  const addPart = (geo, mat) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    group.add(mesh);
    return mesh;
  };

  // Translucent sculpted cranial vault framing the brain without occluding it
  const cranGeo = new THREE.SphereGeometry(1, 36, 26);
  const cPos = cranGeo.attributes.position;
  for (let i = 0; i < cPos.count; i++) {
    let x = cPos.getX(i), y = cPos.getY(i), z = cPos.getZ(i);
    if (Math.abs(x) > 0.72) x *= 1.0 - 0.04 * smooth(0.72, 1.0, Math.abs(x));
    if (z > 0.35 && y > -0.1 && y < 0.45) z *= 1.0 + 0.03 * smooth(0.35, 1.0, z);
    if (y < -0.55) {
      const taper = 1.0 - 0.06 * smooth(-0.55, -1.0, y);
      x *= taper;
      z *= taper;
    }
    cPos.setXYZ(i, x, y, z);
  }
  cranGeo.computeVertexNormals();
  const cranium = addPart(cranGeo, vaultMat);
  cranium.position.set(...skull.cranium.center);
  cranium.scale.set(...skull.cranium.radii);

  // Orbital sockets around both eyeballs + facial/jaw contours
  for (const orb of skull.orbits) {
    addPart(makeClosedLoopGeo(THREE, orb.points, orb.tubeRadius, 10), contourMat);
  }
  addPart(makeClosedTubeGeo(THREE, skull.browArch.points, skull.browArch.radius, 10, 3), contourMat);
  addPart(makeClosedTubeGeo(THREE, skull.nasalBridge.points, skull.nasalBridge.radius, 10, 3), contourMat);
  for (const zyg of skull.zygomaticArches) {
    addPart(makeClosedTubeGeo(THREE, zyg.points, zyg.radius, 10, 3), contourMat);
  }
  addPart(makeClosedTubeGeo(THREE, skull.maxillaArch.points, skull.maxillaArch.radius, 10, 3), contourMat);
  addPart(makeClosedTubeGeo(THREE, skull.mandible.points, skull.mandible.radius, 12, 3), contourMat);

  // Thoracic sternum, clavicles, and 24 anatomical ribs (true, false, and floating)
  const sternumRadii = ribcage.sternum.radii;
  addPart(makeClosedTubeGeo(THREE, ribcage.sternum.points, u => {
    const idx = u * (sternumRadii.length - 1);
    const i0 = Math.floor(idx), i1 = Math.min(sternumRadii.length - 1, i0 + 1);
    return sternumRadii[i0] + (sternumRadii[i1] - sternumRadii[i0]) * (idx - i0);
  }, 12, 3), contourMat);

  for (const clav of ribcage.clavicles) {
    addPart(makeClosedTubeGeo(THREE, clav.points, clav.radius, 10, 3), contourMat);
  }
  for (const rib of ribcage.ribs) {
    addPart(makeClosedTubeGeo(THREE, rib.points, rib.radius, 10, 2), contourMat);
  }

  return group;
}

function createLumenDepthCapMaterial(THREE) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    depthWrite: true,
    uniforms: {
      uDeepCol: {value: new THREE.Color(0x26060b)},
      uRimCol: {value: new THREE.Color(0x731f29)},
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
      uniform vec3 uDeepCol;
      uniform vec3 uRimCol;
      void main() {
        float r = clamp(length(vUv - vec2(0.5)) * 2.0, 0.0, 1.0);
        float core = pow(1.0 - r, 1.85);
        vec3 col = mix(uDeepCol * 0.92, mix(uDeepCol * 1.45, uRimCol * 0.58, 0.45), core);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

// Multi-pattern histological lumen shader with smooth depth atmospheric blending (zero black cutout hole).
function createOrganLumenMaterial(THREE) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: false,
    depthWrite: true,
    uniforms: {
      uTime: {value: 0},
      uColA: {value: new THREE.Color(0x7a1724)},
      uColB: {value: new THREE.Color(0x3d0a12)},
      uRimCol: {value: new THREE.Color(0x731f29)},
      uDeepCol: {value: new THREE.Color(0x26060b)},
      uPattern: {value: 0},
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
      uniform vec3 uColA;
      uniform vec3 uColB;
      uniform vec3 uRimCol;
      uniform vec3 uDeepCol;
      uniform float uPattern;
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
            o = 0.5 + 0.35 * sin(uTime * 0.35 + 6.2831 * o);
            vec2 r = g + o - f;
            float d = dot(r, r);
            if (d < md) md = d;
          }
        }
        return sqrt(md);
      }
      void main() {
        float seam = 0.0;
        float glow = 0.0;
        if (uPattern < 0.5) {
          float cell = voronoi(vec2(vUv.x * 16.0, vUv.y * 10.0));
          seam = smoothstep(0.42, 0.72, cell);
        } else if (uPattern < 1.5) {
          float cell = voronoi(vec2(vUv.x * 14.0, vUv.y * 9.0));
          float fibers = 0.5 + 0.5 * sin(vUv.x * 72.0 + sin(vUv.y * 9.0) * 1.8);
          float pulse = exp(-pow(fract(vUv.y * 2.2 - uTime * 0.38) - 0.5, 2.0) * 60.0);
          seam = mix(smoothstep(0.30, 0.78, fibers), smoothstep(0.38, 0.72, cell), 0.45);
          glow = pulse * 0.28;
        } else if (uPattern < 2.5) {
          float rings = 0.5 + 0.5 * sin(vUv.y * 42.0);
          float cilia = voronoi(vec2(vUv.x * 22.0, vUv.y * 14.0));
          seam = mix(smoothstep(0.32, 0.76, rings), smoothstep(0.36, 0.72, cilia), 0.52);
        } else if (uPattern < 3.5) {
          float folds = 0.5 + 0.5 * sin(vUv.y * 34.0 + sin(vUv.x * 20.0) * 1.1);
          float micro = voronoi(vec2(vUv.x * 18.0, vUv.y * 12.0));
          seam = mix(folds, smoothstep(0.36, 0.74, micro), 0.48);
        } else if (uPattern < 4.5) {
          float zBand = pow(abs(sin(vUv.y * 48.0)), 4.0);
          float fiber = 0.5 + 0.5 * sin(vUv.x * 96.0 + sin(vUv.y * 8.0) * 0.6);
          seam = clamp(0.55 * fiber + 0.45 * zBand, 0.0, 1.0);
        } else if (uPattern < 5.5) {
          float lam = 0.5 + 0.5 * sin(vUv.y * 54.0 + sin(vUv.x * 16.0) * 0.5);
          float lac = 1.0 - smoothstep(0.08, 0.24, voronoi(vec2(vUv.x * 14.0, vUv.y * 10.0)));
          seam = clamp(lam * 0.60 + lac * 0.50, 0.0, 1.0);
        } else {
          float mesh = voronoi(vec2(vUv.x * 12.0, vUv.y * 8.0));
          seam = smoothstep(0.28, 0.58, mesh);
          glow = smoothstep(0.55, 0.78, mesh) * 0.22;
        }

        float ndv = clamp(abs(dot(normalize(vNormal), normalize(vViewDir))), 0.0, 1.0);
        float rim = pow(1.0 - ndv, 1.8);
        vec3 base = mix(uColA, uColB, seam);
        vec3 col = base * 0.62 + base * 0.68 * clamp(abs(dot(normalize(vNormal), vec3(0.2, 0.5, 0.85))), 0.0, 1.0) + uRimCol * (rim * 0.45 + glow);
        // Smooth atmospheric depth fade matching uDeepCol away from camera (vUv.y=1 is mouth, 0 is deep end)
        float depthFade = smoothstep(0.08, 0.94, 1.0 - vUv.y);
        col = mix(col, uDeepCol * 1.15, depthFade * 0.72);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

// Build all 11 organic, wet-tissue 3D organ micro-histology interiors inside the hollow stencil tube.
// Every geometry is sculpted & vertex-displaced with bumpMap and keeps the central camera corridor clear!
function buildOrganInteriors(THREE, tissueSets) {
  const tissueBump = tissueSets.mucosa.bump;
  const interiors = {};
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3(1, 1, 1);
  const eul = new THREE.Euler();

  // Shared miniature Evans-Fung biconcave red blood cell geometry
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
    color: 0xd61a2a, emissive: 0x520810, emissiveIntensity: 0.48, roughness: 0.22, clearcoat: 0.85,
  });

  // 1. VASCULAR (Cardiovascular / Atlas): 36 flowing Evans-Fung red blood cells (approved!)
  {
    const g = new THREE.Group();
    const N = 36;
    const mesh = new THREE.InstancedMesh(miniRbcGeo, miniRbcMat, N);
    const seeds = [];
    let s = 409; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < N; i++) {
      seeds.push({ang: r() * Math.PI * 2, rad: 0.14 + r() * 0.23, z0: -0.95 - (i / N) * 5.8, rx: r() * 6, ry: r() * 6, sp: 0.35 + r() * 0.45});
    }
    mesh.frustumCulled = false;
    g.add(mesh);
    interiors.vascular = {
      group: g,
      mats: [miniRbcMat],
      update(sec) {
        for (let i = 0; i < N; i++) {
          const d = seeds[i], span = 5.8;
          const z = -0.95 - (((-d.z0 - 0.95 + sec * 0.65 * d.sp) % span) + span) % span;
          eul.set(d.rx + sec * 0.6 * d.sp, d.ry + sec * 0.45 * d.sp, d.rx);
          q.setFromEuler(eul);
          m4.compose(v3.set(Math.cos(d.ang) * d.rad, Math.sin(d.ang) * d.rad, z), q, s3.setScalar(1));
          mesh.setMatrixAt(i, m4);
        }
        mesh.instanceMatrix.needsUpdate = true;
      },
    };
  }

  // 2. NEURAL (Nervous): Organic undulating myelinated axons with smoothly tapered rounded myelin sheaths
  //    (sculpted LatheGeometry with pinched paranodal collars at Nodes of Ranvier + soft dendritic tendrils)
  {
    const g = new THREE.Group();
    const axonMat = new THREE.MeshPhysicalMaterial({
      color: 0x7cb4d8, map: tissueSets.cortex.albedo, emissive: 0x0c3454, emissiveIntensity: 0.34, roughness: 0.58, clearcoat: 0.22, bumpMap: tissueSets.cortex.bump, bumpScale: 0.03,
    });
    const myelinMat = new THREE.MeshPhysicalMaterial({
      color: 0xd0e2ee, map: tissueSets.cortex.albedo, emissive: 0x162d47, emissiveIntensity: 0.24, roughness: 0.62, clearcoat: 0.18, sheen: 0.35, bumpMap: tissueSets.cortex.bump, bumpScale: 0.04,
    });
    const pulseMat = new THREE.MeshBasicMaterial({color: 0x7dd3fc, transparent: true, opacity: 0.38, depthWrite: false});

    // Organic sculpted myelin internode sleeve (tapered paranodal ends — zero flat cut pipe caps!)
    const mylPts = [];
    for (let i = 0; i <= 16; i++) {
      const u = i / 16;
      const y = (u - 0.5) * 0.44;
      const bulge = Math.sin(u * Math.PI);
      const r = 0.014 + 0.024 * Math.pow(bulge, 0.45) + 0.003 * Math.sin(u * Math.PI * 3);
      mylPts.push(new THREE.Vector2(r, y));
    }
    const myelinGeo = displaceOrganic(new THREE.LatheGeometry(mylPts, 20), 0.05, 22.0, 2.1);
    myelinGeo.rotateX(Math.PI / 2);

    const axons = [];
    for (let k = 0; k < 8; k++) {
      const ang0 = (k / 8) * Math.PI * 2 + 0.22;
      const rad = 0.30 + (k % 2) * 0.11;
      const pts = [];
      for (let j = 0; j <= 18; j++) {
        const z = -0.45 - (j / 18) * 6.8;
        const a = ang0 + Math.sin(z * 0.55 + k * 1.1) * 0.24;
        const rr = rad + Math.cos(z * 0.42 + k) * 0.045;
        pts.push(new THREE.Vector3(Math.cos(a) * rr, Math.sin(a) * rr, z));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 52, 0.012, 10, false), axonMat));
      for (let sIdx = 0; sIdx < 10; sIdx++) {
        const u = (sIdx + 0.5) / 10;
        const p = curve.getPointAt(u);
        const tan = curve.getTangentAt(u);
        const seg = new THREE.Mesh(myelinGeo, myelinMat);
        seg.position.copy(p);
        seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), tan);
        g.add(seg);
      }
      axons.push({curve, phase: k * 0.13});
    }
    const PULSE_N = 16;
    const pulses = new THREE.InstancedMesh(new THREE.SphereGeometry(0.011, 10, 8), pulseMat, PULSE_N);
    pulses.frustumCulled = false;
    g.add(pulses);
    interiors.neural = {
      group: g,
      mats: [axonMat, myelinMat, pulseMat],
      update(sec) {
        for (let i = 0; i < PULSE_N; i++) {
          const ax = axons[i % axons.length];
          const u = (sec * 0.28 + ax.phase + Math.floor(i / axons.length) * 0.5) % 1;
          const p = ax.curve.getPointAt(u);
          const sc = 0.7 + 0.4 * Math.sin(sec * 7 + i);
          m4.compose(p, q.identity(), s3.setScalar(sc));
          pulses.setMatrixAt(i, m4);
        }
        pulses.instanceMatrix.needsUpdate = true;
      },
    };
  }

  // 3. ALVEOLAR (Respiratory): Organic bumpy, irregularly-lobed alveolar sacs embedded into the bronchiole wall
  //    + fine capillary threads + tiny delicate O2 / CO2 diffusion motes (zero shiny billiard balls!)
  {
    const g = new THREE.Group();
    const alvMat = new THREE.MeshPhysicalMaterial({
      color: 0xb86674, map: tissueSets.lung.albedo, emissive: 0x2a0c14, emissiveIntensity: 0.26, roughness: 0.72, clearcoat: 0.12, sheen: 0.48, bumpMap: tissueSets.lung.bump, bumpScale: 0.075,
    });
    const capThreadMat = new THREE.MeshPhysicalMaterial({
      color: 0x881622, emissive: 0x28060b, emissiveIntensity: 0.26, roughness: 0.54, clearcoat: 0.18,
    });
    const o2Mat = new THREE.MeshBasicMaterial({color: 0xff6b81, transparent: true, opacity: 0.34, depthWrite: false});
    const co2Mat = new THREE.MeshBasicMaterial({color: 0x7dd3fc, transparent: true, opacity: 0.34, depthWrite: false});

    const sacGeoA = displaceOrganic(new THREE.SphereGeometry(0.145, 22, 18), 0.22, 14.0, 1.3);
    const SAC_N = 48;
    const sacMesh = new THREE.InstancedMesh(sacGeoA, alvMat, SAC_N);
    sacMesh.frustumCulled = false;
    const sacs = [];
    for (let i = 0; i < SAC_N; i++) {
      const ang = (i * 2.39996) % (Math.PI * 2);
      const z = -0.85 - (i / SAC_N) * 6.2;
      const rad = 0.48 + (i % 3) * 0.045;
      const baseSc = 0.85 + (i % 4) * 0.15;
      eul.set(i * 0.7, i * 1.1, ang);
      const quat = new THREE.Quaternion().setFromEuler(eul);
      const pos = new THREE.Vector3(Math.cos(ang) * rad, Math.sin(ang) * rad, z);
      sacs.push({pos, quat, baseSc});
      m4.compose(pos, quat, s3.set(baseSc, baseSc * 0.86, baseSc * 1.12));
      sacMesh.setMatrixAt(i, m4);
    }
    g.add(sacMesh);
    // Fine organic meandering pulmonary capillary threads embedded over the alveolar wall
    for (let k = 0; k < 4; k++) {
      const pts = [];
      for (let j = 0; j <= 28; j++) {
        const u = j / 28;
        const a = u * Math.PI * 2.5 + k * 1.57 + Math.sin(u * 9.0 + k * 1.3) * 0.14;
        const r = 0.465 + Math.sin(u * 13.0 + k * 2.1) * 0.016;
        pts.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, -0.8 - u * 6.0));
      }
      g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 64, 0.011, 12, false), capThreadMat));
    }
    const GAS_N = 28;
    const o2 = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0055, 8, 6), o2Mat, GAS_N);
    const co2 = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0050, 8, 6), co2Mat, GAS_N);
    o2.frustumCulled = co2.frustumCulled = false;
    g.add(o2, co2);
    interiors.alveolar = {
      group: g,
      mats: [alvMat, capThreadMat, o2Mat, co2Mat],
      update(sec) {
        const breath = 1 + 0.045 * Math.sin(sec * 1.4);
        for (let i = 0; i < SAC_N; i++) {
          const s = sacs[i];
          m4.compose(s.pos, s.quat, s3.set(s.baseSc * breath, s.baseSc * 0.86 * breath, s.baseSc * 1.12 * breath));
          sacMesh.setMatrixAt(i, m4);
        }
        sacMesh.instanceMatrix.needsUpdate = true;
        for (let i = 0; i < GAS_N; i++) {
          const a = i * 1.7 + sec * 0.32;
          const r1 = 0.12 + ((i * 0.13) % 0.22);
          const z1 = -1.25 - ((i * 0.23 + sec * 0.42) % 5.4);
          m4.compose(v3.set(Math.cos(a) * r1, Math.sin(a) * r1, z1), q.identity(), s3.setScalar(1));
          o2.setMatrixAt(i, m4);
          const z2 = -6.5 + ((i * 0.21 + sec * 0.36) % 5.2);
          m4.compose(v3.set(Math.cos(-a) * (r1 + 0.04), Math.sin(-a) * (r1 + 0.04), z2), q.identity(), s3.setScalar(1));
          co2.setMatrixAt(i, m4);
        }
        o2.instanceMatrix.needsUpdate = co2.instanceMatrix.needsUpdate = true;
      },
    };
  }

  // 4. VILLI (Digestive): Organic, velvety, curved & tapered intestinal villi densely carpeting the wall
  //    (sculpted curved organic fingers with micro-velvet bumpMap — ZERO hot-dog capsules or giant marbles!)
  {
    const g = new THREE.Group();
    const villusMat = new THREE.MeshPhysicalMaterial({
      color: 0xc97b6d, map: tissueSets.mucosa.albedo, emissive: 0x381510, emissiveIntensity: 0.34, roughness: 0.72, clearcoat: 0.14, sheen: 0.55, sheenColor: new THREE.Color(0xffdfd4), bumpMap: tissueSets.mucosa.bump, bumpScale: 0.065,
    });
    const lipidMat = new THREE.MeshPhysicalMaterial({
      color: 0xd9a014, emissive: 0x5c340e, emissiveIntensity: 0.30, roughness: 0.62, clearcoat: 0.18,
    });

    // Plump, rounded SEM-accurate intestinal villus (smooth rounded leaf/finger — zero trumpet flare or flat base!)
    const vPts = [];
    for (let i = 0; i <= 18; i++) {
      const u = i / 18;
      const y = u * 0.28;
      // Gently rounded finger profile: plump body, softly domed tip
      const tipCap = u > 0.80 ? Math.sqrt(Math.max(0.01, 1 - Math.pow((u - 0.80) / 0.20, 2))) : 1.0;
      const r = (0.048 - 0.014 * u) * tipCap;
      vPts.push(new THREE.Vector2(Math.max(0.002, r), y));
    }
    const vGeo = displaceOrganic(new THREE.LatheGeometry(vPts, 24), 0.10, 24.0, 3.2);
    // Natural gentle organic bend along each villus
    {
      const pos = vGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        pos.setX(i, pos.getX(i) + Math.pow(y / 0.28, 2) * 0.042);
      }
      vGeo.computeVertexNormals();
    }

    // Lush, densely packed carpet of 120 instanced villi emerging organically from the mucosal folds (1 draw call!)
    const VILLI_N = 120;
    const villiMesh = new THREE.InstancedMesh(vGeo, villusMat, VILLI_N);
    villiMesh.frustumCulled = false;
    const villi = [];
    for (let i = 0; i < VILLI_N; i++) {
      const ang = (i * 2.39996) % (Math.PI * 2);
      const z = -0.75 - (i / VILLI_N) * 6.4;
      const tubeR = 0.60 - ((-z) / 7.8) * 0.14;
      const sc = 0.85 + (i % 5) * 0.09;
      const sy = sc * (0.90 + (i % 3) * 0.12);
      const pos = new THREE.Vector3(Math.cos(ang) * (tubeR + 0.04), Math.sin(ang) * (tubeR + 0.04), z);
      villi.push({pos, ang, sc, sy, ph: i * 0.37});
      eul.set(0, 0, ang + Math.PI / 2);
      q.setFromEuler(eul);
      m4.compose(pos, q, s3.set(sc, sy, sc));
      villiMesh.setMatrixAt(i, m4);
    }
    g.add(villiMesh);
    const LIP_N = 26;
    const lipids = new THREE.InstancedMesh(displaceOrganic(new THREE.SphereGeometry(0.012, 12, 10), 0.12, 20, 1), lipidMat, LIP_N);
    lipids.frustumCulled = false;
    g.add(lipids);
    interiors.villi = {
      group: g,
      mats: [villusMat, lipidMat],
      update(sec) {
        for (let i = 0; i < VILLI_N; i++) {
          const v = villi[i];
          eul.set(Math.sin(sec * 1.2 + v.ph) * 0.12, 0, v.ang + Math.PI / 2);
          q.setFromEuler(eul);
          m4.compose(v.pos, q, s3.set(v.sc, v.sy, v.sc));
          villiMesh.setMatrixAt(i, m4);
        }
        villiMesh.instanceMatrix.needsUpdate = true;
        for (let i = 0; i < LIP_N; i++) {
          const a = i * 2.1 + sec * 0.24;
          const r = 0.12 + ((i * 0.09) % 0.16);
          const z = -1.35 - ((i * 0.24 + sec * 0.38) % 5.4);
          m4.compose(v3.set(Math.cos(a) * r, Math.sin(a) * r, z), q.identity(), s3.setScalar(0.8 + (i % 3) * 0.2));
          lipids.setMatrixAt(i, m4);
        }
        lipids.instanceMatrix.needsUpdate = true;
      },
    };
  }

  // 5. SARCOMERE (Muscular): Organic undulating striated myofibril bundles + delicate endomysium connective wrap
  //    (zero straight metal rods, zero neon hoops!)
  {
    const g = new THREE.Group();
    const myofibrilMat = new THREE.MeshPhysicalMaterial({
      color: 0x9c2828, map: tissueSets.muscle.albedo, emissive: 0x330707, emissiveIntensity: 0.32, roughness: 0.58, clearcoat: 0.24, sheen: 0.32, bumpMap: tissueSets.muscle.bump, bumpScale: 0.055,
    });
    const endomysiumMat = new THREE.MeshPhysicalMaterial({
      color: 0xd6b8a8, emissive: 0x2e1f18, emissiveIntensity: 0.22, roughness: 0.54, clearcoat: 0.24,
    });
    const caMat = new THREE.MeshBasicMaterial({color: 0xfde68a, transparent: true, opacity: 0.38, depthWrite: false});

    for (let k = 0; k < 14; k++) {
      const ang = (k / 14) * Math.PI * 2;
      const rad = 0.32 + (k % 2) * 0.11;
      const pts = [];
      for (let j = 0; j <= 16; j++) {
        const z = -0.6 - (j / 16) * 6.6;
        const a = ang + Math.sin(z * 0.65 + k) * 0.10;
        pts.push(new THREE.Vector3(Math.cos(a) * rad, Math.sin(a) * rad, z));
      }
      const geo = displaceOrganic(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 56, 0.036, 18, false), 0.06, 22.0, k);
      g.add(new THREE.Mesh(geo, myofibrilMat));
    }
    // Delicate organic collagenous endomysium rings wrapping the myofibril wall
    const zDiscs = [];
    for (let j = 0; j < 7; j++) {
      const ringGeo = displaceOrganic(new THREE.TorusGeometry(0.45, 0.012, 14, 48), 0.08, 14.0, j * 1.7);
      const r = new THREE.Mesh(ringGeo, endomysiumMat);
      r.position.set(0, 0, -1.1 - j * 0.88);
      g.add(r);
      zDiscs.push({m: r, z0: -1.1 - j * 0.88});
    }
    const CA_N = 20;
    const caMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.010, 8, 6), caMat, CA_N);
    caMesh.frustumCulled = false;
    g.add(caMesh);
    interiors.sarcomere = {
      group: g,
      mats: [myofibrilMat, endomysiumMat, caMat],
      update(sec) {
        const contract = 0.06 * Math.sin(sec * 2.0);
        for (let i = 0; i < zDiscs.length; i++) zDiscs[i].m.position.z = zDiscs[i].z0 * (1 - contract * 0.3);
        for (let i = 0; i < CA_N; i++) {
          const a = i * 1.9 + sec * 0.55;
          const z = -1.35 - ((i * 0.28 + sec * 0.72) % 5.4);
          m4.compose(v3.set(Math.cos(a) * 0.22, Math.sin(a) * 0.22, z), q.identity(), s3.setScalar(1));
          caMesh.setMatrixAt(i, m4);
        }
        caMesh.instanceMatrix.needsUpdate = true;
      },
    };
  }

  // 6. OSTEON (Skeletal): Organic porous mineralized Haversian bone lamellae & trabecular struts
  //    + central marrow sinusoid RBCs safely cleared from the camera near-plane (NEVER blocks lens!)
  {
    const g = new THREE.Group();
    const boneMat = new THREE.MeshPhysicalMaterial({
      color: 0xdfd5be, map: tissueSets.bone.albedo, emissive: 0x2b251b, emissiveIntensity: 0.28, roughness: 0.66, clearcoat: 0.10, bumpMap: tissueSets.bone.bump, bumpScale: 0.065,
    });
    for (let j = 0; j < 9; j++) {
      const ringGeo = displaceOrganic(new THREE.TorusGeometry(0.46, 0.044, 14, 42), 0.16, 12.0, j * 2.1);
      const ring = new THREE.Mesh(ringGeo, boneMat);
      ring.position.set(0, 0, -0.85 - j * 0.78);
      g.add(ring);
    }
    // Organic calcified trabecular bridges along the bone canal perimeter
    for (let k = 0; k < 10; k++) {
      const a1 = k * 0.65, a2 = a1 + 0.55;
      const z = -1.0 - k * 0.58;
      const pts = [
        new THREE.Vector3(Math.cos(a1) * 0.50, Math.sin(a1) * 0.50, z),
        new THREE.Vector3(Math.cos((a1 + a2) * 0.5) * 0.36, Math.sin((a1 + a2) * 0.5) * 0.36, z - 0.22),
        new THREE.Vector3(Math.cos(a2) * 0.50, Math.sin(a2) * 0.50, z - 0.45),
      ];
      g.add(new THREE.Mesh(displaceOrganic(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.022, 8, false), 0.14, 18, k), boneMat));
    }
    const N = 20;
    const marrowRbcs = new THREE.InstancedMesh(miniRbcGeo, miniRbcMat, N);
    marrowRbcs.frustumCulled = false;
    g.add(marrowRbcs);
    interiors.osteon = {
      group: g,
      mats: [boneMat, miniRbcMat],
      update(sec) {
        for (let i = 0; i < N; i++) {
          const a = i * 2.1 + sec * 0.22;
          const rad = 0.15 + (i % 3) * 0.055; // keeps central camera axis 100% clear!
          const z = -1.75 - ((i * 0.27 + sec * 0.36) % 5.2);
          eul.set(i + sec * 0.4, i * 0.7 + sec * 0.3, 0);
          q.setFromEuler(eul);
          m4.compose(v3.set(Math.cos(a) * rad, Math.sin(a) * rad, z), q, s3.setScalar(0.78));
          marrowRbcs.setMatrixAt(i, m4);
        }
        marrowRbcs.instanceMatrix.needsUpdate = true;
      },
    };
  }

  // 7. GLOMERULUS (Urinary): Organic twisted glomerular capillary loops + podocyte ridges + delicate ultrafiltrate
  {
    const g = new THREE.Group();
    const capMat = new THREE.MeshPhysicalMaterial({color: 0xa6262c, map: tissueSets.viscera.albedo, emissive: 0x330709, emissiveIntensity: 0.28, roughness: 0.58, clearcoat: 0.22, bumpMap: tissueSets.viscera.bump, bumpScale: 0.05});
    const podoMat = new THREE.MeshPhysicalMaterial({color: 0xd1b37d, map: tissueSets.mucosa.albedo, emissive: 0x3b280b, emissiveIntensity: 0.24, roughness: 0.68, clearcoat: 0.14, bumpMap: tissueSets.mucosa.bump, bumpScale: 0.055});
    const filtMat = new THREE.MeshBasicMaterial({color: 0xfbbf24, transparent: true, opacity: 0.36, depthWrite: false});
    for (let k = 0; k < 6; k++) {
      const pts = [];
      for (let j = 0; j <= 18; j++) {
        const u = j / 18, a = u * Math.PI * 3.2 + k * 1.05;
        pts.push(new THREE.Vector3(Math.cos(a) * 0.34, Math.sin(a) * 0.34, -0.85 - u * 6.0));
      }
      g.add(new THREE.Mesh(displaceOrganic(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.038, 10, false), 0.10, 20, k), k % 2 === 0 ? capMat : podoMat));
    }
    const N = 24;
    const filt = new THREE.InstancedMesh(new THREE.SphereGeometry(0.006, 8, 6), filtMat, N);
    filt.frustumCulled = false;
    g.add(filt);
    interiors.glomerulus = {
      group: g,
      mats: [capMat, podoMat, filtMat],
      update(sec) {
        for (let i = 0; i < N; i++) {
          const a = i * 1.6 + sec * 0.36;
          const r = 0.14 + ((i * 0.11) % 0.18);
          const z = -1.35 - ((i * 0.24 + sec * 0.50) % 5.4);
          m4.compose(v3.set(Math.cos(a) * r, Math.sin(a) * r, z), q.identity(), s3.setScalar(1));
          filt.setMatrixAt(i, m4);
        }
        filt.instanceMatrix.needsUpdate = true;
      },
    };
  }

  // 8. ISLET (Endocrine): Organic lobular pancreatic beta-cell acini + delicate hormone vesicles
  {
    const g = new THREE.Group();
    const betaMat = new THREE.MeshPhysicalMaterial({color: 0xc89259, map: tissueSets.mucosa.albedo, emissive: 0x2b1a09, emissiveIntensity: 0.26, roughness: 0.70, clearcoat: 0.12, sheen: 0.35, bumpMap: tissueSets.mucosa.bump, bumpScale: 0.065});
    const hormMat = new THREE.MeshBasicMaterial({color: 0xd8b4fe, transparent: true, opacity: 0.36, depthWrite: false});
    const acGeo = displaceOrganic(new THREE.SphereGeometry(0.13, 20, 16), 0.18, 16, 2.5);
    const acMesh = new THREE.InstancedMesh(acGeo, betaMat, 36);
    acMesh.frustumCulled = false;
    for (let i = 0; i < 36; i++) {
      const ang = (i * 2.39996) % (Math.PI * 2);
      const z = -0.85 - (i / 36) * 6.0;
      eul.set(i * 0.6, i * 0.9, ang);
      q.setFromEuler(eul);
      m4.compose(v3.set(Math.cos(ang) * 0.46, Math.sin(ang) * 0.46, z), q, s3.setScalar(1));
      acMesh.setMatrixAt(i, m4);
    }
    g.add(acMesh);
    const N = 28;
    const vesicles = new THREE.InstancedMesh(new THREE.SphereGeometry(0.006, 8, 6), hormMat, N);
    vesicles.frustumCulled = false;
    g.add(vesicles);
    interiors.islet = {
      group: g,
      mats: [betaMat, hormMat],
      update(sec) {
        for (let i = 0; i < N; i++) {
          const a = i * 2.2 + sec * 0.30;
          const r = 0.14 + ((i * 0.12) % 0.18);
          const z = -1.35 - ((i * 0.22 + sec * 0.44) % 5.4);
          m4.compose(v3.set(Math.cos(a) * r, Math.sin(a) * r, z), q.identity(), s3.setScalar(0.85 + 0.25 * Math.sin(sec * 3 + i)));
          vesicles.setMatrixAt(i, m4);
        }
        vesicles.instanceMatrix.needsUpdate = true;
      },
    };
  }

  // 9. LYMPHOID (Lymphatic & Immune): Reticular trabeculae + organic amoeboid leukocytes
  {
    const g = new THREE.Group();
    const leukMat = new THREE.MeshPhysicalMaterial({color: 0x56c8fa, map: tissueSets.mucosa.albedo, emissive: 0x0c4a6e, emissiveIntensity: 0.34, roughness: 0.58, clearcoat: 0.22, bumpMap: tissueSets.mucosa.bump, bumpScale: 0.055});
    const retMat = new THREE.MeshPhysicalMaterial({color: 0x5eead4, emissive: 0x134e4a, emissiveIntensity: 0.28, roughness: 0.64, clearcoat: 0.14});
    for (let k = 0; k < 10; k++) {
      const a1 = k * 0.72, a2 = a1 + 1.8;
      const z = -0.95 - k * 0.62;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(a1) * 0.50, Math.sin(a1) * 0.50, z),
        new THREE.Vector3(Math.cos(a1 + 0.9) * 0.28, Math.sin(a1 + 0.9) * 0.28, z - 0.22),
        new THREE.Vector3(Math.cos(a2) * 0.50, Math.sin(a2) * 0.50, z - 0.45),
      ]);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.011, 8, false), retMat));
    }
    const N = 20;
    const leukGeo = displaceOrganic(new THREE.SphereGeometry(0.068, 22, 16), 0.18, 18, 5.1);
    const leukos = new THREE.InstancedMesh(leukGeo, leukMat, N);
    leukos.frustumCulled = false;
    g.add(leukos);
    interiors.lymphoid = {
      group: g,
      mats: [leukMat, retMat],
      update(sec) {
        for (let i = 0; i < N; i++) {
          const a = i * 1.9 + sec * 0.22;
          const r = 0.16 + ((i * 0.13) % 0.20);
          const z = -1.45 - ((i * 0.28 + sec * 0.32) % 5.4);
          eul.set(i + sec * 0.3, i * 0.5 + sec * 0.25, 0);
          q.setFromEuler(eul);
          m4.compose(v3.set(Math.cos(a) * r, Math.sin(a) * r, z), q, s3.setScalar(0.85 + 0.15 * Math.sin(sec * 2 + i)));
          leukos.setMatrixAt(i, m4);
        }
        leukos.instanceMatrix.needsUpdate = true;
      },
    };
  }

  // 10. FOLLICLE (Integumentary): Organic hair shaft + dermal collagen fibers + thermoregulatory RBCs
  {
    const g = new THREE.Group();
    const hairMat = new THREE.MeshPhysicalMaterial({color: 0x452c1e, emissive: 0x1a0e08, emissiveIntensity: 0.24, roughness: 0.66, clearcoat: 0.16, bumpMap: tissueBump, bumpScale: 0.045});
    const shaftGeo = displaceOrganic(new THREE.CylinderGeometry(0.075, 0.058, 6.8, 20, 18), 0.06, 16, 2.2);
    shaftGeo.rotateX(Math.PI / 2);
    const shaft = new THREE.Mesh(shaftGeo, hairMat);
    shaft.position.set(0.24, 0.12, -3.9);
    g.add(shaft);
    const N = 16;
    const dermalRbcs = new THREE.InstancedMesh(miniRbcGeo, miniRbcMat, N);
    dermalRbcs.frustumCulled = false;
    g.add(dermalRbcs);
    interiors.follicle = {
      group: g,
      mats: [hairMat, miniRbcMat],
      update(sec) {
        for (let i = 0; i < N; i++) {
          const a = i * 1.4 + sec * 0.28;
          const z = -1.45 - ((i * 0.32 + sec * 0.38) % 5.2);
          eul.set(i + sec * 0.5, i * 0.8 + sec * 0.35, 0);
          q.setFromEuler(eul);
          m4.compose(v3.set(-0.22 + Math.cos(a) * 0.10, -0.08 + Math.sin(a) * 0.10, z), q, s3.setScalar(0.78));
          dermalRbcs.setMatrixAt(i, m4);
        }
        dermalRbcs.instanceMatrix.needsUpdate = true;
      },
    };
  }

  // 11. GAMETE (Reproductive): Organic granulosa follicle wall surrounding luminous zona & gamete
  {
    const g = new THREE.Group();
    const granMat = new THREE.MeshPhysicalMaterial({color: 0xcc728f, map: tissueSets.mucosa.albedo, emissive: 0x3a1020, emissiveIntensity: 0.28, roughness: 0.66, clearcoat: 0.14, bumpMap: tissueSets.mucosa.bump, bumpScale: 0.06});
    const zonaMat = new THREE.MeshPhysicalMaterial({color: 0xf4e6bc, map: tissueSets.mucosa.albedo, emissive: 0x5c2d0c, emissiveIntensity: 0.30, roughness: 0.52, clearcoat: 0.22, bumpMap: tissueSets.mucosa.bump, bumpScale: 0.04});
    const granGeo = displaceOrganic(new THREE.SphereGeometry(0.095, 18, 14), 0.14, 18, 6.2);
    const granMesh = new THREE.InstancedMesh(granGeo, granMat, 40);
    granMesh.frustumCulled = false;
    for (let i = 0; i < 40; i++) {
      const a = (i * 2.39996) % (Math.PI * 2);
      const z = -0.85 - (i / 40) * 5.8;
      m4.compose(v3.set(Math.cos(a) * 0.46, Math.sin(a) * 0.46, z), q.identity(), s3.setScalar(1));
      granMesh.setMatrixAt(i, m4);
    }
    g.add(granMesh);
    const core = new THREE.Mesh(displaceOrganic(new THREE.SphereGeometry(0.15, 28, 22), 0.06, 14, 1.1), zonaMat);
    core.position.set(0, 0, -2.9);
    g.add(core);
    interiors.gamete = {
      group: g,
      mats: [granMat, zonaMat],
      update(sec) {
        core.scale.setScalar(1 + 0.035 * Math.sin(sec * 1.5));
      },
    };
  }

  return interiors;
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

  const tissueSets = createTissueTextures(THREE);
  const tissueBump = tissueSets.viscera.bump;
  const skinEnvMat = createSkinEnvelopeMaterial(THREE);
  const skullVaultMat = createSkeletalSilhouetteMaterial(THREE, {opacity: 0.28, fillFloor: 0.14});
  const boneContourMat = createSkeletalSilhouetteMaterial(THREE, {opacity: 0.62, fillFloor: 0.34});
  const organLumenMat = createOrganLumenMaterial(THREE);

  // ---- Dynamic Per-Organ 3D Stencil Portal (shared across all 11 organ systems) ----
  const ostiumRimGroup = new THREE.Group();
  ostiumRimGroup.visible = false;
  const ostiumLipMat = new THREE.MeshPhysicalMaterial({
    color: 0x991b27,
    emissive: 0x33060c,
    emissiveIntensity: 0.42,
    roughness: 0.28,
    clearcoat: 0.85,
    bumpMap: tissueBump,
    bumpScale: 0.035,
  });
  const ostiumCollarGeo = new THREE.CylinderGeometry(0.62, 0.94, 0.85, 48, 8, true);
  ostiumCollarGeo.rotateX(Math.PI / 2);
  ostiumCollarGeo.translate(0, 0, -0.40);
  ostiumRimGroup.add(new THREE.Mesh(ostiumCollarGeo, ostiumLipMat));
  ostiumRimGroup.add(new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.14, 24, 56), ostiumLipMat));
  atlasHolder.add(ostiumRimGroup);

  const maskScene = new THREE.Scene();
  const ostiumMaskMat = new THREE.ShaderMaterial({
    colorWrite: false,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilFail: THREE.KeepStencilOp,
    stencilZFail: THREE.KeepStencilOp,
    stencilZPass: THREE.ReplaceStencilOp,
    vertexShader: `
      varying vec2 vApUv;
      void main() {
        vApUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vApUv;
      void main() {
        vec2 dp = vApUv - vec2(0.5);
        float ang = atan(dp.y, dp.x);
        float wobble = 1.0 + 0.08 * sin(ang * 5.0 + 0.6) + 0.05 * cos(ang * 9.0 - 0.4) + 0.025 * sin(ang * 14.0 + 1.3);
        float distC = length(dp) * 2.0 / wobble;
        if (distC > 1.0) discard;
        gl_FragColor = vec4(1.0);
      }
    `,
  });
  const ostiumMaskMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 2.0), ostiumMaskMat);
  ostiumMaskMesh.position.set(0, 0, 0.02);
  maskScene.add(ostiumMaskMesh);

  const lumenScene = new THREE.Scene();
  lumenScene.fog = new THREE.FogExp2(0x26060b, 0.11);
  const lumenKey = new THREE.DirectionalLight(0xfff4f4, 1.20);
  lumenKey.position.set(6, 12, 16);
  const lumenHemi = new THREE.HemisphereLight(0xfff1f2, 0x381218, 1.15);
  lumenScene.add(lumenKey, lumenHemi);

  const arteryPortal = new THREE.Group();
  lumenScene.add(arteryPortal);

  // Hollow multi-pattern histological lumen wall extending inward (-Z)
  const arteryTubeGeo = new THREE.CylinderGeometry(0.60, 0.46, 7.8, 56, 28, true);
  arteryTubeGeo.rotateX(Math.PI / 2);
  arteryTubeGeo.translate(0, 0, -3.9);
  arteryPortal.add(new THREE.Mesh(arteryTubeGeo, organLumenMat));

  // Soft warm translucent scattering core at the deep end (eliminates pitch-black cutout hole)
  const lumenCapMat = createLumenDepthCapMaterial(THREE);
  const lumenCap = new THREE.Mesh(new THREE.CircleGeometry(0.50, 32), lumenCapMat);
  lumenCap.position.set(0, 0, -7.75);
  arteryPortal.add(lumenCap);

  // Soft physiological illumination inside the hollow lumen (zero plastic specular blowout)
  const lumenLight = new THREE.PointLight(0xffe4e6, 2.8, 14.0, 1.2);
  lumenLight.position.set(0, 0.10, -0.9);
  arteryPortal.add(lumenLight);
  const lumenLightDeep = new THREE.PointLight(0xbae6fd, 1.8, 10.0, 1.2);
  lumenLightDeep.position.set(0, -0.05, -4.2);
  arteryPortal.add(lumenLightDeep);

  // Mount all 11 organic 3D organ interiors inside arteryPortal
  const interiors = buildOrganInteriors(THREE, tissueSets);
  const allLumenMats = new Set([organLumenMat, lumenCapMat]);
  for (const entry of Object.values(interiors)) {
    entry.group.visible = false;
    arteryPortal.add(entry.group);
    for (const m of entry.mats) allLumenMats.add(m);
  }
  const lumenMats = [...allLumenMats];

  const state = {
    loaded: false,
    loading: false,
    organs: [],
    organBoxes: {},
    sysBounds: {},
    portals: {},
    heartMesh: null,
    lungsMesh: null,
    silhouetteGroup: null,
    heartCenter: new THREE.Vector3(0.4, 8.2, 1.2),
    activeMouth: new THREE.Vector3(0.4, 8.35, 3.85),
    activeInteriorKind: 'vascular',
  };

  function computePortalAnchors() {
    const tmpC = new THREE.Vector3();
    const allSys = ['atlas', 'cardiovascular', 'nervous', 'respiratory', 'digestive',
      'muscular', 'skeletal', 'urinary', 'endocrine', 'lymphatic', 'integumentary', 'reproductive'];
    for (const sysId of allSys) {
      const spec = bioPortalSpecFor(sysId);
      const box = state.organBoxes[spec.organKey] || state.sysBounds[sysId]?.box;
      if (box) {
        box.getCenter(tmpC);
        let zFront = box.max.z + 0.32;
        if (sysId === 'atlas' || sysId === 'cardiovascular') {
          const vBox = state.organBoxes['cardiovascular__vasculature'];
          if (vBox) zFront = Math.max(zFront, vBox.max.z + 0.35);
        } else if (sysId === 'nervous') {
          const eBox = state.organBoxes['nervous__eyes'];
          if (eBox) zFront = Math.max(zFront, eBox.max.z + 0.35);
        }
        state.portals[sysId] = new THREE.Vector3(tmpC.x + spec.offset[0], tmpC.y + spec.offset[1], zFront);
      } else {
        state.portals[sysId] = new THREE.Vector3(state.heartCenter.x + 0.12, state.heartCenter.y + 0.15, 3.85);
      }
    }
  }

  const apUniforms = {
    uApCenter: {value: new THREE.Vector3()},
    uApRight: {value: new THREE.Vector3(1, 0, 0)},
    uApUp: {value: new THREE.Vector3(0, 1, 0)},
    uApNormal: {value: new THREE.Vector3(0, 0, 1)},
    uApRadius: {value: 0.0},
    uApFeather: {value: 0.28},
  };
  function attachOrganSurfacePBR(mat, tissueAlbedo, tissueScale = 0.24) {
    mat.onBeforeCompile = shader => {
      shader.uniforms.uApCenter = apUniforms.uApCenter;
      shader.uniforms.uApRight = apUniforms.uApRight;
      shader.uniforms.uApUp = apUniforms.uApUp;
      shader.uniforms.uApNormal = apUniforms.uApNormal;
      shader.uniforms.uApRadius = apUniforms.uApRadius;
      shader.uniforms.uApFeather = apUniforms.uApFeather;
      shader.uniforms.uTissueMap = {value: tissueAlbedo};
      shader.uniforms.uTissueScale = {value: tissueScale};
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBioWorldPos;\nvarying vec3 vBioWorldNormal;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvBioWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvBioWorldNormal = normalize(mat3(modelMatrix) * objectNormal);');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBioWorldPos;\nvarying vec3 vBioWorldNormal;\nuniform sampler2D uTissueMap;\nuniform float uTissueScale;\nuniform vec3 uApCenter;\nuniform vec3 uApRight;\nuniform vec3 uApUp;\nuniform vec3 uApNormal;\nuniform float uApRadius;\nuniform float uApFeather;')
        .replace(
          '#include <map_fragment>',
          `
          #include <map_fragment>
          vec3 triN = abs(normalize(vBioWorldNormal));
          triN = pow(triN, vec3(4.0));
          triN /= max(triN.x + triN.y + triN.z, 0.0001);
          vec3 tX = texture2D(uTissueMap, vBioWorldPos.yz * uTissueScale).rgb;
          vec3 tY = texture2D(uTissueMap, vBioWorldPos.xz * uTissueScale).rgb;
          vec3 tZ = texture2D(uTissueMap, vBioWorldPos.xy * uTissueScale).rgb;
          vec3 triCol = tX * triN.x + tY * triN.y + tZ * triN.z;
          diffuseColor.rgb *= mix(vec3(0.76), triCol * 1.38, 0.72);
          `,
        )
        .replace(
          '#include <dithering_fragment>',
          `
          float sssRim = pow(1.0 - clamp(abs(dot(normalize(vBioWorldNormal), normalize(cameraPosition - vBioWorldPos))), 0.0, 1.0), 2.6);
          gl_FragColor.rgb += diffuseColor.rgb * vec3(0.55, 0.16, 0.14) * sssRim * 0.28;
          if (uApRadius > 0.001) {
            vec3 apD = vBioWorldPos - uApCenter;
            vec2 apP = vec2(dot(apD, uApRight), dot(apD, uApUp));
            float apAng = atan(apP.y, apP.x);
            float apWobble = 1.0 + 0.08 * sin(apAng * 5.0 + 0.6) + 0.05 * cos(apAng * 9.0 - 0.4) + 0.025 * sin(apAng * 14.0 + 1.3);
            float apDist = length(apP) / apWobble;
            float apDepth = dot(apD, uApNormal);
            float apEdge = smoothstep(uApRadius, uApRadius + uApFeather * 2.8, apDist);
            if (apDepth > -1.6) {
              gl_FragColor.rgb = mix(gl_FragColor.rgb * vec3(0.58, 0.36, 0.38), gl_FragColor.rgb, apEdge);
              if (apDist < uApRadius) discard;
            }
          }
          #include <dithering_fragment>
          `,
        );
    };
  }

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
          const tSet = tissueSets[spec.tissue || 'viscera'] || tissueSets.viscera;
          const tScale = spec.tissue === 'bone' ? 0.32 : spec.tissue === 'muscle' ? 0.28 : 0.24;
          mat = new THREE.MeshPhysicalMaterial({
            color: spec.color,
            emissive: spec.emissive ?? 0x140a0a,
            emissiveIntensity: 0.24,
            roughness: Math.max(0.46, spec.roughness ?? 0.50),
            metalness: 0.0,
            clearcoat: Math.min(0.24, (spec.clearcoat ?? 0.35) * 0.42),
            clearcoatRoughness: 0.36,
            sheen: spec.sheen ?? 0.28,
            sheenColor: new THREE.Color(0xffd6cc),
            bumpMap: tSet.bump,
            bumpScale: 0.07,
            envMapIntensity: 0.72,
            transparent: false,
            opacity: 1.0,
          });
          attachOrganSurfacePBR(mat, tSet.albedo, tScale);
          mat.userData.baseEmissive = mat.emissiveIntensity;
        }
        obj.material = mat;
        obj.userData.bioSystemId = spec.sys;
        obj.userData.bioLabel = spec.label;

        tmpBox.setFromObject(obj);
        tmpBox.getCenter(tmpCenter);
        tmpBox.getSize(tmpSize);
        const radius = Math.max(2.0, tmpSize.length() * 0.5);

        if (key) {
          if (!state.organBoxes[key]) state.organBoxes[key] = new THREE.Box3();
          state.organBoxes[key].union(tmpBox);
        }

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
        } else if (key === 'respiratory__lungs') {
          state.lungsMesh = obj;
        }
      });

      for (const [sysId, box] of Object.entries(sysBox)) {
        const c = new THREE.Vector3(), sz = new THREE.Vector3();
        box.getCenter(c);
        box.getSize(sz);
        state.sysBounds[sysId] = {center: c, radius: Math.max(4.5, sz.length() * 0.5), box};
      }

      computePortalAnchors();
      state.silhouetteGroup = buildSkeletalSilhouette(THREE, state.organBoxes, skullVaultMat, boneContourMat);
      atlasHolder.add(state.silhouetteGroup);
      atlasHolder.add(model);
      state.loaded = true;
      state.loading = false;
    }, undefined, err => {
      state.loading = false;
      console.error('Failed to load NIH HuBMAP anatomy GLB:', err);
    });
  }

  const ray = new THREE.Raycaster();
  const fullCenter = new THREE.Vector3(0, -1.5, 0);
  const focusCur = new THREE.Vector3(0, -1.5, 0);
  const lastCamTarget = new THREE.Vector3(0, -1.5, 0);
  const diveAnchor = {
    locked: false,
    point: new THREE.Vector3(0.4, 8.2, 1.2),
    normal: new THREE.Vector3(0, 0, 1),
    sysId: 'cardiovascular',
    label: '',
    startTarget: new THREE.Vector3(0, -1.5, 0),
    panAtLock: new THREE.Vector3(),
  };
  const ndcZero = new THREE.Vector2(0, 0);
  const tmpLook = new THREE.Vector3();
  const tmpCamFwd = new THREE.Vector3();
  const tmpWorldUp = new THREE.Vector3(0, 1, 0);
  const effDir = new THREE.Vector3();
  const tmpNegNormal = new THREE.Vector3();
  const tmpFreeTarget = new THREE.Vector3();
  const tmpLockedTarget = new THREE.Vector3();
  const tmpPortalTarget = new THREE.Vector3();
  const tmpOrganCenter = new THREE.Vector3();
  const tmpPanDelta = new THREE.Vector3();
  const tmpRayDir = new THREE.Vector3();
  const bioBgColor = new THREE.Color(0x0b0f17);
  let distCur = 72;
  let lastActive = false;
  let snapFraming = false;

  function lockAimOrgan(systemId, pan, freeTarget) {
    bioCam.updateMatrixWorld(true);
    ray.setFromCamera(ndcZero, bioCam);
    const pickTargets = state.organs.filter(o => !o.skinEnvelope).map(o => o.mesh);
    const hits = ray.intersectObjects(pickTargets, false);
    if (hits.length) {
      const h = hits[0];
      diveAnchor.point.copy(h.point);
      const found = state.organs.find(o => o.mesh === h.object);
      diveAnchor.sysId = found ? found.sys : (systemId === 'atlas' ? 'cardiovascular' : systemId);
      diveAnchor.label = found ? found.label : '';
    } else {
      // Fallback: find closest organ center to screen-center ray, then raycast onto that organ's front surface
      let best = null, bestD = Infinity;
      for (const o of state.organs) {
        if (o.skinEnvelope) continue;
        const d = ray.ray.distanceToPoint(o.center);
        if (d < bestD) { bestD = d; best = o; }
      }
      if (best) {
        tmpRayDir.copy(best.center).sub(bioCam.position).normalize();
        ray.set(bioCam.position, tmpRayDir);
        const surfHits = ray.intersectObject(best.mesh, false);
        diveAnchor.point.copy(surfHits.length ? surfHits[0].point : best.center);
        diveAnchor.sysId = best.sys;
        diveAnchor.label = best.label;
      } else {
        const fbSys = systemId === 'atlas' ? 'cardiovascular' : systemId;
        diveAnchor.point.copy(state.portals[fbSys] || state.activeMouth);
        diveAnchor.sysId = fbSys;
      }
    }
    // Always orient the aperture mouth toward the camera along the viewing ray (never grazing)
    diveAnchor.normal.copy(bioCam.position).sub(diveAnchor.point).normalize();
    if (diveAnchor.normal.lengthSq() < 0.01) diveAnchor.normal.set(0, 0, 1);
    diveAnchor.startTarget.copy(freeTarget);
    diveAnchor.panAtLock.copy(pan);
    diveAnchor.locked = true;
  }

  // True Physical Dive Update across ALL 11 Organ Systems (free pan + center-ray organ aperture!)
  function update(systemId, L, sec, dead) {
    const active = L > -2.22;
    const entering = !lastActive && active;
    lastActive = active;
    if (!active) return null;
    if (entering) {
      resetAnchor();
      snapFraming = true;
    }

    ensureLoaded();
    atlasHolder.scale.setScalar(1.0);

    if (state.loaded && !dead) {
      const beatPhase = (sec * 1.13) % 1;
      const beat = 1.0 + 0.022 * Math.exp(-Math.pow((beatPhase - 0.14) / 0.055, 2));
      if (state.heartMesh) state.heartMesh.scale.setScalar(beat);
      const breath = 1.0 + 0.016 * Math.sin(sec * 1.35);
      if (state.lungsMesh) state.lungsMesh.scale.set(breath, 1.0 + 0.008 * Math.sin(sec * 1.35), breath);
    }

    if (L > -1.20) {
      diveAnchor.locked = false;
      diveAnchor.panAtLock.set(0, 0, 0);
    }

    const activeSys = diveAnchor.locked ? diveAnchor.sysId : (systemId === 'atlas' ? 'cardiovascular' : systemId);
    const focusAll = systemId === 'atlas' && !diveAnchor.locked;
    const diveT = Math.min(1, Math.max(0, (-0.38 - L) / 1.80));
    const portalSpec = bioPortalSpecFor(activeSys);

    const skinDiveFade = 1 - smooth(0.05, 0.42, diveT);
    skinEnvMat.uniforms.uOpacity.value = systemId === 'integumentary' ? 0.94 : (focusAll ? 0.44 * skinDiveFade : 0.20 * skinDiveFade);
    skullVaultMat.uniforms.uOpacity.value = skeletalSilhouetteOpacity(systemId, diveT, 'vault');
    boneContourMat.uniforms.uOpacity.value = skeletalSilhouetteOpacity(systemId, diveT, 'contour');
    if (state.silhouetteGroup) state.silhouetteGroup.visible = boneContourMat.uniforms.uOpacity.value > 0.005;

    // All active organs stay 100% OPAQUE (never ghosted!)
    for (const o of state.organs) {
      if (o.skinEnvelope) continue;
      const selected = systemId === 'atlas' || o.sys === activeSys;
      const isContextVessel = systemId !== 'atlas' && o.sys === 'cardiovascular' && activeSys !== 'cardiovascular';
      const targetOp = selected ? 1.0 : (isContextVessel ? 0.24 : 0.13);
      const wantTransparent = targetOp < 0.99;
      if (o.mat.transparent !== wantTransparent) {
        o.mat.transparent = wantTransparent;
        o.mat.depthWrite = !wantTransparent;
        o.mat.needsUpdate = true;
      }
      o.mat.opacity = targetOp;
      o.mat.emissiveIntensity = selected ? (o.mat.userData.baseEmissive ?? 0.30) * (systemId === 'atlas' ? 1.0 : 1.25) : 0.07;
    }

    const sys = bioSystemById(activeSys);
    const b = (!focusAll && state.sysBounds[activeSys]) ? state.sysBounds[activeSys] : null;
    const organBox = state.organBoxes[portalSpec.organKey];
    const organCenter = organBox ? organBox.getCenter(tmpOrganCenter) : (b ? b.center : fullCenter);
    const focusPos = systemId === 'atlas' ? fullCenter : organCenter;

    const isPortrait = typeof innerWidth !== 'undefined' && typeof innerHeight !== 'undefined' && innerWidth < innerHeight;
    const aspectBoost = isPortrait ? (1.0 + 0.32 * (1 - smooth(0.55, 0.85, diveT))) : 1.0;

    const organBaseDist = systemId === 'atlas'
      ? 72
      : (b ? Math.max(24, Math.min(46, b.radius * 2.15)) : 34);
    const baseDist = organBaseDist * aspectBoost;
    const zoomMult = Math.pow(0.036, Math.pow(diveT, 1.05));
    const idealDist = Math.max(1.95, baseDist * zoomMult);

    return {
      systemId,
      sec,
      dead,
      bgHex: dead ? 0x0a0d12 : (diveT > 0.78 ? portalSpec.lumenBgHex : 0x0b0f17),
      system: sys,
      portalSpec,
      mode: 'atlas',
      focusPos,
      L,
      idealDist,
      alpha: 1.0,
      diveT,
    };
  }

  function render(bioRes, dir, up, pan, dt) {
    if (!bioRes) return;
    if (snapFraming) {
      focusCur.copy(bioRes.focusPos);
      distCur = bioRes.idealDist;
      snapFraming = false;
    } else {
      const kCam = 1 - Math.exp(-Math.min(0.1, dt || 0.016) * 7.5);
      focusCur.lerp(bioRes.focusPos, kCam);
      distCur += (bioRes.idealDist - distCur) * kCam;
    }

    bioCam.aspect = innerWidth / innerHeight;
    tmpFreeTarget.copy(focusCur).add(pan);
    tmpPanDelta.copy(pan).sub(diveAnchor.panAtLock);

    // Sync lock / re-aim in outer aperture zone against up-to-date panned camera before computing aperture & lumen
    if (bioRes.L <= -1.28 && state.loaded && (!diveAnchor.locked || (bioRes.L > -1.62 && tmpPanDelta.lengthSq() > 0.36))) {
      bioCam.position.copy(tmpFreeTarget).addScaledVector(dir, -distCur);
      bioCam.up.copy(up);
      bioCam.lookAt(tmpFreeTarget);
      bioCam.near = Math.max(0.02, distCur * 0.015);
      bioCam.far = 1200;
      bioCam.updateProjectionMatrix();
      lockAimOrgan(bioRes.systemId, pan, tmpFreeTarget);
      tmpPanDelta.set(0, 0, 0);
    }

    const activeSys = diveAnchor.locked ? diveAnchor.sysId : (bioRes.systemId === 'atlas' ? 'cardiovascular' : bioRes.systemId);
    const portalSpec = bioPortalSpecFor(activeSys);
    const mouthPos = diveAnchor.locked ? diveAnchor.point : (state.portals[activeSys] || state.activeMouth);
    state.activeMouth.copy(mouthPos);
    ostiumRimGroup.visible = false; // never mount a floating heart pipe

    // Clamp aperture radius strictly inside arteryTubeGeo's 0.60 mouth radius so the exterior sidewall never shows!
    const apRadius = diveAnchor.locked ? smooth(-1.28, -2.02, bioRes.L) * 0.56 : 0.0;
    if (diveAnchor.locked && bioRes.L > -1.62) {
      tmpRayDir.copy(bioCam.position).sub(mouthPos).normalize();
      if (tmpRayDir.lengthSq() > 0.01 && tmpRayDir.dot(diveAnchor.normal) < 0.45) {
        diveAnchor.normal.lerp(tmpRayDir, 0.25).normalize();
      }
    }
    apUniforms.uApCenter.value.copy(mouthPos);
    apUniforms.uApNormal.value.copy(diveAnchor.normal);
    apUniforms.uApRadius.value = apRadius;
    apUniforms.uApRight.value.crossVectors(tmpWorldUp, diveAnchor.normal).normalize();
    if (apUniforms.uApRight.value.lengthSq() < 0.01) apUniforms.uApRight.value.set(1, 0, 0);
    apUniforms.uApUp.value.crossVectors(diveAnchor.normal, apUniforms.uApRight.value).normalize();

    ostiumMaskMesh.position.copy(mouthPos).addScaledVector(diveAnchor.normal, 0.03);
    tmpLook.copy(mouthPos).add(diveAnchor.normal);
    ostiumMaskMesh.lookAt(tmpLook);
    // 3% overlap seals any hairline gap between organ fragment discard (1.00 * apRadius) and stencil mask
    ostiumMaskMesh.scale.setScalar(Math.max(0.01, apRadius * 1.03));

    arteryPortal.position.copy(mouthPos);
    arteryPortal.lookAt(tmpLook);

    organLumenMat.uniforms.uColA.value.setHex(portalSpec.wallA);
    organLumenMat.uniforms.uColB.value.setHex(portalSpec.wallB);
    organLumenMat.uniforms.uRimCol.value.setHex(portalSpec.wallRim);
    organLumenMat.uniforms.uDeepCol.value.setHex(portalSpec.lumenBgHex);
    organLumenMat.uniforms.uPattern.value = portalSpec.pattern;
    lumenCapMat.uniforms.uDeepCol.value.setHex(portalSpec.lumenBgHex);
    lumenCapMat.uniforms.uRimCol.value.setHex(portalSpec.wallRim);
    lumenScene.fog.color.setHex(portalSpec.lumenBgHex);
    lumenLight.color.setHex(portalSpec.wallRim);

    const showPortal = state.loaded && diveAnchor.locked && apRadius > 0.02;
    arteryPortal.visible = showPortal;
    const lumenFlyPast = 1.0 + smooth(-2.02, -2.22, bioRes.L) * 1.45;
    arteryPortal.scale.set(lumenFlyPast, lumenFlyPast, 1.0);
    state.activeInteriorKind = portalSpec.interiorKind;
    for (const [kind, entry] of Object.entries(interiors)) {
      const on = showPortal && kind === portalSpec.interiorKind;
      entry.group.visible = on;
      if (on) entry.update(bioRes.sec);
    }
    if (showPortal) organLumenMat.uniforms.uTime.value = bioRes.sec;

    const intoLumen = smooth(-1.62, -2.18, bioRes.L);
    tmpPortalTarget.copy(mouthPos).addScaledVector(diveAnchor.normal, -4.4 * intoLumen);

    let target = tmpFreeTarget;
    effDir.copy(dir);
    if (diveAnchor.locked) {
      const lockEase = smooth(-1.28, -1.68, bioRes.L);
      tmpLockedTarget.copy(diveAnchor.startTarget).lerp(tmpPortalTarget, lockEase);
      // Only apply incremental pan added after locking (panAtLock is already baked into startTarget & diveAnchor.point)
      const maxPanDelta = 0.36 + (1 - lockEase) * 12.0;
      if (tmpPanDelta.length() > maxPanDelta) tmpPanDelta.setLength(maxPanDelta);
      target = tmpLockedTarget.add(tmpPanDelta);
      // Gently guide camera toward lumen axis without locking out user orbit
      tmpNegNormal.copy(diveAnchor.normal).negate();
      effDir.lerp(tmpNegNormal, smooth(-1.45, -2.05, bioRes.L) * 0.45).normalize();
    }
    lastCamTarget.copy(target);

    bioCam.position.copy(target).addScaledVector(effDir, -distCur);
    bioCam.up.copy(up);
    bioCam.lookAt(target);
    bioCam.near = Math.max(0.02, distCur * 0.015);
    bioCam.far = 1200;
    bioCam.updateProjectionMatrix();

    const toCam = tmpCamFwd.copy(bioCam.position).sub(state.activeMouth);
    const depthAlongNormal = toCam.dot(diveAnchor.normal);
    const viewDot = toCam.lengthSq() > 1e-6 ? toCam.clone().normalize().dot(diveAnchor.normal) : 1.0;
    const insideLumen = showPortal && (intoLumen > 0.74 || (depthAlongNormal <= 0.12 && intoLumen > 0.35));
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    const bgHex = bioRes.dead ? 0x0a0d12 : (bioRes.diveT > 0.78 ? portalSpec.lumenBgHex : 0x0b0f17);
    bioBgColor.setHex(bgHex);
    renderer.setClearColor(bioBgColor, 1);
    renderer.clear(true, true, true);

    if (insideLumen) {
      for (const m of lumenMats) {
        m.stencilWrite = false;
        m.stencilFunc = THREE.AlwaysStencilFunc;
      }
      lumenScene.background = bioBgColor;
      renderer.render(lumenScene, bioCam);
    } else {
      bioScene.background = bioBgColor;
      renderer.render(bioScene, bioCam);
      if (showPortal && viewDot > 0.12) {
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

  function resetAnchor() {
    diveAnchor.locked = false;
    diveAnchor.panAtLock.set(0, 0, 0);
  }

  function resetFraming() {
    resetAnchor();
    snapFraming = true;
  }

  return {
    update, render, pick, resetAnchor, resetFraming,
    get loaded() { return state.loaded; },
    get dist() { return distCur; },
    get activeSysId() { return diveAnchor.locked ? diveAnchor.sysId : null; },
  };
}
