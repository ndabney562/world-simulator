// Goal loop unit tests (ADR 0049 item 4): 3 active missions, score/stars, unlocks, persistence.
const test = require('node:test');
const assert = require('node:assert');

const load = () => import('../../web/prototype/missions-rules.js');

test('a fresh run starts with 3 active missions tailored to the mode', async () => {
  const {createRun, ACTIVE_SLOTS, evaluateMissions} = await load();
  for (const side of ['explore', 'disorder', 'order']) {
    const run = createRun(side);
    assert.equal(run.active.length, ACTIVE_SLOTS, side);
    const ev = evaluateMissions(run, {});
    assert.equal(ev.active.length, ACTIVE_SLOTS);
    assert.equal(ev.score, 0);
    assert.equal(ev.stars, 0);
  }
  // Order starts with Order-appropriate missions (never "Spread to 3 places").
  const orderRun = createRun('order');
  assert.ok(!orderRun.active.includes('reach_3_places'));
  assert.ok(orderRun.active.includes('order_first_aid'));
});

test('completing a mission awards points, refills the slot, and earns stars & unlocks', async () => {
  const {createRun, recordCast, recordScale, evaluateMissions, starsForScore, unlockedVerbs, nextUnlock} = await load();
  const run = createRun('explore');

  // First cast completes 'first_cast' (+120 pts) and refills slot back to 3 active missions.
  recordCast(run, 'outbreak');
  let ev = evaluateMissions(run, {placesReached: 1, continentsReached: 1, infected: 500, dead: 0});
  assert.equal(ev.newlyCompleted.length, 1);
  assert.equal(ev.newlyCompleted[0].id, 'first_cast');
  assert.equal(ev.score, 120);
  assert.equal(ev.stars, 0);
  assert.equal(ev.active.length, 3);
  assert.equal(nextUnlock(0, ev.score).id, 'meteor');

  // Reaching 3 places + visiting a scale pushes score past 300 -> 1 star -> Meteor unlocked!
  recordScale(run, 'street');
  ev = evaluateMissions(run, {placesReached: 5, continentsReached: 1, infected: 4000, dead: 0});
  assert.equal(ev.newlyCompleted.length, 2);
  assert.ok(ev.score >= 300, `score ${ev.score}`);
  assert.equal(ev.stars, 1);
  assert.equal(starsForScore(ev.score), 1);
  assert.deepEqual(unlockedVerbs(0, ev.score).map(u => u.id), ['meteor']);
  assert.equal(nextUnlock(0, ev.score).id, 'rain');
  assert.equal(ev.active.length, 3);
});

test('star thresholds and unlock ladder scale cleanly from 0 to 5 stars', async () => {
  const {starsForScore, unlockedVerbs, nextUnlock} = await load();
  assert.equal(starsForScore(0), 0);
  assert.equal(starsForScore(299), 0);
  assert.equal(starsForScore(300), 1);
  assert.equal(starsForScore(800), 2);
  assert.equal(starsForScore(1500), 3);
  assert.deepEqual(unlockedVerbs(0, 0), []);
  assert.deepEqual(unlockedVerbs(0, 800).map(u => u.id), ['meteor', 'rain']);
  assert.deepEqual(unlockedVerbs(0, 1500).map(u => u.id), ['meteor', 'rain', 'miracle']);
  assert.deepEqual(unlockedVerbs(5, 0).map(u => u.id), ['meteor', 'rain', 'miracle', 'biosurge']);
  assert.equal(nextUnlock(5, 0), null);
});

test('progress storage parses safely and merges best score and stars', async () => {
  const {parseProgress, mergeProgress} = await load();
  assert.deepEqual(parseProgress(null), {version: 1, bestScore: 0, totalStars: 0, runs: 0});
  assert.deepEqual(parseProgress('{broken json'), {version: 1, bestScore: 0, totalStars: 0, runs: 0});
  const m1 = mergeProgress(parseProgress(null), 450, 1);
  assert.deepEqual(m1, {version: 1, bestScore: 450, totalStars: 1, runs: 1});
  const m2 = mergeProgress(m1, 200, 0);
  assert.deepEqual(m2, {version: 1, bestScore: 450, totalStars: 1, runs: 2});
});
