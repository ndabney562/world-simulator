// Grounded Biological & Anatomical Shaders (Human -> Macro Skin -> Subdermal Vessels -> Capillary -> Tissue -> Cell).
// Zero sci-fi holograms, zero scanlines, zero neon wireframes. Every scale uses physically-inspired
// subsurface scattering, organic micro-relief, and warm physiological lighting at 60 fps on iPhone WebGL.

// Realistic human skin shader with wrapped subsurface hemoglobin scattering and soft micro-pore specular.
export function humanSkinMaterial(THREE, {
  color = 0xd8a382,
  sss = 0xb84a39,
  opacity = 1,
} = {}) {
  const uniforms = {
    uColor: {value: new THREE.Color(color)},
    uSss: {value: new THREE.Color(sss)},
    uOpacity: {value: opacity},
  };
  return new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: true,
    vertexShader: `
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vPos;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        vPos = position;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor, uSss;
      uniform float uOpacity;
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vPos;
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
        vec3 n = normalize(vN);
        vec3 v = normalize(vV);
        vec3 keyL = normalize(vec3(0.48, 0.72, 0.56));
        vec3 fillL = normalize(vec3(-0.62, 0.25, 0.42));
        vec3 rimL = normalize(vec3(-0.35, 0.55, -0.75));

        float ndl = dot(n, keyL);
        float wrap = clamp((ndl + 0.35) / 1.35, 0.0, 1.0);
        float fill = clamp((dot(n, fillL) + 0.5) / 1.5, 0.0, 1.0);
        float ndv = clamp(dot(n, v), 0.0, 1.0);

        // Hemoglobin subsurface scatter warm glow right along the light terminator.
        float terminator = exp(-pow((ndl + 0.06) / 0.42, 2.0)) * 0.32;
        // Subtle organic skin micro-variation (pores & melanin mottling).
        float micro = (noise(vPos * 95.0) * 0.6 + noise(vPos * 240.0) * 0.4) - 0.5;
        vec3 base = uColor * (1.0 + micro * 0.07);

        // Soft oily skin specular + peach-fuzz grazing scatter.
        float spec = pow(clamp(dot(reflect(-keyL, n), v), 0.0, 1.0), 22.0) * 0.14 * (0.85 + 0.3 * micro);
        float peach = pow(1.0 - ndv, 3.0) * 0.16 * (0.4 + 0.6 * clamp(dot(n, rimL) * 0.5 + 0.5, 0.0, 1.0));

        vec3 col = base * (0.24 + 0.74 * wrap) + base * vec3(0.78, 0.86, 0.98) * fill * 0.24;
        col += uSss * terminator;
        col += vec3(1.0, 0.94, 0.88) * spec;
        col += mix(base, vec3(1.0, 0.92, 0.86), 0.5) * peach;

        gl_FragColor = vec4(col, uOpacity);
        #include <colorspace_fragment>
      }`,
  });
}

// Natural matte woven clothing shader (soft cotton/linen micro-weave, gentle grazing sheen).
export function humanFabricMaterial(THREE, {color = 0x334155, opacity = 1} = {}) {
  const uniforms = {
    uColor: {value: new THREE.Color(color)},
    uOpacity: {value: opacity},
  };
  return new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: true,
    vertexShader: `
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vPos;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        vPos = position;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vPos;
      void main() {
        vec3 n = normalize(vN);
        vec3 v = normalize(vV);
        vec3 keyL = normalize(vec3(0.48, 0.72, 0.56));
        vec3 fillL = normalize(vec3(-0.62, 0.25, 0.42));

        float wrap = clamp((dot(n, keyL) + 0.25) / 1.25, 0.0, 1.0);
        float fill = clamp((dot(n, fillL) + 0.45) / 1.45, 0.0, 1.0);
        float ndv = clamp(dot(n, v), 0.0, 1.0);

        // Subtle cross-hatch woven textile micro-texture.
        float weave = (sin(vPos.x * 380.0) * sin(vPos.y * 380.0)) * 0.035;
        vec3 base = uColor * (1.0 + weave);
        // Matte cotton grazing sheen (Oren-Nayar / velvet rim).
        float sheen = pow(1.0 - ndv, 3.2) * 0.18;

        vec3 col = base * (0.22 + 0.76 * wrap) + base * vec3(0.76, 0.84, 0.96) * fill * 0.22;
        col += mix(base, vec3(0.92, 0.94, 0.98), 0.35) * sheen;

        gl_FragColor = vec4(col, uOpacity);
        #include <colorspace_fragment>
      }`,
  });
}

