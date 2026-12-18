// Pure 3D Asset Quality Rules for Pass C (zero DOM, zero Three.js dependencies):
//   1. Anatomical Skull & Ribcage Silhouette framing the NIH Visible Human Body Atlas
//   2. Rotation-minimizing-frame watertight closed-end tube buffer builder
//   3. Gap-free Molecular DNA rung & central H-bond coupler geometry specifications

export const ATLAS_FALLBACK_BOUNDS = {
  brain: {min: [-1.99, 22.30, -2.42], max: [2.03, 26.61, 2.38]},
  eyes: {min: [-1.38, 23.55, 1.72], max: [1.44, 24.36, 2.83]},
  lungs: {min: [-3.68, 11.38, -2.65], max: [3.97, 18.14, 2.95]},
  heart: {min: [-1.50, 4.98, -1.07], max: [2.40, 20.16, 2.73]},
  vertebrae: {min: [-1.46, 4.34, -3.35], max: [1.78, 22.49, 1.78]},
  skinHead: {min: [-2.69, 20.50, -2.62], max: [2.70, 27.00, 4.12]},
  skinTorso: {min: [-6.50, 10.50, -4.39], max: [6.49, 19.00, 4.34]},
};

function smooth(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function normVec3(v) {
  if (Array.isArray(v)) return [v[0], v[1], v[2]];
  return [v.x, v.y, v.z];
}

function normBox(b, fb) {
  if (!b || !b.min || !b.max) {
    return {min: [...fb.min], max: [...fb.max]};
  }
  return {min: normVec3(b.min), max: normVec3(b.max)};
}

function makeOrbitLoop(cx, cy, cz, rx, ry, count = 24) {
  const pts = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const sq = 1 + 0.06 * Math.cos(a * 4);
    const x = cx + Math.cos(a) * rx * sq;
    const y = cy + Math.sin(a) * ry * sq;
    const zCurve = -0.14 * Math.pow(Math.cos(a), 2) - 0.06 * Math.max(0, -Math.sin(a));
    pts.push([x, y, cz + zCurve]);
  }
  return pts;
}

