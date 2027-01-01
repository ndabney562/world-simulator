const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('Pass B (1): blockEnuBasis aligns glTF/Cesium model axes with street heading and corners', async () => {
  const {
    BAY_RIDGE_BLOCK,
    SHIBUYA_BLOCK,
    blockEnuBasis,
    blockCornersLocal,
    blockRoadSamplePointsLocal,
    toBlockLocal,
  } = await import('../../web/prototype/street-block-rules.js');

  for (const block of [BAY_RIDGE_BLOCK, SHIBUYA_BLOCK]) {
    const {xAxis, yAxis, zAxis, cesiumRotZDeg} = blockEnuBasis(block.headingDeg);
    // Columns must be unit orthogonal right-handed basis (x cross y = z).
    const lenX = Math.hypot(...xAxis);
    const lenY = Math.hypot(...yAxis);
    const dotXY = xAxis[0] * yAxis[0] + xAxis[1] * yAxis[1] + xAxis[2] * yAxis[2];
    const crossZ = xAxis[0] * yAxis[1] - xAxis[1] * yAxis[0];
    assert.ok(Math.abs(lenX - 1) < 1e-12);
    assert.ok(Math.abs(lenY - 1) < 1e-12);
    assert.ok(Math.abs(dotXY) < 1e-12);
    assert.ok(Math.abs(crossZ - 1) < 1e-12);
    assert.deepEqual(zAxis, [0, 0, 1]);
    // The fallback rotation must be the same one the axes describe: columns (cos t, sin t) and (-sin t, cos t).
    const t = cesiumRotZDeg * Math.PI / 180;
    assert.ok(Math.abs(Math.cos(t) - xAxis[0]) < 1e-12 && Math.abs(Math.sin(t) - xAxis[1]) < 1e-12, 'fallback x column');
    assert.ok(Math.abs(-Math.sin(t) - yAxis[0]) < 1e-12 && Math.abs(Math.cos(t) - yAxis[1]) < 1e-12, 'fallback y column');

    // Blender (u, v, z) -> glTF (u, z, -v) -> Cesium model-local (-v, u, z).
    const mapBlenderToEnu = (u, v, z = 0) => {
      const mx = -v;
      const my = u;
      const mz = z;
      return [
        block.centerLocal[0] + xAxis[0] * mx + yAxis[0] * my + zAxis[0] * mz,
        block.centerLocal[1] + xAxis[1] * mx + yAxis[1] * my + zAxis[1] * mz,
        xAxis[2] * mx + yAxis[2] * my + zAxis[2] * mz,
      ];
    };

    const corners = blockCornersLocal(block);
    const hl = block.lengthM * 0.5;
    const hw = block.widthM * 0.5;
    const blenderCorners = [
      [-hl, -hw],
      [hl, -hw],
      [hl, hw],
      [-hl, hw],
    ];
    for (let i = 0; i < 4; i++) {
      const [bu, bv] = blenderCorners[i];
      const [ex, ey, ez] = mapBlenderToEnu(bu, bv, 0);
      assert.ok(Math.abs(ex - corners[i][0]) < 1e-9, `${block.id} corner ${i} east`);
      assert.ok(Math.abs(ey - corners[i][1]) < 1e-9, `${block.id} corner ${i} north`);
      assert.equal(ez, 0);
    }

    const samplePts = blockRoadSamplePointsLocal(block);
    assert.equal(samplePts.length, 3);
    for (const [sx, sy] of samplePts) {
      const {v} = toBlockLocal(block, sx, sy);
      assert.ok(Math.abs(v) < 1e-9, 'road sample points lie on centerline');
    }
  }
});

