// Browser side of the Rust planet simulation (ADR 0044): commands in, snapshots out.
// Loads sim/ws_wasm.wasm (core/crates/ws-wasm) and mirrors its snapshot layout.
// The board is the whole Earth's places (ADR 0050): a static table read once (placeTable) plus a
// dynamic block per place in each snapshot. Mirrors the constants in core/crates/ws-wasm/src/lib.rs.
export const HEADER_LEN = 20, PLACE_STRIDE = 6, FLIGHT_STRIDE = 3, PLACE_INFO_STRIDE = 6;
export const FLAG_IMMUNE = 8, FLAG_REACHED = 16;
export const CONTINENTS = ['Africa', 'Asia', 'Europe', 'North America', 'South America', 'Oceania', 'Antarctica'];
export const STATUS = ['Stable', 'Alert', 'Crisis', 'Collapse'];
export const DISASTERS = ['', 'Earthquake', 'Hurricane', 'Wildfire', 'Flood'];
export const PATHOGENS = ['virus', 'bacterium', 'fungus', 'prion']; // ws_sim::pathogen tags (ADR 0048)

// Living streets (issue #221): one city's residents and damage. Mirrors ws-wasm/src/streets.rs.
export const STREET_HEADER_LEN = 10, RESIDENT_STRIDE = 10, DAMAGE_STRIDE = 4;
export const HEALTH = ['well', 'sick', 'dead'];
export const ACTIVITY = ['at home', 'walking to work', 'at work', 'going to the shops', 'at the shops', 'walking home', 'out for a walk', 'fleeing', 'sheltering', 'dead'];
export const INDOORS = new Set([0, 2, 4]);
export function parseStreetSnapshot(a) {
  if (!a.length) return null;
  const h = {seconds: a[0], residents: a[1], outdoors: a[2], moving: a[3], sick: a[4], dead: a[5], fleeing: a[6], damageCount: a[7], disaster: a[8] === 1, city: a[9]};
  const people = [];
  for (let i = 0; i < h.residents; i++) {
    const o = STREET_HEADER_LEN + i * RESIDENT_STRIDE;
    people.push({id: a[o], east: a[o + 1], north: a[o + 2], dirE: a[o + 3], dirN: a[o + 4], health: a[o + 5], activity: a[o + 6], from: a[o + 7], to: a[o + 8], t: a[o + 9]});
  }
  const damage = [], base = STREET_HEADER_LEN + h.residents * RESIDENT_STRIDE;
  for (let i = 0; i < h.damageCount; i++) { const o = base + i * DAMAGE_STRIDE; damage.push({east: a[o], north: a[o + 1], radius: a[o + 2], kind: a[o + 3]}); }
  return {...h, people, damage};
}

// Micro scales (issue #227, ADR 0046): one resident's virions and antibodies. Mirrors ws-wasm/src/micro.rs.
export const MICRO_HEADER_LEN = 11, VIRION_STRIDE = 5, ANTIBODY_STRIDE = 4;
export const VIRION_STATES = ['free', 'bound', 'neutralised'];
export function parseMicroSnapshot(a) {
  if (!a.length) return null;
  const h = {resident: a[0], health: a[1], live: a[2], bound: a[3], neutralising: a[4], antibodyCount: a[5], aidDays: a[6], target: a[7], seconds: a[8], neutralisedTotal: a[9], pathogen: PATHOGENS[a[10]] ?? 'virus'};
  const virions = [], n = h.live + h.neutralising;
  for (let i = 0; i < n; i++) { const o = MICRO_HEADER_LEN + i * VIRION_STRIDE; virions.push({x: a[o], y: a[o + 1], z: a[o + 2], state: VIRION_STATES[a[o + 3]], fade: a[o + 4]}); }
  const antibodies = [], base = MICRO_HEADER_LEN + n * VIRION_STRIDE;
  for (let i = 0; i < h.antibodyCount; i++) { const o = base + i * ANTIBODY_STRIDE; antibodies.push({x: a[o], y: a[o + 1], z: a[o + 2], hunting: a[o + 3] === 1}); }
  return {...h, virions, antibodies};
}

// Campaign state (ADR 0045), mirroring CAMPAIGN_LEN in core/crates/ws-wasm.
export const CAMPAIGN_LEN = 13;
export const SIDES = ['', 'order', 'disorder'];
export const OUTCOMES = ['playing', 'won', 'lost'];
export const POWER_TAGS = {outbreak: 1, disaster: 2, aid: 3};
const POWER_SIDE = {order: 1, disorder: 2};
export const CAST_ERRORS = {[-1]: 'finished', [-2]: 'wrong-side', [-3]: 'no-points', [-4]: 'no-campaign', [-5]: 'bad-power'};
export const LOAD_ERRORS = {[-1]: 'format', [-2]: 'version', [-3]: 'mismatch'};
export function parseCampaign(a) {
  if (!a[0]) return null;
  return {side: SIDES[a[0]], outcome: OUTCOMES[a[1]] ?? 'playing', points: a[2], maxPoints: a[3], daysToNextPoint: a[4],
    curePermille: a[5], dayLimit: a[6], daysPlayed: a[7], nextHazardDay: a[8], daysToEradication: a[9],
    costs: {outbreak: a[10], disaster: a[11], aid: a[12]}};
}

