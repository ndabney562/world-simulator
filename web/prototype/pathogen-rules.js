// Pathogens (ADR 0048): what the page says and how it draws each kind. The numbers that make them
// spread and kill differently live in Rust (ws_sim::pathogen); this only names and colours them.
// Pure, so Node tests cover it.
export const PATHOGEN_NAMES = ['virus', 'bacterium', 'fungus', 'prion'];
// tag: the Rust tag. radiusUm: one particle's real radius in micrometres (ws_sim::pathogen).
// Colours are look B (Arcade): `free` drifting, `bound` stuck to the cell.
export const PATHOGEN_INFO = {
  virus: {tag: 0, label: 'Virus', icon: '🦠', radiusUm: 0.06, noun: ['virion', 'virions'], free: 0xff6a4d, bound: 0xff6a4d, sickBound: 0x3fdc6a,
    blurb: 'Fast and far-reaching, lightly lethal.',
    controlLever: 'Vaccination & respiratory isolation',
    countermeasures: {surfacePersistence: 150, mutationDrift: 85, vaccineCap: 900, drugEfficacy: 350, supplyBan: 100}},
  bacterium: {tag: 1, label: 'Bacterium', icon: '🧫', radiusUm: 1.0, noun: ['bacterium', 'bacteria'], free: 0xb6e35a, bound: 0xb6e35a, sickBound: 0xe8f25a,
    blurb: 'Slower, deadlier, travels less.',
    controlLever: 'Rapid antibiotics & vector control',
    countermeasures: {surfacePersistence: 350, mutationDrift: 45, vaccineCap: 400, drugEfficacy: 820, supplyBan: 250}},
  fungus: {tag: 2, label: 'Fungus', icon: '🍄', radiusUm: 2.4, noun: ['spore', 'spores'], free: 0xc08cff, bound: 0xc08cff, sickBound: 0xff8ad8,
    blurb: 'Slow and stubborn: it lingers for months.',
    controlLever: 'Surface decolonization & HVAC filtration',
    countermeasures: {surfacePersistence: 880, mutationDrift: 30, vaccineCap: 0, drugEfficacy: 280, supplyBan: 400}},
  prion: {tag: 3, label: 'Prion', icon: '🧬', radiusUm: 0.012, noun: ['prion', 'prions'], free: 0x5fe0ff, bound: 0x5fe0ff, sickBound: 0xffffff,
    blurb: 'Barely spreads, but deadliest to those it reaches.',
    controlLever: 'Feed-chain bans & extreme decontamination',
    countermeasures: {surfacePersistence: 995, mutationDrift: 0, vaccineCap: 0, drugEfficacy: 0, supplyBan: 960}},
};
export const pathogenOf = tag => PATHOGEN_NAMES[tag] ?? 'virus';

// The narrowest view the micro scale goes to for a pathogen, log10 of metres: close enough to see
// one particle (its radius across), never inside it. The virus keeps ADR 0046's -7.2.
export const minLFor = (name, virusMin = -7.2) => Math.max(virusMin, Math.log10(PATHOGEN_INFO[name].radiusUm * 1e-6) - 0.02);

// Ruler stop at the deepest zoom, named for what is there.
export const stopLFor = name => (name === 'virus' ? -6.6 : Math.max(-6.6, minLFor(name) + 0.4));

// The modelled city nearest a point: cities are [{id, lat, lon, ...}] from the planet snapshot.
export function nearestCity(cities, lat, lon) {
  const r = Math.PI / 180;
  let best = null, bd = Infinity;
  for (const c of cities) {
    const a = Math.sin((c.lat - lat) * r / 2) ** 2 + Math.cos(lat * r) * Math.cos(c.lat * r) * Math.sin((c.lon - lon) * r / 2) ** 2;
    const d = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 6371;
    if (d < bd) { bd = d; best = c; }
  }
  return best ? {city: best, km: bd} : null;
}

// Hosts of a place without living streets: which pick this is (so each visit can meet someone
// new, deterministically) keys the Rust pick together with the city.
export const hostKey = (cityId, nth) => cityId * 1000 + (nth % 1000);

// The city's pathogen name while it has an outbreak, else the one the host carries by default.
export const cityPathogen = city => (city && city.infected > 0 ? city.pathogen : 'virus');

export const nounFor = (name, n) => PATHOGEN_INFO[name].noun[n === 1 ? 0 : 1];

// The shares a host pick draws from, parts per million of everyone the city ever had (living plus dead): the planet's
// `population` is the survivors only, so a share of the survivors would overstate the dead (and hide the healthy).
export function hostShares(city) {
  const total = Math.max(1, (city?.population ?? 0) + (city?.dead ?? 0));
  const ppm = n => Math.min(1e6, Math.max(0, Math.round((n ?? 0) / total * 1e6)));
  return {infectedPpm: ppm(city?.infected), deadPpm: ppm(city?.dead)};
}
