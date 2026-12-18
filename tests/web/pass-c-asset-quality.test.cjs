// Unit and topology tests for Pass C (3D Asset Quality):
//   1. Body Atlas skull & ribcage silhouette framing brain, eyes, lungs, and heart
//   2. Watertight closed-end cellular membrane tubes (2-manifold topology & positive volume)
//   3. Gap-free Molecular DNA rungs and central H-bond coupler geometry
'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const rulesUrl = pathToFileURL(path.resolve(__dirname, '../../web/prototype/asset-quality-rules.js')).href;
const readProto = name => fs.readFileSync(path.resolve(__dirname, '../../web/prototype', name), 'utf8');

function analyzeClosedManifold(buf) {
  const {positions, normals, uvs, indices} = buf;
  const vCount = positions.length / 3;
  assert.ok(vCount >= 8, 'mesh must have vertices');
  assert.equal(normals.length, positions.length, 'normals match positions');
  assert.equal(uvs.length, vCount * 2, 'uvs match vertex count');
  assert.ok(indices.length >= 12 && indices.length % 3 === 0, 'valid triangle index count');

  for (let i = 0; i < vCount; i++) {
    const px = positions[i * 3], py = positions[i * 3 + 1], pz = positions[i * 3 + 2];
    const nx = normals[i * 3], ny = normals[i * 3 + 1], nz = normals[i * 3 + 2];
    const u = uvs[i * 2], v = uvs[i * 2 + 1];
    assert.ok(Number.isFinite(px) && Number.isFinite(py) && Number.isFinite(pz), 'finite positions');
    const nLen = Math.hypot(nx, ny, nz);
    assert.ok(nLen >= 0.999 && nLen <= 1.001, `unit normal length ${nLen}`);
    assert.ok(u >= -1e-6 && u <= 1 + 1e-6 && v >= -1e-6 && v <= 1 + 1e-6, `valid UV (${u}, ${v})`);
  }

  // Spatial weld so seam vertices at theta=0 and theta=2pi share one topological ID
  const weldMap = new Map();
  const weldId = new Int32Array(vCount);
  for (let i = 0; i < vCount; i++) {
    const key = [
      Math.round(positions[i * 3] * 1e5),
      Math.round(positions[i * 3 + 1] * 1e5),
      Math.round(positions[i * 3 + 2] * 1e5),
    ].join(',');
    let id = weldMap.get(key);
    if (id === undefined) {
      id = weldMap.size;
      weldMap.set(key, id);
    }
    weldId[i] = id;
  }

  const directedCounts = new Map();
  const undirectedCounts = new Map();
  let signedVolume6 = 0;

  for (let t = 0; t < indices.length; t += 3) {
    const i0 = indices[t], i1 = indices[t + 1], i2 = indices[t + 2];
    const a = weldId[i0], b = weldId[i1], c = weldId[i2];
    assert.ok(a !== b && b !== c && c !== a, 'non-degenerate welded triangle');

    const edges = [[a, b], [b, c], [c, a]];
    for (const [u, v] of edges) {
      const dKey = `${u}->${v}`;
      directedCounts.set(dKey, (directedCounts.get(dKey) || 0) + 1);
      const uKey = u < v ? `${u}:${v}` : `${v}:${u}`;
      undirectedCounts.set(uKey, (undirectedCounts.get(uKey) || 0) + 1);
    }

    const ax = positions[i0 * 3], ay = positions[i0 * 3 + 1], az = positions[i0 * 3 + 2];
    const bx = positions[i1 * 3], by = positions[i1 * 3 + 1], bz = positions[i1 * 3 + 2];
    const cx = positions[i2 * 3], cy = positions[i2 * 3 + 1], cz = positions[i2 * 3 + 2];
    signedVolume6 += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }

  let openBoundaryEdges = 0;
  for (const [uKey, count] of undirectedCounts.entries()) {
    assert.equal(count, 2, `edge ${uKey} has manifold incidence 2 (got ${count})`);
  }
  for (const [dKey, count] of directedCounts.entries()) {
    assert.equal(count, 1, `directed half-edge ${dKey} appears once`);
    const [u, v] = dKey.split('->');
    if (directedCounts.get(`${v}->${u}`) !== 1) openBoundaryEdges++;
  }

  return {
    openBoundaryEdges,
    signedVolume: signedVolume6 / 6,
    weldedVertices: weldMap.size,
  };
}

