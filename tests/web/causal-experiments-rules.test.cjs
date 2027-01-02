const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const ROOT = path.resolve(__dirname, '..', '..');
let mod;
let ladderMod;

test.before(async () => {
  mod = await import(pathToFileURL(path.join(ROOT, 'web/prototype/causal-experiments-rules.js')).href);
  ladderMod = await import(pathToFileURL(path.join(ROOT, 'web/prototype/scale-ladder-rules.js')).href);
});

test('1. Exports exactly 6 experiments with unique IDs', () => {
  assert.equal(mod.CAUSAL_EXPERIMENTS.length, 6, 'Expected exactly 6 causal experiments');
  const idSet = new Set(mod.CAUSAL_EXPERIMENTS.map((e) => e.id));
  assert.equal(idSet.size, 6, 'Experiment IDs must be unique');
});

test('2. Every experiment affects >= 4 distinct rungs aligned 1-to-1 with SCALE_LADDER', () => {
  assert.equal(mod.SCALE_LADDER_IDS.length, 17, 'Scale ladder must contain 17 canonical rungs');
  assert.deepEqual(
    mod.SCALE_LADDER_IDS,
    ladderMod.SCALE_LADDER.map((s) => s.id),
    'SCALE_LADDER_IDS must match scale-ladder-rules.js 1-to-1'
  );
  for (const exp of mod.CAUSAL_EXPERIMENTS) {
    assert.ok(
      exp.impacts.length >= mod.MIN_RUNGS_PER_EXPERIMENT,
      `Experiment ${exp.id} has ${exp.impacts.length} rungs, expected >= ${mod.MIN_RUNGS_PER_EXPERIMENT}`
    );
    const affectedSet = new Set(exp.impacts.map((i) => i.rungId));
    assert.equal(affectedSet.size, exp.impacts.length, `Experiment ${exp.id} has duplicate rung impacts`);
    for (const impact of exp.impacts) {
      const idx = mod.SCALE_LADDER_IDS.indexOf(impact.rungId);
      assert.ok(idx !== -1, `Impact rungId "${impact.rungId}" not in SCALE_LADDER_IDS`);
      assert.equal(impact.rungIndex, idx, `rungIndex mismatch on ${exp.id}:${impact.rungId}`);
      assert.equal(impact.log10Meters, ladderMod.SCALE_LADDER[idx].L, `log10Meters mismatch on ${exp.id}:${impact.rungId}`);
    }
  }
});

test('3. Every impact blurb across all 6 experiments is non-empty and <= 160 characters', () => {
  for (const exp of mod.CAUSAL_EXPERIMENTS) {
    for (const impact of exp.impacts) {
      assert.equal(typeof impact.blurb, 'string', `Blurb in ${exp.id}:${impact.rungId} is not a string`);
      assert.ok(impact.blurb.trim().length > 0, `Blurb in ${exp.id}:${impact.rungId} is empty`);
      assert.ok(
        impact.blurb.length <= mod.MAX_BLURB_CHARS,
        `Blurb in ${exp.id}:${impact.rungId} exceeded ${mod.MAX_BLURB_CHARS} chars: (${impact.blurb.length}) "${impact.blurb}"`
      );
    }
  }
});

test('4. Every experiment includes its own originRungId with direction === "origin"', () => {
  for (const exp of mod.CAUSAL_EXPERIMENTS) {
    const originImpact = exp.impacts.find((i) => i.rungId === exp.originRungId);
    assert.ok(originImpact, `Experiment ${exp.id} missing impact for origin rung ${exp.originRungId}`);
    assert.equal(originImpact.direction, 'origin', `Direction for origin rung in ${exp.id} must be "origin"`);
  }
});

test('5. Planck length experiment has theoretical === true, status === "THEORETICAL", and gated blurbs', () => {
  const planck = mod.getCausalExperiment('planck_length_doubled_theoretical');
  assert.ok(planck, 'Planck length experiment must exist');
  assert.equal(planck.theoretical, true);
  assert.equal(planck.status, 'THEORETICAL');
  for (const impact of planck.impacts) {
    assert.ok(
      impact.blurb.startsWith('[THEORETICAL] '),
      `Planck blurb on ${impact.rungId} must start with "[THEORETICAL] ": "${impact.blurb}"`
    );
  }
});

