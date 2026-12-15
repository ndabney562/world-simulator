// Saves in the browser (ADR 0047): the Rust save through sim.js, and the page's envelope and
// autosave rules (save-rules.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const wasmPath = path.join(__dirname, '../../web/prototype/sim/ws_wasm.wasm');
const load = async seed => (await import('../../web/prototype/sim.js')).loadSim(fs.readFileSync(wasmPath), seed);
const rules = () => import('../../web/prototype/save-rules.js');
const TOKYO = [35.66, 139.7], LAGOS = [6.5, 3.4];
const sig = sim => JSON.stringify([sim.hash().toString(), sim.snapshot().day, sim.goals()]);

test('a saved campaign loads into a fresh world with the same hash, day and points', async () => {
  const a = await load(21);
  a.campaignStart('disorder');
  a.castOutbreak(...TOKYO);
  a.step(40);
  const bytes = a.save();
  assert.ok(bytes.length > 20 && bytes.length < 200);
  const b = await load(1);
  assert.deepEqual(b.load(bytes), {ok: true});
  assert.equal(sig(b), sig(a));
  for (const s of [a, b]) { s.disaster(...TOKYO); s.step(30); }
  assert.equal(sig(b), sig(a), 'the loaded game plays on exactly like the original');
});

test('a sandbox save round-trips', async () => {
  const a = await load(4);
  a.castOutbreak(...LAGOS); a.step(33); a.aid(...LAGOS); a.step(7);
  const b = await load(9);
  assert.deepEqual(b.load(a.save()), {ok: true});
  assert.equal(sig(b), sig(a));
  assert.equal(b.goals(), null);
});

test('a bad, old or tampered save fails safely and changes nothing', async () => {
  const sim = await load(8);
  sim.castOutbreak(...LAGOS); sim.step(12);
  const before = sig(sim), good = sim.save();
  assert.deepEqual(sim.load(new Uint8Array([1, 2, 3])), {error: 'format'});
  const old = good.slice(); old[4] = 0;
  assert.deepEqual(sim.load(old), {error: 'version'});
  const tampered = good.slice(); tampered[22] ^= 0xff; // the saved state hash
  assert.deepEqual(sim.load(tampered), {error: 'mismatch'});
  assert.equal(sig(sim), before);
});

test('a save whose campaign was edited is refused', async () => {
  const a = await load(3);
  a.campaignStart('order');
  const bytes = a.save();
  const side = bytes.slice(); side[43] = 2; // the Start op's side byte: Order -> Disorder
  const b = await load(1);
  assert.deepEqual(b.load(side), {error: 'mismatch'});
  assert.deepEqual(b.load(bytes), {ok: true});
});

test('the base64 envelope round-trips and describes the save', async () => {
  const r = await rules();
  const bytes = new Uint8Array(70000).map((_, i) => i * 7);
  assert.deepEqual(r.fromBase64(r.toBase64(bytes)), bytes);
  const snap = {day: 130, eventCount: 9};
  const order = r.makeEnvelope({bytes: bytes.subarray(0, 4), snap, goals: {side: 'order', daysPlayed: 130, dayLimit: 365}, now: 5});
  const p = r.parseEnvelope(order);
  assert.equal(r.describe(p.env), 'Order · day 130 of 365');
  assert.equal(r.describe(r.parseEnvelope(r.makeEnvelope({bytes, snap, goals: {side: 'disorder', daysPlayed: 12, dayLimit: 730}, now: 5})).env), 'Disorder · day 12');
  assert.equal(r.describe(r.parseEnvelope(r.makeEnvelope({bytes, snap, goals: null, now: 5})).env), 'Free play · day 130');
});

test('envelopes from another version or damaged ones are refused with a reason', async () => {
  const r = await rules();
  assert.equal(r.parseEnvelope(null).error, 'empty');
  assert.equal(r.parseEnvelope('{not json').error, 'unreadable');
  assert.equal(r.parseEnvelope('{"v":1}').error, 'unreadable');
  assert.equal(r.parseEnvelope(JSON.stringify({v: 99, data: 'AA==', mode: 'order', day: 1})).error, 'version');
  assert.equal(r.parseEnvelope(JSON.stringify({v: 1, data: 'AA==', mode: 'zzz', day: 1})).error, 'unreadable');
});

test('autosave policy: every few days, on a cast, on hide, never for a new world or a finished run', async () => {
  const r = await rules();
  const playing = {outcome: 'playing'}, snap = (day, eventCount) => ({day, eventCount});
  assert.equal(r.shouldSave({snap: snap(0, 0), goals: null, last: null, now: 0}), false, 'a new world is not worth saving');
  assert.equal(r.shouldSave({snap: snap(0, 0), goals: playing, last: null, now: 0}), true, 'a fresh campaign is');
  const last = {day: 10, events: 4, at: 1000};
  assert.equal(r.shouldSave({snap: snap(12, 4), goals: playing, last, now: 1500}), false, 'too soon');
  assert.equal(r.shouldSave({snap: snap(15, 4), goals: playing, last, now: 1500}), true, 'five days on');
  assert.equal(r.shouldSave({snap: snap(11, 5), goals: playing, last, now: 1500}), false, 'a strike a moment ago waits');
  assert.equal(r.shouldSave({snap: snap(11, 5), goals: playing, last, now: 3500}), true, 'then saves');
  assert.equal(r.shouldSave({snap: snap(11, 4), goals: playing, last, now: 9e9, force: true}), true, 'page hide forces it');
  assert.equal(r.shouldSave({snap: snap(10, 4), goals: playing, last, now: 9e9, force: true}), false, 'nothing changed');
  assert.equal(r.shouldSave({snap: snap(300, 40), goals: {outcome: 'lost'}, last, now: 9e9, force: true}), false, 'a finished run');
  assert.equal(r.shouldSave({snap: {day: 300, eventCount: 40, statusLevel: 3}, goals: null, last, now: 9e9, force: true}), false, 'a collapsed free-play world');
});

test('save envelope preserves optional cast pins and stays compatible with older saves', async () => {
  const r = await rules();
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const snap = {day: 25, eventCount: 4};
  const casts = [{power: 'outbreak', lat: 48.86, lon: 2.35, placeId: 12}, {power: 'disaster', lat: 41.9, lon: 12.5, placeId: 44}];
  const withCasts = r.parseEnvelope(r.makeEnvelope({bytes, snap, goals: null, now: 10, casts}));
  assert.deepEqual(withCasts.env.casts, casts);
  const withoutCasts = r.parseEnvelope(r.makeEnvelope({bytes, snap, goals: null, now: 10}));
  assert.equal(withoutCasts.env.casts, undefined);
});

test('save.js loads without a DOM', async () => {
  const m = await import('../../web/prototype/save.js');
  assert.equal(typeof m.initSaves, 'function');
});
