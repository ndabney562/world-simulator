// Microscopic & Anatomical Visual Shaders (Obsidian Bio-Scan + Dark-Field Fluorescence Microscopy).
// Provides cohesive, high-craft Fresnel subsurface shaders for both the Glass-Body anatomical host
// silhouette and the organic 3D cellular tissue, keeping one continuous visual language from orbit
// down to the virion at 60 fps on iPhone WebGL.

// Sculpted Obsidian Glass-Body shader for the Person anatomical silhouette.
// Deep translucent obsidian core with crisp physiological Fresnel rim, subtle volumetric contour
// shimmer, and zero cartoon flat-shading.
export function glassBodyMaterial(THREE, {
  core = 0x0a1324,
  rim = 0x67e8f9,
  accent = 0x38bdf8,
  opacity = 0.88,
} = {}) {
  const uniforms = {
    uCore: {value: new THREE.Color(core)},
    uRim: {value: new THREE.Color(rim)},
    uAccent: {value: new THREE.Color(accent)},
    uOpacity: {value: opacity},
    uTime: {value: 0},
    uPulse: {value: 0},
  };
  return new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: true,
    vertexShader: `
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vW;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        vW = position;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uCore, uRim, uAccent;
      uniform float uOpacity, uTime, uPulse;
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vW;
      void main() {
        vec3 n = normalize(vN);
        vec3 v = normalize(vV);
        vec3 keyL = normalize(vec3(0.45, 0.72, 0.55));
        vec3 rimL = normalize(vec3(-0.65, 0.35, -0.65));

        float ndv = clamp(dot(n, v), 0.0, 1.0);
        float fres = pow(1.0 - ndv, 2.35);
        float tightRim = pow(1.0 - ndv, 4.5);
        float keyDiff = clamp((dot(n, keyL) + 0.35) / 1.35, 0.0, 1.0);
        float backRim = pow(clamp(dot(n, rimL) * 0.5 + 0.5, 0.0, 1.0), 2.0) * (1.0 - ndv);

        // Subtle volumetric horizontal scan contours (whisper-quiet, anatomical precision).
        float scan = 0.5 + 0.5 * sin(vW.y * 140.0 - uTime * 1.4);
        float contour = smoothstep(0.86, 1.0, scan) * 0.08 * (0.35 + 0.65 * fres);

        // Specular sheen on the glass surface.
        float spec = pow(clamp(dot(reflect(-keyL, n), v), 0.0, 1.0), 36.0) * 0.28;

        vec3 col = uCore * (0.55 + 0.65 * keyDiff);
        col += uAccent * (fres * 0.52 + backRim * 0.25 + contour);
        col += uRim * (tightRim * (0.85 + 0.25 * uPulse) + spec * 0.45);
        col += vec3(0.92, 0.97, 1.0) * spec;

        // Translucent center so the internal cardiac/pulmonary core glows through naturally.
        float alpha = uOpacity * mix(0.42, 0.96, pow(1.0 - ndv, 1.45));
        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }`,
  });
}

