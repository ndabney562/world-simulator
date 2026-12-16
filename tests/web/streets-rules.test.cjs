// Living streets layer rules (issue #221): which area loads, what the planet sends the street,
// ground heights from the tiles, how residents look, the card.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const web = path.join(__dirname, '../../web/prototype');
const rules = () => import('../../web/prototype/streets-rules.js');

test('the street areas match the street graphs and the graph builder', async () => {
  const {AREAS} = await rules();
  const script = fs.readFileSync(path.join(__dirname, '../../scripts/build_street_graph.py'), 'utf8');
  assert.equal(AREAS.length, 12);
  for (const a of AREAS) {
    const g = JSON.parse(fs.readFileSync(path.join(web, `streets/${a.id}.json`), 'utf8'));
    assert.deepEqual([g.city, g.name, g.lat, g.lon], [a.id, a.name, a.lat, a.lon]);
    assert.ok(script.includes(`${a.id}: ("${a.name}", ${a.lat.toFixed(4)}, ${a.lon.toFixed(4)})`), `${a.name} in build_street_graph.py`);
  }
});

test('streets load low over a city centre and stay until the camera leaves the wider box', async () => {
  const {areaNear, toLatLon, AREAS} = await rules();
  const bay = AREAS[0];
  assert.equal(areaNear(bay.lat, bay.lon, 260)?.id, 1);
  assert.equal(areaNear(bay.lat, bay.lon, 2600), null, 'too high');
  const [lat, lon] = toLatLon(bay.lat, bay.lon, 1400, 0);
  assert.equal(areaNear(lat, lon, 500), null, '1.4 km away does not load');
  assert.equal(areaNear(lat, lon, 500, bay)?.id, 1, 'but keeps a loaded area');
  assert.equal(areaNear(bay.lat, bay.lon, 3000, bay)?.id, 1);
  assert.equal(areaNear(bay.lat, bay.lon, 3300, bay), null);
  assert.equal(areaNear(35.6595, 139.7004, 400)?.name, 'Shibuya, Tokyo');
  assert.equal(areaNear(0, 0, 100), null);
});

test('local metres round-trip and match the graph builder projection', async () => {
  const {toLocal, toLatLon} = await rules();
  const [lat, lon] = toLatLon(40.6335, -74.0255, 321.5, -210.25);
  const [e, n] = toLocal(40.6335, -74.0255, lat, lon);
  assert.ok(Math.abs(e - 321.5) < 1e-6 && Math.abs(n + 210.25) < 1e-6);
});

test('the planet city becomes street conditions in parts per million', async () => {
  const {conditionsFor, sameConditions} = await rules();
  const c = conditionsFor({population: 8e6, infected: 80000, dead: 8000, disasterDays: 5, disaster: 'Flood'});
  assert.deepEqual(c, {infectedPpm: 10000, deadPpm: 1000, kind: 4, days: 5});
  assert.deepEqual(conditionsFor({population: 8e6, infected: 0, dead: 0, disasterDays: 0, disaster: 'Flood'}), {infectedPpm: 0, deadPpm: 0, kind: 0, days: 0});
  assert.deepEqual(conditionsFor(null), {infectedPpm: 0, deadPpm: 0, kind: 0, days: 0});
  assert.equal(conditionsFor({population: 10, infected: 50, dead: 0, disasterDays: 0, disaster: ''}).infectedPpm, 1e6);
  assert.ok(sameConditions(c, {...c}) && !sameConditions(c, {...c, days: 4}) && !sameConditions(null, c));
});

test('ground heights: trees and roofs are dropped, gaps filled, no tiles means 0', async () => {
  const {samplePlan, cleanHeights, fillHeights} = await rules();
  assert.deepEqual(samplePlan(3, 5), [0, 1, 2]);
  const plan = samplePlan(1000, 100);
  assert.equal(plan.length, 100); assert.equal(plan[0], 0); assert.ok(plan[99] < 1000 && new Set(plan).size === 100);
  // A 10 x 10 grid of nodes, 20 m apart, on a gentle slope (h = 0.05 * east).
  const nodes = [], pts = [], hs = [];
  for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) { nodes.push(i * 200, j * 200); pts.push([i * 20, j * 20]); hs.push(0.05 * i * 20); }
  hs[44] += 9;    // a tree over the street
  hs[60] = 400;   // a skyscraper roof
  hs[71] = undefined;
  const clean = cleanHeights(pts, hs);
  assert.ok(Math.abs(clean[44] - 0.05 * 80) < 0.6, `tree removed (${clean[44]})`);
  assert.ok(Math.abs(clean[60] - 0.05 * 120) < 0.6, `roof removed (${clean[60]})`);
  assert.ok(Number.isNaN(clean[71]));
  assert.equal(cleanHeights(pts, pts.map(() => undefined)), null);
  // Half-loaded tiles answer with a coarse shell kilometres off (seen live: -16840 m): never ground.
  assert.equal(cleanHeights(pts, pts.map(() => -16840)), null);
  assert.equal(cleanHeights(pts, pts.map(() => 12000)), null);
  const all = fillHeights(nodes, samplePlan(100), clean);
  assert.equal(all.length, 100);
  assert.ok(Math.abs(all[71] - 0.05 * 140) < 0.6, `gap filled from neighbours (${all[71]})`);
  assert.equal(all[0], 0);
  assert.deepEqual([...fillHeights(nodes, samplePlan(100), null)], new Array(100).fill(0));
});

