/**
 * @file causal-experiments-rules.js
 * Deterministic rules and cross-scale cascading ripples for 6 What-If Causal Experiments
 * aligned 1-to-1 with SCALE_LADDER (Observable Universe 10^26.9 m down to Planck 10^-34.8 m).
 * Sourced from GQ-2027-01-01-22 (NASA NSSDC, NIH StatPearls/PMC, LibreTexts, NIST CODATA).
 * Zero external or DOM dependencies. Browser ESM and Node.js compatible.
 */

import {SCALE_LADDER} from './scale-ladder-rules.js';

export const SCALE_LADDER_IDS = Object.freeze(SCALE_LADDER.map((stop) => stop.id));
export const MAX_BLURB_CHARS = 160;
export const MIN_RUNGS_PER_EXPERIMENT = 4;

const STOP_BY_ID = Object.freeze(
  Object.fromEntries(SCALE_LADDER.map((stop, index) => [stop.id, Object.freeze({index, L: stop.L})]))
);

function makeImpact(rungId, direction, severity, blurb) {
  const stop = STOP_BY_ID[rungId];
  if (!stop) {
    throw new Error(`Unknown SCALE_LADDER rungId: ${rungId}`);
  }
  return Object.freeze({
    rungId,
    rungIndex: stop.index,
    log10Meters: stop.L,
    direction,
    severity,
    blurb,
  });
}

