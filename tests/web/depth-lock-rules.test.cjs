const test = require('node:test');
const assert = require('node:assert/strict');

test('depth-lock-rules: 5 canonical depth layers, clamping, layerForState, and depthNavState', async () => {
  const {
    DEPTH_ORDER,
    DEPTH_LAYERS,
    layerForState,
    clampLForLayer,
    parentLayerOf,
    childLayerOf,
    depthNavState,
  } = await import('../../web/prototype/depth-lock-rules.js');

  assert.deepEqual(DEPTH_ORDER, ['space', 'earth', 'body', 'cellular', 'quantum']);
  for (let i = 0; i < DEPTH_ORDER.length; i++) {
    const id = DEPTH_ORDER[i];
    const layer = DEPTH_LAYERS[id];
    assert.ok(layer, `missing layer ${id}`);
    assert.ok(layer.minL < layer.maxL, `${id} minL < maxL`);
    assert.ok(layer.entryL >= layer.minL && layer.entryL <= layer.maxL, `${id} entryL inside bounds`);
    assert.equal(layer.parent, i > 0 ? DEPTH_ORDER[i - 1] : null);
    assert.equal(layer.child, i < DEPTH_ORDER.length - 1 ? DEPTH_ORDER[i + 1] : null);
    assert.equal(parentLayerOf(id), layer.parent);
    assert.equal(childLayerOf(id), layer.child);
  }

  assert.equal(clampLForLayer('space', 3.0), DEPTH_LAYERS.space.minL);
  assert.equal(clampLForLayer('space', 35.0), DEPTH_LAYERS.space.maxL);
  assert.equal(clampLForLayer('earth', -1.5), DEPTH_LAYERS.earth.minL);
  assert.equal(clampLForLayer('earth', 12.0), DEPTH_LAYERS.earth.maxL);
  assert.equal(clampLForLayer('body', -4.0), DEPTH_LAYERS.body.minL);
  assert.equal(clampLForLayer('body', 0.2), DEPTH_LAYERS.body.maxL);
  assert.equal(clampLForLayer('cellular', -9.0), DEPTH_LAYERS.cellular.minL);
  assert.equal(clampLForLayer('cellular', -1.0), DEPTH_LAYERS.cellular.maxL);
  assert.equal(clampLForLayer('quantum', -40.0), DEPTH_LAYERS.quantum.minL);
  assert.equal(clampLForLayer('quantum', -5.0), DEPTH_LAYERS.quantum.maxL);
  assert.equal(clampLForLayer('body', -1.2), -1.2);

  assert.equal(layerForState({spaceActive: true, L: 13.1}), 'space');
  assert.equal(layerForState({spaceActive: false, microActive: false, L: 9.0}), 'space');
  assert.equal(layerForState({spaceActive: false, microActive: false, L: 2.4}), 'earth');
  assert.equal(layerForState({spaceActive: false, microActive: true, L: -1.35}), 'body');
  assert.equal(layerForState({spaceActive: false, microActive: true, L: -4.2}), 'cellular');
  assert.equal(layerForState({spaceActive: false, microActive: true, L: -8.7}), 'quantum');

  assert.deepEqual(depthNavState({layerId: 'space'}), {
    layerId: 'space', badge: 'Space', outLabel: null, inLabel: '↓ Earth', canStepOut: false, canDiveIn: true,
  });
  assert.deepEqual(depthNavState({layerId: 'earth', streetActive: false, hasResident: false}), {
    layerId: 'earth', badge: 'Earth', outLabel: '↑ Space', inLabel: null, canStepOut: true, canDiveIn: false,
  });
  assert.deepEqual(depthNavState({layerId: 'earth', streetActive: true, hasResident: false}), {
    layerId: 'earth', badge: 'Street', outLabel: '↑ Space', inLabel: '↓ Body', canStepOut: true, canDiveIn: true,
  });
  assert.deepEqual(depthNavState({layerId: 'body', bioSystemLabel: 'Cardio'}), {
    layerId: 'body', badge: 'Cardio', outLabel: '← Street', inLabel: '↓ Cell', canStepOut: true, canDiveIn: true,
  });
  assert.deepEqual(depthNavState({layerId: 'body', matterId: 'concrete'}), {
    layerId: 'body', badge: 'concrete', outLabel: '← Street', inLabel: '↓ Cell', canStepOut: true, canDiveIn: true,
  });
  assert.deepEqual(depthNavState({layerId: 'cellular'}), {
    layerId: 'cellular', badge: 'Cellular', outLabel: '← Body', inLabel: '↓ Atom', canStepOut: true, canDiveIn: true,
  });
  assert.deepEqual(depthNavState({layerId: 'quantum'}), {
    layerId: 'quantum', badge: 'Quantum', outLabel: '← Cell', inLabel: null, canStepOut: true, canDiveIn: false,
  });
});

