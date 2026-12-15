// Goal loop pure rules (ADR 0049 item 4): 3 active missions at a time, live score and 1-3 stars,
// and verbs unlocked by playing. Pure functions with zero DOM/Cesium dependencies for node tests.

export const ACTIVE_SLOTS = 3;
export const STAR_THRESHOLDS = [300, 800, 1500];
export const PROGRESS_VERSION = 1;

// Verbs unlocked by earning stars/score across runs or in the current run.
export const UNLOCKS = [
  {id: 'meteor', name: 'Meteor', icon: '☄️', basePower: 'disaster', fxKind: 'fire', starsRequired: 1,
    desc: 'Slam a fiery meteor into any place on Earth.'},
  {id: 'rain', name: 'Rain', icon: '🌧️', basePower: 'aid', fxKind: 'flood', starsRequired: 2,
    desc: 'Cool storms and wash away active outbreaks.'},
  {id: 'miracle', name: 'Miracle', icon: '✨', basePower: 'aid', fxKind: 'aid', starsRequired: 3, doubleCast: true,
    desc: 'Double-reach healing surge across a whole region.'},
  {id: 'biosurge', name: 'Bio-Surge', icon: '🧬', basePower: 'outbreak', fxKind: 'outbreak', starsRequired: 5, doubleCast: true,
    desc: 'Hyper-contagious dual-seed outbreak burst.'},
];

export function starsForScore(score) {
  let s = 0;
  for (const t of STAR_THRESHOLDS) if (score >= t) s++;
  return s;
}

export function unlockedVerbs(savedStars = 0, runScore = 0) {
  const effectiveStars = Math.max(savedStars, starsForScore(runScore));
  return UNLOCKS.filter(u => effectiveStars >= u.starsRequired);
}

export function nextUnlock(savedStars = 0, runScore = 0) {
  const effectiveStars = Math.max(savedStars, starsForScore(runScore));
  return UNLOCKS.find(u => effectiveStars < u.starsRequired) || null;
}

const clamp01 = x => Math.min(1, Math.max(0, x));
const ratio = (cur, tgt) => ({done: cur >= tgt, current: Math.min(cur, tgt), target: tgt, pct: clamp01(cur / Math.max(1, tgt))});
const fmt = n => n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(Math.round(n));

// Ordered by tier so the first 60 seconds on an iPhone deliver fast, rewarding wins.
export const MISSIONS = [
  // ---- Tier 1: first 15-30 seconds ----
  {id: 'first_cast', tier: 1, points: 120, sides: ['explore', 'disorder', 'order'],
    title: 'Make your first move', hint: 'Tap any power, then tap Earth',
    check: (r) => ({...ratio(r.casts, 1), label: `${Math.min(r.casts, 1)}/1`})},
  {id: 'reach_3_places', tier: 1, points: 150, sides: ['explore', 'disorder'],
    title: 'Spread to 3 places', hint: 'Watch an outbreak jump to neighbours',
    check: (_r, s) => ({...ratio(s.placesReached || 0, 3), label: `${Math.min(s.placesReached || 0, 3)}/3`})},
  {id: 'visit_scale', tier: 1, points: 130, sides: ['explore', 'disorder', 'order'],
    title: 'Explore another scale', hint: 'Zoom to Street, Person, Cell, or Space',
    check: (r) => ({...ratio(r.scalesVisited.size, 1), label: `${Math.min(r.scalesVisited.size, 1)}/1`})},
  {id: 'order_first_aid', tier: 1, points: 150, sides: ['order'],
    title: 'Deploy first aid', hint: 'Send Aid to a struck town',
    check: (r) => ({...ratio(r.castsByPower.aid || 0, 1), label: `${Math.min(r.castsByPower.aid || 0, 1)}/1`})},

  // ---- Tier 2: 30-90 seconds ----
  {id: 'reach_3_continents', tier: 2, points: 260, sides: ['explore', 'disorder'],
    title: 'Reach 3 continents', hint: 'Let flights carry it overseas',
    check: (_r, s) => ({...ratio(s.continentsReached || 0, 3), label: `${Math.min(s.continentsReached || 0, 3)}/3`})},
  {id: 'two_disasters', tier: 2, points: 220, sides: ['explore', 'disorder'],
    title: 'Trigger 2 disasters', hint: 'Strike twice with Disaster or Meteor',
    check: (r) => ({...ratio(r.castsByPower.disaster || 0, 2), label: `${Math.min(r.castsByPower.disaster || 0, 2)}/2`})},
  {id: 'mercy_aid', tier: 2, points: 200, sides: ['explore'],
    title: 'Save a struck place', hint: 'Cast Aid or Rain over an outbreak',
    check: (r) => ({...ratio(r.castsByPower.aid || 0, 1), label: `${Math.min(r.castsByPower.aid || 0, 1)}/1`})},
  {id: 'dive_micro', tier: 2, points: 240, sides: ['explore', 'disorder', 'order'],
    title: 'Dive to Cell scale', hint: 'Tap Cell or Virus on the zoom rail',
    check: (r) => ({...ratio(r.scalesVisited.has('micro') ? 1 : 0, 1), label: r.scalesVisited.has('micro') ? '1/1' : '0/1'})},
  {id: 'order_survive_30', tier: 2, points: 250, sides: ['order'],
    title: 'Hold the line 30 days', hint: 'Keep civilization standing',
    check: (_r, s) => ({...ratio(s.day || 0, 30), label: `${Math.min(Math.floor(s.day || 0), 30)}/30d`})},
  {id: 'order_aid_3', tier: 2, points: 260, sides: ['order'],
    title: 'Rapid response (3 Aids)', hint: 'Contain three outbreaks or strikes',
    check: (r) => ({...ratio(r.castsByPower.aid || 0, 3), label: `${Math.min(r.castsByPower.aid || 0, 3)}/3`})},

  // ---- Tier 3: mid & late run ----
  {id: 'reach_25_places', tier: 3, points: 340, sides: ['explore', 'disorder'],
    title: 'Wave across 25 places', hint: 'Spread through regional hubs',
    check: (_r, s) => ({...ratio(s.placesReached || 0, 25), label: `${Math.min(s.placesReached || 0, 25)}/25`})},
  {id: 'million_infected', tier: 3, points: 420, sides: ['explore', 'disorder'],
    title: 'Infect 1M people', hint: 'Hit dense metros and let it run',
    check: (_r, s) => {
      const n = (s.infected || 0) + (s.dead || 0);
      return {...ratio(n, 1e6), label: `${fmt(Math.min(n, 1e6))}/1.0M`};
    }},
  {id: 'visit_space', tier: 3, points: 260, sides: ['explore', 'disorder', 'order'],
    title: 'Zoom out to Space', hint: 'See Earth from the Solar System or Milky Way',
    check: (r) => ({...ratio(r.scalesVisited.has('space') ? 1 : 0, 1), label: r.scalesVisited.has('space') ? '1/1' : '0/1'})},
  {id: 'reach_5_continents', tier: 3, points: 500, sides: ['explore', 'disorder'],
    title: 'Global reach: 5 continents', hint: 'Cross oceans via major air hubs',
    check: (_r, s) => ({...ratio(s.continentsReached || 0, 5), label: `${Math.min(s.continentsReached || 0, 5)}/5`})},
  {id: 'six_casts', tier: 3, points: 320, sides: ['explore', 'disorder', 'order'],
    title: 'Master of fate (6 casts)', hint: 'Shape the world six times in one run',
    check: (r) => ({...ratio(r.casts, 6), label: `${Math.min(r.casts, 6)}/6`})},
  {id: 'order_survive_120', tier: 3, points: 450, sides: ['order'],
    title: 'Stand strong 120 days', hint: 'Keep the planet stable past day 120',
    check: (_r, s) => ({...ratio(s.day || 0, 120), label: `${Math.min(Math.floor(s.day || 0), 120)}/120d`})},
];