export const CAUSAL_EXPERIMENTS = Object.freeze([
  Object.freeze({
    id: 'solar_luminosity_plus_5',
    title: 'Solar Luminosity Increase (+5%)',
    originRungId: 'solar',
    perturbationLabel: 'Solar output +5%',
    theoretical: false,
    status: 'OBSERVED_PHYSICS',
    impacts: Object.freeze([
      makeImpact(
        'solar',
        'origin',
        'high',
        "Core fusion burns 5% hotter, pushing solar irradiance at Earth's orbit from 1,361 to ~1,429 W/m^2 and shifting the habitable zone outward."
      ),
      makeImpact(
        'planet',
        'downward',
        'critical',
        "Earth's equilibrium temperature jumps ~3.5 C before feedbacks; water-vapor amplification drives a moist greenhouse and rapid ice-cap retreat."
      ),
      makeImpact(
        'city',
        'downward',
        'critical',
        'Warmer oceans supercharge tropical cyclones, intensify atmospheric rivers, and shift subtropical dry belts poleward across continents.'
      ),
      makeImpact(
        'street',
        'downward',
        'high',
        'Coastal cities face multi-meter sea-level rise and lethal wet-bulb heatwaves while temperate forests migrate poleward or convert to savanna.'
      ),
      makeImpact(
        'body',
        'downward',
        'medium',
        'Sustained wet-bulb heatwaves overwhelm human evaporative cooling, raising heatstroke risk during outdoor labor and urban power outages.'
      ),
    ]),
  }),
  Object.freeze({
    id: 'earth_axial_tilt_zero',
    title: 'Earth Axial Tilt to Zero (0° Obliquity)',
    originRungId: 'planet',
    perturbationLabel: 'Obliquity 23.5 deg -> 0 deg',
    theoretical: false,
    status: 'OBSERVED_PHYSICS',
    impacts: Object.freeze([
      makeImpact(
        'planet',
        'origin',
        'high',
        "Removing Earth's 23.5-degree obliquity erases astronomical seasons; every latitude receives nearly constant daily sunlight year-round."
      ),
      makeImpact(
        'city',
        'downward',
        'critical',
        'Permanent polar twilight locks ice sheets in place while equatorial heat stalls monsoon reversals, freezing seasonal rain-belt migrations.'
      ),
      makeImpact(
        'street',
        'downward',
        'high',
        'Mid-latitude farms lose winter-freeze pest resets and spring snowmelt pulses, forcing crops into narrow permanent climate bands.'
      ),
      makeImpact(
        'body',
        'downward',
        'medium',
        'Constant 12-hour daylight eliminates seasonal photoperiod cues, flattening annual melatonin and vitamin-D cycles across populations.'
      ),
      makeImpact(
        'cell',
        'downward',
        'low',
        'Without seasonal temperature swings, deciduous plant and hibernating animal cells lose cold-shock triggers that schedule dormancy genes.'
      ),
    ]),
  }),
  Object.freeze({
    id: 'blood_ph_acidosis_shift',
    title: 'Systemic Blood Acidosis (pH 7.40 -> 7.10)',
    originRungId: 'capillary',
    perturbationLabel: 'Arterial blood pH 7.40 -> 7.10',
    theoretical: false,
    status: 'OBSERVED_PHYSICS',
    impacts: Object.freeze([
      makeImpact(
        'body',
        'upward',
        'critical',
        'Cardiac contractility weakens, blood vessels dilate, and central nervous system depression triggers confusion and rapid fatigue.'
      ),
      makeImpact(
        'capillary',
        'origin',
        'critical',
        'Arterial pH drops from 7.40 to 7.10 (severe acidemia); lungs hyperventilate to blow off CO2 while kidneys ramp up H+ excretion.'
      ),
      makeImpact(
        'cell',
        'downward',
        'high',
        'Excess H+ ions flood cellular ion pumps, forcing K+ out of cells into blood plasma and disrupting nerve and heart electrical thresholds.'
      ),
      makeImpact(
        'pathogen',
        'downward',
        'high',
        'Mitochondrial proton gradients destabilize under acidic stress, cutting ATP synthase efficiency and starving high-demand muscle fibers.'
      ),
      makeImpact(
        'dna',
        'downward',
        'high',
        "Extra protons alter charged amino-acid side chains, weakening hemoglobin's oxygen affinity (Bohr effect) and slowing key metabolic enzymes."
      ),
    ]),
  }),
  Object.freeze({
    id: 'dna_replication_fidelity_drop',
    title: 'DNA Replication Fidelity Drop (Proofreading x100 Error)',
    originRungId: 'dna',
    perturbationLabel: 'Proofreading error rate x100',
    theoretical: false,
    status: 'OBSERVED_PHYSICS',
    impacts: Object.freeze([
      makeImpact(
        'dna',
        'origin',
        'critical',
        'Disabling polymerase proofreading raises copying errors 100-fold (to ~10^-4/base), flooding newly synthesized strands with base mismatches.'
      ),
      makeImpact(
        'pathogen',
        'upward',
        'high',
        'Mismatched repair load overwhelms mismatch-repair complexes and ribosomes churn out misfolded proteins that clog quality-control chaperones.'
      ),
      makeImpact(
        'cell',
        'upward',
        'critical',
        'Dividing cells trigger p53 DNA-damage checkpoints, stalling cell cycles into apoptosis or accumulating oncogenic driver mutations.'
      ),
      makeImpact(
        'capillary',
        'upward',
        'critical',
        'Rapidly renewing tissues (gut lining, bone marrow, skin) lose stem-cell integrity first, causing barrier breakdown and blood-cell deficits.'
      ),
      makeImpact(
        'body',
        'upward',
        'high',
        'Systemic somatic mutation burden accelerates tissue aging, immunodeficiency, and early-onset tumors across multiple organ systems.'
      ),
    ]),
  }),
  Object.freeze({
    id: 'carbon_bond_energy_minus_15',
    title: 'Carbon Covalent Bond Weakening (-15% C-C Energy)',
    originRungId: 'atom',
    perturbationLabel: 'C-C covalent bond -15% (~296 kJ/mol)',
    theoretical: false,
    status: 'OBSERVED_PHYSICS',
    impacts: Object.freeze([
      makeImpact(
        'atom',
        'origin',
        'critical',
        'Cutting C-C single-bond energy by 15% (~348 to ~296 kJ/mol) lowers thermal stability of long carbon chains and weakens graphite and diamond lattices.'
      ),
      makeImpact(
        'dna',
        'upward',
        'critical',
        'Organic backbones in DNA, lipids, and enzymes fracture at normal body temperatures, shrinking the viable temperature window for biochemistry.'
      ),
      makeImpact(
        'cell',
        'upward',
        'high',
        'Cell membranes become leaky and metabolic polymers degrade faster than repair enzymes can resynthesize them, collapsing homeostasis.'
      ),
      makeImpact(
        'city',
        'upward',
        'high',
        'Carbon-based fuels release less combustion energy per mole and structural plastics soften at room temperature, reshaping materials engineering.'
      ),
      makeImpact(
        'planet',
        'upward',
        'medium',
        'Crustal carbonate minerals and organic carbon sinks destabilize at lower geothermal depths, altering long-term planetary carbon cycling.'
      ),
    ]),
  }),
  Object.freeze({
    id: 'planck_length_doubled_theoretical',
    title: '[THEORETICAL] Planck Length Doubled (Quantum-Gravity Threshold)',
    originRungId: 'planck',
    perturbationLabel: '[THEORETICAL] Planck length x2',
    theoretical: true,
    status: 'THEORETICAL',
    impacts: Object.freeze([
      makeImpact(
        'planck',
        'origin',
        'critical',
        '[THEORETICAL] Doubling Planck length (to ~3.23e-35 m) coarsens hypothesized spacetime grain, lowering the quantum-gravity energy threshold by half.'
      ),
      makeImpact(
        'proton',
        'upward',
        'medium',
        '[THEORETICAL] Stronger effective gravity relative to quantum scales would slightly shift extreme high-energy particle scattering thresholds.'
      ),
      makeImpact(
        'solar',
        'upward',
        'high',
        '[THEORETICAL] A larger Planck length implies stronger G (if hbar and c stay fixed), compressing stellar cores and speeding up hydrogen fusion.'
      ),
      makeImpact(
        'galaxy',
        'upward',
        'high',
        '[THEORETICAL] Stronger gravitational coupling deepens dark-matter potential wells, causing denser galaxies and faster early star-formation bursts.'
      ),
      makeImpact(
        'universe',
        'upward',
        'critical',
        '[THEORETICAL] Altered gravitational constant changes cosmic expansion history, reshaping the horizon size and fate of large-scale cosmic structure.'
      ),
    ]),
  }),
]);

