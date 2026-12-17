// Space at the graphics bar (ADR 0049 item 6): planets as lit, textured spheres you can see at Solar System scale
// (drawn at least a few pixels across, with a soft glow in their colour), a glowing textured Sun, Saturn's rings,
// Earth with its night lights and clouds, the real sky (a Milky Way panorama in galactic coordinates) and a
// coloured Milky Way with a warm core, blue arms and dust lanes. Textures load the first time space is entered.
// Textures: Solar System Scope (CC BY 4.0, from NASA data), docs/legal/third-party-textures.md.
import {shownRadius, smooth, GAL_CENTRE_EQ, GAL_NORTH_EQ} from './look-rules.js';

const TEX = 'textures/';
export const PLANET_TEX = {Mercury: 'mercury', Venus: 'venus', Mars: 'mars', Jupiter: 'jupiter', Saturn: 'saturn', Uranus: 'uranus', Neptune: 'neptune', Moon: 'moon'};
const MIN_PX = {planet: 8.5, giant: 10.5, ice: 9.2, earth: 9, moon: 4.5, sun: 15};
const BODY_MIN_PX = {Moon: MIN_PX.moon, Jupiter: MIN_PX.giant, Saturn: MIN_PX.giant, Uranus: MIN_PX.ice, Neptune: MIN_PX.ice};

