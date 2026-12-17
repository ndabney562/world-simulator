// Unit tests for ADR 0051: continuous deep scales (Molecular -> Planck), piecewise ruler projection,
// deep metric formatting, box-free interactive discovery, and full-ladder scale verbs.
const test = require('node:test');
const assert = require('node:assert');

const deep = () => import('../../web/prototype/deep-scales-rules.js');
const verbs = () => import('../../web/prototype/scale-verbs-rules.js');

test('deepLayerWeights crossfade continuously across all 5 deep scales with zero gaps', async () => {
  const {deepLayerWeights} = await deep();
  assert.equal(deepLayerWeights(-6.6).active, false);
  assert.equal(deepLayerWeights(-6.6).cellFade, 1);

  // Every deep stop activates its own layer cleanly.
  assert.ok(deepLayerWeights(-8.7).molecular > 0.9, 'molecular peak at -8.7');
  assert.ok(deepLayerWeights(-9.5).atomic > 0.9, 'atomic peak at -9.5');
  assert.ok(deepLayerWeights(-14.3).nucleus > 0.9, 'nucleus peak at -14.3');
  assert.ok(deepLayerWeights(-15.1).proton > 0.9, 'proton peak at -15.1');
  assert.ok(deepLayerWeights(-34.8).planck > 0.9, 'planck peak at -34.8');

  // Sweep from -7.3 down to -35.0: at every point at least one layer is visible (no black gap).
  for (let L = -7.3; L >= -35.0; L -= 0.4) {
    const w = deepLayerWeights(L);
    const total = w.cellFade + w.molecular + w.atomic + w.nucleus + w.proton + w.planck;
    assert.ok(total > 0.15, `continuous visibility at L=${L.toFixed(1)} (sum=${total.toFixed(2)})`);
  }
});

test('piecewise ruler projection round-trips cleanly from Observable Universe to Planck Scale', async () => {
  const {rulerFracForL, LForRulerFrac, DEEP_MIN_L} = await deep();
  assert.equal(rulerFracForL(27.0), 0);
  assert.equal(rulerFracForL(DEEP_MIN_L), 1);
  for (const L of [26.9, 21.0, 13.1, 7.1, 2.4, 0.3, -4.2, -6.6, -8.7, -9.5, -14.3, -15.1, -34.8]) {
    const f = rulerFracForL(L);
    assert.ok(f >= 0 && f <= 1, `frac in [0,1] for L=${L}`);
    assert.ok(Math.abs(LForRulerFrac(f) - L) < 1e-6, `round-trip for L=${L}`);
  }
});

test('deep metric width formatter handles nm, pm, fm, and theoretical Planck lengths', async () => {
  const {fmtWidthDeep} = await deep();
  assert.match(fmtWidthDeep(-8.7), /2\.0 nm across/);
  assert.match(fmtWidthDeep(-9.5), /316 pm across/);
  assert.match(fmtWidthDeep(-14.3), /5\.01 fm across/);
  assert.match(fmtWidthDeep(-15.1), /0\.79 fm across/);
  assert.match(fmtWidthDeep(-34.8), /ℓ_P \(theoretical\)/);
});

test('interactive discovery covers every scale and explicitly marks Planck as THEORETICAL', async () => {
  const {discoverForL} = await deep();
  assert.equal(discoverForL(26.5).id, 'cosmic_web');
  assert.equal(discoverForL(21.0).id, 'milky_way');
  assert.equal(discoverForL(13.1).id, 'solar_system');
  assert.equal(discoverForL(7.1).id, 'planet_earth');
  assert.equal(discoverForL(2.4).id, 'street_district');
  assert.equal(discoverForL(0.3).id, 'human_organism');
  assert.equal(discoverForL(-4.2).id, 'cellular_capillary');
  assert.equal(discoverForL(-6.6).id, 'pathogen_scale');
  assert.equal(discoverForL(-8.7).id, 'molecular_ifitm3');
  assert.equal(discoverForL(-9.5).id, 'atomic_gc');
  assert.equal(discoverForL(-14.3).id, 'carbon12_nucleus');
  assert.equal(discoverForL(-15.1).id, 'proton_qcd');
  const planck = discoverForL(-34.8);
  assert.equal(planck.id, 'planck_foam');
  assert.match(planck.title, /THEORETICAL/);
  assert.match(planck.fact, /THEORETICAL/);
});

