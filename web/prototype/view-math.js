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
