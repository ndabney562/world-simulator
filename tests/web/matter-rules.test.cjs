const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const modUrl = pathToFileURL(path.resolve(__dirname, '../../web/prototype/matter-rules.js')).href;

test('all 5 canonical cityscape matter realms are defined with valid metadata', async () => {
  const {MATTER_ORDER, NON_HUMAN_MATTER_IDS, MATTER_TYPES, matterById} = await import(modUrl);
  assert.deepEqual(MATTER_ORDER, ['human', 'plant', 'concrete', 'water', 'rock']);
  assert.equal(NON_HUMAN_MATTER_IDS.length, 4);
  for (const id of NON_HUMAN_MATTER_IDS) {
    const m = MATTER_TYPES[id];
    assert.ok(m && m.id === id, `missing matter ${id}`);
    assert.ok(m.portal && typeof m.portal.lumenBgHex === 'number', `missing portal for ${id}`);
    assert.ok(m.portal.interiorKind, `missing interiorKind for ${id}`);
  }
  assert.equal(matterById('unknown').id, 'human');
});

test('matterDiscoveryFor returns macro, lumen, and micro scientific entries for non-human matter', async () => {
  const {NON_HUMAN_MATTER_IDS, matterDiscoveryFor} = await import(modUrl);
  assert.equal(matterDiscoveryFor('human', -1.0), null);
  for (const id of NON_HUMAN_MATTER_IDS) {
    const macro = matterDiscoveryFor(id, -1.0);
    const lumen = matterDiscoveryFor(id, -1.95);
    const micro = matterDiscoveryFor(id, -4.2);
    assert.equal(macro.id, `matter:${id}:macro`);
    assert.equal(lumen.id, `matter:${id}:lumen`);
    assert.equal(micro.id, `matter:${id}:micro`);
    assert.ok(macro.fact.length > 30 && lumen.fact.length > 30 && micro.fact.length > 30);
  }
});
