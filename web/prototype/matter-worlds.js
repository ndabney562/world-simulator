// Photorealistic Universal Matter 3D Renderer (Plant/Tree, Building/Concrete, Water, Rock/Soil)
// Built on real 1024px WebP Macro Photography & SEM/Cryo-EM PBR Relief Textures with
// True 3D Physical Infinite-Zoom Spatial Nesting (ZERO hard stencil circles, ZERO UV seams,
// ZERO plastic primitives):
//   - Macro (L > -2.22): High-subdivision 128x128 3D height-displaced photographic surface whose
//     natural central cavity (stomatal pore / concrete fracture / basalt pool / granite crevice)
//     organically dilates open as the camera dives in, revealing the 3D displaced SEM interior
//     physically nested behind it.
//   - Lumen (L = -1.65 to -2.22): Unified seamless 3D height-displaced SEM/microscopy relief bowl
//     with atmospheric depth particles (zero cylinder seams, zero circular cutouts).
//   - Micro/Crystalline (-7.5 <= L <= -2.22): 3D displaced cryo-EM chloroplast grana (Plant),
//     vitreous smoky-quartz & feldspar geode cavity (Rock), crystallographic SiO4 polyhedra over
//     SEM ettringite depth (Concrete), and dipolar H2O hydrogen-bond network (Water), before
//     handing off to deep-scales.js (L < -7.5).

import {matterById} from './matter-rules.js';
import {createTwilightEnv} from './hero-human.js';