test('Pass B (1): validateBlockRoadHeights rejects roof spikes/steep slopes and accepts flat street', async () => {
  const {validateBlockRoadHeights, resolveStreetBlockEnabled} = await import('../../web/prototype/street-block-rules.js');

  const ok = validateBlockRoadHeights([-12.1, -11.9, -12.3]);
  assert.equal(ok.ok, true);
  assert.equal(ok.reason, 'ok');
  assert.ok(Math.abs(ok.baseH - -12.1) < 1e-9);
  assert.ok(ok.spreadM < 0.5);

  const sloped = validateBlockRoadHeights([-12.0, -11.5, -9.2]);
  assert.equal(sloped.ok, false);
  assert.equal(sloped.reason, 'slope-exceeds-limit');
  assert.equal(sloped.baseH, null);

  const missing = validateBlockRoadHeights([-12.0, NaN, null]);
  assert.equal(missing.ok, false);
  assert.equal(missing.reason, 'insufficient-samples');

  assert.equal(resolveStreetBlockEnabled({defaultEnabled: false, queryValue: null}), false);
  assert.equal(resolveStreetBlockEnabled({defaultEnabled: false, queryValue: '1'}), true);
  assert.equal(resolveStreetBlockEnabled({defaultEnabled: false, queryValue: 'true'}), true);
  assert.equal(resolveStreetBlockEnabled({defaultEnabled: true, queryValue: '0'}), false);
  assert.equal(resolveStreetBlockEnabled({defaultEnabled: true, queryValue: 'false'}), false);
});

test('Pass B (1): initStreetBlock respects defaultEnabled=false opt-out and app.js enables PBR street blocks by default (Option 1 Hybrid)', async () => {
  const {initStreetBlock} = await import('../../web/prototype/street-block.js');
  let fetchCount = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetchCount++;
    return {ok: false, status: 500, headers: new Headers()};
  };
  try {
    const sb = initStreetBlock({
      C: {},
      viewer: {scene: {primitives: {add: m => m, remove: () => {}}}},
      defaultEnabled: false,
    });
    assert.equal(sb.enabled, false);
    sb.update(1, 120);
    await new Promise(r => setTimeout(r, 20));
    assert.equal(fetchCount, 0);
    assert.equal(sb.status, 'idle');
    assert.equal(sb.groundHeightAt(-9.1, -33.4), null);

    sb.setEnabled(true);
    await new Promise(r => setTimeout(r, 20));
    assert.equal(fetchCount, 1);
  } finally {
    globalThis.fetch = origFetch;
  }

  const appSrc = fs.readFileSync(path.join(__dirname, '../../web/prototype/app.js'), 'utf8');
  assert.match(appSrc, /initStreetBlock\(\{[^}]*defaultEnabled:\s*true/);
});

test('Pass B (2): constrainToCorridor keeps residents and panic nudges inside street/sidewalk bounds', async () => {
  const {
    CORRIDOR_MAX_OFFSET_M,
    CORRIDOR_NODE_MAX_M,
    PAVEMENT_M,
    constrainToCorridor,
  } = await import('../../web/prototype/streets-rules.js');

  // 60 m east-west corridor: a 15 m perpendicular rooftop excursion clamps to <= CORRIDOR_MAX_OFFSET_M
  const [ce, cn] = constrainToCorridor(30, 15, 0, 0, 60, 0);
  assert.ok(Math.abs(ce - 30) < 1e-9);
  assert.ok(cn > 0 && cn <= CORRIDOR_MAX_OFFSET_M + 1e-9);

  // Near intersections (u = 0 or u = 1) extra displacement tapers away, down to the pavement line (PAVEMENT_M)
  const [ie, ino] = constrainToCorridor(0, 8, 0, 0, 60, 0);
  assert.ok(Math.abs(ie) < 1e-9);
  assert.ok(Math.abs(ino - PAVEMENT_M) < 1e-9);

  // Overshooting past edge end clamps longitudinally too
  const [oe, ono] = constrainToCorridor(95, 10, 0, 0, 60, 0);
  assert.ok(Math.abs(oe - 60) < 1e-9);
  assert.ok(Math.abs(ono - PAVEMENT_M) < 1e-9);

  // Stationary / zero-length edge clamps radially within CORRIDOR_NODE_MAX_M
  const [se, sn] = constrainToCorridor(10, 10, 0, 0, 0, 0);
  assert.ok(Math.hypot(se, sn) <= CORRIDOR_NODE_MAX_M + 1e-9);
});