test('6. All 5 non-Planck experiments have theoretical === false and status === "OBSERVED_PHYSICS"', () => {
  const nonPlanck = mod.CAUSAL_EXPERIMENTS.filter((e) => e.id !== 'planck_length_doubled_theoretical');
  assert.equal(nonPlanck.length, 5);
  for (const exp of nonPlanck) {
    assert.equal(exp.theoretical, false, `Experiment ${exp.id} should have theoretical === false`);
    assert.equal(exp.status, 'OBSERVED_PHYSICS', `Experiment ${exp.id} should have status === "OBSERVED_PHYSICS"`);
    for (const impact of exp.impacts) {
      assert.ok(!impact.blurb.includes('[THEORETICAL]'), `Non-Planck blurb ${exp.id}:${impact.rungId} must not contain [THEORETICAL]`);
    }
  }
});

test('7. evaluateCausalRipple correctly partitions upstream/downstream sorted by rungIndex', () => {
  const res = mod.evaluateCausalRipple('solar_luminosity_plus_5', 'city');
  assert.ok(res !== null, 'Result should not be null');
  assert.equal(res.experimentId, 'solar_luminosity_plus_5');
  assert.equal(res.activeImpact.rungId, 'city');
  assert.equal(res.activeImpact.severity, 'critical');
  // city is index 6 -> upstream (macro): solar (4), planet (5); downstream (micro): street (7), body (8)
  assert.equal(res.upstreamImpacts.length, 2);
  assert.deepEqual(res.upstreamImpacts.map((i) => i.rungId), ['solar', 'planet']);
  assert.equal(res.downstreamImpacts.length, 2);
  assert.deepEqual(res.downstreamImpacts.map((i) => i.rungId), ['street', 'body']);
  assert.deepEqual(res.affectedRungIds, ['solar', 'planet', 'city', 'street', 'body']);
});

test('8. evaluateCausalRipple with unaffected active scale returns activeImpact === null', () => {
  const res = mod.evaluateCausalRipple('blood_ph_acidosis_shift', 'universe');
  assert.ok(res !== null);
  assert.equal(res.activeImpact, null);
  assert.equal(res.affectedRungIds.length, 5);
  assert.equal(res.upstreamImpacts.length, 0);
  assert.equal(res.downstreamImpacts.length, 5);
});

test('9. getCausalExperiment, listExperimentsForScale, and evaluateCausalRipple handle invalid inputs safely', () => {
  assert.equal(mod.getCausalExperiment('nonexistent_id'), null);
  assert.equal(mod.evaluateCausalRipple('nonexistent_id', 'planet'), null);
  assert.equal(mod.getCausalExperiment(null), null);
  assert.equal(mod.getCausalExperiment(123), null);
  assert.deepEqual(mod.listExperimentsForScale(null), []);
  assert.ok(mod.listExperimentsForScale('planet').length >= 3, 'planet should be affected by >= 3 experiments');
});

test('10. Pure deterministic immutability check on repeated evaluations and discover.js wiring', () => {
  const runA = mod.evaluateCausalRipple('carbon_bond_energy_minus_15', 'cell');
  const runB = mod.evaluateCausalRipple('carbon_bond_energy_minus_15', 'cell');
  assert.deepEqual(runA, runB);
  assert.notEqual(runA, runB, 'Should return new wrapper objects per evaluation while preserving purity');

  const discoverJs = fs.readFileSync(path.join(ROOT, 'web/prototype/discover.js'), 'utf8');
  const discoverCss = fs.readFileSync(path.join(ROOT, 'web/prototype/discover.css'), 'utf8');
  assert.ok(
    discoverJs.includes('evaluateCausalRipple')
      && discoverJs.includes('setExperiment')
      && discoverJs.includes('clearExperiment')
      && discoverJs.includes('toggleExperiment')
      && discoverJs.includes('isScaleTheoretical')
      && discoverJs.includes('formatCausalRippleText')
      && discoverJs.includes('dw-exp-toggle')
      && discoverJs.includes('dw-exp-tray'),
    'discover.js should wire causal ripple helpers and box-free What-If HUD toggle controls'
  );
  assert.ok(
    discoverCss.includes('.dw-exp-toggle') && discoverCss.includes('.dw-exp-tray') && discoverCss.includes('.dw-exp-pill'),
    'discover.css should style the box-free What-If HUD toggle and experiment pills'
  );
});

