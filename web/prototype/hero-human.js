// Realistic, life-like studio photogrammetry 3D-scanned humans (HSRD-100, CC-BY-4.0)
// covering all 10 studio-scanned individuals across diverse ethnicities, ages (21–64),
// genders, and regional/climate-appropriate clothing under natural daylight PMREM IBL.
// Zero obsidian/mannequin shaders, zero VR-avatar dead-stare, zero sci-fi X-ray overlays.
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

export const ROSTER = {
  'cauc-m-cool':   {url: './models/hsr-cauc-m-cool.glb',   h: 1.80, yaw: Math.PI, age: 50, sex: 'male',   group: 'caucasian', climate: 'cool'},
  'cauc-f-cold':   {url: './models/hsr-cauc-f-cold.glb',   h: 1.66, yaw: Math.PI, age: 41, sex: 'female', group: 'caucasian', climate: 'cold'},
  'cauc-f-temp':   {url: './models/hsr-cauc-f-temp.glb',   h: 1.66, yaw: Math.PI, age: 60, sex: 'female', group: 'caucasian', climate: 'temperate'},
  'hisp-m-senior': {url: './models/hsr-hisp-m-senior.glb', h: 1.69, yaw: Math.PI, age: 62, sex: 'male',   group: 'hispanic',  climate: 'temperate'},
  'hisp-f-warm':   {url: './models/hsr-hisp-f-warm.glb',   h: 1.64, yaw: Math.PI, age: 23, sex: 'female', group: 'hispanic',  climate: 'warm'},
  'afr-m-urban':   {url: './models/hsr-afr-m-urban.glb',   h: 1.79, yaw: Math.PI, age: 24, sex: 'male',   group: 'african',   climate: 'temperate'},
  'afr-m-senior':  {url: './models/hsr-afr-m-senior.glb',  h: 1.73, yaw: Math.PI, age: 64, sex: 'male',   group: 'african',   climate: 'cool'},
  'afr-f-casual':  {url: './models/hsr-afr-f-casual.glb',  h: 1.66, yaw: Math.PI, age: 22, sex: 'female', group: 'african',   climate: 'temperate'},
  'sa-f-coat':     {url: './models/hsr-sa-f-coat.glb',     h: 1.66, yaw: Math.PI, age: 25, sex: 'female', group: 'south-asian-mena', climate: 'cool'},
  'asn-f-urban':   {url: './models/hsr-asn-f-urban.glb',   h: 1.64, yaw: Math.PI, age: 21, sex: 'female', group: 'east-asian', climate: 'warm'},
};

