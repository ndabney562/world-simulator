// Capture iPhone (402x874) screenshots of every scale for ADR 0049 Item 6 visual & fun review.
// Usage:
//   PERF_LOCAL=1 NODE_PATH=$(npm root -g) node tests/web/capture-iphone-review.mjs <base-url>
import {createRequire} from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
const {chromium} = require('playwright');

const baseUrl = process.argv[2];
if (!baseUrl) {
  console.error('Usage: PERF_LOCAL=1 NODE_PATH=$(npm root -g) node tests/web/capture-iphone-review.mjs <base-url>');
  process.exit(2);
}
const u = new URL(baseUrl);
u.searchParams.set('side', 'explore');

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const localRoot = path.join(rootDir, 'web/prototype');
const outDir = path.join(rootDir, 'tmp/iphone-review');
fs.mkdirSync(outDir, {recursive: true});

const launchArgs = process.env.PLAYWRIGHT_SINGLE_PROCESS
  ? ['--single-process', '--no-zygote', '--no-sandbox', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader']
  : ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({args: launchArgs});
try {
  const ctx = await browser.newContext({viewport: {width: 402, height: 874}, deviceScaleFactor: 3, isMobile: true, hasTouch: true});
  const page = await ctx.newPage();
  if (process.env.PERF_LOCAL) {
    await page.route(/\/prototype\/[^?]+\.(js|css|wasm|json|jpg|png)(\?|$)/, async route => {
      const rel = new URL(route.request().url()).pathname.split('/prototype/')[1];
      const f = path.join(localRoot, rel);
      if (!f.startsWith(localRoot) || !fs.existsSync(f)) return route.continue();
      const type = {'.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png'}[path.extname(f)];
      return route.fulfill({status: 200, contentType: type, body: fs.readFileSync(f)});
    });
  }
  await page.goto(u.href, {waitUntil: 'load'});
  await page.waitForFunction(() => globalThis.worldSim && worldSim.plague && worldSim.micro && worldSim.scaleVerbs && worldSim.scaleDepth, null, {timeout: 90000});
  if (await page.locator('#welcome').isVisible()) await page.click('#welcome-explore');
  await page.waitForTimeout(5000);

  const shot = async name => {
    const p = path.join(outDir, `${name}.png`);
    await page.screenshot({path: p});
    console.log(`saved ${path.relative(rootDir, p)}`);
  };

  // 1. Globe + Mission strip + Scale bar after Volcano/Outbreak casts
  await page.evaluate(() => {
    worldSim.micro.leavePerson();
    worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(12, 42, 7.5e6)});
    worldSim.plague.arm('outbreak'); worldSim.plague.castAt(48.86, 2.35);
    worldSim.plague.arm('disaster'); worldSim.plague.castAt(41.9, 12.5);
    worldSim.scaleDepth.addCrater('volcano', 41.9, 12.5);
  });
  await page.waitForTimeout(1400);
  await shot('01-globe-action');

  // 2. City 35 km view
  await page.evaluate(() => {
    worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(-74.0, 40.71, 35000), orientation: {heading: 0.4, pitch: Cesium.Math.toRadians(-45), roll: 0}});
  });
  await page.waitForTimeout(4500);
  await shot('02-city-35km');

  // 3. Street view + Smite & Panic verb reaction
  await page.evaluate(() => {
    worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(-74.0262, 40.6330, 140), orientation: {heading: Cesium.Math.toRadians(35), pitch: Cesium.Math.toRadians(-25), roll: 0}});
  });
  await page.waitForTimeout(4500);
  await page.evaluate(() => {
    worldSim.scaleVerbs.syncBar();
    worldSim.scaleVerbs.executeStreetVerb('smite');
  });
  await page.waitForTimeout(600);
  await shot('03-street-smite');

  // 4. Person view (articulated figure)
  await page.evaluate(() => {
    worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(2.35, 48.86, 8000)});
    worldSim.flyToL(0.2, true);
  });
  await page.waitForTimeout(1800);
  await shot('04-person');

  // 5. Cell Fight view with score & antibody hits
  await page.evaluate(() => {
    worldSim.flyToL(-4.2, true);
  });
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    worldSim.scaleVerbs.syncBar();
    worldSim.scaleVerbs.handleCellTap(201, 437);
    worldSim.scaleVerbs.handleCellTap(201, 437);
  });
  await page.waitForTimeout(500);
  await shot('05-cell-fight');

  // 6. Space view — Fling Asteroid + Orbital Crater
  await page.evaluate(() => {
    worldSim.micro.leavePerson();
    worldSim.flyToL(9.9, true);
  });
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    worldSim.scaleVerbs.syncBar();
    worldSim.scaleDepth.addCrater('asteroid', 40.7, -74.0);
    worldSim.scaleVerbs.flingFromSpace('asteroid');
  });
  await page.waitForTimeout(550);
  await shot('06-space-asteroid');

  // 7. Inner Planets / Solar System view
  await page.evaluate(() => {
    worldSim.flyToL(12.2, true);
  });
  await page.waitForTimeout(1500);
  await shot('07-solar-system');

  await ctx.close();
} finally {
  await browser.close();
}
console.log('done');
