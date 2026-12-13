/* Course Correction Step 3: pure camera maths shared by the tiles page and its tests.
 * Unity's city frame is local east-north-up at the region origin: +X east, +Y up, +Z north,
 * 1 unit = 1 metre, y = 0 on the street (the same frame Cesium for Unity uses on iOS/macOS).
 * No Cesium dependency here, so Node can test it. */
(function(root) {
  'use strict';
  const A = 6378137.0, F = 1 / 298.257223563, E2 = F * (2 - F);
  const RAD = Math.PI / 180;

  function finite(v) { return typeof v === 'number' && Number.isFinite(v); }

  /** WGS84 geodetic (degrees, metres above the ellipsoid) to Earth-centred Earth-fixed metres. */
  function geodeticToEcef(latDeg, lonDeg, height) {
    const lat = latDeg * RAD, lon = lonDeg * RAD;
    const sLat = Math.sin(lat), cLat = Math.cos(lat);
    const n = A / Math.sqrt(1 - E2 * sLat * sLat);
    return [(n + height) * cLat * Math.cos(lon), (n + height) * cLat * Math.sin(lon), (n * (1 - E2) + height) * sLat];
  }

  /** East, north and up unit vectors (ECEF) at a geodetic point. */
  function enuBasis(latDeg, lonDeg) {
    const lat = latDeg * RAD, lon = lonDeg * RAD;
    const sLat = Math.sin(lat), cLat = Math.cos(lat), sLon = Math.sin(lon), cLon = Math.cos(lon);
    return {
      east: [-sLon, cLon, 0],
      north: [-sLat * cLon, -sLat * sLon, cLat],
      up: [cLat * cLon, cLat * sLon, sLat],
    };
  }

  /** A Unity direction (x east, y up, z north) as an ECEF direction. */
  function unityDirToEcef(basis, v) {
    const [x, y, z] = v;
    return [0, 1, 2].map(i => basis.east[i] * x + basis.north[i] * z + basis.up[i] * y);
  }

  /** A Unity position (metres from the origin, y up from the street) as an ECEF point. */
  function unityPointToEcef(origin, v) {
    const base = geodeticToEcef(origin.lat, origin.lon, origin.groundHeight);
    const d = unityDirToEcef(enuBasis(origin.lat, origin.lon), v);
    return [base[0] + d[0], base[1] + d[1], base[2] + d[2]];
  }

  /** Cesium's PerspectiveFrustum.fov is the wider dimension's angle; Unity's fieldOfView is vertical. */
  function cesiumFov(verticalFovDeg, aspect) {
    const v = Math.min(Math.max(verticalFovDeg, 1), 170) * RAD;
    const a = Math.max(aspect, 0.1);
    return a > 1 ? 2 * Math.atan(Math.tan(v / 2) * a) : v;
  }

  /** Validates a camera message from Unity; returns null when it is malformed. */
  function parsePose(msg) {
    if (!msg || msg.type !== 'pose') return null;
    const vec = v => Array.isArray(v) && v.length === 3 && v.every(finite);
    if (!vec(msg.position) || !vec(msg.forward) || !vec(msg.up)) return null;
    if (!finite(msg.fov) || !finite(msg.aspect)) return null;
    return {visible: msg.visible === true, position: msg.position, forward: msg.forward, up: msg.up, fov: msg.fov, aspect: msg.aspect};
  }

  /** Validates an origin message (a new city); null when malformed or out of range. */
  function parseOrigin(msg) {
    if (!msg || msg.type !== 'origin' || !finite(msg.lat) || !finite(msg.lon)) return null;
    if (Math.abs(msg.lat) > 90 || Math.abs(msg.lon) > 180) return null;
    return {lat: msg.lat, lon: msg.lon};
  }

  /** A token pasted by the player (localStorage) wins over the build-time default, so a dead embedded token can be replaced. */
  function pickToken(pasted, buildTime) {
    const clean = v => (typeof v === 'string' && v.trim()) ? v.trim() : '';
    return clean(pasted) || clean(buildTime);
  }

  /** Consecutive tile failures (no success between) after which streaming is treated as lost. */
  const MAX_CONSECUTIVE_TILE_FAILURES = 8;

  const api = {pickToken, MAX_CONSECUTIVE_TILE_FAILURES, geodeticToEcef, enuBasis, unityDirToEcef, unityPointToEcef, cesiumFov, parsePose, parseOrigin};
  root.WorldSimTilesSync = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