test('11. isScaleTheoretical only flags theoretical when scale is theoretical or active theoretical experiment affects it', () => {
  const planckOnCity = mod.evaluateCausalRipple('planck_length_doubled_theoretical', 'city');
  assert.equal(planckOnCity.activeImpact, null);
  assert.equal(
    mod.isScaleTheoretical('OBSERVED', planckOnCity),
    false,
    'Unaffected observed scale must not be tagged THEORETICAL when Planck experiment is active'
  );

  const planckOnGalaxy = mod.evaluateCausalRipple('planck_length_doubled_theoretical', 'galaxy');
  assert.ok(planckOnGalaxy.activeImpact !== null);
  assert.equal(
    mod.isScaleTheoretical('OBSERVED', planckOnGalaxy),
    true,
    'Observed scale impacted by theoretical Planck experiment must be tagged THEORETICAL'
  );

  assert.equal(mod.isScaleTheoretical('THEORETICAL', null), true);
  assert.equal(mod.isScaleTheoretical('OBSERVED', mod.evaluateCausalRipple('solar_luminosity_plus_5', 'planet')), false);
});

test('12. formatCausalRippleText never duplicates [THEORETICAL] prefix and falls back cleanly', () => {
  const planckOnPlanck = mod.evaluateCausalRipple('planck_length_doubled_theoretical', 'planck');
  const planckLine = mod.formatCausalRippleText(planckOnPlanck, 'Fallback ripple');
  assert.equal(
    (planckLine.match(/\[THEORETICAL\]/g) || []).length,
    1,
    `Expected exactly one [THEORETICAL] prefix, got: "${planckLine}"`
  );
  assert.ok(planckLine.startsWith('[THEORETICAL] Planck length x2: Doubling Planck length'));

  const solarOnPlanet = mod.evaluateCausalRipple('solar_luminosity_plus_5', 'planet');
  const solarLine = mod.formatCausalRippleText(solarOnPlanet, 'Fallback ripple');
  assert.ok(solarLine.startsWith('Solar output +5%: '));
  assert.ok(!solarLine.includes('[THEORETICAL]'));

  const planckOnCity = mod.evaluateCausalRipple('planck_length_doubled_theoretical', 'city');
  assert.equal(mod.formatCausalRippleText(planckOnCity, 'Observed city ripple'), 'Observed city ripple');
  assert.equal(mod.formatCausalRippleText(null, ''), '');
});

