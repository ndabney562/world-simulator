const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..', '..');
let rulesMod;
let ladderMod;

test.before(async () => {
  rulesMod = await import(pathToFileURL(path.join(ROOT, 'web/prototype/scale-discovery-rules.js')).href);
  ladderMod = await import(pathToFileURL(path.join(ROOT, 'web/prototype/scale-ladder-rules.js')).href);
});

test('SCALE_DISCOVERY_RULES aligns 1-to-1 with all 17 SCALE_LADDER stops with descending L and concise copy', () => {
  const rules = rulesMod.SCALE_DISCOVERY_RULES;
  const ladder = ladderMod.SCALE_LADDER;
  assert.equal(rules.length, 17);
  assert.equal(rules.length, ladder.length);

  for (let i = 0; i < rules.length; i++) {
    const r = rules[i];
    const s = ladder[i];
    assert.equal(r.rank, i + 1);
    assert.equal(r.id, s.id, `rank ${i + 1} id must match SCALE_LADDER`);
    assert.equal(r.layer, s.layer, `rank ${i + 1} layer must match SCALE_LADDER`);
    assert.equal(r.log10Meters, s.L, `rank ${i + 1} log10Meters must match SCALE_LADDER`);
    assert.ok(r.discoveryFact.length > 20 && r.discoveryFact.length <= 180, `${r.id} discoveryFact length ${r.discoveryFact.length} must be in (20, 180]`);
    assert.ok(r.causalRippleTooltip.length > 20 && r.causalRippleTooltip.length <= 180, `${r.id} causalRippleTooltip length ${r.causalRippleTooltip.length} must be in (20, 180]`);
    if (i > 0) {
      assert.ok(r.log10Meters < rules[i - 1].log10Meters, `${r.id} (${r.log10Meters}) must be strictly smaller than ${rules[i - 1].id}`);
    }
    if (r.id === 'planck') {
      assert.equal(r.status, 'THEORETICAL');
      assert.ok(r.discoveryFact.includes('[THEORETICAL]'));
    } else {
      assert.equal(r.status, 'OBSERVED');
    }
  }
});

test('scaleDiscoveryFor resolves Universe, Solar, Earth, Cell, Atom, and Theoretical Planck accurately', () => {
  assert.equal(rulesMod.scaleDiscoveryFor('space', 26.9).id, 'universe');
  assert.equal(rulesMod.scaleDiscoveryFor('space', 13.1).id, 'solar');
  assert.equal(rulesMod.scaleDiscoveryFor('earth', 7.12).id, 'planet');
  assert.equal(rulesMod.scaleDiscoveryFor('cellular', -4.2).id, 'cell');
  assert.equal(rulesMod.scaleDiscoveryFor('quantum', -10.2).id, 'atom');
  const planck = rulesMod.scaleDiscoveryFor('quantum', -34.8);
  assert.equal(planck.id, 'planck');
  assert.equal(planck.status, 'THEORETICAL');
});

test('enrichDiscoveryEntry surfaces 17-scale facts & ripples while preserving custom matter/organ/orbit entries and Planck threshold', () => {
  const base = {id: 'milky_way', title: 'MILKY WAY', fact: 'old fact'};
  const galaxy = rulesMod.enrichDiscoveryEntry(base, {layerId: 'space', L: 21.0});
  assert.equal(galaxy.fact, rulesMod.scaleDiscoveryById('galaxy').discoveryFact);
  assert.equal(galaxy.causalRipple, rulesMod.scaleDiscoveryById('galaxy').causalRippleTooltip);
  assert.equal(galaxy.status, 'OBSERVED');

  // Non-human matter keeps its own fact and never appends an unrelated DNA ripple
  const diamond = rulesMod.enrichDiscoveryEntry({id: 'diamond', title: 'DIAMOND', fact: 'Carbon lattice.'}, {layerId: 'quantum', L: -10.2, matterId: 'diamond'});
  assert.equal(diamond.fact, 'Carbon lattice.');
  assert.equal(diamond.causalRipple, '');
  assert.equal(diamond.status, 'OBSERVED');

  // Specific bio organ keeps its own fact
  const heart = rulesMod.enrichDiscoveryEntry({id: 'cardio', title: 'HEART', fact: 'Pumps blood.'}, {layerId: 'body', L: -0.38, bioSystemId: 'cardiovascular'});
  assert.equal(heart.fact, 'Pumps blood.');
  assert.equal(heart.causalRipple, '');

  // Earth orbit keeps its own fact
  const orbit = rulesMod.enrichDiscoveryEntry({id: 'earth_orbit', title: 'EARTH ORBIT', fact: 'High above Earth.'}, {layerId: 'space', L: 9.0});
  assert.equal(orbit.fact, 'High above Earth.');
  assert.equal(orbit.causalRipple, '');

  // THEORETICAL badge activates only in the Planck regime (L <= -31), not at -25
  const midDesert = rulesMod.enrichDiscoveryEntry({id: 'proton', title: 'PROTON', fact: 'x'}, {layerId: 'quantum', L: -25.0});
  assert.equal(midDesert.status, 'OBSERVED');
  const planck = rulesMod.enrichDiscoveryEntry({id: 'planck', title: 'PLANCK', fact: 'x'}, {layerId: 'quantum', L: -34.8});
  assert.equal(planck.status, 'THEORETICAL');
  assert.ok(planck.fact.includes('[THEORETICAL]'));
});

test('discover.js, discover.css, and style.css wire causal ripples, THEORETICAL badge, and mobile warp-cue clearance', () => {
  const discoverJs = fs.readFileSync(path.join(ROOT, 'web/prototype/discover.js'), 'utf8');
  const discoverCss = fs.readFileSync(path.join(ROOT, 'web/prototype/discover.css'), 'utf8');
  const styleCss = fs.readFileSync(path.join(ROOT, 'web/prototype/style.css'), 'utf8');
  assert.ok(discoverJs.includes('enrichDiscoveryEntry') && discoverJs.includes('dw-status') && discoverJs.includes('dw-ripple'), 'discover.js should wire enrichDiscoveryEntry, status badge, and causal ripple line');
  assert.ok(discoverCss.includes('.dw-status') && discoverCss.includes('.dw-ripple'), 'discover.css should style .dw-status and .dw-ripple');
  assert.ok(styleCss.includes('@media (max-width:600px){#scale-warp-cue{top:calc(var(--top,12px) + 158px)}}'), 'style.css should offset #scale-warp-cue below mobile status & bio bars on narrow screens');
});
