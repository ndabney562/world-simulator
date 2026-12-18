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

test('shouldLoadBlock gates cleanly by enabled flag, Bay Ridge areaId, and camera height', async () => {
  const {shouldLoadBlock} = await import('../../web/prototype/street-block-rules.js');
  assert.equal(shouldLoadBlock({areaId: 1, cameraHeightM: 120, enabled: true}), true);
  assert.equal(shouldLoadBlock({areaId: 1, cameraHeightM: 120, enabled: false}), false);
  assert.equal(shouldLoadBlock({areaId: 2, cameraHeightM: 120, enabled: true}), false);
  assert.equal(shouldLoadBlock({areaId: 1, cameraHeightM: 500, enabled: true}), false);
});