// Luminous internal organ/vascular core shader (lungs, heart, arterial pathways inside the glass body).
export function organCoreMaterial(THREE, {color = 0x38bdf8, glow = 0x67e8f9, opacity = 0.65} = {}) {
  const uniforms = {
    uColor: {value: new THREE.Color(color)},
    uGlow: {value: new THREE.Color(glow)},
    uOpacity: {value: opacity},
    uPulse: {value: 0},
  };
  return new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor, uGlow;
      uniform float uOpacity, uPulse;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        float ndv = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
        float fres = pow(1.0 - ndv, 1.8);
        float core = pow(ndv, 1.6);
        vec3 col = uColor * (0.45 + 0.55 * core) + uGlow * (fres * 0.9 + uPulse * 0.35);
        float a = uOpacity * (0.28 + 0.72 * max(fres, core * 0.65)) * (0.82 + 0.28 * uPulse);
        gl_FragColor = vec4(col, a);
        #include <colorspace_fragment>
      }`,
  });
}

// Dark-field fluorescence translucent cell body with subtle organic membrane undulation.
// Works on both InstancedMesh (surrounding tissue layer) and plain meshes (focus cell / nucleus).
export function tissueMaterial(THREE, {opacity = 1, rim = 0x93c5fd, nucleus = 0x4c1d95, nucleusAmount = 0.58, wobble = 0.045} = {}) {
  const uniforms = {
    uColor: {value: new THREE.Color(0x2d4368)},
    uRim: {value: new THREE.Color(rim)},
    uNucleus: {value: new THREE.Color(nucleus)},
    uNucleusAmount: {value: nucleusAmount},
    uOpacity: {value: opacity},
    uTime: {value: 0},
    uWobble: {value: wobble},
    uFogColor: {value: new THREE.Color(0x070b14)},
    uFogNear: {value: 1},
    uFogFar: {value: 10},
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    vertexShader: `
      uniform float uTime, uWobble;
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vLocal;
      varying vec3 vIC;
      varying float vDepth;
      varying vec3 vSeed;
      void main() {
        #ifdef USE_INSTANCING
          mat4 im = instanceMatrix;
          vec3 seed = im[3].xyz;
        #else
          mat4 im = mat4(1.0);
          vec3 seed = vec3(1.7, 3.1, 2.3);
        #endif
        // Subtle organic membrane undulation so cells read as living membranes, not rigid spheres.
        float w1 = sin(position.x * 3.1 + seed.x * 0.17 + uTime * 0.85) * cos(position.y * 2.9 + seed.y * 0.13 - uTime * 0.7);
        float w2 = sin(position.z * 3.6 + seed.z * 0.21 + uTime * 0.6);
        vec3 displaced = position * (1.0 + uWobble * (w1 * 0.65 + w2 * 0.35));

        vec4 mv = modelViewMatrix * im * vec4(displaced, 1.0);
        vN = normalize(normalMatrix * mat3(im) * normal);
        vV = normalize(-mv.xyz);
        vLocal = displaced;
        vDepth = -mv.z;
        vSeed = seed;
        #ifdef USE_INSTANCING_COLOR
          vIC = instanceColor;
        #else
          vIC = vec3(1.0);
        #endif
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor, uRim, uNucleus, uFogColor;
      uniform float uNucleusAmount, uOpacity, uFogNear, uFogFar;
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vLocal;
      varying vec3 vIC;
      varying float vDepth;
      varying vec3 vSeed;
      float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      float noise(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }
      void main() {
        vec3 n = normalize(vN), v = normalize(vV), ld = normalize(vec3(0.5, 0.72, 0.48));
        float ndv = clamp(dot(n, v), 0.0, 1.0);
        float fres = pow(1.0 - ndv, 2.5);
        float rimSharp = pow(1.0 - ndv, 4.2);
        float wrap = clamp((dot(n, ld) + 0.4) / 1.4, 0.0, 1.0);
        vec3 base = uColor * vIC;

        // Fine cytoplasmic organelles & filament grain.
        float cyto = noise(vLocal * 4.5 + vSeed * 0.07) * 0.6 + noise(vLocal * 13.0 + vSeed * 0.13) * 0.4;
        vec3 col = base * (0.28 + 0.72 * wrap) * (0.82 + 0.34 * cyto);

        // Translucent internal nucleus visible through the membrane.
        vec2 off = (vec2(hash(vSeed), hash(vSeed + 7.1)) - 0.5) * 0.34;
        float nr = length(vLocal.xy - off) / (0.38 + 0.08 * hash(vSeed + 3.3));
        float nuc = (1.0 - smoothstep(0.68, 1.0, nr)) * smoothstep(-0.25, 0.42, vLocal.z) * uNucleusAmount;
        vec3 nc = uNucleus * (0.7 + 0.4 * wrap) * (0.82 + 0.36 * noise(vLocal * 16.0 + vSeed));
        col = mix(col, nc, nuc * 0.85);

        // Dark-field subsurface scatter + crisp bright glass membrane edge.
        col += base * 0.32 * (1.0 - ndv);
        col += uRim * (fres * 0.65 + rimSharp * 0.55);
        col += vec3(0.92, 0.96, 1.0) * pow(clamp(dot(reflect(-ld, n), v), 0.0, 1.0), 34.0) * 0.28;

        float a = uOpacity * mix(0.42, 0.98, pow(1.0 - ndv, 1.55));
        float fog = smoothstep(uFogNear, uFogFar, vDepth);
        col = mix(col, uFogColor, fog);
        a *= (1.0 - fog * 0.55);
        gl_FragColor = vec4(col, a);
        #include <colorspace_fragment>
      }`,
  });
  return mat;
}

// A virion's surface: velvet sheen + glowing fluorescence rim so every spike reads sharply against dark fluid.
export function virionMaterial(THREE) {
  const m = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.48, metalness: 0.05, sheen: 1, sheenRoughness: 0.4,
    sheenColor: new THREE.Color(0xffd6c8), clearcoat: 0.35, clearcoatRoughness: 0.4,
    emissive: 0x1a080c, vertexColors: true,
  });
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { float f = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.1); totalEmissiveRadiance += diffuseColor.rgb * f * 0.85 + vec3(1.0, 0.92, 0.9) * f * 0.3; }`);
  };
  return m;
}

// Slow floating particles (proteins, lipid vesicles) giving depth parallax in the bio-fluid.
export function floaters(THREE, tex, n = 900) {
  let s = 31; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    pos.set([(r() - 0.5) * 3.2, (r() - 0.5) * 3.2, (r() - 0.5) * 3.2], i * 3);
    const k = 0.25 + r() * 0.6;
    col.set([k * 0.72, k * 0.86, k * 1.0], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({
    map: tex, size: 1, sizeAttenuation: true, vertexColors: true,
    transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  pts.frustumCulled = false;
  return {
    pts,
    frame(centre, dist, t, opacity) {
      pts.position.copy(centre); pts.scale.setScalar(dist);
      pts.rotation.set(t * 0.000025, t * 0.00004, 0);
      pts.material.size = dist * 0.015; pts.material.opacity = opacity; pts.visible = opacity > 0.01;
    },
  };
}
