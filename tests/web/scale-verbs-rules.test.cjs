const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const modUrl = pathToFileURL(path.resolve(__dirname, '../../web/prototype/scale-verbs-rules.js')).href;

test('scaleModeFor and verbsForScale route every scale cleanly', async () => {
  const {scaleModeFor, verbsForScale} = await import(modUrl);

  assert.equal(scaleModeFor({spaceActive: true}), 'space');
  assert.equal(scaleModeFor({microActive: true, microL: -4.2}), 'micro');
  assert.equal(scaleModeFor({microActive: true, microL: 0.2}), 'street');
  assert.equal(scaleModeFor({streetsActive: true}), 'street');
  assert.equal(scaleModeFor({personFollowing: true}), 'street');
  assert.equal(scaleModeFor({}), 'globe');

  assert.equal(verbsForScale('globe', {inCampaign: false}).length, 4);
  assert.equal(verbsForScale('globe', {inCampaign: true}).length, 0);
  assert.deepEqual(verbsForScale('street').map(v => v.id), ['smite', 'bless', 'infect', 'panic', 'calm']);
  assert.deepEqual(verbsForScale('micro').map(v => v.id), ['antibodies', 'virions', 'fever', 'antiviral']);
  assert.deepEqual(verbsForScale('space').map(v => v.id), ['asteroid', 'comet', 'solar_flare']);
});

test('Space asteroid/comet projectile accelerates to Earth and impacts cleanly', async () => {
  const {pickImpactLatLon, createSpaceProjectile, stepSpaceProjectile} = await import(modUrl);

  const aimed = pickImpactLatLon(0, 35.68, 139.69);
  assert.deepEqual(aimed, {lat: 35.68, lon: 139.69});
  const fallback = pickImpactLatLon(2);
  assert.ok(Number.isFinite(fallback.lat) && Number.isFinite(fallback.lon));

  const p = createSpaceProjectile({kind: 'asteroid', start: [1e8, 0, 0], end: [0, 0, 0], dur: 1.0, lat: 40.7, lon: -74});
  const s1 = stepSpaceProjectile(p, 0.5);
  assert.equal(s1.justImpacted, false);
  assert.ok(s1.pos[0] > 0 && s1.pos[0] < 1e8);
  assert.ok(s1.pos[1] > 0, 'curved arc lifts mid-flight');

  const s2 = stepSpaceProjectile(p, 0.6);
  assert.equal(s2.justImpacted, true);
  assert.deepEqual(s2.pos, [0, 0, 0]);
  assert.equal(p.impacted, true);

  // Subsequent ticks do not double-impact.
  const s3 = stepSpaceProjectile(p, 0.5);
  assert.equal(s3.justImpacted, false);
});

test('Cell fight hit detection, combo multiplier, and world-effect milestones', async () => {
  const {createCellFight, findCellTargets, scoreCellShot, CELL_BASE_POINTS} = await import(modUrl);

  const virions = [
    {x: 100, y: 100, state: 0},
    {x: 115, y: 105, state: 1},
    {x: 102, y: 101, state: 2}, // already neutralized, ignored
    {x: 350, y: 350, state: 0},
  ];
  const hits = findCellTargets(105, 102, virions, 50);
  assert.equal(hits.length, 2);
  assert.equal(hits[0].index, 0);

  const fight = createCellFight('antibodies');
  const r1 = scoreCellShot(fight, 2, 1000);
  assert.equal(r1.combo, 1);
  assert.equal(r1.points, CELL_BASE_POINTS * 2);
  assert.equal(r1.triggerWorldEffect, false);

  const r2 = scoreCellShot(fight, 2, 2000); // hits reaches 4 -> triggers Aid milestone
  assert.equal(r2.combo, 2);
  assert.equal(r2.points, CELL_BASE_POINTS * 2 * 2);
  assert.equal(r2.triggerWorldEffect, true);

  // Miss resets combo.
  const r3 = scoreCellShot(fight, 0, 2500);
  assert.equal(r3.combo, 0);
  assert.equal(r3.points, 0);
  assert.equal(fight.bestCombo, 2);
});

test('Street target picker prefers nearest tapped resident, then selected, then followed', async () => {
  const {pickStreetTarget, streetVerbMeta} = await import(modUrl);

  const crowd = [{id: 10, x: 50, y: 50}, {id: 22, x: 200, y: 200}];
  assert.equal(pickStreetTarget(crowd, 205, 195), 22);
  assert.equal(pickStreetTarget(crowd, 400, 400, {selectedId: 7}), 7);
  assert.equal(pickStreetTarget(crowd, null, null, {followId: 9}), 9);
  assert.equal(pickStreetTarget([], null, null), -1);

  assert.equal(streetVerbMeta('smite').sfx, 'smite');
  assert.equal(streetVerbMeta('bless').kind, 'aid');
  assert.equal(streetVerbMeta('unknown'), null);
});