test('13. resolveCausalScaleRungId maps live discoverForLayer->enrichDiscoveryEntry organ/cellular/inspect entries and isolates non-human matter', async () => {
  const {discoverForLayer} = await import(pathToFileURL(path.join(ROOT, 'web/prototype/depth-lock-rules.js')).href);
  const {discoverForL} = await import(pathToFileURL(path.join(ROOT, 'web/prototype/deep-scales-rules.js')).href);
  const {bioDiscoveryFor} = await import(pathToFileURL(path.join(ROOT, 'web/prototype/bio-systems-rules.js')).href);
  const {matterDiscoveryFor} = await import(pathToFileURL(path.join(ROOT, 'web/prototype/matter-rules.js')).href);
  const {enrichDiscoveryEntry} = await import(pathToFileURL(path.join(ROOT, 'web/prototype/scale-discovery-rules.js')).href);

  const runLive = (layerId, L, matterId, bioSystemId) => {
    const base = discoverForLayer({
      layerId, L, matterId, bioSystemId, streetActive: false, personFollowing: false,
      discoverForL, bioDiscoveryFor, matterDiscoveryFor,
    });
    const enriched = enrichDiscoveryEntry(base, {layerId, L, matterId, bioSystemId});
    return mod.resolveCausalScaleRungId(enriched, {L, layerId, matterId});
  };

  assert.equal(runLive('body', -0.38, 'human', 'cardiovascular'), 'body');
  assert.equal(runLive('cellular', -2.55, 'human', 'cardiovascular'), 'capillary');
  assert.equal(runLive('cellular', -4.2, 'human', 'cardiovascular'), 'cell');
  // Crossing L = -3.4 within the same cellular_capillary:<organ> scaleRuleId switches capillary <-> cell.
  const organCapillaryEntry = {scaleRuleId: 'cellular_capillary:cardiovascular'};
  assert.equal(mod.resolveCausalScaleRungId(organCapillaryEntry, {L: -2.55, layerId: 'cellular', matterId: 'human'}), 'capillary');
  assert.equal(mod.resolveCausalScaleRungId(organCapillaryEntry, {L: -4.2, layerId: 'cellular', matterId: 'human'}), 'cell');
  assert.equal(runLive('cellular', -6.6, 'human', 'cardiovascular'), 'pathogen');
  assert.equal(runLive('cellular', -4.2, 'plant', 'atlas'), null);
  assert.equal(runLive('space', 11.2, 'plant', 'atlas'), 'solar');
  assert.equal(mod.resolveCausalScaleRungId({scale: 'molecular'}, {matterId: 'human'}), 'dna');
  assert.equal(mod.resolveCausalScaleRungId({scale: 'molecular'}, {matterId: 'plant'}), null);
  // Micro/quantum branches reject non-human matter even if layerId is earth/cached.
  assert.equal(mod.resolveCausalScaleRungId({scale: 'molecular'}, {layerId: 'earth', matterId: 'plant'}), null);
  assert.equal(mod.resolveCausalScaleRungId(organCapillaryEntry, {L: -4.2, layerId: 'earth', matterId: 'plant'}), null);
  assert.equal(mod.resolveCausalScaleRungId({scaleRuleId: 'earth_orbit'}, {matterId: 'human'}), 'planet');
  assert.equal(mod.resolveCausalScaleRungId({scale: 'planck'}, {matterId: 'human'}), 'planck');
  assert.equal(mod.resolveCausalScaleRungId(null), null);

  const discoverJs = fs.readFileSync(path.join(ROOT, 'web/prototype/discover.js'), 'utf8');
  const discoverCss = fs.readFileSync(path.join(ROOT, 'web/prototype/discover.css'), 'utf8');
  const biomeFlyerCss = fs.readFileSync(path.join(ROOT, 'web/prototype/biome-flyer.css'), 'utf8');
  assert.ok(
    discoverJs.includes("window.addEventListener('keydown'")
      && discoverJs.includes('stopImmediatePropagation')
      && discoverJs.includes('isWhatIfVisible')
      && discoverJs.includes('isModalOpen')
      && discoverJs.includes('.goals-sheet:not([hidden])')
      && discoverJs.includes('hasBlockingOverlay')
      && discoverJs.includes('lastLayerId')
      && discoverJs.includes('resolveCausalScaleRungId')
      && discoverJs.includes("${causalRungId || ''}")
      && discoverJs.includes("layerId: 'quantum'")
      && discoverJs.includes("whatIfDock.id = 'what-if-dock'")
      && discoverJs.includes('document.body.append(root, whatIfDock)'),
    'discover.js should mount #what-if-dock outside #discover-whisper, guard modals (.goals-sheet included), include causalRungId in sync key, and force quantum layerId in inspect()'
  );
  // Regression guard: #what-if-dock stays reachable in Explore mode while #discover-whisper stays hidden over #host-card / scale-strip-bottom.
  assert.ok(
    discoverCss.includes('body.hud:not(.micro):not(.space) #discover-whisper')
      && discoverCss.includes('body.hud.scale-strip-bottom #discover-whisper')
      && !discoverCss.includes('body.hud:not(.micro):not(.space) #what-if-dock')
      && !discoverCss.includes('body.hud.scale-strip-bottom #what-if-dock')
      && discoverCss.includes('#what-if-dock .dw-exp-toggle')
      && biomeFlyerCss.includes('body.biome-flyer-open #what-if-dock'),
    'discover.css must keep #what-if-dock reachable in Explore mode while keeping #discover-whisper hidden over #host-card / scale-strip-bottom'
  );
  // Focus restoration: Escape, experiment pill click, and Off button click all return focus to expToggleBtn.
  assert.ok(
    (discoverJs.match(/expToggleBtn\.focus\?\.\(\)/g) || []).length >= 3,
    'discover.js should restore focus to expToggleBtn after applying, clearing, or escaping the What-If tray'
  );
});