test('Body Atlas skull silhouette encloses brain, frames eyes, and stays inside skin', async () => {
  const {ATLAS_FALLBACK_BOUNDS, computeSkullSpec} = await import(rulesUrl);
  const skull = computeSkullSpec();
  const brain = ATLAS_FALLBACK_BOUNDS.brain;
  const eyes = ATLAS_FALLBACK_BOUNDS.eyes;
  const skinHead = ATLAS_FALLBACK_BOUNDS.skinHead;

  const [cx, cy, cz] = skull.cranium.center;
  const [rx, ry, rz] = skull.cranium.radii;
  assert.ok(cx - rx < brain.min[0] && cx + rx > brain.max[0], 'cranium encloses brain X');
  assert.ok(cy - ry < brain.min[1] && cy + ry > brain.max[1], 'cranium encloses brain Y');
  assert.ok(cz - rz < brain.min[2] && cz + rz > brain.max[2], 'cranium encloses brain Z');
  assert.ok(cx - rx >= skinHead.min[0] && cx + rx <= skinHead.max[0], 'cranium inside head skin X');
  assert.ok(cy + ry <= skinHead.max[1], 'cranium crown inside head skin Y');
  assert.ok(cz - rz >= skinHead.min[2], 'cranium occiput inside head skin Z');

  assert.equal(skull.orbits.length, 2);
  const eyeCenterY = (eyes.min[1] + eyes.max[1]) * 0.5;
  for (const orb of skull.orbits) {
    assert.ok(orb.rx >= 0.50 && orb.ry >= 0.50, 'orbital rim wider than eyeball radius');
    assert.ok(Math.abs(orb.center[1] - eyeCenterY) < 0.1, 'orbital rim vertically centered on eyeballs');
    assert.ok(orb.points.length >= 16);
  }
  assert.ok(skull.orbits[0].center[0] < 0 && skull.orbits[1].center[0] > 0, 'left and right orbits straddle midline');

  const mandibleYs = skull.mandible.points.map(p => p[1]);
  const maxillaMinY = Math.min(...skull.maxillaArch.points.map(p => p[1]));
  assert.ok(Math.min(...mandibleYs) < maxillaMinY - 1.0, 'mandible chin extends below maxilla');
  for (const [x, y, z] of skull.mandible.points) {
    assert.ok(x >= skinHead.min[0] && x <= skinHead.max[0], 'mandible inside head skin X');
    assert.ok(y >= skinHead.min[1] && y <= skinHead.max[1], 'mandible inside head skin Y');
    assert.ok(z >= skinHead.min[2] && z <= skinHead.max[2], 'mandible inside head skin Z');
  }
});

test('Body Atlas ribcage frames lungs & heart with 24 anatomical ribs inside skin', async () => {
  const {ATLAS_FALLBACK_BOUNDS, computeRibcageSpec, skeletalSilhouetteOpacity} = await import(rulesUrl);
  const ribcage = computeRibcageSpec();
  const {lungs, heart, skinTorso} = ATLAS_FALLBACK_BOUNDS;

  assert.equal(ribcage.clavicles.length, 2);
  assert.equal(ribcage.ribs.length, 24);
  assert.equal(ribcage.ribs.filter(r => r.kind === 'true').length, 14);
  assert.equal(ribcage.ribs.filter(r => r.kind === 'false').length, 6);
  assert.equal(ribcage.ribs.filter(r => r.kind === 'floating').length, 4);

  const sternumMaxZ = Math.max(...ribcage.sternum.points.map(p => p[2]));
  assert.ok(sternumMaxZ > heart.max[2] && sternumMaxZ > lungs.max[2], 'sternum clears heart and lungs anteriorly');

  let minRibX = Infinity, maxRibX = -Infinity;
  for (const rib of ribcage.ribs) {
    for (const [x, y, z] of rib.points) {
      minRibX = Math.min(minRibX, x);
      maxRibX = Math.max(maxRibX, x);
      assert.ok(x >= skinTorso.min[0] && x <= skinTorso.max[0], 'rib inside torso skin X');
      assert.ok(y >= skinTorso.min[1] - 0.5 && y <= skinTorso.max[1], 'rib inside torso skin Y');
      assert.ok(z >= skinTorso.min[2] && z <= skinTorso.max[2], 'rib inside torso skin Z');
    }
  }
  assert.ok(minRibX < lungs.min[0] && maxRibX > lungs.max[0], 'lateral rib cage encloses both lungs');

  assert.ok(skeletalSilhouetteOpacity('atlas', 0.0, 'vault') > 0.2);
  assert.ok(skeletalSilhouetteOpacity('atlas', 0.0, 'contour') > 0.5);
  assert.ok(skeletalSilhouetteOpacity('skeletal', 0.0, 'contour') >= 0.85);
  assert.equal(skeletalSilhouetteOpacity('atlas', 0.44, 'vault'), 0);
  assert.equal(skeletalSilhouetteOpacity('atlas', 0.44, 'contour'), 0);
});

