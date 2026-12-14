// Browser side of the Rust planet simulation (ADR 0044): commands in, snapshots out.
// Loads sim/ws_wasm.wasm (core/crates/ws-wasm) and mirrors its snapshot layout.
export const HEADER_LEN = 14, CITY_STRIDE = 11, CORRIDOR_STRIDE = 4;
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

export function parseSnapshot(a) {
  const h = {
    day: a[0], population: a[1], infected: a[2], dead: a[3], status: STATUS[a[4]] ?? 'Stable', statusLevel: a[4],
    order: a[5], pandemics: a[6], disasters: a[7], cityCount: a[8], corridorCount: a[9], eventCount: a[10],
    goalsDone: a[11], goalsTotal: a[12], tempMdeg: a[13],
  };
  const cities = [];
  for (let i = 0; i < h.cityCount; i++) {
    const o = HEADER_LEN + i * CITY_STRIDE;
    cities.push({id: a[o], lat: a[o + 1], lon: a[o + 2], population: a[o + 3], infected: a[o + 4], dead: a[o + 5],
      disasterDays: a[o + 6], disaster: DISASTERS[a[o + 7]] || '', order: a[o + 8], immuneDays: a[o + 9], pathogen: PATHOGENS[a[o + 10]] ?? 'virus', pathogenTag: a[o + 10]});
  }
  const corridors = [], base = HEADER_LEN + h.cityCount * CITY_STRIDE;
  for (let i = 0; i < h.corridorCount; i++) {
    const o = base + i * CORRIDOR_STRIDE;
    corridors.push({from: a[o], to: a[o + 1], trade: a[o + 2], carrying: a[o + 3] === 1});
  }
  return {...h, cities, corridors};
}

// bytes: an ArrayBuffer / Uint8Array of ws_wasm.wasm (Node tests), or omitted to fetch it.
export async function loadSim(bytes, seed = 1) {
  const src = bytes ?? await (await fetch(new URL('./sim/ws_wasm.wasm', import.meta.url))).arrayBuffer();
  const {instance} = await WebAssembly.instantiate(src, {});
  const x = instance.exports, mem = () => x.memory.buffer;
  const dec = new TextDecoder();
  x.ws_init(seed >>> 0);
  let lastEvent = 0;
  return {
    engine: 'rust-wasm',
    reset(s = seed) { x.ws_init(s >>> 0); lastEvent = 0; },
    castOutbreak: (lat, lon, pathogen = 0) => (pathogen ? x.ws_cast_outbreak_of(lat, lon, pathogen) : x.ws_cast_outbreak(lat, lon)),
    disaster: (lat, lon, kind = 0) => x.ws_disaster(lat, lon, kind),
    aid: (lat, lon) => x.ws_aid(lat, lon),
    step: days => x.ws_step(days >>> 0),
    // Campaign mode (ADR 0045): rules live in Rust; while one runs the casts above obey them too.
    campaignStart: side => x.ws_campaign_start(POWER_SIDE[side] ?? 0) === 1,
    campaignEnd: () => x.ws_campaign_end(),
    campaignCast(power, lat, lon) { const r = x.ws_campaign_cast(POWER_TAGS[power] ?? 0, lat, lon); return r > 0 ? {city: r} : {error: CAST_ERRORS[r] ?? 'refused'}; },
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
    snapshot() { const n = x.ws_snapshot(); return parseSnapshot(new Float64Array(mem(), x.ws_snapshot_ptr(), n)); },
    event(i) { const n = x.ws_event(i >>> 0); if (!n) return null; const [day, kind, subject, ...rest] = dec.decode(new Uint8Array(mem(), x.ws_text_ptr(), n)).split('|'); return {day: +day, kind, subject: +subject, detail: rest.join('|')}; },
    newEvents(count) { const out = []; for (; lastEvent < count; lastEvent++) { const e = this.event(lastEvent); if (e) out.push(e); } return out; },
    cityName(id) { const n = x.ws_city_name(id >>> 0); return n ? dec.decode(new Uint8Array(mem(), x.ws_text_ptr(), n)) : ''; },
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
    // i32 exports arrive signed: make both halves unsigned before joining them into the u64.
    hash: () => (BigInt(x.ws_hash_hi() >>> 0) << 32n) | BigInt(x.ws_hash_lo() >>> 0),
  };
}
