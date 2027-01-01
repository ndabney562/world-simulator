// Playwright E2E check for ADR 0054 Fun-First Crisis Loop + 1-Tap Scale Bar + Place Search.
// Verifies phone (402x874) and desktop (1280x800) zero-overlap (Earth & Cell views),
// Day-0 live opening coherence, Hospital/Quarantine Earth coherence (no Stable-0 desync),
// exact simulated-day cooldowns, Order campaign compatibility (Aid visible), ALL 5 scale chips
// on Lisbon/land, Defeat & Victory frozen-Day banners + Play Again restart, and provider outage resilience.
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../web');
const out = process.env.E2E_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'ws-fun-e2e-'));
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
  await page.waitForFunction(() => globalThis.worldSim && worldSim.plague && worldSim.hud && worldSim.goals, null, { timeout: 60000 });
  if (await page.locator('#welcome').isVisible()) await page.click('#welcome-explore');
  await page.waitForTimeout(300);

  // Simulate post-load external provider outage (block non-local, non-CDN API calls)
  await page.route('**/*', route => {
    const reqUrl = route.request().url();
    if (reqUrl.startsWith('http://127.0.0.1') || reqUrl.includes('cdn.jsdelivr.net')) return route.continue();
    return route.abort();
  });

  // 1. Opening state starts cleanly at Day 0 with live Lisbon outbreak (no pre-load day burn!)
  check(await page.locator('#fun-crisis-card').isVisible(), `${label}: #fun-crisis-card is visible`);
  check(await page.locator('#fun-crisis-card [data-fun-action]').count() === 4, `${label}: 4 crisis action buttons present`);
  check(await page.locator('#fun-scale-bar [data-fun-scale]').count() === 7, `${label}: 7 one-tap scale jump chips present (Space..Atom + Biome)`);
  const clippedControls = await page.evaluate(() => {
    const outList = [];
    const bar = document.getElementById('fun-scale-bar');
    if (bar) {
      const br = bar.getBoundingClientRect();
      for (const b of bar.querySelectorAll('[data-fun-scale]')) {
        if (b.getBoundingClientRect().right > br.right + 1 || b.getBoundingClientRect().left < br.left - 1 || b.scrollWidth > b.clientWidth + 1) {
          outList.push(`scale:${b.textContent}`);
        }
      }
    }
    for (const b of document.querySelectorAll('#fun-crisis-actions [data-fun-action]')) {
      if (b.scrollWidth > b.clientWidth + 1) outList.push(`act:${b.textContent.trim()}`);
    }
    return outList;
  });
  check(clippedControls.length === 0, `${label}: zero clipped buttons in #fun-crisis-card (${clippedControls.join(', ') || 'all fit'})`);
  const searchVisible = phone
    ? await page.locator('#search-open').isVisible()
    : await page.locator('#search').isVisible();
  check(searchVisible, `${label}: place search trigger is visible`);

  const opening = await page.evaluate(() => ({
    day: worldSim.plague.snapshot.day,
    inf: worldSim.plague.snapshot.infected,
    vm: worldSim.funCrisis.viewModel(),
    apText: document.getElementById('fun-crisis-ap')?.textContent || '',
  }));
  check(opening.day === 0 && opening.inf > 0 && opening.vm.infectedCities === 1 && /AP ●●/.test(opening.apText),
    `${label}: opening crisis is live at Day 0 without burning turns (day=${opening.day}, sick=${opening.inf}, cities=${opening.vm.infectedCities})`);

  const ovEarth = await boxOverlaps(page, [
    '#search-bar', '#status', '#nav-controls', '#fun-crisis-card', '#discover-whisper', '#powers', '#readout', '#ruler', '#toast',
  ]);
  check(ovEarth.length === 0, `${label}: zero Earth HUD overlaps (${ovEarth.join(', ') || 'clean'})`);
  const earthHud = await page.evaluate(() => {
    const topEl = document.getElementById('status');
    const botEl = document.getElementById('fun-crisis-card');
    const topBot = topEl ? topEl.getBoundingClientRect().bottom : 0;
    const botTop = botEl ? botEl.getBoundingClientRect().top : window.innerHeight;
    const openPct = Math.round(((botTop - topBot) / window.innerHeight) * 100);
    const navVis = !document.getElementById('nav-controls')?.hidden;
    const whisperVis = getComputedStyle(document.getElementById('discover-whisper')).display !== 'none';
    const dockVis = getComputedStyle(document.getElementById('dock')).display !== 'none';
    return { openPct, topBot: Math.round(topBot), botTop: Math.round(botTop), navVis, whisperVis, dockVis };
  });
  check(
    earthHud.openPct >= 70 && !earthHud.navVis && !earthHud.whisperVis && !earthHud.dockVis,
    `${label}: clean Earth HUD leaves >=70% unobstructed 3D viewport with single bottom dock (${JSON.stringify(earthHud)})`
  );
  await page.screenshot({ path: path.join(out, `fun-1-initial-${label}.png`), timeout: 60000 });

  // 2. Hospital (cure action) starts clock, keeps Earth actively infected (no Stable-0 desync!), then Quarantine spends 2nd AP
  const hBtn = page.locator('[data-fun-action="field_hospital"]');
  await hBtn.click();
  const clockStarted = await page.evaluate(() => {
    const running = !worldSim.plague.paused;
    worldSim.plague.setRate(0); // pause clock after proving first-move auto-start
    return running;
  });
  await page.waitForTimeout(200);
  const afterH = await page.evaluate(() => ({
    inf: worldSim.plague.snapshot.infected,
    status: worldSim.plague.snapshot.status,
    vm: worldSim.funCrisis.viewModel(),
  }));
  check(clockStarted && afterH.inf > 0 && afterH.status !== 'Stable' && afterH.vm.ap === 1 && afterH.vm.recoveryRate >= 0.40,
    `${label}: Hospital starts clock, keeps Earth live (${afterH.status}, ${afterH.inf} sick), boosts Cure (${afterH.vm.recoveryRate}×)`);

  const qBtn = page.locator('[data-fun-action="quarantine"]');
  await qBtn.click();
  await page.evaluate(() => worldSim.plague.setRate(0));
  await page.waitForTimeout(200);
  const afterQ = await page.evaluate(() => worldSim.funCrisis.viewModel());
  const qText = await qBtn.innerText();
  const vText = await page.locator('[data-fun-action="vaccine_airlift"]').innerText();
  check(
    (await qBtn.getAttribute('aria-disabled')) === 'true'
      && /[78]d/.test(qText)
      && afterQ.ap === 0
      && /2 AP/.test(vText),
    `${label}: Quarantine enters exact-day cooldown (${qText.replace(/\s+/g, ' ')}) and empties AP`
  );
  await qBtn.click({ force: true }); // double-tap guard
  const spreadAfterDoubleTap = await page.evaluate(() => worldSim.funCrisis.getState().spreadRate);
  check(spreadAfterDoubleTap === afterQ.spreadRate, `${label}: double-tap on cooldown does not mutate spreadRate (${spreadAfterDoubleTap})`);
  // Variant/overload warning line (#fun-crisis-effect) must auto-reveal even when gauges body stays collapsed!
  const overloadVisible = await page.evaluate(() => {
    const s = worldSim.funCrisis.exportState();
    worldSim.funCrisis.restoreState({ ...s, state: { ...s.state, spreadRate: 1.4 } });
    worldSim.hud.update();
    const eff = document.getElementById('fun-crisis-effect');
    const bodyHidden = document.getElementById('fun-crisis-body')?.hidden ?? false;
    const shown = !!(eff && !eff.hidden && eff.classList.contains('alert') && /overloaded/i.test(eff.textContent || ''));
    worldSim.funCrisis.restoreState(s);
    worldSim.hud.update();
    return { shown, bodyHidden };
  });
  check(overloadVisible.shown && overloadVisible.bodyHidden, `${label}: spread-overload warning auto-reveals outside collapsed body (${JSON.stringify(overloadVisible)})`);
  await page.screenshot({ path: path.join(out, `fun-2-action-${label}.png`), timeout: 60000 });

  // 3. Campaign round-trip preserves exact Sandbox progress (including cured Lisbon + active Las Palmas),
  //    and picking Free Sandbox while already in Sandbox never re-infects a cured Lisbon!
  await page.evaluate(() => {
    worldSim.funCrisis.tick({ infectedDelta: 0, curedDelta: 1 });
    worldSim.goals.explore(); // already in Sandbox -> must NOT re-infect cured Lisbon!
    worldSim.hud.update();
  });
  await page.waitForTimeout(150);
  const afterSameModeExplore = await page.evaluate(() => {
    const lisbonId = worldSim.sim.nearestPlace(38.72, -9.14);
    const palmasId = worldSim.sim.nearestPlace(28.12, -15.44);
    const vm = worldSim.funCrisis.viewModel();
    return {
      curedRegions: vm.curedRegions,
      ap: vm.ap,
      lisbonInf: worldSim.plague.snapshot.place(lisbonId)?.infected ?? 0,
      palmasInf: worldSim.plague.snapshot.place(palmasId)?.infected ?? 0,
    };
  });
  check(
    afterSameModeExplore.curedRegions === 1
      && afterSameModeExplore.lisbonInf === 0
      && afterSameModeExplore.palmasInf > 0,
    `${label}: picking explore while in Sandbox keeps cured Lisbon cured (${JSON.stringify(afterSameModeExplore)})`
  );

  // Order hides Crisis card + 3D beacons, restores Aid, and runs unpaused (day advances); returning restores Sandbox!
  await page.evaluate(() => { worldSim.goals.replay('order'); worldSim.hud.update(); });
  await page.waitForTimeout(450);
  const inOrder = await page.evaluate(() => ({
    cardHidden: document.getElementById('fun-crisis-card')?.hidden ?? false,
    aidVisible: getComputedStyle(document.querySelector('#powers button[data-power="aid"]')).display !== 'none',
    crisisOpenClass: document.body.classList.contains('fun-crisis-open'),
    beacons: worldSim.funCrisis.visibleBeacons(),
    paused: worldSim.plague.paused,
  }));
  check(inOrder.cardHidden && inOrder.aidVisible && !inOrder.crisisOpenClass && inOrder.beacons === 0 && !inOrder.paused,
    `${label}: Order campaign hides Crisis card & 3D beacons, keeps Aid usable, and runs clock (${JSON.stringify(inOrder)})`);
  await page.waitForFunction(() => worldSim.plague.snapshot.day >= 1, null, { timeout: 10000 });
  const orderAdvancedDay = await page.evaluate(() => worldSim.plague.snapshot.day);
  check(orderAdvancedDay >= 1, `${label}: Order campaign clock actually advances days (day=${orderAdvancedDay})`);
  await page.evaluate(() => {
    worldSim.sim.step(24);
    worldSim.plague.refresh();
    worldSim.goals.explore();
    worldSim.hud.update();
  });
  await page.waitForTimeout(250);
  const afterReturn = await page.evaluate(() => {
    const lisbonId = worldSim.sim.nearestPlace(38.72, -9.14);
    const palmasId = worldSim.sim.nearestPlace(28.12, -15.44);
    const vm = worldSim.funCrisis.viewModel();
    return {
      status: vm.status,
      curedRegions: vm.curedRegions,
      ap: vm.ap,
      lisbonInf: worldSim.plague.snapshot.place(lisbonId)?.infected ?? 0,
      palmasInf: worldSim.plague.snapshot.place(palmasId)?.infected ?? 0,
    };
  });
  check(
    afterReturn.status === 'active'
      && afterReturn.curedRegions === 1
      && afterReturn.ap === afterSameModeExplore.ap
      && afterReturn.lisbonInf === 0
      && afterReturn.palmasInf > 0,
    `${label}: returning from Day-24 Order restores exact Sandbox snapshot without losing cures (${JSON.stringify(afterReturn)})`
  );

  // Disorder campaign casts must NOT corrupt Sandbox Crisis; invalid begin() must NOT wipe Sandbox!
  await page.evaluate(() => {
    worldSim.goals.begin('bogus');
    worldSim.goals.replay('disorder');
    for (let i = 0; i < 6; i++) {
      worldSim.plague.arm('outbreak');
      worldSim.plague.castAt(40.71, -74.01);
      worldSim.sim.step(5);
    }
    worldSim.plague.refresh();
    worldSim.goals.explore();
    worldSim.hud.update();
  });
  await page.waitForTimeout(200);
  const afterDisorder = await page.evaluate(() => {
    const lisbonId = worldSim.sim.nearestPlace(38.72, -9.14);
    const palmasId = worldSim.sim.nearestPlace(28.12, -15.44);
    const vm = worldSim.funCrisis.viewModel();
    return {
      status: vm.status,
      curedRegions: vm.curedRegions,
      infectedCities: vm.infectedCities,
      lisbonInf: worldSim.plague.snapshot.place(lisbonId)?.infected ?? 0,
      palmasInf: worldSim.plague.snapshot.place(palmasId)?.infected ?? 0,
    };
  });
  check(
    afterDisorder.status === 'active'
      && afterDisorder.curedRegions === 1
      && afterDisorder.infectedCities === 1
      && afterDisorder.lisbonInf === 0
      && afterDisorder.palmasInf > 0,
    `${label}: Disorder campaign casts do not corrupt Sandbox Crisis and restore saved Sandbox (${JSON.stringify(afterDisorder)})`
  );

  // "Continue in free sandbox" (keepWorld: true) keeps campaign world and suspends Crisis without mutating it
  await page.evaluate(() => {
    worldSim.goals.replay('order');
    worldSim.sim.step(30);
    worldSim.plague.refresh();
    worldSim.goals.explore({ keepWorld: true });
    worldSim.hud.update();
  });
  await page.waitForTimeout(250);
  const keptWorld = await page.evaluate(() => ({
    suspended: worldSim.funCrisis.isSuspended(),
    cardHidden: document.getElementById('fun-crisis-card')?.hidden ?? false,
    beacons: worldSim.funCrisis.visibleBeacons(),
    day: worldSim.plague.snapshot.day,
    tick: worldSim.funCrisis.viewModel().tick,
  }));
  check(keptWorld.suspended && keptWorld.cardHidden && keptWorld.beacons === 0 && keptWorld.day >= 30 && keptWorld.tick === 0,
    `${label}: Continue in free sandbox (keepWorld) suspends Crisis and leaves kept world untouched (${JSON.stringify(keptWorld)})`);

  // Resuming a Day-100 saved sandbox world suspends Crisis instead of replaying 50 backlog ticks into DEFEAT
  await page.evaluate(() => {
    worldSim.sim.step(70);
    const bytes = worldSim.sim.save();
    worldSim.plague.reset();
    worldSim.plague.resume(bytes, []);
    worldSim.hud.update();
  });
  await page.waitForTimeout(300);
  const resumedSave = await page.evaluate(() => ({
    suspended: worldSim.funCrisis.isSuspended(),
    cardHidden: document.getElementById('fun-crisis-card')?.hidden ?? false,
    beacons: worldSim.funCrisis.visibleBeacons(),
    day: worldSim.plague.snapshot.day,
    tick: worldSim.funCrisis.viewModel().tick,
    status: worldSim.funCrisis.viewModel().status,
  }));
  check(
    resumedSave.suspended && resumedSave.cardHidden && resumedSave.beacons === 0 && resumedSave.day >= 100 && resumedSave.tick === 0 && resumedSave.status === 'active',
    `${label}: resuming a Day-100 save suspends Crisis without backlog ticks or defeat (${JSON.stringify(resumedSave)})`
  );

  // Menu -> "Start fresh world" clears suspended state and restarts live Day-0 Crisis cleanly
  await page.evaluate(() => document.getElementById('menu-reset')?.click());
  await page.waitForTimeout(150);
  const afterMenuReset = await page.evaluate(() => ({
    day: worldSim.plague.snapshot.day,
    inf: worldSim.plague.snapshot.infected,
    status: worldSim.funCrisis.viewModel().status,
    suspended: worldSim.funCrisis.isSuspended(),
    cardHidden: document.getElementById('fun-crisis-card')?.hidden ?? false,
  }));
  check(afterMenuReset.day === 0 && afterMenuReset.inf > 0 && afterMenuReset.status === 'active' && !afterMenuReset.suspended && !afterMenuReset.cardHidden,
    `${label}: Menu reset clears suspension and restarts live Day-0 outbreak cleanly (${JSON.stringify(afterMenuReset)})`);

  // Far-side Earth occlusion: aiming camera at Sydney (antipodal to Lisbon) hides Lisbon's Crisis beacon!
  await page.evaluate(() => {
    const dest = worldSim.viewer.camera.positionCartographic;
    worldSim.viewer.camera.cancelFlight?.();
    worldSim.viewer.camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(151.21, -33.88, dest.height),
      orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
    });
  });
  await page.waitForFunction(() => worldSim.funCrisis.visibleBeacons() === 0, null, { timeout: 3000 });
  const sydneyBeacons = await page.evaluate(() => worldSim.funCrisis.visibleBeacons());
  check(sydneyBeacons === 0, `${label}: far-side Sydney view occludes Lisbon Crisis beacon (${sydneyBeacons})`);
  await page.locator('[data-fun-scale="planet"]').click();
  await page.waitForTimeout(250);

  // 4. All 5 scale chips land on Lisbon/land, City/Street auto-collapse Crisis card, Cell shows Infected Lisbon with zero overlaps, Cell -> Street lands on Lisbon
  for (const [key, maxDeg] of [['region', 4.0], ['city', 0.6], ['street', 0.2]]) {
    await page.locator(`[data-fun-scale="${key}"]`).click();
    await page.waitForTimeout(1150);
    const pos = await page.evaluate(expectedKey => {
      const cp = worldSim.viewer.camera.positionCartographic;
      const lat = cp.latitude * 180 / Math.PI;
      const lon = cp.longitude * 180 / Math.PI;
      const activeEl = document.querySelector('#fun-scale-bar .fc-scale.active');
      return {
        distFromLisbonDeg: Number(Math.hypot(lat - 38.72, lon - (-9.14)).toFixed(2)),
        layer: worldSim.depthLayer(),
        compact: document.getElementById('fun-crisis-card')?.classList.contains('compact') ?? false,
        activeKey: activeEl?.dataset?.funScale || '',
        expectedKey,
      };
    }, key);
    const wantCompact = key === 'city' || key === 'street';
    check(
      pos.layer === 'earth' && pos.distFromLisbonDeg < maxDeg && pos.compact === wantCompact && pos.activeKey === key,
      `${label}: 1-tap ${key} jump lands near Lisbon, compact=${wantCompact}, chip=${key} (${JSON.stringify(pos)})`
    );
    if (key === 'city') {
      await page.screenshot({ path: path.join(out, `fun-city-${label}.png`), timeout: 60000 });
      // Manual expand at City must persist across HUD polls; toggling closed and zooming out via camera (no chip) must restore actions!
      await page.locator('#fun-crisis-toggle').click();
      await page.waitForTimeout(300);
      const manualExpanded = await page.evaluate(() => ({
        notCompact: !document.getElementById('fun-crisis-card')?.classList.contains('compact'),
        bodyVisible: !(document.getElementById('fun-crisis-body')?.hidden ?? true),
      }));
      check(manualExpanded.notCompact && manualExpanded.bodyVisible, `${label}: manual Crisis expand at City reveals gauges and actions across HUD polls (${JSON.stringify(manualExpanded)})`);
      await page.locator('#fun-crisis-toggle').click();
      await page.waitForTimeout(150);
      await page.evaluate(() => {
        worldSim.viewer.camera.setView({
          destination: Cesium.Cartesian3.fromDegrees(-9.14, 38.72, 1.05e7),
          orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
        });
        document.getElementById('readout').dataset.l = '6.9';
        worldSim.hud.update();
      });
      await page.waitForTimeout(200);
      const actionsBack = await page.evaluate(() => !(document.getElementById('fun-crisis-actions')?.hidden ?? true));
      check(actionsBack, `${label}: zooming out from City to Planet without a chip clears compact override and restores actions`);
      await page.locator('[data-fun-scale="city"]').click();
      await page.waitForTimeout(1050);
    }
  }

  if (phone) await page.locator('#search-open').click();
  else await page.locator('#search').click();
  await page.waitForTimeout(100);
  await page.locator('[data-fun-scale="cell"]').click();
  await page.waitForTimeout(450);
  const afterCell = await page.evaluate(() => ({
    layer: worldSim.depthLayer(),
    navVisible: !(document.getElementById('nav-controls')?.hidden ?? true),
    quickHidden: document.getElementById('search-quick')?.hidden ?? true,
    toggleHidden: document.getElementById('fun-crisis-toggle')?.hidden ?? false,
    activeCount: document.querySelectorAll('#fun-scale-bar .fc-scale.active').length,
    hostHealth: document.getElementById('host-card')?.dataset?.health || '',
    hostName: document.getElementById('host-name')?.textContent || '',
  }));
  check(
    afterCell.layer === 'cellular'
      && afterCell.navVisible
      && afterCell.quickHidden
      && afterCell.toggleHidden
      && afterCell.activeCount === 1
      && afterCell.hostHealth === 'sick'
      && /Lisbon/i.test(afterCell.hostName),
    `${label}: 1-tap Cell jump enters infected Lisbon cell, shows #nav-controls, closes search (${JSON.stringify(afterCell)})`
  );
  const ovCell = await boxOverlaps(page, [
    '#status', '#nav-controls', '#fun-crisis-card', '#discover-whisper', '#host-card', '#dock', '#ruler',
  ]);
  check(ovCell.length === 0, `${label}: zero Cell-view HUD overlaps (${ovCell.join(', ') || 'clean'})`);
  await page.screenshot({ path: path.join(out, `fun-3-cell-${label}.png`), timeout: 60000 });

  await page.locator('[data-fun-scale="street"]').click();
  await page.waitForFunction(() => parseFloat(getComputedStyle(document.getElementById('space')).opacity) < 0.02, null, { timeout: 20000 });
  const fromCellStreet = await page.evaluate(() => {
    const cp = worldSim.viewer.camera.positionCartographic;
    const lat = cp.latitude * 180 / Math.PI;
    const lon = cp.longitude * 180 / Math.PI;
    return {
      layer: worldSim.depthLayer(),
      distFromLisbonDeg: Number(Math.hypot(lat - 38.72, lon - (-9.14)).toFixed(2)),
    };
  });
  check(fromCellStreet.layer === 'earth' && fromCellStreet.distFromLisbonDeg < 0.2,
    `${label}: Cell -> Street lands on Lisbon (${JSON.stringify(fromCellStreet)})`);

  await page.locator('[data-fun-scale="planet"]').click();
  await page.waitForFunction(() => parseFloat(document.getElementById('readout').dataset.l) > 6.5 && (document.getElementById('streets-banner')?.hidden ?? true), null, { timeout: 6000 });
  await page.waitForTimeout(300);
  const afterPlanet = await page.evaluate(() => {
    const scales = [...document.querySelectorAll('#fun-scale-bar .fc-scale')];
    const goldBorders = scales.filter(b => getComputedStyle(b).borderColor === 'rgb(245, 185, 66)').map(b => b.textContent);
    return {
      layer: worldSim.depthLayer(),
      L: parseFloat(document.getElementById('readout').dataset.l),
      activeCount: document.querySelectorAll('#fun-scale-bar .fc-scale.active').length,
      goldBorders,
    };
  });
  check(afterPlanet.layer === 'earth' && afterPlanet.L > 6.5 && afterPlanet.L < 7.2 && afterPlanet.activeCount === 1 && afterPlanet.goldBorders.length === 1 && afterPlanet.goldBorders[0] === 'Planet',
    `${label}: 1-tap Planet jump restores hero Earth framing with strictly 1 highlighted chip (${JSON.stringify(afterPlanet)})`);

  // 5. Defeat state pauses clock, shows DEFEAT banner, and Play Again resets cleanly
  await page.evaluate(() => worldSim.funCrisis.tick({ infectedDelta: 5, curedDelta: 0 }));
  await page.waitForTimeout(200);
  const defeat = await page.evaluate(() => ({
    badge: document.getElementById('fun-crisis-badge')?.textContent || '',
    paused: worldSim.plague.paused,
    outcomeVisible: !(document.getElementById('fun-crisis-outcome')?.hidden ?? true),
    aidVisible: getComputedStyle(document.querySelector('#powers button[data-power="aid"]')).display !== 'none',
  }));
  check(defeat.badge === 'DEFEAT' && defeat.paused && defeat.outcomeVisible && defeat.aidVisible,
    `${label}: Defeat shows DEFEAT banner, pauses clock, and restores dock Aid (${JSON.stringify(defeat)})`);
  // Visiting Cell while Defeated must keep the scale strip at the bottom without overlapping #dock or #host-card!
  await page.locator('[data-fun-scale="cell"]').click();
  await page.waitForTimeout(400);
  const ovDefeatCell = await boxOverlaps(page, ['#status', '#nav-controls', '#fun-crisis-card', '#host-card', '#dock', '#ruler']);
  check(ovDefeatCell.length === 0, `${label}: zero overlaps in Cell view after Defeat (${ovDefeatCell.join(', ') || 'clean'})`);
  await page.locator('[data-fun-scale="planet"]').click();
  await page.waitForTimeout(400);
  await page.locator('#fun-crisis-retry').click();
  await page.waitForTimeout(200);

  // 6. Victory state clears Earth infections, freezes Day counter, hides stale actions, and Play Again restarts Day 0
  await page.evaluate(() => worldSim.funCrisis.tick({ infectedDelta: 0, curedDelta: 3 }));
  await page.waitForTimeout(400);
  const win1 = await page.evaluate(() => ({
    badge: document.getElementById('fun-crisis-badge')?.textContent || '',
    actionsHidden: document.getElementById('fun-crisis-actions')?.hidden ?? false,
    inf: worldSim.plague.snapshot.infected,
    paused: worldSim.plague.paused,
    meta: document.getElementById('fun-crisis-outcome-meta')?.textContent || '',
  }));
  check(win1.badge === 'VICTORY' && win1.actionsHidden && win1.inf === 0 && win1.paused,
    `${label}: Victory clears Earth (${win1.inf} sick), pauses clock, hides stale actions (${win1.meta})`);
  await page.screenshot({ path: path.join(out, `fun-4-win-${label}.png`), timeout: 60000 });

  await page.locator('#fun-crisis-retry').click();
  await page.waitForTimeout(200);
  const afterRetry = await page.evaluate(() => ({
    day: worldSim.plague.snapshot.day,
    inf: worldSim.plague.snapshot.infected,
    vm: worldSim.funCrisis.viewModel(),
  }));
  check(afterRetry.day === 0 && afterRetry.inf > 0 && afterRetry.vm.status === 'active' && afterRetry.vm.ap === 2,
    `${label}: Play Again restarts cleanly at Day 0 with live outbreak (${afterRetry.inf} sick, AP ${afterRetry.vm.ap})`);

  check(errors.length === 0, `${label}: zero page errors (${errors.join(' | ') || 'none'})`);
  await ctx.close();
}

