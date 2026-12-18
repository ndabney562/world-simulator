const test = require('node:test');
const assert = require('node:assert/strict');

test('BAY_RIDGE_BLOCK center maps to (0, 0) in block-local coordinates', async () => {
  const {BAY_RIDGE_BLOCK, toBlockLocal, inBlockFootprint, authoredGroundOffset} = await import('../../web/prototype/street-block-rules.js');
  const [cx, cy] = BAY_RIDGE_BLOCK.centerLocal;
  const uv = toBlockLocal(BAY_RIDGE_BLOCK, cx, cy);
  assert.ok(Math.abs(uv.u) < 1e-9);
  assert.ok(Math.abs(uv.v) < 1e-9);
  assert.equal(inBlockFootprint(BAY_RIDGE_BLOCK, cx, cy), true);
  assert.equal(authoredGroundOffset(BAY_RIDGE_BLOCK, cx, cy), 0.0);
});

test('authoredGroundOffset distinguishes roadway, raised sidewalk, and outside footprint', async () => {
  const {BAY_RIDGE_BLOCK, inBlockFootprint, authoredGroundOffset} = await import('../../web/prototype/street-block-rules.js');
  const [cx, cy] = BAY_RIDGE_BLOCK.centerLocal;
  const rad = (BAY_RIDGE_BLOCK.headingDeg * Math.PI) / 180;
  // Move +5.5 m across the street (onto raised sidewalk)
  const sx = cx - Math.sin(rad) * 5.5;
  const sy = cy + Math.cos(rad) * 5.5;
  assert.equal(authoredGroundOffset(BAY_RIDGE_BLOCK, sx, sy), BAY_RIDGE_BLOCK.curbHeightM);
  assert.equal(authoredGroundOffset(BAY_RIDGE_BLOCK, cx + 100, cy + 100), null);
  assert.equal(inBlockFootprint(BAY_RIDGE_BLOCK, cx + 100, cy + 100), false);
});

test('blockCornersLocal and blockPolygonDegrees return 4 valid Bay Ridge corners', async () => {
  const {BAY_RIDGE_BLOCK, blockCornersLocal, blockPolygonDegrees, inBlockFootprint} = await import('../../web/prototype/street-block-rules.js');
  const local = blockCornersLocal(BAY_RIDGE_BLOCK);
  const deg = blockPolygonDegrees(BAY_RIDGE_BLOCK);
  assert.equal(local.length, 4);
  assert.equal(deg.length, 4);
  for (const [x, y] of local) {
    assert.equal(inBlockFootprint(BAY_RIDGE_BLOCK, x, y, 1e-6), true);
  }
  for (const [lon, lat] of deg) {
    assert.ok(lon > -74.03 && lon < -74.02);
    assert.ok(lat > 40.63 && lat < 40.64);
  }
});

test('shouldLoadBlock gates cleanly by enabled flag, supported areaIds, and camera height', async () => {
  const {shouldLoadBlock, blockForArea, BAY_RIDGE_BLOCK, SHIBUYA_BLOCK, STREET_BLOCKS} = await import('../../web/prototype/street-block-rules.js');
  assert.equal(STREET_BLOCKS.length, 2);
  assert.equal(blockForArea(1), BAY_RIDGE_BLOCK);
  assert.equal(blockForArea(2), SHIBUYA_BLOCK);
  assert.equal(blockForArea(3), null);
  assert.equal(shouldLoadBlock({areaId: 1, cameraHeightM: 120, enabled: true}), true);
  assert.equal(shouldLoadBlock({areaId: 1, cameraHeightM: 120, enabled: false}), false);
  assert.equal(shouldLoadBlock({areaId: 2, cameraHeightM: 120, enabled: true}), true);
  assert.equal(shouldLoadBlock({areaId: 3, cameraHeightM: 120, enabled: true}), false);
  assert.equal(shouldLoadBlock({areaId: 1, cameraHeightM: 500, enabled: true}), false);
  assert.equal(shouldLoadBlock({areaId: 2, cameraHeightM: 500, enabled: true}), false);
});

test('SHIBUYA_BLOCK maps Dogenzaka local center, sidewalk curb height, and Tokyo coordinates', async () => {
  const {SHIBUYA_BLOCK, toBlockLocal, inBlockFootprint, authoredGroundOffset, blockPolygonDegrees} = await import('../../web/prototype/street-block-rules.js');
  const [cx, cy] = SHIBUYA_BLOCK.centerLocal;
  const uv = toBlockLocal(SHIBUYA_BLOCK, cx, cy);
  assert.ok(Math.abs(uv.u) < 1e-9);
  assert.ok(Math.abs(uv.v) < 1e-9);
  assert.equal(inBlockFootprint(SHIBUYA_BLOCK, cx, cy), true);
  assert.equal(authoredGroundOffset(SHIBUYA_BLOCK, cx, cy), 0.0);
  const rad = (SHIBUYA_BLOCK.headingDeg * Math.PI) / 180;
  const sx = cx - Math.sin(rad) * 5.2;
  const sy = cy + Math.cos(rad) * 5.2;
  assert.equal(authoredGroundOffset(SHIBUYA_BLOCK, sx, sy), SHIBUYA_BLOCK.curbHeightM);
  const deg = blockPolygonDegrees(SHIBUYA_BLOCK);
  assert.equal(deg.length, 4);
  for (const [lon, lat] of deg) {
    assert.ok(lon > 139.69 && lon < 139.71);
    assert.ok(lat > 35.65 && lat < 35.67);
  }
});

test('initStreetBlock resets failed status when switching directly to another supported area', async () => {
  const {initStreetBlock} = await import('../../web/prototype/street-block.js');
  const fetched = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    fetched.push(String(url));
    return {ok: false, status: 500, headers: new Headers()};
  };
  try {
    const sb = initStreetBlock({
      C: {},
      viewer: {scene: {primitives: {add: m => m, remove: () => {}}}},
    });
    sb.update(1, 120);
    await new Promise(r => setTimeout(r, 20));
    assert.equal(sb.status, 'failed');
    assert.equal(fetched.length, 1);
    assert.match(fetched[0], /bay-ridge-72nd\.glb$/);

    // Switching directly to Shibuya (area 2) must reset failed status and attempt Shibuya fetch
    sb.update(2, 120);
    await new Promise(r => setTimeout(r, 20));
    assert.equal(fetched.length, 2);
    assert.match(fetched[1], /shibuya-dogenzaka\.glb$/);
  } finally {
    globalThis.fetch = origFetch;
  }
});
