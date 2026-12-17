// Pure rules for ADR 0051: continuous sub-cellular & quantum scales below Virus (L < -7.2),
// piecewise ruler projection, deep metric formatting, and box-free interactive discovery
// across the full 12-scale ladder (Observable Universe down to Theoretical Planck Scale).
// Zero DOM, Cesium, or Three.js dependencies so every rule is unit-tested in Node.

export const DEEP_MIN_L = -35.2;
export const DEEP_ENTRY_L = -7.3;

// Canonical deep-scale stops below Virus (L = -6.6 .. -7.2).
export const DEEP_STOPS = [
  {id: 'molecular', L: -8.7, name: 'Molecular', key: 'Molecular', sub: 'IFITM3 DNA · 2.0 nm'},
  {id: 'atomic', L: -9.5, name: 'Atomic', key: 'Atomic', sub: 'G≡C H-Bonds · 0.29 nm'},
  {id: 'nucleus', L: -14.3, name: 'Carbon-12 Nucleus', key: 'Nucleus', sub: '6p + 6n · 5.4 fm'},
  {id: 'proton', L: -15.1, name: 'Proton (QCD)', key: 'Proton', sub: 'u-u-d Quarks · 0.84 fm'},
  {id: 'planck', L: -34.8, name: 'Planck Scale (Theory)', key: 'Planck', sub: 'THEORETICAL · 1.6×10⁻³⁵ m'},
];

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Continuous crossfade weights (0..1) for each deep scale layer as L zooms below -7.2.
// Adjacent layers overlap smoothly so there is never a hard cut or black frame.
export function deepLayerWeights(L) {
  if (L >= -7.1) {
    return {active: false, molecular: 0, atomic: 0, nucleus: 0, proton: 0, planck: 0, cellFade: 1};
  }
  const cellFade = 1 - smooth(-7.8, -7.2, L) < 1 ? smooth(-7.9, -7.2, L) : 1;
  const molecular = smooth(-7.3, -8.1, L) * (1 - smooth(-8.95, -9.35, L));
  const atomic = smooth(-8.9, -9.35, L) * (1 - smooth(-11.2, -13.2, L));
  const nucleus = smooth(-11.0, -13.6, L) * (1 - smooth(-14.6, -15.0, L));
  const proton = smooth(-14.5, -15.0, L) * (1 - smooth(-16.5, -24.0, L));
  const planck = smooth(-18.0, -31.0, L);
  return {
    active: L < -7.25,
    cellFade: smooth(-8.1, -7.25, L),
    molecular,
    atomic,
    nucleus,
    proton,
    planck,
  };
}

// Piecewise-linear ruler mapping (0 = top at Observable Universe L=27, 1 = bottom at Planck L=-35.2).
// Compresses empty decades (-10..-14 and -16..-34) so every physical landmark sits cleanly on the rail.
const RULER_KNOTS = [
  {L: 27.0, frac: 0.00},
  {L: 7.1, frac: 0.34},
  {L: 0.3, frac: 0.50},
  {L: -7.2, frac: 0.68},
  {L: -9.5, frac: 0.77},
  {L: -15.1, frac: 0.89},
  {L: -35.2, frac: 1.00},
];

export function rulerFracForL(L) {
  if (L >= RULER_KNOTS[0].L) return 0;
  const last = RULER_KNOTS[RULER_KNOTS.length - 1];
  if (L <= last.L) return 1;
  for (let i = 0; i < RULER_KNOTS.length - 1; i++) {
    const a = RULER_KNOTS[i], b = RULER_KNOTS[i + 1];
    if (L <= a.L && L >= b.L) {
      const t = (a.L - L) / (a.L - b.L);
      return a.frac + (b.frac - a.frac) * t;
    }
  }
  return 1;
}

export function LForRulerFrac(frac) {
  const f = Math.min(1, Math.max(0, frac));
  for (let i = 0; i < RULER_KNOTS.length - 1; i++) {
    const a = RULER_KNOTS[i], b = RULER_KNOTS[i + 1];
    if (f >= a.frac && f <= b.frac) {
      const t = (f - a.frac) / (b.frac - a.frac);
      return a.L + (b.L - a.L) * t;
    }
  }
  return DEEP_MIN_L;
}