test('Pass B (2): cleanCorridorHeights & clampEdgeGrades reject rooftop bias when >50% of tile samples hit roofs', async () => {
  const {
    cleanCorridorHeights,
    clampEdgeGrades,
    fillHeights,
    samplePlan,
    clampStreetElevation,
    shouldShowResidents,
  } = await import('../../web/prototype/streets-rules.js');

  // 20-node linear street at true street ellipsoid height -12 m, with 60% of samples hitting +12 m..+20 m rooftops
  const pts = [];
  const nodesDm = [];
  const edges = [];
  const rawHeights = [];
  for (let i = 0; i < 20; i++) {
    const x = i * 15;
    pts.push([x, 0]);
    nodesDm.push(x * 10, 0);
    if (i > 0) edges.push(i - 1, i, 0);
    rawHeights.push(i % 5 < 2 ? -12.0 + (i % 2) * 0.2 : 14.0 + (i % 4) * 2.0);
  }

  const clean = cleanCorridorHeights(pts, rawHeights);
  assert.ok(clean, 'cleanCorridorHeights recovers street ground despite 60% roof contamination');
  const filled = fillHeights(nodesDm, samplePlan(20), clean);
  const graded = clampEdgeGrades(nodesDm, edges, filled);
  for (let i = 0; i < graded.length; i++) {
    assert.ok(graded[i] < -9.0 && graded[i] > -14.0, `node ${i} stayed at street level (${graded[i]})`);
  }

  // Followed-resident elevation clamp rejects +8 m awning/roof hits and keeps curb offsets
  assert.equal(clampStreetElevation(-4.0, -12.0), -12.0);
  assert.equal(clampStreetElevation(-11.84, -12.0), -11.84);
  assert.equal(clampStreetElevation(NaN, -12.0), -12.0);

  // Residents stay hidden while waiting for live tiles, and show once ground is sampled
  assert.equal(shouldShowResidents({wantsTiles: true, hasGround: false}), false);
  assert.equal(shouldShowResidents({wantsTiles: true, hasGround: true}), true);
  assert.equal(shouldShowResidents({wantsTiles: false, hasGround: false}), true);
});

