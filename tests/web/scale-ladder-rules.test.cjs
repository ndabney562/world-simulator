const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..', '..');
let mod;

test.before(async () => {
  mod = await import(pathToFileURL(path.join(ROOT, 'web/prototype/scale-ladder-rules.js')).href);
});

test('SCALE_LADDER spans all 17 stops monotonically from Universe (>Earth) to Planck (<Cell)', () => {
  assert.equal(mod.SCALE_LADDER.length, 17);
  assert.equal(mod.SCALE_LADDER[0].id, 'universe');
  assert.equal(mod.SCALE_LADDER[0].layer, 'space');
  assert.equal(mod.SCALE_LADDER[16].id, 'planck');
  assert.equal(mod.SCALE_LADDER[16].layer, 'quantum');
  for (let i = 1; i < mod.SCALE_LADDER.length; i++) {
    assert.ok(
      mod.SCALE_LADDER[i].L < mod.SCALE_LADDER[i - 1].L,
      `stop ${mod.SCALE_LADDER[i].id} (${mod.SCALE_LADDER[i].L}) must be smaller than ${mod.SCALE_LADDER[i - 1].id} (${mod.SCALE_LADDER[i - 1].L})`,
    );
  }
});

test('stepScaleStop traverses all 17 stops end-to-end across every depth layer and clamps cleanly', () => {
  let layer = 'space';
  let L = 26.9;
  const visited = ['universe'];
  for (let i = 0; i < 20; i++) {
    const res = mod.stepScaleStop(layer, L, +1);
    if (!res.changed) break;
    layer = res.stop.layer;
    L = res.stop.L;
    visited.push(res.stop.id);
  }
  assert.equal(visited.length, 17);
  assert.equal(visited[0], 'universe');
  assert.equal(visited[visited.length - 1], 'planck');

  // Clamped at Planck
  const clampedDeep = mod.stepScaleStop('quantum', -34.8, +1);
  assert.equal(clampedDeep.changed, false);
  assert.equal(clampedDeep.stop.id, 'planck');

  // Stepping back out from Atom crosses into Cellular (Pathogen)
  const outFromDna = mod.stepScaleStop('quantum', -8.7, -1);
  assert.equal(outFromDna.stop.id, 'pathogen');
  assert.equal(outFromDna.layerChanged, true);

  // Clamped at Universe
  const clampedWide = mod.stepScaleStop('space', 26.9, -1);
  assert.equal(clampedWide.changed, false);
  assert.equal(clampedWide.stop.id, 'universe');
});

test('warpDirection distinguishes diving in, stepping out, and same-layer movement', () => {
  assert.equal(mod.warpDirection('earth', 'space'), 'out');
  assert.equal(mod.warpDirection('space', 'earth'), 'in');
  assert.equal(mod.warpDirection('earth', 'body'), 'in');
  assert.equal(mod.warpDirection('cellular', 'quantum'), 'in');
  assert.equal(mod.warpDirection('quantum', 'earth'), 'out');
  assert.equal(mod.warpDirection('earth', 'earth'), 'none');
});

test('scaleStepperState reports 1-indexed position, labels, and edge disable flags across 17 stops', () => {
  const top = mod.scaleStepperState('space', 26.9);
  assert.equal(top.index, 0);
  assert.equal(top.total, 17);
  assert.equal(top.canStepOut, false);
  assert.equal(top.canStepIn, true);
  assert.equal(top.inLabel, 'Cluster');
  assert.equal(top.badge, '1/17 · Universe');

  const mid = mod.scaleStepperState('earth', 7.12);
  assert.equal(mid.index, 5);
  assert.equal(mid.canStepOut, true);
  assert.equal(mid.canStepIn, true);
  assert.equal(mid.outLabel, 'Solar');
  assert.equal(mid.inLabel, 'City');
  assert.equal(mid.badge, '6/17 · Planet');

  const bot = mod.scaleStepperState('quantum', -34.8);
  assert.equal(bot.index, 16);
  assert.equal(bot.canStepOut, true);
  assert.equal(bot.canStepIn, false);
  assert.equal(bot.outLabel, 'Proton');
  assert.equal(bot.badge, '17/17 · Planck');
});