test('depth-lock-rules: Body→Cell with an organ picked shows that organ’s cells, then the pathogen ladder', async () => {
  const {discoverForLayer, DEPTH_LAYERS} = await import('../../web/prototype/depth-lock-rules.js');
  const {discoverForL} = await import('../../web/prototype/deep-scales-rules.js');
  const {bioDiscoveryFor, bioSystemById} = await import('../../web/prototype/bio-systems-rules.js');
  const {matterDiscoveryFor} = await import('../../web/prototype/matter-rules.js');
  const at = (L, bioSystemId) => discoverForLayer({layerId: 'cellular', L, bioSystemId, discoverForL, bioDiscoveryFor, matterDiscoveryFor});

  const lungCells = at(DEPTH_LAYERS.cellular.entryL, 'respiratory');
  const shared = discoverForL(DEPTH_LAYERS.cellular.entryL);
  assert.ok(lungCells.title.startsWith(shared.title), 'the title still names the drawn scene (the shared immune cell)');
  assert.match(lungCells.title, /· RESPIRATORY SYSTEM$/);
  assert.equal(lungCells.fact, bioSystemById('respiratory').cellFact);
  assert.doesNotMatch(lungCells.fact, /blood \(blue\)/, 'deoxygenated blood is dark red');
  assert.equal(lungCells.diveLayer, 'cellular');
  assert.equal(lungCells.diveL, -6.6, 'the next stop is still the pathogen');
  assert.equal(lungCells.diveLabel, 'Pathogen');

  assert.doesNotMatch(at(-4.2, 'nervous').title, /PYRAMIDAL NEURON/, 'never names a cell that is not drawn');
  assert.notEqual(at(-4.2, 'nervous').id, at(-4.2, 'respiratory').id, 'organs re-key the whisper');
  assert.equal(at(-4.2, 'atlas').id, 'cellular_capillary', 'no organ picked: the general cell entry');
  assert.equal(at(-6.6, 'respiratory').id, 'pathogen_scale', 'the pathogen band is shared by every organ');
});

test('Space->Earth close jump parks Cesium at orbital 7.12 and sub-scale bar uses safe center', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const appSrc = fs.readFileSync(path.resolve(__dirname, '../../web/prototype/app.js'), 'utf8');
  const cssSrc = fs.readFileSync(path.resolve(__dirname, '../../web/prototype/hud.css'), 'utf8');

  assert.match(
    appSrc,
    /if\s*\(\s*targetL\s*<\s*5\.5\s*\)\s*\{\s*exitSpace\(\);\s*flyToL\(Math\.min\(DEPTH_LAYERS\.earth\.maxL,\s*7\.12\),\s*true\);\s*flyToL\(targetL,\s*!!opts\.instant\);/,
    'enterLayer("earth") must park Cesium at orbital 7.12 immediately after exitSpace() before flying to targetL < 5.5'
  );
  assert.match(
    cssSrc,
    /\.fc-sub-scales\s*\{[^}]*justify-content:\s*safe center;/,
    '.fc-sub-scales must use justify-content: safe center so overflowing pills never clip off the left edge'
  );
});
