const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const modUrl = pathToFileURL(path.resolve(__dirname, '../../web/prototype/scale-depth-rules.js')).href;

test('craterPosition maps lat/lon onto Earth sphere and recordImpact deduplicates and caps', async () => {
  const {createDepthState, craterPosition, recordImpact, MAX_CRATERS, R_EARTH_M} = await import(modUrl);

  const [x, y, z] = craterPosition(0, 0, R_EARTH_M);
  assert.ok(Math.abs(x - R_EARTH_M) < 1 && Math.abs(y) < 1 && Math.abs(z) < 1);
  const [px, py, pz] = craterPosition(90, 0, R_EARTH_M);
  assert.ok(Math.abs(pz - R_EARTH_M) < 1 && Math.abs(px) < 1 && Math.abs(py) < 1);

  const st = createDepthState();
  const c1 = recordImpact(st, {kind: 'asteroid', lat: 40.7, lon: -74.0, day: 5});
  const c2 = recordImpact(st, {kind: 'asteroid', lat: 40.9, lon: -73.8, day: 8});
  assert.equal(c1.id, c2.id, 'nearby same-kind hit updates existing crater');
  assert.equal(st.craters.length, 1);

  for (let i = 0; i < MAX_CRATERS + 5; i++) {
    recordImpact(st, {kind: 'volcano', lat: -50 + i * 4, lon: -100 + i * 8, day: 10 + i});
  }
  assert.equal(st.craters.length, MAX_CRATERS, 'crater list respects cap');
});

test('cellStressState scales pulse and swell with infection/virions and calms with antibodies', async () => {
  const {cellStressState} = await import(modUrl);

  const calm = cellStressState({infectedPpm: 0, abHits: 0, virionHits: 0});
  const stressed = cellStressState({infectedPpm: 30000, abHits: 0, virionHits: 4});
  const shielded = cellStressState({infectedPpm: 0, abHits: 8, virionHits: 0});

  assert.ok(stressed.stress > calm.stress);
  assert.ok(stressed.pulseHz > calm.pulseHz);
  assert.ok(stressed.swellScale > calm.swellScale);
  assert.ok(shielded.defense > 0.8);
  assert.equal(shielded.stress, 0);
});

test('streetMood transitions cleanly between panicked, blessed, infected, damaged, and calm', async () => {
  const {streetMood} = await import(modUrl);

  assert.equal(streetMood({panickedUntil: 5000, nowMs: 1000}).id, 'panicked');
  assert.equal(streetMood({blessedUntil: 5000, nowMs: 1000}).id, 'blessed');
  assert.equal(streetMood({infectedPpm: 25000, nowMs: 1000}).id, 'infected');
  assert.equal(streetMood({disasterKind: 2, nowMs: 1000}).id, 'tense');
  assert.equal(streetMood({nowMs: 1000}).id, 'calm');
});