test('Pass B (3): street camera wheel zoom is damped and clamps safely above rooftops', async () => {
  const {
    STREET_CAM,
    streetFloorHeight,
    streetCameraProfile,
    normalizeWheelDelta,
    computeStreetWheelStep,
    clampStreetCameraHeight,
  } = await import('../../web/prototype/street-camera-rules.js');

  // Bay Ridge street at -12 m ellipsoid height, camera over a roof at 0 m: eye level above that roof
  const floor = streetFloorHeight({groundH: -12, surfaceH: 0});
  assert.equal(floor, 0 + STREET_CAM.surfaceClearanceM);
  // Nothing sampled under the camera yet: the conservative corridor floor
  assert.equal(streetFloorHeight({groundH: -12}), -12 + STREET_CAM.minClearanceM);

  // High-altitude globe keeps full Cesium zoom sensitivity; street altitude damps cleanly
  const globe = streetCameraProfile({heightM: 12000, groundH: 0, streetActive: false, following: false});
  assert.equal(globe.dampWheel, false);
  assert.equal(globe.zoomFactor, STREET_CAM.globeZoomFactor);

  const street = streetCameraProfile({heightM: 220, groundH: -12, surfaceH: 0, streetActive: true, following: false});
  assert.equal(street.dampWheel, true);
  assert.ok(street.zoomFactor < 1.5);
  assert.equal(street.minimumZoomDistance, STREET_CAM.minZoomDistM);
  const roofFloor = 0 + STREET_CAM.surfaceClearanceM; // camera over the 0 m roof
  assert.equal(street.minHeightM, roofFloor);

  // Person follow retains 0.5 m minimumZoomDistance and disables street floor clamping
  const follow = streetCameraProfile({heightM: 5, groundH: -12, streetActive: true, following: true});
  assert.equal(follow.dampWheel, false);
  assert.equal(follow.minimumZoomDistance, 0.5);

  // 4 wheel ticks inward from 220 m must descend smoothly and stay well above rooftops (> 120 m)
  let h = 220;
  for (let i = 0; i < 4; i++) {
    const step = computeStreetWheelStep({heightM: h, groundH: -12, surfaceH: 0, pitchRad: -0.66, deltaY: -120});
    assert.equal(step.clamped, false);
    assert.ok(step.moveForwardM > 0);
    h = step.nextHeightM;
  }
  assert.ok(h > 120 && h < 160, `4 wheel ticks from 220 m landed smoothly at ${h.toFixed(1)} m`);

  // 40 aggressive wheel ticks inward must clamp cleanly at the roof floor and never plunge into rooftops
  for (let i = 0; i < 40; i++) {
    const step = computeStreetWheelStep({heightM: h, groundH: -12, surfaceH: 0, pitchRad: -0.66, deltaY: -600});
    h = step.nextHeightM;
  }
  assert.equal(h, roofFloor);
  assert.equal(clampStreetCameraHeight({heightM: 0.5, groundH: -12, surfaceH: 0}), roofFloor);
  assert.equal(clampStreetCameraHeight({heightM: 80, groundH: -12, surfaceH: 0}), 80);

  // 4 wheel ticks outward climb smoothly back up
  for (let i = 0; i < 4; i++) {
    const step = computeStreetWheelStep({heightM: h, groundH: -12, surfaceH: 0, pitchRad: -0.66, deltaY: 120});
    assert.ok(step.moveForwardM < 0);
    h = step.nextHeightM;
  }
  assert.ok(h > roofFloor + 5 && h < 60, `4 outward ticks from eye level climbed smoothly to ${h.toFixed(1)} m`);

  // Wheel delta normalization handles pixel, line, and page units and caps spikes
  assert.equal(normalizeWheelDelta(-500, 0), -STREET_CAM.maxTickDeltaPx);
  assert.equal(normalizeWheelDelta(3, 1), 48);
  assert.equal(normalizeWheelDelta(2, 2), STREET_CAM.maxTickDeltaPx);
});

test('Pass B round 2: eye level on open streets, walkers keep the pavement, uphill grades survive, residents never vanish for good', async () => {
  const cam = await import('../../web/prototype/street-camera-rules.js');
  const rules = await import('../../web/prototype/streets-rules.js');

  // Flat open street at -12 m: the surface under the camera is the road, so eye level is reachable.
  const flat = cam.streetFloorHeight({groundH: -12, surfaceH: -12});
  assert.ok(flat <= -12 + 2.0, `flat street floor ${flat} lets the camera reach eye level`);
  // Over a roof at 0 m the floor stays above the roof; with no surface known it stays conservative.
  assert.ok(cam.streetFloorHeight({groundH: -12, surfaceH: 0}) > 0);
  assert.ok(cam.streetFloorHeight({groundH: -12, surfaceH: null}) >= -12 + 20);
  const prof = cam.streetCameraProfile({heightM: -10, groundH: -12, surfaceH: -12, streetActive: true});
  assert.ok(prof.minimumZoomDistance <= 2.0, 'pinch can come down to eye level too');

  // Rust walkers sit PAVEMENT_M (3 m) from the centreline: mid-edge and near a junction they stay put.
  const [me, mn] = rules.constrainToCorridor(30, 3, 0, 0, 60, 0);
  assert.ok(Math.abs(me - 30) < 1e-9 && Math.abs(mn - 3) < 1e-9, `mid-edge walker kept (${me}, ${mn})`);
  const [je, jn] = rules.constrainToCorridor(1, 3, 0, 0, 60, 0);
  assert.ok(Math.abs(je - 1) < 1e-9 && Math.abs(jn - 3) < 1e-9, `junction walker kept (${je}, ${jn})`);
  const [se, sn] = rules.constrainToCorridor(3, 0, 0, 0, 0, 0);
  assert.ok(Math.abs(se - 3) < 1e-9 && Math.abs(sn) < 1e-9, 'a resident standing on the pavement by a node stays');

  // Uniform 5% grade sampled every 15 m: clean samples keep their height.
  const pts = [], hs = [];
  for (let i = 0; i < 20; i++) { pts.push([i * 15, 0]); hs.push(10 + i * 15 * 0.05); }
  const graded = rules.cleanCorridorHeights(pts, hs);
  for (let i = 0; i < 20; i++) assert.ok(Math.abs(graded[i] - hs[i]) < 0.3, `node ${i}: ${graded[i]} vs ${hs[i]}`);
  // Roof hits on that grade are still pulled back to the road.
  const roofy = hs.map((h, i) => (i % 4 === 1 ? h + 14 : h));
  const fixed = rules.cleanCorridorHeights(pts, roofy);
  for (let i = 0; i < 20; i++) assert.ok(Math.abs(fixed[i] - hs[i]) < 0.6, `roof node ${i}: ${fixed[i]} vs ${hs[i]}`);

  // Pending samples hide residents; unsupported sampling or a long wait falls back to showing them.
  assert.equal(rules.shouldShowResidents({wantsTiles: true, hasGround: false, sampleSupported: true, waitedMs: 1000}), false);
  assert.equal(rules.shouldShowResidents({wantsTiles: true, hasGround: false, sampleSupported: false, waitedMs: 0}), true);
  assert.equal(rules.shouldShowResidents({wantsTiles: true, hasGround: false, sampleSupported: true, waitedMs: 60000}), true);
});

