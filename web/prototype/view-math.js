// Camera math shared by the readout and the ruler, kept free of Cesium so node tests can load it.

// Horizontal field of view of a Cesium PerspectiveFrustum: `fov` is the wider axis, so on a
// portrait screen it is the vertical angle and the horizontal one is narrower.
export const horizontalFov = (fov, aspect) => aspect >= 1 ? fov : 2 * Math.atan(Math.tan(fov / 2) * aspect);

// Height at which a straight-down camera sees `width` metres across.
export const heightForWidth = (width, fov, aspect) => width / (2 * Math.tan(horizontalFov(fov, aspect) / 2));
