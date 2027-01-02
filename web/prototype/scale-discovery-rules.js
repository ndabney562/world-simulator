// Scientifically grounded 17-scale discovery facts & cross-scale causal ripple tooltips
// aligned 1-to-1 with SCALE_LADDER (Observable Universe 10^26.9 m down to Theoretical Planck 10^-34.8 m).
// Sourced from GQ-2027-01-01-17 (NASA, NIH NIGMS/PMC, NIST CODATA 2022, Britannica). Zero DOM dependencies.

import {SCALE_LADDER, nearestScaleIndex} from './scale-ladder-rules.js';

export const SCALE_DISCOVERY_RULES = Object.freeze([
  Object.freeze({
    rank: 1,
    id: 'universe',
    layer: 'space',
    label: 'Observable Universe',
    log10Meters: 26.9,
    status: 'OBSERVED',
    discoveryFact: 'The observable universe spans ~93 billion light-years (8.8×10²⁶ m) across as expanding space stretches light paths over 13.8 billion years.',
    causalRippleTooltip: 'Cosmic expansion sets the background matter density and horizon governing whether superclusters stay bound or drift apart forever.',
  }),
  Object.freeze({
    rank: 2,
    id: 'cluster',
    layer: 'space',
    label: 'Cosmic Web & Superclusters',
    log10Meters: 24.3,
    status: 'OBSERVED',
    discoveryFact: 'Dark matter gravity weaves thousands of galaxies into luminous filaments stretching hundreds of millions of light-years around vast cosmic voids.',
    causalRippleTooltip: 'Filament gravity funnels cold intergalactic gas into galaxies, fueling star formation while starving isolated galaxies in expanding voids.',
  }),
  Object.freeze({
    rank: 3,
    id: 'galaxy',
    layer: 'space',
    label: 'Galaxy (Milky Way)',
    log10Meters: 21.0,
    status: 'OBSERVED',
    discoveryFact: 'The Milky Way spans ~100,000 light-years, carrying our Solar System 26,000 light-years from the core on a 250-million-year galactic orbit.',
    causalRippleTooltip: 'Supernova shockwaves and spiral-arm density waves enrich interstellar clouds with heavy elements needed for rocky planets and life.',
  }),
  Object.freeze({
    rank: 4,
    id: 'stars',
    layer: 'space',
    label: 'Interstellar & Oort Cloud',
    log10Meters: 17.2,
    status: 'OBSERVED',
    discoveryFact: 'Light-year-scale molecular clouds and icy Oort shells bridge neighboring stars, preserving primordial dust and comets from a star system’s birth.',
    causalRippleTooltip: 'Passing stars and galactic tides perturb Oort Cloud comets, occasionally nudging icy bodies inward toward planetary orbits over millions of years.',
  }),
  Object.freeze({
    rank: 5,
    id: 'solar',
    layer: 'space',
    label: 'Solar System',
    log10Meters: 13.1,
    status: 'OBSERVED',
    discoveryFact: 'The Sun’s gravity and solar wind carve a heliosphere spanning billions of kilometers, shepherding eight planets, moons, and asteroid belts.',
    causalRippleTooltip: 'Giant planet resonances sculpt asteroid belts and redirect impactors, directly shaping the long-term habitability of inner rocky worlds.',
  }),
  Object.freeze({
    rank: 6,
    id: 'planet',
    layer: 'earth',
    label: 'Planet (Earth)',
    log10Meters: 7.12,
    status: 'OBSERVED',
    discoveryFact: 'Earth’s 12,756 km equatorial diameter, liquid-iron dynamo, and plate tectonics recycle carbon and shield surface water from solar stripping.',
    causalRippleTooltip: 'Planetary rotation, axial tilt, and ocean heat transport set global wind belts and climate zones constraining every regional ecosystem below.',
  }),
  Object.freeze({
    rank: 7,
    id: 'city',
    layer: 'earth',
    label: 'City & Region',
    log10Meters: 3.9,
    status: 'OBSERVED',
    discoveryFact: 'Kilometer-scale urban districts, coastlines, and watersheds concentrate energy flows, microclimates, and transit networks across millions of lives.',
    causalRippleTooltip: 'Land cover, heat islands, and regional transit corridors directly reshape daily air quality, outbreak speed, and physiological stress below.',
  }),
  Object.freeze({
    rank: 8,
    id: 'street',
    layer: 'earth',
    label: 'Street & Block',
    log10Meters: 2.1,
    status: 'OBSERVED',
    discoveryFact: 'Hundred-meter blocks couple buildings, sidewalks, clinics, and dense foot traffic where local contacts and environmental hazards play out.',
    causalRippleTooltip: 'Street crowding, ventilation, and clinic access determine how rapidly respiratory pathogens jump between hosts and ripple back up to cities.',
  }),
  Object.freeze({
    rank: 9,
    id: 'body',
    layer: 'body',
    label: 'Human Body & Organs',
    log10Meters: -0.38,
    status: 'OBSERVED',
    discoveryFact: 'At ~1.7 m tall, a human coordinates trillions of cells through electrical nerves, hormones, and branching organ systems.',
    causalRippleTooltip: 'Organ blood flow, fever, and immune response link microscopic cellular battles directly upward to host mobility and city-scale transmission.',
  }),
  Object.freeze({
    rank: 10,
    id: 'capillary',
    layer: 'cellular',
    label: 'Capillary & Tissue',
    log10Meters: -2.55,
    status: 'OBSERVED',
    discoveryFact: 'Millimeter-to-micrometer capillary beds fold branching vessels and alveoli to maximize surface area for oxygen and immune-cell exchange.',
    causalRippleTooltip: 'Microvascular flow and local inflammation regulate which immune cells arrive first and how fast surrounding tissues repair damage.',
  }),
  Object.freeze({
    rank: 11,
    id: 'cell',
    layer: 'cellular',
    label: 'Human Cell',
    log10Meters: -4.2,
    status: 'OBSERVED',
    discoveryFact: 'A typical human cell measures ~30 micrometers wide, packing a 5-micrometer nucleus and energy-making mitochondria into a bustling factory.',
    causalRippleTooltip: 'Synchronized signaling across billions of cells sustains organs, while single-cell infection or division errors ripple into tissue disease.',
  }),
  Object.freeze({
    rank: 12,
    id: 'pathogen',
    layer: 'cellular',
    label: 'Virus & Organelle',
    log10Meters: -6.6,
    status: 'OBSERVED',
    discoveryFact: 'At ~100 nanometers—smaller than visible light wavelengths—ribosomes and viral capsids self-assemble from folded protein shells.',
    causalRippleTooltip: 'Nanoscale protein machines hijack or defend host translation machinery, tipping the balance between viral replication and cellular clearance.',
  }),
  Object.freeze({
    rank: 13,
    id: 'dna',
    layer: 'quantum',
    label: 'DNA & Biomolecule',
    log10Meters: -8.7,
    status: 'OBSERVED',
    discoveryFact: 'The DNA double helix is ~2 nanometers wide, with 0.34-nanometer base-pair steps encoding hereditary instructions for every living organism.',
    causalRippleTooltip: 'A single chemical base substitution at the 2-nanometer scale can alter protein folding, reshaping cell behavior and organism-wide traits.',
  }),
  Object.freeze({
    rank: 14,
    id: 'atom',
    layer: 'quantum',
    label: 'Atom & Crystal Lattice',
    log10Meters: -10.2,
    status: 'OBSERVED',
    discoveryFact: 'Governed by quantum electron orbitals around the 5.29×10⁻¹¹ m Bohr radius, atoms share electrons to form every molecule, mineral, and metal.',
    causalRippleTooltip: 'Atomic bond geometry and electron sharing set material hardness, conductivity, and chemical reactivity from biomolecules up to planetary crusts.',
  }),
  Object.freeze({
    rank: 15,
    id: 'nucleus',
    layer: 'quantum',
    label: 'Atomic Nucleus',
    log10Meters: -14.2,
    status: 'OBSERVED',
    discoveryFact: 'At femtometer scales (~10⁻¹⁴ m), protons and neutrons pack 99.9% of an atom’s mass into a dense core bound by the residual strong force.',
    causalRippleTooltip: 'Nuclear proton counts define every element on the periodic table, while stellar nuclear fusion powers the light and chemistry of galaxies.',
  }),
  Object.freeze({
    rank: 16,
    id: 'proton',
    layer: 'quantum',
    label: 'Proton & Quarks (QCD)',
    log10Meters: -15.1,
    status: 'OBSERVED',
    discoveryFact: 'Inside a proton’s 8.41×10⁻¹⁶ m charge radius, the strong nuclear force binds valence quarks and a churning sea of gluons.',
    causalRippleTooltip: 'Quantum chromodynamics binding energy generates most of the mass of ordinary matter, anchoring atoms, stars, and planetary gravity.',
  }),
  Object.freeze({
    rank: 17,
    id: 'planck',
    layer: 'quantum',
    label: 'Planck Length',
    log10Meters: -34.8,
    status: 'THEORETICAL',
    discoveryFact: '[THEORETICAL] At 1.616×10⁻³⁵ m, the Planck length marks where quantum uncertainty and general relativity collide and smooth spacetime breaks down.',
    causalRippleTooltip: '[THEORETICAL] Quantum-gravity physics at the Planck scale is hypothesized to underlie the fundamental constants and spacetime geometry above.',
  }),
]);

