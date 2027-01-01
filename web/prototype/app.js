// Unified zoom prototype: one continuous, physically scaled zoom from a street to the
// observable universe. Cesium draws the real Earth (Google Photorealistic 3D Tiles) up to
// SWITCH_M from Earth's centre; past that a three.js space view takes over with the camera at
// the same Earth-fixed position, so the Earth dot, Moon and Sun sit where Cesium drew them.
import * as THREE from 'three';
import {loadSim} from './sim.js';
import {initBiomeFlyer} from './biome-flyer.js';
import {initBiomeFlyer3D} from './biome-flyer-3d.js';
import {estimateElevationM, SPACE_BODY_PHYSICS} from './biome-flyer-rules.js';
import {initPlague, spaceLayer} from './plague.js';
import {initStreets} from './streets.js';
import {initStreetBlock} from './street-block.js';
import {streetCameraProfile, computeStreetWheelStep, clampStreetCameraHeight, STREET_CAM} from './street-camera-rules.js';
import {initMicro} from './micro.js';
import {initPersonFigure} from './person-figure.js';
import {initFx} from './fx.js';
import {initSfx, muteButton} from './sfx.js';
import {initGlobeLook, gradeTiles} from './globe-look.js';
import {OPENING_VIEW} from './look-rules.js';
import {initSpaceLook} from './space-look.js';
import {declutter, showcaseBand, SHOWCASE, discPose, easeDir, NAMED_STARS, equatorialUnit} from './look-rules.js';
import {fmtWidth, MICRO_MIN_L, PERSON_MAX_L} from './micro-rules.js';
import {DEEP_MIN_L, DEEP_STOPS, rulerFracForL, LForRulerFrac, fmtWidthDeep, deepZoomStepScale} from './deep-scales-rules.js';
import {DEPTH_LAYERS, layerForState, clampLForLayer, parentLayerOf, childLayerOf, depthNavState, readoutForLayer} from './depth-lock-rules.js';
import {SCALE_LADDER, scaleTransitionCue, stepScaleStop, warpDirection} from './scale-ladder-rules.js';
import {BIO_SYSTEMS} from './bio-systems-rules.js';
import {MATTER_TYPES} from './matter-rules.js';
import {PATHOGEN_INFO, stopLFor} from './pathogen-rules.js';
import {nearestStop, RAIL_DRAG_PX} from './hud-rules.js';
import {createCrisisController, CRISIS_DAYS_PER_TICK} from './fun-crisis-controller.js';
import {horizontalFov, heightForWidth, earthZoomCeiling, collisionQueryDue, guardCameraRotate, viewerResolutionScale, streetTilesetSettings} from './view-math.js';
import {AREAS} from './streets-rules.js';

const C = globalThis.Cesium;
const AU = 1.495978707e11, LY = 9.4607e15, R_EARTH = 6371000;
const SWITCH_M = 2.0e9;            // camera distance from Earth's centre where space takes over
const MIN_L = MICRO_MIN_L, FLOOR_L = DEEP_MIN_L, MAX_L = 27.0; // log10 of visible width (Planck scale to universe)
const EARTH_MIN_L = 0.3;           // Cesium alone goes no closer; below is person mode and the micro view
const PHONE = !!globalThis.matchMedia?.('(pointer: coarse)').matches; // an iPhone: smaller tile cache, coarser tiles
const toast = (msg, ms = 2600) => { const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), ms); };

// ---------- scale landmarks (ruler + readout) ----------
const LANDMARKS = [
  ...DEEP_STOPS.slice().reverse().map(s => ({L: s.L, name: s.name, key: s.key})),
  {L: -6.6, name: 'Virus', key: 'Pathogen'}, {L: -4.2, name: 'Cell', key: 'Cell'}, {L: -3.3, name: 'Tissue'}, {L: -2.55, name: 'Capillary'},
  {L: -0.38, name: 'Body', key: 'Body'}, {L: 0.3, name: 'Human', key: 'Human'}, {L: 1.6, name: 'Building'}, {L: 2.4, name: 'Street', key: 'Street'}, {L: 3.4, name: 'District'},
  {L: 4.6, name: 'City', key: 'City'}, {L: 6.0, name: 'Region'}, {L: 7.1, name: 'Planet Earth', key: 'Planet'}, {L: 9.0, name: 'Orbital'},
  {L: 11.5, name: 'Inner System'}, {L: 13.1, name: 'Solar System', key: 'Solar System'}, {L: 15.0, name: 'Oort Cloud'},
  {L: 17.2, name: 'Interstellar', key: 'Interstellar'}, {L: 18.5, name: 'Local Arm'}, {L: 21.0, name: 'Milky Way', key: 'Galaxy'},
  {L: 23.0, name: 'Local Group'}, {L: 24.3, name: 'Supercluster'}, {L: 26.9, name: 'Observable Universe', key: 'Universe'},
];
const VIRUS_LANDMARK_IDX = DEEP_STOPS.length;
// The readout leads with plain words (the nearest landmark), then the width, then the power of ten.
let currentL = 2.5, lastReadout = '';
const readoutEl = document.getElementById('readout');
function updateReadout(L) {
  const layerId = syncDepthLayer();
  const matterId = micro?.matter || 'human';
  const matterLabel = MATTER_TYPES[matterId]?.shortLabel || '';
  const bioSystemId = micro?.bioSystem || 'atlas';
  const bioSystemLabel = BIO_SYSTEMS[bioSystemId]?.shortLabel || '';
  const r = readoutForLayer({
    layerId,
    L,
    landmarks: LANDMARKS,
    matterId,
    matterLabel,
    bioSystemId,
    bioSystemLabel,
    personFollowing: !!micro?.following,
  });
  currentL = r.L;
  const key = `${r.layerId}|${r.L.toFixed(1)}|${r.name}`;
  if (key !== lastReadout) {
    lastReadout = key;
    readoutEl.dataset.l = r.L.toFixed(2);
    readoutEl.dataset.layer = r.layerId;
    document.body.dataset.depthLayer = r.layerId;
    document.getElementById('scale-ref').textContent = r.name;
    document.getElementById('scale-sub').textContent = r.useDeepFmt ? fmtWidthDeep(r.L) : fmtWidth(10 ** r.L);
    document.getElementById('scale-main').innerHTML = `10<sup>${r.L.toFixed(1)}</sup> m`;
  }
  rulerThumb(r.L);
}

// ---------- ruler ----------
const track = document.getElementById('ruler-track'), thumb = document.getElementById('ruler-thumb');
const yOf = L => `${rulerFracForL(L) * 100}%`;
for (const m of LANDMARKS) {
  const d = document.createElement('div'); d.className = 'mark' + (m.off ? ' off' : '') + (m.key ? ' key' : '');
  d.dataset.name = m.key || (m.off ? `${m.name} (coming soon)` : m.name);
  d.title = m.off ? `${m.name}: coming soon` : `Zoom to ${m.name}`;
  d.style.top = yOf(m.L); d.addEventListener('click', e => { e.stopPropagation(); if (m.off) toast(`${m.name} scale is coming soon.`); else flyToL(m.L); });
  track.appendChild(d); m.el = d;
}
// + and − step one power of ten; no gesture needed to discover zoom.
document.getElementById('zoom-in').addEventListener('click', () => flyToL(currentL - deepZoomStepScale(currentL)));
document.getElementById('zoom-out').addEventListener('click', () => {
  // Earth's L is clamped at its top bound, so a plain step could never reach Space: cross the boundary explicitly (ADR 0052).
  const next = currentL + deepZoomStepScale(currentL);
  if (syncDepthLayer() === 'earth' && next >= DEPTH_LAYERS.earth.maxL) return enterLayer('space', {L: Math.max(9.2, LforDist(SWITCH_M) + 0.15)});
  flyToL(next);
});
let thumbL = NaN;
function rulerThumb(L) { if (L === thumbL) return; thumbL = L; thumb.style.top = `calc(12px + (100% - 24px) * ${rulerFracForL(L)})`; for (const m of LANDMARKS) m.el.classList.toggle('near', Math.abs(m.L - L) < 0.45); }
(() => { // drag the ruler to scrub the zoom; a tap flies to the nearest named stop
  const ruler = document.getElementById('ruler-bar'); let press = null;
  const Lat = y => { const r = track.getBoundingClientRect(); return LForRulerFrac((y - r.top) / r.height); };
  ruler.addEventListener('pointerdown', e => { if (e.target.classList.contains('mark') && getComputedStyle(e.target).pointerEvents !== 'none') return; press = {y: e.clientY, drag: false}; ruler.setPointerCapture(e.pointerId); });
  ruler.addEventListener('pointermove', e => {
    if (!press) return;
    if (!press.drag && Math.abs(e.clientY - press.y) < RAIL_DRAG_PX) return;
    press.drag = true; flyToL(Lat(e.clientY), true);
  });
  ruler.addEventListener('pointerup', e => { if (!PHONE && press && !press.drag) flyToL(nearestStop(Lat(e.clientY), LANDMARKS.filter(m => m.key && !m.off).map(m => m.L))); press = null; });
  ruler.addEventListener('pointercancel', () => { press = null; });
})();

// ---------- Earth (Cesium) ----------
const cfg = globalThis.WORLD_SIM_TILES_CONFIG || {};
let ionToken = ''; try { ionToken = localStorage.getItem('worldsim.ionToken') || ''; } catch (e) {}
ionToken = ionToken || cfg.ionToken || '';
C.Ion.defaultAccessToken = ionToken;
const viewer = new C.Viewer('earth', {
  baseLayer: false, baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false,
  navigationHelpButton: false, animation: false, timeline: false, fullscreenButton: false, infoBox: false,
  selectionIndicator: false, creditContainer: document.getElementById('credits'),
  contextOptions: {webgl: {alpha: false}},
});
const scene = viewer.scene, ccam = viewer.camera;
guardCameraRotate(ccam);
viewer.useBrowserRecommendedResolution = false;
viewer.resolutionScale = viewerResolutionScale({phone: PHONE, dpr: devicePixelRatio || 1});
scene.msaaSamples = 1;
if (scene.postProcessStages?.fxaa) scene.postProcessStages.fxaa.enabled = !PHONE;
// Offline fallback Earth (Natural Earth II, bundled with Cesium) until photoreal tiles load, and
// for good when there is no key or they fail; hidden once the Google tiles are on screen.
C.TileMapServiceImageryProvider.fromUrl(C.buildModuleUrl('Assets/Textures/NaturalEarthII'))
  .then(p => { scene.imageryLayers.addImageryProvider(p, 0); }).catch(e => console.error(e)); // at the bottom, under the day and night layers