function glowTexture(THREE) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,.5)'); gr.addColorStop(0.45, 'rgba(255,255,255,.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
}
// A star: a round, soft-edged dot (points are squares without a map).
function starTexture(THREE) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.32, 'rgba(255,255,255,.85)'); gr.addColorStop(0.6, 'rgba(255,255,255,.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}

export function initSpaceLook({THREE, renderer, sscene, sunPos, i2f}) {
  const loader = new THREE.TextureLoader(), pending = [];
  const lazy = (file, apply) => pending.push(() => loader.load(TEX + file, t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; apply(t); }));
  let loaded = false;
  const glowTex = glowTexture(THREE), starTex = starTexture(THREE);
  const bodies = []; // {mesh, r, minPx, glow}

  function glowSprite(color, opacity) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({map: glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity}));
    sscene.add(s); return s;
  }
  // A planet: lit by the Sun (the scene's point light), its texture loaded lazily, a soft glow that shows it from afar.
  function planet(name, r, color, pos) {
    const mat = new THREE.MeshStandardMaterial({color, roughness: 0.9, metalness: 0, emissive: color, emissiveIntensity: 0.34}); // self-glow keeps planet discs readable at Solar System scale
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
    mesh.rotation.x = Math.PI / 2; mesh.position.copy(pos); mesh.scale.setScalar(r); sscene.add(mesh);
    if (PLANET_TEX[name]) lazy(`${PLANET_TEX[name]}.jpg`, t => { mat.map = mat.emissiveMap = t; mat.color.set(0xffffff); mat.emissive.set(0xffffff); mat.needsUpdate = true; });
    const b = {name, mesh, r, minPx: BODY_MIN_PX[name] ?? MIN_PX.planet, glow: glowSprite(color, 0.68)};
    b.glow.position.copy(pos);
    if (name === 'Saturn') {
      const g = new THREE.RingGeometry(1.24, 2.27, 96, 1), uv = g.attributes.uv, p = g.attributes.position;
      for (let i = 0; i < uv.count; i++) { const d = Math.hypot(p.getX(i), p.getY(i)); uv.setXY(i, (d - 1.24) / (2.27 - 1.24), 0.5); }
      const rm = new THREE.MeshBasicMaterial({color: 0xd9c7a0, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false});
      lazy('saturn-ring.png', t => { rm.map = t; rm.color.set(0xffffff); rm.needsUpdate = true; });
      const ring = new THREE.Mesh(g, rm); ring.rotation.x = 0.47; mesh.add(ring); // a tilt that shows the rings open
    }
    bodies.push(b); return b;
  }

  // Earth: day, night lights on the dark side, clouds, a thin blue rim; the Sun direction is fixed for the session.
  const sunDir = sunPos.clone().normalize();
  const earthUniforms = {day: {value: null}, night: {value: null}, clouds: {value: null}, sunDir: {value: sunDir}, ready: {value: 0}};
  const earthMat = new THREE.ShaderMaterial({
    uniforms: earthUniforms,
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vView;
      void main() { vUv = uv; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0);
        vView = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform sampler2D day, night, clouds; uniform vec3 sunDir; uniform float ready; varying vec2 vUv; varying vec3 vN; varying vec3 vView;
      void main() {
        float l = dot(normalize(vN), sunDir), lit = smoothstep(-0.12, 0.25, l);
        vec3 d = ready > 0.5 ? texture2D(day, vUv).rgb : vec3(0.16, 0.32, 0.55);
        vec3 n = ready > 0.5 ? texture2D(night, vUv).rgb * 1.8 : vec3(0.0);
        float c = ready > 0.5 ? smoothstep(0.16, 0.85, texture2D(clouds, vUv).r) : 0.0;
        vec3 col = mix(n * (1.0 - c * 0.8), mix(d, vec3(1.0), c * 0.9) * (0.25 + 0.95 * max(l, 0.0)), lit);
        float rim = pow(1.0 - max(dot(normalize(vN), vView), 0.0), 3.0);
        col += vec3(0.3, 0.55, 1.0) * rim * (0.15 + 0.85 * lit);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  for (const [k, f] of [['day', 'earth-day.jpg'], ['night', 'earth-night.jpg'], ['clouds', 'earth-clouds.jpg']])
    lazy(f, t => { earthUniforms[k].value = t; if (earthUniforms.day.value && earthUniforms.night.value && earthUniforms.clouds.value) earthUniforms.ready.value = 1; });
  const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 48), earthMat);
  earth.rotation.x = Math.PI / 2; earth.scale.setScalar(6371000); sscene.add(earth); // three's sphere poles on Y; Earth-fixed poles on Z
  const earthBody = {name: 'Earth', mesh: earth, r: 6371000, minPx: MIN_PX.earth, glow: glowSprite(0x6fb0ff, 0.6)};
  bodies.push(earthBody);

  // The Sun: a textured, over-bright disc, a tight white-gold glow and a wide soft halo (bloom without a post pass).
  const sunMat = new THREE.MeshBasicMaterial({color: 0xfff1c9});
  lazy('sun.jpg', t => { sunMat.map = t; sunMat.color.setRGB(1.6, 1.35, 1.0); sunMat.needsUpdate = true; });
  const sun = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), sunMat); sun.position.copy(sunPos); sun.scale.setScalar(6.957e8); sscene.add(sun);
  const sunBody = {name: 'Sun', mesh: sun, r: 6.957e8, minPx: MIN_PX.sun, glow: glowSprite(0xffd890, 1)};
  sunBody.glow.position.copy(sunPos);
  const halo = glowSprite(0xff9a40, 0.35); halo.position.copy(sunPos);
  bodies.push(sunBody);

  // The real sky around the camera: a Milky Way panorama (galactic coordinates) placed with the true galactic
  // centre and pole, rotated into this frame (Earth-fixed axes, i2f is Cesium's inertial-to-fixed matrix).
  const toFixedV = v => { const m = i2f; return new THREE.Vector3(m[0] * v.x + m[3] * v.y + m[6] * v.z, m[1] * v.x + m[4] * v.y + m[7] * v.z, m[2] * v.x + m[5] * v.y + m[8] * v.z).normalize(); };
  const gc = toFixedV(GAL_CENTRE_EQ), gn = toFixedV(GAL_NORTH_EQ);
  const skyGeo = new THREE.SphereGeometry(1, 48, 24);
  const skyUniforms = {map: {value: null}, opacity: {value: 0}};
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms, side: THREE.BackSide, depthWrite: false, depthTest: false, // opaque, drawn first (renderOrder): a backdrop
    vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    // Galactic l and b per pixel from the direction (look-rules.js galactic/skyUv, as a shader; no seam where l wraps).
    fragmentShader: `uniform sampler2D map; uniform float opacity; varying vec3 vDir;
      uniform vec3 gc, gn, gy;
      void main() {
        vec3 d = normalize(vDir); float l = atan(dot(d, gy), dot(d, gc)), b = asin(clamp(dot(d, gn), -1.0, 1.0));
        float v = 0.5 - b / 3.14159265359, u1 = fract(0.5 - l / 6.28318530718), u2 = fract(1.0 - l / 6.28318530718) - 0.5;
        // Mipmapped without a seam: take the u gradient from whichever copy of u does not jump where l wraps.
        bool w = fwidth(u1) > fwidth(u2) + 1e-6;
        vec3 c = textureGrad(map, vec2(u1, v), vec2(w ? dFdx(u2) : dFdx(u1), dFdx(v)), vec2(w ? dFdy(u2) : dFdy(u1), dFdy(v))).rgb;
        c = smoothstep(vec3(0.05), vec3(0.75), c) * 1.5; // a black floor hides the JPEG's dark-sky blocks
        gl_FragColor = vec4(c * opacity, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const gnO = gn.clone().addScaledVector(gc, -gn.dot(gc)).normalize();
  Object.assign(skyUniforms, {gc: {value: gc}, gn: {value: gnO}, gy: {value: new THREE.Vector3().crossVectors(gnO, gc)}});
  lazy('sky-milky-way.jpg', t => { t.anisotropy = 4; skyUniforms.map.value = t; });
  const sky = new THREE.Mesh(skyGeo, skyMat); sky.frustumCulled = false; sky.renderOrder = -10; sscene.add(sky);

  // The Milky Way from outside: a barred two-arm spiral with a warm bulge, blue-white arms with pink star-forming
  // knots, and dark dust lanes on the arms' inner edges (normal blending over the additive stars).
  function galaxy(n, origin, basis, radiusLy, twist, rnd, gauss, LY, {dust = true} = {}) {
    const [gx, gy, gz] = basis;
    const mk = (count, gen, blending, size, opacity, attenuate = false) => {
      const pos = new Float32Array(count * 3), col = new Float32Array(count * 3), c = new THREE.Color(), v = new THREE.Vector3();
      for (let i = 0; i < count; i++) { const [x, y, z, hex, k] = gen(); v.copy(gx).multiplyScalar(x).addScaledVector(gy, y).addScaledVector(gz, z); pos.set([v.x, v.y, v.z], i * 3); c.set(hex).multiplyScalar(k); col.set([c.r, c.g, c.b], i * 3); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const pts = new THREE.Points(g, new THREE.PointsMaterial({size, sizeAttenuation: attenuate, map: starTex, vertexColors: true, transparent: true, opacity, depthWrite: false, blending}));
      pts.position.copy(origin); sscene.add(pts); return pts;
    };
    const armPoint = () => {
      const arm = rnd() < 0.5 ? 0 : Math.PI, rr = (rnd() ** 0.6) * radiusLy;
      const theta = arm + Math.log(rr / 1500 + 1) * twist + gauss() * 0.26;
      return {rr, theta};
    };
    const stars = mk(n, () => {
      if (rnd() < 0.2) { // bulge and bar
        const r = Math.abs(gauss()) * radiusLy * 0.09, t = rnd() * Math.PI * 2, bar = 1 + 0.8 * Math.cos(2 * t);
        return [r * Math.cos(t) * bar * LY, r * Math.sin(t) * LY, gauss() * 1600 * LY, rnd() < 0.5 ? 0xffd9a0 : 0xffc27a, 1.1 + rnd() * 0.5];
      }
      const {rr, theta} = armPoint(), knot = rnd() < 0.05;
      const hex = knot ? 0xff7fb8 : rr < radiusLy * 0.3 ? 0xfff0d8 : rnd() < 0.6 ? 0xbcd2ff : 0xeef3ff;
      return [rr * Math.cos(theta) * LY, rr * Math.sin(theta) * LY, gauss() * 500 * LY, hex, knot ? 1.4 : 0.55 + rnd() * 0.6];
    }, THREE.AdditiveBlending, 2.6, 0.6);
    // A soft glow along the arms and over the bulge (large world-sized sprites): the arms read as light, not as dots.
    const haze = mk(Math.round(n * 0.05), () => {
      if (rnd() < 0.25) { const r = Math.abs(gauss()) * radiusLy * 0.07, t = rnd() * Math.PI * 2; return [r * Math.cos(t) * 1.5 * LY, r * Math.sin(t) * LY, 0, 0xffc98a, 0.5]; }
      const {rr, theta} = armPoint(); return [rr * Math.cos(theta) * LY, rr * Math.sin(theta) * LY, 0, rr < radiusLy * 0.3 ? 0xffe2b8 : 0x8fb0ff, 0.22];
    }, THREE.AdditiveBlending, 5200 * LY, 0.5, true);
    let lanes = null;
    if (dust) lanes = mk(Math.round(n * 0.22), () => {
      const {rr, theta} = armPoint(), t = theta - 0.22; // the inner, trailing edge of the arm
      return [rr * Math.cos(t) * LY, rr * Math.sin(t) * LY, gauss() * 250 * LY, 0x1a0c06, 1];
    }, THREE.NormalBlending, 1400 * LY, 0.35, true);
    if (lanes) lanes.renderOrder = 2;
    const core = glowSprite(0xffcf8a, 0.8); core.position.copy(origin); core.scale.setScalar(radiusLy * 0.55 * LY);
    return {stars, lanes, core, haze};
  }

  return {
    earth, sun, sky, planet, galaxy, bodies, starTex, glowSprite,
    // The first time space is shown: fetch the textures (about 1.4 MB for space).
    load() { if (loaded) return; loaded = true; for (const f of pending.splice(0)) f(); },
    get loaded() { return loaded; },
    frame(camPos, dist, L, fovy) {
      const H = renderer.domElement.clientHeight || innerHeight;
      const planetKeep = 1 - smooth(14.8, 16.0, L);
      const sunKeep = 1 - smooth(22.0, 23.0, L);
      for (const b of bodies) {
        const isSun = b === sunBody;
        const keep = isSun ? sunKeep : planetKeep;
        b.mesh.visible = keep > 0.01;
        if (b.glow) b.glow.visible = keep > 0.01;
        if (keep <= 0.01) continue;
        const d = Math.max(1, camPos.distanceTo(b.mesh.position));
        const minPx = (isSun ? b.minPx * (1 - 0.72 * smooth(16.5, 18.5, L)) : b.minPx) * keep;
        const shown = shownRadius(b.r, d, fovy, H, minPx); // a small marker, not a giant ball, across the galaxy
        b.mesh.scale.setScalar(shown);
        if (b.glow) {
          const metresPerPx = 2 * d * Math.tan(fovy / 2) / H, px = b.r / metresPerPx;
          b.glow.scale.setScalar(shown * (isSun ? 9 : 5.5));
          b.glow.material.opacity = (isSun ? 1 : 0.6) * keep * (1 - smooth(8, 40, px)) * (isSun ? 1 - 0.55 * smooth(16, 18, L) : 1 - smooth(14.5, 15.5, L));
        }
      }
      halo.scale.setScalar(Math.max(6.957e8 * 30, dist * 0.12)); halo.material.opacity = 0.35 * (1 - smooth(15.5, 17.5, L));
      sky.position.copy(camPos); sky.scale.setScalar(dist * 1e3);
      skyUniforms.opacity.value = skyUniforms.map.value ? 1 - smooth(18.5, 20.5, L) : 0;
    },
  };
}
