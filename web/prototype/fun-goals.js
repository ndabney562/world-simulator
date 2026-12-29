// Pure, DOM-free fun-first gameplay rules for web/prototype/ (ADR 0054).
// Defines a win/loss crisis goal, 4 world actions with cooldowns & visible deltas,
// and one-tap scale jump targets across the 5 canonical scales.

export const SCALE_JUMP_TARGETS = {
  planet: { id: 'planet', depthLayer: 'earth', targetL: 7.4, label: 'Planet' },
  region: { id: 'region', depthLayer: 'earth', targetL: 5.2, label: 'Region' },
  city: { id: 'city', depthLayer: 'earth', targetL: 3.1, label: 'City' },
  street: { id: 'street', depthLayer: 'earth', targetL: 1.4, label: 'Street' },
  cell: { id: 'cell', depthLayer: 'cellular', targetL: -5.2, label: 'Cell' },
};

export const WORLD_ACTIONS = {
  quarantine: {
    id: 'quarantine',
    label: 'Quarantine',
    cooldownTicks: 4,
    spreadDelta: -0.35,
    recoveryDelta: 0.0,
    trustDelta: -0.08,
    summary: 'Cuts spread sharply; slightly lowers public trust.',
  },
  vaccine_airlift: {
    id: 'vaccine_airlift',
    label: 'Vaccine Airlift',
    cooldownTicks: 6,
    spreadDelta: -0.15,
    recoveryDelta: 0.30,
    trustDelta: 0.12,
    summary: 'Boosts regional recovery and public trust.',
  },
  field_hospital: {
    id: 'field_hospital',
    label: 'Field Hospital',
    cooldownTicks: 5,
    spreadDelta: -0.05,
    recoveryDelta: 0.25,
    trustDelta: 0.06,
    summary: 'Raises recovery in the active city.',
  },
  public_alert: {
    id: 'public_alert',
    label: 'Public Alert',
    cooldownTicks: 3,
    spreadDelta: -0.20,
    recoveryDelta: 0.05,
    trustDelta: 0.05,
    summary: 'Slows transmission via masking & distancing.',
  },
};

export function createCrisisState({ totalCities = 12, targetCuredRegions = 3 } = {}) {
  return {
    tick: 0,
    totalCities,
    infectedCities: 1,
    curedRegions: 0,
    targetCuredRegions,
    spreadRate: 1.0,
    recoveryRate: 0.2,
    trust: 0.75,
    cooldowns: {
      quarantine: 0,
      vaccine_airlift: 0,
      field_hospital: 0,
      public_alert: 0,
    },
    status: 'active', // 'active' | 'won' | 'lost'
    lastEffect: null,
  };
}

export function canTriggerAction(state, actionId) {
  if (!state || state.status !== 'active') return false;
  if (!Object.prototype.hasOwnProperty.call(WORLD_ACTIONS, actionId)) return false;
  return (state.cooldowns?.[actionId] ?? 0) <= 0;
}

export function applyWorldAction(state, actionId) {
  if (!canTriggerAction(state, actionId)) {
    return { applied: false, reason: state?.status !== 'active' ? 'crisis_ended' : 'on_cooldown_or_invalid', state };
  }
  const action = WORLD_ACTIONS[actionId];
  const next = {
    ...state,
    spreadRate: Math.max(0.1, Number((state.spreadRate + action.spreadDelta).toFixed(3))),
    recoveryRate: Math.min(2.0, Math.max(0.0, Number((state.recoveryRate + action.recoveryDelta).toFixed(3)))),
    trust: Math.min(1.0, Math.max(0.0, Number((state.trust + action.trustDelta).toFixed(3)))),
    cooldowns: {
      ...state.cooldowns,
      [actionId]: action.cooldownTicks,
    },
    lastEffect: {
      actionId,
      label: action.label,
      summary: action.summary,
      spreadDelta: action.spreadDelta,
      recoveryDelta: action.recoveryDelta,
      trustDelta: action.trustDelta,
    },
  };
  return { applied: true, reason: null, state: next };
}

export function evaluateCrisisOutcome(state) {
  if (!state) return 'active';
  if (state.curedRegions >= state.targetCuredRegions) return 'won';
  if (state.infectedCities >= Math.ceil(state.totalCities * 0.5)) return 'lost';
  return 'active';
}

export function stepCrisisTick(state, { infectedDelta = 0, curedDelta = 0 } = {}) {
  const nextCooldowns = {};
  for (const key of Object.keys(state.cooldowns)) {
    nextCooldowns[key] = Math.max(0, state.cooldowns[key] - 1);
  }
  const next = {
    ...state,
    tick: state.tick + 1,
    infectedCities: Math.max(0, Math.min(state.totalCities, state.infectedCities + infectedDelta)),
    curedRegions: Math.max(0, state.curedRegions + curedDelta),
    cooldowns: nextCooldowns,
  };
  next.status = evaluateCrisisOutcome(next);
  return next;
}

export function resolveScaleJump(scaleKey) {
  return SCALE_JUMP_TARGETS[scaleKey] ?? null;
}
