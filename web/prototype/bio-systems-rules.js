// Scientifically accurate, interconnected 11-system human organism rules & metadata (zero DOM/Three.js deps).
// Covers all 11 canonical human organ systems with real anatomical coordinates, physiological pathways,
// and macro-to-cellular scientific discovery entries.

export const BIO_SYSTEM_ORDER = [
  'atlas',
  'cardiovascular',
  'nervous',
  'respiratory',
  'muscular',
  'skeletal',
  'digestive',
  'urinary',
  'endocrine',
  'lymphatic',
  'integumentary',
  'reproductive',
];

export const ORGAN_SYSTEM_IDS = BIO_SYSTEM_ORDER.filter(id => id !== 'atlas');

export const BIO_SYSTEMS = {
  atlas: {
    id: 'atlas',
    label: 'Whole Organism · 11 Interconnected Systems',
    shortLabel: 'Body Atlas',
    organ: 'Interconnected Human Organ Systems',
    accent: '#f5b942',
    pos: [0, 2, 0],
    connections: [
      {to: 'cardiovascular', pathway: 'Aorta & Vena Cava'},
      {to: 'nervous', pathway: 'Brain & Spinal Cord'},
      {to: 'respiratory', pathway: 'Pulmonary Circulation'},
    ],
    macroTitle: 'HUMAN ORGANISM · 11 INTERCONNECTED SYSTEMS',
    macroFact: 'All 11 human organ systems operate as one coupled network—linked continuously by arterial/venous blood, neural circuits, lymphatics, and hormones.',
    cellTitle: 'SYSTEMIC INTEGRATION · SELECT ANY ORGAN',
    cellFact: 'Tap any 3D organ or system pill to travel along real vascular and neural pathways directly into its cellular histology.',
    targets: [
      {id: 'atlas', label: 'Whole Human Organism', fact: '~37 trillion human cells organized into 11 interdependent organ systems exchanging O₂, nutrients, signals, and immune cells.'},
    ],
  },
  cardiovascular: {
    id: 'cardiovascular',
    label: 'Cardiovascular · Heart & Vessels',
    shortLabel: 'Blood',
    organ: 'Capillary & Erythrocytes',
    accent: '#ef4444',
    pos: [1.6, 5.5, 1.8],
    connections: [
      {to: 'respiratory', pathway: 'Pulmonary Artery & Vein'},
      {to: 'urinary', pathway: 'Renal Artery'},
      {to: 'digestive', pathway: 'Hepatic Portal Vein'},
      {to: 'lymphatic', pathway: 'Subclavian Vein & Immune Patrol'},
    ],
    macroTitle: 'CARDIOVASCULAR · HEART & SYSTEMIC VASCULATURE',
    macroFact: 'The four-chambered heart pumps ~5 L/min through ~100,000 km of arteries, capillaries, and veins, linking every organ in the body.',
    cellTitle: 'CAPILLARY LUMEN · ERYTHROCYTES & ENDOTHELIUM',
    cellFact: 'Biconcave red blood cells (~7.8 µm) carry ~270 million hemoglobin molecules each through 8 µm capillaries to deliver O₂ and hormones.',
    targets: [
      {id: 'rbc', label: 'Red Blood Cell (Erythrocyte)', fact: 'Anucleate biconcave disc (~7.8 µm) optimized for O₂ diffusion and flexing through 5 µm capillaries.'},
      {id: 'endothelium', label: 'Capillary Endothelium', fact: 'Single-cell-thick vascular lining mediating nutrient exchange, hormone delivery, and leukocyte diapedesis.'},
    ],
  },
  nervous: {
    id: 'nervous',
    label: 'Nervous · Brain, Spine & Synapses',
    shortLabel: 'Nervous',
    organ: 'Pyramidal Neuron & Synapse',
    accent: '#38bdf8',
    pos: [0, 21.5, 0.5],
    connections: [
      {to: 'muscular', pathway: 'Somatic Motor Axon (NMJ)'},
      {to: 'endocrine', pathway: 'Hypothalamic-Pituitary Axis'},
      {to: 'cardiovascular', pathway: 'Vagus & Sympathetic Nerves'},
      {to: 'integumentary', pathway: 'Cutaneous Sensory Afferents'},
    ],
    macroTitle: 'NERVOUS SYSTEM · BRAIN, SPINAL CORD & NERVES',
    macroFact: '86 billion neurons form ~150 trillion synapses, coordinating every organ via central spinal tracts, autonomic nerves, and neuroendocrine axes.',
    cellTitle: 'PYRAMIDAL NEURON · SYNAPTIC CLEFT & BBB',
    cellFact: 'Saltatory action potentials leap between Nodes of Ranvier at up to 120 m/s, releasing neurotransmitters across a 20 nm synaptic cleft beside brain capillaries.',
    targets: [
      {id: 'soma', label: 'Pyramidal Neuron Soma', fact: 'Integrates thousands of dendritic inputs at the axon hillock before firing an all-or-nothing action potential.'},
      {id: 'myelin', label: 'Myelin Sheath & Node of Ranvier', fact: 'Oligodendrocyte lipid insulation enabling rapid saltatory conduction across Na⁺-channel nodes.'},
      {id: 'synapse', label: 'Synaptic Vesicles & Cleft', fact: 'Ca²⁺ influx fuses synaptic vesicles with the presynaptic membrane, releasing glutamate/GABA across the 20 nm cleft.'},
    ],
  },
  respiratory: {
    id: 'respiratory',
    label: 'Respiratory · Lungs & Alveoli',
    shortLabel: 'Lungs',
    organ: 'Alveolar-Capillary Barrier',
    accent: '#f472b6',
    pos: [-4.6, 6.2, 0.6],
    connections: [
      {to: 'cardiovascular', pathway: 'Pulmonary Capillary Bed'},
      {to: 'muscular', pathway: 'Diaphragm & O₂ Delivery'},
      {to: 'nervous', pathway: 'Brainstem Respiratory Center'},
    ],
    macroTitle: 'RESPIRATORY SYSTEM · BRONCHIAL TREE & LUNGS',
    macroFact: '23 generations of branching airways feed ~480 million alveoli (~70 m² surface) wrapped directly in pulmonary capillaries from the right heart.',
    cellTitle: 'ALVEOLAR ACINUS · PULMONARY GAS EXCHANGE',
    cellFact: 'Deoxygenated blood (blue) absorbs O₂ and offloads CO₂ across the 0.5 µm alveolar-capillary barrier, exiting bright oxygenated red to the left heart.',
    targets: [
      {id: 'alveolus', label: 'Alveolar Sac (Type I Pneumocyte)', fact: 'Ultra-thin squamous epithelium coated in surfactant that lowers surface tension during breathing.'},
      {id: 'gas', label: 'O₂ / CO₂ Gas Diffusion', fact: 'Passive Fick diffusion along partial-pressure gradients exchanges ~250 mL of O₂ per minute at rest.'},
    ],
  },
  muscular: {
    id: 'muscular',
    label: 'Muscular · Myofibrils & Sarcomeres',
    shortLabel: 'Muscle',
    organ: 'Sarcomere & Motor Endplate',
    accent: '#fb923c',
    pos: [10.4, 5.2, 0.4],
    connections: [
      {to: 'skeletal', pathway: 'Tendon-to-Bone Insertion'},
      {to: 'nervous', pathway: 'Neuromuscular Junction'},
      {to: 'cardiovascular', pathway: 'Endomysial Capillaries'},
    ],
    macroTitle: 'MUSCULAR SYSTEM · SKELETAL, CARDIAC & SMOOTH',
    macroFact: 'Over 600 skeletal muscles anchor to bones via tendons, contracting on motor-neuron acetylcholine signals fueled by capillary O₂ and glucose.',
    cellTitle: 'SARCOMERE · ACTIN, MYOSIN & MOTOR AXON',
    cellFact: 'Motor-nerve Ca²⁺ release triggers myosin cross-bridges to pull thin actin filaments toward the M-line between α-actinin Z-discs (~2.2 µm).',
    targets: [
      {id: 'myosin', label: 'Thick Myosin Filament & M-Line', fact: 'Motor-protein bundle whose ATPase heads bind actin and execute the power stroke during contraction.'},
      {id: 'actin', label: 'Thin Actin Filament & Z-Disc', fact: 'Helical F-actin anchored to α-actinin Z-discs; troponin-Ca²⁺ binding shifts tropomyosin to expose active sites.'},
      {id: 'nmj', label: 'Neuromuscular Junction', fact: 'Motor axon terminal releasing acetylcholine onto muscle sarcolemma to initiate excitation-contraction coupling.'},
    ],
  },
  skeletal: {
    id: 'skeletal',
    label: 'Skeletal · Bone Osteons & Marrow',
    shortLabel: 'Bone',
    organ: 'Haversian Osteon & Marrow',
    accent: '#e2e8f0',
    pos: [0, 3.0, -3.4],
    connections: [
      {to: 'lymphatic', pathway: 'Hematopoietic Red Marrow'},
      {to: 'cardiovascular', pathway: 'Haversian Canal Vessels'},
      {to: 'muscular', pathway: 'Musculoskeletal Lever Frame'},
      {to: 'endocrine', pathway: 'Parathyroid Ca²⁺ Homeostasis'},
    ],
    macroTitle: 'SKELETAL SYSTEM · AXIAL & APPENDICULAR FRAME',
    macroFact: '206 living bones protect vital organs, store 99% of body calcium, and house red bone marrow that generates ~2 million new blood cells every second.',
    cellTitle: 'HAVERSIAN OSTEON · CORTICAL BONE & MARROW',
    cellFact: 'Concentric calcified collagen lamellae surround central Haversian blood vessels and nerves while osteocytes maintain mineral remodeling.',
    targets: [
      {id: 'osteon', label: 'Haversian Osteon & Lamellae', fact: 'Cylindrical structural unit (~200 µm) of compact bone resisting compressive and torsional stress.'},
      {id: 'marrow', label: 'Red Bone Marrow Sinusoid', fact: 'Hematopoietic stem-cell niche producing erythrocytes, platelets, and immune leukocytes entering the bloodstream.'},
    ],
  },
  digestive: {
    id: 'digestive',
    label: 'Digestive · GI Tract, Villi & Microbiome',
    shortLabel: 'Gut',
    organ: 'Intestinal Villus & Lacteal',
    accent: '#34d399',
    pos: [-1.4, -8.5, 1.8],
    connections: [
      {to: 'cardiovascular', pathway: 'Hepatic Portal Capillary Loop'},
      {to: 'lymphatic', pathway: 'Central Lacteal (Lipids)'},
      {to: 'nervous', pathway: 'Enteric Nervous System & Vagus'},
      {to: 'endocrine', pathway: 'Pancreatic Insulin & Gut Hormones'},
    ],
    macroTitle: 'DIGESTIVE SYSTEM · LIVER, STOMACH & INTESTINES',
    macroFact: 'A ~9-meter tract breaks food into absorbable monomers, routing sugars and amino acids to the liver via the portal vein and lipids via lymph lacteals.',
    cellTitle: 'INTESTINAL VILLUS · PORTAL CAPILLARY & LACTEAL',
    cellFact: 'Brush-border enterocytes absorb nutrients into internal capillaries and golden lymphatic lacteals alongside ~38 trillion symbiotic gut microbes.',
    targets: [
      {id: 'villus', label: 'Intestinal Villus & Portal Capillary', fact: 'Columnar enterocytes topped with microvilli (~1 µm) transferring glucose and amino acids into portal blood.'},
      {id: 'lacteal', label: 'Central Lymphatic Lacteal', fact: 'Blind-ended lymphatic capillary absorbing dietary fats packaged as chylomicrons.'},
      {id: 'microbiome', label: 'Commensal Gut Microbiome', fact: 'Symbiotic bacilli fermenting fiber into short-chain fatty acids and training mucosal immunity.'},
    ],
  },
  urinary: {
    id: 'urinary',
    label: 'Urinary · Kidneys & Nephrons',
    shortLabel: 'Kidney',
    organ: 'Glomerulus & Podocytes',
    accent: '#fbbf24',
    pos: [5.0, -5.0, -2.4],
    connections: [
      {to: 'cardiovascular', pathway: 'Renal Artery & Vein (20% CO)'},
      {to: 'endocrine', pathway: 'Renin-Angiotensin & ADH'},
    ],
    macroTitle: 'URINARY SYSTEM · KIDNEYS, URETERS & BLADDER',
    macroFact: 'Two kidneys receive ~20% of cardiac output across ~2 million nephrons, filtering ~180 L of blood plasma daily to balance water, ions, and pH.',
    cellTitle: 'RENAL GLOMERULUS · BOWMAN’S CAPSULE',
    cellFact: 'High-pressure glomerular capillaries wrapped by podocyte foot processes ultrafilter water, electrolytes, and urea into Bowman’s space.',
    targets: [
      {id: 'glomerulus', label: 'Glomerular Capillary Tuft', fact: 'Fenestrated capillary knot between afferent and efferent arterioles driving plasma ultrafiltration.'},
      {id: 'podocyte', label: 'Podocyte & Filtration Slits', fact: 'Specialized visceral epithelial cells whose interdigitating pedicels retain albumin while passing filtrate.'},
    ],
  },
  endocrine: {
    id: 'endocrine',
    label: 'Endocrine · Glands & Hormones',
    shortLabel: 'Hormone',
    organ: 'Islet & Fenestrated Capillary',
    accent: '#c084fc',
    pos: [0.4, 13.8, 1.4],
    connections: [
      {to: 'nervous', pathway: 'Hypothalamus-Pituitary Link'},
      {to: 'cardiovascular', pathway: 'Fenestrated Hormone Capillaries'},
      {to: 'digestive', pathway: 'Pancreatic Insulin / Glucagon'},
      {to: 'reproductive', pathway: 'FSH / LH Gonadal Axis'},
    ],
    macroTitle: 'ENDOCRINE SYSTEM · PITUITARY, THYROID & ISLETS',
    macroFact: 'Ductless glands secrete chemical messengers directly into fenestrated capillaries, regulating metabolism, growth, stress, and homeostasis across all organs.',
    cellTitle: 'ENDOCRINE ISLET · HORMONE SECRETION',
    cellFact: 'Beta and follicular secretory cells exocytose insulin and thyroid hormones directly across fenestrated capillary pores into systemic circulation.',
    targets: [
      {id: 'islet', label: 'Endocrine Secretory Cells', fact: 'Glucose-sensing pancreatic beta cells and thyroid follicles synthesizing peptide and amine hormones.'},
      {id: 'hormone', label: 'Hormone Vesicles & Capillary', fact: 'Secretory granules entering fenestrated capillaries to reach distant target receptors body-wide.'},
    ],
  },
  lymphatic: {
    id: 'lymphatic',
    label: 'Lymphatic & Immune · Defense Network',
    shortLabel: 'Immune',
    organ: 'Macrophage & Antibodies',
    accent: '#22d3ee',
    pos: [5.4, -0.5, 0.2],
    connections: [
      {to: 'cardiovascular', pathway: 'Thoracic Duct → Subclavian Vein'},
      {to: 'skeletal', pathway: 'Bone Marrow Leukopoiesis'},
      {to: 'digestive', pathway: 'Gut-Associated Lymphoid Tissue'},
    ],
    macroTitle: 'LYMPHATIC & IMMUNE · NODES, SPLEEN & THYMUS',
    macroFact: 'Lymphatic vessels return ~3 L/day of interstitial fluid through hundreds of lymph nodes where macrophages, T-cells, and B-cells intercept pathogens.',
    cellTitle: 'IMMUNE PATROL · MACROPHAGE & ANTIBODIES',
    cellFact: 'Amoeboid macrophages (~20 µm) extend actin pseudopodia to engulf invaders while B-cell Y-shaped IgG antibodies neutralize circulating pathogens.',
    targets: [
      {id: 'macrophage', label: 'Macrophage (Leukocyte)', fact: 'Innate immune sentinel patrolling tissue and lymphatics to phagocytose pathogens and present antigens.'},
      {id: 'antibody', label: 'IgG Antibodies & Lymphocytes', fact: 'Adaptive immune proteins binding specific pathogen epitopes for opsonization and clearance.'},
    ],
  },
  integumentary: {
    id: 'integumentary',
    label: 'Integumentary · Skin, Hair & Sensors',
    shortLabel: 'Skin',
    organ: 'Epidermis, Dermis & Follicle',
    accent: '#f59e8b',
    pos: [-10.8, 7.0, 2.2],
    connections: [
      {to: 'cardiovascular', pathway: 'Subdermal Thermoregulatory Plexus'},
      {to: 'nervous', pathway: 'Cutaneous Mechanoreceptors'},
      {to: 'lymphatic', pathway: 'Langerhans Barrier Immunity'},
    ],
    macroTitle: 'INTEGUMENTARY · EPIDERMIS, DERMIS & FOLLICLES',
    macroFact: 'The body’s ~1.8 m² outer barrier prevents dehydration and infection, regulates heat via dermal capillaries, and senses touch and temperature.',
    cellTitle: 'SKIN CROSS-SECTION · DERMIS & FOLLICLE',
    cellFact: 'Stratified keratinocytes renew upward from the basal layer above a vascularized collagen dermis housing hair follicles and sensory nerve endings.',
    targets: [
      {id: 'epidermis', label: 'Epidermis & Hair Follicle', fact: 'Keratinized stratified barrier anchored to the dermal papilla with sebaceous lipid protection.'},
      {id: 'dermis', label: 'Dermal Capillary & Nerve', fact: 'Collagen-rich dermis pairing thermoregulatory capillary loops with tactile sensory axons.'},
    ],
  },
  reproductive: {
    id: 'reproductive',
    label: 'Reproductive · Gonads & Gametogenesis',
    shortLabel: 'Repro',
    organ: 'Follicle & Gamete Microenvironment',
    accent: '#fb7185',
    pos: [0, -18.5, 1.2],
    connections: [
      {to: 'endocrine', pathway: 'Pituitary FSH / LH Feedback'},
      {to: 'cardiovascular', pathway: 'Gonadal Arteries & Veins'},
    ],
    macroTitle: 'REPRODUCTIVE SYSTEM · GONADS & ENDOCRINE AXIS',
    macroFact: 'Regulated by pulsatile pituitary FSH and LH hormones via the bloodstream, gonadal tissues sustain gametogenesis and steroid hormone balance.',
    cellTitle: 'FOLLICULAR MICROENVIRONMENT · GAMETE & THECA',
    cellFact: 'Nurturing granulosa layers surround the developing gamete while vascularized theca capillaries deliver pituitary gonadotropins and oxygen.',
    targets: [
      {id: 'gamete', label: 'Developing Gamete & Zona', fact: 'Haploid germ cell protected by glycoprotein matrix and metabolically coupled support cells.'},
      {id: 'theca', label: 'Theca Vascular Capillaries', fact: 'Hormone-responsive microvascular ring linking reproductive tissue to the hypothalamic-pituitary axis.'},
    ],
  },
};

export function bioSystemById(id) {
  return BIO_SYSTEMS[id] || BIO_SYSTEMS.atlas;
}

export function bioDiscoveryFor(systemId, L) {
  const sys = bioSystemById(systemId);
  const connText = sys.connections?.length
    ? ` Linked via ${sys.connections.slice(0, 2).map(c => `${c.pathway} (${bioSystemById(c.to).shortLabel})`).join(' · ')}.`
    : '';
  if (systemId === 'atlas' || L > -2.25) {
    return {
      id: `bio:${sys.id}:macro`,
      title: sys.macroTitle,
      fact: sys.macroFact + (systemId === 'atlas' ? '' : connText),
      diveL: -4.2,
      diveLabel: sys.organ,
    };
  }
  return {
    id: `bio:${sys.id}:cell`,
    title: sys.cellTitle,
    fact: sys.cellFact,
    diveL: -8.6,
    diveLabel: 'DNA & Molecules',
  };
}
