// Headless end-to-end check of the web front end (ADR 0044). Not part of `node --test`
// (needs Playwright and network for the CesiumJS / three.js CDNs):
//   NODE_PATH=$(npm root -g) node tests/web/prototype-e2e.mjs [base-url]
// Without a base URL it serves web/ locally (no tiles key: the offline globe is used).
// Screenshots go to $E2E_OUT (default: the system temp dir).
import {createRequire} from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
const {chromium, webkit, devices} = require('playwright');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../web');
const out = process.env.E2E_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'ws-e2e-'));
const failures = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) failures.push(msg); };

// The whole Earth is the board (ADR 0050, #244): a tap anywhere lands on the nearest real place,
// in a capital, a small steppe town or the middle of the Pacific, and the outbreak walks to its
// neighbours over the days. The HUD counts places, countries and continents, never "x/12".
const EARTH_SPOTS = [['Nairobi', -1.29, 36.82], ['Lima', -12.05, -77.04], ['rural Kazakhstan', 48, 67], ['mid-Pacific', 5, -160]];
async function wholeEarth(browser, url) {
  for (const phone of [false, true]) {
    const tag = phone ? 'iPhone' : 'desktop';
    const ctx = await browser.newContext(phone ? {viewport: {width: 402, height: 874}, deviceScaleFactor: 2, isMobile: true, hasTouch: true} : {viewport: {width: 1280, height: 800}});
    const page = await ctx.newPage();
    const errors = await ready(page, url);
    for (const [name, lat, lon] of EARTH_SPOTS) {
      await page.evaluate(() => worldSim.plague.reset());
      await page.evaluate(([la, lo]) => { worldSim.viewer.camera.cancelFlight(); worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(lo, la, 4.0e6), orientation: {heading: 0, pitch: -Math.PI / 2, roll: 0}}); worldSim.plague.arm('outbreak'); }, [lat, lon]);
      await page.waitForTimeout(800);
      // A real tap on the middle of the globe canvas, straight down onto the spot.
      const c = await page.evaluate(() => { const r = worldSim.viewer.scene.canvas.getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; });
      if (phone) await page.touchscreen.tap(c.x, c.y); else await page.mouse.click(c.x, c.y);
      await page.waitForTimeout(500);
      const cast = await page.evaluate(([la, lo]) => {
        const c = worldSim.plague.lastCast; if (!c) return null;
        const t = worldSim.sim.places, i = c.place - 1, r = Math.PI / 180;
        const km = (a, b, x, y) => 12742 * Math.asin(Math.sqrt(Math.sin((x - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(x * r) * Math.sin((y - b) * r / 2) ** 2));
        return {...c, label: worldSim.sim.placeLabel(c.place), name: t.names[i], plat: t.lat[i], plon: t.lon[i], tapKm: km(la, lo, c.lat, c.lon), placeKm: km(c.lat, c.lon, t.lat[i], t.lon[i]),
          sick: worldSim.plague.snapshot.place(c.place).infected, toast: document.getElementById('toast')?.textContent || ''};
      }, [lat, lon]);
      check(cast && cast.power === 'outbreak' && cast.tapKm < 120, `${tag}: ${name}: the tap lands where the finger is (${cast ? Math.round(cast.tapKm) + ' km off' : 'no cast'})`);
      if (!cast) continue;
      const near = name === 'Nairobi' ? cast.name === 'Nairobi' : name === 'Lima' ? cast.name === 'Lima'
        : name === 'rural Kazakhstan' ? cast.placeKm < 150 && /Kazakhstan/.test(cast.label)
        : /United States/.test(cast.label) && cast.plat > 18 && cast.plat < 23 && cast.plon < -154 && cast.plon > -161; // the nearest island: Hawaii
      check(near && cast.sick > 0, `${tag}: ${name}: the outbreak starts at the nearest real place (${cast.label}, ${Math.round(cast.placeKm)} km from the tap, ${cast.sick} sick; "${cast.toast}")`);
      // 30 days on: the outbreak reaches the place's neighbours.
      await page.evaluate(() => { worldSim.sim.step(30); worldSim.plague.refresh(); });
      const after = await page.evaluate(id => {
        const s = worldSim.plague.snapshot, t = worldSim.sim.places, r = Math.PI / 180, o = id - 1;
        const km = (a, b, x, y) => 12742 * Math.asin(Math.sqrt(Math.sin((x - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(x * r) * Math.sin((y - b) * r / 2) ** 2));
        let near = 0;
        for (let i = 0; i < s.placeCount; i++) if (i !== o && (s.data[i * 6 + 1] > 0 || s.data[i * 6 + 2] > 0) && km(t.lat[o], t.lon[o], t.lat[i], t.lon[i]) < 800) near++;
        return {day: s.day, reached: s.placesReached, countries: s.countriesReached, near, hud: document.getElementById('status').innerText, reach: document.getElementById('st-reach').innerText, sub: document.getElementById('st-reach-sub').textContent + document.getElementById('st-reach-more').textContent};
      }, cast.place);
      check(after.day >= 30 && after.reached >= 2 && after.near >= 1, `${tag}: ${name}: by day ${after.day} it spread to ${after.near} neighbour(s) within 800 km (${after.reached} places, ${after.countries} countries)`);
      check(!/\/\s*12\b/.test(after.hud) && Number(after.reach.replace(/,/g, '')) === after.reached && /countr/.test(after.sub) && /continent/.test(after.sub),
        `${tag}: ${name}: the HUD counts places, countries and continents (${after.reach} ${after.sub})`);
      await page.waitForTimeout(400);
      await page.screenshot({path: path.join(out, `whole-earth-${tag}-${name.replace(/\W+/g, '-').toLowerCase()}.png`)});
    }
    check(errors.length === 0, `no page errors on the whole-Earth board on ${tag}${errors.length ? ': ' + errors.join(' | ') : ''}`);
    await ctx.close();
  }
}

function serve() {
  const types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json'};
  const srv = http.createServer((req, res) => {
    const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404).end(); return; }
    res.writeHead(200, {'content-type': types[path.extname(p)] || 'application/octet-stream'}).end(fs.readFileSync(p));
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv)));
}

// side: the campaign side to open with (ADR 0045); 'explore' skips the side picker, null shows it.
// keepWelcome: leave any first-run sheet open (the legacy #welcome guide, or the #menu-sheet control menu).
async function ready(page, url, {side = 'explore', keepWelcome = false} = {}) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const u = new URL(url); if (side) u.searchParams.set('side', side);
  await page.goto(u.href, {waitUntil: 'load'});
  await page.waitForFunction(() => globalThis.worldSim && worldSim.plague && worldSim.goals, null, {timeout: 60000});
  if (!keepWelcome) {
    // The control menu (#menu-sheet, opened by the ? button) replaced the first-run #welcome guide; close whichever is up.
    if (await page.locator('#menu-sheet').isVisible()) await page.click('#menu-close');
    if (await page.locator('#welcome').isVisible()) await page.click('#welcome-explore');
  }
  return errors;
}
const L = page => page.evaluate(() => parseFloat(document.querySelector('#readout').dataset.l));
const boxOverlaps = async (page, sels) => {
  const boxes = await page.evaluate(s => Object.fromEntries(s.map(q => { const el = document.querySelector(q); if (!el || el.hidden || !el.getClientRects().length) return [q, null]; const r = el.getBoundingClientRect(); return [q, [r.left, r.top, r.right, r.bottom]]; })), sels);
  const keys = Object.keys(boxes).filter(k => boxes[k]); const out = [];
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) { const [a, b] = [boxes[keys[i]], boxes[keys[j]]]; if (a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]) out.push(`${keys[i]}/${keys[j]}`); }
  return out;
};