// Smooth scroll step scaling so scrolling through the empty 19-decade sub-proton desert feels fast and natural.
export function deepZoomStepScale(L) {
  if (L < -15.6 && L > -33.6) return 9.0;
  if (L < -10.2 && L > -13.6) return 2.8;
  return 1.0;
}

// Plain-words physical width formatter for deep sub-nanometre scales (pm, fm, am, Planck lengths).
export function fmtWidthDeep(L) {
  if (L <= -32.0) {
    const lp = 10 ** (L - (-34.791)); // 1 Planck length ≈ 1.616e-35 m
    if (lp < 100) return `${lp < 10 ? lp.toFixed(1) : Math.round(lp)} ℓ_P (theoretical)`;
    return `10^${L.toFixed(1)} m (theoretical)`;
  }
  if (L < -16.5) return `10^${L.toFixed(1)} m across`;
  if (L < -12.0) {
    const fm = 10 ** (L + 15);
    return `${fm < 10 ? fm.toFixed(2) : Math.round(fm)} fm across`;
  }
  if (L < -9.0) {
    const pm = 10 ** (L + 12);
    return `${pm < 10 ? pm.toFixed(1) : Math.round(pm)} pm across`;
  }
  const nm = 10 ** (L + 9);
  return `${nm < 10 ? nm.toFixed(1) : Math.round(nm)} nm across`;
}

// Active deep scale band id (or null if above molecular).
export function deepBandForL(L) {
  if (L > -7.6) return null;
  if (L > -9.1) return 'molecular';
  if (L > -11.8) return 'atomic';
  if (L > -14.7) return 'nucleus';
  if (L > -22.0) return 'proton';
  return 'planck';
}

