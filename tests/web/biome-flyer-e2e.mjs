// Playwright E2E check for Slice 1a: #5 Calibrated Biome Flyer Challenge.
// Verifies phone (402x874) and desktop (1280x800) zero-overlap, post-load outage resilience,
// 1-tap Biome open/close, slider drag -> AIRBORNE, stall preset, and Retry -> GROUNDED (Power Exceeded).
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../web');
const out = process.env.E2E_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'ws-biome-e2e-'));
const failures = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) failures.push(msg);
};

function serve() {
  const types = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.wasm': 'application/wasm',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.webmanifest': 'application/manifest+json',
  };
  const srv = http.createServer((req, res) => {
    const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }).end(fs.readFileSync(p));
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv)));
}

const boxOverlaps = async (page, sels) => {
  const boxes = await page.evaluate(s => Object.fromEntries(s.map(q => {
    const el = document.querySelector(q);
    if (!el || el.hidden || !el.getClientRects().length) return [q, null];
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return [q, null];
    return [q, [r.left, r.top, r.right, r.bottom]];
  })), sels);
  const keys = Object.keys(boxes).filter(k => boxes[k]);
  const overlaps = [];
  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      const [a, b] = [boxes[keys[i]], boxes[keys[j]]];
      if (a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1) {
        overlaps.push(`${keys[i]}/${keys[j]}`);
      }
    }
  }
  return overlaps;
};