export function computeSkullSpec(boxes = {}) {
  const brain = normBox(boxes.brain, ATLAS_FALLBACK_BOUNDS.brain);
  const eyes = normBox(boxes.eyes, ATLAS_FALLBACK_BOUNDS.eyes);

  const cx = (brain.min[0] + brain.max[0]) * 0.5;
  const cy = (brain.min[1] + brain.max[1]) * 0.5 + 0.08;
  const cz = (brain.min[2] + brain.max[2]) * 0.5 - 0.01;

  const rx = Math.max((brain.max[0] - brain.min[0]) * 0.5 + 0.36, 2.36);
  const ry = Math.max((brain.max[1] - brain.min[1]) * 0.5 + 0.24, 2.38);
  const rz = Math.max((brain.max[2] - brain.min[2]) * 0.5 + 0.16, 2.56);

  const eyeY = (eyes.min[1] + eyes.max[1]) * 0.5;
  const eyeZ = Math.max(eyes.max[2] - 0.22, 2.52);
  const eyeHalfSpan = Math.max(0.8, (eyes.max[0] - eyes.min[0]) * 0.5);
  const leftX = cx - eyeHalfSpan * 0.64;
  const rightX = cx + eyeHalfSpan * 0.64;

  const orbits = [
    {side: 'left', center: [leftX, eyeY, eyeZ], rx: 0.62, ry: 0.54, tubeRadius: 0.105, points: makeOrbitLoop(leftX, eyeY, eyeZ, 0.62, 0.54)},
    {side: 'right', center: [rightX, eyeY, eyeZ], rx: 0.62, ry: 0.54, tubeRadius: 0.105, points: makeOrbitLoop(rightX, eyeY, eyeZ, 0.62, 0.54)},
  ];

  const browArch = {
    radius: 0.12,
    points: [
      [cx - 1.82, eyeY + 0.12, eyeZ - 0.62],
      [cx - 1.48, eyeY + 0.44, eyeZ - 0.18],
      [cx - 0.92, eyeY + 0.58, eyeZ + 0.06],
      [cx - 0.40, eyeY + 0.56, eyeZ + 0.14],
      [cx, eyeY + 0.52, eyeZ + 0.16],
      [cx + 0.40, eyeY + 0.56, eyeZ + 0.14],
      [cx + 0.92, eyeY + 0.58, eyeZ + 0.06],
      [cx + 1.48, eyeY + 0.44, eyeZ - 0.18],
      [cx + 1.82, eyeY + 0.12, eyeZ - 0.62],
    ],
  };

  const nasalBridge = {
    radius: 0.10,
    points: [
      [cx, eyeY + 0.48, eyeZ + 0.14],
      [cx, eyeY + 0.24, eyeZ + 0.20],
      [cx, eyeY - 0.02, eyeZ + 0.28],
      [cx, eyeY - 0.28, eyeZ + 0.34],
      [cx, eyeY - 0.52, eyeZ + 0.32],
      [cx, eyeY - 0.72, eyeZ + 0.22],
    ],
  };

  const zygomaticArches = [-1, 1].map(side => ({
    side: side < 0 ? 'left' : 'right',
    radius: 0.10,
    points: [
      [cx + side * 1.46, eyeY - 0.46, eyeZ - 0.20],
      [cx + side * 1.76, eyeY - 0.50, eyeZ - 0.52],
      [cx + side * 2.02, eyeY - 0.52, eyeZ - 0.95],
      [cx + side * 2.16, eyeY - 0.52, 1.15],
      [cx + side * 2.16, eyeY - 0.48, 0.72],
      [cx + side * 2.14, eyeY - 0.44, 0.38],
      [cx + side * 2.10, eyeY - 0.40, 0.12],
    ],
  }));

  const maxillaArch = {
    radius: 0.12,
    points: [
      [cx - 1.46, eyeY - 0.88, eyeZ - 0.52],
      [cx - 1.24, eyeY - 1.14, eyeZ - 0.16],
      [cx - 0.88, eyeY - 1.24, eyeZ + 0.04],
      [cx - 0.44, eyeY - 1.28, eyeZ + 0.14],
      [cx, eyeY - 1.30, eyeZ + 0.18],
      [cx + 0.44, eyeY - 1.28, eyeZ + 0.14],
      [cx + 0.88, eyeY - 1.24, eyeZ + 0.04],
      [cx + 1.24, eyeY - 1.14, eyeZ - 0.16],
      [cx + 1.46, eyeY - 0.88, eyeZ - 0.52],
    ],
  };

  const mandible = {
    radius: 0.13,
    points: [
      [cx - 1.92, eyeY - 0.85, 0.35],
      [cx - 1.84, eyeY - 1.45, 0.60],
      [cx - 1.65, eyeY - 2.15, 0.95],
      [cx - 1.32, eyeY - 2.48, 1.48],
      [cx - 0.92, eyeY - 2.68, 2.02],
      [cx - 0.46, eyeY - 2.80, eyeZ - 0.08],
      [cx, eyeY - 2.85, eyeZ + 0.16],
      [cx + 0.46, eyeY - 2.80, eyeZ - 0.08],
      [cx + 0.92, eyeY - 2.68, 2.02],
      [cx + 1.32, eyeY - 2.48, 1.48],
      [cx + 1.65, eyeY - 2.15, 0.95],
      [cx + 1.84, eyeY - 1.45, 0.60],
      [cx + 1.92, eyeY - 0.85, 0.35],
    ],
  };

  return {
    cranium: {center: [cx, cy, cz], radii: [rx, ry, rz]},
    orbits,
    browArch,
    nasalBridge,
    zygomaticArches,
    maxillaArch,
    mandible,
  };
}

function sternumZAtY(y) {
  const t = Math.min(1, Math.max(0, (18.35 - y) / (18.35 - 12.75)));
  return 2.84 + Math.sin(t * Math.PI * 0.85) * 0.36;
}