scene.globe.baseColor = C.Color.fromCssColorString('#0b1a2e');
scene.globe.depthTestAgainstTerrain = false;
scene.fog.enabled = true;
scene.fog.screenSpaceErrorFactor = 4.0;
scene.highDynamicRange = false;
viewer.clock.currentTime = C.JulianDate.now();
viewer.clock.shouldAnimate = false;
// Far away: the lit globe with night lights, clouds and atmosphere (globe-look.js); close in: the photoreal tiles.
const globeLook = initGlobeLook({C, viewer, tileset: () => tileset, simDay: () => plague?.snapshot?.day ?? 0});
const ctl = scene.screenSpaceCameraController;
ctl.minimumZoomDistance = 1.5;
// Wheel/pinch zoom stops at Earth's real top bound (ADR 0052), not just the HUD; crossing to Space stays an explicit step.
// The aspect comes from the canvas, not the frustum: Cesium only updates the frustum when it renders, and its loop is paused in Space/Body.
const syncEarthZoomBound = () => {
  const cv = scene.canvas, aspect = cv.clientWidth && cv.clientHeight ? cv.clientWidth / cv.clientHeight : ccam.frustum.aspectRatio;
  const max = earthZoomCeiling(DEPTH_LAYERS.earth.maxL, ccam.frustum.fov, aspect, SWITCH_M * 0.96);
  ctl.maximumZoomDistance = max;
  // A rotate to a wider screen can leave the Earth view wider than maxL: bring it back inside (ADR 0052).
  const onEarth = !document.body.classList.contains('space') && !globalThis.worldSim?.micro?.active;
  const h = ccam.positionCartographic?.height;
  if (onEarth && Number.isFinite(h) && h > max) ccam.moveForward(h - max);
};
syncEarthZoomBound();
addEventListener('resize', () => requestAnimationFrame(syncEarthZoomBound));
ctl.enableCollisionDetection = true;
let tileset = null, tilesFailed = false;
(async () => {
  if (!ionToken) {
    try { scene.imageryLayers.addImageryProvider(new C.OpenStreetMapImageryProvider({url: 'https://tile.openstreetmap.org/'})); } catch (e) {}
    toast('No 3D tiles key: showing OpenStreetMap streets.', 5000);
    return;
  }
  try {
    tileset = await C.createGooglePhotorealistic3DTileset({onlyUsingWithGoogleGeocoder: true});
    tileset.maximumScreenSpaceError = PHONE ? 10 : 8;
    tileset.skipLevelOfDetail = true;
    tileset.baseScreenSpaceError = 1024;
    tileset.skipScreenSpaceErrorFactor = 16;
    tileset.skipLevels = 1;
    tileset.dynamicScreenSpaceError = true;
    tileset.dynamicScreenSpaceErrorDensity = 0.00278;
    tileset.dynamicScreenSpaceErrorFactor = 2.2;
    tileset.dynamicScreenSpaceErrorHeightFalloff = 0.25;
    tileset.foveatedTimeDelay = 0.05;
    tileset.loadSiblings = false;
    tileset.cullWithChildrenBounds = true;
    tileset.cullRequestsWhileMoving = true;
    tileset.cullRequestsWhileMovingMultiplier = 8.0;
    if (PHONE) { // keep iPhone memory bounded while rendering crisp 3D architecture
      tileset.cacheBytes = 256 * 2 ** 20; tileset.maximumCacheOverflowBytes = 96 * 2 ** 20;
    } else {
      tileset.cacheBytes = 384 * 2 ** 20; tileset.maximumCacheOverflowBytes = 128 * 2 ** 20;
    }
    throttleCollision(tileset);
    gradeTiles(C, tileset); // lit by the sim's sun, night side included (globe-look.js)
    scene.primitives.add(tileset);
    tileset.initialTilesLoaded.addEventListener(() => { tileset.__worldSimReady = true; }); // globe-look.js hides the lit globe under them
  } catch (e) { tilesFailed = true; toast('3D tiles failed to load.', 6000); console.error(e); }
})();
// Camera collision with the photoreal tiles, throttled (view-math.js collisionQueryDue): Cesium
// asks for the ground under the camera on every moving frame, and each ask reads tile geometry
// back from the GPU. Other height asks (clamped entities) pass straight through.
const collision = {at: -1e9, h: undefined, p: new C.Cartesian3(), n: 0, real: 0, ms: 0};
function throttleCollision(ts) {
  const getHeight = ts.getHeight.bind(ts);
  ts.getHeight = (carto, sc) => {
    if (carto !== ccam.positionCartographic) return getHeight(carto, sc);
    collision.n++;
    const now = performance.now(), moved = C.Cartesian3.distance(ccam.positionWC, collision.p);
    const cached = collision.h !== undefined && collision.at > 0;
    if (!collisionQueryDue({following: !!micro?.following || !!micro?.active, age: now - collision.at, moved, clearance: carto.height - (collision.h ?? -1e9), cached}))
      return micro?.following || micro?.active ? undefined : collision.h;
    collision.real++; collision.at = now; C.Cartesian3.clone(ccam.positionWC, collision.p);
    collision.h = getHeight(carto, sc); collision.ms += performance.now() - now; // ms: cost of the real asks, for tests/web/perf-profile.mjs
    return collision.h;
  };
}
const STREET_SAMPLE_NEAR_M = 20;
function horizontalDistanceM(a, b) {
  if (!a || !b) return Infinity;
  const dLat = b.latitude - a.latitude, dLon = (b.longitude - a.longitude) * Math.cos((a.latitude + b.latitude) / 2);
  return 6371000 * Math.hypot(dLat, dLon);
}
function validSurfaceSample(c) {
  return typeof collision.h === 'number' && Number.isFinite(collision.h) && collision.at > 0 && !!c
    && horizontalDistanceM(c, C.Cartographic.fromCartesian(collision.p)) <= STREET_SAMPLE_NEAR_M;
}
function streetElevationContext() {
  const c = ccam.positionCartographic;
  const lat = c ? C.Math.toDegrees(c.latitude) : 0;
  const lon = c ? C.Math.toDegrees(c.longitude) : 0;
  const groundH = streets?.corridorGroundAtLatLon?.(lat, lon) ?? 0;
  // With no photoreal tiles the flat fallback street is the surface, so the camera can still reach eye level there.
  const tilesOn = !!ionToken && !tilesFailed;
  // The collision sample is the surface where it was taken: use it only near that spot (an old roof sample must not
  // lift the camera over a road it has since moved to).
  const sampleHere = validSurfaceSample(c);
  // Residents drawn on the fallback street (tiles configured but not arriving) make it the visible surface too, and it
  // stays the camera's surface through the hand-off to real ground until a sample lands under the camera.
  // Its height is held (not the nearest corridor node's, which starts moving as real ground eases in).
  if (streets?.fallbackGround) { streetFallbackLatch = streets.areaId || -1; streetFallbackH = groundH; }
  if (sampleHere || (streetFallbackLatch && streetFallbackLatch !== (streets?.areaId || -1))) streetFallbackLatch = 0;
  let surfaceH = sampleHere ? collision.h : (!tilesOn ? groundH : streetFallbackLatch ? streetFallbackH : null);
  // Just after leaving follow, until a fresh sample lands, the surface is held where follow ended: neither the
  // per-frame clamp nor a wheel tick lifts the camera to the safe floor, and wheel zoom stays reversible.
  // Only near where follow ended: panned away, the safe floor applies until a sample lands.
  if (surfaceH == null && streetSurfaceStale && streetExitSurfaceH != null && c && streetExitAt
    && horizontalDistanceM(c, streetExitAt) <= STREET_SAMPLE_NEAR_M) surfaceH = streetExitSurfaceH;
  return {c, groundH, surfaceH};
}
let streetWasFollowing = false, streetSurfaceStale = false, streetExitSurfaceH = null, streetExitAt = null, streetFallbackLatch = 0, streetFallbackH = 0;
function syncStreetCamera() {
  const following = !!micro?.following;
  if (streetWasFollowing && !following) {
    // Sampling paused while following: drop the old sample (it may be a roof) and ask for the surface here now.
    // Until a fresh one lands the camera is not lifted to the 28 m safe floor.
    collision.at = -1e9; collision.h = undefined; streetSurfaceStale = true;
    const exitH = ccam.positionCartographic?.height;
    streetExitSurfaceH = Number.isFinite(exitH) ? exitH - STREET_CAM.surfaceClearanceM : null;
    streetExitAt = ccam.positionCartographic ? C.Cartographic.clone(ccam.positionCartographic) : null;
    try { tileset?.getHeight?.(ccam.positionCartographic, scene); } catch {}
  }
  streetWasFollowing = following;
  const {c, groundH, surfaceH} = streetElevationContext();
  // Cleared only by a usable sample near the camera (one that set the surface this frame).
  if (streetSurfaceStale && validSurfaceSample(c)) streetSurfaceStale = false;
  const profile = streetCameraProfile({
    heightM: c?.height ?? Infinity,
    groundH,
    surfaceH,
    streetActive: !!streets?.active,
    following,
  });
  ctl.zoomFactor = profile.zoomFactor;
  ctl.inertiaZoom = profile.inertiaZoom;
  if (!following) {
    ctl.minimumZoomDistance = profile.minimumZoomDistance;
    if (profile.dampWheel && c) {
      const safeH = clampStreetCameraHeight({heightM: c.height, groundH, surfaceH});
      if (c.height < safeH - 0.05) {
        ccam.setView({
          destination: C.Cartesian3.fromRadians(c.longitude, c.latitude, safeH),
          orientation: {heading: ccam.heading, pitch: ccam.pitch, roll: ccam.roll},
        });
      }
    }
  }
}
scene.canvas.addEventListener('wheel', e => {
  if (space.active || micro?.active || micro?.following) return;
  const {c, groundH, surfaceH} = streetElevationContext();
  if (!c) return;
  const profile = streetCameraProfile({
    heightM: c.height,
    groundH,
    surfaceH,
    streetActive: !!streets?.active,
    following: false,
  });
  if (!profile.dampWheel) return;
  e.preventDefault();
  e.stopPropagation();
  ccam.cancelFlight();
  const step = computeStreetWheelStep({
    heightM: c.height,
    groundH,
    surfaceH,
    pitchRad: ccam.pitch,
    deltaY: e.deltaY,
    deltaMode: e.deltaMode,
  });
  if (step.moveForwardM > 0) ccam.moveForward(step.moveForwardM);
  else if (step.moveForwardM < 0) ccam.moveBackward(-step.moveForwardM);
  else if (Math.abs(step.deltaH) > 1e-4) ccam.moveUp(step.deltaH);
  const post = ccam.positionCartographic;
  if (post && post.height < step.minHeightM) {
    ccam.setView({
      destination: C.Cartesian3.fromRadians(post.longitude, post.latitude, step.minHeightM),
      orientation: {heading: ccam.heading, pitch: ccam.pitch, roll: ccam.roll},
    });
  }
}, {capture: true, passive: false});
ccam.setView({destination: C.Cartesian3.fromDegrees(OPENING_VIEW.lon, OPENING_VIEW.lat, OPENING_VIEW.height),
  orientation: {heading: 0, pitch: C.Math.toRadians(-90), roll: 0}});

// Visible width at the screen centre: distance to what the centre ray hits, else the height.
let centreDist = 300, lastPick = 0;
const pickedAt = new C.Cartesian3(), pickedDir = new C.Cartesian3();
function earthVisibleWidth(now) {
  const h = ccam.positionCartographic.height;
  const centreFromEarth = C.Cartesian3.magnitude(ccam.positionWC);
  if (PHONE) {
    // Skip synchronous GPU depth-buffer readback (scene.pickPosition) on mobile GPUs to avoid frame stalls.
    centreDist = h < 2e6 ? h / Math.max(0.2, Math.sin(-ccam.pitch)) : centreFromEarth - R_EARTH;
  } else {
    // pickPosition reads the depth buffer back: throttle to avoid GPU pipeline stalls on laptops.
    const moving = !C.Cartesian3.equalsEpsilon(ccam.positionWC, pickedAt, 0, 1e-3) || !C.Cartesian3.equalsEpsilon(ccam.directionWC, pickedDir, 1e-6, 0);
    if (now - lastPick > (moving ? 600 : 1500)) {
      lastPick = now; C.Cartesian3.clone(ccam.positionWC, pickedAt); C.Cartesian3.clone(ccam.directionWC, pickedDir);
      let d = null;
      if (h < 2e6 && scene.pickPositionSupported) {
        const p = scene.pickPosition(new C.Cartesian2(scene.canvas.clientWidth / 2, scene.canvas.clientHeight / 2));
        if (p) d = C.Cartesian3.distance(p, ccam.positionWC);
      }
      centreDist = d && isFinite(d) ? d : (h < 2e6 ? h / Math.max(0.2, Math.sin(-ccam.pitch)) : centreFromEarth - R_EARTH);
    }
  }
  const f = ccam.frustum, aspect = f.aspectRatio;
  const hfov = horizontalFov(f.fov, aspect);
  return 2 * Math.max(centreDist, 1) * Math.tan(hfov / 2);
}

// Search (Google geocoder, required alongside Google tiles).
const geocoder = new C.IonGeocoderService({scene, geocodeProviderType: C.IonGeocodeProviderType.GOOGLE});
document.getElementById('search').addEventListener('keydown', async e => {
  if (e.key !== 'Enter' || !e.target.value.trim()) return;
  try {
    const res = await geocoder.geocode(e.target.value.trim());
    if (!res.length) return toast('No place found.');
    e.target.blur(); micro?.leavePerson();
    const dest = res[0].destination;
    const rect = dest instanceof C.Rectangle ? dest : null;
    const target = rect ? C.Rectangle.center(rect) : C.Cartographic.fromCartesian(dest);
    const span = rect ? Math.max(rect.width, rect.height) * R_EARTH : 400;
    const height = C.Math.clamp(span * 1.1, 250, 4e6);
    ccam.flyTo({destination: C.Cartesian3.fromRadians(target.longitude, target.latitude - (height / R_EARTH) * 0.9, height * 0.75),
      orientation: {heading: 0, pitch: C.Math.toRadians(-40), roll: 0}, duration: 3.2});
    toast(res[0].displayName);
  } catch (err) { console.error(err); toast('Search failed.'); }
});