/**
 * Deterministic lookup for a causal experiment by ID.
 * @param {string} experimentId
 * @returns {object|null}
 */
export function getCausalExperiment(experimentId) {
  if (typeof experimentId !== 'string') return null;
  return CAUSAL_EXPERIMENTS.find((exp) => exp.id === experimentId) || null;
}

/**
 * Lists all causal experiments that affect a given SCALE_LADDER rungId.
 * @param {string} scaleId
 * @returns {object[]}
 */
export function listExperimentsForScale(scaleId) {
  if (typeof scaleId !== 'string') return [];
  return CAUSAL_EXPERIMENTS.filter((exp) => exp.impacts.some((impact) => impact.rungId === scaleId));
}

/**
 * Evaluates the cross-scale ripple effect of an experiment relative to an active scale rung.
 * @param {string} experimentId
 * @param {string} activeScaleId
 * @returns {object|null}
 */
export function evaluateCausalRipple(experimentId, activeScaleId) {
  const experiment = getCausalExperiment(experimentId);
  if (!experiment) return null;
  const sortedImpacts = [...experiment.impacts].sort((a, b) => a.rungIndex - b.rungIndex);
  const activeImpact = sortedImpacts.find((item) => item.rungId === activeScaleId) || null;
  const targetIndex = SCALE_LADDER_IDS.indexOf(activeScaleId);
  let upstreamImpacts = [];
  let downstreamImpacts = [];
  if (targetIndex !== -1) {
    upstreamImpacts = sortedImpacts.filter((item) => item.rungIndex < targetIndex);
    downstreamImpacts = sortedImpacts.filter((item) => item.rungIndex > targetIndex);
  }
  return {
    experimentId: experiment.id,
    title: experiment.title,
    perturbationLabel: experiment.perturbationLabel,
    theoretical: experiment.theoretical,
    status: experiment.status,
    activeImpact,
    upstreamImpacts,
    downstreamImpacts,
    affectedRungIds: sortedImpacts.map((i) => i.rungId),
  };
}

