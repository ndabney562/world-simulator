const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const urlOf = rel => pathToFileURL(path.resolve(__dirname, '../../', rel)).href;

test('Pass A: Body entry L lands in whole-body framing above portal-lock threshold', async () => {
  const {DEPTH_LAYERS} = await import(urlOf('web/prototype/depth-lock-rules.js'));
  assert.equal(DEPTH_LAYERS.body.entryL, -0.38);
  assert.ok(DEPTH_LAYERS.body.entryL > -1.20 && DEPTH_LAYERS.body.entryL <= -0.15);
});

test('Pass A: scaleModeFor and verbsForScale stay locked to explicit depthLayer and matter', async () => {
  const {scaleModeFor, verbsForScale} = await import(urlOf('web/prototype/scale-verbs-rules.js'));

  assert.equal(scaleModeFor({depthLayer: 'space', spaceL: 13.1}), 'space');
  assert.equal(scaleModeFor({depthLayer: 'space', spaceL: 21.0}), 'galaxy');
  assert.equal(scaleModeFor({depthLayer: 'space', spaceL: 25.0}), 'cosmic');

  assert.equal(scaleModeFor({depthLayer: 'earth', streetsActive: false, personFollowing: false}), 'globe');
  assert.equal(scaleModeFor({depthLayer: 'earth', streetsActive: true, microActive: true, microL: -4.2}), 'street');
  assert.equal(scaleModeFor({depthLayer: 'earth', personFollowing: true}), 'street');

  assert.equal(scaleModeFor({depthLayer: 'body', microL: -2.1}), 'body');
  assert.equal(scaleModeFor({depthLayer: 'body', microL: -0.38}), 'body');
  assert.deepEqual(verbsForScale('body').map(v => v.id), ['bless', 'infect', 'fever', 'antiviral']);
  assert.deepEqual(verbsForScale('body', {matterId: 'concrete'}), []);

  assert.equal(scaleModeFor({depthLayer: 'cellular', microL: -0.5}), 'micro');
  assert.equal(scaleModeFor({depthLayer: 'cellular', microL: -4.2}), 'micro');
  assert.deepEqual(verbsForScale('micro').map(v => v.id), ['antibodies', 'virions', 'fever', 'antiviral']);
  assert.deepEqual(verbsForScale('micro', {matterId: 'water'}), []);

  assert.equal(scaleModeFor({depthLayer: 'quantum', microL: -6.0}), 'molecular');
  assert.equal(scaleModeFor({depthLayer: 'quantum', microL: -9.5}), 'atomic');
  assert.equal(scaleModeFor({depthLayer: 'quantum', microL: -14.2}), 'nucleus');
  assert.equal(scaleModeFor({depthLayer: 'quantum', microL: -15.1}), 'proton');
  assert.equal(scaleModeFor({depthLayer: 'quantum', microL: -34.8}), 'planck');
});

