// Interactive Slice 1a Biome Flyer Challenge panel (#5, backed by Rust ws-exo in ws-wasm).
// Drives an animated 2D DPR-aware wind-tunnel canvas showing takeoff, power-exceeded slump,
// and thin-air stall wobble with zero external network calls after page load.
import {
  FLYER_FIXTURE,
  FLYER_PRESETS,
  applyFlyerInputs,
  createFlyerChallengeState,
  formatVerdictLabel,
  retryFlyerChallenge,
  verdictCoaching,
} from './biome-flyer-rules.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function mixRgb(a, b, t) {
  const r = Math.round(lerp(a[0], b[0], t));
  const g = Math.round(lerp(a[1], b[1], t));
  const bl = Math.round(lerp(a[2], b[2], t));
  return `rgb(${r}, ${g}, ${bl})`;
}

export function initBiomeFlyer({ container = document.body, evalFlyer, plague = null, sfx = null, onClose = null } = {}) {
  const panel = document.createElement('section');
  panel.id = 'biome-flyer-panel';
  panel.setAttribute('aria-label', 'Biome Flyer Challenge');
  panel.hidden = true;

  panel.innerHTML = `
    <div class="bf-head">
      <div class="bf-title-wrap">
        <p class="bf-eyebrow">EXOBIOME LAB · SLICE 1A</p>
        <h2 class="bf-title">Can this flyer lift off?</h2>
        <span class="bf-provenance" id="flyer-provenance">${FLYER_FIXTURE.provenance}</span>
      </div>
      <button id="flyer-close" class="bf-close" type="button" aria-label="Close Biome Flyer and return to Earth">← Earth</button>
    </div>

    <div class="bf-stage-wrap">
      <canvas id="flyer-canvas" aria-label="Animated wing flight physics chamber"></canvas>
      <span id="flyer-solved-badge" class="bf-badge-solved" hidden>Takeoff Achieved!</span>
      <button id="flyer-pause" class="bf-pause" type="button" aria-label="Pause animation">Pause</button>
    </div>

    <div class="bf-status-row">
      <span id="flyer-verdict" role="status" aria-live="polite" data-verdict="power_exceeded"></span>
      <button id="flyer-retry" type="button" title="Reset to starting high-g failure (2.00 g, 1.225 kg/m³)" aria-label="Retry challenge from starting high-gravity failure">Retry</button>
    </div>
    <p id="flyer-coach" class="bf-coach"></p>

    <div class="bf-presets" role="group" aria-label="Quick gravity and density presets"></div>

    <div class="bf-controls">
      <div class="bf-slider-group">
        <div class="bf-slider-head">
          <label for="flyer-g">Surface Gravity</label>
          <output id="flyer-g-out" for="flyer-g">2.00 g</output>
        </div>
        <input id="flyer-g" type="range" min="${FLYER_FIXTURE.minG}" max="${FLYER_FIXTURE.maxG}" step="0.05" value="${FLYER_FIXTURE.startG}">
      </div>
      <div class="bf-slider-group">
        <div class="bf-slider-head">
          <label for="flyer-rho">Air Density</label>
          <output id="flyer-rho-out" for="flyer-rho">1.225 kg/m³</output>
        </div>
        <input id="flyer-rho" type="range" min="${FLYER_FIXTURE.minRho}" max="${FLYER_FIXTURE.maxRho}" step="0.025" value="${FLYER_FIXTURE.startRho}">
      </div>
    </div>

    <div class="bf-meters">
      <div class="bf-meter" id="flyer-speed-wrap">
        <div class="bf-meter-head">
          <span id="flyer-speed-lbl">Stall speed</span>
          <span class="bf-meter-val" id="flyer-speed-val">0 / 12.0 m/s</span>
        </div>
        <div class="bf-bar-wrap" title="White tick marks the 12.0 m/s stall limit">
          <progress id="flyer-speed-meter" aria-labelledby="flyer-speed-lbl" max="24" value="0"></progress>
        </div>
      </div>
      <div class="bf-meter" id="flyer-power-wrap">
        <div class="bf-meter-head">
          <span id="flyer-power-lbl">Flight power</span>
          <span class="bf-meter-val" id="flyer-power-val">0 / 30.0 W</span>
        </div>
        <div class="bf-bar-wrap" title="White tick marks the 30.0 W aerobic power limit">
          <progress id="flyer-power-meter" aria-labelledby="flyer-power-lbl" max="60" value="0"></progress>
        </div>
      </div>
    </div>

    <div class="bf-meta">
      <span id="flyer-loading">Wing loading: 49.0 N/m²</span>
      <span>Deterministic ws-exo WASM</span>
    </div>
  `;

  container.append(panel);

  const canvas = panel.querySelector('#flyer-canvas');
  const ctx = canvas.getContext('2d');
  const gInput = panel.querySelector('#flyer-g');
  const rhoInput = panel.querySelector('#flyer-rho');
  const gOut = panel.querySelector('#flyer-g-out');
  const rhoOut = panel.querySelector('#flyer-rho-out');
  const verdictEl = panel.querySelector('#flyer-verdict');
  const coachEl = panel.querySelector('#flyer-coach');
  const retryBtn = panel.querySelector('#flyer-retry');
  const closeBtn = panel.querySelector('#flyer-close');
  const pauseBtn = panel.querySelector('#flyer-pause');
  const solvedBadge = panel.querySelector('#flyer-solved-badge');
  const presetsEl = panel.querySelector('.bf-presets');
  const speedWrap = panel.querySelector('#flyer-speed-wrap');
  const speedVal = panel.querySelector('#flyer-speed-val');
  const speedMeter = panel.querySelector('#flyer-speed-meter');
  const powerWrap = panel.querySelector('#flyer-power-wrap');
  const powerVal = panel.querySelector('#flyer-power-val');
  const powerMeter = panel.querySelector('#flyer-power-meter');
  const loadingEl = panel.querySelector('#flyer-loading');

  const presetBtns = new Map();
  for (const p of FLYER_PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'bf-preset';
    b.dataset.preset = p.id;
    b.textContent = p.label;
    b.title = p.note;
    b.addEventListener('click', e => {
      if (e.detail > 0) b.blur();
      updateInputs(p.g, p.rho);
    });
    presetsEl.append(b);
    presetBtns.set(p.id, b);
  }

  let state = createFlyerChallengeState(evalFlyer);
  let isOpen = false;
  let savedPlagueRate = null;
  let paused = false;
  plague?.onReset?.(() => { savedPlagueRate = null; });
  let rafId = 0;
  let lastTs = 0;
  let simTime = 0;
  let visualY = 0;
  let visualPitch = 0;
  let burstTimer = 0;
  const Sparks = [];
  const Streams = Array.from({ length: 24 }, (_, i) => ({
    x: (i * 0.173) % 1,
    y: 0.08 + ((i * 0.371) % 0.72),
    len: 0.05 + ((i * 0.029) % 0.08),
    phase: i * 1.1,
  }));

  const reducedMotionMq = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const prefersReduced = () => Boolean(reducedMotionMq?.matches);

  // Safari fallback: sync --attr-min, --attr-max, and --control-value on every update.
  function syncSliderCss(input, unit) {
    input.style.setProperty('--attr-min', input.min || '0');
    input.style.setProperty('--attr-max', input.max || '100');
    input.style.setProperty('--control-value', input.value);
    input.setAttribute('aria-valuetext', `${Number(input.value).toFixed(unit === 'g' ? 2 : 3)} ${unit === 'g' ? 'Earth g' : 'kg/m³'}`);
  }

  function spawnCelebrationBurst() {
    if (prefersReduced()) return;
    Sparks.length = 0;
    for (let i = 0; i < 18; i++) {
      const ang = (Math.PI * 2 * i) / 18;
      const spd = 0.25 + (i % 3) * 0.14;
      Sparks.push({ x: 0.5, y: 0.42, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 0.08, life: 1.0 });
    }
    burstTimer = 1.0;
  }

  function renderUI(prevVerdict = null) {
    const out = state.outcome;
    gInput.value = state.gEarth.toFixed(2);
    rhoInput.value = state.rhoAir.toFixed(3);
    syncSliderCss(gInput, 'g');
    syncSliderCss(rhoInput, 'kg/m³');

    gOut.textContent = `${state.gEarth.toFixed(2)} g`;
    rhoOut.textContent = `${state.rhoAir.toFixed(3)} kg/m³`;

    verdictEl.dataset.verdict = out.verdict;
    verdictEl.textContent = formatVerdictLabel(out.verdict);
    coachEl.textContent = verdictCoaching(out);
    // Show celebratory takeoff badge and sparks strictly while currently airborne.
    solvedBadge.hidden = !out.airborne;
    if (!out.airborne) {
      Sparks.length = 0;
      burstTimer = 0;
    }

    const speedOver = out.vMinMs > FLYER_FIXTURE.maxSpeedMs;
    const powerOver = out.pReqW > FLYER_FIXTURE.maxPowerW;
    const stallOnly = out.verdict === 'stall_exceeded';
    speedWrap.classList.toggle('over', speedOver && !stallOnly);
    speedWrap.classList.toggle('stall', speedOver && stallOnly);
    powerWrap.classList.toggle('over', powerOver);
    speedVal.textContent = `${out.vMinMs.toFixed(1)} / ${FLYER_FIXTURE.maxSpeedMs.toFixed(1)} m/s`;
    powerVal.textContent = `${out.pReqW.toFixed(1)} / ${FLYER_FIXTURE.maxPowerW.toFixed(1)} W`;
    speedMeter.value = clamp(out.vMinMs, 0, 24);
    powerMeter.value = clamp(out.pReqW, 0, 60);
    loadingEl.textContent = `Wing loading: ${out.wingLoadingNm2.toFixed(1)} N/m²`;

    for (const p of FLYER_PRESETS) {
      const b = presetBtns.get(p.id);
      const match = Math.abs(state.gEarth - p.g) < 0.03 && Math.abs(state.rhoAir - p.rho) < 0.03;
      b?.classList.toggle('active', match);
    }

    if (prevVerdict && prevVerdict !== 'airborne' && out.verdict === 'airborne') {
      spawnCelebrationBurst();
      sfx?.start?.();
      sfx?.cast?.('aid');
    }
    drawFrame(0);
  }

  function updateInputs(g, rho) {
    const prev = state.outcome.verdict;
    state = applyFlyerInputs(state, Number(g), Number(rho), evalFlyer);
    renderUI(prev);
  }

  function retry() {
    state = retryFlyerChallenge(evalFlyer);
    Sparks.length = 0;
    burstTimer = 0;
    visualY = 0;
    visualPitch = 0;
    renderUI(null);
  }

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { w: 0, h: 0 };
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w: rect.width, h: rect.height };
  }

  function drawWing(c, cx, cy, angle, span, fill, stroke) {
    c.save();
    c.translate(cx, cy);
    c.rotate(angle);
    c.beginPath();
    c.moveTo(0, 0);
    c.quadraticCurveTo(-span * 0.28, -span * 0.42, -span, -span * 0.14);
    c.quadraticCurveTo(-span * 0.62, span * 0.12, -span * 0.12, span * 0.14);
    c.closePath();
    c.fillStyle = fill;
    c.fill();
    c.lineWidth = 1.4;
    c.strokeStyle = stroke;
    c.stroke();
    c.restore();
  }

  function drawFrame(dt) {
    if (!ctx) return;
    const { w, h } = resizeCanvas();
    if (!w || !h) return;

    const out = state.outcome;
    const calm = paused || prefersReduced();
    if (!calm) simTime += dt;

    const rhoNorm = clamp((out.rhoClamped - FLYER_FIXTURE.minRho) / (FLYER_FIXTURE.maxRho - FLYER_FIXTURE.minRho), 0, 1);
    const gNorm = clamp((out.gClamped - FLYER_FIXTURE.minG) / (FLYER_FIXTURE.maxG - FLYER_FIXTURE.minG), 0, 1);
    const groundY = h - 30;

    // Sky shifts from dark exosphere (thin air) -> cobalt Earth -> dense amber-teal atmosphere
    const topCol = rhoNorm < 0.25
      ? mixRgb([5, 8, 20], [16, 40, 88], rhoNorm / 0.25)
      : mixRgb([16, 40, 88], [22, 68, 76], (rhoNorm - 0.25) / 0.75);
    const botCol = rhoNorm < 0.25
      ? mixRgb([14, 18, 36], [34, 72, 128], rhoNorm / 0.25)
      : mixRgb([34, 72, 128], [62, 108, 92], (rhoNorm - 0.25) / 0.75);
    const sky = ctx.createLinearGradient(0, 0, 0, groundY);
    sky.addColorStop(0, topCol);
    sky.addColorStop(1, botCol);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, groundY);

    // Subtle altitude ticks kept cleanly below the top-right Pause pill
    const topClear = 48;
    const midY = Math.round(lerp(topClear + 4, groundY - 14, 0.52));
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(8, midY);
    ctx.lineTo(w - 34, midY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.fillStyle = 'rgba(226,232,240,0.58)';
    ctx.font = '600 9px -apple-system, system-ui, sans-serif';
    ctx.textAlign = 'right';
    for (const [yy, lbl] of [[topClear + 6, '20m'], [midY, '10m'], [groundY - 20, '4m']]) {
      ctx.beginPath();
      ctx.moveTo(w - 10, yy);
      ctx.lineTo(w - 4, yy);
      ctx.stroke();
      ctx.fillText(lbl, w - 13, yy + 3);
    }

    // Drifting airflow streamlines scaled by air density and required stall speed
    const flowSpeed = calm ? 0 : 0.16 + clamp(out.vMinMs / 24, 0.08, 1.35) * 0.55;
    const streamAlpha = 0.08 + rhoNorm * 0.36;
    const visibleStreams = Math.max(4, Math.round(4 + rhoNorm * (Streams.length - 4)));
    ctx.lineCap = 'round';
    for (let i = 0; i < visibleStreams; i++) {
      const s = Streams[i];
      if (!calm) {
        s.x -= flowSpeed * dt;
        if (s.x + s.len < 0) s.x = 1.04;
      }
      const sx = s.x * w;
      const sy = s.y * groundY;
      ctx.strokeStyle = out.verdict === 'stall_exceeded'
        ? `rgba(251, 191, 36, ${streamAlpha * 0.85})`
        : `rgba(186, 230, 253, ${streamAlpha})`;
      ctx.lineWidth = 1 + rhoNorm * 1.4;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + s.len * w, sy + (out.verdict === 'stall_exceeded' ? Math.sin(simTime * 8 + s.phase) * 3 : 0));
      ctx.stroke();
    }

    // Ground plane
    const gGrad = ctx.createLinearGradient(0, groundY, 0, h);
    gGrad.addColorStop(0, mixRgb([36, 48, 66], [56, 44, 38], gNorm));
    gGrad.addColorStop(1, '#090d16');
    ctx.fillStyle = gGrad;
    ctx.fillRect(0, groundY, w, h - groundY);
    ctx.strokeStyle = out.airborne ? 'rgba(52, 211, 153, 0.5)' : 'rgba(251, 113, 133, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    ctx.lineTo(w, groundY);
    ctx.stroke();

    // Target lift height & attitude from authoritative Rust outcome
    const marginPower = clamp(1 - out.pReqW / FLYER_FIXTURE.maxPowerW, 0, 1);
    const marginSpeed = clamp(1 - out.vMinMs / FLYER_FIXTURE.maxSpeedMs, 0, 1);
    let targetY = groundY - 17;
    let targetPitch = 0.04;
    let flapAngle = -0.25;
    if (out.verdict === 'airborne') {
      const liftFrac = 0.42 + (marginPower * 0.55 + marginSpeed * 0.45) * 0.40;
      const bob = calm ? 0 : Math.sin(simTime * 2.8) * 6;
      targetY = groundY - liftFrac * (groundY - 46) + bob;
      targetPitch = calm ? -0.06 : -0.06 + Math.cos(simTime * 2.8) * 0.05;
      const flapFreq = 5.5 + clamp(out.vMinMs / 4, 1.5, 5.0);
      flapAngle = calm ? 0.32 : Math.sin(simTime * flapFreq) * 0.72 + 0.08;
    } else if (out.verdict === 'power_exceeded') {
      const strainHop = calm ? 0 : Math.max(0, Math.sin(simTime * 3.1)) * 3.5;
      targetY = groundY - 14 - strainHop;
      targetPitch = 0.08;
      flapAngle = calm ? -0.35 : -0.22 + Math.sin(simTime * 11) * 0.16;
    } else if (out.verdict === 'stall_exceeded') {
      const wobble = calm ? 0 : Math.sin(simTime * 9.5) * 4;
      targetY = groundY - 26 + wobble;
      targetPitch = calm ? 0.42 : 0.42 + Math.sin(simTime * 7.2) * 0.12;
      flapAngle = calm ? -0.1 : Math.sin(simTime * 14) * 0.42;
    } else {
      targetY = groundY - 13;
      targetPitch = calm ? 0.24 : 0.24 + Math.sin(simTime * 13) * 0.06;
      flapAngle = calm ? -0.45 : -0.36 + Math.sin(simTime * 15) * 0.1;
    }

    const blend = calm || dt === 0 ? 1 : clamp(dt * 8, 0, 1);
    visualY = visualY === 0 ? targetY : lerp(visualY, targetY, blend);
    visualPitch = lerp(visualPitch, targetPitch, blend);

    const cx = w * 0.5;
    const altFrac = clamp((groundY - visualY) / (groundY - 20), 0, 1);

    // Contact shadow shrinks as flyer lifts off
    ctx.fillStyle = out.airborne
      ? `rgba(16, 185, 129, ${0.26 * (1 - altFrac * 0.55)})`
      : 'rgba(0, 0, 0, 0.56)';
    ctx.beginPath();
    ctx.ellipse(cx, groundY + 4, lerp(36, 18, altFrac), lerp(6.5, 3, altFrac), 0, 0, Math.PI * 2);
    ctx.fill();

    // Force vectors: Gravity g↓ (always) and Lift L↑ (when airborne or attempting stall)
    const gx = 28;
    const gLen = 14 + gNorm * 34;
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.86)';
    ctx.fillStyle = 'rgba(251, 113, 133, 0.86)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(gx, groundY - 56);
    ctx.lineTo(gx, groundY - 56 + gLen);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(gx - 4, groundY - 58 + gLen);
    ctx.lineTo(gx + 4, groundY - 58 + gLen);
    ctx.lineTo(gx, groundY - 50 + gLen);
    ctx.closePath();
    ctx.fill();
    ctx.font = '700 9.5px -apple-system, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`g ${out.gClamped.toFixed(2)}`, gx + 8, groundY - 44);

    // Flyer body + articulated near/far wings
    ctx.save();
    ctx.translate(cx, visualY);
    if (out.airborne) {
      const aura = ctx.createRadialGradient(0, 0, 6, 0, 0, 48);
      aura.addColorStop(0, 'rgba(52, 211, 153, 0.28)');
      aura.addColorStop(1, 'rgba(52, 211, 153, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, 48, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.rotate(visualPitch);

    const accentFill = out.airborne ? '#34d399' : out.verdict === 'stall_exceeded' ? '#fbbf24' : '#fb7185';
    const wingDark = out.airborne ? '#065f46' : out.verdict === 'stall_exceeded' ? '#92400e' : '#7f1d1d';
    const wingLight = out.airborne ? '#6ee7b7' : out.verdict === 'stall_exceeded' ? '#fde68a' : '#fda4af';

    // Slipstream wake arcs behind airborne flyer
    if (out.airborne && !calm) {
      ctx.strokeStyle = 'rgba(110, 231, 183, 0.35)';
      ctx.lineWidth = 1.6;
      for (let k = 0; k < 2; k++) {
        const yOff = k === 0 ? -8 : 8;
        ctx.beginPath();
        ctx.moveTo(-22, yOff);
        ctx.quadraticCurveTo(-52, yOff + Math.sin(simTime * 9 + k) * 5, -84, yOff + (k === 0 ? -4 : 4));
        ctx.stroke();
      }
    }

    // Far wing
    drawWing(ctx, -2, -4, -flapAngle * 0.85 - 0.18, 46, wingDark, 'rgba(255,255,255,0.22)');

    // Tail fan
    ctx.fillStyle = wingDark;
    ctx.beginPath();
    ctx.moveTo(-22, 0);
    ctx.lineTo(-42, -9);
    ctx.lineTo(-44, 6);
    ctx.closePath();
    ctx.fill();

    // Streamlined fuselage torso
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.ellipse(0, 0, 24, 10.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Power core stripe (pulses red on power overload)
    ctx.fillStyle = accentFill;
    ctx.globalAlpha = out.verdict === 'power_exceeded' || out.verdict === 'both_exceeded'
      ? (calm ? 0.9 : 0.55 + Math.abs(Math.sin(simTime * 7)) * 0.45)
      : 0.92;
    ctx.beginPath();
    ctx.ellipse(2, 1.5, 11, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Head + beak + eye glint
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(23, -3, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.moveTo(29, -5);
    ctx.lineTo(39, -1);
    ctx.lineTo(29, 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(25, -4.5, 1.7, 0, Math.PI * 2);
    ctx.fill();

    // Near wing
    drawWing(ctx, -4, 0, flapAngle - 0.12, 52, wingLight, 'rgba(15,23,42,0.45)');
    ctx.restore();

    // Celebratory emerald takeoff burst sparks
    if (burstTimer > 0 && !calm) {
      burstTimer = Math.max(0, burstTimer - dt);
      for (const sp of Sparks) {
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vy += 0.35 * dt;
        sp.life = Math.max(0, sp.life - dt * 1.15);
        if (sp.life <= 0) continue;
        ctx.fillStyle = `rgba(110, 231, 183, ${sp.life})`;
        ctx.beginPath();
        ctx.arc(sp.x * w, sp.y * groundY, 2.8 * sp.life + 1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Top-left live density label inside canvas
    ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.font = '650 10px -apple-system, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`ρ ${out.rhoClamped.toFixed(3)} kg/m³ · O₂ 21%`, 10, groundY + 18);
    ctx.textAlign = 'right';
    ctx.fillText(out.airborne ? 'LIFT > WEIGHT' : out.verdict === 'stall_exceeded' ? 'STALL TURBULENCE' : 'POWER LIMIT', w - 10, groundY + 18);
  }

  function loop(ts) {
    if (!isOpen) { rafId = 0; return; }
    const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0;
    lastTs = ts;
    drawFrame(dt);
    rafId = requestAnimationFrame(loop);
  }

  function open() {
    if (isOpen) return;
    isOpen = true;
    // Freeze the running world outbreak while the modal lab hides the crisis UI.
    if (plague && !plague.paused) {
      savedPlagueRate = plague.rate;
      plague.setRate(0);
    } else {
      savedPlagueRate = null;
    }
    panel.hidden = false;
    document.body.classList.add('biome-flyer-open');
    lastTs = 0;
    renderUI(null);
    if (!rafId) rafId = requestAnimationFrame(loop);
  }

  function close({ notify = true } = {}) {
    if (!isOpen) return;
    isOpen = false;
    panel.hidden = true;
    document.body.classList.remove('biome-flyer-open');
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    // Restore the exact pre-open speed on every close path without resuming a manually paused sim.
    if (savedPlagueRate !== null && plague) {
      const rate = savedPlagueRate;
      savedPlagueRate = null;
      plague.setRate(rate);
    }
    if (notify && typeof onClose === 'function') onClose();
  }

  gInput.addEventListener('input', () => updateInputs(gInput.value, rhoInput.value));
  rhoInput.addEventListener('input', () => updateInputs(gInput.value, rhoInput.value));
  retryBtn.addEventListener('click', retry);
  closeBtn.addEventListener('click', () => close());
  pauseBtn.addEventListener('click', () => {
    paused = !paused;
    pauseBtn.textContent = paused ? 'Play' : 'Pause';
    pauseBtn.setAttribute('aria-label', paused ? 'Play animation' : 'Pause animation');
  });
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && isOpen) {
      e.stopPropagation();
      close();
    }
  });
  addEventListener('resize', () => { if (isOpen) drawFrame(0); });

  renderUI(null);

  return {
    open,
    close,
    retry,
    setInputs: updateInputs,
    get isOpen() { return isOpen; },
    getState: () => state,
  };
}
