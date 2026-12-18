// Runtime loader and safe ClippingPolygonCollection manager for the Bay Ridge 72nd St PBR block.
// Enforces pilot caps: 1 pack in flight, <= 5 MiB transferred, <= 10 s fetch timeout,
// tile clipping applied ONLY after model.readyEvent, and immediate restore on exit/timeout/error.

import {
  BAY_RIDGE_BLOCK,
  authoredGroundOffset,
  blockPolygonDegrees,
  shouldLoadBlock,
} from './street-block-rules.js';
import {toLatLon} from './streets-rules.js';

export function initStreetBlock({C, viewer, tileset = () => null, streets, phone = false}) {
  const scene = viewer.scene;
  const block = BAY_RIDGE_BLOCK;

  let enabled = true;
  try {
    const q = new URLSearchParams(globalThis.location?.search || '').get('streetBlock');
    if (q === '0' || q === 'false') enabled = false;
  } catch {}

  let status = 'idle'; // 'idle' | 'loading' | 'ready' | 'failed'
  let model = null;
  let activeBaseH = null;
  let clippedTs = null;
  let gen = 0;
  let abortCtrl = null;
  let loadTimer = null;
  let unsubTiles = null;
  let unsubModelErr = null;
  let lastAreaId = 0;
  let lastCamH = Infinity;
  let failedInVisit = false;

  const clearClip = () => {
    const ts = tileset();
    if (ts && ts.clippingPolygons) ts.clippingPolygons = undefined;
    clippedTs = null;
  };

  const unmount = (resetFail = false) => {
    gen++;
    if (loadTimer) {
      clearTimeout(loadTimer);
      loadTimer = null;
    }
    if (unsubTiles) {
      try { unsubTiles(); } catch {}
      unsubTiles = null;
    }
    if (unsubModelErr) {
      try { unsubModelErr(); } catch {}
      unsubModelErr = null;
    }
    if (abortCtrl) {
      abortCtrl.abort();
      abortCtrl = null;
    }
    clearClip();
    if (model) {
      try { scene.primitives.remove(model); } catch {}
      try { if (!model.isDestroyed?.()) model.destroy?.(); } catch {}
      model = null;
    }
    activeBaseH = null;
    status = 'idle';
    if (resetFail) failedInVisit = false;
  };

  const failFallback = (myGen, reason) => {
    if (myGen !== gen) return;
    console.warn('street-block fallback to baseline:', reason?.message || reason);
    failedInVisit = true;
    unmount(false);
    status = 'failed';
  };

  // Restore cleanly if WebGL context is lost
  scene.canvas?.addEventListener?.('webglcontextlost', () => { unmount(false); });

  const buildModelMatrix = baseH => {
    const [cx, cy] = block.centerLocal;
    const [lat, lon] = toLatLon(block.originLat, block.originLon, cx, cy);
    const pos = C.Cartesian3.fromDegrees(lon, lat, baseH);
    const enu = C.Transforms.eastNorthUpToFixedFrame(pos);
    // Cesium Model.fromGltfAsync maps glTF +X to ENU North (+90 deg) before modelMatrix.
    const rot = C.Matrix3.fromRotationZ(C.Math.toRadians(block.headingDeg - 90));
    return C.Matrix4.multiplyByMatrix3(enu, rot, new C.Matrix4());
  };

  const sampleBlockCenterHeight = async (allowFallback = true, atLocal = block.centerLocal) => {
    const [cx, cy] = atLocal;
    const [lat, lon] = toLatLon(block.originLat, block.originLon, cx, cy);
    const ts = tileset();
    if (ts && scene.sampleHeightSupported && scene.sampleHeightMostDetailed) {
      try {
        const res = await scene.sampleHeightMostDetailed(
          [C.Cartographic.fromDegrees(lon, lat)],
          model ? [model] : [],
        );
        const h = res?.[0]?.height;
        if (typeof h === 'number' && isFinite(h)) return h;
      } catch {}
    }
    if (!allowFallback) return null;
    return streets?.groundHeightAt?.(cx, cy) ?? 0;
  };

  const applyClip = (ts = tileset()) => {
    if (!ts || !C.ClippingPolygon || !C.ClippingPolygonCollection) return false;
    // Inset clip by 0.5 m per side so the 44.4 m x 26.4 m GroundSkirt overlaps tiles cleanly.
    const degs = blockPolygonDegrees({...block, lengthM: block.lengthM - 1.0, widthM: block.widthM - 1.0});
    const positions = C.Cartesian3.fromDegreesArray(degs.flat());
    ts.clippingPolygons = new C.ClippingPolygonCollection({
      polygons: [new C.ClippingPolygon({positions})],
      inverse: false,
    });
    clippedTs = ts;
    return true;
  };

  const refineHeightFromEdge = async (myGen, m) => {
    if (myGen !== gen || model !== m || status !== 'ready') return;
    // Sample unclipped road edge just outside the clip boundary so tiles stay clipped.
    const rad = block.headingDeg * Math.PI / 180;
    const edge = [
      block.centerLocal[0] + (block.lengthM * 0.5 + 1.5) * Math.cos(rad),
      block.centerLocal[1] + (block.lengthM * 0.5 + 1.5) * Math.sin(rad),
    ];
    const refinedH = await sampleBlockCenterHeight(false, edge);
    if (myGen !== gen || model !== m || status !== 'ready') return;
    if (refinedH != null && Math.abs(refinedH - activeBaseH) > 0.15) {
      activeBaseH = refinedH;
      m.modelMatrix = buildModelMatrix(refinedH);
    }
  };

  const bindTileset = (myGen, m) => {
    const ts = tileset();
    if (!applyClip(ts)) return;
    if (unsubTiles) { try { unsubTiles(); } catch {} unsubTiles = null; }
    if (ts.allTilesLoaded?.addEventListener) {
      unsubTiles = ts.allTilesLoaded.addEventListener(() => {
        if (unsubTiles) { try { unsubTiles(); } catch {} unsubTiles = null; }
        refineHeightFromEdge(myGen, m);
      });
    }
  };

  async function startLoad() {
    if (status === 'loading' || status === 'ready' || failedInVisit) return;
    const myGen = ++gen;
    status = 'loading';
    abortCtrl = new AbortController();
    loadTimer = setTimeout(() => failFallback(myGen, 'timeout'), block.timeoutMs);
    let objUrl = null;
    try {
      const resp = await fetch(new URL(block.url, import.meta.url).href, {signal: abortCtrl.signal});
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const lenHdr = Number(resp.headers.get('content-length') || '0');
      if (lenHdr > block.maxBytes) throw new Error(`Pack exceeds maxBytes (${lenHdr})`);
      const blob = await resp.blob();
      if (blob.size > block.maxBytes) throw new Error(`Pack exceeds maxBytes (${blob.size})`);
      if (myGen !== gen) return;

      const baseH = await sampleBlockCenterHeight(true);
      if (myGen !== gen) return;
      const modelMatrix = buildModelMatrix(baseH);

      objUrl = URL.createObjectURL(blob);
      const m = await C.Model.fromGltfAsync({
        url: objUrl,
        modelMatrix,
        scale: 1.0,
        shadows: phone ? C.ShadowMode.DISABLED : C.ShadowMode.RECEIVE_ONLY,
        incrementallyLoadTextures: false,
      });

      if (myGen !== gen || !shouldLoadBlock({areaId: lastAreaId, cameraHeightM: lastCamH, enabled})) {
        try { m.destroy?.(); } catch {}
        return;
      }

      model = scene.primitives.add(m);
      unsubModelErr = m.errorEvent?.addEventListener?.(err => failFallback(myGen, err)) || null;
      const finalizeReady = () => {
        if (myGen !== gen || model !== m) return;
        if (loadTimer) {
          clearTimeout(loadTimer);
          loadTimer = null;
        }
        activeBaseH = baseH;
        status = 'ready';
        bindTileset(myGen, m);
      };
      if (m.ready) {
        finalizeReady();
      } else if (m.readyEvent?.addEventListener) {
        m.readyEvent.addEventListener(finalizeReady);
      } else {
        finalizeReady();
      }
    } catch (err) {
      failFallback(myGen, err);
    } finally {
      if (abortCtrl && myGen === gen) abortCtrl = null;
      if (objUrl) setTimeout(() => URL.revokeObjectURL(objUrl), 4000);
    }
  }

  function update(areaId, cameraHeightM) {
    lastAreaId = areaId || 0;
    lastCamH = Number.isFinite(cameraHeightM) ? cameraHeightM : Infinity;
    const want = shouldLoadBlock({areaId: lastAreaId, cameraHeightM: lastCamH, enabled});
    if (!want) {
      if (status !== 'idle' || failedInVisit) unmount(true);
      return;
    }
    if (status === 'idle' && !failedInVisit) startLoad();
    else if (status === 'ready' && model) {
      const ts = tileset();
      if (ts && clippedTs !== ts) bindTileset(gen, model);
    }
  }

  function setEnabled(on) {
    const next = !!on;
    if (next === enabled) return enabled;
    enabled = next;
    if (!enabled) unmount(true);
    else update(lastAreaId, lastCamH);
    return enabled;
  }

  function groundHeightAt(localX, localY) {
    if (status !== 'ready' || activeBaseH == null) return null;
    const off = authoredGroundOffset(block, localX, localY);
    return off == null ? null : activeBaseH + off;
  }

  return {
    update,
    setEnabled,
    groundHeightAt,
    primitives: () => (model ? [model] : []),
    get enabled() { return enabled; },
    get status() { return status; },
    get ready() { return status === 'ready'; },
    get block() { return block; },
  };
}