export function scaleDiscoveryFor(layer, L) {
  const idx = nearestScaleIndex(layer, L);
  return SCALE_DISCOVERY_RULES[idx] || SCALE_DISCOVERY_RULES[0];
}

export function scaleDiscoveryById(id) {
  return SCALE_DISCOVERY_RULES.find(r => r.id === id) || null;
}

export function enrichDiscoveryEntry(baseEntry, {
  layerId = 'earth',
  L = 2.4,
  matterId = 'human',
  bioSystemId = 'atlas',
} = {}) {
  if (!baseEntry) return baseEntry;
  const isCustomMatter = !!matterId && matterId !== 'human' && (layerId === 'body' || layerId === 'cellular' || layerId === 'quantum');
  const isCustomOrgan = (layerId === 'body' || layerId === 'cellular') && !!bioSystemId && bioSystemId !== 'atlas';
  const isOrbit = baseEntry.id === 'earth_orbit';
  if (isCustomMatter || isCustomOrgan || isOrbit) {
    return {
      ...baseEntry,
      status: baseEntry.status || 'OBSERVED',
      causalRipple: baseEntry.causalRipple || '',
      scaleRuleId: baseEntry.id || '',
    };
  }
  const rawRule = scaleDiscoveryFor(layerId, L);
  const isTheoretical = rawRule.id === 'planck' && Number.isFinite(L) && L <= -31.0;
  const scaleRule = (rawRule.id === 'planck' && !isTheoretical)
    ? (scaleDiscoveryById('proton') || rawRule)
    : rawRule;
  const preserveFact = baseEntry.id === 'street_district' && !!baseEntry.fact;
  return {
    ...baseEntry,
    fact: preserveFact ? baseEntry.fact : (scaleRule.discoveryFact || baseEntry.fact),
    status: baseEntry.status || (isTheoretical ? 'THEORETICAL' : 'OBSERVED'),
    causalRipple: baseEntry.causalRipple || scaleRule.causalRippleTooltip,
    scaleRuleId: scaleRule.id,
  };
}

export {SCALE_LADDER};