async function firstRunIphone(browser, url) {
  // A first-time player on an iPhone 16 Pro: control menu, first outbreak, plain-word HUD, game over.
  const ctx = await browser.newContext({viewport: {width: 402, height: 874}, deviceScaleFactor: 2, isMobile: true, hasTouch: true});
  const page = await ctx.newPage();
  const errors = await ready(page, url, {keepWelcome: true});
  // Explore mode lands on the globe: no modal sheet (legacy #welcome or #menu-sheet) covers it, and the ? button opens the control menu.
  check(!(await page.locator('#welcome').isVisible()) && !(await page.locator('#menu-sheet').isVisible()), 'a first visit in explore mode shows no sheet over the globe');
  await page.tap('#help');
  check(await page.locator('#menu-sheet').isVisible() && !(await page.locator('#welcome').isVisible()), 'the ? button opens the control menu, not the legacy welcome sheet');
  check((await page.locator('#menu-sheet .menu-mode').count()) === 3, 'the control menu offers the three simulation modes');
  check(await page.locator('#menu-sheet .menu-mode.active').getAttribute('data-mode') === 'explore', 'the control menu marks Sandbox as the active mode in explore');
  await page.screenshot({path: path.join(out, 'ux-1-menu.png')});
  await page.tap('#menu-close');
  check(!(await page.locator('#menu-sheet').isVisible()), 'Close hides the control menu');
  await page.tap('#powers button[data-power="outbreak"]');
  check(await page.evaluate(() => worldSim.plague.armed) === 'outbreak', 'the Outbreak power arms Outbreak');
  check(await page.locator('#hint').isVisible() && (await page.locator('#hint-text').innerText()).length > 40, 'the armed power explains itself in the hint bar');
  let ov = await boxOverlaps(page, ['#search-bar', '#status', '#hint', '#powers', '#readout', '#ruler']);
  check(ov.length === 0, `HUD with the hint bar does not overlap on iPhone${ov.length ? ': ' + ov.join(', ') : ''}`);
  const ref = await page.locator('#scale-ref').innerText();
  check(ref.length > 2 && !/^10/.test(ref), `the readout leads with a plain name ("${ref}")`);
  check(await page.locator('.mark.key').count() >= 6, 'the zoom ruler names its stops');
  await page.screenshot({path: path.join(out, 'ux-2-armed.png')});
  await page.locator('#hint-cancel').tap();
  check(await page.evaluate(() => worldSim.plague.armed) === null && !(await page.locator('#hint').isVisible()), 'Cancel disarms and hides the hint');
  await page.tap('#powers button[data-power="outbreak"]');
  const h0 = await page.evaluate(() => worldSim.viewer.camera.positionCartographic.height);
  await page.touchscreen.tap(180, 500);
  await page.waitForTimeout(500);
  check((await page.evaluate(() => worldSim.plague.snapshot)).infected > 0, 'a tap on the street casts the outbreak');
  check(await page.locator('#toast.show').isVisible(), 'the cast is confirmed on screen');
  await page.screenshot({path: path.join(out, 'ux-3-cast.png')});
  await page.waitForTimeout(4500);
  const h1 = await page.evaluate(() => worldSim.viewer.camera.positionCartographic.height);
  check(h1 > Math.max(1e6, h0 * 10), `after a close-in cast the camera pulls back to show the spread (${Math.round(h0)} m -> ${Math.round(h1 / 1000)} km)`);
  await page.screenshot({path: path.join(out, 'ux-4-spread.png')});
  const zl0 = await L(page); await page.tap('#zoom-out'); await page.waitForTimeout(2500);
  check(await L(page) > zl0 + 0.5, 'the − button zooms out');
  // Run the world to collapse: the game-over sheet appears and Play again resets it.
  await page.evaluate(() => worldSim.sim.step(400)); await page.waitForTimeout(1500);
  check(await page.locator('#gameover').isVisible(), 'collapse shows the game-over sheet');
  await page.screenshot({path: path.join(out, 'ux-5-gameover.png')});
  await page.tap('#gameover-again'); await page.waitForTimeout(300);
  const s = await page.evaluate(() => worldSim.plague.snapshot);
  check(s.day === 0 && s.infected === 0 && s.dead === 0 && !(await page.locator('#gameover').isVisible()), 'Play again starts a fresh world');
  // "Places hit" counts real places the outbreak reached (ADR 0050): a disaster alone does not count, and Aid curing a place does not erase it.
  const hit = () => page.locator('#st-reach').innerText();
  await page.evaluate(() => { worldSim.plague.arm('disaster'); worldSim.plague.castAt(48.86, 2.35); });
  check(await hit() === '0', `a disaster alone does not count as a place hit (${await hit()})`);
  await page.evaluate(() => { worldSim.plague.arm('outbreak'); worldSim.plague.castAt(35.66, 139.70); worldSim.plague.arm('aid'); worldSim.plague.castAt(35.66, 139.70); });
  check(Number((await hit()).replace(/,/g, '')) >= 1, `a place cured by Aid still counts as reached (${await hit()})`);
  const hud = await page.locator('#status').innerText();
  check(!/\/\s*12\b/.test(hud), `the HUD never counts out of 12 cities (${hud.replace(/\s+/g, ' ')})`);
  await page.evaluate(() => worldSim.plague.reset());
  check(await hit() === '0', 'Play again clears the places-hit count');
  await page.tap('#help');
  check(await page.locator('#menu-sheet').isVisible(), 'the ? button reopens the control menu');
  await page.tap('#menu-close');
  await page.reload({waitUntil: 'load'}); await page.waitForFunction(() => globalThis.worldSim && worldSim.plague, null, {timeout: 60000});
  check(!(await page.locator('#welcome').isVisible()) && !(await page.locator('#menu-sheet').isVisible()), 'no first-run sheet returns after a reload');
  check(errors.length === 0, `no page errors in the first-run flow${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await ctx.close();
}

async function desktop(browser, url) {
  const page = await browser.newPage({viewport: {width: 1280, height: 800}});
  const errors = await ready(page, url);
  check(await page.evaluate(() => worldSim.sim.engine) === 'rust-wasm', 'simulation is the Rust core via WebAssembly');
  // Look down on Europe from 15,000 km, arm Outbreak, tap the Earth (the Atlantic would land on Cabo Verde, an island slow to spread).
  await page.evaluate(() => worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(10, 45, 1.5e7)}));
  await page.waitForTimeout(2500);
  await page.click('#powers button[data-power="outbreak"]');
  check(await page.evaluate(() => worldSim.plague.armed) === 'outbreak', 'Outbreak power arms');
  await page.mouse.click(640, 400);
  await page.waitForTimeout(400);
  const s1 = await page.evaluate(() => worldSim.plague.snapshot);
  check(s1.infected > 0, `a tap on the globe casts an outbreak (${s1.infected} infected)`);
  check(await page.evaluate(() => worldSim.plague.armed) === null, 'the power disarms after one cast');
  await page.click('#speed'); // 1x -> 4x
  await page.waitForTimeout(6000);
  const s2 = await page.evaluate(() => worldSim.plague.snapshot);
  check(s2.day >= 20, `the clock runs (day ${s2.day})`);
  check(s2.placesReached > 1, `the outbreak spreads to other places (${s2.placesReached} reached)`);
  check(await page.locator('#st-feed li').count() > 0, 'the event feed shows causal events');
  await page.screenshot({path: path.join(out, 'desktop-outbreak.png')});
  // The density layer: one dot per real place, the reached ones coloured, never one entity per place.
  await page.click('#speed'); // 4x -> pause
  await page.waitForTimeout(1000);
  const layer = await page.evaluate(() => ({shown: worldSim.plague.dotsShown, hot: worldSim.plague.hotDots, places: worldSim.sim.places.count, ents: worldSim.viewer.entities.values.length}));
  check(layer.shown > 300 && layer.hot >= 1 && layer.ents < 40, `places draw as one dot layer (${layer.shown} of ${layer.places} dots facing the camera, ${layer.hot} coloured, ${layer.ents} entities)`);
  await page.evaluate(() => worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(-74, 36, 3.5e6)}));
  await page.waitForTimeout(2500);
  await page.screenshot({path: path.join(out, 'desktop-new-york.png')});

  // Earth -> space hand-off: the first space frame keeps Cesium's camera pose (no snap).
  await page.evaluate(() => worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(-40, 25, 2.05e9), orientation: {heading: 0.6, pitch: -1.2, roll: 0}}));
  await page.waitForTimeout(300);
  // Read Cesium's pose and the pose the space view will draw in one synchronous step, before any frame eases it.
  const {before, after} = await page.evaluate(() => {
    const c = worldSim.viewer.camera, before = {p: [c.positionWC.x, c.positionWC.y, c.positionWC.z], d: [c.directionWC.x, c.directionWC.y, c.directionWC.z]};
    worldSim.enterSpace();
    return {before, after: worldSim.spacePose()};
  });
  check(await page.evaluate(() => document.body.classList.contains('space')), 'zooming past the switch distance enters the space view');
  const dist = Math.hypot(...before.p.map((v, i) => v - after.p[i])), mag = Math.hypot(...before.p);
  const dot = before.d.reduce((s, v, i) => s + v * after.d[i], 0);
  check(dist / mag < 0.02, `hand-off keeps the camera position (moved ${(100 * dist / mag).toFixed(2)}%)`);
  check(dot > 0.995, `hand-off keeps the view direction (dot ${dot.toFixed(4)})`);
  check(await page.evaluate(() => getComputedStyle(document.getElementById('earth')).transitionDuration.includes('0.5s')), 'Earth view cross-fades instead of vanishing');
  await page.waitForTimeout(2500);
  const aim = await page.evaluate(() => worldSim.space.aim.length());
  check(aim < 2e8, `space view settles onto Earth (aim offset ${aim.toExponential(1)} m)`);
  await page.screenshot({path: path.join(out, 'desktop-space.png')});
  check(errors.length === 0, `no page errors on desktop${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await page.close();
}

async function iphonePinch(browser, url) {
  // iPhone 16 Pro size with touch; pinch is driven through real two-finger CDP touch events.
  const ctx = await browser.newContext({viewport: {width: 402, height: 874}, deviceScaleFactor: 3, isMobile: true, hasTouch: true});
  const page = await ctx.newPage();
  const errors = await ready(page, url);
  // Wait until every primitive (globe or photoreal tiles) has finished streaming: the readout comes
  // from the distance to the surface under the screen centre, which moves while tiles arrive.
  await page.waitForFunction(() => { const sc = worldSim.viewer.scene;
    for (let i = 0; i < sc.primitives.length; i++) if (sc.primitives.get(i).tilesLoaded === false) return false;
    return !sc.globe.show || sc.globe.tilesLoaded; }, null, {timeout: 45000}).catch(() => {});
  await page.waitForTimeout(2500);
  const cdp = await ctx.newCDPSession(page);
  const pinch = async (from, to, steps = 12) => {
    const cx = 180, cy = 437, pts = s => // left of the right-edge ruler so neither finger lands on it
      [{x: cx - s, y: cy, id: 1}, {x: cx + s, y: cy, id: 2}];
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: pts(from)});
    for (let i = 1; i <= steps; i++) { await cdp.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: pts(from + (to - from) * i / steps)}); await page.waitForTimeout(16); }
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await page.waitForTimeout(700);
  };
  const L0 = await L(page);
  await pinch(120, 20); await pinch(120, 20); await pinch(120, 20); // three: each moves ~0.05 at street level
  const L1 = await L(page);
  check(L1 > L0 + 0.1, `pinch-in on the Earth zooms out (10^${L0} -> 10^${L1})`);
  // Pinch from near the hand-off distance carries on into space.
  await page.evaluate(() => worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(-74, 40.6, 2.1e9)}));
  await page.waitForTimeout(300);
  await pinch(120, 30);
  check(await page.evaluate(() => document.body.classList.contains('space')), 'pinching out past the Earth hands over to space');
  const Ls0 = await L(page); await pinch(120, 30); const Ls1 = await L(page);
  check(Ls1 > Ls0 + 0.2, `pinch in space zooms out further (10^${Ls0} -> 10^${Ls1})`);
  await pinch(30, 120); await pinch(30, 120);
  check(await L(page) < Ls1, 'pinch-out in space zooms back in');
  // HUD panels must not overlap at phone size.
  const overlap = await boxOverlaps(page, ['#search-bar', '#status', '#powers', '#readout', '#ruler']);
  check(overlap.length === 0, `HUD panels do not overlap on iPhone size${overlap.length ? ': ' + overlap.join(', ') : ''}`);
  await page.screenshot({path: path.join(out, 'iphone-space.png')});
  check(errors.length === 0, `no page errors on iPhone size${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await ctx.close();
}

async function iphoneSafari(url) {
  // WebKit with the iPhone descriptor: the page loads, the Rust sim runs, a tap casts.
  const browser = await webkit.launch();
  const dev = devices['iPhone 15 Pro'] || devices['iPhone 14 Pro'];
  const ctx = await browser.newContext({...dev});
  const page = await ctx.newPage();
  const errors = await ready(page, url);
  await page.evaluate(() => worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(10, 20, 1.6e7)}));
  await page.waitForTimeout(2500);
  await page.tap('#powers button[data-power="disaster"]');
  const vp = page.viewportSize();
  await page.touchscreen.tap(vp.width / 2, vp.height / 2);
  await page.waitForTimeout(500);
  const s = await page.evaluate(() => worldSim.plague.snapshot);
  check(s.disasters > 0 || s.dead > 0, 'WebKit (Safari engine) on an iPhone: a tap casts a disaster');
  await page.screenshot({path: path.join(out, 'iphone-safari.png')});
  check(errors.length === 0, `no page errors in WebKit${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await browser.close();
}

async function campaign(browser, url) {
  // Campaign mode (ADR 0045): pick a side, spend points, reach an ending, replay.
  const page = await browser.newPage({viewport: {width: 1280, height: 800}});
  const errors = await ready(page, url, {side: null, keepWelcome: true});
  check(await page.isVisible('#goals-picker') && await page.isHidden('#welcome'), 'the side picker opens on a fresh visit, without the free-play guide over it');
  await page.waitForTimeout(1500);
  await page.screenshot({path: path.join(out, 'goals-picker.png')});
  await page.click('#goals-picker [data-side="disorder"]');
  check(await page.isHidden('#goals-picker') && await page.isVisible('#goals'), 'picking Disorder shows the goals panel');
  check(await page.isHidden('#powers button[data-power="aid"]'), 'Disorder has no Aid button');
  check((await page.textContent('#powers button[data-power="outbreak"] .goals-cost')).trim() === '3 pts', 'Outbreak shows its point cost');
  await page.evaluate(() => worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(10, 45, 1.5e7)}));
  await page.waitForTimeout(2000);
  await page.click('#powers button[data-power="outbreak"]');
  await page.mouse.click(640, 400);
  await page.waitForTimeout(600);
  const g1 = await page.evaluate(() => worldSim.sim.goals());
  check(g1.points === 2 && (await page.evaluate(() => worldSim.plague.snapshot.infected)) > 0, `an outbreak costs 3 points (${g1.points} left)`);
  check(await page.isDisabled('#powers button[data-power="outbreak"]'), 'Outbreak greys out when points are short');
  await page.waitForTimeout(2500);
  await page.screenshot({path: path.join(out, 'goals-disorder.png')});
  await page.evaluate(() => { worldSim.sim.step(800); });
  await page.waitForSelector('#goals-end:not([hidden])', {timeout: 5000}).catch(() => {});
  const g2 = await page.evaluate(() => worldSim.sim.goals());
  check(g2.outcome !== 'playing' && await page.isVisible('#goals-end'), `the run ends and says how (${g2.outcome}: ${await page.textContent('#goals-end-title')})`);
  await page.waitForTimeout(800);
  await page.screenshot({path: path.join(out, 'goals-end.png')});
  await page.click('#goals-replay'); await page.waitForTimeout(300);
  await page.waitForFunction(() => globalThis.worldSim && worldSim.goals && worldSim.goals.side, null, {timeout: 60000});
  const g3 = await page.evaluate(() => worldSim.sim.goals());
  check(g3.side === 'disorder' && g3.points === 5 && g3.outcome === 'playing', 'Play again starts a fresh run on the same side');
  check(errors.length === 0, `no page errors in campaign mode${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await page.close();
  // Order on a phone: time runs without a cast and the HUD still fits.
  const ctx = await browser.newContext({viewport: {width: 402, height: 874}, deviceScaleFactor: 3, isMobile: true, hasTouch: true});
  const phone = await ctx.newPage();
  const perrors = await ready(phone, url, {side: 'order'});
  await phone.waitForTimeout(5000);
  const g4 = await phone.evaluate(() => worldSim.sim.goals());
  check(g4.side === 'order' && g4.daysPlayed > 3, `Order: the clock runs before any cast (day ${g4.daysPlayed})`);
  check(await phone.isHidden('#powers button[data-power="outbreak"]') && await phone.isVisible('#powers button[data-power="aid"]'), 'Order has only the Aid button');
  const ov = await boxOverlaps(phone, ['#search-bar', '#status', '#powers', '#readout', '#ruler', '#toast.show']);
  check(ov.length === 0, `the goals panel does not overlap the HUD or the zoom ruler on iPhone size${ov.length ? ': ' + ov.join(', ') : ''}`);
  await phone.screenshot({path: path.join(out, 'goals-order-iphone.png')});
  check(perrors.length === 0, `no page errors in Order on iPhone size${perrors.length ? ': ' + perrors.join(' | ') : ''}`);
  await ctx.close();
}

// Living streets (#221): residents walk Bay Ridge's real streets; the planet's outbreak and
// disasters show in the street; a tap on a resident opens their card.
const looks = page => page.evaluate(() => worldSim.streets.onScreen().reduce((m, p) => (m[p.look] = (m[p.look] || 0) + 1, m), {}));
// A drawn resident clear of every HUD panel, in CSS pixels.
const tappable = page => page.evaluate(() => {
  const r = q => document.querySelector(q)?.getBoundingClientRect();
  const top = Math.max(r('#status').bottom, r('#search-bar').bottom) + 12, bottom = Math.min(r('#streets-banner:not([hidden])')?.top ?? 1e9, r('#powers').top) - 12;
  const right = r('#ruler').left - 12;
  return worldSim.streets.onScreen().filter(p => p.y > top && p.y < bottom && p.x > 16 && p.x < right)
    .sort((a, b) => Math.abs(a.x - innerWidth / 2) - Math.abs(b.x - innerWidth / 2))[0] || null;
});
async function castAndReturn(page, power) {
  await page.evaluate(p => { worldSim.plague.arm(p); worldSim.plague.castAt(40.63, -74.02); }, power);
  // Let the after-cast pull-back (app.js onCast, 0.7 s timer) start, then come back down. Wait for the
  // camera to actually climb: under load the page's timer can fire after a fixed wait, and the late
  // flight then carried the camera away from the street.
  await page.waitForTimeout(1300);
  await page.waitForFunction(() => worldSim.viewer.camera.positionCartographic.height > 2000, null, {timeout: 15000}).catch(() => {});
  await page.evaluate(() => { const c = worldSim.viewer.camera; c.cancelFlight();
    c.setView({destination: Cesium.Cartesian3.fromDegrees(-74.0255, 40.6300, 300), orientation: {heading: 0, pitch: Cesium.Math.toRadians(-35), roll: 0}}); });
}
const worldSimActive = s => !!s && s.residents > 0;
async function livingStreets(browser, url) {
  const page = await browser.newPage({viewport: {width: 1280, height: 800}});
  const errors = await ready(page, url);
  await page.waitForFunction(() => worldSim.streets?.active, null, {timeout: 30000}).catch(() => {});
  check(await page.evaluate(() => worldSim.streets.active && worldSim.streets.area.id === 1), 'the start view over Bay Ridge loads its streets');
  check((await page.textContent('#streets-banner')) === 'Bay Ridge · 240 residents · tap one' && await page.isVisible('#streets-banner'), 'the banner names the place and invites a tap');
  check(/OpenStreetMap/.test(await page.textContent('#credits')), 'the map credits name OpenStreetMap contributors');
  await page.waitForTimeout(1500);
  const l0 = await looks(page);
  check((l0.well || 0) > 10 && !l0.sick && !l0.dead && !l0.fleeing, `healthy residents walk the streets (${JSON.stringify(l0)})`);
  const someone = await tappable(page);
  if (someone) await page.mouse.click(someone.x, someone.y);
  await page.waitForTimeout(300);
  check(await page.isVisible('#resident') && (await page.textContent('#resident-name')).includes(' ') && /Lives on/.test(await page.textContent('#resident-rows')), `a tap on a resident opens their card (${someone ? (await page.textContent('#resident-name')) : 'nobody tappable'})`);
  check(await page.isHidden('#streets-banner'), 'the card takes the banner\'s place');
  await page.screenshot({path: path.join(out, 'streets-desktop-card.png')});
  await page.click('#resident-close');
  check(await page.isHidden('#resident') && await page.isVisible('#streets-banner'), 'closing the card brings the banner back');
  // An outbreak in New York reaches Bay Ridge's streets.
  await castAndReturn(page, 'outbreak');
  await page.evaluate(() => { worldSim.sim.step(30); worldSim.plague.refresh(); });
  await page.waitForTimeout(1500);
  const s1 = await page.evaluate(() => worldSim.streets.snapshot());
  const l1 = await looks(page);
  check(s1.sick > 0 && (l1.sick || 0) > 0, `an outbreak in New York makes residents sick (${s1.sick} sick, ${s1.dead} dead; on screen ${JSON.stringify(l1)})`);
  await page.screenshot({path: path.join(out, 'streets-desktop-outbreak.png')});
  // A disaster: people run, and the street shows damage.
  await castAndReturn(page, 'disaster');
  await page.waitForTimeout(1500);
  const s2 = await page.evaluate(() => worldSim.streets.snapshot());
  const l2 = await looks(page);
  check(s2.disaster && s2.fleeing > 0 && (l2.fleeing || 0) > 0, `a disaster sends residents fleeing (${s2.fleeing}; on screen ${JSON.stringify(l2)})`);
  check(s2.damageCount > 0 && await page.evaluate(() => worldSim.viewer.entities.values.filter(e => e.show && e.ellipse && e.ellipse.semiMajorAxis?.getValue() < 200).length) === s2.damageCount, `the street shows its damage (${s2.damageCount} marks)`);
  await page.screenshot({path: path.join(out, 'streets-desktop-disaster.png')});
  // Play again: the street starts over with the world (no bodies, no damage, nobody fleeing).
  await page.evaluate(() => worldSim.plague.reset());
  await page.waitForTimeout(500);
  const s3 = await page.evaluate(() => worldSim.streets.snapshot());
  const marks3 = await page.evaluate(() => worldSim.viewer.entities.values.filter(e => e.show && e.ellipse && e.ellipse.semiMajorAxis?.getValue() < 200).length);
  check(worldSimActive(s3) && s3.dead === 0 && s3.sick === 0 && s3.fleeing === 0 && s3.damageCount === 0 && marks3 === 0, `a fresh world resets the street (${s3?.dead} dead, ${s3?.damageCount} marks, ${marks3} drawn)`);
  // Leaving: high above, the streets unload and the banner goes.
  await page.evaluate(() => worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(-74, 40.6, 2e6)}));
  await page.waitForTimeout(500);
  check(await page.evaluate(() => !worldSim.streets.active) && await page.isHidden('#streets-banner'), 'zooming out unloads the streets');
  check(errors.length === 0, `no page errors in living streets on desktop${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await page.close();

  // iPhone 16 Pro size in Order (goals panel showing): banner and card clear of the HUD.
  const ctx = await browser.newContext({viewport: {width: 402, height: 874}, deviceScaleFactor: 3, isMobile: true, hasTouch: true});
  const phone = await ctx.newPage();
  const perrors = await ready(phone, url, {side: 'order'});
  await phone.waitForFunction(() => worldSim.streets?.active, null, {timeout: 30000}).catch(() => {});
  await phone.waitForTimeout(2000);
  const hud = ['#search-bar', '#status', '#powers', '#readout', '#ruler'];
  let ov = await boxOverlaps(phone, [...hud, '#streets-banner']);
  check(await phone.isVisible('#streets-banner') && ov.length === 0, `the streets banner fits the iPhone HUD and goals panel${ov.length ? ': ' + ov.join(', ') : ''}`);
  await phone.screenshot({path: path.join(out, 'streets-iphone.png')});
  const p = await tappable(phone);
  if (p) await phone.touchscreen.tap(p.x, p.y);
  await phone.waitForTimeout(400);
  check(await phone.isVisible('#resident'), `a tap on a resident opens the card on iPhone (${p ? await phone.textContent('#resident-name') : 'nobody tappable'})`);
  await phone.evaluate(() => { const t = document.getElementById('toast'); t.textContent = 'The world strikes Singapore with an outbreak.'; t.classList.add('show'); });
  await phone.waitForTimeout(400);
  ov = await boxOverlaps(phone, [...hud, '#resident', '#toast.show']);
  check(ov.length === 0, `the resident card does not overlap the iPhone HUD${ov.length ? ': ' + ov.join(', ') : ''}`);
  await phone.screenshot({path: path.join(out, 'streets-iphone-card.png')});
  // Frame time with 240 residents (a coarse check: headless software rendering is far slower than a phone GPU).
  const fps = await phone.evaluate(() => new Promise(r => { let n = 0; const t0 = performance.now(); const f = () => { if (++n < 60) requestAnimationFrame(f); else r(1000 * n / (performance.now() - t0)); }; requestAnimationFrame(f); }));
  console.log(`     streets frame rate in headless software rendering: ${fps.toFixed(1)} fps`);
  check(perrors.length === 0, `no page errors in living streets on iPhone size${perrors.length ? ': ' + perrors.join(' | ') : ''}`);
  await ctx.close();
}

// One HUD (#228): four zones, one context slot, thumb-size controls, no overlap, on desktop and iPhone.
const HUD_ZONES = ['#search-bar', '#help', '#status', '#ruler', '#dock', '#hint', '#streets-banner', '#resident', '#next', '#toast.show', '#credits'];
// Every visible control is at least 44x44 CSS px (map credits are legal text links, left as they are).
const smallTargets = page => page.evaluate(() => [...document.querySelectorAll('button, input, select, [role=button]')]
  .filter(el => !el.closest('#credits') && !el.hidden && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none')
  .map(el => { const r = el.getBoundingClientRect(); return {id: el.id || el.dataset.power || el.dataset.side || el.className, w: Math.round(r.width), h: Math.round(r.height)}; })
  .filter(b => b.w < 44 || b.h < 44).map(b => `${b.id} ${b.w}x${b.h}`));
// Share of the screen the standing HUD covers (no card open).
const hudCover = page => page.evaluate(() => ['#search-bar', '#help', '#status', '#ruler', '#dock', '#credits'].map(q => document.querySelector(q)?.getBoundingClientRect())
  .filter(r => r && r.width).reduce((a, r) => a + r.width * r.height, 0) / (innerWidth * innerHeight));
const simState = page => page.evaluate(() => { const s = worldSim.sim.snapshot(); return JSON.stringify([s.day, s.eventCount, Array.from(s.data), worldSim.sim.goals()]); });
async function hudLayout(browser, url) {
  for (const [name, opts] of [['desktop', {viewport: {width: 1280, height: 800}}], ['iPhone', {viewport: {width: 402, height: 874}, deviceScaleFactor: 3, isMobile: true, hasTouch: true}]]) {
    const ctx = await browser.newContext(opts); const page = await ctx.newPage();
    // With real tiles at 3x pixel density, software rendering takes ~46 s to deliver one tap, past Playwright's 30 s default.
    const tap = sel => opts.hasTouch ? page.tap(sel, {timeout: 120000}) : page.click(sel, {timeout: 120000});
    const errors = await ready(page, url, {side: null, keepWelcome: true});
    let small = await smallTargets(page);
    check(small.length === 0, `${name}: side picker controls are thumb-size${small.length ? ': ' + small.join(', ') : ''}`);
    await tap('#goals-picker [data-side="disorder"]');
    await page.waitForFunction(() => /Outbreak/.test(document.querySelector('#next')?.textContent), null, {timeout: 8000}).catch(() => {});
    check(await page.isVisible('#dock #readout') && await page.isVisible('#dock #powers'), `${name}: the dock holds the scale and the powers`);
    const nextText = await page.textContent('#next');
    check(/Outbreak/.test(nextText), `${name}: the next-step line says what to do now ("${nextText}")`);
    check(await page.evaluate(() => ['#hint', '#resident', '#streets-banner', '#next'].filter(q => { const e = document.querySelector(q); return e && !e.hidden && e.getClientRects().length; }).length === 1), `${name}: exactly one thing fills the context slot`);
    let ov = await boxOverlaps(page, HUD_ZONES);
    check(ov.length === 0, `${name}: campaign HUD has no overlaps${ov.length ? ': ' + ov.join(', ') : ''}`);
    small = await smallTargets(page);
    check(small.length === 0, `${name}: every HUD control is at least 44x44${small.length ? ': ' + small.join(', ') : ''}`);
    if (opts.hasTouch) {
      const cover = await hudCover(page);
      check(cover <= 0.30, `iPhone: the HUD covers ${(cover * 100).toFixed(0)}% of the screen (at most 30%)`);
      const db = await page.evaluate(() => [document.querySelector('#dock').getBoundingClientRect().bottom, innerHeight]);
      check(db[1] - db[0] <= 40, `iPhone: the powers dock is at the bottom, in thumb reach (${Math.round(db[1] - db[0])} px from the edge)`);
      check(await page.evaluate(() => !document.querySelector('#status').classList.contains('open')) && await page.isHidden('#st-feed'), 'iPhone: the status card starts compact');
      await tap('#st-more');
      check(await page.evaluate(() => document.querySelector('#status').classList.contains('open')), 'iPhone: the chevron opens the status details');
      ov = await boxOverlaps(page, HUD_ZONES);
      check(ov.length === 0, `iPhone: the open status card overlaps nothing${ov.length ? ': ' + ov.join(', ') : ''}`);
      await tap('#st-more');
      await tap('#search-open');
      check(await page.isVisible('#search') && await page.evaluate(() => document.activeElement?.id === 'search'), 'iPhone: the search button opens a field');
      await page.evaluate(() => document.activeElement.blur()); await page.waitForTimeout(300);
    }
    // Visuals never change sim state: the HUD reads, it does not write (ADR 0008).
    await page.evaluate(() => worldSim.plague.setRate(0)); await page.waitForTimeout(300);
    const before = await simState(page);
    await page.evaluate(() => { for (let i = 0; i < 20; i++) worldSim.hud.update(); worldSim.hud.setOpen(true); worldSim.hud.setOpen(false); });
    check(await simState(page) === before, `${name}: HUD updates leave the simulation unchanged`);
    // Armed: the hint takes the slot.
    await tap('#powers button[data-power="outbreak"]');
    check(await page.isVisible('#hint') && await page.isHidden('#next'), `${name}: an armed power's hint replaces the next-step line`);
    ov = await boxOverlaps(page, HUD_ZONES);
    check(ov.length === 0, `${name}: armed HUD has no overlaps${ov.length ? ': ' + ov.join(', ') : ''}`);
    await page.screenshot({path: path.join(out, `hud-${name}-armed.png`)});
    await page.evaluate(() => { worldSim.plague.castAt(40.63, -74.02); });
    await page.evaluate(() => { const t = document.getElementById('toast'); t.textContent = 'Outbreak hits New York (Bay Ridge)'; t.classList.add('show'); clearTimeout(t._h); });
    await page.waitForTimeout(500);
    ov = await boxOverlaps(page, HUD_ZONES);
    check(ov.length === 0, `${name}: a toast sits clear of the slot and the HUD${ov.length ? ': ' + ov.join(', ') : ''}`);
    await page.screenshot({path: path.join(out, `hud-${name}-cast.png`)});
    // Space: powers say why they are off.
    await page.evaluate(() => { worldSim.viewer.camera.cancelFlight(); worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(-74, 40.6, 2.05e9)}); worldSim.enterSpace(); document.getElementById('toast').classList.remove('show'); });
    await page.waitForTimeout(600);
    check(/Zoom back to Earth/.test(await page.textContent('#next')) && await page.isVisible('#next'), `${name}: in space the slot says how to use powers again`);
    check(await page.evaluate(() => getComputedStyle(document.querySelector('#powers button[data-power="outbreak"]')).pointerEvents === 'none'), `${name}: powers are off in space`);
    check(await page.evaluate(() => !!document.querySelector('#ruler-thumb').dataset.name), `${name}: the zoom thumb names where you are (${await page.evaluate(() => document.querySelector('#ruler-thumb').dataset.name)})`);
    ov = await boxOverlaps(page, HUD_ZONES);
    check(ov.length === 0, `${name}: space HUD has no overlaps${ov.length ? ': ' + ov.join(', ') : ''}`);
    const lbls = await page.evaluate(() => getComputedStyle(document.getElementById('labels')).display !== 'none' && [...document.querySelectorAll('#labels .lbl')].filter(e => e.getBoundingClientRect().width > 0).length);
    check(lbls > 0, `${name}: space keeps its landmark labels (${lbls} shown)`);
    await page.screenshot({path: path.join(out, `hud-${name}-space.png`)});
    check(errors.length === 0, `${name}: no page errors with the new HUD${errors.length ? ': ' + errors.join(' | ') : ''}`);
    await ctx.close();
  }
}