test('Pass A: readoutForLayer prevents cross-layer landmark leaks across all 5 layers', async () => {
  const {readoutForLayer} = await import(urlOf('web/prototype/depth-lock-rules.js'));
  const landmarks = [
    {L: -34.8, name: 'Planck Scale'},
    {L: -8.7, name: 'Molecular'},
    {L: -6.6, name: 'Virus'},
    {L: -4.2, name: 'Cell'},
    {L: -2.55, name: 'Capillary'},
    {L: -0.38, name: 'Body'},
    {L: 0.3, name: 'Human'},
    {L: 2.4, name: 'Street'},
    {L: 4.6, name: 'City'},
    {L: 7.1, name: 'Planet Earth'},
    {L: 9.0, name: 'Orbital'},
    {L: 13.1, name: 'Solar System'},
    {L: 21.0, name: 'Milky Way'},
  ];

  const sp = readoutForLayer({layerId: 'space', L: 8.15, landmarks});
  assert.equal(sp.name, 'Orbital');
  assert.notEqual(sp.name, 'Planet Earth');

  const earthTop = readoutForLayer({layerId: 'earth', L: 8.15, landmarks});
  assert.equal(earthTop.name, 'Planet Earth');
  assert.notEqual(earthTop.name, 'Orbital');

  const earthLow = readoutForLayer({layerId: 'earth', L: 0.35, landmarks, personFollowing: false});
  assert.equal(earthLow.name, 'Near Street');
  assert.notEqual(earthLow.name, 'Body');
  assert.notEqual(earthLow.name, 'Human');

  const earthPerson = readoutForLayer({layerId: 'earth', L: 0.35, landmarks, personFollowing: true});
  assert.equal(earthPerson.name, 'Human');

  const bodyAtlas = readoutForLayer({layerId: 'body', L: -2.2, landmarks, bioSystemLabel: 'Body Atlas'});
  assert.equal(bodyAtlas.name, 'Body Atlas');
  assert.notEqual(bodyAtlas.name, 'Capillary');

  const bodyOrgan = readoutForLayer({layerId: 'body', L: -1.5, landmarks, bioSystemLabel: 'Lungs'});
  assert.equal(bodyOrgan.name, 'Lungs');

  const bodyMatter = readoutForLayer({layerId: 'body', L: -1.5, landmarks, matterId: 'concrete', matterLabel: 'Concrete'});
  assert.equal(bodyMatter.name, 'Concrete');

  const cellTop = readoutForLayer({layerId: 'cellular', L: -2.25, landmarks});
  assert.equal(cellTop.name, 'Capillary');

  const cellBottom = readoutForLayer({layerId: 'cellular', L: -7.25, landmarks});
  assert.equal(cellBottom.name, 'Virus');

  const quantumTop = readoutForLayer({layerId: 'quantum', L: -7.45, landmarks});
  assert.equal(quantumTop.name, 'Near Molecular');
  assert.equal(quantumTop.useDeepFmt, true);
});

test('Pass A: discoverForLayer and formatWhisperAction match layer truth with zero raw brackets', async () => {
  const {discoverForLayer, formatWhisperAction} = await import(urlOf('web/prototype/depth-lock-rules.js'));
  const {discoverForL} = await import(urlOf('web/prototype/deep-scales-rules.js'));
  const {bioDiscoveryFor} = await import(urlOf('web/prototype/bio-systems-rules.js'));
  const {matterDiscoveryFor} = await import(urlOf('web/prototype/matter-rules.js'));

  const spLow = discoverForLayer({layerId: 'space', L: 8.5, discoverForL, bioDiscoveryFor, matterDiscoveryFor});
  assert.equal(spLow.diveLayer, 'earth');
  assert.equal(spLow.diveLabel, 'Earth');
  assert.equal(formatWhisperAction(spLow), 'Dive to Earth →');

  const earthGlobe = discoverForLayer({layerId: 'earth', L: 7.1, streetActive: false, discoverForL, bioDiscoveryFor, matterDiscoveryFor});
  assert.equal(earthGlobe.diveLayer, 'earth');
  assert.equal(earthGlobe.diveLabel, 'Street Level');

  const earthCity = discoverForLayer({layerId: 'earth', L: 4.6, streetActive: false, discoverForL, bioDiscoveryFor, matterDiscoveryFor});
  assert.equal(earthCity.diveLayer, 'earth');
  assert.equal(earthCity.diveLabel, 'Street Level');

  const earthStreet = discoverForLayer({layerId: 'earth', L: 2.4, streetActive: true, discoverForL, bioDiscoveryFor, matterDiscoveryFor});
  assert.equal(earthStreet.diveLayer, 'body');
  assert.equal(earthStreet.diveLabel, 'Body');
  assert.equal(formatWhisperAction(earthStreet), 'Dive to Body →');

  const bodyAtlas = discoverForLayer({layerId: 'body', L: -0.38, bioSystemId: 'atlas', discoverForL, bioDiscoveryFor, matterDiscoveryFor});
  assert.equal(bodyAtlas.diveLayer, 'cellular');
  assert.equal(bodyAtlas.diveLabel, 'Cellular');

  const bodyPlant = discoverForLayer({layerId: 'body', L: -1.0, matterId: 'plant', discoverForL, bioDiscoveryFor, matterDiscoveryFor});
  assert.equal(bodyPlant.diveLayer, 'cellular');
  assert.match(bodyPlant.title, /BOTANICAL/);

  const cellLow = discoverForLayer({layerId: 'cellular', L: -6.6, discoverForL, bioDiscoveryFor, matterDiscoveryFor});
  assert.equal(cellLow.diveLayer, 'quantum');
  assert.equal(formatWhisperAction(cellLow), 'Dive to Molecular DNA →');

  const inspected = {action: 'transcribe', actionLabel: 'Transcribe IFITM3'};
  assert.equal(formatWhisperAction(inspected, true), 'Transcribe IFITM3 →');
  assert.doesNotMatch(formatWhisperAction(inspected, true), /[\[\]]/);
  assert.doesNotMatch(formatWhisperAction(cellLow, false), /[\[\]]/);
});