// Pick a demographically & climatically plausible real scanned human for (lat, lon, female, id).
export function pickHumanKey({female = false, lat = 0, lon = 0, id = 0} = {}) {
  const h = Math.abs((id * 2654435761) >>> 0);
  const absLat = Math.abs(lat);
  const cold = absLat >= 44;

  const inSubSaharanAfrica = lat >= -36 && lat <= 22 && lon >= -20 && lon <= 52;
  const inMena = lat > 22 && lat <= 42 && lon >= -17 && lon <= 62;
  const inSouthAsia = lat >= 5 && lat <= 37 && lon > 62 && lon <= 95;
  const inEastSeAsia = lat >= -12 && lat <= 56 && lon > 95 && lon <= 152;
  const inLatAm = lat >= -56 && lat <= 30 && lon >= -118 && lon <= -32;
  const inNorthAmerica = lat > 30 && lat <= 72 && lon >= -168 && lon <= -52;

  let pool;
  if (female) {
    if (inSubSaharanAfrica) {
      pool = ['afr-f-casual', 'afr-f-casual', 'afr-f-casual', 'hisp-f-warm', 'sa-f-coat'];
    } else if (inMena) {
      pool = ['sa-f-coat', 'sa-f-coat', 'hisp-f-warm', 'afr-f-casual', 'cauc-f-temp'];
    } else if (inSouthAsia) {
      pool = ['sa-f-coat', 'sa-f-coat', 'hisp-f-warm', 'asn-f-urban'];
    } else if (inEastSeAsia) {
      pool = ['asn-f-urban', 'asn-f-urban', 'asn-f-urban', 'sa-f-coat', 'cauc-f-temp'];
    } else if (inLatAm) {
      pool = ['hisp-f-warm', 'hisp-f-warm', 'afr-f-casual', 'cauc-f-temp', 'sa-f-coat'];
    } else if (inNorthAmerica) {
      pool = cold
        ? ['cauc-f-cold', 'sa-f-coat', 'afr-f-casual', 'asn-f-urban', 'hisp-f-warm', 'cauc-f-temp']
        : ['cauc-f-temp', 'hisp-f-warm', 'afr-f-casual', 'asn-f-urban', 'sa-f-coat', 'cauc-f-cold'];
    } else if (cold) {
      pool = ['cauc-f-cold', 'cauc-f-cold', 'cauc-f-temp', 'sa-f-coat', 'afr-f-casual', 'asn-f-urban'];
    } else {
      pool = ['cauc-f-temp', 'hisp-f-warm', 'sa-f-coat', 'afr-f-casual', 'asn-f-urban', 'cauc-f-cold'];
    }
  } else {
    if (inSubSaharanAfrica) {
      pool = ['afr-m-urban', 'afr-m-senior', 'afr-m-urban', 'hisp-m-senior'];
    } else if (inMena || inSouthAsia) {
      pool = ['hisp-m-senior', 'afr-m-urban', 'afr-m-senior', 'cauc-m-cool'];
    } else if (inLatAm) {
      pool = ['hisp-m-senior', 'hisp-m-senior', 'afr-m-urban', 'afr-m-senior', 'cauc-m-cool'];
    } else if (cold) {
      pool = ['cauc-m-cool', 'cauc-m-cool', 'hisp-m-senior', 'afr-m-senior', 'afr-m-urban'];
    } else {
      pool = ['cauc-m-cool', 'hisp-m-senior', 'afr-m-urban', 'afr-m-senior'];
    }
  }
  return pool[h % pool.length];
}