// ---------- Space (three.js) ----------
const canvas = document.getElementById('space');
const renderer = new THREE.WebGLRenderer({canvas, alpha: true, stencil: true, antialias: !PHONE, powerPreference: 'high-performance', logarithmicDepthBuffer: true});
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, PHONE ? 1.35 : 1.25));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
const sscene = new THREE.Scene();
const scam = new THREE.PerspectiveCamera(60, 1, 1, 1e30);
function resize() { renderer.setSize(innerWidth, innerHeight, false); scam.aspect = innerWidth / innerHeight; scam.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

// Frames: the space scene uses Cesium's Earth-fixed axes (metres). Inertial positions are
// rotated into it with Cesium's TEME->fixed matrix for "now".
const now = C.JulianDate.now();
const i2f = C.Transforms.computeTemeToPseudoFixedMatrix(now, new C.Matrix3());
const toFixed = v => { const out = C.Matrix3.multiplyByVector(i2f, v, new C.Cartesian3()); return new THREE.Vector3(out.x, out.y, out.z); };
const sunPos = toFixed(C.Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(now));
const moonPos = toFixed(C.Simon1994PlanetaryPositions.computeMoonPositionInEarthInertialFrame(now));
const OBL = 23.439 * Math.PI / 180;
// Ecliptic (x toward the vernal equinox) to inertial (equatorial), then to fixed.
const eclToFixed = (x, y, z) => toFixed(new C.Cartesian3(x, y * Math.cos(OBL) - z * Math.sin(OBL), y * Math.sin(OBL) + z * Math.cos(OBL)));
// Sun's ecliptic longitude as seen from Earth -> Earth's heliocentric longitude.
const sunEcl = (() => { const s = C.Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(now); const y = s.y * Math.cos(OBL) + s.z * Math.sin(OBL); return Math.atan2(y, s.x); })();
const daysJ2000 = C.JulianDate.daysDifference(now, C.JulianDate.fromIso8601('2000-01-01T12:00:00Z'));

const sunLight = new THREE.PointLight(0xffffff, 3.2, 0, 0); sunLight.position.copy(sunPos); sscene.add(sunLight);
sscene.add(new THREE.AmbientLight(0x404858, 0.18));
// Lit, textured bodies, the Sun's glow and the real sky (space-look.js); textures load on the first trip to space.
const look = initSpaceLook({THREE, renderer, sscene, sunPos, i2f});
const earth = look.earth;
const moonMesh = look.planet('Moon', 1737400, 0x9a9a96, moonPos).mesh;

// Planets: circular orbits at true radii, true sizes, today's mean longitudes (J2000 elements).
const PLANETS = [
  ['Mercury', 0.387, 2439700, 252.25, 4.09233, 0x9c9389], ['Venus', 0.723, 6051800, 181.98, 1.60213, 0xe3c58f],
  ['Mars', 1.524, 3389500, 355.45, 0.52403, 0xc1663f], ['Jupiter', 5.203, 69911000, 34.40, 0.08309, 0xd2b48c],
  ['Saturn', 9.537, 58232000, 49.94, 0.03346, 0xe6d3a3], ['Uranus', 19.19, 25362000, 313.23, 0.01173, 0x9fd8e3],
  ['Neptune', 30.07, 24622000, 304.88, 0.00598, 0x4b70dd], ['Pluto', 39.48, 1188300, 238.93, 0.00397, 0xcdbfa8],
];
const sunFromEarthEcl = new THREE.Vector3(Math.cos(sunEcl), Math.sin(sunEcl), 0).multiplyScalar(AU);
const helioToFixed = (x, y) => eclToFixed(x + sunFromEarthEcl.x, y + sunFromEarthEcl.y, 0);
const objects = [ // things that get a screen label
  {name: 'Earth', pos: new THREE.Vector3(), r: R_EARTH, show: [7.6, 12.6]}, // off by the Solar System stop, where it sits on the Sun
  {name: 'Moon', pos: moonPos, r: 1737400, show: [8.3, 11.2]},
  {name: 'Sun', pos: sunPos, r: 6.957e8, show: [9.6, 12.6]}, // not at the Solar System stop: Jupiter's and Saturn's labels need the room
  {name: 'Sun', pos: sunPos, r: 6.957e8, show: [14.6, 17.2]},
];
const spaceTargets = [{mesh: earth, obj: objects[0]}, {mesh: moonMesh, obj: objects[1]}];
const innerOrbits = [], outerOrbits = []; // orbits inside 2 AU fade out at the Solar System stop, where they would ring the Sun
for (const [name, a, r, L0, rate, color] of PLANETS) {
  const orbitMat = new THREE.LineBasicMaterial({color: new THREE.Color(color).lerp(new THREE.Color(0xbfdcff), 0.45), transparent: true, opacity: 0.42, depthWrite: false}); // each orbit in its planet's colour
  const lon = (L0 + rate * daysJ2000) * Math.PI / 180;
  const p = look.planet(name, r, color, helioToFixed(a * AU * Math.cos(lon), a * AU * Math.sin(lon))).mesh;
  const obj = {name, pos: p.position, r, show: [Math.log10(a * AU) - 1.8, Math.log10(a * AU) + 2.2]};
  objects.push(obj);
  spaceTargets.push({mesh: p, obj});
  const pts = []; for (let i = 0; i <= 256; i++) { const t = i / 256 * Math.PI * 2; pts.push(helioToFixed(a * AU * Math.cos(t), a * AU * Math.sin(t))); }
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), orbitMat); sscene.add(line);
  (a < 2 ? innerOrbits : outerOrbits).push(orbitMat);
}
{ // Earth's own orbit
  const pts = []; for (let i = 0; i <= 256; i++) { const t = i / 256 * Math.PI * 2; pts.push(helioToFixed(AU * Math.cos(t), AU * Math.sin(t))); }
  const m = new THREE.LineBasicMaterial({color: 0x6fb0ff, transparent: true, opacity: 0.7, depthWrite: false}); m.userData.base = 0.7; innerOrbits.push(m);
  sscene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), m));
}
// Point clouds (positions relative to their own origin to keep float32 precision).
const P_SCALE = PHONE ? 0.35 : 0.65; // keep memory & additive overdraw lean while preserving visual density
const pCount = n => Math.max(60, Math.round(n * P_SCALE));
function cloud(n, origin, gen, color, size, opacity = 0.9) {
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), c = new THREE.Color();
  for (let i = 0; i < n; i++) { const [x, y, z, k] = gen(i); pos.set([x, y, z], i * 3); c.set(color).multiplyScalar(k ?? 1); col.set([c.r, c.g, c.b], i * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({size, sizeAttenuation: false, map: look.starTex, vertexColors: true, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending}));
  pts.position.copy(origin); sscene.add(pts); return pts;
}
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
const kuiper = cloud(pCount(2500), sunPos, () => { const r = (30 + rnd() * 25) * AU, t = rnd() * Math.PI * 2; const v = eclToFixed(r * Math.cos(t), r * Math.sin(t), gauss() * 3 * AU); return [v.x, v.y, v.z, 0.25 + rnd() * 0.35]; }, 0x9fb0c8, 1.1, 0.5); // faint: a belt, not a smear over the planets
// The main asteroid belt between Mars and Jupiter (2.1 to 3.3 AU).
const belt = cloud(pCount(3000), sunPos, () => { const r = (2.1 + rnd() * 1.2) * AU, t = rnd() * Math.PI * 2; const v = eclToFixed(r * Math.cos(t), r * Math.sin(t), gauss() * 0.12 * AU); return [v.x, v.y, v.z, 0.35 + rnd() * 0.5]; }, 0xd8c3a0, 1.8, 0);
const oort = cloud(pCount(6000), sunPos, () => { const r = (2000 + rnd() ** 0.5 * 98000) * AU, u = rnd() * 2 - 1, t = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u); return [r * s * Math.cos(t), r * s * Math.sin(t), r * u, 0.35]; }, 0x9fb7d9, 1.2, 0.6);
const STAR_COLORS = [0xffd2a1, 0xfff4e8, 0xcad8ff, 0xffb46b];
const neighbours = cloud(pCount(6000), sunPos, () => { const r = 4.2 * LY + rnd() ** 0.33 * 300 * LY, u = rnd() * 2 - 1, t = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u); return [r * s * Math.cos(t), r * s * Math.sin(t), r * u, 0.35 + rnd() * 0.8]; }, 0xfff4e8, 2.4);
objects.push({name: 'Oort Cloud', sub: 'comets, out to ~1.5 ly', pos: sunPos.clone().add(eclToFixed(0, 0, 1).multiplyScalar(0.9e5 * AU)), r: 1, show: [14.4, 16.2]});
// The Sun's named neighbours, bright and labelled, at their real directions and distances.
const namedStars = cloud(NAMED_STARS.length, sunPos, i => { const [, ra, dec, ly] = NAMED_STARS[i], v = toFixed(new C.Cartesian3(...Object.values(equatorialUnit(ra, dec)))).multiplyScalar(ly * LY); return [v.x, v.y, v.z, 1]; }, 0xffffff, 9, 0);
NAMED_STARS.forEach(([name, , , ly, col], i) => {
  namedStars.geometry.attributes.color.setXYZ(i, ...new THREE.Color(col).toArray());
  const p = namedStars.geometry.attributes.position; objects.push({name, sub: `${ly} light-years`, pos: new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i)).add(sunPos), r: 1, show: [15.9, 18.3], star: true});
});
{ // real star colours: M red-orange, K orange, G yellow-white, F and A white, B blue
  const STAR_TINTS = [0xffb07a, 0xffcf9e, 0xfff1dc, 0xf6f8ff, 0xcfdcff, 0xa9c1ff], col = neighbours.geometry.attributes.color, c = new THREE.Color();
  for (let i = 0; i < col.count; i++) { const k = col.getX(i); c.set(STAR_TINTS[Math.min(5, Math.floor(rnd() ** 1.6 * 6))]).multiplyScalar(k); col.setXYZ(i, c.r, c.g, c.b); }
}
// Milky Way: two-arm log spiral with a bar, Sun 26,000 ly from the centre, disk tilted ~60 deg to the ecliptic.
const GC_DIR = eclToFixed(-0.05487556, -0.8734371, -0.48383502).normalize(); // galactic centre direction (ecliptic-ish approx)
const gcPos = sunPos.clone().add(GC_DIR.clone().multiplyScalar(26000 * LY));
const galNormal = eclToFixed(0.0, 0.48, 0.88).projectOnPlane(GC_DIR).normalize(); // square to the centre's direction: the Sun lies in the disc
const galX = GC_DIR.clone().negate().projectOnPlane(galNormal).normalize(), galY = new THREE.Vector3().crossVectors(galNormal, galX);
function galaxyPoint(radiusLy, armTwist) {
  const arm = rnd() < 0.5 ? 0 : Math.PI, rr = (rnd() ** 0.6) * radiusLy;
  const theta = arm + Math.log(rr / 1500 + 1) * armTwist + gauss() * 0.28;
  const core = rnd() < 0.18, r = core ? Math.abs(gauss()) * radiusLy * 0.08 : rr;
  const x = r * Math.cos(theta) * LY, y = r * Math.sin(theta) * LY, z = gauss() * (core ? 1500 : 600) * LY;
  return [x, y, z, core ? 1.4 : 0.6 + rnd() * 0.6];
}
const galaxy = look.galaxy(pCount(70000), gcPos, [galX, galY, galNormal], 52000, 2.6, rnd, gauss, LY), gal = galaxy.stars;
objects.push({name: 'Milky Way', sub: 'our galaxy, ~100,000 ly', pos: gcPos.clone().addScaledVector(galY, 47000 * LY), r: 5e4 * LY, show: [20.2, 23.4]}); // named at the disc's far end, clear of 'You are here'
objects.push({name: 'You are here', sub: 'the Sun', pos: sunPos, r: 1, show: [17.5, 21.6], left: true}); // left of the Sun, off the galaxy's core
const andPos = gcPos.clone().add(eclToFixed(0.7, 0.5, 0.2).normalize().multiplyScalar(2.5e6 * LY));
const andromeda = cloud(pCount(30000), andPos, () => { const [x, y, z, k] = galaxyPoint(70000, 2.2); return [x, z * 1.2 + y * 0.35, y, k]; }, 0xffe7c4, 1.8, 0.58);
const andCore = look.glowSprite(0xffd7a8, 0.65); andCore.position.copy(andPos); andCore.scale.setScalar(7.5e4 * LY); andCore.visible = false;
objects.push({name: 'Andromeda', sub: '2.5 million ly away', pos: andPos, r: 7e4 * LY, show: [22.0, 23.8]});
objects.push({name: 'Local Group', sub: '~10 million ly', pos: gcPos.clone().lerp(andPos, 0.5), r: 5e6 * LY, show: [22.5, 24.0]});
// Rich Local Group galaxies (~10 Mly) + nested Laniakea Supercluster web (~520 Mly) + Observable Universe Cosmic Web (93 Gly).
const localGroup = cloud(pCount(240), gcPos, () => { const r = (0.2 + rnd() ** 0.7 * 7.5) * 1e6 * LY, u = rnd() * 2 - 1, t = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u); return [r * s * Math.cos(t), r * s * Math.sin(t), r * u, 0.55 + rnd() * 0.7]; }, 0xffe4c4, 3.0, 0);
function buildCosmicWeb(R, nodeCount, galCount, hazeCount, {hazeSize, ptSize, seeds = [], lineHex = 0x7c6aff}) {
  const nodes = seeds.map(v => v.clone());
  while (nodes.length < nodeCount) {
    const u = rnd() * 2 - 1, t = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    const rad = (0.08 + Math.cbrt(rnd()) * 0.92) * R;
    nodes.push(new THREE.Vector3(rad * s * Math.cos(t), rad * s * Math.sin(t), rad * u));
  }
  const edges = [], seen = new Set();
  for (let i = 0; i < nodes.length; i++) {
    const dists = [];
    for (let j = 0; j < nodes.length; j++) if (i !== j) dists.push([nodes[i].distanceToSquared(nodes[j]), j]);
    dists.sort((a, b) => a[0] - b[0]);
    for (let k = 0; k < Math.min(3, dists.length); k++) {
      const j = dists[k][1], key = i < j ? `${i}_${j}` : `${j}_${i}`;
      if (seen.has(key)) continue; seen.add(key);
      const mid = nodes[i].clone().lerp(nodes[j], 0.5);
      const span = nodes[i].distanceTo(nodes[j]);
      mid.add(new THREE.Vector3(gauss(), gauss(), gauss()).multiplyScalar(span * 0.12));
      edges.push([nodes[i], mid, nodes[j], span]);
    }
  }
  const sampleEdge = (e, u) => {
    const a = e[0], m = e[1], b = e[2], iu = 1 - u;
    return new THREE.Vector3(iu * iu * a.x + 2 * iu * u * m.x + u * u * b.x, iu * iu * a.y + 2 * iu * u * m.y + u * u * b.y, iu * iu * a.z + 2 * iu * u * m.z + u * u * b.z);
  };
  const mkPts = (count, size, attenuate, gen) => {
    const pos = new Float32Array(count * 3), col = new Float32Array(count * 3), c = new THREE.Color();
    for (let i = 0; i < count; i++) { const [x, y, z, hex, k] = gen(i); pos.set([x, y, z], i * 3); c.set(hex).multiplyScalar(k); col.set([c.r, c.g, c.b], i * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.PointsMaterial({size, sizeAttenuation: attenuate, map: look.starTex, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending});
    const p = new THREE.Points(g, m); p.position.copy(gcPos); p.visible = false; sscene.add(p); return p;
  };
  const pts = mkPts(galCount, ptSize, false, i => {
    if (i < galCount * 0.28) {
      const n = nodes[Math.floor(rnd() * nodes.length)], spr = R * 0.022 * Math.abs(gauss());
      const u = rnd() * 2 - 1, t = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      const hex = rnd() < 0.55 ? 0xffd599 : rnd() < 0.82 ? 0xffe9cc : 0xc4b5fd;
      return [n.x + spr * s * Math.cos(t), n.y + spr * s * Math.sin(t), n.z + spr * u, hex, 0.75 + rnd() * 0.65];
    }
    const e = edges[Math.floor(rnd() * edges.length)], p = sampleEdge(e, rnd());
    const jitter = e[3] * (0.025 + rnd() * 0.045);
    const hex = rnd() < 0.45 ? 0xa78bfa : rnd() < 0.78 ? 0x93c5fd : 0xfde68a;
    return [p.x + gauss() * jitter, p.y + gauss() * jitter, p.z + gauss() * jitter, hex, 0.5 + rnd() * 0.65];
  });
  const haze = mkPts(hazeCount, hazeSize, true, i => {
    if (i < nodes.length) return [nodes[i].x, nodes[i].y, nodes[i].z, 0xffc880, 0.55];
    const e = edges[Math.floor(rnd() * edges.length)], p = sampleEdge(e, rnd());
    return [p.x, p.y, p.z, rnd() < 0.65 ? 0x7c5cff : 0x60a5fa, 0.28];
  });
  const linePos = [];
  for (const e of edges) {
    let prev = e[0];
    for (let s = 1; s <= 4; s++) { const next = sampleEdge(e, s / 4); linePos.push(prev.x, prev.y, prev.z, next.x, next.y, next.z); prev = next; }
  }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
  const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({color: lineHex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending}));
  lines.position.copy(gcPos); lines.visible = false; sscene.add(lines);
  return {pts, haze, lines, setOpacity(a) {
    const vis = a > 0.01;
    pts.visible = haze.visible = lines.visible = vis;
    if (!vis) return;
    pts.material.opacity = 0.85 * a; haze.material.opacity = 0.34 * a; lines.material.opacity = 0.22 * a;
  }};
}
const virgoRel = eclToFixed(-0.35, 0.82, 0.44).normalize().multiplyScalar(5.4e7 * LY);
const greatAttrRel = eclToFixed(0.68, -0.52, -0.51).normalize().multiplyScalar(1.8e8 * LY);
const perseusRel = eclToFixed(-0.78, -0.42, 0.46).normalize().multiplyScalar(2.4e8 * LY);
const comaRel = eclToFixed(0.18, 0.88, -0.44).normalize().multiplyScalar(3.2e8 * LY);
const supercluster = buildCosmicWeb(2.8e24, 44, pCount(28000), pCount(2200), {
  hazeSize: 1.9e23, ptSize: 2.2, lineHex: 0x8b7aff,
  seeds: [new THREE.Vector3(0, 0, 0), virgoRel, greatAttrRel, perseusRel, comaRel],
});
objects.push({name: 'Virgo Cluster', sub: '~54 million ly', pos: gcPos.clone().add(virgoRel), r: 8e6 * LY, show: [23.3, 25.1]});
objects.push({name: 'Great Attractor', sub: 'Laniakea core', pos: gcPos.clone().add(greatAttrRel), r: 4e7 * LY, show: [23.7, 25.5]});
objects.push({name: 'Perseus–Pisces', sub: 'supercluster', pos: gcPos.clone().add(perseusRel), r: 5e7 * LY, show: [23.9, 25.6]});
objects.push({name: 'Coma Cluster', sub: '~320 million ly', pos: gcPos.clone().add(comaRel), r: 4e7 * LY, show: [24.0, 25.7]});
const web = buildCosmicWeb(4.4e26, 210, pCount(68000), pCount(3200), {
  hazeSize: 2.6e25, ptSize: 1.85, lineHex: 0x7c5cff,
  seeds: [new THREE.Vector3(0, 0, 0)],
});
objects.push({name: 'Observable Universe', sub: '93 billion light-years', pos: gcPos, r: 4.4e26, show: [26.0, 28]});
{ // edge of the observable universe
  const g = new THREE.SphereGeometry(4.4e26, 64, 32), m = new THREE.MeshBasicMaterial({color: 0x6b4dd6, transparent: true, opacity: 0.08, side: THREE.BackSide, depthWrite: false});
  const s = new THREE.Mesh(g, m); s.position.copy(gcPos); sscene.add(s);
}
// Background stars that follow the camera (the sky), faded out once the galaxy itself is in view.
// (The sky itself is the Milky Way panorama in space-look.js.)

// Space camera state: zoom centre moves Earth -> Sun -> galactic centre -> universe as you zoom out, or tracks any focused body + free 3D pan.
const space = {active: false, L: 9.7, targetL: 9.7, dir: new THREE.Vector3(0, 0, -1), up: new THREE.Vector3(0, 0, 1), aim: new THREE.Vector3(), pan: new THREE.Vector3(), focus: null};
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function zoomCentre(L) {
  if (space.focus) return space.focus.pos.clone();
  const c = new THREE.Vector3().lerp(sunPos, smooth(9.9, 11.4, L)); // the Sun is centred by the inner planets stop
  c.lerp(gcPos, smooth(19.4, 21.2, L));
  return c;
}
const hfovRad = () => 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(scam.fov) / 2) * scam.aspect);
const distForL = L => 10 ** L / (2 * Math.tan(hfovRad() / 2));
const LforDist = d => Math.log10(2 * d * Math.tan(hfovRad() / 2));