test('Pass B round 3: a cluster of roof hits at a street end never seeds a fake grade; no-tiles streets reach eye level', async () => {
  const rules = await import('../../web/prototype/streets-rules.js');
  const pts = [], nodesDm = [], edges = [], hs = [];
  for (let i = 0; i < 20; i++) {
    pts.push([i * 15, 0]); nodesDm.push(i * 150, 0); if (i > 0) edges.push(i - 1, i, 0);
    hs.push(i >= 12 ? 10 : 0); // flat road at 0 m; the last eight samples hit roofs 10 m up
  }
  const clean = rules.cleanCorridorHeights(pts, hs);
  const graded = rules.clampEdgeGrades(nodesDm, edges, rules.fillHeights(nodesDm, rules.samplePlan(20), clean));
  for (let i = 0; i < 20; i++) assert.ok(Math.abs(graded[i]) < 1.0, `node ${i} on the road (${graded[i]})`);

  const appSrc = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../web/prototype/app.js'), 'utf8');
  assert.match(appSrc, /surfaceH = [^;]*\?\s*collision\.h\s*:\s*\(!tilesOn \? groundH : streetFallbackLatch \? streetFallbackH : null\)/, 'with no tiles the flat street is the surface');
});

test('Pass B fresh round 1: sampled surface sets the floor; a lone low hit cannot drag the grade; fallback retries back off', async () => {
  const cam = await import('../../web/prototype/street-camera-rules.js');
  const rules = await import('../../web/prototype/streets-rules.js');
  // Downhill: the nearest corridor node is 4 m above the sampled road under the camera.
  assert.equal(cam.streetFloorHeight({groundH: -8, surfaceH: -12}), -12 + cam.STREET_CAM.surfaceClearanceM);

  const pts = [], nodesDm = [], edges = [], hs = [];
  for (let i = 0; i < 8; i++) { pts.push([i * 15, 0]); nodesDm.push(i * 150, 0); if (i > 0) edges.push(i - 1, i, 0); hs.push(i === 3 ? -22 : -12); }
  const graded = rules.clampEdgeGrades(nodesDm, edges, rules.fillHeights(nodesDm, rules.samplePlan(8), rules.cleanCorridorHeights(pts, hs)));
  for (let i = 0; i < 8; i++) assert.ok(Math.abs(graded[i] + 12) < 0.5, `node ${i} on the road (${graded[i]})`);

  const fs = require('node:fs'), path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '../../web/prototype/streets.js'), 'utf8');
  assert.match(src, /GROUND_WAIT_MS \? 1500 : 5000/, 'fast ground retries back off once the fallback shows');
  assert.match(src, /S\.fallbackShown && S\.heights[^\n]*S\.hFrom = S\.heights\.slice\(\)/, 'late ground eases in when residents are visible');
  const blockSrc = fs.readFileSync(path.join(__dirname, '../../web/prototype/street-block.js'), 'utf8');
  assert.match(blockSrc, /await sampleBlockHeight\(block, false\);[\s\S]{0,400}if \(baseH == null\) \{ checkedTs = ts; m\.show = false; activeBaseH = null; clearClip\(\); return; \}[\s\S]{0,300}applyClip\(block, ts\)/,
    'arriving tiles are road-checked before the block clips them');
});