// Natural outdoor daylight / soft overcast PMREM environment map for photographic skin & fabric.
export function createTwilightEnv(THREE, renderer) {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0xb4c2d4);

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(20, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {},
      vertexShader: `varying vec3 vPos; void main(){ vPos = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec3 vPos;
        void main(){
          float h = clamp(vPos.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 ground = vec3(0.32, 0.30, 0.28);
          vec3 horizon = vec3(0.76, 0.78, 0.82);
          vec3 zenith = vec3(0.56, 0.68, 0.86);
          vec3 col = mix(ground, horizon, smoothstep(0.36, 0.52, h));
          col = mix(col, zenith, smoothstep(0.52, 0.92, h));
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  );
  envScene.add(dome);

  const addPanel = (color, intensity, pos, rot, w, h) => {
    const mat = new THREE.MeshBasicMaterial({color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide});
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(...pos);
    m.rotation.set(...rot);
    envScene.add(m);
  };
  // Soft warm natural daylight key (upper-left front)
  addPanel(0xfff5e6, 2.0, [-7.0, 8.0, 6.5], [0.55, 0.65, 0], 6.5, 6.5);
  // Soft sky fill (right / overhead)
  addPanel(0xdbeafe, 1.05, [7.5, 6.5, 3.0], [0.35, -1.1, 0], 9.0, 8.0);
  // Soft warm ground bounce
  addPanel(0x9a9084, 0.55, [0, -4.5, 1.5], [-Math.PI / 2, 0, 0], 12.0, 12.0);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromScene(envScene, 0.055);
  pmrem.dispose();
  return rt.texture;
}

function shadowTex(THREE) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(128, 128, 8, 128, 128, 124);
  rg.addColorStop(0, 'rgba(8,10,14,0.78)');
  rg.addColorStop(0.48, 'rgba(8,10,14,0.28)');
  rg.addColorStop(1, 'rgba(8,10,14,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createHeroHumanManager(THREE, parentScene) {
  const loader = new GLTFLoader();
  const shTex = shadowTex(THREE);
  const cache = {};

  function getOrLoad(spec) {
    const key = typeof spec === 'boolean' ? pickHumanKey({female: spec}) : pickHumanKey(spec);
    if (cache[key]) return cache[key];
    const meta = ROSTER[key];

    const root = new THREE.Group();
    root.scale.setScalar(1e6); // micro scene units: micrometres (1 m = 1e6 um)
    root.visible = false;
    parentScene.add(root);

    const body = new THREE.Group();
    body.position.set(0, -0.82, -0.05);
    root.add(body);

    const person = new THREE.Group();
    body.add(person);

    const shadowMat = new THREE.MeshBasicMaterial({map: shTex, transparent: true, opacity: 0.78, depthWrite: false});
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.48, 36), shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0, 0.002, 0.01);
    shadow.scale.set(1.1, 0.72, 1);
    body.add(shadow);

    const entry = {
      key,
      root, body, person,
      mats: {all: [], shadow: shadowMat, ground: shadowMat, facade: {opacity: 0}},
      ready: false,
      height: meta.h,
    };
    cache[key] = entry;

    loader.load(meta.url, gltf => {
      const model = gltf.scene;
      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model);
      const sz = new THREE.Vector3();
      box.getSize(sz);
      const ctr = new THREE.Vector3();
      box.getCenter(ctr);
      const sc = meta.h / Math.max(sz.y, 0.1);
      model.scale.setScalar(sc);
      model.position.set(-ctr.x * sc, -box.min.y * sc, -ctr.z * sc);
      if (meta.yaw) model.rotation.y = meta.yaw;

      const seenMats = new Set();
      model.traverse(obj => {
        if (obj.isMesh) {
          obj.frustumCulled = false;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (!m || seenMats.has(m)) continue;
            seenMats.add(m);
            m.transparent = true;
            m.depthWrite = true;
            // Photographic matte skin & natural fabric weave (zero plastic gloss).
            if ('roughness' in m) m.roughness = 0.84;
            if ('metalness' in m) m.metalness = 0.0;
            if ('envMapIntensity' in m) m.envMapIntensity = 0.50;
            if (m.map) m.map.anisotropy = 8;
            m.userData.baseColor = m.color ? m.color.clone() : new THREE.Color(0xffffff);
            entry.mats.all.push(m);
          }
        }
      });

      person.add(model);
      entry.ready = true;
      entry.readyAt = performance.now();
    }, undefined, err => {
      console.error('Failed to load photogrammetry human GLB:', meta.url, err);
    });

    return entry;
  }

  const tmpTint = new THREE.Color();
  function update(entry, {fig, fullBodyPull, sec, alive, sick, dead}) {
    if (dead) tmpTint.setHex(0x9ca3af);
    else if (sick) tmpTint.setHex(0xf3d4cc);
    else tmpTint.setHex(0xffffff);

    const readyFade = entry.ready ? Math.min(1, (performance.now() - (entry.readyAt || 0)) / 340) : 0;
    const effFig = fig * readyFade;

    for (const m of entry.mats.all) {
      m.opacity = effFig;
      m.depthWrite = effFig > 0.82;
      if (m.color && m.userData.baseColor) {
        m.color.copy(m.userData.baseColor).multiply(tmpTint);
      }
    }
    entry.mats.shadow.opacity = 0.78 * effFig * fullBodyPull;

    // Subtle living breathing and relaxed stance sway.
    const breath = alive ? Math.sin(sec * 1.15) : 0;
    entry.person.scale.set(1 + breath * 0.0025, 1 + breath * 0.004, 1 + breath * 0.003);

    // Frame full standing person cleanly above bottom dock; on 60 cm close-up frame face & upper shoulders
    // cleanly on both desktop and iPhone (y ~ 86% of subject height).
    const focusY = entry.height * 0.86;
    const standY = entry.height * 0.45;
    entry.body.position.set(0, -focusY + (focusY - standY) * fullBodyPull, -0.05);
    entry.person.rotation.y = (0.12 + (alive ? Math.sin(sec * 0.22) * 0.03 : 0)) * fullBodyPull;
    return effFig;
  }

  return {getOrLoad, preload: getOrLoad, update, cache};
}