function focusSpaceObject(o) {
  if (!o) return;
  if (!space.active) enterSpace();
  const curCentre = zoomCentre(space.L).add(space.aim).add(space.pan);
  space.focus = o;
  space.pan.set(0, 0, 0);
  space.aim.copy(curCentre).sub(o.pos);
  showcase.dragAt = performance.now(); showcase.want = null;
  let idealL = space.L;
  if (o.name === 'Earth') idealL = Math.max(LforDist(SWITCH_M) + 0.14, Math.min(space.L, 9.8));
  else if (o.star) idealL = Math.min(space.L, 16.4);
  else if (o.r > 100) idealL = Math.min(MAX_L, Math.max(7.2, Math.log10(o.r * 5.8)));
  if (idealL < space.L - 0.15 || o.name === 'Earth') space.targetL = idealL;
  if (o.name !== 'Earth' && SPACE_BODY_PHYSICS[o.name]) {
    globalThis.worldSim?.biomeFlyer?.syncSpaceBody?.(o.name, { apply: !!globalThis.worldSim?.biomeFlyer?.isOpen });
    globalThis.worldSim?.hud?.update?.();
  }
}
function recenter() {
  if (space.active) {
    const curCentre = zoomCentre(space.L).add(space.aim).add(space.pan);
    space.focus = null;
    space.pan.set(0, 0, 0);
    space.aim.copy(curCentre).sub(zoomCentre(space.L));
    if (space.targetL < LforDist(SWITCH_M) + 0.08) space.targetL = LforDist(SWITCH_M) + 0.12;
  } else if (micro?.active) {
    micro.resetView();
  }
}
function panActiveView(dxNorm, dyNorm) {
  if (micro?.active) { micro.panBy(dxNorm, dyNorm); return; }
  if (!space.active) return;
  showcase.dragAt = performance.now(); showcase.want = null;
  const dist = distForL(space.L);
  const right = new THREE.Vector3().crossVectors(space.dir, space.up).normalize();
  const step = dist * 0.95;
  space.pan.addScaledVector(right, -dxNorm * step).addScaledVector(space.up, dyNorm * step);
}
let navMode = 'move';
function setNavMode(mode) { navMode = mode === 'move' ? 'move' : 'orbit'; }
function toggleNavMode() { setNavMode(navMode === 'move' ? 'orbit' : 'move'); return navMode; }
function traversalState() {
  if (space.active) return {offCenter: !!(space.focus || space.pan.lengthSq() > 1), label: space.focus ? space.focus.name : '', in3D: true, navMode};
  if (micro?.active) return {offCenter: !!micro.hasOffset, label: micro.focusLabel || '', in3D: true, navMode};
  return {offCenter: false, label: '', in3D: false, navMode};
}

let activeDepthLayer = 'earth';
let spacePauseTimer = null;
function enterSpace() {
  clearTimeout(spacePauseTimer);
  activeDepthLayer = 'space';
  const p = ccam.positionWC, d = ccam.directionWC, u = ccam.upWC;
  // Start from Cesium's exact pose (position, direction, up) so the first space frame matches
  // the last Earth frame; space.aim then eases the zoom centre onto Earth's centre (no snap).
  space.focus = null; space.pan.set(0, 0, 0);
  space.dir.set(d.x, d.y, d.z).normalize(); space.up.set(u.x, u.y, u.z).normalize();
  scam.fov = THREE.MathUtils.radToDeg(ccam.frustum.fovy || ccam.frustum.fov);
  scam.updateProjectionMatrix();
  const dist = C.Cartesian3.magnitude(p);
  space.L = LforDist(dist); space.targetL = Math.max(space.L, LforDist(SWITCH_M) + 0.12);
  space.aim.set(p.x, p.y, p.z).addScaledVector(space.dir, dist).sub(zoomCentre(space.L));
  space.active = true; document.body.classList.add('space'); look.load();
  // Keep Cesium live through the .5s CSS crossfade so there is zero frozen frame, then idle it.
  spacePauseTimer = setTimeout(() => { if (space.active) viewer.useDefaultRenderLoop = false; }, 520);
}
function exitSpace() {
  clearTimeout(spacePauseTimer); spacePauseTimer = null;
  viewer.useDefaultRenderLoop = true;
  const d = distForL(space.L) * 0.98, pos = space.aim.clone().addScaledVector(space.dir, -d);
  ccam.setView({destination: new C.Cartesian3(pos.x, pos.y, pos.z), orientation: {direction: new C.Cartesian3(space.dir.x, space.dir.y, space.dir.z), up: new C.Cartesian3(space.up.x, space.up.y, space.up.z)}});
  space.focus = null; space.pan.set(0, 0, 0);
  space.active = false; activeDepthLayer = 'earth'; document.body.classList.remove('space');
}