// Micro scales (#227, ADR 0046): below the street into one person, their cells and the virus.
const settle = (page, want) => page.waitForFunction(w => { const m = worldSim.micro; const l = parseFloat(document.querySelector('#readout').dataset.l);
  return w === 'person' ? m.following && !m.easing && !m.active && !m.pending : m.active && Math.abs(l - w) < 0.08; }, want, {timeout: 30000}).then(() => true, () => false);
const readout = page => page.evaluate(() => [document.querySelector('#scale-ref').textContent, document.querySelector('#scale-sub').textContent]);
const mark = (page, name) => page.evaluate(n => [...document.querySelectorAll('.mark')].find(m => m.dataset.name === n)?.click(), name);
// Follow resident `id` (a sick or dead one) and dive to the cell.
async function followInto(page, id, L) {
  await page.evaluate(i => { const m = worldSim.micro; m.leavePerson(); worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(-74.0255, 40.6300, 300), orientation: {heading: 0, pitch: Cesium.Math.toRadians(-35), roll: 0}}); m.enterPerson(i); }, id);
  await page.waitForTimeout(300);
  await page.evaluate(l => worldSim.flyToL(l), L);
  return await settle(page, L) && await page.evaluate(i => worldSim.micro.person === i, id);
}
const residentWith = (page, health) => page.evaluate(h => { const s = worldSim.streets; const n = worldSim.sim.streets.view()[1]; for (let i = 0; i < n; i++) if (s.healthOf(i) === h) return i; return -1; }, health);
// Nearby residents in the Person view (#227 follow-up): the nearest as full 3D figures like the
// followed person, the next ring as simple ones, within the device's budget and range, their flat
// icons hidden; everyone further keeps a tinted Arcade icon (never the old flat white one).
async function crowdFigures(page, phone) {
  const c = await page.evaluate(() => {
    const s = worldSim.streets, f = worldSim.figure.crowd, cam = worldSim.viewer.camera.positionWC, p = new Cesium.Cartesian3(), me = worldSim.micro.person;
    const dist = id => (s.footOf(id, p), Cesium.Cartesian3.distance(cam, p));
    const drawn = new Set([...f.full, ...f.simple, me]);
    const icons = s.onScreen().filter(o => !drawn.has(o.id)).map(o => s.iconOf(o.id));
    // Each shown figure part's real colour, read back from Cesium: none may be left plain white.
    const ps = worldSim.viewer.scene.primitives; let white = 0;
    for (let i = 0; i < ps.length; i++) { const q = ps.get(i); if (!q._name || !q.show || q._name === 'shadow') continue; const at = q.getGeometryInstanceAttributes(q._name); if (!at || (at.color[0] === 255 && at.color[1] === 255 && at.color[2] === 255)) white++; }
    // Women and men: each figure's sex is the resident's (from the Rust card), and only women wear a dress.
    const sexes = worldSim.figure.sexes(), ids = Object.keys(sexes).map(Number);
    let skirts = 0; for (let i = 0; i < ps.length; i++) { const q = ps.get(i); if (q._name === 'skirt' && q.show) skirts++; }
    const women = ids.filter(id => sexes[id] === 'female').length + (worldSim.figure.shown && worldSim.figure.sex === 'female' ? 1 : 0);
    const sex = {women, men: ids.length - ids.filter(id => sexes[id] === 'female').length, skirts,
      match: ids.every(id => sexes[id] === worldSim.sim.streets.resident(id).sex) && (me < 0 || !worldSim.figure.shown || worldSim.figure.sex === worldSim.sim.streets.resident(me).sex)};
    // Neighbours (within 4 m) who are both well wear different shirts.
    const who = [...f.full, ...f.simple, ...(me >= 0 ? [me] : [])].filter(id => s.lookOf(id) === 'well').map(id => { const q = new Cesium.Cartesian3(); s.footOf(id, q); return {id, q}; });
    let pairs = 0, clash = 0;
    for (let i = 0; i < who.length; i++) for (let j = 0; j < i; j++) if (Cesium.Cartesian3.distance(who[i].q, who[j].q) < 4) { pairs++; if (s.shirtOf(who[i].id) === s.shirtOf(who[j].id)) clash++; }
    const shirts = new Set(who.map(w => s.shirtOf(w.id))).size;
    return {full: f.full.map(dist), simple: f.simple.map(dist), pooled: f.pooled, ms: f.ms, budget: s.budget, uncoloured: white, sex, neighbours: {pairs, clash, shirts, n: who.length},
      hidden: [...f.full, ...f.simple].every(id => s.iconOf(id).rgba[3] === 0),
      icons: icons.length, white: icons.filter(i => i.rgba && i.rgba[3] > 0 && i.rgba[0] > 0.95 && i.rgba[1] > 0.95 && i.rgba[2] > 0.95 && i.look !== 'well').length,
      invisible: icons.filter(i => !i.rgba || i.rgba[3] === 0).length};
  });
  const want = phone ? {full: 8, simple: 16} : {full: 16, simple: 32}, fmt = a => a.map(d => d.toFixed(0)).join(',');
  console.log(`     crowd: full [${fmt(c.full)}] m, simple [${fmt(c.simple)}] m, pooled ${JSON.stringify(c.pooled)}, ${c.icons} icons, figure frame ${c.ms.toFixed(2)} ms`);
  let ok = true;
  const t = (cond, msg) => { check(cond, `${phone ? 'iPhone: ' : ''}${msg}`); ok = ok && cond; };
  t(c.full.length >= 1, `the residents nearest the person are full 3D figures (${c.full.length} full, ${c.simple.length} simple)`);
  t(c.budget.full === want.full && c.budget.simple === want.simple && c.full.length <= want.full && c.simple.length <= want.simple && c.pooled.full <= want.full && c.pooled.simple <= want.simple,
    `the crowd keeps to the ${phone ? 'phone' : 'desktop'} budget (${c.full.length}/${c.budget.full} full, ${c.simple.length}/${c.budget.simple} simple)`);
  t(c.full.every(d => d < 45 / 0.85) && c.simple.every(d => d < 140 / 0.85) && Math.max(0, ...c.full) <= Math.min(Infinity, ...c.simple) + 8,
    'full figures stand nearest, simple ones further out, nobody past the range');
  t(c.hidden, 'a resident drawn as a figure has no flat icon over them');
  t(c.uncoloured === 0, `every figure on screen wears its colours, none plain white (${c.uncoloured} white parts)`);
  t(c.invisible === 0 && c.white === 0, `everyone further keeps a tinted icon, none flat white (${c.icons} icons)`);
  t(c.sex.match && c.sex.women > 0 && c.sex.men > 0 && c.sex.skirts === c.sex.women,
    `women and men look different: ${c.sex.women} women in dresses with long hair, ${c.sex.men} men in trousers, each as their card says`);
  t(c.neighbours.clash === 0 && (c.neighbours.n < 6 || c.neighbours.shirts >= 4),
    `residents next to each other wear different shirts (${c.neighbours.pairs} neighbour pairs, ${c.neighbours.clash} matching; ${c.neighbours.shirts} colours on ${c.neighbours.n} figures)`);
  t(c.ms < (phone ? 12 : 8), `the figures cost little per frame (${c.ms.toFixed(2)} ms in software rendering)`);
  return ok;
}
// Lag guards (perf-glitch): measured by counts, not frame times (the CI machine renders with software GL).
//  - in space Cesium draws nothing (its canvas is hidden; it used to redraw the globe and tiles under it),
//  - in the Person view the page's own code (streets, figures, HUD) does not allocate wildly per frame (printed),
//  - a still HUD writes nothing to the DOM, and the flat icon stays until a figure is really drawn.
async function perfBudget(browser, url) {
  for (const [name, opts] of [['iPhone', {viewport: {width: 402, height: 874}, deviceScaleFactor: 3, isMobile: true, hasTouch: true}], ['desktop', {viewport: {width: 1280, height: 800}}]]) {
    const ctx = await browser.newContext(opts), page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    const errors = await ready(page, url);
    await page.waitForFunction(() => worldSim.streets?.active && worldSim.micro, null, {timeout: 30000}).catch(() => {});
    await page.evaluate(() => { window.__renders = 0; worldSim.viewer.scene.postRender.addEventListener(() => window.__renders++); });
    const renders = async ms => { const r0 = await page.evaluate(() => window.__renders); await page.waitForTimeout(ms); return (await page.evaluate(() => window.__renders)) - r0; };
    check(await renders(2500) > 0, `${name}: Cesium draws on Earth`);
    await page.evaluate(() => worldSim.flyToL(10, true));
    await page.waitForTimeout(1500);
    check(await page.evaluate(() => worldSim.space.active && !worldSim.viewer.useDefaultRenderLoop), `${name}: space stops Cesium's render loop`);
    check(await renders(3000) === 0, `${name}: Cesium draws nothing while the space view covers it`);
    await page.evaluate(() => worldSim.exitSpace());
    check(await page.evaluate(() => worldSim.viewer.useDefaultRenderLoop), `${name}: leaving space restarts Cesium`);
    // Person view: bytes the page's own code allocates per frame (sampling heap profiler), DOM writes of a still HUD.
    await page.evaluate(() => { worldSim.micro.leavePerson(); worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(-74.0255, 40.6300, 300), orientation: {heading: 0, pitch: Cesium.Math.toRadians(-35), roll: 0}}); worldSim.micro.enterPerson(0); });
    await page.waitForTimeout(3000);
    await page.evaluate(() => { window.__frames = 0; const f = () => { window.__frames++; requestAnimationFrame(f); }; requestAnimationFrame(f); window.__mut = 0; window.__mo = new MutationObserver(r => { window.__mut += r.filter(m => m.target.id === 'next').length; }); __mo.observe(document.getElementById('next'), {attributes: true}); });
    await cdp.send('HeapProfiler.enable');
    await cdp.send('HeapProfiler.startSampling', {samplingInterval: 128, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true});
    await page.waitForTimeout(4000);
    const prof = (await cdp.send('HeapProfiler.stopSampling')).profile;
    const [frames, nextWrites] = await page.evaluate(() => [window.__frames, window.__mut]);
    let bytes = 0; const own = {};
    (function walk(n) { const u = n.callFrame.url; if (n.selfSize && /\/prototype\/(streets|person-figure|hud|app|micro-rules|streets-rules|view-math|hud-rules)\.js/.test(u)) { bytes += n.selfSize; const k = `${n.callFrame.functionName || '(anon)'}@${u.split('/').pop()}:${n.callFrame.lineNumber}`; own[k] = (own[k] || 0) + n.selfSize; } n.children.forEach(walk); })(prof.head);
    const perFrame = bytes / Math.max(1, frames);
    console.log(`     person view: ${frames} frames, page code allocated ${(perFrame / 1024).toFixed(2)} KB/frame; top ${Object.entries(own).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ${(v / 1024).toFixed(0)}K`).join(', ')}`);
    check(perFrame < 256 * 1024, `${name}: the Person view's own code allocates under 256 KB per frame (${(perFrame / 1024).toFixed(2)} KB; a runaway, not a budget: the sampler is coarse on a loaded machine)`);
    check(nextWrites === 0, `${name}: a still HUD does not rewrite the next-step hint (${nextWrites} writes in 4 s)`);
    check(errors.length === 0, `${name}: no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
    await ctx.close();
  }
}

async function microScales(browser, url) {
  const page = await browser.newPage({viewport: {width: 1280, height: 800}});
  const errors = await ready(page, url);
  await page.waitForFunction(() => worldSim.streets?.active && worldSim.micro, null, {timeout: 30000}).catch(() => {});
  const names = await page.$$eval('.mark.key', ms => ms.map(m => m.dataset.name));
  check(['Person', 'Cell', 'Virus'].every(n => names.includes(n)) && !(await page.$('.mark.off')), `the ruler names Person, Cell and Virus (${names.join(', ')})`);
  // Person: the camera follows one resident, and their card shows.
  await mark(page, 'Person');
  check(await settle(page, 'person'), 'the Person stop follows a resident');
  let [ref, sub] = await readout(page);
  check(ref === 'Person' && /^\d+(\.\d)? m across$/.test(sub) && await page.isVisible('#resident') && await page.isVisible('#resident-zoom'), `the readout says Person in metres and the card shows (${ref}, ${sub}, ${await page.textContent('#resident-name')})`);
  const who = await page.evaluate(() => worldSim.micro.person);
  const p0 = await page.evaluate(() => { const p = new Cesium.Cartesian3(); worldSim.streets.footOf(worldSim.micro.person, p); return [p.x, p.y, p.z]; });
  await page.waitForTimeout(2500);
  const kept = await page.evaluate(([x, y, z]) => { const v = worldSim.viewer, p = new Cesium.Cartesian3(); worldSim.streets.footOf(worldSim.micro.person, p);
    const w = Cesium.SceneTransforms.worldToWindowCoordinates(v.scene, p, new Cesium.Cartesian2()); return {moved: Cesium.Cartesian3.distance(p, new Cesium.Cartesian3(x, y, z)), x: w?.x, y: w?.y, W: v.scene.canvas.clientWidth, H: v.scene.canvas.clientHeight, dock: document.getElementById('dock').getBoundingClientRect().top}; }, p0);
  check(await page.evaluate(() => worldSim.micro.person) === who && Math.abs(kept.x - kept.W / 2) < 30 && kept.y > kept.H / 2 && kept.y < kept.dock - 4, `the camera stays on them as they walk, feet just above the dock (moved ${kept.moved.toFixed(1)} m, at ${kept.x?.toFixed(0)},${kept.y?.toFixed(0)})`);
  const fig = await page.evaluate(() => ({shown: worldSim.figure.shown, pose: worldSim.figure.pose}));
  check(fig.shown && fig.pose.speed >= 0, `the person is a 3D figure, walking (${fig.pose.speed.toFixed(2)} m/s)`);
  check(await crowdFigures(page, false), 'nearby residents are 3D figures too, within the desktop budget');
  let ovp = await boxOverlaps(page, ['#search-bar', '#status', '#powers', '#readout', '#ruler', '#resident', '#credits']);
  check(ovp.length === 0, `person mode HUD has no overlaps on desktop${ovp.length ? ': ' + ovp.join(', ') : ''}`);
  await page.screenshot({path: path.join(out, 'micro-desktop-person.png')});
  // Cell: a three.js view at real size; a healthy person has a few virions drifting by.
  await mark(page, 'Cell');
  check(await settle(page, -4.2), 'the Cell stop dives into the micro view');
  [ref, sub] = await readout(page);
  const well = await page.evaluate(() => ({snap: worldSim.micro.snapshot(), shown: worldSim.micro.virionsOnScreen().length, cesium: worldSim.viewer.useDefaultRenderLoop, micro: document.body.classList.contains('micro')}));
  check(ref === 'Cell' && /µm across$/.test(sub), `the readout says Cell in micrometres (${ref}, ${sub})`);
  check(well.micro && !well.cesium, 'the micro view shows and Cesium idles under it');
  check(well.snap.health === 0 && well.snap.live >= 4 && well.snap.live <= 8 && well.shown >= well.snap.live - 1, `a healthy person: a few virions (${well.snap.live} live, ${well.shown} on screen)`);
  check(/healthy cell/.test(await page.textContent('#resident-note')), `the card says what the cell shows (${await page.textContent('#resident-note')})`);
  await page.waitForTimeout(500);
  await page.screenshot({path: path.join(out, 'micro-desktop-cell-healthy.png')});
  // Virus: one virion, real size.
  await mark(page, 'Virus');
  check(await settle(page, -6.6), 'the Virus stop zooms to one virion');
  [ref, sub] = await readout(page);
  check(ref === 'Virus' && /nm across$/.test(sub), `the readout says Virus in nanometres (${ref}, ${sub})`);
  await page.waitForTimeout(800);
  await page.screenshot({path: path.join(out, 'micro-desktop-virus.png')});
  // Visuals never change the sim: the hash is the same whatever the camera does.
  const h = await page.evaluate(async () => { const a = worldSim.sim.micro.hash(); worldSim.micro.state.targetL = -5; await new Promise(r => setTimeout(r, 400)); return [a, worldSim.sim.micro.hash()].map(String); });
  check(h[0] !== '0', `the micro sim hashes its state (${h[0]})`);
  // The Person stop from inside the micro view comes back out to the person (Codex P2, PR #229).
  await mark(page, 'Person');
  check(await settle(page, 'person') && await page.evaluate(() => !document.body.classList.contains('micro') && worldSim.viewer.useDefaultRenderLoop), 'the Person stop leaves the micro view for the person');
  // An outbreak in New York: a sick person's cell has many virions, some binding.
  await page.evaluate(() => { worldSim.sim.castOutbreak(40.63, -74.02); worldSim.sim.step(30); worldSim.plague.refresh(); });
  await page.waitForTimeout(1200);
  const sickId = await residentWith(page, 1);
  check(sickId >= 0 && await followInto(page, sickId, -4.2), `following a sick resident into the cell (${sickId})`);
  await page.waitForTimeout(2500);
  const sick = await page.evaluate(() => ({snap: worldSim.micro.snapshot(), shown: worldSim.micro.virionsOnScreen()}));
  check(sick.snap.health === 1 && sick.snap.live >= 20 && sick.snap.bound > 0 && sick.shown.length >= 16, `a sick person: many virions, binding (${sick.snap.live} live, ${sick.snap.bound} bound, ${sick.shown.length} on screen)`);
  await page.screenshot({path: path.join(out, 'micro-desktop-cell-sick.png')});
  // Aid reaches the city: antibodies swarm and neutralise virions.
  await page.evaluate(() => { worldSim.sim.aid(40.63, -74.02); worldSim.sim.step(2); worldSim.plague.refresh(); });
  // Software rendering runs at a few fps, so wait for the swarm rather than a fixed time.
  await page.waitForFunction(() => { const s = worldSim.micro.snapshot(); return s.antibodyCount > 6 && s.neutralisedTotal > 0; }, null, {timeout: 20000}).catch(() => {});
  const aid = await page.evaluate(() => worldSim.micro.snapshot());
  check(aid.aidDays > 0 && aid.antibodyCount > 6 && aid.neutralisedTotal > 0, `Aid: antibodies swarm and neutralise (${aid.antibodyCount} antibodies, ${aid.neutralisedTotal} neutralised, ${aid.live} left)`);
  check(/^Aid:/.test(await page.textContent('#resident-note')), `the card counts the antibodies (${await page.textContent('#resident-note')})`);
  await page.screenshot({path: path.join(out, 'micro-desktop-cell-aid.png')});
  // Dead: grey and still.
  await page.evaluate(() => { worldSim.sim.castOutbreak(40.63, -74.02); worldSim.sim.step(40); worldSim.plague.refresh(); });
  await page.waitForTimeout(1200);
  const deadId = await residentWith(page, 2);
  check(deadId >= 0 && await followInto(page, deadId, -4.2), `following a dead resident into the cell (${deadId})`);
  const d1 = await page.evaluate(async () => { const a = worldSim.micro.snapshot().virions.map(v => [v.x, v.y, v.z]); await new Promise(r => setTimeout(r, 1000)); const s = worldSim.micro.snapshot(); return {s, moved: Math.max(0, ...s.virions.map((v, i) => a[i] ? Math.hypot(v.x - a[i][0], v.y - a[i][1], v.z - a[i][2]) : 0))}; });
  check(d1.s.health === 2 && d1.moved === 0 && /died/.test(await page.textContent('#resident-note')), `a dead person: grey and still (moved ${d1.moved}, ${await page.textContent('#resident-note')})`);
  await page.screenshot({path: path.join(out, 'micro-desktop-cell-dead.png')});
  // Back up: zooming out past the top returns to the person, then to the street.
  await mark(page, 'Street');
  await page.waitForFunction(() => !worldSim.micro.active && !worldSim.micro.following, null, {timeout: 15000}).catch(() => {});
  check(await page.evaluate(() => !worldSim.micro.active && !worldSim.micro.following && worldSim.viewer.useDefaultRenderLoop && !document.body.classList.contains('micro')), 'the Street stop leaves the person and the micro view');
  check(errors.length === 0, `no page errors in micro scales on desktop${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await page.close();

  // iPhone 16 Pro: touch pinch from the person into the cell, the HUD clear of each other.
  const ctx = await browser.newContext({viewport: {width: 402, height: 874}, deviceScaleFactor: 3, isMobile: true, hasTouch: true});
  const phone = await ctx.newPage();
  const perrors = await ready(phone, url);
  await phone.waitForFunction(() => worldSim.streets?.active && worldSim.micro, null, {timeout: 30000}).catch(() => {});
  await phone.waitForTimeout(1500);
  await mark(phone, 'Person');
  check(await settle(phone, 'person'), 'iPhone: the Person stop follows a resident');
  const hud = ['#search-bar', '#status', '#powers', '#readout', '#ruler', '#resident'];
  // The ruler's stop names sit left of the ruler: none may run under the card.
  const under = await phone.evaluate(() => { const c = document.querySelector('#resident').getBoundingClientRect(); return [...document.querySelectorAll('.mark.key')].filter(m => { const r = m.getBoundingClientRect(); return r.top > c.top - 8 && r.top < c.bottom + 8; }).map(m => m.dataset.name); });
  check(under.length === 0, `iPhone: no ruler stop name under the card${under.length ? ': ' + under.join(', ') : ''}`);
  // Their whole body, feet to head, shows between the status panel and the card.
  const body = await phone.evaluate(() => { const v = worldSim.viewer, f = new Cesium.Cartesian3(); worldSim.streets.footOf(worldSim.micro.person, f);
    const up = Cesium.Cartesian3.multiplyByScalar(Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(f, new Cesium.Cartesian3()), 1.7, new Cesium.Cartesian3());
    const head = Cesium.Cartesian3.add(f, up, new Cesium.Cartesian3()), sc = p => Cesium.SceneTransforms.worldToWindowCoordinates(v.scene, p, new Cesium.Cartesian2())?.y;
    return {foot: sc(f), head: sc(head), top: document.querySelector('#status').getBoundingClientRect().bottom, card: document.querySelector('#resident').getBoundingClientRect().top}; });
  check(body.head > body.top && body.foot < body.card && body.foot - body.head > 120, `iPhone: the whole person shows between the status panel and the card (head ${body.head?.toFixed(0)}, feet ${body.foot?.toFixed(0)}, clear ${body.top.toFixed(0)}-${body.card.toFixed(0)})`);
  await crowdFigures(phone, true);
  let ov = await boxOverlaps(phone, hud);
  check(ov.length === 0, `iPhone: person mode HUD has no overlaps${ov.length ? ': ' + ov.join(', ') : ''}`);
  await phone.screenshot({path: path.join(out, 'micro-iphone-person.png')});
  // Pinch out (fingers apart) on the Earth at the person's closest range dives into the micro view.
  await phone.evaluate(() => { const v = worldSim.viewer.camera; v.zoomIn(Cesium.Cartesian3.magnitude(v.position) - 2.0); });
  const cdp = await ctx.newCDPSession(phone);
  const pinchOut = async () => {
    const t = (type, d) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: type === 'touchEnd' ? [] : [{x: 201 - d, y: 437, id: 1}, {x: 201 + d, y: 437, id: 2}]});
    await t('touchStart', 40); for (let d = 44; d <= 140; d += 8) await t('touchMove', d); await t('touchEnd', 0);
  };
  await pinchOut();
  check(await phone.waitForFunction(() => worldSim.micro.active, null, {timeout: 8000}).then(() => true, () => false), 'iPhone: pinching out on the person dives into the micro view');
  // Keep pinching in the micro view down to the cell.
  for (let i = 0; i < 12 && await phone.evaluate(() => parseFloat(document.querySelector('#readout').dataset.l) > -4.0); i++) { await pinchOut(); await phone.waitForTimeout(150); }
  await phone.waitForTimeout(1200);
  const [pref, psub] = await readout(phone);
  check(await phone.evaluate(() => parseFloat(document.querySelector('#readout').dataset.l) <= -3.8) && /µm|nm/.test(psub), `iPhone: pinch reaches the cell (${pref}, ${psub})`);
  ov = await boxOverlaps(phone, hud);
  check(ov.length === 0, `iPhone: micro view HUD has no overlaps${ov.length ? ': ' + ov.join(', ') : ''}`);
  await phone.screenshot({path: path.join(out, 'micro-iphone-cell.png')});
  await mark(phone, 'Virus');
  check(await settle(phone, -6.6), 'iPhone: the Virus stop');
  ov = await boxOverlaps(phone, hud);
  check(ov.length === 0, `iPhone: virus view HUD has no overlaps${ov.length ? ': ' + ov.join(', ') : ''}`);
  await phone.screenshot({path: path.join(out, 'micro-iphone-virus.png')});
  const fps = await phone.evaluate(() => new Promise(r => { let n = 0; const t0 = performance.now(); const f = () => { if (++n < 60) requestAnimationFrame(f); else r(1000 * n / (performance.now() - t0)); }; requestAnimationFrame(f); }));
  console.log(`     micro view frame rate in headless software rendering: ${fps.toFixed(1)} fps`);
  check(perrors.length === 0, `no page errors in micro scales on iPhone size${perrors.length ? ': ' + perrors.join(' | ') : ''}`);
  await ctx.close();
}

