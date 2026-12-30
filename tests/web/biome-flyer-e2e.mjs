// Playwright E2E check for Option B: Integrated Planet Physics & Biome Flyer inside World Simulator.
// Verifies phone (402x874) and desktop (1280x800):
// - Live 3D globe + compact scale bar stay visible & non-overlapping when Biome dock opens
// - Live 3D winged flyer renders over the globe without pausing the running world simulation
// - High-g 2x grounds flyer, shifts globe atmosphere, slows Rust air travel, persists after dock close via HUD pill
// - Everest preset flies to Mt. Everest (8,849 m) and drops local barometric air density
// - Mars preset stalls flyer, grounds air travel (Air Grounded / 0 permille), and exposes Space · Mars jump
// - Reset Earth & HUD pill reset restore Earth baseline cleanly
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../web');
const out = process.env.E2E_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'ws-biome-optb-e2e-'));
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
  await page.goto(u.href, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => globalThis.worldSim && worldSim.biomeFlyer && worldSim.flyer3d && worldSim.hud, null, { timeout: 60000 });
  if (await page.locator('#welcome').isVisible()) await page.click('#welcome-explore');
  await page.waitForTimeout(250);

  // Abort external non-local/non-CDN API requests post-load to prove offline resilience.
  await page.route('**/*', route => {
    const reqUrl = route.request().url();
    if (reqUrl.startsWith('http://127.0.0.1') || reqUrl.includes('cdn.jsdelivr.net')) return route.continue();
    return route.abort();
  });

  // 0. Day-0 positive auto-start check (first crisis action unpauses Day 0; Biome keeps world running!)
  await page.locator('[data-fun-action="public_alert"]').click();
  await page.waitForTimeout(150);
  const startedDay0 = await page.evaluate(() => ({ paused: worldSim.plague.paused, rate: worldSim.plague.rate }));
  check(!startedDay0.paused && startedDay0.rate === 1, `${label}: Day-0 first crisis action auto-starts clock (${JSON.stringify(startedDay0)})`);

  // 1. Open integrated Biome dock via 1-tap scale bar — globe, status, scale bar & clock stay live!
  const biomeBtn = page.locator('#fun-scale-bar [data-fun-scale="biome"]');
  check(await biomeBtn.isVisible(), `${label}: Biome scale pill is visible`);
  await biomeBtn.click();
  await page.waitForTimeout(300);

  const panel = page.locator('#biome-flyer-panel');
  check(await panel.isVisible(), `${label}: #biome-flyer-panel opens as live world dock`);
  check(await page.locator('#fun-crisis-card').isVisible() && await page.locator('#status').isVisible(),
    `${label}: top status and compact scale bar stay visible while Biome dock is open`);
  const ov = await boxOverlaps(page, ['#status', '#search-bar', '#help', '#fun-crisis-card', '#biome-flyer-panel']);
  check(ov.length === 0, `${label}: zero overlaps between top HUD, scale bar, and Biome dock (${ov.join(', ') || 'clean'})`);

  const openInfo = await page.evaluate(() => {
    const r = document.getElementById('biome-flyer-panel')?.getBoundingClientRect();
    const stR = document.getElementById('status')?.getBoundingClientRect();
    const row = document.querySelector('#biome-flyer-panel .bf-presets');
    const rr = row?.getBoundingClientRect();
    const clipped = row ? [...row.querySelectorAll('.bf-preset')]
      .filter(b => b.getBoundingClientRect().right > rr.right + 1 || b.getBoundingClientRect().left < rr.left - 1 || b.scrollWidth > b.clientWidth + 1)
      .map(b => b.textContent) : ['missing'];
    const provEl = document.getElementById('flyer-provenance');
    const openEarthPct = r && stR ? Math.round(((r.top - stR.bottom) / window.innerHeight) * 100) : 0;
    return {
      verdict: document.getElementById('flyer-verdict')?.textContent || '',
      impact: document.getElementById('flyer-world-impact')?.textContent || '',
      prov: provEl?.textContent || '',
      provFits: !!(provEl && provEl.scrollWidth <= provEl.clientWidth + 1),
      summary: document.getElementById('flyer-summary')?.textContent || '',
      detailsHidden: document.getElementById('flyer-details')?.hidden ?? false,
      loc: document.getElementById('flyer-location')?.textContent || '',
      plaguePaused: worldSim.plague.paused,
      flyer3dVisible: worldSim.flyer3d.getDebugState().visible,
      panelH: r ? Math.round(r.height) : 999,
      openEarthPct,
      clipped,
    };
  });
  check(
    openInfo.verdict === 'AIRBORNE'
      && /Breathable/.test(openInfo.impact)
      && /Air ×1\.00/.test(openInfo.impact)
      && /Hypothetical 2 kg Flyer/.test(openInfo.prov)
      && /O₂ fixed 21%/.test(openInfo.prov)
      && openInfo.provFits
      && openInfo.detailsHidden
      && openInfo.panelH <= 260
      && (!phone || openInfo.openEarthPct >= 58)
      && !openInfo.plaguePaused
      && openInfo.flyer3dVisible
      && openInfo.clipped.length === 0,
    `${label}: opens as minimal live bottom drawer over Earth (AIRBORNE, >=58% open globe, 0 clipped presets) (${JSON.stringify(openInfo)})`
  );
  await page.screenshot({ path: path.join(out, `optb-1-earth-live-${label}.png`) });

  // 2. Tap High-g 2x -> grounded + Crushed + Air x0.42 + live globe sky shift + Rust sim env updated!
  await page.locator('[data-preset="high_g"]').click();
  await page.waitForTimeout(250);
  const highGState = await page.evaluate(() => ({
    verdict: document.getElementById('flyer-verdict')?.textContent || '',
    impact: document.getElementById('flyer-world-impact')?.textContent || '',
    gOut: document.getElementById('flyer-g-out')?.textContent || '',
    summary: document.getElementById('flyer-summary')?.textContent || '',
    rustEnv: worldSim.sim.exo.getPlanetEnv(),
    customSky: worldSim.globeLook.planetVisuals?.customSky,
    plagueHab: worldSim.plague.planetCoupling?.habitability,
  }));
  check(
    highGState.verdict === 'GROUNDED (Power Exceeded)'
      && /Crushed/.test(highGState.impact)
      && highGState.gOut === '2.00 g'
      && /\/30 W/.test(highGState.summary)
      && Math.abs(highGState.rustEnv.gClamped - 2.0) < 0.01
      && highGState.rustEnv.airSpreadPermille < 500
      && highGState.customSky === true
      && highGState.plagueHab === 'crushed',
    `${label}: High-g 2x grounds flyer, couples into Rust sim & shifts globe sky (${JSON.stringify(highGState)})`
  );
  await page.screenshot({ path: path.join(out, `optb-2-highg-live-${label}.png`) });

  // 3. Close dock -> custom physics STAY LIVE and surface via persistent #planet-physics-pill with 1-tap Reset!
  await page.locator('#flyer-close').click();
  await page.waitForTimeout(250);
  const pillState = await page.evaluate(() => {
    const pill = document.getElementById('planet-physics-pill');
    return {
      dockHidden: document.getElementById('biome-flyer-panel')?.hidden,
      pillHidden: pill?.hidden,
      pillText: pill?.querySelector('.pp-open')?.textContent || '',
      rustG: worldSim.sim.exo.getPlanetEnv().gClamped,
    };
  });
  check(
    pillState.dockHidden && !pillState.pillHidden && /2\.00g/.test(pillState.pillText) && /Crushed/.test(pillState.pillText) && Math.abs(pillState.rustG - 2.0) < 0.01,
    `${label}: closing dock keeps custom physics active with persistent HUD pill (${JSON.stringify(pillState)})`
  );

  // Reopen via HUD pill and drag gravity back to 1.00 g (strict preset match: 1.250 != Earth)
  await page.locator('#planet-physics-pill .pp-open').click();
  await page.waitForTimeout(200);
  await page.locator('#flyer-g').fill('1');
  await page.locator('#flyer-g').dispatchEvent('input');
  await page.locator('#flyer-rho').fill('1.25');
  await page.locator('#flyer-rho').dispatchEvent('input');
  await page.waitForTimeout(150);
  const strictMatch = await page.evaluate(() => ({
    verdict: document.getElementById('flyer-verdict')?.textContent || '',
    verdictBg: getComputedStyle(document.getElementById('flyer-verdict')).backgroundColor,
    activePresets: [...document.querySelectorAll('#biome-flyer-panel .bf-preset.active')].map(b => b.textContent),
  }));
  check(
    strictMatch.verdict === 'AIRBORNE' && /16,\s*185,\s*129/.test(strictMatch.verdictBg) && strictMatch.activePresets.length === 0,
    `${label}: 1.00g + 1.250 kg/m³ is emerald AIRBORNE without false Earth highlight (${JSON.stringify(strictMatch)})`
  );

  // 4. Tap Everest preset -> elevation 8,849 m persists past Cesium's ~500 ms moveEnd event!
  await page.locator('[data-preset="everest"]').click();
  await page.waitForTimeout(1150);
  const everestState = await page.evaluate(() => ({
    loc: document.getElementById('flyer-location')?.textContent || '',
    localRhoText: document.getElementById('flyer-local-rho')?.textContent || '',
    localRho: worldSim.biomeFlyer.getState().localRho,
    anchor: worldSim.flyer3d.getDebugState().anchor,
  }));
  check(
    /Everest/.test(everestState.loc) && /8,849/.test(everestState.loc) && everestState.localRho > 0.40 && everestState.localRho < 0.46 && everestState.anchor.elevationM === 8849,
    `${label}: Everest preset holds 8,849 m elevation & barometric thin air past moveEnd (${JSON.stringify(everestState)})`
  );

  // 5. Tap Mars preset -> STALLED + Air Grounded (0 permille) + clouds evaporated + Space · Mars button shown!
  await page.locator('[data-preset="mars"]').click();
  await page.waitForTimeout(250);
  const marsCompact = await page.evaluate(() => {
    const provEl = document.getElementById('flyer-provenance');
    return {
      verdict: document.getElementById('flyer-verdict')?.textContent || '',
      impact: document.getElementById('flyer-world-impact')?.textContent || '',
      loc: document.getElementById('flyer-location')?.textContent || '',
      provFits: !!(provEl && provEl.scrollWidth <= provEl.clientWidth + 1),
      camH: Math.round(worldSim.viewer.camera.positionCartographic.height),
      airPermille: worldSim.sim.exo.getPlanetEnv().airSpreadPermille,
      cloudMult: worldSim.globeLook.planetVisuals?.cloudMult,
      spaceBtnHidden: document.getElementById('flyer-space')?.hidden,
      spaceBtnText: document.getElementById('flyer-space')?.textContent || '',
    };
  });
  const marsHeadOv = await boxOverlaps(page, ['#flyer-verdict', '#flyer-world-impact', '#flyer-location', '#flyer-space', '#flyer-retry', '#flyer-close']);
  check(marsHeadOv.length === 0, `${label}: zero Biome header badge/button overlaps on Mars (${marsHeadOv.join(', ') || 'clean'})`);
  check(
    marsCompact.verdict === 'GROUNDED (Stall Speed Exceeded)'
      && /Hostile/.test(marsCompact.impact)
      && /Air Grounded/.test(marsCompact.impact)
      && /Mars/.test(marsCompact.loc)
      && marsCompact.provFits
      && marsCompact.camH >= 8e6
      && marsCompact.airPermille === 0
      && marsCompact.cloudMult < 0.2
      && !marsCompact.spaceBtnHidden
      && /Mars/.test(marsCompact.spaceBtnText),
    `${label}: Mars frames full globe, stalls flyer, keeps provenance unclipped, grounds flights & exposes Space jump (${JSON.stringify(marsCompact)})`
  );
  await page.screenshot({ path: path.join(out, `optb-3-mars-live-${label}.png`) });

  // Expand Details ▾ -> airflow canvas, aligned <progress> meters, and Pause/Play button all work cleanly!
  await page.locator('#flyer-details-toggle').click();
  await page.waitForTimeout(150);
  const marsExpanded = await page.evaluate(() => {
    const panelR = document.getElementById('biome-flyer-panel')?.getBoundingClientRect();
    const metaR = document.getElementById('flyer-loading')?.getBoundingClientRect();
    return {
      detailsHidden: document.getElementById('flyer-details')?.hidden ?? true,
      canvasH: Math.round(document.getElementById('flyer-canvas')?.getBoundingClientRect().height ?? 0),
      footerFits: !!(panelR && metaR && metaR.bottom <= panelR.bottom + 2),
      speedTop: Math.round(document.getElementById('flyer-speed-meter')?.getBoundingClientRect().top ?? 0),
      powerTop: Math.round(document.getElementById('flyer-power-meter')?.getBoundingClientRect().top ?? 0),
    };
  });
  check(
    !marsExpanded.detailsHidden && marsExpanded.canvasH >= 56 && marsExpanded.footerFits && Math.abs(marsExpanded.speedTop - marsExpanded.powerTop) <= 1,
    `${label}: Details ▾ expands cleanly with uncrushed airflow strip & aligned meters (${JSON.stringify(marsExpanded)})`
  );
  await page.screenshot({ path: path.join(out, `optb-4-details-${label}.png`) });
  // Collapse Details back for subsequent checks
  await page.locator('#flyer-details-toggle').click();
  await page.waitForTimeout(100);

  // 6. Visit Mars in Space -> Space view activates with Mars focused, then Reset Earth returns to baseline!
  // Also verify Mars density-only slider edit preserves exact 0.38 g without 0.05 snapping.
  await page.locator('#flyer-rho').fill('0.1');
  await page.locator('#flyer-rho').dispatchEvent('input');
  const marsPreservedG = await page.evaluate(() => worldSim.sim.exo.getPlanetEnv().gClamped);
  check(Math.abs(marsPreservedG - 0.38) < 0.005, `${label}: dragging density after Mars keeps exact 0.38 g (${marsPreservedG})`);
  await page.locator('[data-preset="mars"]').click();
  await page.waitForTimeout(100);
  await page.locator('#flyer-space').click();
  await page.waitForTimeout(250);
  const inSpaceMars = await page.evaluate(() => ({
    spaceActive: worldSim.space.active,
    focusName: worldSim.space.focus?.name || '',
    loc: document.getElementById('flyer-location')?.textContent || '',
  }));
  check(inSpaceMars.spaceActive && inSpaceMars.focusName === 'Mars', `${label}: Space · Mars focuses Mars in 3D Space (${JSON.stringify(inSpaceMars)})`);
  await page.locator('#flyer-retry').click();
  await page.waitForTimeout(200);
  await page.locator('#fun-scale-bar [data-fun-scale="planet"]').click();
  await page.waitForTimeout(250);
  // Focusing Mars in Space with dock closed must NOT leak Mars Physics label back on Earth.
  await page.evaluate(() => { worldSim.biomeFlyer.syncSpaceBody('Mars', { apply: false }); });
  await biomeBtn.click();
  await page.waitForTimeout(100);
  const noStaleMars = await page.evaluate(() => ({
    loc: document.getElementById('flyer-location')?.textContent || '',
    spaceBtnHidden: document.getElementById('flyer-space')?.hidden,
  }));
  check(!/Mars/.test(noStaleMars.loc) && noStaleMars.spaceBtnHidden === true,
    `${label}: unapplied Space focus does not leak Mars label on Earth (${JSON.stringify(noStaleMars)})`);
  await page.locator('#flyer-close').click();
  await page.waitForTimeout(100);
  const resetInfo = await page.evaluate(() => ({
    rustEnv: worldSim.sim.exo.getPlanetEnv(),
    customSky: worldSim.globeLook.planetVisuals?.customSky,
    pillHidden: document.getElementById('planet-physics-pill')?.hidden,
  }));
  check(
    Math.abs(resetInfo.rustEnv.gClamped - 1.0) < 0.01
      && resetInfo.rustEnv.airSpreadPermille === 1000
      && resetInfo.customSky === false
      && resetInfo.pillHidden === true,
    `${label}: Reset Earth restores exact Earth baseline, sky, and hides custom pill (${JSON.stringify(resetInfo)})`
  );

  // 7. Pause/Play animation toggle without aria-pressed, campaign hides dock & 3D flyer, + Day-5 manual pause preserved
  await biomeBtn.click();
  await page.waitForTimeout(150);
  await page.locator('#flyer-details-toggle').click();
  await page.waitForTimeout(100);
  const pauseBtn = page.locator('#flyer-pause');
  await pauseBtn.click();
  const pausedTxt = await pauseBtn.textContent();
  const hasPressed = await pauseBtn.getAttribute('aria-pressed');
  check(pausedTxt === 'Play' && hasPressed === null, `${label}: Pause button toggles to Play without aria-pressed`);
  // Closing with notify:false (as campaign start does) MUST hide the 3D flyer too!
  await page.evaluate(() => { worldSim.biomeFlyer.close({ notify: false }); });
  const hiddenFlyerOnSilentClose = await page.evaluate(() => ({
    panelHidden: document.getElementById('biome-flyer-panel')?.hidden,
    flyerVisible: worldSim.flyer3d.getDebugState().visible,
  }));
  check(hiddenFlyerOnSilentClose.panelHidden && !hiddenFlyerOnSilentClose.flyerVisible,
    `${label}: silent close (notify:false / campaign guard) hides 3D flyer cleanly (${JSON.stringify(hiddenFlyerOnSilentClose)})`);

  await page.evaluate(() => { worldSim.plague.reset(); worldSim.funCrisis.startOpeningOutbreak(); worldSim.sim.step(5); worldSim.plague.refresh(); worldSim.plague.setRate(0); });
  await page.locator('[data-fun-action="public_alert"]').click();
  const respectedPause = await page.evaluate(() => ({ paused: worldSim.plague.paused, day: worldSim.plague.snapshot.day }));
  check(respectedPause.paused && respectedPause.day >= 5, `${label}: Day-5 manual pause stays respected (${JSON.stringify(respectedPause)})`);

  check(errors.length === 0, `${label}: zero page errors (${errors.join(' | ') || 'none'})`);
  await ctx.close();
}

const srv = await serve();
const url = `http://127.0.0.1:${srv.address().port}/prototype/index.html`;
let browser;
try {
  const launchArgs = process.platform === 'darwin' && !process.env.E2E_SWIFTSHADER
    ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']
    : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  browser = await chromium.launch({ args: launchArgs });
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
