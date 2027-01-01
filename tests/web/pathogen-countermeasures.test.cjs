const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..', '..');
let mod;

test.before(async () => {
  mod = await import(pathToFileURL(path.join(ROOT, 'web/prototype/pathogen-rules.js')).href);
});

function parseRustCountermeasures(rsSrc) {
  const out = {};
  const armRe = /Self::(Virus|Bacterium|Fungus|Prion)\s*=>\s*CountermeasureProfile\s*\{([\s\S]*?)\}/g;
  for (const m of rsSrc.matchAll(armRe)) {
    const key = m[1].toLowerCase();
    const body = m[2];
    const num = field => {
      const fm = body.match(new RegExp(`\\b${field}\\s*:\\s*(\\d+)\\s*,`));
      assert.ok(fm, `missing or non-literal Rust field ${key}.${field}`);
      return Number(fm[1]);
    };
    out[key] = {
      surfacePersistence: num('surface_persistence_permille'),
      mutationDrift: num('mutation_drift_permille'),
      vaccineCap: num('vaccine_efficacy_cap_permille'),
      drugEfficacy: num('drug_efficacy_permille'),
      supplyBan: num('supply_chain_ban_efficacy_permille'),
    };
  }
  return out;
}

test('PATHOGEN_INFO countermeasure profiles match ws-sim permille constants', () => {
  const rs = fs.readFileSync(path.join(ROOT, 'core/crates/ws-sim/src/pathogen.rs'), 'utf8');
  assert.ok(rs.includes('pub struct CountermeasureProfile'), 'ws-sim defines CountermeasureProfile');
  assert.ok(rs.includes('pub const fn countermeasures(self)'), 'ws-sim defines Pathogen::countermeasures()');
  const rustProfiles = parseRustCountermeasures(rs);
  assert.deepEqual(Object.keys(rustProfiles).sort(), [...mod.PATHOGEN_NAMES].sort());

  for (const name of mod.PATHOGEN_NAMES) {
    const info = mod.PATHOGEN_INFO[name];
    assert.ok(typeof info.controlLever === 'string' && info.controlLever.length > 8, `${name} exposes controlLever`);
    const c = info.countermeasures;
    assert.deepEqual(c, rustProfiles[name], `${name} web countermeasures must match ws-sim permille table`);
    for (const k of ['surfacePersistence', 'mutationDrift', 'vaccineCap', 'drugEfficacy', 'supplyBan']) {
      assert.ok(Number.isInteger(c[k]) && c[k] >= 0 && c[k] <= 1000, `${name}.${k} in 0..=1000`);
    }
  }
  assert.equal(mod.PATHOGEN_INFO.prion.countermeasures.vaccineCap, 0);
  assert.equal(mod.PATHOGEN_INFO.prion.countermeasures.drugEfficacy, 0);
  assert.equal(mod.PATHOGEN_INFO.fungus.countermeasures.vaccineCap, 0);
  assert.ok(mod.PATHOGEN_INFO.bacterium.countermeasures.drugEfficacy > mod.PATHOGEN_INFO.virus.countermeasures.drugEfficacy);
  assert.ok(mod.PATHOGEN_INFO.virus.countermeasures.vaccineCap > mod.PATHOGEN_INFO.bacterium.countermeasures.vaccineCap);

  // Verify the Outbreak visible #pathogen-blurb renders each pathogen's controlLever
  const plagueSrc = fs.readFileSync(path.join(ROOT, 'web/prototype/plague.js'), 'utf8');
  assert.match(plagueSrc, /r\.id\s*=\s*'pathogen-blurb'[\s\S]{0,160}i\.controlLever/, 'plague.js #pathogen-blurb must render controlLever');

  // Verify a self-contained literal Rust fixture parses cleanly, while a non-literal expression fails on that exact field
  const validFixture = `
    Self::Virus => CountermeasureProfile {
      surface_persistence_permille: 150,
      mutation_drift_permille: 85,
      vaccine_efficacy_cap_permille: 900,
      drug_efficacy_permille: 350,
      supply_chain_ban_efficacy_permille: 100,
    }
  `;
  assert.equal(parseRustCountermeasures(validFixture).virus.surfacePersistence, 150);
  const nonLiteralFixture = validFixture.replace('surface_persistence_permille: 150,', 'surface_persistence_permille: 150 + 1,');
  assert.throws(
    () => parseRustCountermeasures(nonLiteralFixture),
    /missing or non-literal Rust field virus\.surface_persistence_permille/
  );
});