// The micro view anywhere (ADR 0048): over a city without street data, or open sea, the Person stop meets a plausible
// resident of the nearest modelled city, and Cell and Virus follow, for every pathogen. No stop is a dead end.
const PATHOGENS = [['virus', 0], ['bacterium', 1], ['fungus', 2], ['prion', 3]];
const overParis = page => page.evaluate(() => { worldSim.micro.leavePerson(); worldSim.viewer.camera.cancelFlight(); worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(2.35, 48.85, 9000), orientation: {heading: 0, pitch: Cesium.Math.toRadians(-60), roll: 0}}); });
const virtualAt = (page, w) => page.waitForFunction(l => { const m = worldSim.micro; return m.active && m.host && Math.abs(parseFloat(document.querySelector('#readout').dataset.l) - l) < 0.1; }, w, {timeout: 30000}).then(() => true, () => false);
async function microEverywhere(browser, url) {
  for (const phone of [false, true]) {
    const tag = phone ? 'iPhone' : 'desktop';
    const ctx = await browser.newContext(phone ? {viewport: {width: 402, height: 874}, deviceScaleFactor: 2, isMobile: true, hasTouch: true} : {viewport: {width: 1280, height: 800}});
    const page = await ctx.newPage();
    const errors = await ready(page, url);
    await page.waitForFunction(() => worldSim.streets && worldSim.micro, null, {timeout: 30000}).catch(() => {});
    await overParis(page);
    await page.waitForTimeout(1500);
    check(await page.evaluate(() => !worldSim.streets.active), `${tag}: over Paris at 9 km no living street is loaded`);
    // Person: a made-up resident of the nearest city, drawn as a figure; the card names them and the city.
    await mark(page, 'Person');
    check(await virtualAt(page, 0.3), `${tag}: the Person stop works without a street`);
    let host = await page.evaluate(() => ({...worldSim.micro.host, paris: worldSim.sim.nearestPlace(48.85, 2.35), active: worldSim.micro.active, body: [...document.body.classList]}));
    check(host.city === host.paris, `${tag}: the host lives in the nearest real place (${host.name})`);
    const card = await page.evaluate(() => ({vis: !document.getElementById('host-card').hidden && document.getElementById('host-card').getClientRects().length > 0, name: document.getElementById('host-name').textContent, meta: document.getElementById('host-meta').textContent}));
    check(card.vis && /Paris/.test(card.name) && /Virus/.test(card.meta), `${tag}: the card names the person and the pathogen (${card.name}; ${card.meta})`);
    const hudBoxes = ['#search-bar', '#status', '#powers', '#readout', '#ruler', '#host-card'];
    let ov = await boxOverlaps(page, hudBoxes);
    check(ov.length === 0, `${tag}: Person stop HUD has no overlaps${ov.length ? ': ' + ov.join(', ') : ''}`);
    await page.waitForTimeout(600);
    await page.screenshot({path: path.join(out, `micro-everywhere-${tag}-person.png`)});
    // Cell and Virus follow from that resident.
    await mark(page, 'Cell');
    check(await virtualAt(page, -4.2), `${tag}: the Cell stop works without a street`);
    const cell = await page.evaluate(() => ({snap: worldSim.micro.snapshot(), shown: worldSim.micro.virionsOnScreen().length, note: document.getElementById('host-note').textContent}));
    check(cell.snap.live >= 3 && cell.shown >= cell.snap.live - 2 && cell.note.length > 5, `${tag}: the cell shows the host's virions (${cell.snap.live} live, ${cell.shown} on screen, "${cell.note}")`);
    await page.waitForTimeout(500);
    await page.screenshot({path: path.join(out, `micro-everywhere-${tag}-cell.png`)});
    await mark(page, 'Virus');
    check(await virtualAt(page, -6.6), `${tag}: the Virus stop works without a street`);
    await page.waitForTimeout(600);
    await page.screenshot({path: path.join(out, `micro-everywhere-${tag}-virus.png`)});
    // Open sea: the nearest city is far away but the stops still work (and the same ruler stop is never a dead end).
    await page.evaluate(() => { worldSim.micro.leavePerson(); worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(-30, 20, 500000), orientation: {heading: 0, pitch: Cesium.Math.toRadians(-89), roll: 0}}); });
    await page.waitForTimeout(800);
    for (const [stop, want] of [['Person', 0.3], ['Cell', -4.2], ['Virus', -6.6]]) {
      await mark(page, stop);
      check(await virtualAt(page, want), `${tag}: over open ocean the ${stop} stop works (${await page.evaluate(() => worldSim.micro.host?.name)})`);
    }
    // Back out: the Street stop leaves the micro view for the ordinary Earth.
    await mark(page, 'Street');
    await page.waitForFunction(() => !worldSim.micro.active, null, {timeout: 15000}).catch(() => {});
    check(await page.evaluate(() => !worldSim.micro.active && worldSim.viewer.useDefaultRenderLoop && !document.body.classList.contains('micro') && document.getElementById('host-card').hidden), `${tag}: the Street stop leaves the micro view and the host card`);
    // Hosts follow the city's own numbers; the pick is Rust's.
    await page.evaluate(() => { worldSim.sim.castOutbreak(48.85, 2.35); worldSim.sim.step(45); worldSim.plague.refresh(); });
    const hosts = await page.evaluate(() => { const c = worldSim.plague.snapshot.place(worldSim.sim.nearestPlace(48.85, 2.35)), ppm = Math.round(c.infected / c.population * 1e6); return {ppm, picks: Array.from({length: 24}, (_, k) => worldSim.sim.micro.pick(4000 + k, ppm, 0).health)}; });
    check(hosts.picks.includes(1) && hosts.picks.includes(0), `${tag}: hosts in a city at ${hosts.ppm} ppm are a mix of sick and well (${hosts.picks.join('')})`);
    // Every pathogen in the cell view: its own look, a deepest stop named for it, never inside the particle.
    for (const [name, code] of PATHOGENS) {
      await page.evaluate(() => { worldSim.micro.leavePerson(); worldSim.plague.reset(); });
      await page.evaluate(c => { worldSim.sim.castOutbreak(48.85, 2.35, c); worldSim.sim.step(40); worldSim.plague.refresh(); }, code);
      await overParis(page); await page.waitForTimeout(800);
      await mark(page, 'Person');
      check(await virtualAt(page, 0.3), `${tag}: ${name}: the Person stop meets a host`);
      const st = await page.evaluate(() => { worldSim.micro.host.health = 1; return {pathogen: worldSim.micro.state.pathogen, snap: worldSim.micro.snapshot(), host: {...worldSim.micro.host}, city: worldSim.plague.snapshot.place(worldSim.sim.nearestPlace(48.85, 2.35))}; }); // a sick host shows the pathogen best
      check(st.pathogen === name && st.snap.pathogen === name && st.host.city === st.city.id, `${tag}: ${name}: the host carries the city's pathogen (${st.pathogen}; host in city ${st.host.city}, city ${st.city.infected} sick ${st.city.pathogen})`);
      const want = name[0].toUpperCase() + name.slice(1);
      const label = await page.evaluate(() => [...document.querySelectorAll('.mark.key')].map(m => m.dataset.name));
      check(label.includes(want) && (name === 'virus' || !label.includes('Virus')), `${tag}: ${name}: the deepest ruler stop is named ${want} (${label.slice(0, 3).join(', ')})`);
      await page.evaluate(() => { worldSim.micro.state.targetL = -4.2; });
      await page.waitForFunction(() => Math.abs(worldSim.micro.state.L + 4.2) < 0.1, null, {timeout: 30000}).catch(() => {});
      await page.waitForTimeout(2500);
      const wide = await page.evaluate(() => ({snap: worldSim.micro.snapshot(), shown: worldSim.micro.virionsOnScreen().length}));
      check(wide.snap.pathogen === name && wide.snap.live >= 3 && wide.shown >= 2, `${tag}: ${name}: ${wide.snap.live} particles at cell scale, ${wide.shown} on screen`);
      await page.screenshot({path: path.join(out, `micro-everywhere-${tag}-${name}-cell.png`)});
      await mark(page, want);
      await page.waitForFunction(() => { const m = worldSim.micro.state; return Math.abs(m.L - m.targetL) < 0.05; }, null, {timeout: 30000}).catch(() => {});
      await page.waitForTimeout(1500);
      const deep = await page.evaluate(() => ({L: worldSim.micro.state.L, target: worldSim.micro.state.targetL, minL: worldSim.micro.state.minL, snap: worldSim.micro.snapshot()}));
      check(deep.L >= deep.minL - 0.02 && deep.target >= deep.minL - 1e-9 && deep.L < deep.minL + 0.7, `${tag}: ${name}: the ${want} stop reaches L ${deep.L.toFixed(2)} (floor ${deep.minL.toFixed(2)})`);
      await page.screenshot({path: path.join(out, `micro-everywhere-${tag}-${name}-deep.png`)});
    }
    // The picker in the Outbreak hint (look B): four chunky buttons, one per pathogen, nothing overlapping.
    await page.evaluate(() => { worldSim.micro.leavePerson(); worldSim.plague.reset(); worldSim.viewer.camera.cancelFlight(); worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(2.35, 48.85, 3.0e6), orientation: {heading: 0, pitch: -Math.PI / 2, roll: 0}}); worldSim.plague.arm('outbreak'); });
    await page.waitForTimeout(500);
    const pk = await page.evaluate(() => ({n: document.querySelectorAll('#pathogens button').length, vis: !document.getElementById('pathogens').hidden && document.getElementById('pathogens').getClientRects().length > 0,
      checked: [...document.querySelectorAll('#pathogens button[aria-checked="true"]')].map(b => b.dataset.pathogen), text: document.getElementById('hint-text').textContent}));
    check(pk.n === 4 && pk.vis && pk.checked.join() === 'virus', `${tag}: arming Outbreak shows the pathogen picker with the virus chosen (${pk.n} buttons, ${pk.checked})`);
    await page.click('#pathogens button[data-pathogen="fungus"]');
    const pk2 = await page.evaluate(() => ({checked: [...document.querySelectorAll('#pathogens button[aria-checked="true"]')].map(b => b.dataset.pathogen), text: document.getElementById('hint-text').textContent, taps: [...document.querySelectorAll('#pathogens button')].map(b => Math.round(Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height)))}));
    check(pk2.checked.join() === 'fungus' && /fungus/i.test(pk2.text), `${tag}: choosing Fungus updates the hint (${pk2.text})`);
    check(pk2.taps.every(t => t >= 40), `${tag}: the picker buttons are big enough to tap (${pk2.taps.join(', ')} px)`);
    ov = await boxOverlaps(page, ['#search-bar', '#status', '#powers', '#readout', '#ruler', '#hint']);
    check(ov.length === 0, `${tag}: the picker leaves the HUD clear${ov.length ? ': ' + ov.join(', ') : ''}`);
    await page.screenshot({path: path.join(out, `micro-everywhere-${tag}-picker.png`)});
    await page.evaluate(() => worldSim.plague.castAt(48.85, 2.35));
    const cast = await page.evaluate(() => worldSim.plague.snapshot.place(worldSim.sim.nearestPlace(48.85, 2.35)));
    check(cast.infected > 0 && cast.pathogen === 'fungus', `${tag}: the cast spreads the chosen pathogen (${cast.pathogen}, ${cast.infected} sick)`);
    // A campaign always casts the virus its balance is tuned for: no picker.
    await page.evaluate(() => { worldSim.plague.reset(); worldSim.sim.campaignStart('disorder'); worldSim.plague.arm('outbreak'); });
    check(await page.evaluate(() => document.getElementById('pathogens').hidden), `${tag}: no pathogen picker during a campaign`);
    await page.evaluate(() => { worldSim.plague.arm(null); worldSim.sim.campaignEnd(); });
    check(errors.length === 0, `no page errors in the micro view anywhere on ${tag}${errors.length ? ': ' + errors.join(' | ') : ''}`);
    await ctx.close();
  }
}