/**
 * Returns true only when the scale itself is theoretical OR an active theoretical
 * experiment actually impacts the current scale rung.
 * @param {string|undefined} entryStatus
 * @param {object|null|undefined} rippleEval
 * @returns {boolean}
 */
export function isScaleTheoretical(entryStatus, rippleEval) {
  return entryStatus === 'THEORETICAL' || !!(rippleEval?.theoretical && rippleEval?.activeImpact);
}

/**
 * Formats the whisper ripple line for an active experiment without duplicating
 * a leading "[THEORETICAL]" prefix.
 * @param {object|null|undefined} rippleEval
 * @param {string} [fallbackRipple='']
 * @returns {string}
 */
export function formatCausalRippleText(rippleEval, fallbackRipple = '') {
  const expBlurb = rippleEval?.activeImpact?.blurb || '';
  if (!expBlurb) return fallbackRipple || '';
  const label = String(rippleEval.perturbationLabel || '').trim();
  if (!label) return expBlurb;
  const cleanBlurb = label.startsWith('[THEORETICAL]')
    ? expBlurb.replace(/^\[THEORETICAL\]\s*/i, '')
    : expBlurb;
  return `${label}: ${cleanBlurb}`;
}

const INSPECT_SCALE_TO_RUNG = Object.freeze({
  molecular: 'dna',
  atomic: 'atom',
  nucleus: 'nucleus',
  proton: 'proton',
  planck: 'planck',
});

const MATTER_ISOLATED_LAYERS = new Set(['body', 'cellular', 'quantum']);
const MICRO_QUANTUM_RUNGS = new Set([
  'body', 'capillary', 'cell', 'pathogen', 'dna', 'atom', 'nucleus', 'proton', 'planck',
]);

/**
 * Resolves a canonical SCALE_LADDER rung ID from a discovery or 3D-inspect entry
 * (supporting inspect targets, live human organ subviews across Body/Cellular,
 * and earth_orbit, while keeping non-human matter isolated in micro/quantum layers
 * and micro/quantum rung branches).
 * @param {object|null|undefined} entry
 * @param {{L?: number, layerId?: string, matterId?: string}} [ctx]
 * @returns {string|null}
 */
export function resolveCausalScaleRungId(entry, ctx = {}) {
  if (!entry || typeof entry !== 'object') return null;
  const isNonHuman = !!(ctx?.matterId && ctx.matterId !== 'human');
  const isMatterLayer = !ctx?.layerId || MATTER_ISOLATED_LAYERS.has(ctx.layerId);
  if (isMatterLayer && isNonHuman) return null;
  const ruleId = typeof entry.scaleRuleId === 'string' ? entry.scaleRuleId : '';
  if (ruleId) {
    if (STOP_BY_ID[ruleId]) {
      return isNonHuman && MICRO_QUANTUM_RUNGS.has(ruleId) ? null : ruleId;
    }
    if (ruleId === 'earth_orbit') return 'planet';
    if (ruleId === 'pathogen_scale') return isNonHuman ? null : 'pathogen';
    if (ruleId.startsWith('cellular_capillary:')) {
      if (isNonHuman) return null;
      return Number.isFinite(ctx?.L) && ctx.L < -3.4 ? 'cell' : 'capillary';
    }
    if (ruleId.startsWith('bio:')) {
      if (isNonHuman) return null;
      if (ruleId.endsWith(':cell')) return 'cell';
      if (ruleId.endsWith(':macro')) return 'body';
    }
    return null;
  }
  const inspectScale = typeof entry.scale === 'string' ? entry.scale : '';
  if (inspectScale && INSPECT_SCALE_TO_RUNG[inspectScale]) {
    return isNonHuman ? null : INSPECT_SCALE_TO_RUNG[inspectScale];
  }
  return null;
}
