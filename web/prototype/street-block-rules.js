// Pure rules for the georeferenced PBR Bay Ridge 72nd St block (zero DOM/Cesium/Three imports).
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
  return Boolean(enabled && areaId === BAY_RIDGE_BLOCK.areaId && Number.isFinite(cameraHeightM) && cameraHeightM < 450);
}