// A slow device (#227): at about 1 frame a second the fly-in to a person still takes seconds, not
// minutes. Easing used the frame time clamped to 0.05 s, so below 20 fps it slowed down with the
// frame rate (the live site with real tiles renders at ~1 fps headless and timed out).
async function microSlowFrames(browser, url) {
  const page = await browser.newPage({viewport: {width: 1280, height: 800}});
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = cb => raf(t => { const ms = window.__slowMs || 0; if (ms && t !== window.__slowT) { window.__slowT = t; window.__slowFrames = (window.__slowFrames || 0) + 1; } const end = performance.now() + ms; while (performance.now() < end) { /* a slow frame */ } cb(t + ms); });
  });
  const errors = await ready(page, url);
  await page.waitForFunction(() => worldSim.streets?.active && worldSim.micro, null, {timeout: 30000}).catch(() => {});
  const id = await page.evaluate(() => { const n = worldSim.sim.streets.view()[1]; return n > 0 ? 0 : -1; });
  await page.evaluate(i => { const m = worldSim.micro; m.leavePerson(); worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(-74.0255, 40.6300, 300), orientation: {heading: 0, pitch: Cesium.Math.toRadians(-35), roll: 0}}); window.__slowMs = 900; window.__slowFrames = 0; m.enterPerson(i); }, id);
  const t0 = Date.now();
  // Counted in frames, not seconds: each slow frame costs 1 to 3 s of wall time depending on the machine.
  await page.waitForFunction(() => (worldSim.micro.following && !worldSim.micro.easing) || window.__slowFrames > 10, null, {timeout: 90000, polling: 250}).catch(() => {});
  const [done, frames] = await page.evaluate(() => [worldSim.micro.following && !worldSim.micro.easing && window.__slowFrames <= 10, window.__slowFrames]);
  const took = (Date.now() - t0) / 1000;
  const fps = await page.evaluate(() => new Promise(r => { let n = 0; const t0 = performance.now(); const f = () => { if (++n < 4) requestAnimationFrame(f); else r(1000 * n / (performance.now() - t0)); }; requestAnimationFrame(f); }));
  const range = await page.evaluate(() => Cesium.Cartesian3.magnitude(worldSim.viewer.camera.position));
  check(id >= 0 && done, `at ${fps.toFixed(1)} fps the fly-in to a person finishes within 10 frames (${frames} frames, ${took.toFixed(1)} s, ${range.toFixed(1)} m away)`);
  await page.evaluate(() => { window.__slowMs = 0; });
  check(errors.length === 0, `no page errors at a slow frame rate${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await page.close();
}

// Look B, Arcade (#228, Noah's pick 2026-12-14): solid panels, chunky colour powers, a yellow "where you are" card,
// the same look on the welcome, side picker and game-over sheets; a tap on the zoom rail goes to the nearest stop;
// the Person view has its own next step.
const lookOf = page => page.evaluate(() => {
  const cs = q => getComputedStyle(document.querySelector(q));
  const bg = q => cs(q).backgroundColor;
  return {
    blur: [...document.querySelectorAll('.glass')].filter(e => e.getClientRects().length).map(e => getComputedStyle(e).backdropFilter).filter(f => f && f !== 'none'),
    font: cs('body').fontFamily, outbreak: bg('#powers button[data-power="outbreak"]'), disaster: bg('#powers button[data-power="disaster"]'),
    aid: bg('#powers button[data-power="aid"]'), readout: bg('#readout'), status: bg('#status'), shadow: cs('#powers button[data-power="aid"]').boxShadow,
  };
});
async function lookArcade(browser, url) {
  for (const [name, opts] of [['desktop', {viewport: {width: 1280, height: 800}}], ['iPhone', {viewport: {width: 402, height: 874}, deviceScaleFactor: 3, isMobile: true, hasTouch: true}]]) {
    const ctx = await browser.newContext(opts); const page = await ctx.newPage();
    // With real tiles at 3x pixel density, software rendering takes ~46 s to deliver one tap, past Playwright's 30 s default.
    const tap = sel => opts.hasTouch ? page.tap(sel, {timeout: 120000}) : page.click(sel, {timeout: 120000});
    const errors = await ready(page, url, {side: null, keepWelcome: true});
    const card = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('#goals-picker .goals-card')); return [c.backgroundColor, c.borderTopWidth, c.backdropFilter]; });
    check(card[0] === 'rgb(21, 27, 49)' && card[1] === '2px' && (!card[2] || card[2] === 'none'), `${name}: the side picker is a solid Arcade card (${card.join(', ')})`);
    await page.screenshot({path: path.join(out, `look-${name}-picker.png`)});
    await tap('#goals-picker [data-side="disorder"]');
    await page.waitForTimeout(400);
    const look = await lookOf(page);
    check(look.blur.length === 0, `${name}: panels are solid, no frosted glass${look.blur.length ? ': ' + look.blur.join(', ') : ''}`);
    check(/rounded/i.test(look.font), `${name}: the HUD uses the rounded font (${look.font.slice(0, 40)})`);
    check(look.outbreak === 'rgb(217, 58, 58)' && look.disaster === 'rgb(224, 122, 31)' && look.aid === 'rgb(34, 168, 107)', `${name}: the powers are red, orange and green buttons`);
    check(/0px 4px 0px/.test(look.shadow), `${name}: the power buttons have a chunky drop edge (${look.shadow})`);
    check(look.readout === 'rgb(255, 210, 63)' && look.status === 'rgb(21, 27, 49)', `${name}: a yellow scale card and a solid navy status panel`);
    await page.screenshot({path: path.join(out, `look-${name}-hud.png`)});
    // A tap on the rail (not a drag) flies to the nearest named stop instead of jumping to the exact spot.
    await page.evaluate(() => { worldSim.viewer.camera.cancelFlight(); worldSim.flyToL(5.2, true); });
    await page.waitForTimeout(300);
    const at = await page.evaluate(() => { const r = document.getElementById('ruler-track').getBoundingClientRect(), bar = document.getElementById('ruler-bar').getBoundingClientRect();
      const top = 26.9 + 0.3, bottom = -8; const y = r.top + ((top - 7.6) / (top - bottom)) * r.height; return {x: bar.left + bar.width / 2, y}; });
    if (opts.hasTouch) await page.touchscreen.tap(at.x, at.y); else await page.mouse.click(at.x, at.y);
    const snapped = await page.waitForFunction(() => document.querySelector('#scale-ref').textContent === 'Planet Earth', null, {timeout: 12000}).then(() => true, () => false);
    check(snapped, `${name}: a tap on the zoom rail near Earth flies to the Earth stop (${await page.textContent('#scale-ref')}, 10^${await page.evaluate(() => document.querySelector('#readout').dataset.l)})`);
    // Game over: the same solid card, a yellow Play again.
    await page.evaluate(() => { document.getElementById('gameover-text').textContent = 'Day 120: 4.1M people died. The outbreak reached 1,240 places in 96 countries on 6 continents.'; document.getElementById('gameover').hidden = false; });
    const go = await page.evaluate(() => [getComputedStyle(document.querySelector('#gameover .card')).backgroundColor, getComputedStyle(document.querySelector('#gameover-again')).backgroundColor]);
    check(go[0] === 'rgb(21, 27, 49)' && go[1] === 'rgb(255, 210, 63)', `${name}: the game-over sheet is an Arcade card with a yellow Play again (${go.join(', ')})`);
    const small = await smallTargets(page);
    check(small.length === 0, `${name}: game-over buttons are thumb-size${small.length ? ': ' + small.join(', ') : ''}`);
    await page.screenshot({path: path.join(out, `look-${name}-gameover.png`)});
    await page.evaluate(() => { document.getElementById('gameover').hidden = true; });
    check(errors.length === 0, `${name}: no page errors in the Arcade look${errors.length ? ': ' + errors.join(' | ') : ''}`);
    await ctx.close();
  }
  // The control menu (#menu-sheet) opened from the ? button.
  const ctx = await browser.newContext({viewport: {width: 402, height: 874}, deviceScaleFactor: 3, isMobile: true, hasTouch: true}); const page = await ctx.newPage();
  await ready(page, url, {keepWelcome: true});
  await page.tap('#help');
  const w = await page.evaluate(() => { const c = document.querySelector('#menu-sheet'); if (!c || c.hidden) return null; const r = c.querySelector('.menu-card').getBoundingClientRect(); return {w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, vh: innerHeight}; });
  check(!!w && w.w <= w.vw && w.h <= w.vh, `iPhone: the control menu card fits the screen (${w && JSON.stringify(w)})`);
  await page.screenshot({path: path.join(out, 'look-iPhone-menu.png')});
  await ctx.close();
}

// Person view (#227 + #228): the slot holds the person's card with Zoom in, and the HUD stays clear.
async function lookPerson(browser, url) {
  for (const [name, opts] of [['desktop', {viewport: {width: 1280, height: 800}}], ['iPhone', {viewport: {width: 402, height: 874}, deviceScaleFactor: 3, isMobile: true, hasTouch: true}]]) {
    const ctx = await browser.newContext(opts); const page = await ctx.newPage();
    const errors = await ready(page, url);
    await page.evaluate(() => { worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(-74.0255, 40.6300, 300), orientation: {heading: 0, pitch: Cesium.Math.toRadians(-35), roll: 0}}); });
    await page.waitForFunction(() => worldSim.streets?.active && worldSim.streets.onScreen().length > 0, null, {timeout: 30000}).catch(() => {});
    await page.evaluate(() => { const m = worldSim.micro; m.enterPerson(worldSim.streets.onScreen()[0].id); m.goDown(0.3); });
    const ok = await settle(page, 'person');
    check(ok && await page.evaluate(() => document.body.classList.contains('person')), `${name}: following one resident in the Person view`);
    await page.waitForTimeout(400);
    const slot = await page.evaluate(() => ['#hint', '#resident', '#streets-banner', '#next'].filter(q => { const e = document.querySelector(q); return e && !e.hidden && e.getClientRects().length; }));
    check(slot.length === 1 && slot[0] === '#resident' && await page.isVisible('#resident-zoom'), `${name}: in the Person view the slot holds their card and its Zoom in button (${slot.join(', ')})`);
    const ov = await boxOverlaps(page, HUD_ZONES);
    check(ov.length === 0, `${name}: the Person view HUD has no overlaps${ov.length ? ': ' + ov.join(', ') : ''}`);
    // The whole person (feet to head) is on screen and clear of the HUD (a passing toast aside).
    await page.evaluate(() => document.getElementById('toast').classList.remove('show'));
    const body = await page.evaluate(() => {
      const C = Cesium, sc = worldSim.viewer.scene, p = new C.Cartesian3(), up = new C.Cartesian3(), w = new C.Cartesian2();
      if (!worldSim.streets.footOf(worldSim.micro.person, p)) return null;
      C.Ellipsoid.WGS84.geodeticSurfaceNormal(p, up);
      const at = h => { const q = C.Cartesian3.add(p, C.Cartesian3.multiplyByScalar(up, h, new C.Cartesian3()), new C.Cartesian3()); return C.SceneTransforms.worldToWindowCoordinates(sc, q, w) ? [w.x, w.y] : null; };
      const hit = ([x, y]) => ['#resident', '#dock', '#status', '#search-bar', '#ruler', '#next', '#toast.show'].filter(q => { const e = document.querySelector(q); if (!e || e.hidden || !e.getClientRects().length) return false; const r = e.getBoundingClientRect(); return x > r.left && x < r.right && y > r.top && y < r.bottom; });
      const feet = at(0), head = at(1.7);
      return feet && head ? {feet: feet.map(Math.round), head: head.map(Math.round), covered: [...hit(feet), ...hit(head)], h: innerHeight} : null;
    });
    check(!!body && body.head[1] > 0 && body.feet[1] < body.h && body.covered.length === 0, `${name}: the whole person is on screen and clear of the HUD (${JSON.stringify(body)})`);
    const [thumbB, cardT] = await page.evaluate(() => [document.querySelector('#ruler-thumb').getBoundingClientRect().bottom, document.querySelector('#resident').getBoundingClientRect().top]);
    check(thumbB + 8 < cardT, `${name}: the zoom thumb and its stop name sit above the person's card (${Math.round(thumbB)} vs ${Math.round(cardT)})`);
    await page.screenshot({path: path.join(out, `look-${name}-person.png`)});
    check(errors.length === 0, `${name}: no page errors in the Person view${errors.length ? ': ' + errors.join(' | ') : ''}`);
    await ctx.close();
  }
}