test('Pass B fresh round 2: inward wheel descends on downhill roads; rejected block drops its ground; collision sample used only near its spot', async () => {
  const cam = await import('../../web/prototype/street-camera-rules.js');
  const step = cam.computeStreetWheelStep({heightM: -10, groundH: -8, surfaceH: -12, deltaY: -100, deltaMode: 0});
  assert.ok(step.nextHeightM < -10, `inward tick descends (${step.nextHeightM})`);
  assert.ok(step.nextHeightM >= -12 + cam.STREET_CAM.surfaceClearanceM - 1e-9, 'never below the surface floor');
  const eye = -12 + cam.STREET_CAM.surfaceClearanceM;
  const tiny = cam.computeStreetWheelStep({heightM: eye, groundH: -8, surfaceH: -12, deltaY: 0.1, deltaMode: 0});
  assert.ok(tiny.nextHeightM - eye < 0.05, `a tiny outward gesture moves only a little (${(tiny.nextHeightM - eye).toFixed(3)} m)`);
  const fs = require('node:fs'), path = require('node:path');
  const blockSrc = fs.readFileSync(path.join(__dirname, '../../web/prototype/street-block.js'), 'utf8');
  assert.match(blockSrc, /if \(baseH == null\) \{ checkedTs = ts; m\.show = false; activeBaseH = null; clearClip\(\); return; \}/);
  const appSrc = fs.readFileSync(path.join(__dirname, '../../web/prototype/app.js'), 'utf8');
  assert.match(appSrc, /horizontalDistanceM\(c, C\.Cartographic\.fromCartesian\(collision\.p\)\) <= STREET_SAMPLE_NEAR_M/);
});