test('Pass A: hostIdentityFor preserves named resident across Body and Cellular and avoids Healthy · Virus', async () => {
  const {hostIdentityFor} = await import(urlOf('web/prototype/depth-lock-rules.js'));

  const namedWell = hostIdentityFor({
    resident: {name: 'Elena Vance', meta: '34 · Teacher', city: 'New York'},
    cityName: 'New York, US',
    health: 0,
    pathogenLabel: 'Virus',
    layerId: 'body',
  });
  assert.equal(namedWell.visible, true);
  assert.equal(namedWell.name, 'Elena Vance');
  assert.equal(namedWell.meta, '34 · Teacher · Healthy');
  assert.equal(namedWell.healthAttr, 'healthy');
  assert.equal(namedWell.diveLabel, 'Cells');
  assert.doesNotMatch(namedWell.meta, /Virus/);

  const namedSick = hostIdentityFor({
    resident: {name: 'Elena Vance', meta: '34 · Teacher', city: 'New York'},
    health: 1,
    pathogenLabel: 'Virus',
    layerId: 'cellular',
  });
  assert.equal(namedSick.visible, true);
  assert.equal(namedSick.name, 'Elena Vance');
  assert.equal(namedSick.meta, '34 · Teacher · Infected · Virus');
  assert.equal(namedSick.healthAttr, 'sick');
  assert.equal(namedSick.diveLabel, 'Atoms');

  const deadUnnamed = hostIdentityFor({
    cityName: 'Tokyo, JP',
    health: 2,
    pathogenLabel: 'Virus',
    layerId: 'body',
  });
  assert.equal(deadUnnamed.name, 'Resident · Tokyo');
  assert.equal(deadUnnamed.meta, 'Deceased');
  assert.equal(deadUnnamed.healthAttr, 'dead');
  assert.doesNotMatch(deadUnnamed.meta, /Virus/);

  const quantum = hostIdentityFor({
    resident: {name: 'Elena Vance', meta: '34 · Teacher'},
    health: 0,
    layerId: 'quantum',
  });
  assert.equal(quantum.visible, false);
  assert.equal(quantum.diveLabel, null);
});

test('Pass A: streetStepMs freezes street walker at 0x speed', async () => {
  const {streetStepMs} = await import(urlOf('web/prototype/streets-rules.js'));
  assert.equal(streetStepMs(16.7, 0), 0);
  assert.equal(streetStepMs(250, 0), 0);
  assert.equal(streetStepMs(16.7, 1), 16.7);
  assert.equal(streetStepMs(16.7, 4), 16.7);
  assert.equal(streetStepMs(-5, 1), 0);
  assert.equal(streetStepMs(NaN, 1), 0);
});

test('Pass A: static checks confirm zero raw brackets, clean defaults, and toast offset below depth bar', () => {
  const root = path.resolve(__dirname, '../..');
  const discoverJs = fs.readFileSync(path.join(root, 'web/prototype/discover.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(root, 'web/prototype/index.html'), 'utf8');
  const hudCss = fs.readFileSync(path.join(root, 'web/prototype/hud.css'), 'utf8');

  assert.doesNotMatch(discoverJs, /`\[\$\{/);
  assert.doesNotMatch(discoverJs, /`\[Dive to/);
  assert.doesNotMatch(indexHtml, /Dive into cells/);
  assert.match(hudCss, /var\(--toast-top/);
});