// Graphics bar (ADR 0049 item 6): the globe is lit with city lights and clouds, the planets show at Solar System scale,
// and the Person stands on a street.
async function graphicsBar(browser, url) {
  for (const [name, opts] of [['desktop', {viewport: {width: 1280, height: 800}}], ['iPhone', {viewport: {width: 402, height: 874}, deviceScaleFactor: 2, isMobile: true, hasTouch: true}]]) {
    const ctx = await browser.newContext(opts); const page = await ctx.newPage();
    const errors = await ready(page, url);
    await page.evaluate(() => worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(-30, 25, 1.6e7)}));
    await page.waitForTimeout(2500);
    const globe = await page.evaluate(() => { const g = worldSim.globeLook, sc = worldSim.viewer.scene;
      return {lit: sc.globe.enableLighting, night: !!g.night && g.night.nightAlpha === 1 && g.night.dayAlpha === 0, clouds: !!g.clouds && g.clouds.show && g.cloudAlpha > 0.5}; });
    check(globe.lit, `${name}: the globe is lit by the sun`);
    check(globe.night, `${name}: the city-lights layer shows only on the night side`);
    check(globe.clouds, `${name}: the cloud layer shows from a whole-globe view (${JSON.stringify(globe)})`);
    const graded = await page.evaluate(() => !!worldSim.viewer.scene.primitives._primitives.find(p => p instanceof Cesium.Cesium3DTileset)?.customShader);
    check(graded, `${name}: the photoreal tiles are lit by the same sun, so a night-side dive stays night`);
    await page.evaluate(() => worldSim.flyToL(13.1, true));
    await page.waitForFunction(() => worldSim.spaceLook.bodies.filter(b => b.mesh.visible && b.mesh.scale.x > b.r * 1.5).length >= 6, null, {timeout: 60000}).catch(() => {});
    const shown = await page.evaluate(() => worldSim.spaceLook.bodies.filter(b => b.mesh.visible && b.mesh.scale.x > b.r * 1.5).length);
    check(shown >= 6, `${name}: planets are drawn larger than life at Solar System scale so they read (${shown} bodies)`);
    await page.screenshot({path: path.join(out, `graphics-${name}-solar.png`)});
    await page.evaluate(() => worldSim.flyToL(17.2, true));
    await page.waitForTimeout(2500);
    const named = await page.evaluate(() => [...document.querySelectorAll('.lbl')].filter(e => e.style.opacity === '1' && /light-years/.test(e.textContent)).length);
    check(named >= 3, `${name}: the Nearest stars stop names its stars (${named} named)`);
    await page.evaluate(() => { worldSim.exitSpace?.(); worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(-30, 25, 9000)}); });
    await page.waitForTimeout(1500);
    await page.evaluate(() => worldSim.flyToL(0.3));
    await page.waitForTimeout(6000);
    const street = await page.evaluate(() => worldSim.micro.street);
    check(!!street && street.textured && street.ground > 0.9 && street.facade > 0.9, `${name}: the Person stands on a lit street with a shop front behind (${JSON.stringify(street)})`);
    await page.screenshot({path: path.join(out, `graphics-${name}-person.png`)});
    check(errors.length === 0, `${name}: no page errors in the graphics checks${errors.length ? ': ' + errors.join(' | ') : ''}`);
    await ctx.close();
  }
}