function smooth(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function createSoftGlowTex(THREE) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  grad.addColorStop(0.28, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.68, 'rgba(255,255,255,0.10)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function createElectronCloudMaterial(THREE, coreHex, rimHex, opacity = 0.92) {
  return new THREE.ShaderMaterial({
    transparent: opacity < 0.99,
    depthWrite: opacity >= 0.85,
    uniforms: {
      uCore: {value: new THREE.Color(coreHex)},
      uRim: {value: new THREE.Color(rimHex)},
      uOpacity: {value: opacity},
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      uniform vec3 uCore;
      uniform vec3 uRim;
      uniform float uOpacity;
      void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(vViewDir);
        float ndv = clamp(dot(n, v), 0.0, 1.0);
        float fresnel = pow(1.0 - ndv, 2.2);
        vec3 lightDir = normalize(vec3(0.45, 0.72, 0.65));
        float wrap = clamp((dot(n, lightDir) + 0.55) / 1.55, 0.0, 1.0);
        vec3 col = uCore * (0.38 + 0.72 * wrap) + uRim * (0.18 + 0.88 * fresnel);
        gl_FragColor = vec4(col, uOpacity);
      }
    `,
  });
}

function loadPbrPair(THREE, loader, name) {
  const base = `./assets/matter/${name}`;
  const map = loader.load(`${base}.webp`);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const disp = loader.load(`${base}_disp.webp`);
  disp.anisotropy = 4;
  return {map, disp};
}

// Curved 3D photographic relief slab that gently recesses toward the central natural cavity
function createMacroReliefGeometry(THREE, size = 12.2, segs = 128, recessDepth = 0.55) {
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    const r = Math.hypot(x, y);
    const dome = -0.014 * r * r;
    const funnel = -recessDepth * Math.exp(-r * r * 1.05);
    pos.setZ(i, dome + funnel);
  }
  geo.computeVertexNormals();
  return geo;
}

// Seamless deep 3D concave relief bowl (ZERO UV seams, ZERO circular edges)
function createMicroReliefBowl(THREE, size = 12.6, segs = 144, bowlDepth = 1.65) {
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    const r = Math.hypot(x, y) / (size * 0.5);
    const z = bowlDepth * (r * r * 0.55 - 0.50);
    pos.setZ(i, z);
  }
  geo.computeVertexNormals();
  return geo;
}

// Organic soft-feathered radial aperture injected into MeshPhysicalMaterial so the natural
// stomatal pore / concrete fracture / water pool / granite crevice dilates open seamlessly
// into the 3D SEM world nested physically behind it (ZERO hard circle cut!).
function attachOrganicApertureShader(mat, uniformHolder) {
  mat.transparent = true;
  mat.onBeforeCompile = shader => {
    shader.uniforms.uApertureR = uniformHolder.uApertureR;
    shader.uniforms.uFeather = uniformHolder.uFeather;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vApUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvApUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vApUv;\nuniform float uApertureR;\nuniform float uFeather;')
      .replace(
        '#include <dithering_fragment>',
        `
        vec2 dp = vApUv - vec2(0.5);
        float ang = atan(dp.y, dp.x);
        float wobble = 1.0 + 0.08 * sin(ang * 5.0 + 0.6) + 0.05 * cos(ang * 9.0 - 0.4);
        float distC = length(dp) / wobble;
        if (uApertureR > 0.001) {
          float rimDark = smoothstep(uApertureR * 0.72, uApertureR + uFeather * 1.4, distC);
          gl_FragColor.rgb *= mix(0.42, 1.0, rimDark);
          float alphaMask = smoothstep(uApertureR, uApertureR + uFeather, distC);
          gl_FragColor.a *= alphaMask;
          if (gl_FragColor.a < 0.01) discard;
        }
        #include <dithering_fragment>
        `,
      );
  };
}

function buildMacroSpecimens(THREE, tex) {
  const specs = {};
  const configs = {
    plant:    {pair: tex.plant_macro,    roughness: 0.58, clearcoat: 0.20, disp: 0.34, bump: 0.14, recess: 0.42},
    concrete: {pair: tex.concrete_macro, roughness: 0.94, clearcoat: 0.0,  disp: 0.54, bump: 0.22, recess: 0.58},
    water:    {pair: tex.water_macro,    roughness: 0.14, clearcoat: 0.92, disp: 0.30, bump: 0.10, recess: 0.48},
    rock:     {pair: tex.rock_macro,     roughness: 0.86, clearcoat: 0.10, disp: 0.58, bump: 0.24, recess: 0.56},
  };

  for (const [id, cfg] of Object.entries(configs)) {
    const g = new THREE.Group();
    const uHolder = {uApertureR: {value: 0.0}, uFeather: {value: 0.06}};
    const geo = createMacroReliefGeometry(THREE, 12.2, 128, cfg.recess);
    const mat = new THREE.MeshPhysicalMaterial({
      map: cfg.pair.map,
      displacementMap: cfg.pair.disp,
      displacementScale: cfg.disp,
      displacementBias: -cfg.disp * 0.55,
      bumpMap: cfg.pair.disp,
      bumpScale: cfg.bump,
      roughness: cfg.roughness,
      clearcoat: cfg.clearcoat,
      clearcoatRoughness: id === 'water' ? 0.08 : 0.40,
      metalness: 0.02,
      envMapIntensity: 0.55,
    });
    attachOrganicApertureShader(mat, uHolder);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, 0, 0.0);
    g.add(mesh);

    specs[id] = {
      group: g,
      uniforms: uHolder,
      update(sec) {
        g.rotation.y = Math.sin(sec * 0.18) * 0.020;
        g.rotation.x = Math.cos(sec * 0.15) * 0.012;
      },
    };
  }
  return specs;
}

function buildLumenInteriors(THREE, tex, glowTex) {
  const interiors = {};
  const cfgMap = {
    mesophyll:       {pair: tex.plant_lumen,    roughness: 0.72, disp: 0.85, ptCol: 0x86efac, ptOpacity: 0.52},
    cement_pore:     {pair: tex.concrete_lumen, roughness: 0.90, disp: 0.95, ptCol: 0xcbd5e1, ptOpacity: 0.34},
    aqua_diatom:     {pair: tex.water_lumen,    roughness: 0.22, disp: 0.55, ptCol: 0x7dd3fc, ptOpacity: 0.58},
    soil_mycorrhiza: {pair: tex.rock_lumen,     roughness: 0.88, disp: 0.90, ptCol: 0xfde68a, ptOpacity: 0.40},
  };

  for (const [kind, cfg] of Object.entries(cfgMap)) {
    const g = new THREE.Group();

    // Single seamless high-res 3D height-displaced SEM relief bowl (zero cylinder seam, zero circular rim!)
    const bowlGeo = createMicroReliefBowl(THREE, 9.6, 144, 1.45);
    const bowlMat = new THREE.MeshStandardMaterial({
      map: cfg.pair.map,
      displacementMap: cfg.pair.disp,
      displacementScale: cfg.disp,
      displacementBias: -cfg.disp * 0.48,
      bumpMap: cfg.pair.disp,
      bumpScale: 0.20,
      roughness: cfg.roughness,
      envMapIntensity: 0.58,
    });
    const bowl = new THREE.Mesh(bowlGeo, bowlMat);
    bowl.position.set(0, 0, -2.6);
    g.add(bowl);

    // Subtle drifting microscopic motes in foreground 3D parallax space
    const N = 32;
    const posArr = new Float32Array(N * 3);
    const meta = [];
    let s = kind.length * 131 + 17;
    const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < N; i++) {
      meta.push({a: rand() * 6.28, r: 0.3 + rand() * 2.2, z0: rand() * 2.2, sp: 0.14 + rand() * 0.20});
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    const pMat = new THREE.PointsMaterial({
      map: glowTex, color: cfg.ptCol, size: 0.085, transparent: true, opacity: cfg.ptOpacity,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const pts = new THREE.Points(pGeo, pMat);
    pts.frustumCulled = false;
    g.add(pts);

    interiors[kind] = {
      group: g,
      update(sec) {
        bowl.rotation.y = Math.sin(sec * 0.18) * 0.045;
        bowl.rotation.x = Math.cos(sec * 0.14) * 0.030;
        for (let i = 0; i < N; i++) {
          const d = meta[i];
          const a = d.a + sec * 0.16;
          posArr[i * 3] = Math.cos(a) * d.r;
          posArr[i * 3 + 1] = Math.sin(a) * d.r * 0.8;
          posArr[i * 3 + 2] = -0.6 - ((d.z0 + sec * d.sp) % 2.0);
        }
        pGeo.attributes.position.needsUpdate = true;
      },
    };
  }
  return interiors;
}

function buildMicroMatterWorlds(THREE, tex, glowTex) {
  const worlds = {};

  function addBond(parent, p1, p2, radius, mat) {
    const dir = new THREE.Vector3().subVectors(p2, p1);
    const len = dir.length();
    if (len < 1e-4) return;
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 10), mat);
    mesh.position.copy(p1).add(p2).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    parent.add(mesh);
  }

  function addDashedHBond(parent, p1, p2, mat) {
    const segs = 5;
    for (let k = 0; k < segs; k++) {
      const a = new THREE.Vector3().lerpVectors(p1, p2, (k + 0.18) / segs);
      const b = new THREE.Vector3().lerpVectors(p1, p2, (k + 0.72) / segs);
      addBond(parent, a, b, 0.013, mat);
    }
  }

  // 1. PLANT MICRO: Real Cryo-EM 3D Displaced Chloroplast Thylakoid Grana & Stroma Lamellae Relief
  {
    const g = new THREE.Group();
    const bowlGeo = createMicroReliefBowl(THREE, 11.4, 144, 1.35);
    const mat = new THREE.MeshPhysicalMaterial({
      map: tex.plant_micro.map,
      displacementMap: tex.plant_micro.disp,
      displacementScale: 0.92,
      displacementBias: -0.45,
      bumpMap: tex.plant_micro.disp,
      bumpScale: 0.22,
      roughness: 0.64,
      clearcoat: 0.14,
      sheen: 0.30,
      sheenColor: new THREE.Color(0x86efac),
      envMapIntensity: 0.55,
    });
    const relief = new THREE.Mesh(bowlGeo, mat);
    relief.position.set(0, 0, -0.4);
    g.add(relief);

    const N = 28;
    const pos = new Float32Array(N * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pMat = new THREE.PointsMaterial({
      map: glowTex, color: 0xd9f99d, size: 0.20, transparent: true, opacity: 0.52,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const pts = new THREE.Points(geo, pMat);
    pts.frustumCulled = false;
    g.add(pts);

    worlds.plant = {
      group: g,
      bgHex: 0x09160e,
      update(sec) {
        g.rotation.y = Math.sin(sec * 0.20) * 0.08;
        g.rotation.x = Math.cos(sec * 0.17) * 0.05;
        for (let i = 0; i < N; i++) {
          const a = i * 1.9 + sec * 0.35;
          const r = 1.4 + (i % 6) * 0.55;
          pos[i * 3] = Math.cos(a) * r;
          pos[i * 3 + 1] = Math.sin(sec * 0.7 + i) * 2.2;
          pos[i * 3 + 2] = 0.6 + (i % 4) * 0.45;
        }
        geo.attributes.position.needsUpdate = true;
      },
    };
  }

  // 2. CONCRETE MICRO: Crystallographic SiO4 Coordination Polyhedra + Luminous Fresnel Si/O/Ca over SEM C-S-H Depth
  {
    const g = new THREE.Group();
    const bgGeo = createMicroReliefBowl(THREE, 18.0, 48, 2.2);
    const bgMat = new THREE.MeshStandardMaterial({
      map: tex.concrete_lumen.map, roughness: 0.92, color: 0x383e48,
    });
    const bgMesh = new THREE.Mesh(bgGeo, bgMat);
    bgMesh.position.set(0, 0, -5.8);
    g.add(bgMesh);

    const lattice = new THREE.Group();
    g.add(lattice);
    const siMat = new THREE.MeshPhysicalMaterial({
      color: 0xf59e0b, emissive: 0x92400e, emissiveIntensity: 0.45,
      roughness: 0.18, metalness: 0.15, clearcoat: 0.85, envMapIntensity: 1.1,
    });
    const oMat = new THREE.MeshPhysicalMaterial({
      color: 0xdc2626, emissive: 0x7f1d1d, emissiveIntensity: 0.38,
      roughness: 0.22, metalness: 0.08, clearcoat: 0.75, envMapIntensity: 1.0,
    });
    const caMat = new THREE.MeshPhysicalMaterial({
      color: 0xcbd5e1, emissive: 0x334155, emissiveIntensity: 0.30,
      roughness: 0.20, metalness: 0.35, clearcoat: 0.80, envMapIntensity: 1.1,
    });
    const polyMat = new THREE.MeshPhysicalMaterial({
      color: 0x60a5fa, emissive: 0x172554, emissiveIntensity: 0.18,
      roughness: 0.18, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false,
    });
    const edgeMat = new THREE.LineBasicMaterial({color: 0x93c5fd, transparent: true, opacity: 0.40});
    const bondMat = new THREE.MeshStandardMaterial({color: 0xcbd5e1, roughness: 0.32, metalness: 0.25});

    const siGeo = new THREE.SphereGeometry(0.19, 24, 18);
    const oGeo = new THREE.SphereGeometry(0.14, 20, 14);
    const caGeo = new THREE.SphereGeometry(0.22, 24, 18);

    const tetDirs = [
      new THREE.Vector3(1, 1, 1).normalize(),
      new THREE.Vector3(-1, -1, 1).normalize(),
      new THREE.Vector3(-1, 1, -1).normalize(),
      new THREE.Vector3(1, -1, -1).normalize(),
    ];
    const tetVerts = tetDirs.map(d => d.clone().multiplyScalar(0.70));
    const tetIdx = [0, 1, 2, 0, 2, 3, 0, 3, 1, 1, 3, 2];
    const polyGeo = new THREE.BufferGeometry();
    const pArr = [];
    for (const idx of tetIdx) pArr.push(tetVerts[idx].x, tetVerts[idx].y, tetVerts[idx].z);
    polyGeo.setAttribute('position', new THREE.Float32BufferAttribute(pArr, 3));
    polyGeo.computeVertexNormals();
    const polyEdges = new THREE.EdgesGeometry(polyGeo);

    for (let ix = -1; ix <= 1; ix++) {
      for (let iy = -1; iy <= 1; iy++) {
        for (let iz = -1; iz <= 1; iz++) {
          if (Math.abs(ix) + Math.abs(iy) + Math.abs(iz) > 2) continue;
          const center = new THREE.Vector3(ix * 1.75, iy * 1.75, iz * 1.75);
          const unit = new THREE.Group();
          unit.position.copy(center);
          unit.add(new THREE.Mesh(siGeo, siMat));
          unit.add(new THREE.Mesh(polyGeo, polyMat));
          unit.add(new THREE.LineSegments(polyEdges, edgeMat));
          for (const v of tetVerts) {
            const o = new THREE.Mesh(oGeo, oMat);
            o.position.copy(v);
            unit.add(o);
            addBond(unit, new THREE.Vector3(0, 0, 0), v, 0.022, bondMat);
          }
          lattice.add(unit);
          if ((ix + iy + iz) % 2 === 0 && (ix !== 0 || iy !== 0 || iz !== 0)) {
            const ca = new THREE.Mesh(caGeo, caMat);
            ca.position.set(center.x + 0.88, center.y, center.z);
            lattice.add(ca);
          }
        }
      }
    }
    worlds.concrete = {
      group: g,
      bgHex: 0x0f131a,
      update(sec) {
        lattice.rotation.y = sec * 0.08;
        lattice.rotation.x = Math.sin(sec * 0.22) * 0.12;
      },
    };
  }

  // 3. WATER MICRO: 3D Tetrahedral H2O Dipolar Electron-Cloud Network + Dashed Glowing Hydrogen Bonds
  {
    const g = new THREE.Group();
    const oMat = createElectronCloudMaterial(THREE, 0x9f1239, 0xfda4af, 0.94);
    const hMat = createElectronCloudMaterial(THREE, 0xbae6fd, 0xffffff, 0.92);
    const haloMat = createElectronCloudMaterial(THREE, 0x0284c7, 0x7dd3fc, 0.16);
    const covMat = new THREE.MeshBasicMaterial({color: 0xe0f2fe, transparent: true, opacity: 0.70});
    const hBondMat = new THREE.MeshBasicMaterial({color: 0x38bdf8, transparent: true, opacity: 0.56});

    const oGeo = new THREE.SphereGeometry(0.24, 24, 18);
    const hGeo = new THREE.SphereGeometry(0.145, 18, 14);
    const haloGeo = new THREE.SphereGeometry(0.42, 20, 14);
    const halfAng = (104.5 * Math.PI / 180) * 0.5;
    const h1Local = new THREE.Vector3(Math.sin(halfAng) * 0.42, Math.cos(halfAng) * 0.42, 0);
    const h2Local = new THREE.Vector3(-Math.sin(halfAng) * 0.42, Math.cos(halfAng) * 0.42, 0);

    const nodes = [];
    let s = 777;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let ix = -1; ix <= 1; ix++) {
      for (let iy = -1; iy <= 1; iy++) {
        for (let iz = -1; iz <= 1; iz++) {
          const p = new THREE.Vector3(
            ix * 1.72 + (r() - 0.5) * 0.34,
            iy * 1.72 + (r() - 0.5) * 0.34,
            iz * 1.72 + (r() - 0.5) * 0.34,
          );
          const mol = new THREE.Group();
          mol.position.copy(p);
          mol.rotation.set(r() * 6.28, r() * 6.28, r() * 6.28);
          mol.add(new THREE.Mesh(oGeo, oMat));
          mol.add(new THREE.Mesh(haloGeo, haloMat));
          const h1 = new THREE.Mesh(hGeo, hMat); h1.position.copy(h1Local);
          const h2 = new THREE.Mesh(hGeo, hMat); h2.position.copy(h2Local);
          mol.add(h1, h2);
          addBond(mol, new THREE.Vector3(0, 0, 0), h1Local, 0.030, covMat);
          addBond(mol, new THREE.Vector3(0, 0, 0), h2Local, 0.030, covMat);
          g.add(mol);
          nodes.push({mol, basePos: p.clone(), ph: r() * 6.28});
        }
      }
    }
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        if (nodes[i].basePos.distanceTo(nodes[j].basePos) < 2.05) {
          addDashedHBond(g, nodes[i].basePos, nodes[j].basePos, hBondMat);
        }
      }
    }
    worlds.water = {
      group: g,
      bgHex: 0x051624,
      update(sec) {
        g.rotation.y = sec * 0.08;
        for (const n of nodes) {
          n.mol.position.y = n.basePos.y + Math.sin(sec * 1.8 + n.ph) * 0.055;
          n.mol.rotation.z += 0.003;
        }
      },
    };
  }

  // 4. ROCK MICRO: Real Museum Macro 3D Displaced Smoky-Quartz & Rose-Feldspar Geode Crystal Cluster
  {
    const g = new THREE.Group();
    const bowlGeo = createMicroReliefBowl(THREE, 11.4, 144, 1.55);
    const mat = new THREE.MeshPhysicalMaterial({
      map: tex.rock_micro.map,
      displacementMap: tex.rock_micro.disp,
      displacementScale: 1.05,
      displacementBias: -0.50,
      bumpMap: tex.rock_micro.disp,
      bumpScale: 0.24,
      roughness: 0.30,
      clearcoat: 0.62,
      clearcoatRoughness: 0.18,
      metalness: 0.06,
      envMapIntensity: 0.85,
    });
    const relief = new THREE.Mesh(bowlGeo, mat);
    relief.position.set(0, 0, -0.35);
    g.add(relief);

    worlds.rock = {
      group: g,
      bgHex: 0x140f0b,
      update(sec) {
        g.rotation.y = Math.sin(sec * 0.18) * 0.08;
        g.rotation.x = Math.cos(sec * 0.15) * 0.05;
      },
    };
  }

  return worlds;
}

export function initMatterWorlds({THREE, renderer}) {
  const env = createTwilightEnv(THREE, renderer);
  const cam = new THREE.PerspectiveCamera(55, 1, 0.02, 1200);

  // Unified Macro + Nested SEM Lumen Scene (true physical 3D depth, ZERO hard stencil edges!)
  const macroScene = new THREE.Scene();
  macroScene.environment = env;
  const keyLight = new THREE.DirectionalLight(0xfffaf2, 1.85);
  keyLight.position.set(12, 18, 28);
  const fillLight = new THREE.DirectionalLight(0xdbeafe, 0.72);
  fillLight.position.set(-16, -10, 18);
  const hemi = new THREE.HemisphereLight(0xf8fafc, 0x1e293b, 0.75);
  macroScene.add(keyLight, fillLight, hemi);

  const loader = new THREE.TextureLoader();
  const glowTex = createSoftGlowTex(THREE);
  const tex = {
    plant_macro:    loadPbrPair(THREE, loader, 'plant_macro'),
    concrete_macro: loadPbrPair(THREE, loader, 'concrete_macro'),
    water_macro:    loadPbrPair(THREE, loader, 'water_macro'),
    rock_macro:     loadPbrPair(THREE, loader, 'rock_macro'),
    plant_lumen:    loadPbrPair(THREE, loader, 'plant_lumen'),
    concrete_lumen: loadPbrPair(THREE, loader, 'concrete_lumen'),
    water_lumen:    loadPbrPair(THREE, loader, 'water_lumen'),
    rock_lumen:     loadPbrPair(THREE, loader, 'rock_lumen'),
    plant_micro:    loadPbrPair(THREE, loader, 'plant_micro'),
    rock_micro:     loadPbrPair(THREE, loader, 'rock_micro'),
  };

  const specimens = buildMacroSpecimens(THREE, tex);
  for (const s of Object.values(specimens)) {
    s.group.visible = false;
    macroScene.add(s.group);
  }

  const lumenInteriors = buildLumenInteriors(THREE, tex, glowTex);
  for (const entry of Object.values(lumenInteriors)) {
    entry.group.visible = false;
    macroScene.add(entry.group);
  }

  // ---- Deep Micro / Cellular / Crystalline Scene (-7.5 <= L <= -2.22) ----
  const microScene = new THREE.Scene();
  microScene.environment = env;
  microScene.fog = new THREE.FogExp2(0x09160e, 0.032);
  const mKey = new THREE.DirectionalLight(0xfffaf2, 1.75);
  mKey.position.set(10, 14, 22);
  const mFill = new THREE.DirectionalLight(0xbae6fd, 0.65);
  mFill.position.set(-12, -8, 14);
  const mHemi = new THREE.HemisphereLight(0xf8fafc, 0x0f172a, 0.78);
  microScene.add(mKey, mFill, mHemi);

  const microWorlds = buildMicroMatterWorlds(THREE, tex, glowTex);
  for (const w of Object.values(microWorlds)) {
    w.group.visible = false;
    microScene.add(w.group);
  }

  const focusCur = new THREE.Vector3();
  const straightDir = new THREE.Vector3(0, 0, -1);
  const effDir = new THREE.Vector3();
  let distCur = 8.5;

  function update(matterId, L, sec) {
    const mSpec = matterById(matterId);
    if (mSpec.id === 'human' || L < -7.5) return null;

    const p = mSpec.portal;
    const isMicro = L <= -2.22;

    if (!isMicro) {
      const diveT = Math.min(1, Math.max(0, (-0.38 - L) / 1.80));
      // Aperture stays closed at macro distance so the real stomatal pore / concrete fracture / basalt pool
      // is 100% intact, then organically dilates open (0 -> 0.55) as the camera flies physically through it!
      const openT = smooth(0.46, 0.92, diveT);
      for (const [id, sp] of Object.entries(specimens)) {
        const on = id === mSpec.id && openT < 0.99;
        sp.group.visible = on;
        if (on) {
          sp.uniforms.uApertureR.value = openT * 0.52;
          sp.uniforms.uFeather.value = 0.05 + openT * 0.08;
          sp.update(sec);
        }
      }

      for (const [kind, entry] of Object.entries(lumenInteriors)) {
        const on = kind === p.interiorKind && diveT > 0.40;
        entry.group.visible = on;
        if (on) entry.update(sec);
      }

      const intoLumen = smooth(0.55, 1.0, diveT);
      const focusPos = new THREE.Vector3(0, 0, -2.65 * intoLumen);
      const isPortrait = typeof innerWidth !== 'undefined' && typeof innerHeight !== 'undefined' && innerWidth < innerHeight;
      const baseDist = isPortrait ? 10.6 : 8.4;
      const idealDist = Math.max(2.35, baseDist * Math.pow(0.28, Math.pow(diveT, 1.02)));

      return {
        mode: 'macro',
        bgHex: diveT > 0.72 ? p.lumenBgHex : 0x0b0f17,
        focusPos,
        idealDist,
        diveT,
      };
    }

    for (const [id, w] of Object.entries(microWorlds)) {
      const on = id === mSpec.id;
      w.group.visible = on;
      if (on) w.update(sec);
    }
    const mw = microWorlds[mSpec.id];
    microScene.fog.color.setHex(mw.bgHex);
    const microT = Math.min(1, Math.max(0, (-2.22 - L) / 5.28));
    const isPortrait = typeof innerWidth !== 'undefined' && typeof innerHeight !== 'undefined' && innerWidth < innerHeight;
    const isRelief = mSpec.id === 'plant' || mSpec.id === 'rock';
    const startDist = isRelief ? (isPortrait ? 9.8 : 7.6) : (isPortrait ? 8.2 : 6.4);
    const idealDist = Math.max(isRelief ? 2.4 : 1.6, startDist * Math.pow(0.35, microT));
    return {
      mode: 'micro',
      bgHex: mw.bgHex,
      focusPos: new THREE.Vector3(0, 0, 0),
      idealDist,
      diveT: 0,
    };
  }

  function render(res, dir, up, pan, dt) {
    if (!res) return;
    const kCam = 1 - Math.exp(-Math.min(0.1, dt || 0.016) * 7.5);
    focusCur.lerp(res.focusPos, kCam);
    distCur += (res.idealDist - distCur) * kCam;

    const alignT = res.mode === 'macro' ? smooth(0.42, 0.82, res.diveT) : 0;
    effDir.copy(dir).lerp(straightDir, alignT).normalize();

    cam.aspect = innerWidth / innerHeight;
    const target = focusCur.clone().add(pan.clone().multiplyScalar(1 - alignT));
    cam.position.copy(target).addScaledVector(effDir, -distCur);
    cam.up.copy(up);
    cam.lookAt(target);
    cam.near = Math.max(0.02, distCur * 0.015);
    cam.far = 1200;
    cam.updateProjectionMatrix();

    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setClearColor(res.bgHex, 1);
    renderer.clear(true, true, true);

    if (res.mode === 'micro') {
      microScene.background = new THREE.Color(res.bgHex);
      renderer.render(microScene, cam);
    } else {
      macroScene.background = new THREE.Color(res.bgHex);
      renderer.render(macroScene, cam);
    }
    renderer.autoClear = prevAutoClear;
  }

  return {
    update,
    render,
    get dist() { return distCur; },
  };
}
