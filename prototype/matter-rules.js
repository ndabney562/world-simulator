// Scientifically accurate Universal Matter Nested Zoom rules & metadata (zero DOM/Three.js deps).
// Covers Human + 4 canonical cityscape non-human matter realms (Plant/Tree, Building/Concrete,
// Water, Rock/Soil), each with its own macro specimen, 3D stencil portal, micro-histology/pore
// lumen, and cellular/crystalline depth before handing off to atomic & quantum scales (L < -7.5).

export const MATTER_ORDER = [
  'human',
  'plant',
  'concrete',
  'water',
  'rock',
];

export const NON_HUMAN_MATTER_IDS = MATTER_ORDER.filter(id => id !== 'human');

export const MATTER_TYPES = {
  human: {
    id: 'human',
    shortLabel: 'Human',
    label: 'Human Organism · 11 Organ Systems',
    accent: '#f5b942',
    macroTitle: 'HUMAN ORGANISM · 11 INTERCONNECTED SYSTEMS',
    macroFact: 'All 11 human organ systems operate as one coupled network down to ~37 trillion cells.',
    microTitle: 'CELLULAR HISTOLOGY · ORGANELLES & CHROMATIN',
    microFact: 'Eukaryotic cells pack 2 meters of DNA into a 6 µm nucleus powered by mitochondrial ATP.',
    microLabel: 'Cells & Organelles',
    deepLabel: 'DNA & Molecules',
  },
  plant: {
    id: 'plant',
    shortLabel: 'Plant',
    label: 'Botanical Tissue · Leaf, Stoma & Chloroplast',
    accent: '#22c55e',
    macroTitle: 'BOTANICAL LEAF · EPIDERMIS & STOMATAL PORE',
    macroFact: 'Paired guard cells open and close microscopic stomata (~10–40 µm) to draw in atmospheric CO₂ while conserving xylem water.',
    lumenTitle: 'SPONGY MESOPHYLL · VASCULAR XYLEM & AIR SPACE',
    lumenFact: 'CO₂ diffuses through wet mesophyll air channels toward palisade cells packed with dozens of chlorophyll-rich chloroplasts.',
    microTitle: 'PLANT CELL · CHLOROPLAST & THYLAKOID GRANA',
    microFact: 'Rigid cellulose cell walls surround stacked thylakoid grana (~0.5 µm) where Photosystems I & II split H₂O using sunlight to fix carbon.',
    microLabel: 'Chloroplast & Grana',
    deepLabel: 'Chlorophyll & Atoms',
    portal: {
      portalName: 'Stomatal Pore',
      lumenBgHex: 0x091f14,
      lipColor: 0x4d8c46,
      lipEmissive: 0x10290e,
      wallA: 0x265c34,
      wallB: 0x0f2e19,
      wallRim: 0x4ade80,
      pattern: 0,
      interiorKind: 'mesophyll',
    },
  },
  concrete: {
    id: 'concrete',
    shortLabel: 'Concrete',
    label: 'Architectural Concrete · Aggregate, Rebar & C-S-H',
    accent: '#94a3b8',
    macroTitle: 'REINFORCED CONCRETE · AGGREGATE & STEEL REBAR',
    macroFact: 'Hydrated Portland cement binds crushed granite aggregate around tensile steel rebar, forming a porous load-bearing artificial stone.',
    lumenTitle: 'CAPILLARY MICRO-PORE · ETTRINGITE & C-S-H GEL',
    lumenFact: 'Inside sub-millimeter cement pores, needle-like ettringite crystals and fibrous calcium-silicate-hydrate (C-S-H) gel lock silica grains together.',
    microTitle: 'SILICA & C-S-H NANOCRYSTAL · SiO₄ TETRAHEDRA',
    microFact: 'Corner-sharing silicon-oxygen tetrahedra (SiO₄) and layered Ca–O sheets give concrete its compressive strength (~30–60 MPa).',
    microLabel: 'C-S-H & Quartz Lattice',
    deepLabel: 'Si–O Bonds & Atoms',
    portal: {
      portalName: 'Hydrated Cement Micro-Pore',
      lumenBgHex: 0x16191f,
      lipColor: 0x7c828d,
      lipEmissive: 0x1c1f24,
      wallA: 0x525761,
      wallB: 0x262930,
      wallRim: 0x94a3b8,
      pattern: 1,
      interiorKind: 'cement_pore',
    },
  },
  water: {
    id: 'water',
    shortLabel: 'Water',
    label: 'Liquid Water · Meniscus, Diatoms & H₂O Network',
    accent: '#38bdf8',
    macroTitle: 'LIQUID WATER · SURFACE TENSION & MENISCUS',
    macroFact: 'Cohesive dipole-dipole attraction creates a taut ~72 mN/m surface film capable of bending light and supporting aquatic micro-ecosystems.',
    lumenTitle: 'AQUATIC MICRO-VOLUME · DIATOMS & DISSOLVED IONS',
    lumenFact: 'Natural city and ocean water teems with ornate silica diatom frustules (~20–200 µm) generating ~20% of Earth’s oxygen alongside dissolved salts.',
    microTitle: 'HYDROGEN-BOND NETWORK · H₂O TETRAHEDRAL CLUSTERS',
    microFact: 'Bent H₂O molecules (104.5° H–O–H angle) form flickering tetrahedral hydrogen bonds (~20 kJ/mol) that rewire every picosecond.',
    microLabel: 'H₂O Hydrogen-Bond Network',
    deepLabel: 'H₂O Orbitals & Atoms',
    portal: {
      portalName: 'Liquid Refraction Meniscus',
      lumenBgHex: 0x061b29,
      lipColor: 0x38bdf8,
      lipEmissive: 0x082f49,
      wallA: 0x0e4a6b,
      wallB: 0x062336,
      wallRim: 0x7dd3fc,
      pattern: 2,
      interiorKind: 'aqua_diatom',
    },
  },
  rock: {
    id: 'rock',
    shortLabel: 'Rock & Soil',
    label: 'Granite & Soil · Mycorrhizae & Mineral Lattice',
    accent: '#d97706',
    macroTitle: 'GRANITE & TOPSOIL · QUARTZ, MICA & HUMUS',
    macroFact: 'Igneous granite weathers into mineral-rich soil grains of quartz, feldspar, and dark biotite mica interlaced with organic humus.',
    lumenTitle: 'RHIZOSPHERE PORE · MYCORRHIZAL HYPHAE & GRAINS',
    lumenFact: 'Microscopic fungal hyphae weave between jagged silicate grains, trading phosphorus and water with plant roots across the soil web.',
    microTitle: 'ALUMINOSILICATE LATTICE · QUARTZ & FELDSPAR CRYSTAL',
    microFact: 'Ordered 3D frameworks of SiO₄ and AlO₄ tetrahedra with potassium/calcium cations give Earth’s crust its crystalline cleavage planes.',
    microLabel: 'Silicate Crystal Lattice',
    deepLabel: 'Atomic Lattice & Nuclei',
    portal: {
      portalName: 'Mineral Cleavage Pore',
      lumenBgHex: 0x1c140e,
      lipColor: 0x9c7a5c,
      lipEmissive: 0x261a10,
      wallA: 0x6b4f39,
      wallB: 0x332419,
      wallRim: 0xd97706,
      pattern: 3,
      interiorKind: 'soil_mycorrhiza',
    },
  },
};

export function matterById(id) {
  return MATTER_TYPES[id] || MATTER_TYPES.human;
}

export function matterDiscoveryFor(matterId, L) {
  const m = matterById(matterId);
  if (m.id === 'human') return null;
  if (L > -1.72) {
    return {
      id: `matter:${m.id}:macro`,
      title: m.macroTitle,
      fact: m.macroFact,
      diveL: -4.2,
      diveLabel: m.microLabel,
    };
  }
  if (L > -2.25) {
    return {
      id: `matter:${m.id}:lumen`,
      title: m.lumenTitle,
      fact: m.lumenFact,
      diveL: -4.2,
      diveLabel: m.microLabel,
    };
  }
  return {
    id: `matter:${m.id}:micro`,
    title: m.microTitle,
    fact: m.microFact,
    diveL: -8.6,
    diveLabel: m.deepLabel,
  };
}