// 3D Displaced Macro Skin Surface (L = -0.35 -> -1.9, 45 cm -> 1.2 cm).
// Procedural Voronoi polygonal epidermal ridges (Langer's lines), recessed hair-follicle pores,
// and warm translucent dermal scatter that opens seamlessly to reveal subdermal blood vessels.
export function macroSkinMaterial(THREE, {color = 0xd8a382, dermis = 0x8f2428} = {}) {
  const uniforms = {
    uColor: {value: new THREE.Color(color)},
    uDermis: {value: new THREE.Color(dermis)},
    uOpacity: {value: 0},
    uTranslucency: {value: 0},
    uTime: {value: 0},
  };
  return new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vV;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        // Gentle macro topographic undulation of real skin surface.
        float h = sin(position.x * 0.000045) * cos(position.y * 0.000045) * 1800.0
                + sin(position.x * 0.00018 + position.y * 0.00012) * 420.0;
        vec3 p = position + vec3(0.0, 0.0, h);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vV = normalize(-mv.xyz);
        vWorldPos = p;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor, uDermis;
      uniform float uOpacity, uTranslucency, uTime;
      varying vec2 vUv;
      varying vec3 vV;
      varying vec3 vWorldPos;

      vec2 hash2(vec2 p) {
        p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
        return fract(sin(p) * 43758.5453);
      }

      // Returns (distance to closest Voronoi edge = epidermal furrow, cell center dist = pore).
      vec2 voronoiSkin(vec2 x) {
        vec2 n = floor(x), f = fract(x);
        float md = 8.0, md2 = 8.0;
        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = hash2(n + g);
            vec2 r = g + o - f;
            float d = dot(r, r);
            if (d < md) { md2 = md; md = d; }
            else if (d < md2) { md2 = d; }
          }
        }
        float edge = sqrt(md2) - sqrt(md);
        return vec2(edge, sqrt(md));
      }

      float skinHeight(vec2 p) {
        // Two-scale epidermal micro-relief: primary polygonal plates (~1.8 mm) + fine secondary ridges (~0.5 mm).
        vec2 v1 = voronoiSkin(p * 0.00055);
        vec2 v2 = voronoiSkin(p * 0.00175 + vec2(4.2, 1.9));
        float furrow1 = smoothstep(0.0, 0.14, v1.x);
        float furrow2 = smoothstep(0.0, 0.18, v2.x);
        float pore = smoothstep(0.06, 0.22, v1.y);
        return (furrow1 * 0.65 + furrow2 * 0.35) * (0.78 + 0.22 * pore);
      }

      void main() {
        vec2 p = vWorldPos.xy;
        float eps = 240.0;
        float hC = skinHeight(p);
        float hX = skinHeight(p + vec2(eps, 0.0));
        float hY = skinHeight(p + vec2(0.0, eps));
        vec3 n = normalize(vec3((hC - hX) * 0.46, (hC - hY) * 0.46, 1.0));
        vec3 v = normalize(vV);
        vec3 keyL = normalize(vec3(0.45, 0.65, 0.62));

        float diff = clamp((dot(n, keyL) + 0.45) / 1.45, 0.0, 1.0);
        float spec = pow(clamp(dot(reflect(-keyL, n), v), 0.0, 1.0), 18.0) * 0.10 * hC;

        // Soft, supple living human skin: gentle rosy-warm micro-furrows (never harsh cracked mud).
        float blush = 0.5 + 0.5 * sin(p.x * 0.000035 + 1.1) * cos(p.y * 0.000035 - 0.7);
        vec3 furrowCol = mix(uColor * 0.82, uDermis * 0.92, 0.24);
        vec3 pillowCol = mix(uColor * 0.98, uColor * 1.08 + vec3(0.04, 0.015, 0.01), blush * 0.45);
        vec3 surf = mix(furrowCol, pillowCol, smoothstep(0.12, 0.82, hC));
        vec3 col = surf * (0.48 + 0.58 * diff) + vec3(1.0, 0.94, 0.90) * spec;

        // Subtle warm hemoglobin subsurface glow across the center as we dive deeper.
        vec3 backlit = mix(uDermis * 0.95, uColor * 0.88, 0.34) * (0.62 + 0.38 * hC);
        col = mix(col, backlit, uTranslucency * 0.76);

        float radial = length(p) / 95000.0;
        float windowOpen = (1.0 - smoothstep(0.05, 0.72, radial)) * uTranslucency;
        float alpha = uOpacity * (1.0 - windowOpen * 0.85);

        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }`,
  });
}

// 3D Subdermal Arteriole / Venule subsurface-scattering vessel shader.
export function vesselMaterial(THREE, {color = 0x991b1b, glow = 0xdc2626, opacity = 0} = {}) {
  const uniforms = {
    uColor: {value: new THREE.Color(color)},
    uGlow: {value: new THREE.Color(glow)},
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
      varying vec3 vPos;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        vPos = position;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor, uGlow;
      uniform float uOpacity, uTime, uPulse;
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vPos;
      void main() {
        vec3 n = normalize(vN);
        vec3 v = normalize(vV);
        vec3 keyL = normalize(vec3(0.45, 0.65, 0.62));
        float ndv = clamp(dot(n, v), 0.0, 1.0);
        float wrap = clamp((dot(n, keyL) + 0.35) / 1.35, 0.0, 1.0);
        float fres = pow(1.0 - ndv, 2.2);
        // Subtle systolic arterial wave travelling along the vessel.
        float wave = 0.5 + 0.5 * sin(length(vPos.xy) * 0.00018 - uTime * 3.8);
        float spec = pow(clamp(dot(reflect(-keyL, n), v), 0.0, 1.0), 42.0) * 0.36;

        vec3 col = uColor * (0.28 + 0.72 * wrap);
        col += uGlow * (fres * 0.55 + (0.14 + 0.22 * uPulse) * wave * (0.4 + 0.6 * ndv));
        col += vec3(1.0, 0.88, 0.88) * spec;

        gl_FragColor = vec4(col, uOpacity);
        #include <colorspace_fragment>
      }`,
  });
}