export function computeRibcageSpec(boxes = {}) {
  const lungs = normBox(boxes.lungs, ATLAS_FALLBACK_BOUNDS.lungs);
  const heart = normBox(boxes.heart, ATLAS_FALLBACK_BOUNDS.heart);
  const vertebrae = normBox(boxes.vertebrae, ATLAS_FALLBACK_BOUNDS.vertebrae);

  const cx = (lungs.min[0] + lungs.max[0]) * 0.5;
  const lungHalfX = (lungs.max[0] - lungs.min[0]) * 0.5;
  const minAnteriorZ = Math.max(lungs.max[2], heart.max[2]) + 0.14;
  const zPeak = Math.min(3.26, Math.max(3.16, minAnteriorZ + 0.08));

  const sternumPts = [];
  const sternumN = 9;
  for (let i = 0; i < sternumN; i++) {
    const t = i / (sternumN - 1);
    const y = 18.35 - t * (18.35 - 12.75);
    const z = Math.max(sternumZAtY(y), minAnteriorZ - (1 - Math.sin(t * Math.PI)) * 0.24);
    sternumPts.push([cx, y, z]);
  }
  const sternum = {
    points: sternumPts,
    radii: [0.32, 0.28, 0.24, 0.23, 0.22, 0.21, 0.19, 0.16, 0.12],
  };

  const clavicles = [-1, 1].map(side => ({
    side: side < 0 ? 'left' : 'right',
    radius: 0.14,
    points: [
      [cx + side * 0.32, 18.38, 2.78],
      [cx + side * 1.05, 18.54, 2.94],
      [cx + side * 1.90, 18.62, 2.76],
      [cx + side * 2.75, 18.64, 2.24],
      [cx + side * 3.55, 18.66, 1.56],
      [cx + side * 4.22, 18.70, 0.92],
      [cx + side * 4.75, 18.75, 0.35],
    ],
  }));

  const spineCenterZ = Math.min(-2.1, (vertebrae.min[2] + vertebrae.max[2]) * 0.5 - 1.35);
  const ribs = [];
  const sampleCount = 15;

  for (let pairIndex = 1; pairIndex <= 12; pairIndex++) {
    const f = (pairIndex - 1) / 11;
    const yBack = 18.10 - f * (18.10 - 10.85);
    const zBack = spineCenterZ + Math.sin(f * Math.PI) * -0.78 + (1 - f) * 0.18;

    const barrel = Math.sin(Math.pow(f, 0.72) * Math.PI);
    const rx = Math.max(2.65, (lungHalfX + 0.56) * (0.64 + 0.38 * barrel) + (pairIndex >= 5 && pairIndex <= 8 ? 0.12 : 0));
    const zFront = Math.min(zPeak, 2.84 + Math.sin(Math.min(1, f * 1.35) * Math.PI) * 0.38);

    const kind = pairIndex <= 7 ? 'true' : (pairIndex <= 10 ? 'false' : 'floating');
    const radius = pairIndex <= 7 ? 0.105 : (pairIndex <= 10 ? 0.095 : 0.085);

    for (const side of [-1, 1]) {
      const pts = [];
      const xBack = cx + side * 0.62;

      if (kind === 'true') {
        const yFront = yBack - (0.38 + pairIndex * 0.14);
        const xEnd = cx + side * 0.24;
        const zEnd = Math.max(sternumZAtY(yFront), minAnteriorZ - 0.04);
        for (let s = 0; s < sampleCount; s++) {
          const u = s / (sampleCount - 1);
          const theta = u * Math.PI;
          const lat = Math.sin(theta);
          const x = (1 - u) * xBack + u * xEnd + side * lat * (rx - 0.55);
          const z = zBack * (1 - u) + zEnd * u + Math.sin(theta * 0.85) * 0.35 + (u > 0.45 && u < 0.85 ? (zFront - zEnd) * Math.sin(((u - 0.45) / 0.4) * Math.PI) : 0);
          const dip = Math.sin(u * Math.PI) * (0.28 + f * 0.34);
          const y = yBack * (1 - u) + yFront * u - dip;
          pts.push([x, y, z]);
        }
      } else if (kind === 'false') {
        const k = pairIndex - 8;
        const yEnd = 12.85 - k * 0.55;
        const xEnd = cx + side * (0.45 + (pairIndex - 7) * 0.62);
        const zEnd = 3.10 - k * 0.14;
        for (let s = 0; s < sampleCount; s++) {
          const u = s / (sampleCount - 1);
          const theta = u * Math.PI * 0.92;
          const lat = Math.sin(theta);
          const x = (1 - u) * xBack + u * xEnd + side * lat * (rx - 0.72);
          const z = zBack * (1 - u) + zEnd * u + Math.sin(theta * 0.9) * 0.42;
          const dip = Math.sin(u * Math.PI) * 0.72;
          const y = yBack * (1 - u) + yEnd * u - dip;
          pts.push([x, y, z]);
        }
      } else {
        const isLast = pairIndex === 12;
        const arcAngle = isLast ? 1.15 : 1.50;
        const yEnd = yBack - (isLast ? 0.58 : 0.75);
        const xEnd = cx + side * (isLast ? 2.75 : 3.35);
        const zEnd = isLast ? -0.35 : 0.35;
        for (let s = 0; s < sampleCount; s++) {
          const u = s / (sampleCount - 1);
          const theta = u * arcAngle;
          const x = (1 - u) * xBack + u * xEnd + side * Math.sin(theta * 1.4) * (isLast ? 0.55 : 0.72);
          const z = zBack * (1 - u) + zEnd * u - Math.sin(u * Math.PI) * 0.25;
          const y = yBack * (1 - u) + yEnd * u - Math.sin(u * Math.PI) * 0.20;
          pts.push([x, y, z]);
        }
      }

      ribs.push({pairIndex, side, kind, radius, points: pts});
    }
  }

  return {sternum, clavicles, ribs};
}

