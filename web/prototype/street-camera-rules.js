// Pure rules for street-level camera wheel zoom damping and rooftop-safe clamping (zero DOM/Cesium/Three imports).

export const STREET_CAM = {
  dampStartM: 2500,
  streetWheelM: 1200,
  streetM: 350,
  minClearanceM: 28, // floor above the corridor ground when the surface under the camera is unknown
  surfaceClearanceM: 1.8, // eye level above the surface under the camera (road, or a roof it is over)
  minZoomDistM: 2,
  globeZoomFactor: 5.0,
  streetZoomFactor: 1.15,
  globeInertiaZoom: 0.8,
  streetInertiaZoom: 0.32,
  maxTickDeltaPx: 120,
  wheelRate: 0.00105,
  minSinPitch: 0.35,
};

// A surface sample is usable when finite and inside Earth's plausible elevation range.
export function validSurfaceH(surfaceH) {
  return typeof surfaceH === 'number' && Number.isFinite(surfaceH) && surfaceH > -500 && surfaceH < 6000;
}

export function streetFloorHeight({groundH = 0, surfaceH = null} = {}) {
  // The surface under the camera is what it can hit: on an open street that is the road, so the camera reaches eye
  // level (ADR 0052); over a building it is the roof. The corridor height (nearest node, may sit metres above a
  // downhill road) only stands in when nothing has been sampled, and then keeps a safe height.
  const base = Number.isFinite(groundH) ? groundH : 0;
  if (validSurfaceH(surfaceH)) {
    return surfaceH + STREET_CAM.surfaceClearanceM;
  }
  return base + STREET_CAM.minClearanceM;
}

export function streetCameraProfile({
  heightM,
  groundH = 0,
  surfaceH = null,
  streetActive = false,
  following = false,
} = {}) {
  if (following) {
    return {
      zoomFactor: 1.6,
      inertiaZoom: 0.45,
      minimumZoomDistance: 0.5,
      minHeightM: -Infinity,
      dampWheel: false,
    };
  }
  const base = Number.isFinite(groundH) ? groundH : 0;
  const clearanceM = Number.isFinite(heightM) ? heightM - base : Infinity;
  const t = Number.isFinite(clearanceM)
    ? Math.max(0, Math.min(1, (clearanceM - STREET_CAM.streetM) / (STREET_CAM.dampStartM - STREET_CAM.streetM)))
    : 1;
  const inStreetZone = Boolean(streetActive || clearanceM <= STREET_CAM.streetWheelM);
  return {
    zoomFactor: STREET_CAM.streetZoomFactor + (STREET_CAM.globeZoomFactor - STREET_CAM.streetZoomFactor) * t,
    inertiaZoom: STREET_CAM.streetInertiaZoom + (STREET_CAM.globeInertiaZoom - STREET_CAM.streetInertiaZoom) * t,
    minimumZoomDistance: inStreetZone
      ? STREET_CAM.minZoomDistM
      : 1.5 + (STREET_CAM.minZoomDistM - 1.5) * (1 - t),
    minHeightM: inStreetZone ? streetFloorHeight({groundH: base, surfaceH}) : -Infinity,
    dampWheel: inStreetZone,
  };
}

export function normalizeWheelDelta(deltaY, deltaMode = 0) {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 0;
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 120 : deltaY;
  return Math.max(-STREET_CAM.maxTickDeltaPx, Math.min(STREET_CAM.maxTickDeltaPx, px));
}

export function computeStreetWheelStep({
  heightM,
  groundH = 0,
  surfaceH = null,
  pitchRad = -0.66,
  deltaY = 0,
  deltaMode = 0,
} = {}) {
  const base = Number.isFinite(groundH) ? groundH : 0;
  const minHeightM = streetFloorHeight({groundH: base, surfaceH});
  const curH = Number.isFinite(heightM) ? heightM : base + 220;
  const norm = normalizeWheelDelta(deltaY, deltaMode);
  if (norm === 0) {
    const clampedH = Math.max(minHeightM, curH);
    return {
      nextHeightM: clampedH,
      moveForwardM: 0,
      deltaH: clampedH - curH,
      minHeightM,
      clamped: curH <= minHeightM,
    };
  }
  // Clearance is measured from the sampled road when there is one (the corridor node can sit above a downhill road),
  // so an inward tick always descends toward eye level.
  const ref = validSurfaceH(surfaceH) ? surfaceH : base;
  // The change scales with clearance, but outward from at least 12 m so zooming out from eye level climbs at a usable
  // pace while a tiny gesture still moves only a little (the start height stays the current one).
  const curClear = Math.max(1, curH - ref);
  const rateClear = norm > 0 ? Math.max(12, curClear) : curClear;
  const rawNextH = curH + rateClear * (Math.exp(norm * STREET_CAM.wheelRate) - 1);
  const nextHeightM = Math.max(minHeightM, rawNextH);
  const deltaH = nextHeightM - curH;
  const sinPitch = Math.sin(-pitchRad);
  const moveForwardM = sinPitch >= 0.1 ? -deltaH / Math.max(STREET_CAM.minSinPitch, sinPitch) : 0;
  return {
    nextHeightM,
    moveForwardM,
    deltaH,
    minHeightM,
    clamped: rawNextH <= minHeightM,
  };
}

export function clampStreetCameraHeight({heightM, groundH = 0, surfaceH = null} = {}) {
  const minHeightM = streetFloorHeight({groundH, surfaceH});
  return Number.isFinite(heightM) && heightM < minHeightM ? minHeightM : heightM;
}