// The static place table (ws_places): typed arrays indexed by place id - 1, plus names.
export function parsePlaceTable(a, nameOf = () => '', countryOf = () => '') {
  const count = a.length / PLACE_INFO_STRIDE;
  const t = {count, lat: new Float64Array(count), lon: new Float64Array(count), metro: new Float64Array(count),
    country: new Uint16Array(count), continent: new Uint8Array(count), climate: new Uint8Array(count), names: [], countries: []};
  for (let i = 0; i < count; i++) {
    const o = i * PLACE_INFO_STRIDE;
    t.lat[i] = a[o]; t.lon[i] = a[o + 1]; t.metro[i] = a[o + 2]; t.country[i] = a[o + 3]; t.continent[i] = a[o + 4]; t.climate[i] = a[o + 5];
    t.names.push(nameOf(i + 1));
  }
  const nCountries = count ? Math.max(...t.country) + 1 : 0;
  for (let k = 0; k < nCountries; k++) t.countries.push(countryOf(k));
  return t;
}

// A snapshot: the header, the per-place block as one Float64Array (`data`, PLACE_STRIDE per place,
// id order), recent air spreads, and place(id) for one place as an object (with lat/lon when a
// place table is given).
export function parseSnapshot(a, table = null) {
  const h = {
    day: a[0], population: a[1], infected: a[2], dead: a[3], status: STATUS[a[4]] ?? 'Stable', statusLevel: a[4],
    order: a[5], pandemics: a[6], disasters: a[7], placeCount: a[8], flightCount: a[9], eventCount: a[10],
    goalsDone: a[11], goalsTotal: a[12], tempMdeg: a[13], placesReached: a[14], countriesReached: a[15],
    continentsReached: a[16], countryCount: a[17], landLinks: a[18], airLinks: a[19],
  };
  const data = a.slice(HEADER_LEN, HEADER_LEN + h.placeCount * PLACE_STRIDE);
  const flights = [], base = HEADER_LEN + h.placeCount * PLACE_STRIDE;
  for (let i = 0; i < h.flightCount; i++) { const o = base + i * FLIGHT_STRIDE; flights.push({day: a[o], from: a[o + 1], to: a[o + 2]}); }
  const place = id => {
    if (!(id >= 1 && id <= h.placeCount)) return null;
    const o = (id - 1) * PLACE_STRIDE, flags = data[o + 4];
    return {id, lat: table?.lat[id - 1], lon: table?.lon[id - 1], name: table?.names[id - 1] ?? '',
      population: data[o], infected: data[o + 1], dead: data[o + 2], disasterDays: data[o + 3],
      disaster: DISASTERS[flags & 7] || '', immune: (flags & FLAG_IMMUNE) !== 0, reached: (flags & FLAG_REACHED) !== 0,
      pathogen: PATHOGENS[data[o + 5]] ?? 'virus', pathogenTag: data[o + 5]};
  };
  return {...h, data, flights, place, table};
}

// The place nearest a point, from a place table (the page's own lookup; Rust's ws_nearest_place is
// the authority for casts).
export function nearestPlace(table, lat, lon) {
  const r = Math.PI / 180, cl = Math.cos(lat * r);
  let best = -1, bd = Infinity;
  for (let i = 0; i < table.count; i++) {
    const dlat = (table.lat[i] - lat) * r, dlon = (table.lon[i] - lon) * r;
    const a = Math.sin(dlat / 2) ** 2 + cl * Math.cos(table.lat[i] * r) * Math.sin(dlon / 2) ** 2;
    if (a < bd) { bd = a; best = i; }
  }
  return best < 0 ? null : {id: best + 1, km: 6371 * 2 * Math.atan2(Math.sqrt(bd), Math.sqrt(1 - bd))};
}