// ---------- input in space & micro ----------
// The #space canvas also shows the micro & deep views: orbit (left-drag), pan (right/middle/Shift-drag or 2-finger pan), zoom (wheel/pinch), keyboard WASD/Arrows/Q/E/R.
let drag = null; const pinch = new Map();
const keysHeld = new Set();
function zoomBy(dL) {
  pendingScaleStep = null;
  if (micro?.active) {
    micro.state.targetL = clampLForLayer(activeDepthLayer, micro.state.targetL + dL * deepZoomStepScale(micro.state.L));
  } else {
    const minSpaceL = Math.max(
      DEPTH_LAYERS.space.minL,
      space.focus && space.focus.name !== 'Earth' ? Math.max(6.4, Math.log10(Math.max(1e6, (space.focus.r || 1e6) * 2.4))) : -Infinity,
    );
    space.targetL = Math.max(minSpaceL, Math.min(DEPTH_LAYERS.space.maxL, space.targetL + dL));
  }
}
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('wheel', e => { e.preventDefault(); zoomBy(e.deltaY * 0.0022); }, {passive: false});
canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId);
  pinch.set(e.pointerId, {x: e.clientX, y: e.clientY});
  if (pinch.size === 1) {
    const wantMove = navMode === 'move', alt = (e.button === 2 || e.button === 1 || e.shiftKey);
    drag = {x: e.clientX, y: e.clientY, mode: (wantMove !== alt) ? 'pan' : 'orbit'};
  }
});
canvas.addEventListener('pointermove', e => {
  if (!pinch.has(e.pointerId)) return;
  const prev = pinch.get(e.pointerId);
  if (pinch.size === 2) {
    const [a, b] = [...pinch.values()];
    const before = Math.hypot(a.x - b.x, a.y - b.y);
    const midBeforeX = (a.x + b.x) * 0.5, midBeforeY = (a.y + b.y) * 0.5;
    pinch.set(e.pointerId, {x: e.clientX, y: e.clientY});
    const [c, d] = [...pinch.values()];
    const after = Math.hypot(c.x - d.x, c.y - d.y);
    const midAfterX = (c.x + d.x) * 0.5, midAfterY = (c.y + d.y) * 0.5;
    if (before > 0 && after > 0) zoomBy(Math.log10(before / after) * 1.6);
    panActiveView((midAfterX - midBeforeX) / innerWidth, (midAfterY - midBeforeY) / innerHeight);
    return;
  }
  pinch.set(e.pointerId, {x: e.clientX, y: e.clientY});
  if (drag && !micro?.active) { showcase.dragAt = performance.now(); showcase.want = null; }
  if (drag?.mode === 'pan') {
    panActiveView((e.clientX - prev.x) / innerWidth, (e.clientY - prev.y) / innerHeight);
  } else if (drag) { // orbit around the zoom centre
    const dx = (e.clientX - prev.x) * 0.005, dy = (e.clientY - prev.y) * 0.005;
    const st = micro?.active ? micro.state : space;
    const right = new THREE.Vector3().crossVectors(st.dir, st.up).normalize();
    st.dir.applyAxisAngle(st.up, dx).applyAxisAngle(right, dy).normalize();
    st.up.copy(new THREE.Vector3().crossVectors(right.applyAxisAngle(st.up, dx), st.dir)).normalize();
  }
});
const ray = new THREE.Raycaster();
function pickSpaceTarget(clientX, clientY) {
  ray.setFromCamera(new THREE.Vector2(clientX / innerWidth * 2 - 1, -(clientY / innerHeight) * 2 + 1), scam);
  const hits = ray.intersectObjects(spaceTargets.map(t => t.mesh), false);
  if (!hits.length) return null;
  return spaceTargets.find(t => t.mesh === hits[0].object)?.obj || null;
}
canvas.addEventListener('click', e => {
  if (moved > 6 || micro?.active) return;
  if (plague && plague.armed) {
    ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), scam);
    const hit = ray.intersectObject(earth)[0];
    if (!hit) { toast('Tap on the Earth itself, or zoom in.'); return; }
    const g = C.Cartographic.fromCartesian(new C.Cartesian3(hit.point.x, hit.point.y, hit.point.z));
    plague.castAt(C.Math.toDegrees(g.latitude), C.Math.toDegrees(g.longitude));
    return;
  }
  const hitObj = pickSpaceTarget(e.clientX, e.clientY);
  if (hitObj) focusSpaceObject(hitObj);
});
canvas.addEventListener('dblclick', e => {
  if (micro?.active) {
    const hit = micro.pickMicro(e.clientX, e.clientY);
    if (hit?.label) toast(`Focused: ${hit.label}`, 1800);
  } else if (space.active) {
    const hitObj = pickSpaceTarget(e.clientX, e.clientY);
    if (hitObj) focusSpaceObject(hitObj);
  }
});
addEventListener('keydown', e => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable)) return;
  const modalOpen = !!document.querySelector('.sheet:not([hidden])') || !document.getElementById('scale-popover')?.hidden;
  if (e.key === 'Escape') {
    if (!modalOpen && activeDepthLayer !== 'space') stepOut();
    return;
  }
  if (e.key === '[' || e.key === 'PageUp' || e.key === ']' || e.key === 'PageDown') {
    if (modalOpen || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    stepScale((e.key === '[' || e.key === 'PageUp') ? -1 : +1);
    return;
  }
  const k = e.key.toLowerCase();
  if (k === 'r' && (space.active || micro?.active)) { recenter(); return; }
  if (['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) keysHeld.add(k);
});
addEventListener('keyup', e => { keysHeld.delete(e.key.toLowerCase()); });
addEventListener('blur', () => keysHeld.clear());
let moved = 0;
canvas.addEventListener('pointerdown', () => { moved = 0; }, true);
canvas.addEventListener('pointermove', e => { if (e.buttons) moved += Math.abs(e.movementX) + Math.abs(e.movementY); }, true);
const endPtr = e => { pinch.delete(e.pointerId); if (!pinch.size) drag = null; };
canvas.addEventListener('pointerup', endPtr); canvas.addEventListener('pointercancel', endPtr);

// Depth-locked navigation (ADR 0052): casual wheel/pinch inside Earth stays inside Earth.
function syncHudTruth() {
  const w = globalThis.worldSim;
  if (!w) return;
  w.scaleVerbs?.syncBar?.();
  w.discover?.clearInspect?.();
  w.discover?.sync?.();
  w.hud?.update?.();
}
const scaleWarpEl = document.getElementById('scale-warp');
const scaleWarpCueEl = document.getElementById('scale-warp-cue');
let scaleWarpTimer = null;
let scaleCueTimer = null;
function triggerScaleWarp(dir, cueText = '') {
  if (scaleWarpEl && dir !== 'none') {
    clearTimeout(scaleWarpTimer);
    scaleWarpEl.classList.remove('warp-in', 'warp-out');
    void scaleWarpEl.offsetWidth;
    scaleWarpEl.classList.add(dir === 'out' ? 'warp-out' : 'warp-in');
    scaleWarpTimer = setTimeout(() => scaleWarpEl.classList.remove('warp-in', 'warp-out'), 460);
  }
  if (scaleWarpCueEl && cueText) {
    clearTimeout(scaleCueTimer);
    scaleWarpCueEl.textContent = cueText;
    scaleWarpCueEl.classList.add('show');
    scaleCueTimer = setTimeout(() => scaleWarpCueEl.classList.remove('show'), 950);
  }
}
function currentPhysicalL() {
  if (micro?.active) return micro.state.L;
  if (space.active) return space.L;
  return earthL();
}
let pendingScaleStep = null;
function scaleCursor() {
  const now = performance.now();
  if (pendingScaleStep && now < pendingScaleStep.expiresAt) {
    return { layer: pendingScaleStep.layer, L: pendingScaleStep.L };
  }
  return { layer: syncDepthLayer(), L: currentPhysicalL() };
}
function stepScale(delta) {
  const cur = scaleCursor();
  const res = stepScaleStop(cur.layer, cur.L, delta);
  if (!res.changed) return false;
  const { stop } = res;
  if (stop.layer === 'body') micro?.setBioSystem?.('atlas');
  const ok = enterLayer(stop.layer, { L: stop.L, instant: false, fromStepScale: true, prevLayer: cur.layer, prevL: cur.L });
  if (ok) {
    pendingScaleStep = { layer: stop.layer, L: stop.L, expiresAt: performance.now() + 1400 };
    syncHudTruth();
  }
  return ok;
}
function enterLayer(layerId, opts = {}) {
  const layer = DEPTH_LAYERS[layerId];
  if (!layer) return false;
  if (!opts.fromStepScale) pendingScaleStep = null;
  const prevLayer = syncDepthLayer();
  const prevL = currentPhysicalL();
  const cuePrevLayer = opts.fromStepScale && opts.prevLayer ? opts.prevLayer : prevLayer;
  const cuePrevL = opts.fromStepScale && Number.isFinite(opts.prevL) ? opts.prevL : prevL;
  const plannedL = clampLForLayer(layerId, opts.L ?? layer.entryL);
  if (!opts.instant) {
    const cue = scaleTransitionCue(cuePrevLayer, cuePrevL, layerId, plannedL);
    if (cuePrevLayer !== layerId || (opts.fromStepScale && cue.changed)) {
      triggerScaleWarp(cuePrevLayer !== layerId ? warpDirection(cuePrevLayer, layerId, cuePrevL, plannedL) : 'none', cue.text);
    }
  }
  if (layerId === 'space') {
    micro?.leavePerson();
    activeDepthLayer = 'space';
    if (!space.active) enterSpace();
    const targetL = clampLForLayer('space', opts.L ?? layer.entryL);
    space.focus = null; space.pan.set(0, 0, 0);
    space.targetL = targetL;
    if (opts.instant) space.L = targetL;
    showcase.dragAt = -1e9; showcase.band = null;
    if (opts.instant) showcaseFrame(0, true);
    updateReadout(opts.instant ? targetL : space.L);
    syncHudTruth();
    return true;
  }
  if (layerId === 'earth') {
    const fromMicro = !!micro?.active;
    activeDepthLayer = 'earth';
    if (micro?.active) { micro.exit(true); syncEarthZoomBound(); requestAnimationFrame(syncEarthZoomBound); } // a rotate while in Body must not leave Earth past maxL (ADR 0052)
    if (space.active) {
      const targetL = clampLForLayer('earth', opts.L ?? layer.entryL);
      space.focus = null; space.pan.set(0, 0, 0);
      if (targetL < 5.5) {
        exitSpace();
        flyToL(Math.min(DEPTH_LAYERS.earth.maxL, 7.12), true);
        flyToL(targetL, !!opts.instant);
        updateReadout(targetL);
      } else {
        space.targetL = Math.max(targetL, EARTH_MIN_L);
        flight = {L: targetL};
      }
      syncHudTruth();
      return true;
    }
    if (Number.isFinite(opts.L)) {
      const targetL = clampLForLayer('earth', opts.L);
      flyToL(targetL, !!opts.instant || fromMicro);
      updateReadout(targetL);
    }
    syncHudTruth();
    return true;
  }
  if (!micro) { toast('The street simulation is still loading.'); return false; }
  if (space.active) {
    exitSpace();
    // exitSpace() hands Cesium the cosmic pose; park the Earth camera on the whole-planet view (13,000 km across,
    // inside Earth's bounds) so stepping back out of Body/Cell/Quantum returns to Earth, not a camera light-years away (ADR 0052).
    flyToL(Math.min(DEPTH_LAYERS.earth.maxL, 7.12), true);
  }
  activeDepthLayer = layerId;
  micro.setLayerBounds(layer.minL, layer.maxL);
  if (layerId === 'body' && (prevLayer !== 'body' || opts.resetFraming)) micro.resetBodyFraming?.(); // a same-layer zoom keeps the organ the player framed
  const targetL = clampLForLayer(layerId, opts.L ?? layer.entryL);
  const alreadyInMicro = !!micro.active;
  const snap = opts.instant !== undefined ? !!opts.instant : (!alreadyInMicro && prevLayer !== layerId);
  micro.goDown(targetL, snap, opts.microOverride || null);
  micro.syncHostCard?.();
  updateReadout(micro.active ? micro.state.L : targetL);
  syncHudTruth();
  return true;
}
function syncDepthLayer() {
  if (space.active) activeDepthLayer = 'space';
  else if (!micro?.active) activeDepthLayer = 'earth';
  else if (activeDepthLayer !== 'body' && activeDepthLayer !== 'cellular' && activeDepthLayer !== 'quantum') {
    activeDepthLayer = layerForState({spaceActive: false, microActive: true, L: micro.state.L});
  }
  return activeDepthLayer;
}
function diveDeeper() {
  const cur = syncDepthLayer();
  const next = childLayerOf(cur);
  if (!next) return false;
  if (cur === 'earth' && !streets?.active && !micro?.following && !(streets?.selected >= 0)) {
    return enterLayer('earth', {L: DEPTH_LAYERS.earth.entryL});
  }
  return enterLayer(next);
}
function stepOut() {
  const cur = syncDepthLayer();
  const prev = parentLayerOf(cur);
  if (!prev) return false;
  if (cur === 'earth' && prev === 'space') return enterLayer('space', {L: DEPTH_LAYERS.space.entryL});
  return enterLayer(prev);
}

// ---------- showcase framing (graphics bar) ----------
// Each band of space scales has a view that shows it best (look-rules.js showcaseBand, discPose): the planets from
// above the ecliptic, the galaxy from above its disc, long axis up the screen. A ruler tap, or zooming into a new
// band, eases the camera there; dragging to look around cancels it until the next band.
const eclN = eclToFixed(0, 0, 1).normalize(), eclE1 = eclToFixed(Math.cos(sunEcl + Math.PI * 0.75), Math.sin(sunEcl + Math.PI * 0.75), 0).normalize();
const galE1 = galX.clone(); // from the centre toward the Sun: foreshortened across the screen
const showcase = {band: null, want: null, dragAt: -1e9};
// Nearest stars: the direction (from a fixed set) that frames the most named neighbours, chosen once.
let starsPose = null;
function bestStarsPose() {
  const dist = distForL(17.2), cam = new THREE.PerspectiveCamera(scam.fov, scam.aspect, 1, 1e30), pts = objects.filter(o => o.star), v = new THREE.Vector3();
  let best = null, bestN = -1;
  for (let i = 0; i < 400; i++) {
    const y = 1 - (i + 0.5) / 400 * 2, r = Math.sqrt(1 - y * y), t = i * 2.39996;
    const dir = new THREE.Vector3(Math.cos(t) * r, y, Math.sin(t) * r), up = new THREE.Vector3().crossVectors(dir, eclN).cross(dir).negate().normalize();
    cam.position.copy(sunPos).addScaledVector(dir, -dist); cam.up.copy(up); cam.lookAt(sunPos); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    let n = 0; for (const o of pts) { v.copy(o.pos).project(cam); if (v.z < 1 && Math.abs(v.x) < 0.75 && Math.abs(v.y) < 0.7) n++; }
    if (n > bestN) { bestN = n; best = {dir, up}; }
  }
  return best;
}
function showcasePose(band) {
  if (band === 'stars') return (starsPose ||= bestStarsPose());
  const t = SHOWCASE[band].tilt;
  // The galaxy tilts about the axis away from the Sun, so the Sun's side sits to the left, clear of the zoom rail
  // (screen right is cos(tilt) e1 - sin(tilt) n for discPose).
  const p = band === 'gal' ? discPose(galNormal, galE1.clone().negate(), t) : discPose(eclN, eclE1, t);
  return {dir: new THREE.Vector3(p.dir.x, p.dir.y, p.dir.z), up: new THREE.Vector3(p.up.x, p.up.y, p.up.z)};
}
function showcaseFrame(dt, instant = false) {
  const band = showcaseBand(space.L);
  if (band !== showcase.band) { showcase.band = band; showcase.want = band && performance.now() - showcase.dragAt > 1500 ? showcasePose(band) : null; }
  const w = showcase.want; if (!w) return;
  const k = instant ? 1 : 1 - Math.exp(-dt * 2.4);
  const d = easeDir(space.dir, w.dir, k), u = easeDir(space.up, w.up, k);
  space.dir.set(d.x, d.y, d.z); space.up.set(u.x, u.y, u.z).addScaledVector(space.dir, -space.up.dot(space.dir)).normalize();
  if (space.dir.dot(w.dir) > 0.99999 && space.up.dot(w.up) > 0.99999) showcase.want = null;
}
let railRect = null, statusRect = null, trackRect = null, rectsAt = 0; addEventListener('resize', () => { railRect = statusRect = trackRect = null; });
function railShift() {
  railRect ||= document.getElementById('ruler')?.getBoundingClientRect();
  if (!railRect || !railRect.width || innerWidth > 900) return 0;
  return Math.round((innerWidth - railRect.left) / 2);
}

// ---------- fly to a scale (ruler) ----------
let flight = null;
function flyToL(L, instant = false) {
  L = Math.min(MAX_L, Math.max(FLOOR_L, L));
  if (L > DEPTH_LAYERS.earth.maxL) { // canonical bound (ADR 0052), so a rail jump and the HUD agree
    flight = null; // the latest selection wins: drop a pending Space->Earth handoff
    enterLayer('space', {L, instant});
    return;
  }
  if (L < -0.15) {
    enterLayer(layerForState({spaceActive: false, microActive: true, L}), {L, instant: instant || space.active});
    return;
  }
  activeDepthLayer = 'earth';
  if (L < PERSON_MAX_L && !space.active) { // Person on street (L >= -0.15)
    if (micro) micro.goDown(L, instant);
    else toast('The street simulation is still loading.');
    return;
  }
  micro?.leavePerson();
  if (space.active) { space.focus = null; space.pan.set(0, 0, 0); space.targetL = Math.max(L, EARTH_MIN_L); flight = {L}; return; } // zoom in, then hand back to Earth
  const c = ccam.positionCartographic, width = 10 ** L;
  // When zooming to Street scale from orbit or non-street coordinates, glide cleanly to the nearest modelled street
  if (!instant && L >= 1.4 && L <= 3.0 && !streets?.active && AREAS.length) {
    const lat = C.Math.toDegrees(c.latitude), lon = C.Math.toDegrees(c.longitude);
    let best = AREAS[0], bestD = Infinity;
    for (const a of AREAS) {
      const d = Math.hypot(a.lat - lat, (a.lon - lon) * Math.cos(a.lat * Math.PI / 180));
      if (d < bestD) { bestD = d; best = a; }
    }
    const pitch = C.Math.toRadians(-38);
    const dest = C.Cartesian3.fromDegrees(best.lon, best.lat - 0.0020, 220);
    ccam.flyTo({destination: dest, orientation: {heading: C.Math.toRadians(18), pitch, roll: 0}, duration: 1.8});
    return;
  }
  const h = Math.max(3, heightForWidth(width, ccam.frustum.fov, ccam.frustum.aspectRatio));
  const pitch = C.Math.toRadians(h > 2e5 ? -90 : h > 4000 ? -60 : -35);
  const back = h < 2e5 ? h / Math.tan(-pitch) : 0;
  const dest = C.Cartesian3.fromRadians(c.longitude, c.latitude - back * Math.cos(ccam.heading) / R_EARTH, h * Math.sin(-pitch) + 30);
  if (instant) ccam.setView({destination: dest, orientation: {heading: ccam.heading, pitch, roll: 0}});
  else ccam.flyTo({destination: dest, orientation: {heading: ccam.heading, pitch, roll: 0}, duration: 1.6});
}

// ---------- labels ----------
const labelsEl = document.getElementById('labels');
for (const o of objects) {
  o.el = document.createElement('div'); o.el.className = 'lbl';
  o.el.innerHTML = o.name + (o.sub ? `<small>${o.sub}</small>` : '');
  o.el.title = `Focus on ${o.name}`;
  o.el.addEventListener('click', e => { e.stopPropagation(); if (space.active && o.vis) focusSpaceObject(o); });
  labelsEl.appendChild(o.el);
}
const tmp = new THREE.Vector3();
const LABEL_PRIO = {Sun: 0, Earth: 1, Jupiter: 2, Saturn: 3, Venus: 4, Mars: 4, Mercury: 4, Uranus: 4, Neptune: 4, Moon: 5, Pluto: 5}; // close labels: the most important one shows
const labelCands = [];
function drawLabels(L, camPos) {
  labelCands.length = 0;
  if (performance.now() - rectsAt > 1000) { rectsAt = performance.now(); railRect = statusRect = trackRect = null; } // the HUD can re-lay itself out
  railRect ||= document.getElementById('ruler')?.getBoundingClientRect();
  statusRect ||= document.getElementById('status')?.getBoundingClientRect();
  trackRect ||= track.getBoundingClientRect(); // the thumb moves along the track, not the whole rail
  const railLeft = (railRect?.width ? railRect.left : innerWidth) - 6;
  const top = (statusRect?.height ? statusRect.bottom : 0) + 8, bottom = railRect?.height ? railRect.bottom - 8 : innerHeight;
  const thumbY = trackRect?.height ? trackRect.top + 12 + (trackRect.height - 24) * rulerFracForL(L) : -1e4;
  for (const o of objects) {
    let vis = space.active && L >= o.show[0] && L <= o.show[1];
    if (vis) {
      tmp.copy(o.pos).project(scam);
      vis = tmp.z < 1 && Math.abs(tmp.x) < 1.05 && Math.abs(tmp.y) < 1.05 && camPos.distanceTo(o.pos) > o.r * 1.5;
      if (vis) { o.sx = Math.round((tmp.x + 1) / 2 * innerWidth); o.sy = Math.round((1 - tmp.y) / 2 * innerHeight); vis = o.sx > 4 && o.sx < railLeft && o.sy > top && o.sy < bottom; } // nothing named under the zoom rail or the status panel
      if (vis) labelCands.push({x: o.sx, y: o.sy, prio: LABEL_PRIO[o.name] ?? (o.star ? 6 : 5), o});
    }
    o.want = vis;
  }
  const planetScale = L < 15.8;
  const keep = declutter(labelCands, planetScale ? 22 : 34, planetScale ? {w: 72, h: 22} : {w: 118, h: 34});
  labelCands.forEach((c, i) => { if (!keep.has(i)) c.o.want = false; });
  for (const o of objects) {
    const vis = o.want;
    if (vis) { o.w ||= o.el.offsetWidth; const flip = (o.left && o.sx - 14 - o.w > 4) || o.sx + 14 + o.w > railLeft - (Math.abs(o.sy - thumbY) < 30 ? 130 : 0); if (flip !== o.flip) { o.flip = flip; o.el.classList.toggle('left', flip); } } // clear of the zoom rail
    if (vis) { if (o.sx !== o.x) { o.x = o.sx; o.el.style.left = `${o.sx}px`; } if (o.sy !== o.y) { o.y = o.sy; o.el.style.top = `${o.sy}px`; } }
    if (o.vis !== vis) { o.vis = vis; o.el.style.opacity = vis ? 1 : 0; o.el.classList.toggle('vis', vis); } // only on a change: no DOM writes while hidden
  }
}

// ---------- frame loop ----------
let lastT = performance.now(), streetSharp = -1, lastMicroStreetAt = 0;
function frame(t) {
  const rawDt = Math.min(0.5, (t - lastT) / 1000), dt = Math.min(0.05, rawDt); lastT = t;
  if (plague) {
    plague.tick(fx?.hold()); // a hit-stop holds the sim clock for a beat
    const curDay = plague.snapshot?.day ?? 0;
    const inCampaignNow = !!globalThis.worldSim?.sim?.goals?.();
    if (inCampaignNow !== wasInCampaign) {
      wasInCampaign = inCampaignNow;
      if (inCampaignNow) funCrisis?.syncBeacons?.();
      else if (funCrisis?.hasStashedSandbox?.()) funCrisis.restoreSandbox();
      else {
        lastCrisisDay = curDay;
        funCrisis?.syncBeacons?.();
      }
    }
    if (funCrisis && !inCampaignNow && !funCrisis.isSuspended?.() && curDay - lastCrisisDay >= CRISIS_DAYS_PER_TICK) {
      const steps = Math.min(Math.floor((curDay - lastCrisisDay) / CRISIS_DAYS_PER_TICK), 4);
      lastCrisisDay += steps * CRISIS_DAYS_PER_TICK;
      for (let i = 0; i < steps; i++) funCrisis.tick();
    }
  }
  fx?.frame(rawDt, space.active ? 'space' : micro?.active ? 'micro' : 'earth');
  if (tileset && !space.active && !micro?.active) {
    const hNow = Math.min(centreDist, ccam.positionCartographic?.height ?? 1e7);
    const tsCfg = streetTilesetSettings({heightM: hNow, following: !!micro?.following, phone: PHONE});
    if (tsCfg.tier !== streetSharp) {
      streetSharp = tsCfg.tier;
      tileset.dynamicScreenSpaceError = tsCfg.dynamicScreenSpaceError;
      tileset.dynamicScreenSpaceErrorFactor = tsCfg.dynamicScreenSpaceErrorFactor;
      tileset.skipLevelOfDetail = tsCfg.skipLevelOfDetail;
      tileset.preferLeaves = tsCfg.preferLeaves;
      tileset.cullRequestsWhileMoving = tsCfg.cullRequestsWhileMoving;
      tileset.maximumScreenSpaceError = tsCfg.maximumScreenSpaceError;
    }
  }
  if (keysHeld.size && (space.active || micro?.active)) {
    const pStep = rawDt * 0.55;
    const dx = (keysHeld.has('a') || keysHeld.has('arrowleft') ? 1 : 0) - (keysHeld.has('d') || keysHeld.has('arrowright') ? 1 : 0);
    const dy = (keysHeld.has('w') || keysHeld.has('arrowup') ? 1 : 0) - (keysHeld.has('s') || keysHeld.has('arrowdown') ? 1 : 0);
    if (dx || dy) panActiveView(dx * pStep, dy * pStep);
    if (keysHeld.has('e')) zoomBy(-rawDt * 1.4);
    if (keysHeld.has('q')) zoomBy(rawDt * 1.4);
  }
  if (space.active) {
    renderer.setClearColor(0x000000, 1);
    space.L += (space.targetL - space.L) * (1 - Math.exp(-dt * 7.5));
    if (flight && Math.abs(space.L - flight.L) < 0.05) flight = null;
    const canHandBack = (!space.focus || space.focus.name === 'Earth') && space.pan.lengthSq() < (SWITCH_M * 0.5) ** 2;
    if (flight && canHandBack && space.targetL < LforDist(SWITCH_M) && space.L < LforDist(SWITCH_M) + 0.02) {
      const want = flight ? flight.L : null; exitSpace(); flight = null;
      if (want !== null) flyToL(want); else updateReadout(LforDist(SWITCH_M));
      requestAnimationFrame(frame); return;
    }
    space.aim.multiplyScalar(Math.exp(-rawDt * (space.focus ? 9.2 : 3.2)));
    const dist = distForL(space.L);
    if (space.aim.lengthSq() < (dist * 1e-4) ** 2) space.aim.set(0, 0, 0);
    showcaseFrame(rawDt);
    const centre = zoomCentre(space.L).add(space.aim).add(space.pan);
    const camPos = centre.clone().addScaledVector(space.dir, -dist);
    scam.position.copy(camPos); scam.up.copy(space.up); scam.lookAt(centre);
    scam.near = Math.max(1, dist * 1e-6); scam.far = dist * 1e5;
    const off = railShift(); if (off) scam.setViewOffset(innerWidth, innerHeight, off, 0, innerWidth, innerHeight); else scam.clearViewOffset(); // centre the scene in the space left of the zoom rail
    scam.updateProjectionMatrix();
    look.frame(camPos, dist, space.L, THREE.MathUtils.degToRad(scam.fov));
    const kuiperOp = 0.5 * smooth(12.6, 13.2, space.L) * (1 - smooth(16, 17, space.L));
    kuiper.visible = kuiperOp > 0.005; kuiper.material.opacity = kuiperOp;
    const oortOp = 0.6 * smooth(14.3, 15, space.L) * (1 - 0.75 * smooth(15.6, 16.4, space.L)) * (1 - smooth(17.5, 18.5, space.L));
    oort.visible = oortOp > 0.005; oort.material.opacity = oortOp;
    for (const m of innerOrbits) m.opacity = (m.userData.base ?? 0.42) * (1 - smooth(12.3, 12.9, space.L));
    for (const m of outerOrbits) m.opacity = 0.42 * (1 - smooth(14.6, 15.4, space.L)); // past the planets they shrink into a ring on the Sun
    const beltOp = 0.7 * smooth(10.9, 11.4, space.L) * (1 - smooth(12.4, 12.9, space.L));
    belt.visible = beltOp > 0.005; belt.material.opacity = beltOp; // gone by the Solar System stop, where it rings the Sun
    const namedOp = smooth(15.7, 16.2, space.L) * (1 - smooth(18.2, 19.0, space.L));
    namedStars.visible = namedOp > 0.005; namedStars.material.opacity = namedOp;
    const galFade = smooth(18.6, 19.8, space.L) * (1 - smooth(23.6, 24.4, space.L));
    const galVis = galFade > 0.005;
    galaxy.haze.visible = galVis; galaxy.haze.material.opacity = 0.5 * galFade;
    const neighOp = smooth(16.0, 16.8, space.L) * (1 - smooth(19.2, 19.9, space.L));
    neighbours.visible = neighOp > 0.005; neighbours.material.opacity = neighOp; // gone before they shrink into a knot on the Sun
    gal.visible = galVis; gal.material.opacity = 0.6 * galFade;
    galaxy.lanes.visible = galVis; galaxy.lanes.material.opacity = 0.35 * galFade;
    const galCoreOp = 0.8 * smooth(18.8, 20.2, space.L) * (1 - smooth(23.6, 24.4, space.L));
    galaxy.core.visible = galCoreOp > 0.005; galaxy.core.material.opacity = galCoreOp;
    const andFade = smooth(21.4, 22.4, space.L) * (1 - smooth(23.8, 24.6, space.L));
    andromeda.visible = andFade > 0.005; andromeda.material.opacity = 0.58 * andFade;
    andCore.visible = andFade > 0.01; andCore.material.opacity = 0.65 * andFade;
    const lgOp = smooth(22.0, 22.8, space.L) * (1 - smooth(24.0, 24.8, space.L));
    localGroup.visible = lgOp > 0.005; localGroup.material.opacity = lgOp;
    supercluster.setOpacity(smooth(22.4, 23.5, space.L) * (1 - smooth(25.3, 26.2, space.L)));
    web.setOpacity(smooth(24.5, 25.8, space.L));
    if (plague) plagueSpace(plague.snapshot, dist, space.L);
    for (const hook of spaceFrameHooks) hook(rawDt, dist, space.L);
    if (streets?.active) streets.leave();
    micro?.leavePerson();
    renderer.render(sscene, scam);
    drawLabels(space.L, camPos);
    updateReadout(space.L);
  } else if (micro?.active) { // the micro view (Cesium idles underneath)
    if (streets && t - lastMicroStreetAt > 500) { lastMicroStreetAt = t; streets.update(); }
    figure?.frame(-1, false, rawDt);
    const L = micro.microFrame(rawDt, t, rawDt); // eases by the real frame time, so a slow device is not slowed further
    updateReadout(L ?? EARTH_MIN_L);
  } else {
    if (streets) streets.update(); // first, so the camera follows where the person is this frame
    syncStreetCamera();
    streetBlock?.update(streets?.areaId || 0, ccam.positionCartographic?.height ?? Infinity);
    funCrisis?.applyOcclusion?.();
    const personL = micro ? micro.personFrame(rawDt) : null;
    figure?.frame(micro ? micro.person : -1, true, plague?.paused ? 0 : rawDt);
    updateReadout(personL ?? Math.min(DEPTH_LAYERS.earth.maxL, Math.max(EARTH_MIN_L, Math.log10(earthVisibleWidth(t)))));
    drawLabels(0, scam.position);
  }
  requestAnimationFrame(frame);
}
// ---------- plague layer (Rust planet sim via WebAssembly) ----------
let plague = null, streets = null, streetBlock = null, micro = null, figure = null, fx = null, funCrisis = null, lastCrisisDay = 0, wasInCampaign = false;
const spaceFrameHooks = [];
const sfx = initSfx({button: muteButton()}); // synthesized sound (ADR 0049): starts on the first tap
const plagueSpace = spaceLayer(THREE, sscene, C);
loadSim(undefined, 20261213).then(sim => {
  plague = initPlague({C, viewer, sim, toast, onCast, onCollapse});
  while (pendingPlague.length) pendingPlague.shift()(plague);
  // Living streets (#221): residents of the city under the camera, on the tiles' ground.
  streets = initStreets({C, viewer, sim, plague, toast, tileset: () => tileset, wantsTiles: () => !!ionToken && !tilesFailed, blockHeight: (x, y) => streetBlock?.groundHeightAt(x, y) ?? null});
  streetBlock = initStreetBlock({C, viewer, tileset: () => tileset, streets, phone: PHONE, defaultEnabled: true});
  // Micro scales (#227, ADR 0046): follow one resident, then dive into their cells.
  micro = initMicro({THREE, renderer, C, viewer, sim, streets, plague, toast, cityName: id => sim.placeName(id) || `Place ${id}`, groundDist: () => centreDist});
  // The deepest ruler stop is named for what lives there (ADR 0048): Virus, Bacterium, Fungus or Prion.
  micro.onPathogen(name => {
    const m = LANDMARKS[VIRUS_LANDMARK_IDX], i = PATHOGEN_INFO[name]; m.name = m.key = i.label; m.L = stopLFor(name);
    m.el.dataset.name = i.label; m.el.title = `Zoom to ${i.label}`; m.el.style.top = yOf(m.L); rulerThumb(currentL);
  });
  streets.onClose(() => micro.leavePerson());
  streets.onSelect?.(id => { if (micro.following && !micro.active && id >= 0 && id !== micro.person) micro.enterPerson(id); });
  figure = initPersonFigure({C, viewer, streets});
  streets.excludeFromGround(() => [...figure.primitives(), ...(streetBlock?.primitives() || [])]);
  streets.figureProbe((id, kind) => figure.isDrawn(id, kind));
  document.getElementById('resident-zoom').addEventListener('click', () => {
    const id = streets.selected; if (id < 0) return;
    if (!micro.active && micro.person !== id) micro.enterPerson(id);
    else if (!micro.active) enterLayer('body');
    else diveDeeper();
  });
  const spacePose = () => { const dist = distForL(space.L), c = zoomCentre(space.L).add(space.aim).add(space.pan); return {p: c.clone().addScaledVector(space.dir, -dist).toArray(), d: space.dir.toArray()}; };
  // Every cast reacts (ADR 0049 item 2): impact, mark, shake, hit-stop, sound, numbers, spread.
  fx = initFx({C, viewer, sfx, streets, plague, phone: PHONE});
  const CRISIS_HUBS = [
    {name: 'Lisbon', lat: 38.72, lon: -9.14},
    {name: 'Las Palmas', lat: 28.12, lon: -15.44},
    {name: 'London', lat: 51.51, lon: -0.13},
    {name: 'Azores', lat: 37.74, lon: -25.67},
    {name: 'Dublin', lat: 53.35, lon: -6.26},
    {name: 'Dakar', lat: 14.72, lon: -17.47},
  ];
  const crisisPoints = viewer.scene.primitives.add(new C.PointPrimitiveCollection());
  const crisisLabels = viewer.scene.primitives.add(new C.LabelCollection());
  const crisisSlots = CRISIS_HUBS.map(h => {
    const pos = C.Cartesian3.fromDegrees(h.lon, h.lat, 8000);
    return {
      hub: h,
      pos,
      wantDot: false,
      wantLbl: false,
      dot: crisisPoints.add({
        show: false, position: pos, pixelSize: 13, color: C.Color.fromCssColorString('#f43f5e'),
        outlineColor: C.Color.WHITE, outlineWidth: 2, disableDepthTestDistance: Number.POSITIVE_INFINITY,
      }),
      lbl: crisisLabels.add({
        show: false, position: pos, text: `${h.name} · Cured`,
        font: '600 13px -apple-system, system-ui, sans-serif', style: C.LabelStyle.FILL,
        fillColor: C.Color.fromCssColorString('#a7f3d0'), showBackground: true,
        backgroundColor: C.Color.fromCssColorString('rgba(6,44,32,0.92)'),
        backgroundPadding: new C.Cartesian2(8, 5), pixelOffset: new C.Cartesian2(0, 22),
        horizontalOrigin: C.HorizontalOrigin.CENTER, verticalOrigin: C.VerticalOrigin.CENTER,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      }),
    };
  });
  const COL_CURED = C.Color.fromCssColorString('#34d399');
  const COL_CURED_TXT = C.Color.fromCssColorString('#a7f3d0');
  const COL_CURED_BG = C.Color.fromCssColorString('rgba(6,44,32,0.92)');
  const COL_CRISIS = C.Color.fromCssColorString('#f43f5e');
  const COL_CRISIS_OUT = C.Color.fromCssColorString('#fde68a');
  const COL_CRISIS_TXT = C.Color.fromCssColorString('#fecdd3');
  const COL_CRISIS_BG = C.Color.fromCssColorString('rgba(68,12,24,0.92)');
  let savedSandbox = null;
  let restoringSandbox = false;
  let crisisSuspended = false;
  function applyCrisisOcclusion() {
    const inCamp = !!sim.goals();
    const h = viewer.camera.positionCartographic?.height ?? 1e7;
    const hideAll = inCamp || crisisSuspended || h < 1.5e5;
    const occ = hideAll ? null : new C.EllipsoidalOccluder(C.Ellipsoid.WGS84, viewer.camera.positionWC);
    for (const s of crisisSlots) {
      const vis = !hideAll && occ.isPointVisible(s.pos);
      s.dot.show = vis && s.wantDot;
      s.lbl.show = vis && s.wantLbl;
    }
  }
  viewer.scene.preRender.addEventListener(applyCrisisOcclusion);
  function syncCrisisBeacons(vm) {
    const active = !!vm && !sim.goals() && !crisisSuspended;
    const curedN = active ? Math.min(vm.curedRegions, crisisSlots.length) : 0;
    const infN = active && vm.status !== 'won' ? Math.min(vm.infectedCities, crisisSlots.length - curedN) : 0;
    const hasPlagueLabel = (plague.snapshot?.infected ?? 0) > 0;
    for (let i = 0; i < crisisSlots.length; i++) {
      const s = crisisSlots[i];
      if (i < curedN) {
        s.wantDot = true; s.dot.pixelSize = 13; s.dot.color = COL_CURED; s.dot.outlineColor = C.Color.WHITE;
        s.wantLbl = true; s.lbl.text = `${s.hub.name} · Cured`; s.lbl.fillColor = COL_CURED_TXT; s.lbl.backgroundColor = COL_CURED_BG;
      } else if (i < curedN + infN) {
        s.wantDot = true; s.dot.pixelSize = 14; s.dot.color = COL_CRISIS; s.dot.outlineColor = COL_CRISIS_OUT;
        // Primary infected hub already carries plague.js's centered "<City> · N sick" badge: never stack a duplicate label.
        const showSecondaryLbl = i > curedN || !hasPlagueLabel;
        s.wantLbl = showSecondaryLbl;
        if (showSecondaryLbl) {
          s.lbl.text = `${s.hub.name} · Crisis`; s.lbl.fillColor = COL_CRISIS_TXT; s.lbl.backgroundColor = COL_CRISIS_BG;
        }
      } else {
        s.wantDot = false; s.wantLbl = false;
      }
    }
    applyCrisisOcclusion();
  }
  function activeCrisisHub() {
    const vm = funCrisis?.viewModel?.();
    const idx = Math.min(vm?.curedRegions ?? 0, CRISIS_HUBS.length - 1);
    return CRISIS_HUBS[idx] || CRISIS_HUBS[0];
  }
  let openingPause = false;
  document.getElementById('speed')?.addEventListener('click', e => {
    if (e.isTrusted) openingPause = false;
  });
  function startOpeningOutbreak({initial = false} = {}) {
    if (initial) {
      const askedSide = new URLSearchParams(location.search).get('side');
      if (askedSide && askedSide !== 'explore') return;
    }
    if (sim.goals()) return;
    savedSandbox = null;
    crisisSuspended = false;
    openingPause = true;
    const hub = CRISIS_HUBS[0];
    if ((plague.snapshot?.infected ?? 0) === 0) {
      sim.castOutbreak(hub.lat, hub.lon);
    }
    // Hold clock at Day 0 until the player makes their first move so load time never burns crisis days.
    plague.setRate(0);
    plague.refresh();
    syncCrisisBeacons(funCrisis?.viewModel?.());
  }
  function triggerCrisisVisual(actionId, vm) {
    const hub = activeCrisisHub();
    // Auto-start only on the Day-0 opening pause; respect any mid-crisis manual pause.
    if (openingPause && plague.paused && (plague.snapshot?.day ?? 0) === 0 && (vm?.tick ?? 0) === 0) {
      plague.setRate(1);
      plague.start(true);
    }
    openingPause = false;
    // Mid-crisis actions show live FX/SFX without wiping Earth's Rust outbreak to 0;
    // sim.aid() fires only when a region is actually cured in onRender.
    if (actionId === 'vaccine_airlift' || actionId === 'field_hospital') {
      fx.spawn('aid', hub.lat, hub.lon);
      sfx.cast?.('aid');
    } else {
      fx.spawnQuarantine?.(hub.lat, hub.lon);
      sfx.cast?.('calm');
    }
    plague.refresh();
    syncCrisisBeacons(vm);
  }
  let prevCrisisStatus = 'active', prevCuredRegions = 0, prevInfectedCities = 1, lastSurgeTick = -1, endedSimDay = null;
  funCrisis = createCrisisController({
    onJump: target => {
      if (!target) return;
      if (target.id === 'planet') {
        const fromMicro = !!micro?.active;
        const lowEarth = (ccam.positionCartographic?.height ?? 1e7) < 2e6;
        activeDepthLayer = 'earth';
        if (micro?.active) { micro.exit(true); syncEarthZoomBound(); requestAnimationFrame(syncEarthZoomBound); }
        if (space.active) exitSpace();
        const heroH = PHONE ? 10.5e6 : OPENING_VIEW.height;
        const heroL = PHONE ? 6.82 : 7.08;
        const dest = C.Cartesian3.fromDegrees(OPENING_VIEW.lon, OPENING_VIEW.lat, heroH);
        const ori = {heading: 0, pitch: -Math.PI / 2, roll: 0};
        ccam.cancelFlight?.();
        if (fromMicro || lowEarth) ccam.setView({destination: dest, orientation: ori});
        else ccam.flyTo({destination: dest, orientation: ori, duration: 0.75});
        streets?.update?.();
        updateReadout(heroL);
        syncHudTruth();
        return;
      }
      if (target.id === 'cell') {
        const vm = funCrisis?.viewModel?.();
        const infectedHost = vm && vm.status !== 'won';
        const hub = activeCrisisHub();
        const cityId = sim.nearestPlace(hub.lat, hub.lon);
        enterLayer(target.depthLayer, {
          L: target.targetL,
          instant: false,
          microOverride: {city: cityId, health: infectedHost ? 1 : 0, manualHealth: infectedHost},
        });
        return;
      }
      if (target.id === 'region' || target.id === 'city' || target.id === 'street') {
        const fromMicro = !!micro?.active;
        const fromSpace = !!space.active;
        activeDepthLayer = 'earth';
        if (micro?.active) { micro.exit(true); syncEarthZoomBound(); requestAnimationFrame(syncEarthZoomBound); }
        if (space.active) exitSpace();
        const centerPx = new C.Cartesian2(viewer.canvas.clientWidth / 2, viewer.canvas.clientHeight / 2);
        const picked = !fromMicro && !fromSpace ? ccam.pickEllipsoid(centerPx, C.Ellipsoid.WGS84) : null;
        const cp = picked ? C.Cartographic.fromCartesian(picked) : ccam.positionCartographic;
        const camH = ccam.positionCartographic?.height ?? 1e7;
        const curLat = cp ? C.Math.toDegrees(cp.latitude) : OPENING_VIEW.lat;
        const curLon = cp ? C.Math.toDegrees(cp.longitude) : OPENING_VIEW.lon;
        const nearId = sim.nearestPlace(curLat, curLon);
        const nearP = nearId >= 1 ? plague.snapshot?.place(nearId) : null;
        const onLand = !fromMicro && !fromSpace && camH < 1.5e6 && nearP
          && Math.hypot(nearP.lat - curLat, (nearP.lon - curLon) * Math.cos(curLat * Math.PI / 180)) < 0.45;
        const hub = activeCrisisHub();
        const tLat = onLand ? curLat : hub.lat;
        const tLon = onLand ? curLon : hub.lon;
        const width = 10 ** target.targetL;
        const h = target.id === 'street'
          ? 180
          : Math.max(target.id === 'city' ? 1200 : 8e4, heightForWidth(width, ccam.frustum.fov, ccam.frustum.aspectRatio));
        const pitch = C.Math.toRadians(target.id === 'region' ? -90 : target.id === 'city' ? -52 : -36);
        const backDeg = target.id === 'region' ? 0 : (h / Math.tan(-pitch)) / R_EARTH * (180 / Math.PI);
        const dest = C.Cartesian3.fromDegrees(tLon, tLat - backDeg, h);
        const ori = {heading: 0, pitch, roll: 0};
        const bigHop = fromMicro || fromSpace || !onLand || Math.abs(currentL - target.targetL) > 1.8;
        ccam.cancelFlight?.();
        if (bigHop) ccam.setView({destination: dest, orientation: ori});
        else ccam.flyTo({destination: dest, orientation: ori, duration: 0.75});
        streets?.update?.();
        updateReadout(target.targetL);
        syncHudTruth();
        return;
      }
      enterLayer(target.depthLayer, {L: target.targetL, instant: false});
    },
    onRender: vm => {
      let dirtyPlague = false;
      if (!sim.goals() && !crisisSuspended) {
        // Real region cure -> heal that hub in Rust, and keep next active hub live if crisis continues
        if (vm.curedRegions > prevCuredRegions && vm.status === 'active') {
          for (let i = prevCuredRegions; i < Math.min(vm.curedRegions, CRISIS_HUBS.length); i++) {
            sim.aid(CRISIS_HUBS[i].lat, CRISIS_HUBS[i].lon);
            fx.spawn('aid', CRISIS_HUBS[i].lat, CRISIS_HUBS[i].lon);
          }
          const nextHub = CRISIS_HUBS[Math.min(vm.curedRegions, CRISIS_HUBS.length - 1)];
          if (nextHub) sim.castOutbreak(nextHub.lat, nextHub.lon);
          dirtyPlague = true;
        }
        // New infected city -> seed a real Rust outbreak on the newly affected hub
        if (vm.infectedCities > prevInfectedCities && vm.status === 'active') {
          const curedN = Math.min(vm.curedRegions, CRISIS_HUBS.length);
          for (let i = prevInfectedCities; i < vm.infectedCities; i++) {
            const hub = CRISIS_HUBS[curedN + i];
            if (hub) sim.castOutbreak(hub.lat, hub.lon);
          }
          dirtyPlague = true;
        }
        // Variant Surge -> real outbreak pulse + Rust outbreak seed on active hub (never spawnQuarantine)
        if (vm.lastEvent?.kind === 'surge' && vm.lastEvent.tick !== lastSurgeTick) {
          lastSurgeTick = vm.lastEvent.tick;
          const hub = activeCrisisHub();
          sim.castOutbreak(hub.lat, hub.lon);
          fx.spawn('outbreak', hub.lat, hub.lon);
          sfx.cast?.('outbreak');
          dirtyPlague = true;
        }
        if (vm.status === 'won' && prevCrisisStatus !== 'won') {
          endedSimDay = plague.snapshot?.day ?? 0;
          const snap = plague.snapshot;
          if (snap) {
            for (let id = 1; id <= snap.placeCount; id++) {
              const p = snap.place(id);
              if (p && p.infected > 0) sim.aid(p.lat, p.lon);
            }
          }
          for (const h of CRISIS_HUBS.slice(0, 3)) {
            sim.aid(h.lat, h.lon);
            fx.spawn('aid', h.lat, h.lon);
          }
          plague.setRate(0);
          sfx.cast?.('aid');
          dirtyPlague = true;
        } else if (vm.status === 'lost' && prevCrisisStatus !== 'lost') {
          endedSimDay = plague.snapshot?.day ?? 0;
          const curedN = Math.min(vm.curedRegions, CRISIS_HUBS.length);
          for (let i = curedN; i < CRISIS_HUBS.length; i++) {
            sim.castOutbreak(CRISIS_HUBS[i].lat, CRISIS_HUBS[i].lon);
          }
          plague.setRate(0);
          sfx.cast?.('outbreak');
          dirtyPlague = true;
        }
      }
      if (dirtyPlague) plague.refresh();
      syncCrisisBeacons(vm);
      prevCrisisStatus = vm.status;
      prevCuredRegions = vm.curedRegions;
      prevInfectedCities = vm.infectedCities;
      globalThis.worldSim?.hud?.syncFunCrisis?.();
    },
  });
  funCrisis.applyActionWithFx = actionId => {
    const res = funCrisis.triggerAction(actionId);
    if (res.applied) triggerCrisisVisual(actionId, funCrisis.viewModel());
    return res;
  };
  function stashSandbox() {
    if (savedSandbox || sim.goals()) return false;
    const vm = funCrisis?.viewModel?.();
    const hasSandboxWorld = (plague.snapshot?.day ?? 0) > 0
      || (plague.snapshot?.infected ?? 0) > 0
      || (plague.snapshot?.dead ?? 0) > 0
      || (vm?.tick ?? 0) > 0
      || (vm?.curedRegions ?? 0) > 0
      || (vm && vm.status !== 'active');
    if (!hasSandboxWorld) return false;
    savedSandbox = {
      bytes: sim.save(),
      casts: plague.casts,
      crisis: funCrisis.exportState(),
      crisisSuspended,
      lastCrisisDay,
      prevCrisisStatus,
      prevCuredRegions,
      prevInfectedCities,
      lastSurgeTick,
      endedSimDay,
      rate: plague.rate,
    };
    return true;
  }
  function restoreSandbox({keepWorld = false} = {}) {
    const snap = savedSandbox;
    savedSandbox = null;
    wasInCampaign = !!sim.goals();
    if (!keepWorld && snap) {
      restoringSandbox = true;
      const loaded = plague.resume(snap.bytes, snap.casts);
      restoringSandbox = false;
      if (!loaded?.error) {
        crisisSuspended = !!snap.crisisSuspended;
        lastCrisisDay = snap.lastCrisisDay;
        prevCrisisStatus = snap.prevCrisisStatus;
        prevCuredRegions = snap.prevCuredRegions;
        prevInfectedCities = snap.prevInfectedCities;
        lastSurgeTick = snap.lastSurgeTick;
        endedSimDay = snap.endedSimDay;
        plague.setRate(snap.rate);
        funCrisis.restoreState(snap.crisis);
        syncCrisisBeacons(funCrisis.viewModel());
        globalThis.worldSim?.hud?.syncFunCrisis?.();
        return true;
      }
    }
    // Keep the current world intact with Crisis suspended when keepWorld is requested or no sandbox was stashed.
    crisisSuspended = true;
    lastCrisisDay = plague.snapshot?.day ?? 0;
    syncCrisisBeacons(funCrisis?.viewModel?.());
    globalThis.worldSim?.hud?.syncFunCrisis?.();
    return false;
  }
  funCrisis.startOpeningOutbreak = startOpeningOutbreak;
  funCrisis.stashSandbox = stashSandbox;
  funCrisis.restoreSandbox = restoreSandbox;
  funCrisis.hasStashedSandbox = () => !!savedSandbox;
  funCrisis.isSuspended = () => crisisSuspended;
  funCrisis.syncBeacons = () => syncCrisisBeacons(funCrisis.viewModel());
  funCrisis.applyOcclusion = applyCrisisOcclusion;
  funCrisis.reanchorClock = () => { lastCrisisDay = plague.snapshot?.day ?? 0; };
  funCrisis.visibleBeacons = () => crisisSlots.filter(s => s.dot.show || s.lbl.show).length;
  funCrisis.endedSimDay = () => endedSimDay;
  funCrisis.daysSinceLastTick = () => Math.max(0, (plague.snapshot?.day ?? 0) - lastCrisisDay);
  startOpeningOutbreak({initial: true});
  plague.onReset(reason => {
    fx.clear();
    if (restoringSandbox) return;
    lastCrisisDay = plague.snapshot?.day ?? 0;
    prevCrisisStatus = 'active';
    prevCuredRegions = 0;
    prevInfectedCities = 1;
    lastSurgeTick = -1;
    endedSimDay = null;
    crisisSuspended = reason === 'resume';
    funCrisis?.retry();
    syncCrisisBeacons(funCrisis?.viewModel?.());
    biomeFlyer?.syncFromSim?.();
  });
  const flyer3d = initBiomeFlyer3D({ C, viewer });
  let pinnedSite = null;
  function sampleFocusLocation() {
    if (space.active && space.focus && SPACE_BODY_PHYSICS[space.focus.name]) {
      const spec = SPACE_BODY_PHYSICS[space.focus.name];
      return { placeName: spec.label, lat: 38.7223, lon: -9.1393, elevationM: 0, spaceBody: space.focus.name };
    }
    const centerPx = new C.Cartesian2(viewer.canvas.clientWidth / 2, viewer.canvas.clientHeight / 2);
    const picked = ccam.pickEllipsoid(centerPx, C.Ellipsoid.WGS84);
    const cp = picked ? C.Cartographic.fromCartesian(picked) : ccam.positionCartographic;
    const camH = ccam.positionCartographic?.height ?? 1e7;
    const curLat = cp ? C.Math.toDegrees(cp.latitude) : OPENING_VIEW.lat;
    const curLon = cp ? C.Math.toDegrees(cp.longitude) : OPENING_VIEW.lon;
    if (pinnedSite) {
      const dPinned = Math.hypot(curLat - pinnedSite.lat, (curLon - pinnedSite.lon) * Math.cos(pinnedSite.lat * Math.PI / 180));
      if (dPinned < 3.5 && camH < 5e6) {
        return { placeName: pinnedSite.name, lat: pinnedSite.lat, lon: pinnedSite.lon, elevationM: pinnedSite.elevationM, spaceBody: null };
      }
      pinnedSite = null;
    }
    const nearId = sim.nearestPlace(curLat, curLon);
    const nearP = nearId >= 1 ? plague.snapshot?.place(nearId) : null;
    const onLand = camH < 2.2e6 && nearP
      && Math.hypot(nearP.lat - curLat, (nearP.lon - curLon) * Math.cos(curLat * Math.PI / 180)) < 1.2;
    const hub = activeCrisisHub();
    const lat = onLand ? curLat : hub.lat;
    const lon = onLand ? curLon : hub.lon;
    const sampled = C.Cartographic.fromDegrees(lon, lat);
    const sampledHeightM = viewer.scene.globe?.getHeight?.(sampled);
    const elevationM = estimateElevationM({ lat, lon, sampledHeightM });
    const nearEverest = Math.hypot(lat - 27.9881, lon - 86.9250) < 0.8;
    const placeName = nearEverest ? 'Mt. Everest' : (onLand && nearP?.name ? nearP.name : hub.name);
    return { placeName, lat, lon, elevationM, spaceBody: null };
  }
  const biomeFlyer = initBiomeFlyer({
    evalFlyer: (g, rho) => sim.exo.eval(g, rho),
    setPlanetEnv: (g, rho) => sim.exo.setPlanetEnv(g, rho),
    getPlanetEnv: () => sim.exo.getPlanetEnv(),
    airDensityAtElevation: (rho, elevM) => sim.exo.airDensityAtElevation(rho, elevM),
    sfx,
    onOpen: () => {
      if (!space.active) biomeFlyer.syncLocation(sampleFocusLocation());
      flyer3d.setVisible(!space.active);
    },
    onClose: ({ notify = true } = {}) => {
      flyer3d.setVisible(false);
      if (notify) globalThis.worldSim?.hud?.update?.();
    },
    onPhysicsChange: ({ gEarth, rhoAir, planetCoupling, localOutcome, location, paused }) => {
      globeLook.setPlanetPhysics?.({ gEarth, rhoAir, habitability: planetCoupling.habitability });
      plague.setPlanetCoupling?.(planetCoupling);
      flyer3d.setAnchor(location);
      flyer3d.setOutcome(localOutcome, planetCoupling);
      if (typeof paused === 'boolean') flyer3d.setPaused(paused);
      flyer3d.setVisible(biomeFlyer.isOpen && !space.active);
      globalThis.worldSim?.hud?.update?.();
    },
    onFlyToSite: site => {
      if (!site) return;
      if (micro?.active) { micro.exit(true); syncEarthZoomBound(); }
      if (space.active) exitSpace();
      activeDepthLayer = 'earth';
      pinnedSite = { name: site.name, lat: site.lat, lon: site.lon, elevationM: site.elevationM };
      // Frame the mountain region at 2,800 km so terrain, curved limb, and 3D flyer stay razor-sharp even offline.
      const dest = C.Cartesian3.fromDegrees(site.lon, site.lat, 2_800_000);
      ccam.cancelFlight?.();
      ccam.setView({ destination: dest, orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 } });
      flyer3d.setAnchor({ lat: site.lat, lon: site.lon, elevationM: site.elevationM, placeName: site.name });
      flyer3d.setVisible(true);
    },
    onReturnOrbit: () => {
      pinnedSite = null;
      if (micro?.active) { micro.exit(true); syncEarthZoomBound(); }
      if (space.active) exitSpace();
      activeDepthLayer = 'earth';
      const camC = ccam.positionCartographic;
      const curH = camC?.height ?? 0;
      const curLon = camC ? C.Math.toDegrees(camC.longitude) : OPENING_VIEW.lon;
      if (curH < 6e6 || Math.abs(curLon - OPENING_VIEW.lon) > 25) {
        const heroH = PHONE ? 10.5e6 : OPENING_VIEW.height;
        ccam.cancelFlight?.();
        ccam.setView({
          destination: C.Cartesian3.fromDegrees(OPENING_VIEW.lon, OPENING_VIEW.lat, heroH),
          orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 },
        });
      }
    },
    onVisitSpace: bodyName => {
      const target = objects.find(o => o.name === bodyName);
      if (target) {
        flyer3d.setVisible(false);
        focusSpaceObject(target);
      }
    },
  });
  ccam.moveEnd.addEventListener(() => {
    if (biomeFlyer.isOpen && !space.active && !micro?.active) {
      biomeFlyer.syncLocation(sampleFocusLocation());
    }
  });
  globalThis.worldSim = {
    globeLook, spaceLook: look, spacePose, collision, sim, plague, streets, streetBlock, micro, fx, sfx, funCrisis, biomeFlyer, flyer3d,
    get figure() { return figure; }, space, flyToL, enterSpace, exitSpace, focusSpaceObject, recenter,
    traversalState, setNavMode, toggleNavMode, get navMode() { return navMode; },
    depthLayer: () => syncDepthLayer(),
    enterLayer, diveDeeper, stepOut, stepScale, scaleCursor, SCALE_LADDER,
    depthNavState: () => depthNavState({
      layerId: syncDepthLayer(),
      hasResident: !!(micro?.following || (streets?.selected ?? -1) >= 0),
      streetActive: !!streets?.active,
      matterId: micro?.matter || 'human',
      bioSystemLabel: BIO_SYSTEMS[micro?.bioSystem]?.shortLabel || '',
    }),
    viewer, scam, THREE, sscene, earth, LANDMARKS, onSpaceFrame: f => spaceFrameHooks.push(f),
  }; // for tests and debugging
}).catch(err => { console.error(err); toast('Simulation failed to load.', 6000); });

