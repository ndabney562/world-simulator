// Frame-time profile of the web prototype, view by view (not part of `node --test`).
//   [PERF_LOCAL=1] [PERF_DEVICES=desktop,iPhone] [PERF_VIEWS=person,pan] NODE_PATH=$(npm root -g) node tests/web/perf-profile.mjs [base-url] [--gpu] [--cpu]
// Default base URL: the live site. Uses the machine's real GPU (no SwiftShader), so numbers are
// only comparable on one machine at a similar load (the load average is printed).
// For each view and device: frames per second, median and 95th-percentile frame interval, the
// share of frames over 33 ms, and main-thread ms per frame in Cesium's render (preUpdate..postRender),
// in the page's own code (all rAF callbacks minus Cesium's render) and in all rAF callbacks.
// --gpu adds a gl.finish() wait after Cesium's render as a GPU cost proxy; --cpu the top self-time
// functions per view from a CPU profile. --guard exits 1 when a view falls under the frame budget
// (BUDGET below) or the collision throttle is missing.
import {createRequire} from 'node:module';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
const {chromium} = require('playwright');
const args = process.argv.slice(2);
const url = args.find(a => !a.startsWith('--')) || 'https://ndabney562.github.io/world-simulator/prototype/';
const GPU = args.includes('--gpu'), CPU = args.includes('--cpu'), GUARD = args.includes('--guard');
// --guard: exit 1 when a view runs slow. Budgets are loose on purpose (a loaded Mac drops frames):
// they catch a regression like the per-frame tile readback (Person view at 22-43 fps), not jitter.
const BUDGET = {fps: 45, panFps: 40, slowPct: 15, collisionShare: 0.4}; // a drag streams new tiles: its own floor
const failures = [];
const localRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../web/prototype');
const SECS = +(process.env.PERF_SECS || 5);
const only = process.env.PERF_VIEWS?.split(',');

const probe = () => {
  // Installed before the page's scripts: time every rAF callback, and the gap between frames.
  const raf = window.requestAnimationFrame.bind(window);
  window.__perf = {t: [], own: 0, ownN: 0, cesium: 0, cesiumN: 0, gpu: 0};
  let last = 0;
  window.requestAnimationFrame = cb => raf(t => {
    const s = performance.now(); cb(t); const e = performance.now();
    const p = window.__perf; if (t !== last) { p.t.push(t); last = t; } p.own += e - s; p.ownN++;
  });
};

const views = {
  // name: set up the camera, return when it is settled.
  globe: async page => { await page.evaluate(() => { worldSim.micro.leavePerson(); worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(-40, 30, 1.2e7)}); }); },
  city: async page => { await page.evaluate(() => { worldSim.micro.leavePerson(); worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(-74.0, 40.69, 2500), orientation: {heading: 0.6, pitch: Cesium.Math.toRadians(-30), roll: 0}}); }); },
  streets: async page => { await page.evaluate(() => { worldSim.micro.leavePerson(); worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(-74.0262, 40.6330, 260), orientation: {heading: Cesium.Math.toRadians(35), pitch: Cesium.Math.toRadians(-28), roll: 0}}); }); },
  person: async page => { await page.evaluate(() => { worldSim.micro.leavePerson(); worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(-74.0255, 40.6300, 300), orientation: {heading: 0, pitch: Cesium.Math.toRadians(-35), roll: 0}}); worldSim.micro.enterPerson(0); }); },
  // A drag across the streets: the camera moves every frame, as under a finger.
  pan: async page => { await page.evaluate(() => { worldSim.micro.leavePerson(); const c = worldSim.viewer.camera; c.setView({destination: Cesium.Cartesian3.fromDegrees(-74.0262, 40.6330, 120), orientation: {heading: Cesium.Math.toRadians(35), pitch: Cesium.Math.toRadians(-20), roll: 0}});
    window.__pan = true; let k = 0; const step = () => { if (!window.__pan) return; k++; c.moveRight(1.5 * Math.sign(Math.sin(k / 120)) || 1.5); requestAnimationFrame(step); }; requestAnimationFrame(step); }); },
  // Casts every 0.9 s over Europe (ADR 0049 effects): impacts, marks, glows and sparks all running at their caps.
  casts: async page => { await page.evaluate(() => { worldSim.micro.leavePerson(); worldSim.viewer.camera.setView({destination: Cesium.Cartesian3.fromDegrees(10, 40, 5e6)});
    const P = ['outbreak', 'disaster', 'disaster', 'aid'], at = [[48.86, 2.35], [41.9, 12.5], [52.5, 13.4], [40.4, -3.7], [51.5, -0.1]]; let k = 0;
    window.__casts = setInterval(() => { const p = worldSim.plague, [la, lo] = at[k % at.length]; p.arm(P[k % P.length]); p.castAt(la, lo); k++; }, 900); }); },
  micro: async page => { await page.evaluate(() => worldSim.flyToL(-5.2, true)); },
  space: async page => { await page.evaluate(() => { worldSim.micro.leavePerson(); worldSim.flyToL(10, true); }); },
};