test('scaleModeFor and verbsForScale route all cosmic and quantum scales with >= 2 verbs each', async () => {
  const {scaleModeFor, verbsForScale} = await verbs();
  assert.equal(scaleModeFor({spaceActive: true, spaceL: 25.0}), 'cosmic');
  assert.equal(scaleModeFor({spaceActive: true, spaceL: 21.0}), 'galaxy');
  assert.equal(scaleModeFor({spaceActive: true, spaceL: 13.1}), 'space');
  assert.equal(scaleModeFor({microActive: true, microL: -8.7}), 'molecular');
  assert.equal(scaleModeFor({microActive: true, microL: -9.5}), 'atomic');
  assert.equal(scaleModeFor({microActive: true, microL: -14.3}), 'nucleus');
  assert.equal(scaleModeFor({microActive: true, microL: -15.1}), 'proton');
  assert.equal(scaleModeFor({microActive: true, microL: -34.8}), 'planck');

  for (const mode of ['cosmic', 'galaxy', 'space', 'globe', 'street', 'micro', 'molecular', 'atomic', 'nucleus', 'proton', 'planck']) {
    assert.ok(verbsForScale(mode).length >= 2, `${mode} has at least 2 interactive verbs`);
  }
});

test('direct 3D tap-to-inspect targets cover all 5 deep scales and link to valid causal actions', async () => {
  const {INSPECT_TARGETS, inspectEntryFor, causalEffectFor} = await deep();
  const byScale = new Set();
  for (const [id, entry] of Object.entries(INSPECT_TARGETS)) {
    assert.equal(inspectEntryFor(id), entry);
    assert.ok(entry.title && entry.fact && entry.action && entry.actionLabel, `${id} has complete metadata`);
    assert.ok(causalEffectFor(entry.action), `${id} action ${entry.action} has a causal physics rule`);
    byScale.add(entry.scale);
  }
  for (const scale of ['molecular', 'atomic', 'nucleus', 'proton', 'planck']) {
    assert.ok(byScale.has(scale), `inspectable 3D subjects exist for ${scale}`);
  }
  assert.match(inspectEntryFor('planck_foam').title, /THEORETICAL/);
  assert.equal(inspectEntryFor('nonexistent_target'), null);
});

test('cross-scale causal physics maps every cosmic and deep verb to real simulation ripples', async () => {
  const {causalEffectFor} = await deep();
  const {verbsForScale} = await verbs();
  const validSimEffects = new Set(['none', 'aid', 'outbreak', 'disaster', 'aid_global', 'disaster_global']);
  for (const mode of ['cosmic', 'galaxy', 'molecular', 'atomic', 'nucleus', 'proton', 'planck']) {
    for (const v of verbsForScale(mode)) {
      const c = causalEffectFor(v.id);
      assert.ok(c, `verb ${v.id} (${mode}) has a causal physics mapping`);
      assert.ok(validSimEffects.has(c.simEffect), `verb ${v.id} has valid simEffect ${c.simEffect}`);
      assert.ok(c.toast && c.flash, `verb ${v.id} has feedback toast and flash`);
    }
  }
  assert.equal(causalEffectFor('transcribe').simEffect, 'aid');
  assert.equal(causalEffectFor('uv_mutate').simEffect, 'outbreak');
  assert.equal(causalEffectFor('supernova').simEffect, 'disaster_global');
  assert.equal(causalEffectFor('unknown_verb'), null);
});

