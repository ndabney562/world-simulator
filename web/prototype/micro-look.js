// The cell and virus scales at the graphics bar (ADR 0049 item 6): soft, translucent tissue instead of plastic spheres.
// Cells glow from inside (a wrap-lit body, a bright membrane rim, a darker nucleus seen through it, fine granules)
// and fade into the tissue's haze with depth; virions get a velvet sheen and a lit rim; slow floating particles give
// the fluid between cells depth at every zoom. Drawing only: the micro sim is untouched.

// A translucent cell body. Works on an InstancedMesh (per-instance matrix and colour) and on a plain mesh.
export function tissueMaterial(THREE, {opacity = 1, rim = 0xffe6ea, nucleus = 0x6a3f8f, nucleusAmount = 0.55} = {}) {
  const uniforms = {
    uColor: {value: new THREE.Color(0xf09aa0)}, uRim: {value: new THREE.Color(rim)}, uNucleus: {value: new THREE.Color(nucleus)},
    uNucleusAmount: {value: nucleusAmount}, uOpacity: {value: opacity},
    uFogColor: {value: new THREE.Color(0x3b1a20)}, uFogNear: {value: 1}, uFogFar: {value: 10},
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true,
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vLocal; varying vec3 vIC; varying float vDepth; varying vec3 vSeed;
      void main() {
        #ifdef USE_INSTANCING
          mat4 im = instanceMatrix;
        #else
          mat4 im = mat4(1.0);
        #endif
        vec4 mv = modelViewMatrix * im * vec4(position, 1.0);
        vN = normalize(normalMatrix * mat3(im) * normal);
        vV = normalize(-mv.xyz); vLocal = position; vDepth = -mv.z; vSeed = im[3].xyz;
        #ifdef USE_INSTANCING_COLOR
          vIC = instanceColor;
        #else
          vIC = vec3(1.0);
        #endif
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform vec3 uColor, uRim, uNucleus, uFogColor; uniform float uNucleusAmount, uOpacity, uFogNear, uFogFar;
      varying vec3 vN; varying vec3 vV; varying vec3 vLocal; varying vec3 vIC; varying float vDepth; varying vec3 vSeed;
      float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      float noise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
      void main() {
        vec3 n = normalize(vN), v = normalize(vV), ld = normalize(vec3(0.55, 0.7, 0.45));
        float ndv = clamp(dot(n, v), 0.0, 1.0), fres = pow(1.0 - ndv, 2.4);
        float wrap = clamp((dot(n, ld) + 0.45) / 1.45, 0.0, 1.0);
        vec3 base = uColor * vIC;
        float cyto = noise(vLocal * 4.0 + vSeed * 0.07) * 0.6 + noise(vLocal * 11.0 + vSeed * 0.13) * 0.4; // soft cytoplasm
        vec3 col = base * (0.36 + 0.78 * wrap) * (0.88 + 0.24 * cyto);
        // The nucleus, off-centre per cell and seen through the front of the body, with a soft edge and mottled chromatin.
        vec2 off = (vec2(hash(vSeed), hash(vSeed + 7.1)) - 0.5) * 0.36;
        float nr = length(vLocal.xy - off) / (0.4 + 0.08 * hash(vSeed + 3.3));
        float nuc = (1.0 - smoothstep(0.72, 1.0, nr)) * smoothstep(-0.2, 0.4, vLocal.z) * uNucleusAmount;
        vec3 nc = uNucleus * (0.75 + 0.35 * wrap) * (0.8 + 0.4 * noise(vLocal * 18.0 + vSeed));
        col = mix(col, nc, nuc * 0.85);
        col += base * 0.25 * (1.0 - ndv);                                       // light scattered inside
        col += uRim * fres * 0.7;                                                // the membrane's bright edge
        col += vec3(1.0, 0.95, 0.95) * pow(clamp(dot(reflect(-ld, n), v), 0.0, 1.0), 28.0) * 0.22; // a wet highlight
        float a = uOpacity * mix(0.62, 1.0, fres);
        col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, vDepth));      // the haze of the fluid between cells
        gl_FragColor = vec4(col, a);
        #include <colorspace_fragment>
      }`,
  });
  return mat;
}

// A virion's surface: a velvet sheen and a lit rim, so it reads as a soft particle, not a plastic ball.
export function virionMaterial(THREE) {
  const m = new THREE.MeshPhysicalMaterial({color: 0xffffff, roughness: 0.55, metalness: 0, sheen: 1, sheenRoughness: 0.45, sheenColor: new THREE.Color(0xffd6c8),
    clearcoat: 0.25, clearcoatRoughness: 0.5, emissive: 0x1a0505, vertexColors: true});
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { float f = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.2); totalEmissiveRadiance += diffuseColor.rgb * f * 0.7 + vec3(1.0, 0.92, 0.88) * f * 0.25; }`);
  };
  return m;
}

// Slow floating particles (proteins, debris) around the zoom centre at whatever scale is shown.
export function floaters(THREE, tex, n = 900) {
  let s = 31; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    pos.set([(r() - 0.5) * 3, (r() - 0.5) * 3, (r() - 0.5) * 3], i * 3);
    const k = 0.35 + r() * 0.65; col.set([k, k * (0.82 + r() * 0.1), k * (0.85 + r() * 0.12)], i * 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({map: tex, size: 1, sizeAttenuation: true, vertexColors: true, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending}));
  pts.frustumCulled = false;
  return {
    pts,
    // dist: camera distance to the zoom centre; the cloud spans about 3 x dist and drifts slowly.
    frame(centre, dist, t, opacity) {
      pts.position.copy(centre); pts.scale.setScalar(dist);
      pts.rotation.set(t * 0.00003, t * 0.00005, 0);
      pts.material.size = dist * 0.018; pts.material.opacity = opacity; pts.visible = opacity > 0.01;
    },
  };
}