requestAnimationFrame(frame);

// ---------- first run: welcome sheet, help, game over ----------
const welcome = document.getElementById('welcome');
let welcomed = false; try { welcomed = localStorage.getItem('worldsim.welcomed') === '1'; } catch (e) {}
function showWelcome() { welcome.hidden = false; document.getElementById('welcome-start').focus(); }
function closeWelcome() {
  welcome.hidden = true;
  try { localStorage.setItem('worldsim.welcomed', '1'); } catch (e) {}
}
document.getElementById('welcome-start').addEventListener('click', () => { closeWelcome(); whenPlague(p => p.arm('outbreak')); });
document.getElementById('welcome-explore').addEventListener('click', () => {
  closeWelcome(); document.body.classList.add('first-run');
  toast('Pinch or scroll to zoom. Drag to look around.', 4000);
});
document.getElementById('help').addEventListener('click', showWelcome);
addEventListener('keydown', e => { if (e.key === 'Escape') { if (!welcome.hidden) closeWelcome(); else if (plague?.armed) plague.arm(null); } });
// With no ?side= the campaign side picker (goals.js, ADR 0045) opens first and shows this guide on "Just explore".
const pickerFirst = !new URLSearchParams(location.search).has('side');
if (!pickerFirst) { if (!welcomed) showWelcome(); else toast('Pick a power below, then tap a place.', 3500); }
const pendingPlague = [];
function whenPlague(fn) { if (plague) fn(plague); else pendingPlague.push(fn); }

