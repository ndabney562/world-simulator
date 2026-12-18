'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const modUrl = pathToFileURL(path.resolve(__dirname, '../../web/prototype/bio-systems-rules.js')).href;

test('all 11 canonical human organ systems + unified atlas are defined', async () => {
  const {BIO_SYSTEM_ORDER, ORGAN_SYSTEM_IDS, BIO_SYSTEMS} = await import(modUrl);
  assert.equal(BIO_SYSTEM_ORDER[0], 'atlas');
  assert.equal(ORGAN_SYSTEM_IDS.length, 11);
  const expected = [
    'cardiovascular', 'nervous', 'respiratory', 'muscular', 'skeletal',
    'digestive', 'urinary', 'endocrine', 'lymphatic', 'integumentary', 'reproductive',
  ];
  assert.deepEqual(ORGAN_SYSTEM_IDS, expected);
  for (const id of BIO_SYSTEM_ORDER) {
    const sys = BIO_SYSTEMS[id];
    assert.ok(sys, `missing system ${id}`);
    assert.equal(sys.id, id);
    assert.equal(sys.pos.length, 3);
    assert.ok(sys.connections.length >= 2, `${id} should be physiologically interconnected`);
    for (const conn of sys.connections) {
      assert.ok(BIO_SYSTEMS[conn.to], `${id} points to unknown system ${conn.to}`);
      assert.ok(conn.pathway.length > 0);
    }
  }
});

test('bioSystemById resolves all systems and falls back to atlas', async () => {
  const {bioSystemById} = await import(modUrl);
  assert.equal(bioSystemById('nervous').shortLabel, 'Nervous');
  assert.equal(bioSystemById('urinary').shortLabel, 'Kidney');
  assert.equal(bioSystemById('endocrine').shortLabel, 'Hormone');
  assert.equal(bioSystemById('skeletal').shortLabel, 'Bone');
  assert.equal(bioSystemById('integumentary').shortLabel, 'Skin');
  assert.equal(bioSystemById('reproductive').shortLabel, 'Repro');
  assert.equal(bioSystemById('unknown-system').id, 'atlas');
});

test('bioDiscoveryFor returns interconnected macro and cellular scientific entries', async () => {
  const {bioDiscoveryFor} = await import(modUrl);
  const macro = bioDiscoveryFor('respiratory', -1.4);
  assert.equal(macro.id, 'bio:respiratory:macro');
  assert.equal(macro.diveL, -4.2);
  assert.match(macro.title, /RESPIRATORY/);
  assert.match(macro.fact, /Linked via/);

  const cell = bioDiscoveryFor('urinary', -4.2);
  assert.equal(cell.id, 'bio:urinary:cell');
  assert.equal(cell.diveL, -8.6);
  assert.match(cell.fact, /glomerular|podocyte/i);
});

test('every human organ system defines a dedicated 3D stencil portal specification', async () => {
  const {BIO_SYSTEM_ORDER, BIO_PORTAL_SPECS, bioPortalSpecFor} = await import(modUrl);
  const seenKinds = new Set();
  for (const id of BIO_SYSTEM_ORDER) {
    const spec = BIO_PORTAL_SPECS[id];
    assert.ok(spec, `missing portal spec for ${id}`);
    assert.equal(bioPortalSpecFor(id), spec);
    assert.ok(typeof spec.organKey === 'string' && spec.organKey.includes('__'));
    assert.ok(typeof spec.portalName === 'string' && spec.portalName.length > 4);
    assert.equal(spec.offset.length, 2);
    assert.equal(typeof spec.lumenBgHex, 'number');
    assert.equal(typeof spec.pattern, 'number');
    seenKinds.add(spec.interiorKind);
  }
  assert.equal(seenKinds.size, 11, 'all 11 organ systems should have distinct histological interiors');
  assert.equal(bioPortalSpecFor('invalid').interiorKind, 'vascular');
});