test('residents look sick, dead, fleeing or well, and indoors are not drawn', async () => {
  const {lookOf, pixelHeight, MIN_PX, MAX_PX} = await rules();
  assert.equal(lookOf(0, 0), null); assert.equal(lookOf(1, 2), null); assert.equal(lookOf(0, 4), null);
  assert.equal(lookOf(2, 9), 'dead'); assert.equal(lookOf(2, 0), 'dead');
  assert.equal(lookOf(0, 7), 'fleeing'); assert.equal(lookOf(1, 7), 'fleeing');
  assert.equal(lookOf(1, 1), 'sick'); assert.equal(lookOf(0, 6), 'well');
  // 1.7 m at 20 m with a 60 degree field of view on an 874 px screen: true size.
  const px = pixelHeight(1.7, 20, Math.PI / 3, 874);
  assert.ok(Math.abs(px - 1.7 * 874 / (2 * 20 * Math.tan(Math.PI / 6))) < 1e-9);
  assert.equal(pixelHeight(1.7, 5000, Math.PI / 3, 874), MIN_PX);
  assert.equal(pixelHeight(1.7, 0.1, Math.PI / 3, 874), MAX_PX);
});

test('the banner and the resident card read plainly', async () => {
  const {bannerText, cardOf, AREAS} = await rules();
  assert.equal(bannerText(AREAS[0], 240), 'Bay Ridge · 240 residents · tap one');
  const c = cardOf({name: 'Ana Ruiz', age: 34, job: 'nurse', health: 'sick', activity: 'going to the pharmacy', homeStreet: 1, destStreet: 0}, ['', '4th Avenue']);
  assert.deepEqual(c, {name: 'Ana Ruiz', meta: '34 · Nurse', health: 'sick', rows: [['Health', 'Sick'], ['Now', 'Going to the pharmacy'], ['Lives on', '4th Avenue']]});
  assert.equal(cardOf({name: 'X Y', age: 9, job: 'pupil', health: 'well', activity: 'at school', homeStreet: 0}, ['']).rows[2][1], 'an unnamed street');
  assert.equal(cardOf(null, []), null);
});

test('a real resident card comes from the Rust street sim', async () => {
  const {loadSim} = await import('../../web/prototype/sim.js');
  const {cardOf, lookOf} = await rules();
  const sim = await loadSim(fs.readFileSync(path.join(web, 'sim/ws_wasm.wasm')), 1);
  const g = JSON.parse(fs.readFileSync(path.join(web, 'streets/1.json'), 'utf8'));
  sim.streets.load(1, g, 240); sim.streets.step(5000);
  const v = sim.streets.view(), s = sim.streets.snapshot();
  assert.equal(v.length, 10 + 240 * 10 + s.damageCount * 4);
  assert.equal(v[1], 240);
  const drawn = s.people.filter(p => lookOf(p.health, p.activity)).length;
  assert.equal(drawn, s.outdoors);
  const card = cardOf(sim.streets.resident(0), g.streets);
  assert.ok(card.name.includes(' ') && card.rows.length === 3 && g.streets.includes(card.rows[2][1]) || card.rows[2][1] === 'an unnamed street');
});

test('universal live-population crowd scaling and procedural street graphs work anywhere on Earth', async () => {
  const {populationCrowdCount, buildProceduralStreetGraph, liveBannerText} = await rules();
  const mega = populationCrowdCount({population: 8_500_000, dead: 0, distanceKm: 0.5});
  const town = populationCrowdCount({population: 12_000, dead: 0, distanceKm: 0.5});
  const decimated = populationCrowdCount({population: 8_500_000, dead: 8_495_000, distanceKm: 0.5});
  const sheltered = populationCrowdCount({population: 8_500_000, dead: 0, distanceKm: 0.5, shelterFactor: 0.24});
  assert.ok(mega > town && town > 20, `megacity (${mega}) > town (${town})`);
  assert.ok(decimated < mega * 0.4, `mass mortality reduces visible street crowd (${decimated} vs ${mega})`);
  assert.ok(sheltered < mega * 0.4, `shelter-in-place moves crowds indoors (${sheltered} vs ${mega})`);
  assert.equal(populationCrowdCount({population: 500_000, dead: 500_000, distanceKm: 0}), 0);
  assert.equal(populationCrowdCount({population: 500_000, dead: 0, distanceKm: 50}), 0);
  const g = buildProceduralStreetGraph(41.8781, -87.6298, 'Chicago', 10042);
  assert.equal(g.nodes.length, 49 * 2);
  assert.ok(g.edges.length > 100 && g.streets.length === 14 && g.procedural === true);
  assert.equal(liveBannerText('Brooklyn, New York', 268, 8_400_000, false), 'Brooklyn · 8.4M alive · 268 nearby');
  assert.equal(liveBannerText('Brooklyn, New York', 64, 8_400_000, true), 'Brooklyn · 8.4M alive · 64 nearby · Shelter');
});