// Saves (ADR 0047): play a campaign, reload, Continue lands on the same day with the same counts;
// a save from another version is dropped with a message.
const worldState = page => page.evaluate(() => { const s = worldSim.sim.snapshot(); return JSON.stringify({day: s.day, events: s.eventCount, hash: worldSim.sim.hash().toString(), reached: worldSim.plague.reached, data: Array.from(s.data), goals: worldSim.sim.goals()}); });
// Every cast reacts (ADR 0049 item 2): impact effects, marks, shake, hit-stop, sound, numbers, spread and
// street panic, checked by counts of what is drawn (never by timings), on desktop and iPhone size.
async function juice(browser, url) {
  for (const [name, opts] of [['desktop', {viewport: {width: 1280, height: 800}}], ['iPhone', {viewport: {width: 402, height: 874}, deviceScaleFactor: 2, isMobile: true, hasTouch: true}]]) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    page.setDefaultNavigationTimeout(120000); page.setDefaultTimeout(120000); // a loaded Mac loads the CDNs slowly
    const errors = await ready(page, url, {keepWelcome: true});
    const fx = () => page.evaluate(() => worldSim.fx.stats());
    check(await page.evaluate(() => worldSim.sfx.state) === 'none', `${name}: no audio before the first tap`);
    if (await page.locator('#welcome').isVisible()) { if (opts.hasTouch) await page.tap('#welcome-explore'); else await page.click('#welcome-explore'); }
    else { if (opts.hasTouch) await page.tap('#st-day'); else await page.click('#st-day'); }
    check(await page.evaluate(() => worldSim.sfx.state) !== 'none', `${name}: the first tap creates the audio context (${await page.evaluate(() => worldSim.sfx.state)})`);
    // Mute toggle in the status panel: flips, persists, and silences.
    const press = async sel => { if (opts.hasTouch) await page.tap(sel); else await page.click(sel); };
    check(await page.isVisible('#mute'), `${name}: the HUD shows a mute button`);
    const box = await page.locator('#mute').boundingBox();
    check(box && box.width >= 44 && box.height >= 44, `${name}: the mute button is a 44 px target`);
    await press('#mute');
    check(await page.evaluate(() => worldSim.sfx.muted && localStorage.getItem('worldsim.muted') === '1' && document.querySelector('#mute').getAttribute('aria-pressed') === 'true'), `${name}: mute turns sound off and is remembered`);
    check(await page.evaluate(() => worldSim.sfx.play('click') === false), `${name}: nothing plays while muted`);
    await press('#mute');
    check(await page.evaluate(() => !worldSim.sfx.muted && localStorage.getItem('worldsim.muted') === '0'), `${name}: a second tap turns sound back on`);
    const budget = await page.evaluate(() => worldSim.fx.budget);
    check(name === 'iPhone' ? budget.billboards < 200 : budget.billboards >= 300, `${name}: effect budget fits the device (${budget.billboards} sprites, ${budget.effects} effects)`);

    // Globe scale: each power makes an impact, a hit-stop, a shake (not Aid) and its sound.
    await page.evaluate(() => worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(5, 30, 6e6)}));
    await page.waitForTimeout(500);
    for (const [power, lat, lon] of [['outbreak', 48.86, 2.35], ['disaster', 41.9, 12.5], ['aid', 48.86, 2.35]]) {
      const r = await page.evaluate(([p, la, lo]) => {
        const before = worldSim.fx.stats().totals; worldSim.plague.arm(p); worldSim.plague.castAt(la, lo);
        const s = worldSim.fx.stats(); return {before, s, played: worldSim.sfx.played().slice(-2)};
      }, [power, lat, lon]);
      check(r.s.effects >= 1 && r.s.totals.effects === r.before.effects + 1, `${name} ${power}: an impact effect starts (${r.s.effects} running)`);
      check(r.s.holding && r.s.totals.holds === r.before.holds + 1, `${name} ${power}: the cast holds the clock for a beat (hit-stop)`);
      check(power === 'aid' ? r.s.totals.shakes === r.before.shakes : r.s.totals.shakes === r.before.shakes + 1, `${name} ${power}: ${power === 'aid' ? 'no' : 'a'} camera shake`);
      check(r.played.some(x => ['outbreak', 'aid', 'quake', 'storm', 'fire', 'flood'].includes(x)), `${name} ${power}: a sound plays (${r.played.join(', ')})`);
      // Wait on the effect clock, not the wall clock (headless frames are slow): 0.4 s into the impact.
      await page.waitForFunction(c => worldSim.fx.stats().clock > c + 0.4, r.s.clock, {timeout: 60000}).catch(() => {});
      const s = await fx();
      check(!s.holding && s.shown > 10, `${name} ${power}: the impact is drawn (${s.shown} sprites shown)`);
      if (power === 'disaster') { await page.screenshot({path: path.join(out, `juice-${name}-disaster.png`)}); check(s.marks >= 1, `${name}: a disaster leaves a mark on the ground (${s.marks})`); }
    }
    // Counts jump: floating numbers and the status flash; spread draws travelling sparks and glows.
    await page.evaluate(() => worldSim.plague.setRate(0)); await page.waitForTimeout(300);
    const f0 = (await fx()).totals, r0 = await page.evaluate(() => worldSim.plague.reached);
    await page.evaluate(() => { worldSim.sim.step(25); worldSim.plague.refresh(); });
    const r1 = await page.evaluate(() => worldSim.plague.reached);
    // The watcher runs once a frame; headless frames can take most of a second.
    await page.waitForFunction(n => worldSim.fx.stats().totals.spreads >= n, f0.spreads + (r1 - r0), {timeout: 60000}).catch(() => {});
    const f1 = await fx();
    check(f1.totals.floats > f0.floats || f0.floats > 0, `${name}: jumps in the counts float up as numbers (${f1.totals.floats})`);
    check(r1 > r0 && f1.totals.spreads - f0.spreads >= r1 - r0 && f1.totals.sparks > f0.sparks, `${name}: each new place the outbreak reaches gets a travelling spark (${r1 - r0} new places, ${f1.totals.spreads - f0.spreads} spreads, ${f1.totals.sparks - f0.sparks} sparks)`);
    check(f1.glows > 0, `${name}: infected and burning places glow on the globe (${f1.glows})`);
    check(await page.evaluate(() => document.querySelectorAll('.fx-float').length) <= budget.floats, `${name}: floating numbers are pooled`);
    // Caps: a burst of casts never exceeds the pool.
    await page.evaluate(() => { for (let i = 0; i < 12; i++) { worldSim.plague.arm('disaster'); worldSim.plague.castAt(-30 + i * 6, 20 + i * 9); } });
    const f2 = await fx();
    check(f2.live <= f2.cap && f2.effects <= budget.effects && f2.marks <= budget.marks, `${name}: effects stay within their caps (${f2.live}/${f2.cap} sprites, ${f2.effects} effects, ${f2.marks} marks)`);
    // Clean-up: effects end on their own, and a fresh world removes marks, glows and sparks.
    await page.evaluate(() => worldSim.plague.setRate(0));
    const c2 = (await fx()).clock;
    await page.waitForFunction(c => worldSim.fx.stats().clock > c + 7, c2, {timeout: 120000}).catch(() => {});
    const f3 = await fx();
    check(f3.effects === 0 && f3.sparks === 0, `${name}: impacts end on their own (${f3.effects} effects, ${f3.sparks} sparks left)`);
    await page.evaluate(() => worldSim.plague.reset());
    await page.waitForTimeout(300);
    const f4 = await fx();
    check(f4.live === 0 && f4.marks === 0 && f4.glows === 0 && f4.shown === 0, `${name}: a fresh world clears every effect (${f4.live} sprites in use, ${f4.shown} shown)`);
    check(await page.evaluate(() => worldSim.viewer.entities.values.filter(e => e.ellipse && e.ellipse.semiMajorAxis?.getValue() === 9000).length) === 0, `${name}: the ground marks are removed`);

    // Street scale: a disaster on a loaded street makes residents panic and the camera stays to watch.
    await page.evaluate(() => worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(-74.0255, 40.6300, 300), orientation: {heading: 0, pitch: Cesium.Math.toRadians(-35), roll: 0}}));
    await page.waitForFunction(() => worldSim.streets?.active && worldSim.streets.onScreen().length > 5, null, {timeout: 60000}).catch(() => {});
    await page.waitForTimeout(800);
    const p0 = await page.evaluate(() => Object.fromEntries(worldSim.streets.onScreen().map(r => [r.id, [r.x, r.y]])));
    await page.evaluate(() => { worldSim.plague.arm('disaster'); worldSim.plague.castAt(40.63, -74.0255); });
    await page.waitForTimeout(300);
    const s5 = await fx();
    check(s5.panic && s5.alarms > 0, `${name}: residents near the impact panic (${s5.alarms} alarm marks)`);
    await page.waitForTimeout(1800);
    await page.screenshot({path: path.join(out, `juice-${name}-street.png`)});
    const moved = await page.evaluate(p => worldSim.streets.onScreen().filter(r => p[r.id] && Math.hypot(r.x - p[r.id][0], r.y - p[r.id][1]) > 8).length, p0);
    check(moved > 3, `${name}: they run (${moved} residents moved on screen)`);
    const h = await page.evaluate(() => worldSim.viewer.camera.positionCartographic.height);
    check(h < 5000, `${name}: the camera stays in the street to watch it react (${Math.round(h)} m)`);
    check(errors.length === 0, `${name}: no page errors with effects${errors.length ? ': ' + errors.join(' | ') : ''}`);
    await ctx.close();
  }
}
async function saves(browser, url) {
  for (const [name, opts] of [['desktop', {viewport: {width: 1280, height: 800}}], ['iPhone', {viewport: {width: 402, height: 874}, deviceScaleFactor: 2, isMobile: true, hasTouch: true}]]) {
    const ctx = await browser.newContext(opts); let page = await ctx.newPage();
    const tap = sel => opts.hasTouch ? page.tap(sel, {timeout: 120000}) : page.click(sel, {timeout: 120000});
    const errors = await ready(page, url, {side: null, keepWelcome: true});
    check(await page.isVisible('#goals-picker') && await page.isHidden('#goals-picker-continue'), `${name}: a first visit has nothing to continue`);
    await tap('#goals-picker [data-side="disorder"]');
    await page.evaluate(() => { const p = worldSim.plague; p.arm('outbreak'); p.castAt(35.66, 139.7); p.setRate(0); worldSim.sim.step(20); p.refresh(); });
    await page.waitForTimeout(2600); // the autosave poll runs every second
    check(await page.evaluate(() => localStorage.getItem('worldsim.save') !== null), `${name}: the game autosaves after a few days`);
    await page.evaluate(() => { worldSim.sim.step(2); worldSim.plague.refresh(); }); // too few days for a poll save: the page-hide save must catch it
    const before = await worldState(page);
    await page.goto(page.url(), {waitUntil: 'load'});
    await page.waitForFunction(() => globalThis.worldSim && worldSim.plague && worldSim.goals && worldSim.saves, null, {timeout: 60000});
    check(await page.isVisible('#goals-picker') && await page.isVisible('#goals-picker-continue'), `${name}: the side picker offers Continue after a reload`);
    const label = await page.textContent('#goals-picker-continue');
    check(/Disorder/.test(label) && /day 22/.test(label), `${name}: Continue says where you were ("${label}")`);
    await page.screenshot({path: path.join(out, `saves-${name}-picker.png`)});
    await page.evaluate(() => worldSim.plague.setRate(0));
    await tap('#goals-picker-continue');
    await page.waitForFunction(() => document.body.dataset.campaign === 'disorder', null, {timeout: 120000});
    const after = await worldState(page);
    check(after === before, `${name}: Continue resumes the same day, counts and points${after === before ? '' : ` (${before} vs ${after})`}`);
    check(await page.isHidden('#goals-picker') && await page.isVisible('#goals'), `${name}: the campaign panel is back`);
    const infected = await page.evaluate(() => worldSim.plague.snapshot.infected);
    check(infected > 0, `${name}: the outbreak is drawn again (${infected} sick)`);
    await page.evaluate(() => worldSim.plague.setRate(1));
    await page.waitForTimeout(2500);
    check(await page.evaluate(() => worldSim.sim.snapshot().day) > JSON.parse(before).day, `${name}: the resumed game keeps running`);
    // The next checks plant bad saves, so leave this game's own save behind first and plant them from a world that has none.
    await page.evaluate(() => worldSim.saves.saveNow(true));
    await page.close();
    page = await ctx.newPage();
    errors.push(...await ready(page, url, {side: null, keepWelcome: true}));
    // A save from another version (the page's own format) is dropped with a message.
    await page.evaluate(() => localStorage.setItem('worldsim.save', JSON.stringify({v: 99, data: 'AA==', mode: 'order', day: 1})));
    await page.goto(page.url(), {waitUntil: 'load'});
    await page.waitForFunction(() => globalThis.worldSim && worldSim.saves, null, {timeout: 60000});
    check(await page.isHidden('#goals-picker-continue') && await page.evaluate(() => localStorage.getItem('worldsim.save') === null), `${name}: an unreadable save is removed`);
    check(/older version/.test(await page.textContent('#toast')), `${name}: and the player is told`);
    // A save the simulation refuses (older rules): Continue says so and starts fresh.
    const other = await ctx.newPage();
    errors.push(...await ready(other, url, {side: 'order'}));
    await other.evaluate(() => { worldSim.plague.setRate(0); worldSim.sim.step(5); worldSim.plague.refresh(); worldSim.saves.saveNow(true); });
    await other.close();
    await page.evaluate(() => {
      const env = JSON.parse(localStorage.getItem('worldsim.save')), raw = atob(env.data);
      env.data = btoa(raw.slice(0, 4) + String.fromCharCode(0) + raw.slice(5)); // format version 0
      localStorage.setItem('worldsim.save', JSON.stringify(env));
    });
    await page.goto(page.url(), {waitUntil: 'load'});
    await page.waitForFunction(() => globalThis.worldSim && worldSim.saves, null, {timeout: 60000});
    check(await page.isVisible('#goals-picker-continue'), `${name}: a readable envelope still shows Continue`);
    await tap('#goals-picker-continue');
    await page.waitForFunction(() => /older version/.test(document.querySelector('#toast')?.textContent || ''), null, {timeout: 20000}).catch(() => {});
    check(/older version/.test(await page.textContent('#toast')) && await page.isVisible('#goals-picker') && await page.isHidden('#goals-picker-continue') && await page.evaluate(() => localStorage.getItem('worldsim.save') === null), `${name}: a save the simulation refuses is dropped and the player starts fresh`);
    check(await page.evaluate(() => worldSim.sim.goals() === null && worldSim.sim.snapshot().day === 0), `${name}: the refused load left a fresh world`);
    // Damaged base64 in an otherwise readable envelope: dropped with a message, not a silent failure.
    await page.evaluate(() => localStorage.setItem('worldsim.save', JSON.stringify({v: 1, at: 0, mode: 'order', day: 1, played: 1, limit: 365, data: '***not base64***'})));
    await page.goto(page.url(), {waitUntil: 'load'});
    await page.waitForFunction(() => globalThis.worldSim && worldSim.saves, null, {timeout: 60000});
    await tap('#goals-picker-continue');
    await page.waitForFunction(() => /damaged/.test(document.querySelector('#toast')?.textContent || ''), null, {timeout: 20000}).catch(() => {});
    check(/damaged/.test(await page.textContent('#toast')) && await page.evaluate(() => localStorage.getItem('worldsim.save') === null), `${name}: damaged save data is dropped with a message`);
    // A cast on day 0 saved on page hide: Continue still restarts the clock.
    await tap('#goals-picker [data-side="disorder"]');
    await page.evaluate(() => { const p = worldSim.plague; p.arm('outbreak'); p.castAt(51.5, -0.1); p.setRate(0); worldSim.saves.saveNow(true); });
    check(await page.evaluate(() => worldSim.sim.snapshot().day) === 0, `${name}: the cast was saved on day 0`);
    await page.goto(page.url(), {waitUntil: 'load'});
    await page.waitForFunction(() => globalThis.worldSim && worldSim.saves, null, {timeout: 60000});
    await tap('#goals-picker-continue');
    await page.waitForFunction(() => document.body.dataset.campaign === 'disorder', null, {timeout: 120000});
    await page.waitForTimeout(3000);
    check(await page.evaluate(() => worldSim.sim.snapshot().day) > 0, `${name}: a resumed day-0 outbreak starts spreading again`);
    check(errors.length === 0, `${name}: no page errors with saves${errors.length ? ': ' + errors.join(' | ') : ''}`);
    await ctx.close();
  }
}