// Organic Capillary Lumen Wall shader (rendered inside the vessel tunnel at L = -1.8 -> -3.6).
export function capillaryWallMaterial(THREE) {
  const uniforms = {
    uColor: {value: new THREE.Color(0x5c111d)},
    uRim: {value: new THREE.Color(0xdc3852)},
    uOpacity: {value: 0},
    uTime: {value: 0},
  };
  return new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    vertexShader: `
      uniform float uTime;
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vPos;
      void main() {
        // Organic pulsing endothelial lumen ridges.
        float rib = sin(position.z * 0.014 + uTime * 1.4) * 14.0 + cos(atan(position.y, position.x) * 6.0 + position.z * 0.008) * 12.0;
        vec3 p = position + normalize(vec3(position.x, position.y, 0.0)) * rib;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        vPos = p;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor, uRim;
      uniform float uOpacity, uTime;
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vPos;
      void main() {
        vec3 n = normalize(-vN);
        vec3 v = normalize(vV);
        float ndv = clamp(dot(n, v), 0.0, 1.0);
        // Endothelial cobblestone cell relief along the inner capillary wall.
        float ang = atan(vPos.y, vPos.x);
        float cell = 0.5 + 0.5 * sin(ang * 12.0 + sin(vPos.z * 0.012) * 1.5) * cos(vPos.z * 0.014);
        float depthFade = smoothstep(-2400.0, -400.0, vPos.z) * (1.0 - smoothstep(1400.0, 2800.0, vPos.z));
        vec3 col = uColor * (0.48 + 0.52 * cell) + uRim * (pow(1.0 - ndv, 2.0) * 0.52 + cell * 0.14);
        gl_FragColor = vec4(col, uOpacity * depthFade * 0.72);
        #include <colorspace_fragment>
      }`,
  });
}

