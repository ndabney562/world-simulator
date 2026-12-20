// Runtime loader and safe ClippingPolygonCollection manager for georeferenced PBR street blocks.
// Enforces pilot caps: 1 pack in flight, <= 5 MiB transferred, <= 10 s fetch timeout,
// tile clipping applied ONLY after model.readyEvent, and immediate restore on exit/timeout/error.

import {
  authoredGroundOffset,
  blockEnuBasis,
  blockForArea,
  blockPolygonDegrees,
  blockRoadSamplePointsLocal,
  resolveStreetBlockEnabled,
  shouldLoadBlock,
  validateBlockRoadHeights,
} from './street-block-rules.js';
import {toLatLon} from './streets-rules.js';

export function initStreetBlock({C, viewer, tileset = () => null, streets, phone = false, defaultEnabled = true}) {
  const scene = viewer.scene;

  let enabled = Boolean(defaultEnabled);
  try {
    const q = new URLSearchParams(globalThis.location?.search || '').get('streetBlock');
    enabled = resolveStreetBlockEnabled({defaultEnabled, queryValue: q});
  } catch {}

  let status = 'idle'; // 'idle' | 'loading' | 'ready' | 'failed'
  let activeBlock = null;
  let model = null;
  let activeBaseH = null;
  let clippedTs = null;
  let checkedTs = null; // tileset the block's road height was checked against (clip only after it passes)
  let checkingGen = -1; // mount generation of the tile check in flight (an abandoned one never blocks the next block)
  let gen = 0;
  let abortCtrl = null;
  let loadTimer = null;
  let unsubTiles = null;
  let unsubModelErr = null;
  let lastAreaId = 0;
  let lastCamH = Infinity;
  let failedAreaId = 0;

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
    activeBlock = null;
    activeBaseH = null;
    checkedTs = null;
    status = 'idle';
    if (resetFail) failedAreaId = 0;
  };

  const failFallback = (myGen, block, reason) => {
    if (myGen !== gen) return;
    console.warn(`street-block (${block?.id || 'unknown'}) fallback to baseline:`, reason?.message || reason);
    failedAreaId = block?.areaId || lastAreaId || 0;
    unmount(false);
    status = 'failed';
  };

  // Restore cleanly if WebGL context is lost
  scene.canvas?.addEventListener?.('webglcontextlost', () => { unmount(false); });

  const buildModelMatrix = (block, baseH) => {
    const [cx, cy] = block.centerLocal;
    const [lat, lon] = toLatLon(block.originLat, block.originLon, cx, cy);
    const pos = C.Cartesian3.fromDegrees(lon, lat, baseH);
    const enu = C.Transforms.eastNorthUpToFixedFrame(pos);
    const {xAxis, yAxis, zAxis, cesiumRotZDeg} = blockEnuBasis(block.headingDeg);
    const rot = C.Matrix3.fromColumnMajorArray
      ? C.Matrix3.fromColumnMajorArray([...xAxis, ...yAxis, ...zAxis])
      : C.Matrix3.fromRotationZ(C.Math.toRadians(cesiumRotZDeg));
    return C.Matrix4.multiplyByMatrix3(enu, rot, new C.Matrix4());
  };

  const sampleBlockHeight = async (block, allowFallback = true, atLocal = null) => {
    const ts = tileset();
    if (ts && scene.sampleHeightSupported && scene.sampleHeightMostDetailed) {
      const pts = atLocal ? [atLocal] : blockRoadSamplePointsLocal(block);
      const cartos = pts.map(([x, y]) => {
        const [lat, lon] = toLatLon(block.originLat, block.originLon, x, y);
        return C.Cartographic.fromDegrees(lon, lat);
      });
      try {
        const res = await scene.sampleHeightMostDetailed(cartos, model ? [model] : []);
        const heights = (Array.isArray(res) ? res : []).map(r => r?.height);
        if (atLocal) {
          const h = heights[0];
          if (typeof h === 'number' && isFinite(h)) return h;
        } else {
          const check = validateBlockRoadHeights(heights);
          if (check.ok) return check.baseH;
          return null;
        }
      } catch {}
      if (!atLocal) return null;
    }
    if (!allowFallback) return null;
    const [cx, cy] = atLocal || block.centerLocal;
    return streets?.groundHeightAt?.(cx, cy) ?? 0;
  };

  const applyClip = (block, ts = tileset()) => {
    if (!block || !ts || !C.ClippingPolygon || !C.ClippingPolygonCollection) return false;
    // Inset clip by 0.5 m per side so the oversized GroundSkirt overlaps tiles cleanly.
    const degs = blockPolygonDegrees({...block, lengthM: block.lengthM - 1.0, widthM: block.widthM - 1.0});
    const positions = C.Cartesian3.fromDegreesArray(degs.flat());
    ts.clippingPolygons = new C.ClippingPolygonCollection({
      polygons: [new C.ClippingPolygon({positions})],
      inverse: false,
    });
    clippedTs = ts;
    return true;
  };

  const refineHeightFromEdge = async (myGen, block, m) => {
    if (myGen !== gen || model !== m || activeBlock !== block || status !== 'ready') return;
    // Sample unclipped road edges at both ends just outside the clip boundary.
    const rad = block.headingDeg * Math.PI / 180;
    const d = block.lengthM * 0.5 + 1.5;
    const edges = [-1, 1].map(sgn => [
      block.centerLocal[0] + sgn * d * Math.cos(rad),
      block.centerLocal[1] + sgn * d * Math.sin(rad),
    ]);
    const sampled = await Promise.all(edges.map(pt => sampleBlockHeight(block, false, pt)));
    if (myGen !== gen || model !== m || activeBlock !== block || status !== 'ready') return;
    const check = validateBlockRoadHeights(sampled);
    if (check.ok && Math.abs(check.baseH - activeBaseH) > 0.15) {
      activeBaseH = check.baseH;
      m.modelMatrix = buildModelMatrix(block, check.baseH);
    }
  };

  const bindTileset = async (myGen, block, m) => {
    const ts = tileset();
    if (!ts || checkingGen === myGen || checkedTs === ts) return;
    // A block mounted on the fallback ground (tiles not there yet) is checked against the arriving tiles' road first:
    // only a block whose road heights pass is clipped in; otherwise the tiles' own road stays and the block hides.
    // While the check runs the block and its authored ground are suspended, so neither overlaps the arriving tiles.
    checkingGen = myGen;
    m.show = false; activeBaseH = null;
    const baseH = await sampleBlockHeight(block, false);
    if (checkingGen === myGen) checkingGen = -1;
    if (myGen !== gen || model !== m || activeBlock !== block || tileset() !== ts) return;
    // Rejected: hide it and drop its authored ground too, so residents follow the visible tile road.
    if (baseH == null) { checkedTs = ts; m.show = false; activeBaseH = null; clearClip(); return; }
    // Passed: shown only once its clip is in, and marked checked only then, so a failed clip is retried.
    activeBaseH = baseH; m.modelMatrix = buildModelMatrix(block, baseH);
    if (!applyClip(block, ts)) { activeBaseH = null; return; }
    checkedTs = ts; m.show = true;
    if (unsubTiles) { try { unsubTiles(); } catch {} unsubTiles = null; }
    if (ts.allTilesLoaded?.addEventListener) {
      unsubTiles = ts.allTilesLoaded.addEventListener(() => {
        if (unsubTiles) { try { unsubTiles(); } catch {} unsubTiles = null; }
        refineHeightFromEdge(myGen, block, m);
      });
    }
  };

  async function startLoad(block) {
    if (!block || status === 'loading' || status === 'ready' || failedAreaId === block.areaId) return;
    const myGen = ++gen;
    activeBlock = block;
    status = 'loading';
    abortCtrl = new AbortController();
    loadTimer = setTimeout(() => failFallback(myGen, block, 'timeout'), block.timeoutMs);
    let objUrl = null;
    try {
      const resp = await fetch(new URL(block.url, import.meta.url).href, {signal: abortCtrl.signal});
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const lenHdr = Number(resp.headers.get('content-length') || '0');
      if (lenHdr > block.maxBytes) throw new Error(`Pack exceeds maxBytes (${lenHdr})`);
      const blob = await resp.blob();
      if (blob.size > block.maxBytes) throw new Error(`Pack exceeds maxBytes (${blob.size})`);
      if (myGen !== gen) return;

      const baseH = await sampleBlockHeight(block, true);
      if (myGen !== gen) return;
      if (baseH == null) {
        failFallback(myGen, block, 'alignment-unverified');
        return;
      }
      const modelMatrix = buildModelMatrix(block, baseH);

      objUrl = URL.createObjectURL(blob);
      const m = await C.Model.fromGltfAsync({
        url: objUrl,
        modelMatrix,
        scale: 1.0,
        shadows: phone ? C.ShadowMode.DISABLED : C.ShadowMode.RECEIVE_ONLY,
        incrementallyLoadTextures: false,
      });

      if (
        myGen !== gen
        || lastAreaId !== block.areaId
        || !shouldLoadBlock({areaId: lastAreaId, cameraHeightM: lastCamH, enabled})
      ) {
        try { m.destroy?.(); } catch {}
        return;
      }

      model = scene.primitives.add(m);
      unsubModelErr = m.errorEvent?.addEventListener?.(err => failFallback(myGen, block, err)) || null;
      const finalizeReady = () => {
        if (myGen !== gen || model !== m) return;
        if (loadTimer) {
          clearTimeout(loadTimer);
          loadTimer = null;
        }
        activeBaseH = baseH;
        status = 'ready';
        bindTileset(myGen, block, m);
      };
      if (m.ready) {
        finalizeReady();
      } else if (m.readyEvent?.addEventListener) {
        m.readyEvent.addEventListener(finalizeReady);
      } else {
        finalizeReady();
      }
    } catch (err) {
      failFallback(myGen, block, err);
    } finally {
      if (abortCtrl && myGen === gen) abortCtrl = null;
      if (objUrl) setTimeout(() => URL.revokeObjectURL(objUrl), 4000);
    }
  }

  function update(areaId, cameraHeightM) {
    lastAreaId = areaId || 0;
    lastCamH = Number.isFinite(cameraHeightM) ? cameraHeightM : Infinity;
    const targetBlock = blockForArea(lastAreaId);
    const want = Boolean(targetBlock && shouldLoadBlock({areaId: lastAreaId, cameraHeightM: lastCamH, enabled}));
    if (!want) {
      if (status !== 'idle' || failedAreaId) unmount(true);
      return;
    }
    if (activeBlock && activeBlock.id !== targetBlock.id) {
      unmount(true);
    }
    if (failedAreaId && failedAreaId !== targetBlock.areaId) {
      unmount(true);
    }
    if (status === 'idle' && failedAreaId !== targetBlock.areaId) {
      startLoad(targetBlock);
    } else if (status === 'ready' && model && activeBlock) {
      const ts = tileset();
      if (ts && checkedTs !== ts) bindTileset(gen, activeBlock, model);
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
    if (status !== 'ready' || activeBaseH == null || !activeBlock) return null;
    const off = authoredGroundOffset(activeBlock, localX, localY);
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
    get block() { return activeBlock; },
  };
}