const gameover = document.getElementById('gameover');
function onCollapse(s) {
  if (globalThis.worldSim?.sim?.goals?.()) return; // a campaign shows its own ending (goals.js)
  const fmtN = n => Math.round(n).toLocaleString();
  document.getElementById('gameover-text').textContent = `Day ${s.day}: ${fmtN(s.dead)} people died. The outbreak reached ${fmtN(s.placesReached)} places in ${s.countriesReached} countries on ${s.continentsReached} continents.`;
  gameover.hidden = false; document.getElementById('gameover-again').focus();
}
document.getElementById('gameover-again').addEventListener('click', () => {
  gameover.hidden = true;
  plague.reset();
  if (!globalThis.worldSim?.sim?.goals?.()) funCrisis?.startOpeningOutbreak?.();
  toast('New world ready.');
});
document.getElementById('gameover-look').addEventListener('click', () => { gameover.hidden = true; });

// After a cast from close in, pull back so the player sees it spread instead of a red street.
function onCast(power, lat, lon, cityId) {
  document.body.classList.remove('first-run');
  fx?.cast(power, lat, lon, cityId, plague.snapshot);
  if (!globalThis.worldSim?.sim?.goals?.() && !funCrisis?.isSuspended?.()) {
    const vm = funCrisis?.viewModel?.();
    if (vm?.status === 'active') {
      if (plague?.paused && (plague.snapshot?.day ?? 0) === 0 && !vm.lastEffect) plague.setRate(1);
      if (power === 'outbreak' || power === 'disaster') funCrisis.applyWorldShock(power);
    }
  }
  if (space.active || ccam.positionCartographic.height > 2.5e6) return;
  const nearStreet = streets?.active && streets.area && (streets.area.id === cityId
    || (streets.area.lat != null && C.Cartesian3.distance(C.Cartesian3.fromDegrees(streets.area.lon, streets.area.lat, 0), C.Cartesian3.fromDegrees(lon, lat, 0)) < 30000));
  if (power !== 'outbreak' && nearStreet) return; // stay in the street and watch it react
  micro?.leavePerson();
  const h = power === 'outbreak' ? 9e6 : 1.8e6;
  setTimeout(() => ccam.flyTo({destination: C.Cartesian3.fromDegrees(lon, lat - 8 * h / 9e6, h), orientation: {heading: 0, pitch: C.Math.toRadians(-80), roll: 0}, duration: 2.6}), 700);
}