// Organic cristae-textured mitochondria shader (replaces plastic orange hot-dog capsules).
export function mitochondriaMaterial(THREE) {
  const uniforms = {
    uOuter: {value: new THREE.Color(0x9a3412)},
    uCristae: {value: new THREE.Color(0xfbbf24)},
    uOpacity: {value: 1},
  };
  return new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: true,
    vertexShader: `
      varying vec3 vN;
      varying vec3 vV;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uOuter, uCristae;
      uniform float uOpacity;
      varying vec3 vN;
      varying vec3 vV;
      varying vec2 vUv;
      void main() {
        vec3 n = normalize(vN);
        vec3 v = normalize(vV);
        vec3 keyL = normalize(vec3(0.45, 0.72, 0.52));
        float ndv = clamp(dot(n, v), 0.0, 1.0);
        float wrap = clamp((dot(n, keyL) + 0.35) / 1.35, 0.0, 1.0);
        float fres = pow(1.0 - ndv, 2.4);
        // Folded inner cristae striations visible through the translucent outer membrane.
        float bands = pow(0.5 + 0.5 * sin(vUv.x * 38.0 + sin(vUv.y * 12.0) * 0.8), 2.5);
        vec3 col = mix(uOuter * 0.55, uCristae * 0.88, bands * 0.62 * ndv) * (0.45 + 0.65 * wrap);
        col += uCristae * fres * 0.42;
        gl_FragColor = vec4(col, uOpacity * 0.90);
        #include <colorspace_fragment>
      }`,
  });
}

// Grounded biological translucent cell body with organic membrane undulation & chromatin grain.
// Works on both InstancedMesh (surrounding tissue layer) and plain meshes (focus cell / nucleus).
export function tissueMaterial(THREE, {opacity = 1, rim = 0xe2a8b8, nucleus = 0x5b2148, nucleusAmount = 0.58, wobble = 0.045} = {}) {
  const uniforms = {
    uColor: {value: new THREE.Color(0x3a2034)},
    uRim: {value: new THREE.Color(rim)},
    uNucleus: {value: new THREE.Color(nucleus)},
    uNucleusAmount: {value: nucleusAmount},
    uOpacity: {value: opacity},
    uTime: {value: 0},
    uWobble: {value: wobble},
    uFogColor: {value: new THREE.Color(0x14080e)},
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

        float cyto = noise(vLocal * 4.5 + vSeed * 0.07) * 0.6 + noise(vLocal * 13.0 + vSeed * 0.13) * 0.4;
        vec3 col = base * (0.28 + 0.72 * wrap) * (0.80 + 0.38 * cyto);

        vec2 off = (vec2(hash(vSeed), hash(vSeed + 7.1)) - 0.5) * 0.34;
        float nr = length(vLocal.xy - off) / (0.38 + 0.08 * hash(vSeed + 3.3));
        float nuc = (1.0 - smoothstep(0.68, 1.0, nr)) * smoothstep(-0.25, 0.42, vLocal.z) * uNucleusAmount;
        vec3 nc = uNucleus * (0.7 + 0.4 * wrap) * (0.82 + 0.36 * noise(vLocal * 16.0 + vSeed));
        col = mix(col, nc, nuc * 0.85);

        col += base * 0.32 * (1.0 - ndv);
        col += uRim * (fres * 0.62 + rimSharp * 0.48);
        col += vec3(0.98, 0.94, 0.96) * pow(clamp(dot(reflect(-ld, n), v), 0.0, 1.0), 34.0) * 0.24;

        float a = uOpacity * mix(0.46, 0.98, pow(1.0 - ndv, 1.55));
        float fog = smoothstep(uFogNear, uFogFar, vDepth);
        col = mix(col, uFogColor, fog);
        a *= (1.0 - fog * 0.55);
        gl_FragColor = vec4(col, a);
        #include <colorspace_fragment>
      }`,
  });
  return mat;
}

// A virion's surface: velvet sheen + glowing rim so every spike reads sharply against dark fluid.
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
    col.set([k * 0.92, k * 0.76, k * 0.82], i * 3);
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