test('formatScaleOrder and scaleTransitionCue format readable scale-order cues across all 17 stops', () => {
  assert.equal(mod.formatScaleOrder(26.9), '10²⁷ m');
  assert.equal(mod.formatScaleOrder(13.1), '10¹³ m');
  assert.equal(mod.formatScaleOrder(7.12), '10⁷ m');
  assert.equal(mod.formatScaleOrder(-4.2), '10⁻⁴ m');
  assert.equal(mod.formatScaleOrder(-34.8), '10⁻³⁵ m');

  const toSpace = mod.scaleTransitionCue('earth', 7.12, 'space', 13.1);
  assert.equal(toSpace.direction, 'out');
  assert.equal(toSpace.layerChanged, true);
  assert.equal(toSpace.changed, true);
  assert.equal(toSpace.text, '↑ Solar · 10¹³ m');

  const toCell = mod.scaleTransitionCue('body', -0.38, 'cellular', -4.2);
  assert.equal(toCell.direction, 'in');
  assert.equal(toCell.layerChanged, true);
  assert.equal(toCell.text, '↓ Cell · 10⁻⁴ m');

  const sameLayerStep = mod.scaleTransitionCue('quantum', -10.2, 'quantum', -14.2);
  assert.equal(sameLayerStep.direction, 'in');
  assert.equal(sameLayerStep.layerChanged, false);
  assert.equal(sameLayerStep.changed, true);
  assert.equal(sameLayerStep.text, '↓ Nucleus · 10⁻¹⁴ m');

  const orbital = mod.scaleTransitionCue('earth', 7.12, 'space', 9.0);
  assert.equal(orbital.direction, 'out');
  assert.equal(orbital.label, 'Orbit');
  assert.equal(orbital.text, '↑ Orbit · 10⁹ m');

  const rapidReverse = mod.scaleTransitionCue('earth', 3.9, 'earth', 7.12);
  assert.equal(rapidReverse.direction, 'out');
  assert.equal(rapidReverse.changed, true);
  assert.equal(rapidReverse.text, '↑ Planet · 10⁷ m');
});

test('app.js, hud.js, index.html, and style.css wire #scale-warp transition, [/] keys, and touch 17-scale stepper', () => {
  const html = fs.readFileSync(path.join(ROOT, 'web/prototype/index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'web/prototype/style.css'), 'utf8');
  const hudCss = fs.readFileSync(path.join(ROOT, 'web/prototype/hud.css'), 'utf8');
  const app = fs.readFileSync(path.join(ROOT, 'web/prototype/app.js'), 'utf8');
  const hud = fs.readFileSync(path.join(ROOT, 'web/prototype/hud.js'), 'utf8');
  assert.ok(html.includes('id="scale-warp"') && html.includes('id="scale-warp-cue"'), 'index.html should mount #scale-warp and #scale-warp-cue');
  assert.ok(css.includes('#scale-warp') && css.includes('#scale-warp-cue') && css.includes('prefers-reduced-motion'), 'style.css should animate #scale-warp and #scale-warp-cue with reduced-motion guard');
  assert.ok(app.includes('scale-ladder-rules.js') && app.includes('scaleTransitionCue') && app.includes('stepScale(') && app.includes('scaleCursor'), 'app.js should wire scaleTransitionCue, stepScale, and scaleCursor');
  assert.ok(app.includes("enterLayer('space', {L: DEPTH_LAYERS.space.entryL})"), 'stepOut from Earth should frame Solar System entryL instead of empty void');
  assert.ok(hud.includes('scale-step-out') && hud.includes('scale-step-in') && hud.includes('scaleStepperState'), 'hud.js should mount touch 17-scale stepper controls in #scale-popover');
  assert.ok(hud.includes('fun-scale-all') && hud.includes('spStepPos.textContent !== st.badge'), 'hud.js should expose #fun-scale-all Crisis opener and diff-check aria-live badge updates');
  assert.ok(hudCss.includes('.sp-step-btn') && hudCss.includes('min-height: 44px') && hudCss.includes('max-height: calc(100vh - var(--ctx-b) - 16px)'), 'hud.css should keep 44px stepper buttons visible on short viewports');
});
