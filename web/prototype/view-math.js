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

// Keep skipLevelOfDetail enabled and preferLeaves disabled at street level so diving from orbit
// jumps straight to target street tiles instead of stalling on hundreds of intermediate LODs
// while the zoomed-in planet texture stays visible underneath.
export function streetTilesetSettings({heightM = 1e7, following = false, phone = false} = {}) {
  const ultraClose = heightM < 140 || !!following;
  const low = ultraClose || heightM < 650;
  const tier = ultraClose ? 2 : low ? 1 : 0;
  return {
    tier,
    dynamicScreenSpaceError: true,
    skipLevelOfDetail: true,
    preferLeaves: false,
    cullRequestsWhileMoving: true,
    maximumScreenSpaceError: ultraClose ? (phone ? 6 : 4) : low ? (phone ? 8 : 6) : (phone ? 12 : 9),
  };
}