async function runCampaignToSandboxCheck(browser, baseUrl) {
  const ctx = await browser.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const u = new URL(baseUrl);
  u.searchParams.set('side', 'order');
  await page.goto(u.href, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => globalThis.worldSim && worldSim.plague && worldSim.hud && worldSim.goals?.side === 'order', null, { timeout: 60000 });
  await page.evaluate(() => {
    worldSim.sim.step(40);
    worldSim.plague.refresh();
    worldSim.goals.explore();
    worldSim.hud.update();
  });
  await page.waitForTimeout(200);
  const res = await page.evaluate(() => ({
    day: worldSim.plague.snapshot.day,
    suspended: worldSim.funCrisis.isSuspended(),
    cardHidden: document.getElementById('fun-crisis-card')?.hidden ?? false,
    beacons: worldSim.funCrisis.visibleBeacons(),
  }));
  check(
    res.day >= 40 && res.suspended && res.cardHidden && res.beacons === 0 && errors.length === 0,
    `direct ?side=order -> Free Sandbox keeps Day-40 world without wiping (${JSON.stringify(res)})`
  );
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
  await runCampaignToSandboxCheck(browser, url);
} finally {
  if (browser) await browser.close();
  srv.close();
}
console.log(`Screenshots saved to ${out}`);
if (failures.length) {
  console.error(`\n${failures.length} failure(s):\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