test('cellTapAllowed: matter samples ignore combat taps (Codex P2, PR #272)', async () => {
  const {cellTapAllowed} = await import('../../web/prototype/scale-verbs-rules.js');
  assert.equal(cellTapAllowed({microActive: true, layerId: 'cellular', matterId: 'human'}), true);
  assert.equal(cellTapAllowed({microActive: true, layerId: 'cellular', matterId: 'water'}), false);
  assert.equal(cellTapAllowed({microActive: true, layerId: 'body', matterId: 'human'}), false);
  assert.equal(cellTapAllowed({microActive: false, layerId: 'cellular'}), false);
  assert.equal(cellTapAllowed({microActive: true, layerId: null, microL: -2}), true);
  assert.equal(cellTapAllowed({microActive: true, layerId: null, microL: -0.5}), false);
});

test('Body dock casts use the cast lifecycle and Body zoom keeps aim (Codex P2s, PR #272)', () => {
  const fs = require('node:fs'), path = require('node:path');
  const root = path.join(__dirname, '..', '..');
  const sv = fs.readFileSync(path.join(root, 'web/prototype/scale-verbs.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'web/prototype/app.js'), 'utf8');
  const body = sv.slice(sv.indexOf("if (mode === 'body') {"), sv.indexOf("if (mode === 'micro') {"));
  assert.ok(body.length > 0);
  assert.doesNotMatch(body, /^\s*sim\?\.(aid|castOutbreak)\?\.\(/m, 'no bare sim casts in Body');
  assert.match(body, /bodyCast\('outbreak', loc\.lat, loc\.lon, \(\) => sim\?\.castOutbreak/);
  assert.match(sv, /function bodyCast[\s\S]{0,300}plague\.acceptCast\(power, lat, lon, placeId\)/);
  assert.doesNotMatch(body, /immune speed boosted/, 'Fever copy must not claim a boost Body does not apply');
  assert.match(app, /layerId === 'body' && \(prevLayer !== 'body' \|\| opts\.resetFraming\)/);
  assert.match(app, /= earthZoomCeiling\(DEPTH_LAYERS\.earth\.maxL[\s\S]{0,120}ctl\.maximumZoomDistance = max;/);
});

test('Body accepted casts reach the cast hooks (missions, goals) via plague.acceptCast (Codex round 2, PR #272)', () => {
  const fs = require('node:fs'), path = require('node:path');
  const pl = fs.readFileSync(path.join(__dirname, '..', '..', 'web/prototype/plague.js'), 'utf8');
  assert.match(pl, /const acceptCast = \(power, lat, lon, placeId\) => \{ start\(\); for \(const f of castHooks\) f\(power, lat, lon, placeId, \{source: 'body'\}\); \}/);
  assert.match(pl, /onCast: addCastHook, start, acceptCast,/);
});

test('Body casts skip Globe bonuses; Earth bound reapplies on Body exit; fever fades in every view (Codex round 3, PR #272)', () => {
  const fs = require('node:fs'), path = require('node:path'), root = path.join(__dirname, '..', '..');
  const read = f => fs.readFileSync(path.join(root, f), 'utf8');
  assert.match(read('web/prototype/missions.js'), /onCast\?\.\(\(power, lat, lon, placeId, meta\)[\s\S]{0,200}if \(activeBonus && meta\?\.source !== 'body'\)/);
  assert.match(read('web/prototype/app.js'), /if \(micro\?\.active\) \{ micro\.exit\(true\); syncEarthZoomBound\(\);/);
  const micro = read('web/prototype/micro.js');
  const frame = micro.indexOf('function microFrame('), atlasReturn = micro.indexOf('wasInAtlas = true;', frame), decay = micro.indexOf('fxFeverT = Math.max(0, fxFeverT - dt)', frame);
  assert.ok(decay > frame && decay < atlasReturn, 'fever timer must decay before the Body Atlas early return');
  assert.equal(micro.split('fxFeverT = Math.max(0, fxFeverT - dt)').length - 1, 1);
});

test('Globe verbs ignore Body casts; rail jumps use the canonical Earth bound; dead hosts get the city-wide toast (fresh Codex review, PR #272)', () => {
  const fs = require('node:fs'), path = require('node:path'), root = path.join(__dirname, '..', '..');
  const read = f => fs.readFileSync(path.join(root, f), 'utf8');
  const sv = read('web/prototype/scale-verbs.js');
  assert.match(sv, /onCast\?\.\(\(power, lat, lon, placeId, meta\) => \{[\s\S]{0,120}if \(!activeGlobeVerb \|\| meta\?\.source === 'body'\) return;/);
  assert.match(sv, /const hostAlive = \(\) => !!micro\?\.host && \(micro\.state\?\.health \?\? micro\.host\.health\) !== 2;/);
  assert.doesNotMatch(sv, /toast\(micro\?\.host \?/);
  assert.match(read('web/prototype/app.js'), /function flyToL[\s\S]{0,120}if \(L > DEPTH_LAYERS\.earth\.maxL\)[^\n]*\n\s*flight = null;/);
});
