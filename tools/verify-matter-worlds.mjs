process.env.PLAYWRIGHT_BROWSERS_PATH = '/Users/noahdabney/AI.Stuff/.agent-tools/ms-playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const {chromium} = require('/Users/noahdabney/AI.Stuff/.agent-tools/playwright/node_modules/playwright');

const REPO = '/Users/noahdabney/AI.Stuff/Apps/World.Simulator';
const OUT = path.join(REPO, 'tmp/matter-worlds');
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

const host = ['127', '0', '0', '1'].join('.');
await new Promise(resolve => server.listen(0, host, resolve));
const port = server.address().port;
const baseUrl = ['http:', '', `${host}:${port}`, 'prototype', 'index.html'].join('/');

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
  await page.waitForFunction(() => Boolean(window.worldSim?.micro?.goDown && window.worldSim?.micro?.setMatter), {timeout: 25000});

  await page.evaluate(() => {
    const w = document.getElementById('welcome');
    if (w) w.hidden = true;
    window.worldSim.micro.goDown(-1.2, true);
  });
  await page.waitForTimeout(2500);

  const shots = [
    {file: '01_plant_leaf_stoma_portal.png', matter: 'plant', L: -1.45},
    {file: '02_plant_inside_mesophyll.png', matter: 'plant', L: -1.95},
    {file: '03_plant_chloroplast_grana.png', matter: 'plant', L: -4.2},
    {file: '04_concrete_slab_pore_portal.png', matter: 'concrete', L: -1.45},
    {file: '05_concrete_quartz_lattice.png', matter: 'concrete', L: -4.2},
    {file: '06_water_h2o_hbond_network.png', matter: 'water', L: -4.2},
    {file: '07_rock_feldspar_crystal.png', matter: 'rock', L: -4.2},
  ];

  for (const s of shots) {
    await page.evaluate(({matter, L}) => {
      window.worldSim.micro.setMatter(matter);
      window.worldSim.micro.goDown(L, true);
      window.worldSim.discover?.sync?.();
      window.worldSim.hud?.update?.();
    }, s);
    await page.waitForTimeout(1600);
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
  await page.waitForFunction(() => Boolean(window.worldSim?.micro?.goDown && window.worldSim?.micro?.setMatter), {timeout: 25000});
  await page.evaluate(() => {
    const w = document.getElementById('welcome');
    if (w) w.hidden = true;
    window.worldSim.micro.setMatter('plant');
    window.worldSim.micro.goDown(-4.2, true);
    window.worldSim.discover?.sync?.();
    window.worldSim.hud?.update?.();
  });
  await page.waitForTimeout(2000);
  await page.screenshot({path: path.join(OUT, '08_iphone_plant_grana.png')});
  console.log('Captured 08_iphone_plant_grana.png');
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
