// Live 3D Winged Flyer rendered directly inside the Cesium 3D globe above the current location.
// Uses GPU-lightweight PolylineCollection, PointPrimitiveCollection, and LabelCollection (zero Entity lag).
import { formatVerdictLabel } from './biome-flyer-rules.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function initBiomeFlyer3D({ C, viewer }) {
  const scene = viewer.scene;
  const polylines = scene.primitives.add(new C.PolylineCollection());
  const points = scene.primitives.add(new C.PointPrimitiveCollection());
  const labels = scene.primitives.add(new C.LabelCollection());

  const EMERALD = C.Color.fromCssColorString('#34d399');
  const EMERALD_SOFT = C.Color.fromCssColorString('#6ee7b7');
  const AMBER = C.Color.fromCssColorString('#fbbf24');
  const CRIMSON = C.Color.fromCssColorString('#fb7185');
  const WHITE = C.Color.WHITE;
  const TETHER_COLOR = C.Color.fromCssColorString('#94a3b8');
  const LABEL_BG = C.Color.fromCssColorString('rgba(9, 13, 24, 0.90)');

  const mkLine = (width, color) => polylines.add({
    show: false,
    positions: [C.Cartesian3.ZERO, C.Cartesian3.UNIT_X],
    width,
    material: C.Material.fromType('Color', { color }),
  });

  const leftWing = mkLine(4.5, EMERALD);
  const rightWing = mkLine(4.5, EMERALD);
  const fuselage = mkLine(3.2, WHITE);
  const leftWake = mkLine(2.0, EMERALD_SOFT.withAlpha(0.55));
  const rightWake = mkLine(2.0, EMERALD_SOFT.withAlpha(0.55));
  const tether = mkLine(1.6, TETHER_COLOR.withAlpha(0.55));

  const bodyDot = points.add({
    show: false,
    position: C.Cartesian3.ZERO,
    pixelSize: 10,
    color: EMERALD,
    outlineColor: WHITE,
    outlineWidth: 2,
    disableDepthTestDistance: Number.POSITIVE_INFINITY,
  });
  const shadowDot = points.add({
    show: false,
    position: C.Cartesian3.ZERO,
    pixelSize: 7,
    color: C.Color.BLACK.withAlpha(0.6),
    outlineColor: EMERALD.withAlpha(0.8),
    outlineWidth: 1.5,
    disableDepthTestDistance: Number.POSITIVE_INFINITY,
  });

  const callout = labels.add({
    show: false,
    position: C.Cartesian3.ZERO,
    text: ' ',
    font: '700 12px -apple-system, system-ui, sans-serif',
    fillColor: WHITE,
    style: C.LabelStyle.FILL,
    showBackground: true,
    backgroundColor: LABEL_BG,
    backgroundPadding: new C.Cartesian2(8, 5),
    pixelOffset: new C.Cartesian2(0, -28),
    eyeOffset: new C.Cartesian3(0, 0, -80000),
    horizontalOrigin: C.HorizontalOrigin.CENTER,
    verticalOrigin: C.VerticalOrigin.CENTER,
    disableDepthTestDistance: Number.POSITIVE_INFINITY,
  });

  let visible = false;
  let paused = false;
  let anchor = { lat: 38.7223, lon: -9.1393, elevationM: 15, placeName: 'Lisbon' };
  let localOutcome = { verdict: 'airborne', airborne: true, vMinMs: 7.56, pReqW: 20.0, gClamped: 1.0, rhoClamped: 1.225 };
  let planetCoupling = { gClamped: 1.0, rhoClamped: 1.225, airSpreadMultiplier: 1.0, habitability: 'breathable' };
  let t = 0;
  let lastNow = performance.now();
  let hoverFrac = 0.8;
  const reducedMotionMq = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

  const enuMatrix = new C.Matrix4();
  const scratchLocal = new C.Cartesian3();
  const toWorld = (e, n, u) => {
    scratchLocal.x = e;
    scratchLocal.y = n;
    scratchLocal.z = u;
    return C.Matrix4.multiplyByPoint(enuMatrix, scratchLocal, new C.Cartesian3());
  };

  function setAllShown(show) {
    leftWing.show = rightWing.show = fuselage.show = tether.show = show;
    leftWake.show = rightWake.show = show && !!localOutcome?.airborne;
    bodyDot.show = shadowDot.show = callout.show = show;
  }

  function updateColors() {
    const v = localOutcome?.verdict || 'airborne';
    const mainColor = v === 'airborne' ? EMERALD : v === 'stall_exceeded' ? AMBER : CRIMSON;
    leftWing.material.uniforms.color = mainColor;
    rightWing.material.uniforms.color = mainColor;
    bodyDot.color = mainColor;
    shadowDot.outlineColor = mainColor.withAlpha(0.75);
    tether.material.uniforms.color = mainColor.withAlpha(0.42);
    callout.fillColor = v === 'airborne' ? C.Color.fromCssColorString('#a7f3d0') : v === 'stall_exceeded' ? C.Color.fromCssColorString('#fde68a') : C.Color.fromCssColorString('#fecdd3');
    const shortVerdict = v === 'airborne' ? 'AIRBORNE' : v === 'stall_exceeded' ? 'STALLED' : 'GROUNDED';
    const elevTxt = anchor.elevationM >= 500 ? ` · ${anchor.elevationM.toLocaleString()} m` : '';
    callout.text = `${anchor.placeName}${elevTxt} · ${shortVerdict} · ${localOutcome.gClamped.toFixed(2)}g`;
  }

  scene.preRender.addEventListener(() => {
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;
    if (!visible || document.body.classList.contains('space') || document.body.classList.contains('micro')) {
      setAllShown(false);
      return;
    }

    const groundPos = C.Cartesian3.fromDegrees(anchor.lon, anchor.lat, Math.max(0, anchor.elevationM));
    const occ = new C.EllipsoidalOccluder(C.Ellipsoid.WGS84, viewer.camera.positionWC);
    if (!occ.isPointVisible(groundPos)) {
      setAllShown(false);
      return;
    }

    const calm = paused || !!reducedMotionMq?.matches;
    if (!calm) t += dt;

    const camH = Math.max(80, viewer.camera.positionCartographic?.height ?? 1e6);
    const span = clamp(camH * 0.085, 24, 240_000);
    const out = localOutcome;
    const targetFrac = out.airborne ? 1.0 : out.verdict === 'stall_exceeded' ? 0.36 : 0.14;
    hoverFrac += (targetFrac - hoverFrac) * Math.min(1, dt * 6);

    C.Transforms.eastNorthUpToFixedFrame(groundPos, C.Ellipsoid.WGS84, enuMatrix);

    // Offset cleanly northwest over open ocean/airspace so the 3D winged flyer & callout never collide with city labels.
    const baseE = -span * 4.8;
    const baseN = span * 2.8;
    const orbitR = out.airborne ? span * 0.85 : out.verdict === 'stall_exceeded' ? span * 0.25 : 0;
    const orbitSpeed = out.airborne ? 0.65 : out.verdict === 'stall_exceeded' ? 2.4 : 0;
    const heading = calm ? 0.45 : t * orbitSpeed;
    const cx = baseE + Math.cos(heading) * orbitR;
    const cy = baseN + Math.sin(heading) * orbitR;
    const bob = calm ? 0 : (out.airborne ? Math.sin(t * 2.8) * span * 0.08 : out.verdict === 'stall_exceeded' ? Math.sin(t * 11) * span * 0.09 : 0);
    const cz = Math.max(span * 0.14, span * 1.18 * hoverFrac + bob);

    // Forward tangent vector along orbit + right perpendicular vector
    const fwdE = out.airborne ? -Math.sin(heading) : 1;
    const fwdN = out.airborne ? Math.cos(heading) : 0.25;
    const fwdLen = Math.hypot(fwdE, fwdN) || 1;
    const fE = fwdE / fwdLen, fN = fwdN / fwdLen;
    const rE = fN, rN = -fE;

    const flapFreq = out.airborne ? 5.2 : out.verdict === 'stall_exceeded' ? 12.5 : 2.2;
    const flapAmp = out.airborne ? 0.42 : out.verdict === 'stall_exceeded' ? 0.24 : 0.12;
    const flapZ = (calm ? 0.12 : Math.sin(t * flapFreq) * flapAmp) * span;
    const rollTilt = out.airborne ? 0.22 * span : out.verdict === 'stall_exceeded' && !calm ? Math.sin(t * 9.5) * 0.28 * span : 0;

    const wingLen = span * 0.72;
    const sweepBack = span * 0.26;
    const centerW = toWorld(cx, cy, cz);
    const noseW = toWorld(cx + fE * span * 0.45, cy + fN * span * 0.45, cz + (out.airborne ? span * 0.04 : -span * 0.06));
    const tailW = toWorld(cx - fE * span * 0.45, cy - fN * span * 0.45, cz - span * 0.03);

    const lMid = toWorld(cx - rE * wingLen * 0.52 - fE * sweepBack * 0.35, cy - rN * wingLen * 0.52 - fN * sweepBack * 0.35, cz + flapZ * 0.55 - rollTilt * 0.4);
    const lTip = toWorld(cx - rE * wingLen - fE * sweepBack, cy - rN * wingLen - fN * sweepBack, cz + flapZ - rollTilt);
    const rMid = toWorld(cx + rE * wingLen * 0.52 - fE * sweepBack * 0.35, cy + rN * wingLen * 0.52 - fN * sweepBack * 0.35, cz + flapZ * 0.55 + rollTilt * 0.4);
    const rTip = toWorld(cx + rE * wingLen - fE * sweepBack, cy + rN * wingLen - fN * sweepBack, cz + flapZ + rollTilt);

    leftWing.positions = [centerW, lMid, lTip];
    rightWing.positions = [centerW, rMid, rTip];
    fuselage.positions = [tailW, centerW, noseW];

    const shadowW = toWorld(cx, cy, Math.min(span * 0.02, 20));
    tether.positions = [shadowW, centerW];
    bodyDot.position = centerW;
    shadowDot.position = shadowW;
    callout.position = toWorld(cx, cy, cz + span * 0.52);

    if (out.airborne) {
      const wakeBack = span * 0.85;
      leftWake.positions = [
        lTip,
        toWorld(cx - rE * wingLen * 0.96 - fE * (sweepBack + wakeBack), cy - rN * wingLen * 0.96 - fN * (sweepBack + wakeBack), cz + flapZ * 0.3 - span * 0.08),
      ];
      rightWake.positions = [
        rTip,
        toWorld(cx + rE * wingLen * 0.96 - fE * (sweepBack + wakeBack), cy + rN * wingLen * 0.96 - fN * (sweepBack + wakeBack), cz + flapZ * 0.3 - span * 0.08),
      ];
    }

    setAllShown(true);
  });

  return {
    setVisible(v) {
      visible = !!v;
      if (visible) updateColors();
      else setAllShown(false);
    },
    setAnchor(next) {
      if (!next) return;
      anchor = {
        lat: Number.isFinite(next.lat) ? next.lat : anchor.lat,
        lon: Number.isFinite(next.lon) ? next.lon : anchor.lon,
        elevationM: Number.isFinite(next.elevationM) ? next.elevationM : anchor.elevationM,
        placeName: next.placeName || anchor.placeName,
      };
      updateColors();
    },
    setOutcome(outcome, coupling = null) {
      if (outcome) localOutcome = outcome;
      if (coupling) planetCoupling = coupling;
      updateColors();
    },
    setPaused(p) { paused = !!p; },
    getDebugState: () => ({
      visible,
      paused,
      anchor: { ...anchor },
      verdict: localOutcome?.verdict || 'airborne',
      verdictLabel: formatVerdictLabel(localOutcome?.verdict),
      airSpreadMultiplier: planetCoupling?.airSpreadMultiplier ?? 1,
      calloutText: callout.text,
    }),
  };
}