async function measure(page, cdp) {
  await page.evaluate(() => { const p = window.__perf; p.t = []; p.own = 0; p.ownN = 0; p.cesium = 0; p.cesiumN = 0; p.gpu = 0; });
  if (CPU) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', {interval: 500}); await cdp.send('Profiler.start'); }
  await page.waitForTimeout(SECS * 1000);
  const r = await page.evaluate(() => { const p = window.__perf; return {t: p.t.slice(), own: p.own, cesium: p.cesium, cesiumN: p.cesiumN, gpu: p.gpu}; });
  let top = '';
  if (CPU) {
    const {profile} = await cdp.send('Profiler.stop');
    const self = {}, dt = profile.timeDeltas, total = dt.reduce((a, b) => a + b, 0);
    const byId = new Map(profile.nodes.map(n => [n.id, n]));
    profile.samples.forEach((id, i) => { const n = byId.get(id), f = n.callFrame; const k = `${f.functionName || '(anon)'}@${f.url.split('/').pop() || f.url}:${f.lineNumber}`; self[k] = (self[k] || 0) + (dt[i] || 0); });
    top = Object.entries(self).filter(([k]) => !/^\((idle|program|garbage collector)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 8)
      .map(([k, v]) => `${k} ${(100 * v / total).toFixed(1)}%`).join('\n        ');
    const gc = Object.entries(self).filter(([k]) => k.startsWith('(garbage collector)')).reduce((a, [, v]) => a + v, 0);
    const idle = Object.entries(self).filter(([k]) => k.startsWith('(idle)')).reduce((a, [, v]) => a + v, 0);
    top = `idle ${(100 * idle / total).toFixed(0)}%, GC ${(100 * gc / total).toFixed(1)}%\n        ${top}`;
  }
  // Frame timestamps, each once and in order (several callbacks share a frame's timestamp).
  const ts = [...new Set(r.t)].sort((a, b) => a - b);
  const gaps = ts.slice(1).map((t, i) => t - ts[i]).sort((a, b) => a - b);
  const q = f => gaps.length ? gaps[Math.min(gaps.length - 1, Math.floor(f * gaps.length))] : NaN;
  const n = Math.max(1, gaps.length);
  return {fps: ts.length > 1 ? 1000 * gaps.length / (ts.at(-1) - ts[0]) : 0, p50: q(0.5), p95: q(0.95), slow: 100 * gaps.filter(g => g > 33.4).length / n,
    // rafMs: every requestAnimationFrame callback, Cesium's render loop included; pageMs: without Cesium's render.
    cesiumMs: r.cesiumN ? r.cesium / r.cesiumN : 0, rafMs: r.own / n, pageMs: Math.max(0, (r.own - r.cesium) / n), gpuMs: r.cesiumN ? r.gpu / r.cesiumN : 0, top};
}

const devices = [['desktop', {viewport: {width: 1280, height: 800}}], ['iPhone', {viewport: {width: 402, height: 874}, deviceScaleFactor: 3, isMobile: true, hasTouch: true}]]
  .filter(([d]) => !process.env.PERF_DEVICES || process.env.PERF_DEVICES.split(',').includes(d));
console.log(`profiling ${url}${process.env.PERF_LOCAL ? ' with local prototype files' : ''}\nload average ${os.loadavg().map(x => x.toFixed(1)).join(' ')} on ${os.cpus().length} cores; ${SECS} s per view`);
const browser = await chromium.launch({args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']});
try {
  for (const [dev, opts] of devices) {
    const ctx = await browser.newContext(opts), page = await ctx.newPage();
    await page.addInitScript(probe);
    // PERF_LOCAL=1: the live page (its tiles key only works there) with this checkout's prototype files swapped in.
    if (process.env.PERF_LOCAL) await page.route(/\/prototype\/[^?]+\.(js|css|wasm|json|jpg|png)(\?|$)/, async route => {
      const rel = new URL(route.request().url()).pathname.split('/prototype/')[1], f = path.join(localRoot, rel);
      if (!f.startsWith(localRoot) || !fs.existsSync(f)) return route.continue();
      const type = {'.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png'}[path.extname(f)];
      return route.fulfill({status: 200, contentType: type, body: fs.readFileSync(f)});
    });
    const cdp = await ctx.newCDPSession(page);
    const u = new URL(url); u.searchParams.set('side', 'explore');
    await page.goto(u.href, {waitUntil: 'load'});
    await page.waitForFunction(() => globalThis.worldSim && worldSim.plague && worldSim.micro, null, {timeout: 90000});
    if (await page.locator('#welcome').isVisible()) await page.click('#welcome-explore');
    const gl = await page.evaluate(g => {
      const v = worldSim.viewer, s = v.scene, ctx = s.context._gl, p = window.__perf; let t0 = 0;
      s.preUpdate.addEventListener(() => { t0 = performance.now(); });
      s.postRender.addEventListener(() => { if (g) { const f = performance.now(); ctx.finish(); p.gpu += performance.now() - f; } p.cesium += performance.now() - t0; p.cesiumN++; });
      const dbg = ctx.getExtension('WEBGL_debug_renderer_info');
      return dbg ? ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER);
    }, GPU);
    console.log(`\n${dev} (${opts.viewport.width}x${opts.viewport.height} dpr ${opts.deviceScaleFactor || 1}), WebGL: ${gl}`);
    await page.waitForTimeout(8000); // first tiles
    for (const [name, go] of Object.entries(views)) {
      if (only && !only.includes(name)) continue;
      await page.evaluate(() => { window.__pan = false; clearInterval(window.__casts); });
      await go(page); await page.waitForTimeout(name === 'pan' ? 1500 : 6000); // let tiles and figures arrive
      const m = await measure(page, cdp);
      console.log(`  ${name.padEnd(8)} ${m.fps.toFixed(1).padStart(5)} fps  p50 ${m.p50.toFixed(1).padStart(5)} ms  p95 ${m.p95.toFixed(1).padStart(6)} ms  >33ms ${m.slow.toFixed(0).padStart(3)}%  cesium ${m.cesiumMs.toFixed(1).padStart(5)} ms  page ${m.pageMs.toFixed(1).padStart(5)} ms  all rAF ${m.rafMs.toFixed(1).padStart(5)} ms${GPU ? `  gpu-wait ${m.gpuMs.toFixed(1)} ms` : ''}`);
      const col = await page.evaluate(() => worldSim.collision ? [worldSim.collision.real, worldSim.collision.n, worldSim.collision.ms] : null);
      if (col) console.log(`        collision height asks: ${col[0]} real of ${col[1]} (since load), ${(col[2] / Math.max(1, col[0])).toFixed(1)} ms each`);
      const floor = name === 'pan' ? BUDGET.panFps : BUDGET.fps;
      if (GUARD && m.fps < floor) failures.push(`${dev} ${name}: ${m.fps.toFixed(1)} fps (budget ${floor})`);
      if (GUARD && m.slow > BUDGET.slowPct) failures.push(`${dev} ${name}: ${m.slow.toFixed(0)}% of frames over 33 ms (budget ${BUDGET.slowPct}%)`);
      if (m.top) console.log(`        ${m.top}`);
    }
    if (GUARD) {
      const col = await page.evaluate(() => {
        if (!worldSim.collision) return null;
        const tilesReady = !!(worldSim.globeLook?.ready || !worldSim.viewer.scene.globe.show || worldSim.collision.real > 0);
        return [worldSim.collision.real, worldSim.collision.n, !tilesReady];
      });
      if (!col) failures.push(`${dev}: the page has no camera-collision throttle (worldSim.collision)`);
      else if (col[2]) failures.push(`${dev}: the photoreal tiles never loaded (fallback globe still shown), so the numbers mean nothing`);
      else if (col[1] > 50 && col[0] / col[1] > BUDGET.collisionShare) failures.push(`${dev}: ${col[0]} of ${col[1]} camera-collision asks reached the tiles (budget ${100 * BUDGET.collisionShare}%)`);
    }
    await page.evaluate(() => worldSim.exitSpace?.());
    await ctx.close();
  }
} finally { await browser.close(); }
if (GUARD) { console.log(failures.length ? `\nFAIL\n  ${failures.join('\n  ')}` : '\nguard passed'); process.exit(failures.length ? 1 : 0); }