// ADR 0052: depth-locked environments. Scroll/pinch never swaps the world; the badge names the layer, and the
// out / in pills and Esc step one layer at a time. Zoom stays inside the active layer's bounds.
async function depthLock(browser, url) {
  for (const [name, opts] of [['desktop', {viewport: {width: 1280, height: 800}}], ['iPhone', {viewport: {width: 402, height: 874}, deviceScaleFactor: 2, isMobile: true, hasTouch: true}]]) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    page.setDefaultTimeout(60000);
    const errors = await ready(page, url);
    await page.waitForFunction(() => !!worldSim.micro, null, {timeout: 90000});
    const press = sel => opts.hasTouch ? page.tap(sel) : page.click(sel);
    const layerIs = (id, ms = 20000) => page.waitForFunction(l => worldSim.depthLayer() === l, id, {timeout: ms}).then(() => true, () => false);
    const hud = () => page.evaluate(() => { const v = s => { const e = document.querySelector(s); return !e ? null : e.hidden ? '' : e.textContent; }; return {badge: v('#depth-badge'), out: v('#depth-out-pill'), inn: v('#depth-in-pill')}; });
    const bounds = id => page.evaluate(l => { const b = {earth: [0.35, 8.15], body: [-2.20, -0.15], cellular: [-7.25, -2.25]}[l]; return b; }, id);
    const curL = () => L(page);
    const wheel = async (dy, n) => { const c = await page.evaluate(() => { const r = (document.querySelector('#space') || document.body).getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; }); await page.mouse.move(c.x, c.y); for (let i = 0; i < n; i++) await page.mouse.wheel(0, dy); await page.waitForTimeout(2500); };

    // Earth: badge + out pill, no dive-in without a resident or street.
    await page.waitForFunction(() => document.querySelector('#depth-badge') && !document.querySelector('#depth-badge').hidden, null, {timeout: 30000});
    let h = await hud();
    check(await layerIs('earth') && /^(Earth|Street)$/.test(h.badge) && h.out === '↑ Space' && h.inn === '', `${name}: Earth shows its badge and ↑ Space, no dive-in without a person (${JSON.stringify(h)})`);

    // Earth zoom is clamped inside Earth: a long scroll out never swaps to the space world.
    if (!opts.hasTouch) {
      await wheel(3000, 12);
      check(await layerIs('earth', 1000) && await curL() <= 8.15 + 0.02, `${name}: scrolling out of Earth stops at its ceiling and stays Earth (L ${await curL()})`);
    }

    // ↑ Space / ↓ Earth pills.
    await press('#depth-out-pill');
    check(await layerIs('space'), `${name}: ↑ Space steps out to the space layer`);
    h = await hud();
    check(h.badge === 'Space' && h.out === '' && h.inn === '↓ Earth', `${name}: Space shows the Space badge, no out pill and ↓ Earth (${JSON.stringify(h)})`);
    await press('#depth-in-pill');
    check(await layerIs('earth'), `${name}: ↓ Earth dives back in`);

    // Esc does nothing at the top layer.
    await press('#depth-out-pill'); await layerIs('space');
    await page.keyboard.press('Escape'); await page.waitForTimeout(800);
    check(await page.evaluate(() => worldSim.depthLayer()) === 'space', `${name}: Esc at the top (space) layer stays put`);
    await press('#depth-in-pill'); await layerIs('earth');

    // Body: ← Street / ↓ Cell, zoom clamped to the Body band, Esc steps out one layer.
    await page.evaluate(() => worldSim.enterLayer('body'));
    check(await layerIs('body'), `${name}: entering Body locks the Body layer`);
    h = await hud();
    check(/^Body/.test(h.badge) && h.out === '← Street' && h.inn === '↓ Cell', `${name}: Body shows its badge, ← Street and ↓ Cell (${JSON.stringify(h)})`);
    if (!opts.hasTouch) {
      const [lo, hi] = await bounds('body');
      await wheel(3000, 8);
      let l = await curL();
      check(await layerIs('body', 1000) && l <= hi + 0.02 && l >= lo - 0.02, `${name}: scrolling out in Body stays in Body (L ${l}, max ${hi})`);
      await wheel(-3000, 12);
      l = await curL();
      check(await layerIs('body', 1000) && l >= lo - 0.02 && l <= hi + 0.02, `${name}: scrolling in stops at the Body floor and never becomes Cellular (L ${l}, min ${lo})`);
    }
    // Esc with a sheet open closes the sheet only, never the layer.
    await press('#help').catch(() => {});
    if (await page.locator('#menu-sheet').isVisible()) {
      await page.keyboard.press('Escape'); await page.waitForTimeout(600);
      check(!(await page.locator('#menu-sheet').isVisible()) && await page.evaluate(() => worldSim.depthLayer()) === 'body', `${name}: Esc over the control menu closes the menu and keeps the layer`);
    }
    await page.keyboard.press('Escape');
    check(await layerIs('earth'), `${name}: Esc steps out of Body to the layer above`);

    // Cellular: ← Body / ↓ Atom, Esc back to Body.
    await page.evaluate(() => worldSim.enterLayer('cellular'));
    check(await layerIs('cellular'), `${name}: entering Cellular locks the Cellular layer`);
    h = await hud();
    check(h.badge === 'Cellular' && h.out === '← Body' && h.inn === '↓ Atom', `${name}: Cellular shows ← Body and ↓ Atom (${JSON.stringify(h)})`);
    await press('#depth-out-pill');
    check(await layerIs('body'), `${name}: ← Body steps out of Cellular to Body`);
    await page.evaluate(() => worldSim.enterLayer('cellular')); await layerIs('cellular');
    await page.keyboard.press('Escape');
    check(await layerIs('body'), `${name}: Esc steps out of Cellular to Body`);

    // Quantum: only an out pill.
    await page.evaluate(() => worldSim.enterLayer('quantum'));
    check(await layerIs('quantum'), `${name}: entering Quantum locks the Quantum layer`);
    h = await hud();
    check(h.badge === 'Quantum' && h.out === '← Cell' && h.inn === '', `${name}: Quantum shows ← Cell and no dive-in (${JSON.stringify(h)})`);
    await page.screenshot({path: path.join(out, `depth-lock-${name}.png`)});
    check(errors.length === 0, `${name}: no page errors in depth-locked navigation${errors.length ? ': ' + errors.join(' | ') : ''}`);
    await ctx.close();
  }
}

const srv = process.argv[2] ? null : await serve();
const url = process.argv[2] || `http://127.0.0.1:${srv.address().port}/prototype/`;
console.log(`testing ${url}\nscreenshots: ${out}`);
const browser = await chromium.launch({args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
try {
  // E2E_ONLY=name,name runs just those parts (e.g. E2E_ONLY=livingStreets).
  const parts = {firstRunIphone, desktop, iphonePinch, iphoneSafari: (b, u) => iphoneSafari(u), campaign, livingStreets, microScales, microEverywhere, microSlowFrames, perfBudget, hudLayout, lookArcade, lookPerson, graphicsBar, saves, juice, wholeEarth, depthLock};
  const only = process.env.E2E_ONLY?.split(',');
  for (const [name, run] of Object.entries(parts)) if (!only || only.includes(name)) await run(browser, url);
} finally { await browser.close(); srv?.close(); }
console.log(failures.length ? `\n${failures.length} failure(s)` : '\nall checks passed');
process.exit(failures.length ? 1 : 0);