// Verified scientific discovery entries across all 12 scales (borderless cinematic whisper UI).
export const DISCOVER_ENTRIES = [
  {
    id: 'cosmic_web',
    range: [23.4, 28.0],
    title: 'COSMIC WEB · 520 Mly',
    fact: 'Dark matter filaments weave hundreds of thousands of galaxies around vast cosmic voids expanding under dark energy.',
    diveL: 21.0,
    diveLabel: 'Milky Way',
  },
  {
    id: 'milky_way',
    range: [18.4, 23.4],
    title: 'MILKY WAY GALAXY · 105,700 ly',
    fact: 'A barred spiral of 100–400 billion stars orbiting Sagittarius A*, a 4-million-solar-mass black hole at its core.',
    diveL: 13.1,
    diveLabel: 'Solar System',
  },
  {
    id: 'interstellar',
    range: [15.5, 18.4],
    title: 'LOCAL INTERSTELLAR NEIGHBORHOOD · ~40 ly',
    fact: 'Alpha Centauri lies 4.37 light-years away—over 276,000 times farther from the Sun than Earth is.',
    diveL: 13.1,
    diveLabel: 'Solar System',
  },
  {
    id: 'solar_system',
    range: [9.6, 15.5],
    title: 'SOLAR SYSTEM · 1.00 AU',
    fact: 'The Sun holds 99.86% of the entire Solar System’s mass; Earth orbits inside the narrow habitable zone at 29.8 km/s.',
    diveL: 7.1,
    diveLabel: 'Earth Orbit',
  },
  {
    id: 'planet_earth',
    range: [5.2, 9.6],
    title: 'PLANET EARTH · LOW ORBIT',
    fact: '3,000 interconnected population centers share one thin 100 km atmosphere—pathogens cross continents in hours via air hubs.',
    diveL: 2.4,
    diveLabel: 'Street Level',
  },
  {
    id: 'street_district',
    range: [1.2, 5.2],
    title: 'LIVING STREET · URBAN NETWORK',
    fact: 'Every resident follows daily home, work, and transit routines—localized outbreaks and disasters ripple outward along real streets.',
    diveL: 0.3,
    diveLabel: 'Human Subject',
  },
  {
    id: 'human_organism',
    range: [-1.1, 1.2],
    title: 'HUMAN ORGANISM · ~37 TRILLION CELLS',
    fact: 'Roughly 100,000 km of blood vessels route oxygen and immune cells from the heart to every tissue in under a minute.',
    diveL: -4.2,
    diveLabel: 'Capillary & Cell',
  },
  {
    id: 'cellular_capillary',
    range: [-5.6, -1.1],
    title: 'CELLULAR IMMUNE RESPONSE · 20 µm',
    fact: 'Y-shaped antibodies lock onto pathogen surface proteins, flagging invaders for rapid macrophage clearance.',
    diveL: -6.6,
    diveLabel: 'Pathogen',
  },
  {
    id: 'pathogen_scale',
    range: [-7.6, -5.6],
    title: 'PATHOGEN ENVELOPE · ~100 nm',
    fact: 'Viral spike glycoproteins bind host membrane receptors to hijack cellular transcription machinery.',
    diveL: -8.7,
    diveLabel: 'Molecular DNA',
  },
  {
    id: 'molecular_ifitm3',
    range: [-9.1, -7.6],
    title: 'IFITM3 ANTIVIRAL TRANSCRIPTION · 2.0 nm',
    fact: 'RNA Polymerase II unzips human DNA at ~40 base pairs per second, transcribing IFITM3 proteins that block viral fusion.',
    diveL: -9.5,
    diveLabel: 'Atomic Bonds',
  },
  {
    id: 'atomic_gc',
    range: [-11.8, -9.1],
    title: 'G≡C HYDROGEN BONDS · 0.29 nm',
    fact: 'Over 99.999999999999% of an atom’s volume is empty space—yet Pauli exclusion and electrostatic clouds make matter solid.',
    diveL: -14.3,
    diveLabel: 'Carbon-12 Nucleus',
  },
  {
    id: 'carbon12_nucleus',
    range: [-14.7, -11.8],
    title: 'CARBON-12 NUCLEUS (6p + 6n) · 5.4 fm',
    fact: 'Forged inside red giants via the triple-alpha Hoyle resonance—three helium-4 clusters bound by the residual strong force.',
    diveL: -15.1,
    diveLabel: 'Inside a Proton',
  },
  {
    id: 'proton_qcd',
    range: [-22.0, -14.7],
    title: 'PROTON · LATTICE QCD (u-u-d) · 0.84 fm',
    fact: 'The three valence quarks supply only ~1% of a proton’s mass—~99% comes from the kinetic and binding energy of its gluon field.',
    diveL: -34.8,
    diveLabel: 'Planck Scale (Theory)',
  },
  {
    id: 'planck_foam',
    range: [-40.0, -22.0],
    title: 'PLANCK SCALE · THEORETICAL · 1.6×10⁻³⁵ m',
    fact: 'THEORETICAL: At the Planck length, general relativity and quantum mechanics collide—spacetime itself may froth into quantum foam.',
    diveL: null,
    diveLabel: null,
  },
];

export function discoverForL(L) {
  for (const entry of DISCOVER_ENTRIES) {
    if (L >= entry.range[0] && L <= entry.range[1]) return entry;
  }
  return L > 27 ? DISCOVER_ENTRIES[0] : DISCOVER_ENTRIES[DISCOVER_ENTRIES.length - 1];
}