async function runViewport(browser, baseUrl, { label, phone }) {
  const ctx = await browser.newContext(phone
    ? { viewport: { width: 402, height: 874 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
    : { viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));

  const u = new URL(baseUrl);
  u.searchParams.set('side', 'explore');
  await page.goto(u.href, { waitUntil: 'load' });
  await page.waitForFunction(() => globalThis.worldSim && worldSim.biomeFlyer && worldSim.hud && worldSim.goals, null, { timeout: 60000 });
  if (await page.locator('#welcome').isVisible()) await page.click('#welcome-explore');
  await page.waitForTimeout(250);

  // Abort all external non-local, non-CDN API requests post-load to prove outage resilience.
  await page.route('**/*', route => {
    const reqUrl = route.request().url();
    if (reqUrl.startsWith('http://127.0.0.1') || reqUrl.includes('cdn.jsdelivr.net')) return route.continue();
    return route.abort();
  });

  // 1. Open Biome Flyer via 1-tap scale bar pill
  const biomeBtn = page.locator('#fun-scale-bar [data-fun-scale="biome"]');
  check(await biomeBtn.isVisible(), `${label}: Biome scale pill is visible`);
  await biomeBtn.click();
  await page.waitForTimeout(250);

  const panel = page.locator('#biome-flyer-panel');
  check(await panel.isVisible(), `${label}: #biome-flyer-panel opens on 1 tap`);
  const ov = await boxOverlaps(page, ['#search-bar', '#help', '#biome-flyer-panel']);
  check(ov.length === 0, `${label}: zero overlaps between search, menu, and Biome Flyer (${ov.join(', ') || 'clean'})`);

  const prov = await page.locator('#flyer-provenance').textContent();
  check(/Hypothetical 2 kg Flyer/.test(prov) && /O₂ fixed 21%/.test(prov), `${label}: provenance badge visible (${prov})`);

  const initVerdict = await page.locator('#flyer-verdict').textContent();
  const initG = await page.locator('#flyer-g').inputValue();
  const initGOut = await page.locator('#flyer-g-out').textContent();
  const clippedPresets = await page.evaluate(() => {
    const row = document.querySelector('#biome-flyer-panel .bf-presets');
    if (!row) return ['missing'];
    const rr = row.getBoundingClientRect();
    return [...row.querySelectorAll('.bf-preset')]
      .filter(b => b.getBoundingClientRect().right > rr.right + 1 || b.getBoundingClientRect().left < rr.left - 1)
      .map(b => b.textContent);
  });
  check(clippedPresets.length === 0, `${label}: zero clipped preset pills (${clippedPresets.join(', ') || 'all fit'})`);
  check(initVerdict === 'GROUNDED (Power Exceeded)' && Number(initG) === 2 && initGOut === '2.00 g',
    `${label}: starts grounded at 2.00g (${initVerdict}, g=${initG}, out=${initGOut})`);
  await page.screenshot({ path: path.join(out, `biome-1-grounded-${label}.png`) });

  // 2. Drag Gravity slider down to 1.00 g -> AIRBORNE + Takeoff Achieved! (only Earth preset active)
  await page.locator('#flyer-g').fill('1');
  await page.locator('#flyer-g').dispatchEvent('input');
  await page.waitForTimeout(300);

  const airState = await page.evaluate(() => {
    const verdictEl = document.getElementById('flyer-verdict');
    const pMeter = document.getElementById('flyer-power-meter');
    return {
      verdict: verdictEl?.textContent || '',
      verdictBg: verdictEl ? getComputedStyle(verdictEl).backgroundColor : '',
      gOut: document.getElementById('flyer-g-out')?.textContent || '',
      power: document.getElementById('flyer-power-val')?.textContent || '',
      powerVal: pMeter?.value ?? -1,
      powerOverClass: document.getElementById('flyer-power-wrap')?.classList.contains('over') ?? true,
      solvedHidden: document.getElementById('flyer-solved-badge')?.hidden ?? true,
      activePresets: [...document.querySelectorAll('#biome-flyer-panel .bf-preset.active')].map(b => b.textContent),
    };
  });
  check(
    airState.verdict === 'AIRBORNE'
      && /16,\s*185,\s*129/.test(airState.verdictBg)
      && airState.gOut === '1.00 g'
      && /20\.0/.test(airState.power)
      && Math.abs(airState.powerVal - 20) < 0.01
      && !airState.powerOverClass
      && !airState.solvedHidden
      && airState.activePresets.length === 1
      && airState.activePresets[0] === 'Earth',
    `${label}: gravity 1.00g triggers instant emerald AIRBORNE at 20.0 W with only Earth preset active (${JSON.stringify(airState)})`
  );
  await page.screenshot({ path: path.join(out, `biome-2-airborne-${label}.png`) });

  // 3. Test Thin-Air stall preset -> GROUNDED (Stall Speed Exceeded), Takeoff badge CLEARED!
  await page.locator('[data-preset="thin_air"]').click();
  await page.waitForTimeout(200);
  const stallState = await page.evaluate(() => ({
    verdict: document.getElementById('flyer-verdict')?.textContent || '',
    solvedHidden: document.getElementById('flyer-solved-badge')?.hidden ?? false,
    speedMeterTop: Math.round(document.getElementById('flyer-speed-meter')?.getBoundingClientRect().top ?? 0),
    powerMeterTop: Math.round(document.getElementById('flyer-power-meter')?.getBoundingClientRect().top ?? 0),
  }));
  check(
    stallState.verdict === 'GROUNDED (Stall Speed Exceeded)'
      && stallState.solvedHidden === true
      && Math.abs(stallState.speedMeterTop - stallState.powerMeterTop) <= 1,
    `${label}: thin-air preset stalls, clears win badge, and keeps meters aligned (${JSON.stringify(stallState)})`
  );
  await page.screenshot({ path: path.join(out, `biome-3-stall-${label}.png`) });

  // 4. Test Retry -> restores 2.00g, 1.225 kg/m³, GROUNDED (Power Exceeded)
  await page.locator('#flyer-retry').click();
  await page.waitForTimeout(200);
  const retried = await page.evaluate(() => ({
    g: document.getElementById('flyer-g')?.value,
    gOut: document.getElementById('flyer-g-out')?.textContent,
    rho: document.getElementById('flyer-rho')?.value,
    verdict: document.getElementById('flyer-verdict')?.textContent,
    solvedHidden: document.getElementById('flyer-solved-badge')?.hidden,
  }));
  check(
    Number(retried.g) === 2 && retried.gOut === '2.00 g' && Number(retried.rho) === 1.225 && retried.verdict === 'GROUNDED (Power Exceeded)' && retried.solvedHidden === true,
    `${label}: Retry restores exact starting failure state (${JSON.stringify(retried)})`
  );

  // 5. Close button returns cleanly to Earth Crisis Card and restores world rate
  await page.locator('#flyer-close').click();
  await page.waitForTimeout(200);
  check(await panel.isHidden() && await page.locator('#fun-crisis-card').isVisible(),
    `${label}: closing Biome Flyer restores Earth Crisis HUD cleanly`);

  // 5b. Pause running outbreak while Biome Flyer is open, restore exact rate on close (and keep manual pause paused)
  await page.evaluate(() => { worldSim.plague.setRate(1); worldSim.plague.start(true); });
  await biomeBtn.click();
  await page.waitForTimeout(100);
  const pausedInLab = await page.evaluate(() => ({ paused: worldSim.plague.paused, rate: worldSim.plague.rate }));
  await page.locator('#flyer-close').click();
  await page.waitForTimeout(100);
  const restoredRate = await page.evaluate(() => ({ paused: worldSim.plague.paused, rate: worldSim.plague.rate }));
  check(pausedInLab.paused && !restoredRate.paused && restoredRate.rate === 1,
    `${label}: Biome pauses running outbreak and restores exact speed on close (${JSON.stringify({ pausedInLab, restoredRate })})`);

  await page.evaluate(() => worldSim.plague.setRate(0));
  await biomeBtn.click();
  await page.waitForTimeout(100);
  await page.evaluate(() => worldSim.biomeFlyer.close({ notify: false }));
  const stayedPaused = await page.evaluate(() => ({ paused: worldSim.plague.paused, rate: worldSim.plague.rate }));
  check(stayedPaused.paused && stayedPaused.rate === 0,
    `${label}: closing with notify:false never resumes a manually paused outbreak (${JSON.stringify(stayedPaused)})`);

  // 5c. Opening pause respects a manual pause once day advances past Day 0
  await page.evaluate(() => { worldSim.plague.reset(); worldSim.funCrisis.startOpeningOutbreak(); worldSim.sim.step(5); worldSim.plague.refresh(); worldSim.plague.setRate(0); });
  await page.locator('[data-fun-action="public_alert"]').click();
  const respectedPause = await page.evaluate(() => ({ paused: worldSim.plague.paused, day: worldSim.plague.snapshot.day }));
  check(respectedPause.paused && respectedPause.day >= 5,
    `${label}: mid-crisis manual pause at Day 5 stays paused on first crisis action (${JSON.stringify(respectedPause)})`);

  // 6. Pause/Play animation button works without aria-pressed
  await biomeBtn.click();
  await page.waitForTimeout(100);
  const pauseBtn = page.locator('#flyer-pause');
  await pauseBtn.click();
  const pausedTxt = await pauseBtn.textContent();
  const hasPressed = await pauseBtn.getAttribute('aria-pressed');
  check(pausedTxt === 'Play' && hasPressed === null, `${label}: Pause button toggles to Play without aria-pressed`);

  check(errors.length === 0, `${label}: zero page errors (${errors.join(' | ') || 'none'})`);
  await ctx.close();
}

const srv = await serve();
const url = `http://127.0.0.1:${srv.address().port}/prototype/index.html`;
let browser;
try {
  browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  await runViewport(browser, url, { label: 'iphone', phone: true });
  await runViewport(browser, url, { label: 'desktop', phone: false });
} finally {
  if (browser) await browser.close();
  srv.close();
}
console.log(`Screenshots saved to ${out}`);
if (failures.length) {
  console.error(`\n${failures.length} failure(s):\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
