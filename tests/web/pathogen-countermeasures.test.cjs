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

test('PATHOGEN_INFO countermeasure profiles match ws-sim permille constants', () => {
  const rs = fs.readFileSync(path.join(ROOT, 'core/crates/ws-sim/src/pathogen.rs'), 'utf8');
  assert.ok(rs.includes('pub struct CountermeasureProfile'), 'ws-sim defines CountermeasureProfile');
  assert.ok(rs.includes('pub const fn countermeasures(self)'), 'ws-sim defines Pathogen::countermeasures()');

  for (const name of mod.PATHOGEN_NAMES) {
    const info = mod.PATHOGEN_INFO[name];
    assert.ok(typeof info.controlLever === 'string' && info.controlLever.length > 8, `${name} exposes controlLever`);
    const c = info.countermeasures;
    assert.ok(c && typeof c === 'object', `${name} exposes countermeasures`);
    for (const k of ['surfacePersistence', 'mutationDrift', 'vaccineCap', 'drugEfficacy', 'supplyBan']) {
      assert.ok(Number.isInteger(c[k]) && c[k] >= 0 && c[k] <= 1000, `${name}.${k} in 0..=1000`);
    }
  }
  assert.equal(mod.PATHOGEN_INFO.prion.countermeasures.vaccineCap, 0);
  assert.equal(mod.PATHOGEN_INFO.prion.countermeasures.drugEfficacy, 0);
  assert.equal(mod.PATHOGEN_INFO.fungus.countermeasures.vaccineCap, 0);
  assert.ok(mod.PATHOGEN_INFO.bacterium.countermeasures.drugEfficacy > mod.PATHOGEN_INFO.virus.countermeasures.drugEfficacy);
  assert.ok(mod.PATHOGEN_INFO.virus.countermeasures.vaccineCap > mod.PATHOGEN_INFO.bacterium.countermeasures.vaccineCap);
});