// Direct 3D tap-to-inspect catalog: touching any 3D subject in a deep scale updates
// the borderless whisper caption with that component's exact science and an inline action.
export const INSPECT_TARGETS = {
  rna_pol: {
    id: 'rna_pol',
    scale: 'molecular',
    title: 'RNA POLYMERASE II · ~550 kDa',
    fact: 'Molecular transcription engine unzipping human DNA at ~40 base pairs per second to read the IFITM3 antiviral gene.',
    action: 'transcribe',
    actionLabel: 'Transcribe IFITM3',
  },
  mrna_chain: {
    id: 'mrna_chain',
    scale: 'molecular',
    title: 'NASCENT IFITM3 mRNA · SINGLE STRAND',
    fact: 'Carries the antiviral blueprint to ribosomes, building membrane proteins that physically block viral fusion.',
    action: 'transcribe',
    actionLabel: 'Boost Expression',
  },
  dna_helix: {
    id: 'dna_helix',
    scale: 'molecular',
    title: 'HUMAN DNA DOUBLE HELIX · 2.0 nm',
    fact: 'Two antiparallel sugar-phosphate backbones bridged by base-pair rungs—vulnerable to UV-induced thymine dimers.',
    action: 'uv_mutate',
    actionLabel: 'Pulse UV Photon',
  },
  hbond: {
    id: 'hbond',
    scale: 'atomic',
    title: 'G≡C TRIPLE HYDROGEN BOND · 0.29 nm',
    fact: 'Three electrostatic bridges between Guanine and Cytosine—strong enough to stabilize DNA, weak enough for enzymes to unzip.',
    action: 'hbond_excite',
    actionLabel: 'Excite Vibration',
  },
  oxygen_atom: {
    id: 'oxygen_atom',
    scale: 'atomic',
    title: 'OXYGEN ATOM (Z=8) · ELECTRONEGATIVE ACCEPTOR',
    fact: 'Pulls shared electrons tightly, creating the partial negative charge that anchors the hydrogen bond.',
    action: 'ionize',
    actionLabel: 'Ionize Shell',
  },
  nitrogen_atom: {
    id: 'nitrogen_atom',
    scale: 'atomic',
    title: 'NITROGEN ATOM (Z=7) · H-BOND DONOR/ACCEPTOR',
    fact: 'Ring nitrogen atoms define the geometry of purine and pyrimidine bases and donate hydrogen bonds.',
    action: 'ionize',
    actionLabel: 'Excite Orbital',
  },
  hydrogen_atom: {
    id: 'hydrogen_atom',
    scale: 'atomic',
    title: 'HYDROGEN PROTON (Z=1) · QUANTUM TUNNELING',
    fact: 'A single proton shared between nitrogen and oxygen—light enough to occasionally quantum-tunnel across the bond.',
    action: 'hbond_excite',
    actionLabel: 'Thermal Pulse',
  },
  carbon_atom: {
    id: 'carbon_atom',
    scale: 'atomic',
    title: 'CARBON BACKBONE ATOM (Z=6) · TETRAVALENT',
    fact: 'Forms four covalent bonds that give organic molecules both structural rigidity and chemical diversity.',
    action: 'ionize',
    actionLabel: 'Ionize Valence',
  },
  proton_nuc: {
    id: 'proton_nuc',
    scale: 'nucleus',
    title: 'PROTON (p⁺) · +1e CHARGE · 938.3 MeV',
    fact: 'Positively charged nucleon resisting electrostatic repulsion through the short-range residual strong force.',
    action: 'hoyle_res',
    actionLabel: 'Excite Hoyle State',
  },
  neutron_nuc: {
    id: 'neutron_nuc',
    scale: 'nucleus',
    title: 'NEUTRON (n⁰) · NEUTRAL STABILIZER · 939.6 MeV',
    fact: 'Adds strong-force binding without electric repulsion, stabilizing the three ⁴He alpha clusters inside Carbon-12.',
    action: 'neutron_cap',
    actionLabel: 'Neutron Capture',
  },
  up_quark: {
    id: 'up_quark',
    scale: 'proton',
    title: 'VALENCE UP QUARK (u) · +⅔e CHARGE',
    fact: 'Two up quarks and one down quark give the proton its +1 charge, yet supply only ~1% of its total mass.',
    action: 'quark_pull',
    actionLabel: 'Stretch Flux Tube',
  },
  down_quark: {
    id: 'down_quark',
    scale: 'proton',
    title: 'VALENCE DOWN QUARK (d) · −⅓e CHARGE',
    fact: 'Locked inside by color confinement—pulling harder pumps energy into the gluon field until new quark pairs snap into existence.',
    action: 'quark_pull',
    actionLabel: 'Test Confinement',
  },
  gluon_flux: {
    id: 'gluon_flux',
    scale: 'proton',
    title: 'LATTICE QCD GLUON FLUX TUBE · ~99% MASS',
    fact: 'Self-interacting gluons form a Y-shaped color-field tube whose kinetic and binding energy generates almost all visible mass.',
    action: 'qcd_surge',
    actionLabel: 'Surge Gluon Field',
  },
  planck_foam: {
    id: 'planck_foam',
    scale: 'planck',
    title: 'QUANTUM SPACETIME FOAM · THEORETICAL · 1.6×10⁻³⁵ m',
    fact: 'THEORETICAL: Uncertainty fluctuations at the Planck energy may continuously twist geometry into microscopic foam handles.',
    action: 'vacuum_spike',
    actionLabel: 'Vacuum Spike',
  },
};