test('Cellular membrane and organelle closed tubes are watertight 2-manifolds with positive volume', async () => {
  const {buildClosedTubeBuffers, pseudopodiaRadiusProfile, beanMitoRadiusProfile, computeRibcageSpec} = await import(rulesUrl);

  const pseudoPts = [
    [6.6, 0, 0],
    [10.2, 0.8, 0.4],
    [13.8, 1.8, -0.3],
    [17.8, 1.0, 0.2],
  ];
  const pseudoTopo = analyzeClosedManifold(
    buildClosedTubeBuffers(pseudoPts, u => pseudopodiaRadiusProfile(u, 1.32), 12, 3),
  );
  assert.equal(pseudoTopo.openBoundaryEdges, 0, 'pseudopodia tube must have zero open boundary edges');
  assert.ok(pseudoTopo.signedVolume > 0, 'pseudopodia tube has positive outward enclosed volume');

  const mitoPts = [
    [-0.72, 0.14, 0],
    [-0.26, -0.12, 0.06],
    [0.26, -0.12, -0.05],
    [0.72, 0.15, 0],
  ];
  const mitoTopo = analyzeClosedManifold(
    buildClosedTubeBuffers(mitoPts, u => beanMitoRadiusProfile(u, 0.34), 12, 4),
  );
  assert.equal(mitoTopo.openBoundaryEdges, 0, 'mitochondrion tube must have zero open boundary edges');
  assert.ok(mitoTopo.signedVolume > 0, 'mitochondrion tube has positive outward enclosed volume');

  const actinPts = [[4.0, 0.2, 0.0], [6.5, 0.8, 0.5], [8.9, -0.4, 0.3]];
  const actinTopo = analyzeClosedManifold(buildClosedTubeBuffers(actinPts, 0.03, 6, 2));
  assert.equal(actinTopo.openBoundaryEdges, 0, 'actin tube must be closed');
  assert.ok(actinTopo.signedVolume > 0);

  const rib = computeRibcageSpec().ribs[4];
  const ribTopo = analyzeClosedManifold(buildClosedTubeBuffers(rib.points, rib.radius, 10, 2));
  assert.equal(ribTopo.openBoundaryEdges, 0, 'rib tube must be closed');
  assert.ok(ribTopo.signedVolume > 0);
});

test('Molecular DNA rungs overlap across center and attach cleanly into both backbones', async () => {
  const {DNA_HELIX_RADIUS, computeDnaRungSpec} = await import(rulesUrl);
  const spec = computeDnaRungSpec(DNA_HELIX_RADIUS);

  assert.ok(spec.rungA.inner < 0, 'rung A crosses center');
  assert.ok(spec.rungB.inner > 0, 'rung B crosses center');
  assert.ok(spec.overlap >= 0.04, 'overlap exceeds vertex shader displacement (0.02)');
  assert.ok(spec.rungA.outer >= DNA_HELIX_RADIUS, 'rung A seats inside Strand A backbone');
  assert.ok(spec.rungB.outer <= -DNA_HELIX_RADIUS, 'rung B seats inside Strand B backbone');
  assert.ok(Math.abs(spec.rungA.radiusBottom - spec.rungB.radiusBottom) >= 0.004, 'distinct inner radii prevent z-fighting');
  assert.ok(spec.coupler.radius > Math.max(spec.rungA.radiusBottom, spec.rungB.radiusBottom), 'coupler clears both inner tips');
  assert.ok(spec.hbondSpan * 0.5 > 1.3 - 0.32, 'G≡C hydrogen bonds connect cleanly into donor/acceptor atoms');
});

test('Runtime modules wire Pass C silhouette, closed cellular tubes, and DNA couplers cleanly', () => {
  const bioSrc = readProto('bio-systems.js');
  assert.match(bioSrc, /buildSkeletalSilhouette/);
  assert.match(bioSrc, /skeletalSilhouetteOpacity/);
  assert.doesNotMatch(bioSrc, /state\.organs\.push\([^)]*silhouette/);

  const microSrc = readProto('micro.js');
  assert.match(microSrc, /closedTubeGeometry\(/);
  assert.match(microSrc, /pseudopodiaRadiusProfile/);
  assert.match(microSrc, /beanMitoRadiusProfile/);
  assert.match(microSrc, /new THREE\.CylinderGeometry\(1\.0,\s*0\.92,\s*6\.2,\s*56,\s*40,\s*true\)/, 'fly-through capillary corridor stays open');
  const mitoFn = microSrc.slice(microSrc.indexOf('function beanMitoGeometry'), microSrc.indexOf('export function initMicro'));
  assert.doesNotMatch(mitoFn, /new THREE\.TubeGeometry\(/, 'beanMitoGeometry uses closedTubeGeometry');
  const pseudoBlock = microSrc.slice(microSrc.indexOf('14 organic curved pseudopodia'), microSrc.indexOf('Translucent multi-lobed leukocyte nucleus'));
  assert.doesNotMatch(pseudoBlock, /new THREE\.TubeGeometry\(/, 'macrophage pseudopodia use closedTubeGeometry');

  const deepSrc = readProto('deep-scales.js');
  assert.match(deepSrc, /computeDnaRungSpec/);
  assert.match(deepSrc, /rungCouplerGeo/);
  assert.match(deepSrc, /rungSpec\.hbondSpan/);
});