export function eligibleMissions(side = 'explore') {
  const mode = side || 'explore';
  return MISSIONS.filter(m => m.sides.includes(mode));
}

export function createRun(side = 'explore') {
  const mode = side || 'explore';
  const pool = eligibleMissions(mode);
  const active = pool.slice(0, ACTIVE_SLOTS).map(m => m.id);
  return {
    side: mode,
    score: 0,
    casts: 0,
    castsByPower: {outbreak: 0, disaster: 0, aid: 0},
    scalesVisited: new Set(),
    completed: new Set(),
    active,
  };
}

export function recordCast(run, power) {
  run.casts += 1;
  if (power) run.castsByPower[power] = (run.castsByPower[power] || 0) + 1;
}

export function recordScale(run, scale) {
  if (scale) run.scalesVisited.add(scale);
}

// Evaluates active missions against the latest snapshot, completes any newly met ones,
// awards points, and refills up to ACTIVE_SLOTS from the remaining eligible pool.
export function evaluateMissions(run, snap = {}) {
  const byId = new Map(MISSIONS.map(m => [m.id, m]));
  const newlyCompleted = [];
  const nextActive = [];

  for (const id of run.active) {
    const m = byId.get(id);
    if (!m) continue;
    const res = m.check(run, snap);
    if (res.done && !run.completed.has(id)) {
      run.completed.add(id);
      run.score += m.points;
      newlyCompleted.push(m);
    } else if (!run.completed.has(id)) {
      nextActive.push(id);
    }
  }

  // Refill empty slots from the remaining eligible missions (skipping any already completed).
  if (nextActive.length < ACTIVE_SLOTS) {
    const pool = eligibleMissions(run.side);
    for (const m of pool) {
      if (nextActive.length >= ACTIVE_SLOTS) break;
      if (run.completed.has(m.id) || nextActive.includes(m.id)) continue;
      // Do not auto-skip an already-satisfied mission without rewarding it on the next tick.
      nextActive.push(m.id);
    }
  }

  run.active = nextActive;
  const activeView = run.active.map(id => {
    const m = byId.get(id);
    const st = m.check(run, snap);
    return {id: m.id, title: m.title, hint: m.hint, points: m.points, label: st.label, pct: st.pct};
  });

  return {
    newlyCompleted,
    active: activeView,
    score: run.score,
    stars: starsForScore(run.score),
    completedCount: run.completed.size,
  };
}

export function parseProgress(raw) {
  const empty = {version: PROGRESS_VERSION, bestScore: 0, totalStars: 0, runs: 0};
  if (!raw || typeof raw !== 'string') return empty;
  try {
    const d = JSON.parse(raw);
    if (!d || typeof d !== 'object') return empty;
    return {
      version: PROGRESS_VERSION,
      bestScore: Math.max(0, Number(d.bestScore) || 0),
      totalStars: Math.max(0, Number(d.totalStars) || 0),
      runs: Math.max(0, Number(d.runs) || 0),
    };
  } catch {
    return empty;
  }
}

export function mergeProgress(prev, runScore, runStars) {
  return {
    version: PROGRESS_VERSION,
    bestScore: Math.max(prev.bestScore || 0, runScore || 0),
    totalStars: Math.max(prev.totalStars || 0, runStars || 0),
    runs: (prev.runs || 0) + 1,
  };
}
