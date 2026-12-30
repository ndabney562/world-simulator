// Live World Physics & Biome Flyer dock — integrated directly into World Simulator's 3D globe,
// elevation air density, Space planets, and Rust outbreak/habitability simulation.
import {
  FLYER_FIXTURE,
  FLYER_PRESETS,
  SPACE_BODY_PHYSICS,
  formatAirTravel,
  formatHabitability,
  formatVerdictLabel,
  isEarthBaseline,
  isPresetMatch,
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

export function initBiomeFlyer({
  container = document.body,
  evalFlyer,
  setPlanetEnv = null,
  getPlanetEnv = null,
  airDensityAtElevation = null,
  sfx = null,
  onOpen = null,
  onClose = null,
  onPhysicsChange = null,
  onFlyToSite = null,
  onReturnOrbit = null,
  onVisitSpace = null,
} = {}) {
  const panel = document.createElement('section');
  panel.id = 'biome-flyer-panel';
  panel.setAttribute('aria-label', 'Planet Physics and Biome Flyer Dock');
  panel.hidden = true;

  panel.innerHTML = `
    <div class="bf-head">
      <div class="bf-head-top">
        <span id="flyer-verdict" role="status" aria-live="polite" data-verdict="airborne">AIRBORNE</span>
        <div class="bf-head-actions">
          <button id="flyer-retry" type="button" title="Reset planet gravity and atmosphere to Earth baseline (1.00 g, 1.225 kg/m³)" aria-label="Reset planet physics to Earth baseline">↺</button>
          <button id="flyer-close" class="bf-close" type="button" aria-label="Close Planet Physics dock">✕</button>
        </div>
      </div>
      <div class="bf-badges">
        <span id="flyer-world-impact" class="bf-impact" data-tone="ok">Breathable · Air ×1.00</span>
        <span class="bf-location" id="flyer-location">Lisbon · 15 m</span>
        <button id="flyer-space" class="bf-space-btn" type="button" hidden aria-label="View planet in 3D Space">Space</button>
      </div>
    </div>

    <div class="bf-presets" role="group" aria-label="World and altitude presets"></div>

    <div class="bf-controls">
      <div class="bf-slider-group">
        <div class="bf-slider-head">
          <label for="flyer-g">Gravity</label>
          <output id="flyer-g-out" for="flyer-g">1.00 g</output>
        </div>
        <input id="flyer-g" type="range" min="${FLYER_FIXTURE.minG}" max="${FLYER_FIXTURE.maxG}" step="0.01" value="${FLYER_FIXTURE.startG}">
      </div>
      <div class="bf-slider-group">
        <div class="bf-slider-head">
          <label for="flyer-rho">Air Density</label>
          <output id="flyer-rho-out" for="flyer-rho">1.225 kg/m³</output>
        </div>
        <input id="flyer-rho" type="range" min="${FLYER_FIXTURE.minRho}" max="${FLYER_FIXTURE.maxRho}" step="0.025" value="${FLYER_FIXTURE.startRho}">
      </div>
    </div>

    <div class="bf-summary-bar">
      <div class="bf-summary-copy">
        <span id="flyer-summary" class="bf-summary-text">7.6/12 m/s · 20/30 W</span>
        <span class="bf-provenance" id="flyer-provenance">${FLYER_FIXTURE.provenance}</span>
      </div>
      <button id="flyer-details-toggle" class="bf-details-btn" type="button" aria-expanded="false" aria-controls="flyer-details">Details ▾</button>
    </div>

    <div id="flyer-details" class="bf-details" hidden>
      <div class="bf-stage-wrap">
        <canvas id="flyer-canvas" aria-label="Live airflow and lift telemetry strip"></canvas>
        <span id="flyer-solved-badge" class="bf-badge-solved" data-verdict="airborne">Lift > Weight</span>
        <button id="flyer-pause" class="bf-pause" type="button" aria-label="Pause animation">Pause</button>
      </div>
      <p id="flyer-coach" class="bf-coach"></p>
      <div class="bf-meters">
        <div class="bf-meter" id="flyer-speed-wrap">
          <div class="bf-meter-head">
            <span id="flyer-speed-lbl">Stall speed</span>
            <span class="bf-meter-val" id="flyer-speed-val">7.6 / 12.0 m/s</span>
          </div>
          <div class="bf-bar-wrap" title="White tick marks the 12.0 m/s stall ceiling">
            <progress id="flyer-speed-meter" aria-labelledby="flyer-speed-lbl" max="24" value="7.6"></progress>
          </div>
        </div>
        <div class="bf-meter" id="flyer-power-wrap">
          <div class="bf-meter-head">
            <span id="flyer-power-lbl">Flight power</span>
            <span class="bf-meter-val" id="flyer-power-val">20.0 / 30.0 W</span>
          </div>
          <div class="bf-bar-wrap" title="White tick marks the 30.0 W aerobic power limit">
            <progress id="flyer-power-meter" aria-labelledby="flyer-power-lbl" max="60" value="20"></progress>
          </div>
        </div>
      </div>
      <div class="bf-meta">
        <span id="flyer-loading">Wing loading: 49.0 N/m²</span>
        <span id="flyer-local-rho">Local ρ: 1.223 kg/m³</span>
      </div>
    </div>
  `;

  container.append(panel);

  const canvas = panel.querySelector('#flyer-canvas');
  const ctx = canvas.getContext('2d');
  const gInput = panel.querySelector('#flyer-g');
  const rhoInput = panel.querySelector('#flyer-rho');
  const gOut = panel.querySelector('#flyer-g-out');
  const rhoOut = panel.querySelector('#flyer-rho-out');
  const locationEl = panel.querySelector('#flyer-location');
  const verdictEl = panel.querySelector('#flyer-verdict');
  const impactEl = panel.querySelector('#flyer-world-impact');
  const coachEl = panel.querySelector('#flyer-coach');
  const retryBtn = panel.querySelector('#flyer-retry');
  const closeBtn = panel.querySelector('#flyer-close');
  const spaceBtn = panel.querySelector('#flyer-space');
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
  const localRhoEl = panel.querySelector('#flyer-local-rho');
  const summaryEl = panel.querySelector('#flyer-summary');
  const detailsEl = panel.querySelector('#flyer-details');
  const detailsToggle = panel.querySelector('#flyer-details-toggle');
  let detailsOpen = false;
  detailsToggle.addEventListener('click', () => {
    detailsOpen = !detailsOpen;
    detailsEl.hidden = !detailsOpen;
    detailsToggle.setAttribute('aria-expanded', String(detailsOpen));
    detailsToggle.textContent = detailsOpen ? 'Details ▴' : 'Details ▾';
    if (detailsOpen) drawFrame(0);
  });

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
      applyPreset(p);
    });
    presetsEl.append(b);
    presetBtns.set(p.id, b);
  }

  let isOpen = false;
  let paused = false;
  let rafId = 0;
  let lastTs = 0;
  let simTime = 0;
  let visualY = 0.72;
  let burstTimer = 0;
  let activeSpaceBody = null;
  let currentSpaceTarget = null;
  let location = { placeName: 'Lisbon', lat: 38.7223, lon: -9.1393, elevationM: 15, spaceBody: null };

  const computeLocalRho = (seaRho, elevM) => {
    if (location.spaceBody && location.spaceBody !== 'Earth') return seaRho;
    if (typeof airDensityAtElevation === 'function') return airDensityAtElevation(seaRho, elevM);
    return clamp(seaRho * Math.exp(-Math.max(-500, Math.min(20000, elevM)) / FLYER_FIXTURE.scaleHeightM), FLYER_FIXTURE.minRho, FLYER_FIXTURE.maxRho);
  };

  let planetCoupling = typeof getPlanetEnv === 'function'
    ? getPlanetEnv()
    : evalFlyer(FLYER_FIXTURE.earthG, FLYER_FIXTURE.earthRho);
  let localRho = computeLocalRho(planetCoupling.rhoClamped, location.elevationM);
  let localOutcome = evalFlyer(planetCoupling.gClamped, localRho);

  const reducedMotionMq = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const Sparks = [];

  function syncRangeVars(input, unit) {
    input.style.setProperty('--attr-min', input.min || '0');
    input.style.setProperty('--attr-max', input.max || '100');
    input.style.setProperty('--control-value', input.value);
    input.setAttribute('aria-valuetext', `${Number(input.value).toFixed(unit === 'g' ? 2 : 3)} ${unit === 'g' ? 'Earth g' : 'kg/m³'}`);
  }

  function triggerTakeoffBurst() {
    burstTimer = 1.0;
    Sparks.length = 0;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      Sparks.push({ x: 0.5, y: 0.45, vx: Math.cos(a) * (0.25 + (i % 3) * 0.14), vy: Math.sin(a) * (0.22 + (i % 2) * 0.14) - 0.1, life: 1 });
    }
    sfx?.cast?.('aid');
  }

  function emitPhysicsChange() {
    if (typeof onPhysicsChange === 'function') {
      onPhysicsChange({
        gEarth: planetCoupling.gClamped,
        rhoAir: planetCoupling.rhoClamped,
        localRho,
        planetCoupling,
        localOutcome,
        location: { ...location },
        isEarthBaseline: isEarthBaseline(planetCoupling.gClamped, planetCoupling.rhoClamped),
      });
    }
  }

  function renderUI(prevVerdict) {
    const out = localOutcome;
    const g = planetCoupling.gClamped;
    const rho = planetCoupling.rhoClamped;
    gInput.value = String(g);
    rhoInput.value = String(rho);
    syncRangeVars(gInput, 'g');
    syncRangeVars(rhoInput, 'rho');
    gOut.textContent = `${g.toFixed(2)} g`;
    rhoOut.textContent = `${rho.toFixed(3)} kg/m³`;

    locationEl.textContent = location.spaceBody && location.spaceBody !== 'Earth'
      ? `${location.placeName} · Space`
      : activeSpaceBody && activeSpaceBody !== 'Earth'
        ? `${SPACE_BODY_PHYSICS[activeSpaceBody]?.label || activeSpaceBody} Physics`
        : `${location.placeName} · ${Math.round(location.elevationM).toLocaleString()} m`;

    verdictEl.textContent = formatVerdictLabel(out.verdict);
    verdictEl.dataset.verdict = out.verdict;

    const hab = formatHabitability(planetCoupling.habitability);
    impactEl.textContent = `${hab.label} · ${formatAirTravel(planetCoupling.airSpreadMultiplier)}`;
    impactEl.dataset.tone = hab.tone;

    coachEl.textContent = verdictCoaching(out, planetCoupling, location.placeName);
    solvedBadge.hidden = false;
    solvedBadge.dataset.verdict = out.verdict;
    solvedBadge.textContent = out.airborne ? 'Lift > Weight' : out.verdict === 'stall_exceeded' ? 'Stall Warning' : 'Power Limit';
    if (!out.airborne) {
      burstTimer = 0;
      Sparks.length = 0;
    }

    const vOver = out.vMinMs > FLYER_FIXTURE.maxSpeedMs;
    const pOver = out.pReqW > FLYER_FIXTURE.maxPowerW;
    speedVal.textContent = `${out.vMinMs.toFixed(1)} / 12.0 m/s`;
    speedMeter.value = clamp(out.vMinMs, 0, 24);
    speedWrap.classList.toggle('over', vOver && pOver);
    speedWrap.classList.toggle('stall', vOver && !pOver);

    powerVal.textContent = `${out.pReqW.toFixed(1)} / 30.0 W`;
    powerMeter.value = clamp(out.pReqW, 0, 60);
    powerWrap.classList.toggle('over', pOver);

    loadingEl.textContent = `Wing loading: ${out.wingLoadingNm2.toFixed(1)} N/m²`;
    localRhoEl.textContent = location.elevationM >= 200 && (!location.spaceBody || location.spaceBody === 'Earth')
      ? `Local ρ (${Math.round(location.elevationM).toLocaleString()} m): ${localRho.toFixed(3)} kg/m³`
      : `Local ρ: ${localRho.toFixed(3)} kg/m³`;
    summaryEl.textContent = `${out.vMinMs.toFixed(1)}/12 m/s · ${out.pReqW.toFixed(0)}/30 W`;

    currentSpaceTarget = null;
    for (const p of FLYER_PRESETS) {
      const btn = presetBtns.get(p.id);
      if (!btn) continue;
      const match = isPresetMatch(p, g, rho, location.placeName);
      btn.classList.toggle('active', match);
      if (match && p.spaceBody && p.spaceBody !== 'Earth') currentSpaceTarget = p.spaceBody;
    }
    if (activeSpaceBody && activeSpaceBody !== 'Earth') currentSpaceTarget = activeSpaceBody;
    spaceBtn.hidden = !currentSpaceTarget;
    if (currentSpaceTarget) {
      spaceBtn.textContent = currentSpaceTarget === 'Saturn' ? 'Space · Titan' : `Space · ${currentSpaceTarget}`;
    }

    if (prevVerdict && prevVerdict !== 'airborne' && out.verdict === 'airborne') {
      triggerTakeoffBurst();
    }
  }

  function recompute(gVal, rhoVal, { commitSim = true, prevVerdict = localOutcome?.verdict } = {}) {
    if (commitSim && typeof setPlanetEnv === 'function') {
      planetCoupling = setPlanetEnv(gVal, rhoVal);
    } else {
      planetCoupling = evalFlyer(gVal, rhoVal);
    }
    localRho = computeLocalRho(planetCoupling.rhoClamped, location.elevationM);
    localOutcome = evalFlyer(planetCoupling.gClamped, localRho);
    renderUI(prevVerdict);
    emitPhysicsChange();
    if (isOpen) drawFrame(0);
    return { planetCoupling, localOutcome };
  }

  function updateInputs(gVal, rhoVal, opts = {}) {
    if (!opts.keepSpaceBody) {
      activeSpaceBody = null;
      if (location.spaceBody) {
        location = { placeName: 'Lisbon', lat: 38.7223, lon: -9.1393, elevationM: 15, spaceBody: null };
      }
    }
    return recompute(Number(gVal), Number(rhoVal), { commitSim: true });
  }

  function applyPreset(p) {
    if (p.earthSite) {
      activeSpaceBody = null;
      location = {
        placeName: p.earthSite.name,
        lat: p.earthSite.lat,
        lon: p.earthSite.lon,
        elevationM: p.earthSite.elevationM,
        spaceBody: null,
      };
      if (typeof onFlyToSite === 'function') onFlyToSite(p.earthSite);
      recompute(p.g, p.rho, { commitSim: true });
      return;
    }
    if (p.id === 'earth') {
      activeSpaceBody = null;
      location = { placeName: 'Lisbon', lat: 38.7223, lon: -9.1393, elevationM: 15, spaceBody: null };
      if (typeof onReturnOrbit === 'function') onReturnOrbit();
      recompute(p.g, p.rho, { commitSim: true });
      return;
    }
    activeSpaceBody = p.spaceBody || null;
    location = { placeName: 'Lisbon', lat: 38.7223, lon: -9.1393, elevationM: 15, spaceBody: null };
    if (typeof onReturnOrbit === 'function') onReturnOrbit();
    recompute(p.g, p.rho, { commitSim: true });
  }

  function resetEarth() {
    activeSpaceBody = null;
    const leavePinned = location.placeName === 'Mt. Everest' || !!location.spaceBody;
    if (leavePinned) {
      location = { placeName: 'Lisbon', lat: 38.7223, lon: -9.1393, elevationM: 15, spaceBody: null };
      if (typeof onReturnOrbit === 'function') onReturnOrbit();
    }
    burstTimer = 0;
    Sparks.length = 0;
    return recompute(FLYER_FIXTURE.earthG, FLYER_FIXTURE.earthRho, { commitSim: true, prevVerdict: null });
  }

  function syncLocation(nextLoc) {
    if (!nextLoc) return;
    location = {
      placeName: nextLoc.placeName || location.placeName,
      lat: Number.isFinite(nextLoc.lat) ? nextLoc.lat : location.lat,
      lon: Number.isFinite(nextLoc.lon) ? nextLoc.lon : location.lon,
      elevationM: Number.isFinite(nextLoc.elevationM) ? nextLoc.elevationM : location.elevationM,
      spaceBody: nextLoc.spaceBody ?? null,
    };
    localRho = computeLocalRho(planetCoupling.rhoClamped, location.elevationM);
    localOutcome = evalFlyer(planetCoupling.gClamped, localRho);
    renderUI(null);
    emitPhysicsChange();
    if (isOpen) drawFrame(0);
  }

  function syncSpaceBody(bodyName, { apply = false } = {}) {
    const spec = SPACE_BODY_PHYSICS[bodyName];
    if (!spec) {
      activeSpaceBody = null;
      return null;
    }
    if (apply || isOpen) {
      activeSpaceBody = bodyName;
      location = {
        placeName: spec.label,
        lat: location.lat,
        lon: location.lon,
        elevationM: 0,
        spaceBody: bodyName,
      };
      recompute(spec.g, spec.rho, { commitSim: true });
    }
    return spec;
  }

  function syncFromSim() {
    if (typeof getPlanetEnv !== 'function') return;
    activeSpaceBody = null;
    if (location.spaceBody) {
      location = { placeName: 'Lisbon', lat: 38.7223, lon: -9.1393, elevationM: 15, spaceBody: null };
    }
    planetCoupling = getPlanetEnv();
    localRho = computeLocalRho(planetCoupling.rhoClamped, location.elevationM);
    localOutcome = evalFlyer(planetCoupling.gClamped, localRho);
    renderUI(null);
    emitPhysicsChange();
    if (isOpen) drawFrame(0);
  }

  function drawWing(c, x, y, angle, length, fill, stroke) {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.beginPath();
    c.moveTo(0, 0);
    c.quadraticCurveTo(length * 0.45, -length * 0.28, length, -length * 0.08);
    c.quadraticCurveTo(length * 0.55, length * 0.14, 0, 5);
    c.closePath();
    c.fillStyle = fill;
    c.fill();
    c.strokeStyle = stroke;
    c.lineWidth = 1.1;
    c.stroke();
    c.restore();
  }

  function drawFrame(dt) {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const w = Math.max(220, Math.round(rect.width || 320));
    const h = Math.max(66, Math.round(rect.height || 82));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const out = localOutcome;
    const calm = paused || !!reducedMotionMq?.matches;
    if (!calm) simTime += dt;

    const targetY = out.airborne ? 0.68 : out.verdict === 'stall_exceeded' ? 0.28 : 0.06;
    visualY = lerp(visualY, targetY, dt ? Math.min(1, dt * 6.5) : 1);

    const rhoNorm = clamp((Math.log(out.rhoClamped) - Math.log(FLYER_FIXTURE.minRho))
      / (Math.log(FLYER_FIXTURE.maxRho) - Math.log(FLYER_FIXTURE.minRho)), 0, 1);
    const skyTop = mixRgb([6, 9, 20], [18, 72, 118], rhoNorm);
    const skyBot = mixRgb([12, 18, 36], [56, 152, 188], rhoNorm);
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, skyTop);
    grad.addColorStop(0.8, skyBot);
    grad.addColorStop(1, '#0b1220');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const groundY = h - 14;
    // Wind streamlines driven by local stall speed & density
    const windSpeed = 28 + clamp(out.vMinMs, 3, 28) * 3.8;
    const lineCount = Math.round(3 + rhoNorm * 7);
    ctx.strokeStyle = out.airborne
      ? `rgba(110, 231, 183, ${0.14 + rhoNorm * 0.25})`
      : out.verdict === 'stall_exceeded'
        ? `rgba(251, 191, 36, ${0.16 + rhoNorm * 0.2})`
        : `rgba(148, 197, 255, ${0.12 + rhoNorm * 0.22})`;
    ctx.lineWidth = 1.1;
    for (let i = 0; i < lineCount; i++) {
      const y = 10 + ((groundY - 16) * (i + 0.5)) / lineCount;
      const len = 24 + (i % 3) * 14;
      const span = w + len + 40;
      const x = w + 20 - (((simTime * windSpeed + i * 71) % span));
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len, y);
      ctx.stroke();
    }

    // Ground strip
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, groundY, w, h - groundY);
    ctx.strokeStyle = out.airborne ? 'rgba(52, 211, 153, 0.45)' : 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    ctx.lineTo(w, groundY);
    ctx.stroke();

    const cx = w * 0.5;
    const bob = calm ? 0 : out.airborne ? Math.sin(simTime * 3.2) * 3.5 : out.verdict === 'stall_exceeded' ? Math.sin(simTime * 11) * 3 : 0;
    const cy = lerp(groundY - 9, 24, visualY) + bob;
    const pitch = out.airborne
      ? (calm ? -0.05 : Math.sin(simTime * 2.2) * 0.06 - 0.04)
      : out.verdict === 'stall_exceeded'
        ? (calm ? 0.24 : 0.22 + Math.sin(simTime * 12) * 0.16)
        : 0.1;
    const flapFreq = out.airborne ? 5.6 : out.verdict === 'stall_exceeded' ? 12.0 : 2.1;
    const flapAmp = out.airborne ? 0.55 : out.verdict === 'stall_exceeded' ? 0.26 : 0.09;
    const flapAngle = calm ? -0.22 : Math.sin(simTime * flapFreq) * flapAmp - 0.18;

    const wingMain = out.airborne ? '#34d399' : out.verdict === 'stall_exceeded' ? '#fbbf24' : '#f43f5e';
    const wingLight = out.airborne ? '#a7f3d0' : out.verdict === 'stall_exceeded' ? '#fde68a' : '#fda4af';

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(pitch);
    drawWing(ctx, -4, -1, -flapAngle * 0.8 - 0.22, 34, wingMain, 'rgba(15,23,42,0.5)');
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.ellipse(0, 0, 17, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = wingMain;
    ctx.beginPath();
    ctx.ellipse(1, 0.8, 7.5, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(16, -2, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.moveTo(20, -3.5);
    ctx.lineTo(27, -0.5);
    ctx.lineTo(20, 1.5);
    ctx.closePath();
    ctx.fill();
    drawWing(ctx, -3, 0, flapAngle - 0.1, 36, wingLight, 'rgba(15,23,42,0.45)');
    ctx.restore();

    if (burstTimer > 0 && !calm) {
      burstTimer = Math.max(0, burstTimer - dt);
      for (const sp of Sparks) {
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.life = Math.max(0, sp.life - dt * 1.3);
        if (sp.life <= 0) continue;
        ctx.fillStyle = `rgba(110, 231, 183, ${sp.life})`;
        ctx.beginPath();
        ctx.arc(sp.x * w, sp.y * groundY, 2.2 * sp.life + 1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.font = '650 9.5px -apple-system, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`AIRFLOW · ρ ${out.rhoClamped.toFixed(3)} kg/m³`, 8, h - 3.5);
    ctx.textAlign = 'right';
    ctx.fillText(`${out.vMinMs.toFixed(1)} m/s · ${out.pReqW.toFixed(0)} W`, w - 8, h - 3.5);
  }

  function loop(ts) {
    if (!isOpen) { rafId = 0; return; }
    const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0;
    lastTs = ts;
    if (detailsOpen) drawFrame(dt);
    rafId = requestAnimationFrame(loop);
  }

  function open(opts = {}) {
    if (opts.spaceBody) syncSpaceBody(opts.spaceBody, { apply: true });
    if (isOpen) return;
    isOpen = true;
    panel.hidden = false;
    document.body.classList.add('biome-flyer-open');
    lastTs = 0;
    if (typeof onOpen === 'function') onOpen();
    renderUI(null);
    emitPhysicsChange();
    if (!rafId) rafId = requestAnimationFrame(loop);
  }

  function close({ notify = true } = {}) {
    if (!isOpen) return;
    isOpen = false;
    panel.hidden = true;
    document.body.classList.remove('biome-flyer-open');
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (typeof onClose === 'function') onClose({ notify });
  }

  gInput.addEventListener('input', () => updateInputs(gInput.value, planetCoupling.rhoClamped));
  rhoInput.addEventListener('input', () => updateInputs(planetCoupling.gClamped, rhoInput.value));
  retryBtn.addEventListener('click', () => resetEarth());
  closeBtn.addEventListener('click', () => close());
  spaceBtn.addEventListener('click', () => {
    if (currentSpaceTarget && typeof onVisitSpace === 'function') {
      onVisitSpace(currentSpaceTarget);
    }
  });
  pauseBtn.addEventListener('click', () => {
    paused = !paused;
    pauseBtn.textContent = paused ? 'Play' : 'Pause';
    pauseBtn.setAttribute('aria-label', paused ? 'Play animation' : 'Pause animation');
    if (typeof onPhysicsChange === 'function') {
      onPhysicsChange({
        gEarth: planetCoupling.gClamped,
        rhoAir: planetCoupling.rhoClamped,
        localRho,
        planetCoupling,
        localOutcome,
        location: { ...location },
        paused,
        isEarthBaseline: isEarthBaseline(planetCoupling.gClamped, planetCoupling.rhoClamped),
      });
    }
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
    retry: resetEarth,
    resetEarth,
    setInputs: updateInputs,
    applyPresetById: id => {
      const p = FLYER_PRESETS.find(item => item.id === id);
      if (p) applyPreset(p);
    },
    syncLocation,
    syncSpaceBody,
    syncFromSim,
    get isOpen() { return isOpen; },
    get paused() { return paused; },
    getState: () => ({
      gEarth: planetCoupling.gClamped,
      rhoAir: planetCoupling.rhoClamped,
      localRho,
      outcome: localOutcome,
      planetCoupling,
      location: { ...location },
      isEarthBaseline: isEarthBaseline(planetCoupling.gClamped, planetCoupling.rhoClamped),
    }),
  };
}
