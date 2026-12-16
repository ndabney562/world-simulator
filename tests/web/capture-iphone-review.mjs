// Capture iPhone (402x874) screenshots of every scale & UI state for visual review.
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
const rootUrl = new URL(baseUrl);
rootUrl.searchParams.delete('side');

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
    await page.route(/\/prototype\/([^?]*)(\?|$)/, async route => {
      const p = new URL(route.request().url()).pathname;
      let rel = p.split('/prototype/')[1] || 'index.html';
      if (rel === '' || rel.endsWith('/')) rel = 'index.html';
      const f = path.join(localRoot, rel);
      if (!f.startsWith(localRoot) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return route.continue();
      const type = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.wasm': 'application/wasm',
        '.json': 'application/json',
        '.jpg': 'image/jpeg',
        '.png': 'image/png',
        '.webmanifest': 'application/manifest+json',
      }[path.extname(f)] || 'application/octet-stream';
      return route.fulfill({status: 200, contentType: type, body: fs.readFileSync(f)});
    });
  }

  await page.goto(rootUrl.href, {waitUntil: 'load'});
  await page.waitForFunction(() => globalThis.worldSim && worldSim.plague && worldSim.micro && worldSim.scaleVerbs && worldSim.scaleDepth && worldSim.goals && worldSim.hud, null, {timeout: 90000});
  await page.waitForTimeout(3500);

  const shot = async name => {
    const p = path.join(outDir, `${name}.png`);
    await page.screenshot({path: p});
    console.log(`saved ${path.relative(rootDir, p)}`);
  };

  // 0. Instant orbital Earth launch (zero modal wall, single-row top bar, matte obsidian dock)
  await shot('00-launch-earth');

  // 0b. Scale Switcher Popover (tap bottom-left scale pill)
  await page.click('#readout');
  await page.waitForTimeout(300);
  await shot('00b-scale-switcher');
  await page.click('#readout');
  await page.waitForTimeout(200);

  // 1. Globe action after Outbreak + Volcano casts
  await page.evaluate(() => {
    worldSim.micro.leavePerson();
    worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(12, 42, 7.5e6)});
    worldSim.plague.arm('outbreak');
    worldSim.plague.castAt(48.86, 2.35);
    worldSim.plague.arm('disaster'); worldSim.plague.castAt(41.9, 12.5);
    worldSim.scaleDepth.addCrater('volcano', 41.9, 12.5);
  });
  await page.waitForTimeout(1600);
  await shot('01-globe-action');

  // 3. Street view (Bay Ridge 3D architecture at crisp SSE=8)
  await page.evaluate(() => {
    worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(-74.0255, 40.6315, 220), orientation: {heading: Cesium.Math.toRadians(18), pitch: Cesium.Math.toRadians(-38), roll: 0}});
  });
  await page.waitForTimeout(7500);
  await page.evaluate(() => {
    worldSim.scaleVerbs.syncBar();
  });
  await page.waitForTimeout(400);
  await shot('03-street-smite');

  // 4. Person view + Unified Subject Inspector
  await page.evaluate(() => {
    worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(2.35, 48.86, 8000)});
    worldSim.flyToL(0.2, true);
  });
  await page.waitForTimeout(1800);
  await shot('04-person');

  // 5. Cell Fight view (verify #credits is HIDDEN!)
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

  // 6. Space view — Fling Asteroid (verify #credits is HIDDEN!)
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

  // 7. Solar System view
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
