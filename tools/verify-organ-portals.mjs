process.env.PLAYWRIGHT_BROWSERS_PATH = '/Users/noahdabney/AI.Stuff/.agent-tools/ms-playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const {chromium} = require('/Users/noahdabney/AI.Stuff/.agent-tools/playwright/node_modules/playwright');

const REPO = '/Users/noahdabney/AI.Stuff/Apps/World.Simulator';
const OUT = path.join(REPO, 'tmp/organ-portals');
fs.mkdirSync(OUT, {recursive: true});

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  let filePath = path.join(REPO, 'web', urlPath === '/' ? 'prototype/index.html' : urlPath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(REPO, urlPath);
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {'Content-Type': MIME[ext] || 'application/octet-stream'});
  fs.createReadStream(filePath).pipe(res);
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const baseUrl = ['http:', '', `127.0.0.1:${port}`, 'prototype', 'index.html'].join('/');

const browser = await chromium.launch({
  headless: true,
  args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist'],
});

async function runDesktop() {
  const ctx = await browser.newContext({viewport: {width: 1280, height: 760}, deviceScaleFactor: 1});
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(baseUrl, {waitUntil: 'domcontentloaded', timeout: 30000});
  await page.waitForFunction(() => Boolean(window.worldSim?.micro?.goDown && window.worldSim?.plague?.snapshot?.placeCount), {timeout: 25000});

  await page.evaluate(() => {
    const w = document.getElementById('welcome');
    if (w) w.hidden = true;
    window.worldSim.micro.goDown(-1.2, true);
  });
  await page.waitForTimeout(3500);

  const shots = [
    {file: '01_nervous_brain_portal.png', sys: 'nervous', L: -1.55},
    {file: '02_nervous_inside_axons.png', sys: 'nervous', L: -2.12},
    {file: '03_respiratory_inside_alveoli.png', sys: 'respiratory', L: -2.12},
    {file: '04_digestive_inside_villi.png', sys: 'digestive', L: -2.12},
    {file: '05_muscular_inside_sarcomere.png', sys: 'muscular', L: -2.12},
    {file: '06_skeletal_inside_osteon.png', sys: 'skeletal', L: -2.12},
  ];

  for (const s of shots) {
    await page.evaluate(({sys, L}) => {
      window.worldSim.micro.setBioSystem(sys);
      window.worldSim.micro.goDown(L, true);
      window.worldSim.discover?.sync?.();
      window.worldSim.hud?.update?.();
    }, s);
    await page.waitForTimeout(1800);
    await page.screenshot({path: path.join(OUT, s.file)});
    console.log('Captured', s.file);
  }
  if (errs.length) console.error('Desktop pageerrors:', errs);
  await ctx.close();
}

async function runPhone() {
  const ctx = await browser.newContext({
    viewport: {width: 390, height: 844},
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(baseUrl, {waitUntil: 'domcontentloaded', timeout: 30000});
  await page.waitForFunction(() => Boolean(window.worldSim?.micro?.goDown && window.worldSim?.plague?.snapshot?.placeCount), {timeout: 25000});
  await page.evaluate(() => {
    const w = document.getElementById('welcome');
    if (w) w.hidden = true;
    window.worldSim.micro.goDown(-1.2, true);
  });
  await page.waitForTimeout(3500);
  await page.evaluate(() => {
    window.worldSim.micro.setBioSystem('nervous');
    window.worldSim.micro.goDown(-2.08, true);
    window.worldSim.discover?.sync?.();
    window.worldSim.hud?.update?.();
  });
  await page.waitForTimeout(1800);
  await page.screenshot({path: path.join(OUT, '07_iphone_nervous_inside_axons.png')});
  console.log('Captured 07_iphone_nervous_inside_axons.png');
  if (errs.length) console.error('Phone pageerrors:', errs);
  await ctx.close();
}

try {
  await runDesktop();
  await runPhone();
} finally {
  await browser.close();
  server.close();
}
