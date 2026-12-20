// Pure rules for georeferenced PBR street blocks (zero DOM/Cesium/Three imports).
import {toLatLon} from './streets-rules.js';

export const BAY_RIDGE_BLOCK = {
  id: 'bay-ridge-72nd',
  areaId: 1,
  originLat: 40.6335,
  originLon: -74.0255,
  centerLocal: [-9.1, -33.4],
  headingDeg: 162.5,
  lengthM: 44,
  widthM: 26,
  roadHalfWidthM: 4.2,
  sidewalkOuterM: 7.8,
  curbHeightM: 0.16,
  maxBytes: 5 * 1024 * 1024,
  timeoutMs: 10000,
  url: './assets/streets/bay-ridge-72nd.glb',
};

export const SHIBUYA_BLOCK = {
  id: 'shibuya-dogenzaka',
  areaId: 2,
  originLat: 35.6595,
  originLon: 139.7004,
  centerLocal: [-26.0, 4.5],
  headingDeg: 172.0,
  lengthM: 40,
  widthM: 24,
  roadHalfWidthM: 4.0,
  sidewalkOuterM: 7.4,
  curbHeightM: 0.14,
  maxBytes: 5 * 1024 * 1024,
  timeoutMs: 10000,
  url: './assets/streets/shibuya-dogenzaka.glb',
};

export const STREET_BLOCKS = [BAY_RIDGE_BLOCK, SHIBUYA_BLOCK];

export function blockForArea(areaId) {
  return STREET_BLOCKS.find(b => b.areaId === areaId) || null;
}

export function toBlockLocal(block, localX, localY) {
  const dx = localX - block.centerLocal[0];
  const dy = localY - block.centerLocal[1];
  const rad = (block.headingDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return {
    u: dx * c + dy * s,
    v: -dx * s + dy * c,
  };
}

export function inBlockFootprint(block, localX, localY, marginM = 0) {
  const {u, v} = toBlockLocal(block, localX, localY);
  return Math.abs(u) <= block.lengthM * 0.5 + marginM
    && Math.abs(v) <= block.widthM * 0.5 + marginM;
}

export function authoredGroundOffset(block, localX, localY) {
  const {u, v} = toBlockLocal(block, localX, localY);
  if (Math.abs(u) > block.lengthM * 0.5 || Math.abs(v) > block.widthM * 0.5) return null;
  if (Math.abs(v) <= block.roadHalfWidthM) return 0.0;
  return block.curbHeightM;
}

export function blockCornersLocal(block) {
  const hl = block.lengthM * 0.5;
  const hw = block.widthM * 0.5;
  const rad = (block.headingDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const [cx, cy] = block.centerLocal;
  const corners = [
    [-hl, -hw],
    [hl, -hw],
    [hl, hw],
    [-hl, hw],
  ];
  return corners.map(([u, v]) => [cx + u * c - v * s, cy + u * s + v * c]);
}

export function blockPolygonDegrees(block) {
  return blockCornersLocal(block).map(([x, y]) => {
    const [lat, lon] = toLatLon(block.originLat, block.originLon, x, y);
    return [lon, lat];
  });
}

export function shouldLoadBlock({areaId, cameraHeightM, enabled}) {
  return Boolean(enabled && blockForArea(areaId) && Number.isFinite(cameraHeightM) && cameraHeightM < 450);
}

export function blockEnuBasis(headingDeg) {
  const rad = (headingDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return {
    xAxis: [s, -c, 0],
    yAxis: [c, s, 0],
    zAxis: [0, 0, 1],
    cesiumRotZDeg: headingDeg - 90, // the rotation whose columns are xAxis and yAxis
  };
}

export function blockRoadSamplePointsLocal(block) {
  const rad = (block.headingDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const [cx, cy] = block.centerLocal;
  const span = block.lengthM * 0.42;
  return [-span, 0, span].map(u => [cx + u * c, cy + u * s]);
}

export function validateBlockRoadHeights(heights, {maxSpreadM = 1.8} = {}) {
  const valid = (Array.isArray(heights) ? heights : [])
    .filter(h => typeof h === 'number' && Number.isFinite(h) && h > -500 && h < 6000)
    .sort((a, b) => a - b);
  if (valid.length < 2) {
    return {ok: false, reason: 'insufficient-samples', spreadM: Infinity, baseH: null};
  }
  const spreadM = valid[valid.length - 1] - valid[0];
  const m = valid.length >> 1;
  const baseH = valid.length % 2 ? valid[m] : (valid[m - 1] + valid[m]) / 2;
  if (spreadM > maxSpreadM) {
    return {ok: false, reason: 'slope-exceeds-limit', spreadM, baseH: null};
  }
  return {ok: true, reason: 'ok', spreadM, baseH};
}

export function resolveStreetBlockEnabled({defaultEnabled = true, queryValue = null} = {}) {
  if (queryValue === '1' || queryValue === 'true') return true;
  if (queryValue === '0' || queryValue === 'false') return false;
  return Boolean(defaultEnabled);
}
