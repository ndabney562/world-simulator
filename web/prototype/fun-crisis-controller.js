// Pure, DOM-free controller bridging ADR 0054 crisis gameplay rules (fun-goals.js)
// with the HUD and app camera/scale jump callbacks.
import {
  SCALE_JUMP_TARGETS,
  WORLD_ACTIONS,
  createCrisisState,
  canTriggerAction,
  applyWorldAction,
  stepCrisisTick,
  resolveScaleJump,
} from './fun-goals.js';

export const ACTION_ORDER = ['quarantine', 'vaccine_airlift', 'field_hospital', 'public_alert'];
export const SCALE_ORDER = ['planet', 'region', 'city', 'street', 'cell'];

export function createCrisisController({
  totalCities = 12,
  targetCuredRegions = 3,
  onJump = null,
  onRender = null,
} = {}) {
  let state = createCrisisState({ totalCities, targetCuredRegions });

  function viewModel() {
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
      lastEffect: state.lastEffect,
      actions: ACTION_ORDER.map(id => {
        const meta = WORLD_ACTIONS[id];
        const cooldown = state.cooldowns?.[id] ?? 0;
        return {
          id,
          label: meta.label,
          summary: meta.summary,
          ready: canTriggerAction(state, id),
          cooldown,
        };
      }),
      scales: SCALE_ORDER.map(id => ({ ...SCALE_JUMP_TARGETS[id] })),
    };
  }

  function notify() {
    if (typeof onRender === 'function') onRender(viewModel());
  }

  function triggerAction(actionId) {
    const res = applyWorldAction(state, actionId);
    if (!res.applied) return res;
    state = res.state;
    notify();
    return res;
  }

  function tick(overrides = {}) {
    if (state.status !== 'active') return state;
    const next = stepCrisisTick(state, overrides);
    state = next;
    notify();
    return state;
  }

  function retry() {
    state = createCrisisState({ totalCities, targetCuredRegions });
    notify();
    return state;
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
    retry,
    jumpTo,
    viewModel,
  };
}