export function skeletalSilhouetteOpacity(systemId, diveT, partKind = 'contour') {
  const diveFade = 1 - smooth(0.06, 0.44, diveT);
  let base;
  if (systemId === 'atlas') base = partKind === 'vault' ? 0.28 : 0.62;
  else if (systemId === 'skeletal') base = partKind === 'vault' ? 0.68 : 0.92;
  else if (systemId === 'nervous') base = partKind === 'vault' ? 0.16 : 0.34;
  else if (systemId === 'respiratory' || systemId === 'cardiovascular') base = partKind === 'vault' ? 0.10 : 0.24;
  else base = partKind === 'vault' ? 0.09 : 0.16;
  return base * diveFade;
}

function vSub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function vAdd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function vScale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
function vDot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function vCross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function vNorm(a, fallback = [0, 1, 0]) {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [...fallback];
}

export function buildClosedTubeBuffers(points, radiusAt, radialSegs = 12, capRings = 3) {
  const pts = points.map(normVec3);
  if (pts.length < 2) throw new Error('buildClosedTubeBuffers requires at least 2 points');
  const rSegs = Math.max(5, Math.round(radialSegs));
  const cRings = Math.max(2, Math.round(capRings));
  const getRadius = typeof radiusAt === 'function'
    ? u => Math.max(1e-5, Number(radiusAt(u)))
    : () => Math.max(1e-5, Number(radiusAt));

  // Compute unit tangents at each centerline point.
  const tangents = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    tangents.push(vNorm(vSub(next, prev), i > 0 ? tangents[i - 1] : [0, 1, 0]));
  }

  // Parallel-transport frames (T, N, B) with B = T x N.
  const normals = [];
  const binormals = [];
  const t0 = tangents[0];
  const ref = Math.abs(t0[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let n = vNorm(vCross(ref, t0), [1, 0, 0]);
  let b = vNorm(vCross(t0, n), [0, 0, 1]);
  normals.push(n);
  binormals.push(b);

  for (let i = 1; i < pts.length; i++) {
    const ti = tangents[i];
    const proj = vSub(n, vScale(ti, vDot(n, ti)));
    const len = Math.hypot(proj[0], proj[1], proj[2]);
    n = len > 1e-6 ? vScale(proj, 1 / len) : vNorm(vCross(b, ti), n);
    b = vNorm(vCross(ti, n), b);
    normals.push(n);
    binormals.push(b);
  }

  // Assemble ordered ring sequence along [start dome rings, body rings, end dome rings].
  const rings = [];
  const rStart = getRadius(0);
  const tStart = tangents[0];
  const nStart = normals[0];
  const bStart = binormals[0];
  for (let k = 1; k < cRings; k++) {
    const phi = ((cRings - k) / cRings) * (Math.PI * 0.5);
    const sinP = Math.sin(phi), cosP = Math.cos(phi);
    rings.push({
      center: vAdd(pts[0], vScale(tStart, -rStart * sinP)),
      r: rStart * cosP,
      n: nStart,
      b: bStart,
      t: tStart,
      axialSin: -sinP,
      radialCos: cosP,
    });
  }

  for (let i = 0; i < pts.length; i++) {
    const u = i / (pts.length - 1);
    rings.push({
      center: pts[i],
      r: getRadius(u),
      n: normals[i],
      b: binormals[i],
      t: tangents[i],
      axialSin: 0,
      radialCos: 1,
    });
  }

  const last = pts.length - 1;
  const rEnd = getRadius(1);
  const tEnd = tangents[last];
  const nEnd = normals[last];
  const bEnd = binormals[last];
  for (let k = 1; k < cRings; k++) {
    const phi = (k / cRings) * (Math.PI * 0.5);
    const sinP = Math.sin(phi), cosP = Math.cos(phi);
    rings.push({
      center: vAdd(pts[last], vScale(tEnd, rEnd * sinP)),
      r: rEnd * cosP,
      n: nEnd,
      b: bEnd,
      t: tEnd,
      axialSin: sinP,
      radialCos: cosP,
    });
  }

  const posArr = [];
  const norArr = [];
  const uvArr = [];
  const idxArr = [];

  const pushVertex = (p, nor, u, v) => {
    posArr.push(p[0], p[1], p[2]);
    norArr.push(nor[0], nor[1], nor[2]);
    uvArr.push(u, v);
  };

  // Start pole (vertex 0)
  const pStart = vAdd(pts[0], vScale(tStart, -rStart));
  pushVertex(pStart, vScale(tStart, -1), 0, 0.5);

  const ringStride = rSegs + 1;
  const totalSlices = rings.length + 1;
  for (let i = 0; i < rings.length; i++) {
    const ring = rings[i];
    const u = (i + 1) / totalSlices;
    for (let j = 0; j <= rSegs; j++) {
      const v = j / rSegs;
      const theta = v * Math.PI * 2;
      const cosT = Math.cos(theta), sinT = Math.sin(theta);
      const radialDir = vAdd(vScale(ring.n, cosT), vScale(ring.b, sinT));
      const p = vAdd(ring.center, vScale(radialDir, ring.r));
      const nor = vNorm(vAdd(vScale(radialDir, ring.radialCos), vScale(ring.t, ring.axialSin)), radialDir);
      pushVertex(p, nor, u, v);
    }
  }

  // End pole (last vertex)
  const endPoleIdx = 1 + rings.length * ringStride;
  const pEnd = vAdd(pts[last], vScale(tEnd, rEnd));
  pushVertex(pEnd, tEnd, 1, 0.5);

  // Start cap fan: CCW outward (-T_0)
  const firstRingStart = 1;
  for (let j = 0; j < rSegs; j++) {
    idxArr.push(0, firstRingStart + j + 1, firstRingStart + j);
  }

  // Body + dome quad strips: CCW outward
  for (let i = 0; i < rings.length - 1; i++) {
    const rowA = 1 + i * ringStride;
    const rowB = 1 + (i + 1) * ringStride;
    for (let j = 0; j < rSegs; j++) {
      const a = rowA + j;
      const bV = rowA + j + 1;
      const c = rowB + j + 1;
      const d = rowB + j;
      idxArr.push(a, bV, c);
      idxArr.push(a, c, d);
    }
  }

  // End cap fan: CCW outward (+T_end)
  const lastRingStart = 1 + (rings.length - 1) * ringStride;
  for (let j = 0; j < rSegs; j++) {
    idxArr.push(endPoleIdx, lastRingStart + j, lastRingStart + j + 1);
  }

  return {
    positions: new Float32Array(posArr),
    normals: new Float32Array(norArr),
    uvs: new Float32Array(uvArr),
    indices: new Uint32Array(idxArr),
  };
}

export function pseudopodiaRadiusProfile(u, baseRadius = 1.32) {
  const t = Math.min(1, Math.max(0, u));
  return baseRadius * (1.0 - 0.56 * t + 0.12 * Math.sin(t * Math.PI));
}

export function beanMitoRadiusProfile(u, baseRadius = 0.34) {
  const t = Math.min(1, Math.max(0, u));
  return baseRadius * (0.76 + 0.24 * Math.sin(t * Math.PI));
}

export const DNA_HELIX_RADIUS = 0.96;

export function computeDnaRungSpec(helixRadius = DNA_HELIX_RADIUS) {
  const halfOverlap = 0.025;
  const length = helixRadius + halfOverlap;
  const center = (helixRadius - halfOverlap) * 0.5;
  return {
    helixRadius,
    overlap: halfOverlap * 2,
    rungA: {
      inner: -halfOverlap,
      outer: helixRadius,
      center,
      length,
      radiusTop: 0.064,
      radiusBottom: 0.056,
    },
    rungB: {
      inner: halfOverlap,
      outer: -helixRadius,
      center: -center,
      length,
      radiusTop: 0.062,
      radiusBottom: 0.050,
    },
    coupler: {
      center: 0,
      length: 0.14,
      radius: 0.062,
    },
    hbondSpan: 2.32,
  };
}
