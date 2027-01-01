// Pure, DOM-free controller bridging ADR 0054 crisis gameplay rules (fun-goals.js)
// with tactical response energy (AP), epidemic decay/rebound, variant surges,
// spread-overload cure drag, world-cast coupling, and HUD/camera scale jump callbacks.
import {
  SCALE_JUMP_TARGETS,
  WORLD_ACTIONS,
  createCrisisState,
  canTriggerAction,
  applyWorldAction,
  evaluateCrisisOutcome,
  stepCrisisTick,
  resolveScaleJump,
} from './fun-goals.js';

export const ACTION_ORDER = ['quarantine', 'vaccine_airlift', 'field_hospital', 'public_alert'];
export const SCALE_ORDER = ['space', 'planet', 'city', 'street', 'cell', 'quantum'];
export const ACTION_COSTS = Object.freeze({
  quarantine: 1,
  vaccine_airlift: 2,
  field_hospital: 1,
  public_alert: 1,
});
export const MAX_AP = 2;
export const AP_REGEN_TICKS = 2;
export const CRISIS_DAYS_PER_TICK = 2;
export const SURGE_INTERVAL_TICKS = 4;
export const SPREAD_OVERLOAD_THRESHOLD = 1.05;

export function createCrisisController({
  totalCities = 12,
  targetCuredRegions = 3,
  onJump = null,
  onRender = null,
} = {}) {
  let state = createCrisisState({ totalCities, targetCuredRegions });
  let ap = MAX_AP;
  let apRegenIn = AP_REGEN_TICKS;
  let lastEvent = null;

  function viewModel() {
    const spreadOverloaded = state.spreadRate >= SPREAD_OVERLOAD_THRESHOLD;
    return {
      status: state.status,
      tick: state.tick,
      infectedCities: state.infectedCities,
      lossThreshold: Math.ceil(state.totalCities * 0.5),
      curedRegions: state.curedRegions,
      targetCuredRegions: state.targetCuredRegions,
      spreadRate: state.spreadRate,
      recoveryRate: state.recoveryRate,
      trust: state.trust,
      spreadOverloaded,
      ap,
      maxAp: MAX_AP,
      apRegenIn,
      daysPerTick: CRISIS_DAYS_PER_TICK,
      lastEffect: state.lastEffect,
      lastEvent,
      actions: ACTION_ORDER.map(id => {
        const meta = WORLD_ACTIONS[id];
        const cost = ACTION_COSTS[id] ?? 1;
        const cooldown = state.cooldowns?.[id] ?? 0;
        const cooling = cooldown > 0;
        const insufficientAp = !cooling && state.status === 'active' && ap < cost;
        return {
          id,
          label: meta.label,
          summary: meta.summary,
          cost,
          ready: canTriggerAction(state, id) && ap >= cost,
          cooldown,
          insufficientAp,
        };
      }),
      scales: SCALE_ORDER.map(id => ({ ...SCALE_JUMP_TARGETS[id] })),
    };
  }

  function notify() {
    if (typeof onRender === 'function') onRender(viewModel());
  }

  function triggerAction(actionId) {
    if (!canTriggerAction(state, actionId)) {
      return applyWorldAction(state, actionId);
    }
    const cost = ACTION_COSTS[actionId] ?? 1;
    if (ap < cost) {
      return { applied: false, reason: 'insufficient_ap', state };
    }
    const res = applyWorldAction(state, actionId);
    if (!res.applied) return res;
    let nextState = res.state;
    // Vaccine Airlift costs 2 AP: add +0.08 cure bonus (+0.38 total) so saving 2 AP beats 1-AP combos on Cure.
    if (actionId === 'vaccine_airlift') {
      const boosted = Math.min(2.0, Number((nextState.recoveryRate + 0.08).toFixed(3)));
      const totalDelta = Number((boosted - state.recoveryRate).toFixed(3));
      nextState = {
        ...nextState,
        recoveryRate: boosted,
        lastEffect: nextState.lastEffect ? { ...nextState.lastEffect, recoveryDelta: totalDelta } : null,
      };
    }
    state = nextState;
    ap -= cost;
    lastEvent = null;
    notify();
    return { ...res, state };
  }

  function tick(overrides = {}) {
    if (state.status !== 'active') return state;
    const manualStep = overrides.infectedDelta !== undefined || overrides.curedDelta !== undefined;

    // When spread exceeds overload threshold, overwhelmed health systems slow cure progress by half,
    // making Quarantine / Alert containment genuinely necessary alongside Vaccine / Hospital.
    let stepInput = state;
    if (!manualStep && state.spreadRate >= SPREAD_OVERLOAD_THRESHOLD) {
      const effectiveRecovery = Number((state.recoveryRate * 0.45).toFixed(3));
      stepInput = { ...state, recoveryRate: effectiveRecovery };
    }

    let next = stepCrisisTick(stepInput, overrides);
    if (!manualStep && stepInput !== state) {
      // Restore actual recoveryRate after computing overloaded cure progress for this tick.
      next = { ...next, recoveryRate: state.recoveryRate };
    }

    if (next.status === 'active') {
      if (ap < MAX_AP) {
        apRegenIn -= 1;
        if (apRegenIn <= 0) {
          ap = Math.min(MAX_AP, ap + 1);
          apRegenIn = AP_REGEN_TICKS;
        }
      } else {
        apRegenIn = AP_REGEN_TICKS;
      }

      if (!manualStep && !overrides.skipSurge) {
        // Natural intervention fade & epidemic rebound so no Day-0 action can AFK-win forever.
        const driftedSpread = Math.min(1.8, Number((next.spreadRate + 0.045).toFixed(3)));
        const driftedRecovery = next.recoveryRate > 0.2
          ? Math.max(0.2, Number((next.recoveryRate - 0.035).toFixed(3)))
          : next.recoveryRate;
        next = { ...next, spreadRate: driftedSpread, recoveryRate: driftedRecovery };

        if (next.tick > 0 && next.tick % SURGE_INTERVAL_TICKS === 0) {
          const surgeSpread = Math.min(1.8, Number((next.spreadRate + 0.28).toFixed(3)));
          const surgeRecovery = Math.max(0.15, Number((next.recoveryRate - 0.08).toFixed(3)));
          const surgeTrust = Math.max(0.25, Number((next.trust - 0.04).toFixed(3)));
          next = { ...next, spreadRate: surgeSpread, recoveryRate: surgeRecovery, trust: surgeTrust };
          lastEvent = {
            kind: 'surge',
            tick: next.tick,
            message: 'Variant surge! Spread +0.28× — contain with Quarantine or Alert.',
          };
        }
      }
    }
    state = next;
    notify();
    return state;
  }

  function applyWorldShock(power) {
    if (state.status !== 'active') return false;
    if (power !== 'outbreak' && power !== 'disaster') return false;
    const spreadBump = power === 'outbreak' ? 0.20 : 0.14;
    const cityBump = power === 'outbreak' ? 1 : 0;
    const next = {
      ...state,
      spreadRate: Math.min(1.8, Number((state.spreadRate + spreadBump).toFixed(3))),
      infectedCities: Math.min(state.totalCities, state.infectedCities + cityBump),
    };
    next.status = evaluateCrisisOutcome(next);
    state = next;
    lastEvent = {
      kind: 'shock',
      tick: state.tick,
      message: power === 'outbreak'
        ? 'New outbreak escalated spread (+0.20×, +1 infected city)!'
        : 'Disaster disrupted containment (Spread +0.14×)!',
    };
    notify();
    return true;
  }

  function retry() {
    state = createCrisisState({ totalCities, targetCuredRegions });
    ap = MAX_AP;
    apRegenIn = AP_REGEN_TICKS;
    lastEvent = null;
    notify();
    return state;
  }

  function exportState() {
    return {
      state: {
        ...state,
        cooldowns: { ...state.cooldowns },
        lastEffect: state.lastEffect ? { ...state.lastEffect } : null,
      },
      ap,
      apRegenIn,
      lastEvent: lastEvent ? { ...lastEvent } : null,
    };
  }

  function restoreState(snap) {
    if (!snap || !snap.state) return false;
    state = {
      ...snap.state,
      cooldowns: { ...snap.state.cooldowns },
      lastEffect: snap.state.lastEffect ? { ...snap.state.lastEffect } : null,
    };
    ap = snap.ap;
    apRegenIn = snap.apRegenIn;
    lastEvent = snap.lastEvent ? { ...snap.lastEvent } : null;
    notify();
    return true;
  }

  function jumpTo(scaleKey) {
    const target = resolveScaleJump(scaleKey);
    if (!target) return null;
    if (typeof onJump === 'function') onJump(target);
    return target;
  }

  return {
    getState: () => state,
    triggerAction,
    tick,
    applyWorldShock,
    retry,
    exportState,
    restoreState,
    jumpTo,
    viewModel,
  };
}