// Exoplanet Biome Flyer & planetary physics coupling: mirrors EXO_LEN, FlyerVerdict, and
// Habitability in core/crates/ws-wasm/src/lib.rs.
export const EXO_LEN = 8;
export const EXO_VERDICTS = ['airborne', 'power_exceeded', 'stall_exceeded', 'both_exceeded'];
export const HABITABILITY_BANDS = ['breathable', 'thin_air', 'crushed', 'hostile'];
export function parseExoSnapshot(a) {
  if (!a || a.length < 6) return null;
  const verdict = EXO_VERDICTS[a[0]] ?? 'both_exceeded';
  const airSpreadPermille = a.length >= 7 ? a[6] : 1000;
  const habitability = a.length >= 8 ? (HABITABILITY_BANDS[a[7]] ?? 'hostile') : 'breathable';
  return {
    verdict,
    airborne: verdict === 'airborne',
    vMinMs: a[1],
    pReqW: a[2],
    wingLoadingNm2: a[3],
    gClamped: a[4],
    rhoClamped: a[5],
    airSpreadPermille,
    airSpreadMultiplier: airSpreadPermille / 1000,
    habitability,
  };
}

// bytes: an ArrayBuffer / Uint8Array of ws_wasm.wasm (Node tests), or omitted to fetch it.
export async function loadSim(bytes, seed = 1) {
  const src = bytes ?? await (await fetch(new URL('./sim/ws_wasm.wasm', import.meta.url))).arrayBuffer();
  const {instance} = await WebAssembly.instantiate(src, {});
  const x = instance.exports, mem = () => x.memory.buffer;
  const dec = new TextDecoder();
  x.ws_init(seed >>> 0);
  let lastEvent = 0;
  const text = n => (n ? dec.decode(new Uint8Array(mem(), x.ws_text_ptr(), n)) : '');
  const placeName = id => text(x.ws_place_name(id >>> 0));
  // The place table never changes: read it once (write it first, then take its address).
  const nInfo = x.ws_places();
  const table = parsePlaceTable(new Float64Array(mem(), x.ws_places_ptr(), nInfo).slice(), placeName, k => text(x.ws_country_name(k >>> 0)));
  return {
    engine: 'rust-wasm',
    places: table,
    placeName,
    // "Nairobi, Kenya": a place with its country.
    placeLabel: id => (id >= 1 && id <= table.count ? `${table.names[id - 1]}, ${table.countries[table.country[id - 1]]}` : ''),
    nearestPlace: (lat, lon) => x.ws_nearest_place(lat, lon),
    reset(s = seed) { x.ws_init(s >>> 0); lastEvent = 0; },
    castOutbreak: (lat, lon, pathogen = 0) => (pathogen ? x.ws_cast_outbreak_of(lat, lon, pathogen) : x.ws_cast_outbreak(lat, lon)),
    disaster: (lat, lon, kind = 0) => x.ws_disaster(lat, lon, kind),
    aid: (lat, lon) => x.ws_aid(lat, lon),
    step: days => x.ws_step(days >>> 0),
    // Campaign mode (ADR 0045): rules live in Rust; while one runs the casts above obey them too.
    campaignStart: side => x.ws_campaign_start(POWER_SIDE[side] ?? 0) === 1,
    campaignEnd: () => x.ws_campaign_end(),
    campaignCast(power, lat, lon) { const r = x.ws_campaign_cast(POWER_TAGS[power] ?? 0, lat, lon); return r > 0 ? {place: r} : {error: CAST_ERRORS[r] ?? 'refused'}; },
    // Saves (ADR 0047): the seed plus the command log, replayed on load. save() copies the bytes out;
    // load(bytes) returns {ok: true} or {error: 'format' | 'version' | 'mismatch'} and a refused load changes nothing.
    save() { const n = x.ws_save(); return new Uint8Array(mem(), x.ws_save_ptr(), n).slice(); },
    load(bytes) {
      const ptr = x.ws_load_input(bytes.length);
      new Uint8Array(mem(), ptr, bytes.length).set(bytes);
      const r = x.ws_load();
      if (r === 0) { lastEvent = Math.max(0, this.snapshot().eventCount - 3); return {ok: true}; } // the feed shows the last few events
      return {error: LOAD_ERRORS[r] ?? 'format'};
    },
    goals() { const n = x.ws_campaign_state(); return parseCampaign(new Float64Array(mem(), x.ws_campaign_state_ptr(), n)); },
    snapshot() { const n = x.ws_snapshot(); return parseSnapshot(new Float64Array(mem(), x.ws_snapshot_ptr(), n), table); },
    event(i) { const n = x.ws_event(i >>> 0); if (!n) return null; const [day, kind, subject, ...rest] = dec.decode(new Uint8Array(mem(), x.ws_text_ptr(), n)).split('|'); return {day: +day, kind, subject: +subject, detail: rest.join('|')}; },
    newEvents(count) { const out = []; for (; lastEvent < count; lastEvent++) { const e = this.event(lastEvent); if (e) out.push(e); } return out; },
    cityName: placeName, // old name, kept for callers that still say city
    streets: {
      // graph: {nodes: [east_dm, north_dm, ...], edges: [a, b, street, ...]} from streets/<city>.json.
      load(city, graph, residents = 240, streetSeed = seed) {
        const n = graph.nodes.length, m = graph.edges.length;
        const ptr = x.ws_streets_input(n + m);
        const buf = new Int32Array(mem(), ptr, n + m); buf.set(graph.nodes); buf.set(graph.edges, n);
        return x.ws_streets_load(city >>> 0, n, m, streetSeed >>> 0, residents >>> 0) === 1;
      },
      conditions: (infectedPpm, deadPpm, disasterKind, disasterDays) => x.ws_streets_conditions(infectedPpm >>> 0, deadPpm >>> 0, disasterKind >>> 0, disasterDays >>> 0),
      step: ms => x.ws_streets_step(Math.max(0, Math.round(ms)) >>> 0),
      snapshot() { const n = x.ws_streets_snapshot(); return parseStreetSnapshot(new Float64Array(mem(), x.ws_streets_snapshot_ptr(), n)); },
      // The same snapshot unparsed (a view into wasm memory, valid until the next call): for the per-frame draw.
      view() { const n = x.ws_streets_snapshot(); return new Float64Array(mem(), x.ws_streets_snapshot_ptr(), n); },
      resident(id) {
        const n = x.ws_streets_resident(id >>> 0); if (!n) return null;
        const [name, age, job, health, activity, homeStreet, destStreet, sex] = dec.decode(new Uint8Array(mem(), x.ws_streets_text_ptr(), n)).split('|');
        return {name, age: +age, job, health, activity, homeStreet: +homeStreet, destStreet: +destStreet, sex};
      },
      hash: () => (BigInt(x.ws_streets_hash_hi() >>> 0) << 32n) | BigInt(x.ws_streets_hash_lo() >>> 0),
    },
    // Micro scales (ADR 0046): health 0 well, 1 sick, 2 dead (street codes); Aid comes from the planet.
    micro: {
      open: (resident, health, infectedPpm, city, microSeed = seed, pathogen = 0) => (pathogen
        ? x.ws_micro_open_of(resident >>> 0, microSeed >>> 0, health >>> 0, infectedPpm >>> 0, city >>> 0, pathogen >>> 0)
        : x.ws_micro_open(resident >>> 0, microSeed >>> 0, health >>> 0, infectedPpm >>> 0, city >>> 0)),
      // A plausible resident for a place without living streets (ADR 0048): {resident, health, female}.
      pick(key, infectedPpm, deadPpm, microSeed = seed) { const v = x.ws_micro_pick(microSeed >>> 0, key >>> 0, infectedPpm >>> 0, deadPpm >>> 0); const resident = v >>> 2; return {resident, health: v & 3, female: (resident & 1) === 1}; },
      close: () => x.ws_micro_close(),
      conditions: (health, infectedPpm, city) => x.ws_micro_conditions(health >>> 0, infectedPpm >>> 0, city >>> 0),
      step: ms => x.ws_micro_step(Math.max(0, Math.round(ms)) >>> 0),
      snapshot() { const n = x.ws_micro_snapshot(); return parseMicroSnapshot(new Float64Array(mem(), x.ws_micro_snapshot_ptr(), n)); },
      // Unparsed view into wasm memory (valid until the next call), for the per-frame draw.
      view() { const n = x.ws_micro_snapshot(); return new Float64Array(mem(), x.ws_micro_snapshot_ptr(), n); },
      hash: () => (BigInt(x.ws_micro_hash_hi() >>> 0) << 32n) | BigInt(x.ws_micro_hash_lo() >>> 0),
    },
    // Calibrated Biome Flyer & live planetary physics coupling (core/crates/ws-exo + ws-sim).
    exo: {
      eval(gEarth, rhoAir) {
        const n = x.ws_exo_eval(Number(gEarth), Number(rhoAir));
        return parseExoSnapshot(new Float64Array(mem(), x.ws_exo_ptr(), n));
      },
      setPlanetEnv(gEarth, rhoAir) {
        const n = x.ws_set_planet_env(Number(gEarth), Number(rhoAir));
        return parseExoSnapshot(new Float64Array(mem(), x.ws_exo_ptr(), n));
      },
      getPlanetEnv() {
        const n = x.ws_planet_env();
        return parseExoSnapshot(new Float64Array(mem(), x.ws_exo_ptr(), n));
      },
      airDensityAtElevation(seaLevelRho, elevationM) {
        return x.ws_air_density_at_elev(Number(seaLevelRho), Number(elevationM));
      },
    },
    // i32 exports arrive signed: make both halves unsigned before joining them into the u64.
    hash: () => (BigInt(x.ws_hash_hi() >>> 0) << 32n) | BigInt(x.ws_hash_lo() >>> 0),
  };
}