export function inspectEntryFor(targetId) {
  return INSPECT_TARGETS[targetId] || null;
}

// Cross-scale causal propagation rules: every deep or cosmic verb maps to real simulation
// ripples in the Rust planet/micro engine (simEffect: none | aid | outbreak | disaster | aid_global | disaster_global).
export const CAUSAL_EFFECTS = {
  transcribe: {
    simEffect: 'aid',
    microAction: 'antiviral',
    flash: 'rgba(52,211,153,0.24)',
    toast: 'IFITM3 transcribed — antiviral resistance boosting host & city immunity',
  },
  uv_mutate: {
    simEffect: 'outbreak',
    microAction: 'surge',
    flash: 'rgba(244,63,94,0.26)',
    toast: 'UV thymine dimer — DNA stress accelerating pathogen replication',
  },
  hbond_excite: {
    simEffect: 'none',
    microAction: 'fever',
    flash: 'rgba(245,158,11,0.22)',
    toast: 'Thermal phonon surge — host temperature rising, immune kinetics boosted',
  },
  ionize: {
    simEffect: 'outbreak',
    microAction: 'surge',
    flash: 'rgba(251,191,36,0.26)',
    toast: 'Ionizing radiation — free radicals stressing host cells',
  },
  hoyle_res: {
    simEffect: 'aid',
    microAction: 'bless',
    flash: 'rgba(96,210,255,0.22)',
    toast: 'Hoyle resonance pulse — radiative energy stabilizing cellular repair',
  },
  neutron_cap: {
    simEffect: 'disaster',
    microAction: 'infect',
    flash: 'rgba(249,115,22,0.28)',
    toast: 'Neutron activation — localized radiation stress rippling upward',
  },
  qcd_surge: {
    simEffect: 'none',
    microAction: 'fever',
    flash: 'rgba(56,189,248,0.22)',
    toast: 'Gluon binding surge — localized energy density spike',
  },
  quark_pull: {
    simEffect: 'disaster',
    microAction: 'surge',
    flash: 'rgba(244,63,94,0.28)',
    toast: 'String breaking — quark-antiquark hadron shower cascading upward',
  },
  vacuum_spike: {
    simEffect: 'disaster_global',
    microAction: 'fever',
    flash: 'rgba(167,139,250,0.32)',
    toast: 'THEORETICAL: Vacuum fluctuation — metric tremor echoing to macro scales',
  },
  wormhole: {
    simEffect: 'aid_global',
    microAction: 'antiviral',
    flash: 'rgba(56,189,248,0.28)',
    toast: 'THEORETICAL: Quantum foam bridge — non-local stabilization pulse',
  },
  supernova: {
    simEffect: 'disaster_global',
    microAction: null,
    flash: 'rgba(251,191,36,0.38)',
    toast: 'Nearby Supernova — cosmic gamma-ray wave striking Earth',
  },
  sgr_flare: {
    simEffect: 'disaster_global',
    microAction: null,
    flash: 'rgba(167,139,250,0.36)',
    toast: 'Sagittarius A* relativistic flare — galactic radiation pulse hitting Earth',
  },
  dark_energy: {
    simEffect: 'aid_global',
    microAction: null,
    flash: 'rgba(56,189,248,0.28)',
    toast: 'Dark Energy expansion pulse — cosmic web stretching & cooling',
  },
  filament_merge: {
    simEffect: 'disaster_global',
    microAction: null,
    flash: 'rgba(129,140,248,0.34)',
    toast: 'Filament cluster collision — gravitational shockwave across local group',
  },
};

export function causalEffectFor(verbId) {
  return CAUSAL_EFFECTS[verbId] || null;
}