test('Pass B fresh series 2: a clean grade on the 2D procedural grid survives the height cleaner; follow exit and pending block checks', async () => {
  const rules = await import('../../web/prototype/streets-rules.js');
  const g = rules.buildProceduralStreetGraph(37.77, -122.4);
  const plan = rules.samplePlan(g.nodes.length / 2);
  const pts = plan.map(i => [g.nodes[2 * i] / 10, g.nodes[2 * i + 1] / 10]);
  for (const [gx, gy] of [[0.05, 0], [0.06, 0], [0.08, 0], [0.13, 0], [0, 0.06], [0.035, 0.035]]) {
    const truth = pts.map(([x, y]) => gx * x + gy * y);
    const clean = rules.cleanCorridorHeights(pts, truth);
    for (let i = 0; i < pts.length; i++) assert.ok(Math.abs(clean[i] - truth[i]) < 0.5, `grade ${gx},${gy}: sample ${i} kept (${(clean[i] - truth[i]).toFixed(2)} m off)`);
  }
  // A roof layer over flat ground, even on most samples (every third sample is the road), stays out.
  const roofs = rules.cleanCorridorHeights(pts, pts.map((_, i) => (i % 3 === 0 ? 0 : 36)));
  assert.ok(roofs.every(v => Math.abs(v) < 0.5), 'flat ground under a 36 m roof layer stays at 0 m');
  const fs = require('node:fs'), path = require('node:path');
  const appSrc = fs.readFileSync(path.join(__dirname, '../../web/prototype/app.js'), 'utf8');
  assert.match(appSrc, /if \(streetWasFollowing && !following\) \{[\s\S]{0,300}collision\.h = undefined; streetSurfaceStale = true;/, 'follow exit drops the old sample');
  assert.match(appSrc, /if \(surfaceH == null && streetSurfaceStale && streetExitSurfaceH != null && c && streetExitAt\s*&& horizontalDistanceM\(c, streetExitAt\) <= STREET_SAMPLE_NEAR_M\) surfaceH = streetExitSurfaceH;/, 'no jump to the safe floor while the fresh sample is pending (clamp and wheel)');
  assert.match(appSrc, /streetExitSurfaceH = Number\.isFinite\(exitH\) \? exitH - STREET_CAM\.surfaceClearanceM : null;/, 'temporary floor held at the follow-exit height');
  const blockSrc = fs.readFileSync(path.join(__dirname, '../../web/prototype/street-block.js'), 'utf8');
  assert.match(blockSrc, /m\.show = false; activeBaseH = null;\s*\n\s*const baseH = await sampleBlockHeight\(block, false\);/, 'block and its ground suspended while the tile check runs');
  assert.match(blockSrc, /if \(!ts \|\| checkingGen === myGen \|\| checkedTs === ts\) return;/, 'an abandoned tile check never blocks the next block');
  assert.deepStrictEqual(rules.cleanCorridorHeights([[0, 0], [15, 0], [30, 0], [45, 0]], [-30, 0, 0, 0]), [0, 0, 0, 0], 'one low hit among four samples does not sink the street');
  assert.match(appSrc, /if \(streets\?\.fallbackGround\) \{ streetFallbackLatch = streets\.areaId \|\| -1; streetFallbackH = groundH; \}/, 'the fallback street is the camera surface once residents stand on it');
  assert.match(appSrc, /if \(sampleHere \|\| \(streetFallbackLatch && [^\n]*\)\) streetFallbackLatch = 0;/, 'and stays so until a sample lands under the camera');
  assert.deepStrictEqual(rules.cleanCorridorHeights([[0, 0], [20, 0], [40, 0], [60, 0], [80, 0]], [0, 2, 4, 6, 8]), [0, 2, 4, 6, 8], 'a few samples on a clean grade are kept');
  assert.deepStrictEqual(rules.cleanCorridorHeights([[0, 0], [20, 0], [40, 0]], [0, 0, 30]), [0, 0, 0], 'three samples: one roof hit cannot set a grade');
  const far = rules.cleanCorridorHeights([[0, 0], [20, 0], [40, 0], [60, 0], [80, 0], [500, 0]], [0, 2, 4, 6, 8, null]);
  assert.ok(Number.isNaN(far[5]), 'a failed distant sample is left for the local fill');
  const twoLow = rules.cleanCorridorHeights([[0, 0], [15, 0], [30, 0], [45, 0], [60, 0], [75, 0]], [-30, -30, 0, 0, 0, 0]);
  assert.ok(twoLow.slice(2).every(v => Math.abs(v) < 0.5), 'two stray low hits cannot sink the road samples');
  const streetsSrc = fs.readFileSync(path.join(__dirname, '../../web/prototype/streets.js'), 'utf8');
  assert.match(streetsSrc, /get fallbackGround\(\) \{ return !!\(S\.area && S\.fallbackShown && !S\.hasGround\); \}/, 'no fallback surface once the street is left');
  assert.match(streetsSrc, /S\.hasGround = false; S\.fallbackShown = false;/, 'leaving resets the fallback flag');
  assert.match(streetsSrc, /const ok = await refineGroundHeights\(area, graph, true\);[\s\S]{0,260}if \(ok\) \{[\s\S]{0,60}refineDone = true;[\s\S]{0,120}refineFailures < 1/, 'failed ground refinement retries once with backoff instead of permanently giving up');
  assert.match(appSrc, /if \(streetSurfaceStale && validSurfaceSample\(c\)\) streetSurfaceStale = false;/, 'only a usable nearby sample ends the follow-exit hold');
  assert.match(blockSrc, /if \(!applyClip\(block, ts\)\) \{ activeBaseH = null; return; \}\s*\n\s*checkedTs = ts; m\.show = true;/, 'a failed clip is retried, the block hidden meanwhile');
});
