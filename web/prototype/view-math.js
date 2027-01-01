// Camera math shared by the readout and the ruler, kept free of Cesium so node tests can load it.

// Horizontal field of view of a Cesium PerspectiveFrustum: `fov` is the wider axis, so on a
// portrait screen it is the vertical angle and the horizontal one is narrower.
export const horizontalFov = (fov, aspect) => aspect >= 1 ? fov : 2 * Math.atan(Math.tan(fov / 2) * aspect);

// Height at which a straight-down camera sees `width` metres across.
export const heightForWidth = (width, fov, aspect) => width / (2 * Math.tan(horizontalFov(fov, aspect) / 2));

// Highest camera height whose view is still inside Earth's top bound (ADR 0052): wheel/pinch zoom
// stops here so the HUD readout (clamped at maxL) always matches what the camera shows.
export const earthZoomCeiling = (maxL, fov, aspect, hardMax = Infinity) => Math.min(hardMax, heightForWidth(10 ** maxL, fov, aspect));

// Cesium asks the photoreal tileset for the ground height under the camera on every frame the
// camera moves (camera collision). With WebGL 2 each ask reads tile vertex buffers back from the
// GPU: about 15 ms a frame at street level on an M1 Pro, far more on a phone. Ask again only when
// the last answer is stale: never while the game drives the camera (Person view, micro), at most
// 30 times a second near the ground while moving, 10 times a second higher up.
export const COLLISION = {nearM: 25, nearMs: 33, farMs: 100, moveM: 0.5};
export function collisionQueryDue({following, age, moved, clearance, cached}) {
  if (following) return false;
  if (!cached) return true;
  if (clearance < COLLISION.nearM) return age >= COLLISION.nearMs && moved >= COLLISION.moveM;
  return age >= COLLISION.farMs;
}

// Cesium's ScreenSpaceCameraController.zoom3D can call camera.rotate(Cartesian3.ZERO, ~1e-9)
// when zooming with the cursor dead-centre on a straight-down (-90 deg) opening globe.
// Quaternion.fromAxisAngle then normalizes (0, 0, 0) -> NaN, poisoning camera.positionWC and
// crashing View.createPotentiallyVisibleSet with RangeError: Invalid array length.
export function guardCameraRotate(camera) {
  if (!camera || typeof camera.rotate !== 'function' || camera._worldSimRotateGuarded) return camera;
  const origRotate = camera.rotate.bind(camera);
  camera.rotate = function guardedRotate(axis, angle) {
    if (!axis || !Number.isFinite(axis.x) || !Number.isFinite(axis.y) || !Number.isFinite(axis.z)) return;
    const mag2 = axis.x * axis.x + axis.y * axis.y + axis.z * axis.z;
    if (!(mag2 > 1e-18)) return;
    if (angle !== undefined && (!Number.isFinite(angle) || angle === 0)) return;
    return origRotate(axis, angle);
  };
  camera._worldSimRotateGuarded = true;
  return camera;
}

// Keep Cesium's internal WebGL framebuffer crisp without exceeding mobile GPU fill-rate budgets:
// with useBrowserRecommendedResolution = false, Cesium renders at dpr * resolutionScale, so phones
// MUST divide by dpr (e.g. 1.5 / 3 = 0.5 on iPhone 16 Pro -> 1.5x CSS, ~6x fewer pixels than 1.25 * 3).
export function viewerResolutionScale({phone = false, dpr = 1} = {}) {
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? Math.max(1, dpr) : 1;
  const targetScale = phone ? 1.5 : 1.15;
  return Math.min(1.0, targetScale / safeDpr);
}

// Keep skipLevelOfDetail enabled and preferLeaves disabled at street level so diving from orbit
// jumps straight to target street tiles instead of stalling on hundreds of intermediate LODs
// while the zoomed-in planet texture stays visible underneath. Tighten City (<4.5 km) and Street
// (<320 m) SSE and dynamic error factor so 3D buildings resolve sharply instead of coarse blobs.
export function streetTilesetSettings({heightM = 1e7, following = false, phone = false} = {}) {
  const ultraClose = heightM < 320 || !!following;
  const cityClose = ultraClose || heightM < 4500;
  const tier = ultraClose ? 2 : cityClose ? 1 : 0;
  return {
    tier,
    dynamicScreenSpaceError: true,
    dynamicScreenSpaceErrorFactor: ultraClose ? 1.25 : cityClose ? 1.5 : 2.2,
    skipLevelOfDetail: true,
    preferLeaves: false,
    cullRequestsWhileMoving: true,
    maximumScreenSpaceError: ultraClose ? 1.5 : cityClose ? (phone ? 5.5 : 4.5) : (phone ? 10 : 8),
  };
}
