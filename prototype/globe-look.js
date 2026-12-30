// The globe from far away (ADR 0049 item 6): a lit Earth with a real night side, city lights, a drifting cloud
// layer and the atmosphere, in the style of Google Earth. Close in, the Google photoreal tiles take over
// (look-rules.js tilesShown). Textures: Solar System Scope (CC BY 4.0, from NASA data), docs/legal/third-party-textures.md.
import {tilesShown, cloudAlpha, simClockMs, simStartMs, OPENING_VIEW, viewReadyStep, viewChanged, VIEW_START} from './look-rules.js';
import {computeAtmosphereVisuals} from './biome-flyer-rules.js';

const TEX = 'textures/';
const STILL_DIR_DOT = Math.cos(0.3 * Math.PI / 180);

export function initGlobeLook({C, viewer, tileset, simDay, now = () => performance.now()}) {
  viewer.creditDisplay.addStaticCredit(new C.Credit('Earth and planet textures: <a href="https://www.solarsystemscope.com/textures/" target="_blank" rel="noopener">Solar System Scope</a>, CC BY 4.0', false)); // listed under Data attribution, beside Google's
  const scene = viewer.scene, globe = scene.globe;
  // Day surface over the bundled Natural Earth fallback, then the night lights, shown only on the dark side.
  const day = C.ImageryLayer.fromProviderAsync(C.SingleTileImageryProvider.fromUrl(`${TEX}earth-day.jpg`));
  const night = C.ImageryLayer.fromProviderAsync(C.SingleTileImageryProvider.fromUrl(`${TEX}earth-night.jpg`), {dayAlpha: 0, nightAlpha: 1, brightness: 2.2, gamma: 0.8});
  scene.imageryLayers.add(day); scene.imageryLayers.add(night);

  // Sunlight from the sim's date: day and night sides, and the atmosphere lit from the sun.
  globe.enableLighting = true;
  globe.dynamicAtmosphereLighting = true;
  globe.dynamicAtmosphereLightingFromSun = true;
  globe.showGroundAtmosphere = true;
  // Cesium fades lighting out as the camera nears the ground; keep it all the way down, so a night-side dive stays
  // night while the tiles load (they are graded by the same sun). (The ground atmosphere's night darkness keeps its
  // default fade: fully dark, it hides the city lights.)
  globe.lightingFadeOutDistance = 1; globe.lightingFadeInDistance = 2;
    globe.atmosphereLightIntensity = 12;
  scene.skyAtmosphere.show = true;
  if (scene.sun) scene.sun.glowFactor = 1.4;
  const start = simStartMs(Date.now(), OPENING_VIEW.lon);
  let lastDay = -1;
  const setClock = d => { if (d === lastDay) return; lastDay = d; viewer.clock.currentTime = C.JulianDate.fromDate(new Date(simClockMs(start, d))); };
  setClock(0);

  // Clouds: a shell 12 km up, lit by the same sun (dark and faint on the night side), drifting slowly east.
  const h = 12000, a = 6378137 + h, b = 6356752.3142 + h;
  const material = new C.Material({fabric: {
    type: 'WorldSimClouds',
    uniforms: {image: `${TEX}earth-clouds.jpg`, drift: 0, opacity: 0}, // (Cesium renames uniforms by token: never call one alpha)
    source: `czm_material czm_getMaterial(czm_materialInput materialInput) {
      czm_material m = czm_getDefaultMaterial(materialInput);
      vec2 st = vec2(fract(materialInput.st.s + drift), materialInput.st.t);
      float c = smoothstep(0.16, 0.85, texture(image, st).r);
      float sun = smoothstep(-0.12, 0.3, dot(normalize(materialInput.normalEC), czm_lightDirectionEC));
      m.diffuse = vec3(0.0); m.specular = 0.0;
      m.emission = mix(vec3(0.05, 0.06, 0.09), vec3(1.0, 0.99, 0.97), sun);
      m.alpha = c * opacity * mix(0.25, 1.0, sun);
      return m;
    }`,
  }, translucent: true});
  const clouds = scene.primitives.add(new C.Primitive({
    geometryInstances: new C.GeometryInstance({geometry: new C.EllipsoidGeometry({radii: new C.Cartesian3(a, a, b), stackPartitions: 64, slicePartitions: 128, vertexFormat: C.MaterialAppearance.MaterialSupport.TEXTURED.vertexFormat})}),
    appearance: new C.MaterialAppearance({material, translucent: true, closed: true, faceForward: false, materialSupport: C.MaterialAppearance.MaterialSupport.TEXTURED}),
    asynchronous: false,
  }));

  const state = {tiles: false, ready: false, viewReady: false, clouds, day, night, cloudAlpha: 0};
  let viewReadyAt = null, viewReadyDir = null; // camera position and direction (WC) where the view last finished loading
  let viewStep = VIEW_START; // viewReadyStep latch (look-rules.js)
  // While the tiles under a street view are still streaming in, the coarse first tiles fade into the street sky's haze
  // (u_loadHaze in gradeTiles) instead of showing hard-edged patches over the globe; it clears once the view is ready.
  let loadHaze = 0;
  let planetVisuals = computeAtmosphereVisuals();
  const spaceBg = C.Color.BLACK.clone(), streetTwilight = C.Color.fromCssColorString('#2b4162'), streetDay = C.Color.fromCssColorString('#7eb4e6'), tmpCamNorm = new C.Cartesian3();
  const customStreetDay = streetDay.clone(), customStreetNight = streetTwilight.clone();
  function setPlanetPhysics(phys) {
    planetVisuals = computeAtmosphereVisuals(phys);
    if (scene.skyAtmosphere) {
      scene.skyAtmosphere.brightnessShift = planetVisuals.brightnessShift;
      scene.skyAtmosphere.saturationShift = planetVisuals.saturationShift;
      scene.skyAtmosphere.hueShift = planetVisuals.hueShift;
    }
    globe.atmosphereLightIntensity = planetVisuals.atmosphereLightIntensity;
    C.Color.fromCssColorString(planetVisuals.streetDayHex, customStreetDay);
    C.Color.fromCssColorString(planetVisuals.streetNightHex, customStreetNight);
    state.planetVisuals = planetVisuals;
    return planetVisuals;
  }
  state.setPlanetPhysics = setPlanetPhysics;
  state.planetVisuals = planetVisuals;
  let lastT = now();
  scene.preRender.addEventListener(() => {
    const t = now(), dt = Math.min(0.5, (t - lastT) / 1000); lastT = t;
    setClock(simDay());
    const height = viewer.camera.positionCartographic.height;
    if (scene.skyBox) scene.skyBox.show = height > 5000;
    if (height < 5000) {
      const camPos = viewer.camera.positionWC;
      const sunDir = scene.light?.direction;
      const isDay = sunDir ? C.Cartesian3.dot(C.Cartesian3.normalize(camPos, tmpCamNorm), sunDir) < 0 : false;
      scene.backgroundColor = planetVisuals.customSky
        ? (isDay ? customStreetDay : customStreetNight)
        : (isDay ? streetDay : streetTwilight);
    } else if (!C.Color.equals(scene.backgroundColor, spaceBg)) {
      scene.backgroundColor = spaceBg;
    }
    const ts = tileset();
    state.ready = !!ts?.__worldSimReady;
    state.tiles = !!ts && tilesShown(height, state.tiles);
    if (ts && ts.show !== state.tiles) ts.show = state.tiles;
    // Keep the lit globe until the tiles under THIS view have loaded (tilesLoaded), not merely any tile anywhere: on a
    // slow network the first coarse tiles used to hide the globe and leave a flat olive void at street level (P0,
    // 2026-12-18 teardown). The latch is only set after render (postRender below), when tilesLoaded describes this
    // frame's camera; here it can only reset: tiles off (back to orbit), or the view changed (viewChanged: a jump or a
    // big turn away from where it last finished loading).
    const camDir = viewer.camera.directionWC;
    const moved = !!viewReadyAt && viewChanged({
      dist: C.Cartesian3.distance(viewer.camera.positionWC, viewReadyAt), height,
      dirDot: camDir && viewReadyDir ? C.Cartesian3.dot(camDir, viewReadyDir) : 1,
    });
    viewStep = viewReadyStep(viewStep, {tilesOn: state.tiles && !!ts, tilesLoaded: false, moved});
    if (!viewStep.ready) viewReadyAt = viewReadyDir = null;
    state.viewReady = !!viewReadyAt;
    const globeOn = !state.tiles || !viewReadyAt; // then hide the globe so WGS84 never buries coastal streets
    if (globe.show !== globeOn) globe.show = globeOn;
    const hazeTarget = state.tiles && !viewReadyAt ? 1 : 0;
    loadHaze += (hazeTarget - loadHaze) * Math.min(1, dt * (hazeTarget ? 6 : 2.5)); // in fast, out over about a second
    if (Math.abs(loadHaze - hazeTarget) < 0.002) loadHaze = hazeTarget;
    state.loadHaze = loadHaze;
    if (ts?.customShader?.uniforms?.u_loadHaze) ts.customShader.setUniform('u_loadHaze', loadHaze);
    state.cloudAlpha = state.tiles ? 0 : Math.min(1, cloudAlpha(height) * planetVisuals.cloudMult);
    clouds.show = state.cloudAlpha > 0.005;
    material.uniforms.opacity = state.cloudAlpha;
    material.uniforms.drift = (material.uniforms.drift + dt * 0.0006) % 1; // one turn in about 28 minutes
  });
  let lastCamPos = null, lastCamDir = null, stillFrames = 0, stillSince = 0;
  scene.postRender.addEventListener(() => {
    // Cesium has just traversed the current view: tilesLoaded now says whether the tiles under THIS camera are in, but
    // only once the camera has stopped: while it moves (and for one frame after, as Cesium falls back to the previous
    // frame's motion) requests for missing tiles can be culled, and tilesLoaded reads true with the view still empty.
    const cam = viewer.camera, pos = cam.positionWC, dir = cam.directionWC;
    // "Still" includes a slow drift (Follow walking with a resident): under 0.2 m and 0.3 degrees a frame, Cesium's
    // request culling (cullRequestsWhileMovingMultiplier 25 x motion vs tile size) skips almost no street tile.
    const still = !!lastCamPos && C.Cartesian3.distance(pos, lastCamPos) < 0.2 &&
      (!dir || !lastCamDir || C.Cartesian3.dot(dir, lastCamDir) > STILL_DIR_DOT);
    const t = now();
    if (!still) stillSince = t;
    stillFrames = still ? stillFrames + 1 : 0;
    lastCamPos = C.Cartesian3.clone(pos, lastCamPos || undefined);
    if (dir) lastCamDir = C.Cartesian3.clone(dir, lastCamDir || undefined);
    const ts = tileset();
    const settleMs = (ts?.foveatedScreenSpaceError === false ? 0 : (ts?.foveatedTimeDelay ?? 0.2) * 1000) + 100;
    // Loaded means the queue drained AND something renders: if a destination's requests fail, the queue drains with
    // no tiles selected, and hiding the globe then would leave the view blank.
    const loaded = !!ts?.tilesLoaded && (ts.statistics?.selected ?? 1) > 0;
    const settled = stillFrames >= 2 && t - stillSince >= settleMs;
    viewStep = viewReadyStep(viewStep, {tilesOn: state.tiles && !!ts && ts.show, tilesLoaded: loaded, moved: false, still: settled});
    if (!viewStep.ready) viewReadyAt = viewReadyDir = null;
    else if ((loaded && settled) || !viewReadyAt) {
      // The anchor moves to wherever the camera rests with its view fully loaded (never while moving, when tilesLoaded
      // can be a false positive), so a long pan or a jump is measured from the last place that really loaded.
      viewReadyAt = C.Cartesian3.clone(pos, viewReadyAt || undefined);
      if (dir) viewReadyDir = C.Cartesian3.clone(dir, viewReadyDir || undefined);
    }
    state.viewReady = !!viewReadyAt;
  });
  return state;
}

// The photoreal tiles under the same sun (graphics bar): Google's tiles are unlit daytime photos, so a dive into
// the night side used to turn to day. This grade lights them from the sim's sun: full colour by day (from high up a little
// more contrast and colour than the raw photos, which read murky there), a dim moonlit blue by night, and a soft
// terminator. One small fragment shader; no extra passes.
export function gradeTiles(C, tileset) {
  tileset.customShader = new C.CustomShader({
    lightingModel: C.LightingModel.UNLIT,
    uniforms: {
      u_lights: {type: C.UniformType.SAMPLER_2D, value: new C.TextureUniform({url: `${TEX}earth-night.jpg`})},
      u_loadHaze: {type: C.UniformType.FLOAT, value: 0}, // 1 while the tiles under a street view are still loading
    },
    fragmentShaderText: `
      void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
        vec3 c = material.diffuse;
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        float distEC = length(fsInput.attributes.positionEC);
        // From high up the photos read murky: more colour and contrast there, the photos as they are close in.
        vec3 g = clamp((mix(vec3(l), c, 1.2) - 0.45) * 1.14 + 0.47, 0.0, 1.0);
        c = mix(c, g, smoothstep(1.5e5, 9.0e5, distEC));
        vec3 p = fsInput.attributes.positionWC;
        float sun = dot(normalize(p), normalize(czm_sunPositionWC));
        float day = smoothstep(-0.08, 0.14, sun);
        // City lights from the night-lights map (geodetic latitude). At 35 km a single texel of earth-night.jpg is
        // many km wide, so threshold out JPEG haze, keep the diffuse map glow for high orbit (120-600 km), and break
        // up mid-altitude urban areas with high-frequency tile contrast + subtle world-space streetlight sparkle.
        vec2 uv = vec2(atan(p.y, p.x) / 6.2831853 + 0.5, atan(p.z, 0.99330562 * length(p.xy)) / 3.1415927 + 0.5);
        vec3 m = material.diffuse; float mx = max(m.r, max(m.g, m.b)), sat = (mx - min(m.r, min(m.g, m.b))) / max(mx, 1e-3);
        float built = smoothstep(0.11, 0.34, l) * (1.0 - smoothstep(0.08, 0.26, sat)); // grey roads/roofs, not water/parks/desert
        vec3 rawLights = texture(u_lights, uv).rgb;
        float lightLum = dot(rawLights, vec3(0.3, 0.59, 0.11));
        float cityMask = smoothstep(0.08, 0.58, lightLum);
        // Deterministic world-space urban light clusters (~140 m and ~380 m cells) so 35 km cities read crisp, not blotchy.
        vec3 cellA = floor(p / 140.0), cellB = floor(p / 380.0);
        float hA = fract(sin(dot(cellA, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        float hB = fract(sin(dot(cellB, vec3(39.346, 11.135, 83.155))) * 24634.6345);
        float sparkle = smoothstep(0.45, 0.96, hA) * 0.75 + smoothstep(0.35, 0.9, hB) * 0.45;
        vec3 lampTint = mix(vec3(1.0, 0.74, 0.42), vec3(0.92, 0.95, 1.0), smoothstep(0.75, 0.98, hA));
        float streetClose = 1.0 - smoothstep(450.0, 2600.0, distEC);
        float far = smoothstep(1.2e5, 6.0e5, distEC);
        float midWeight = cityMask * built * (0.18 + 1.15 * sparkle);
        float farWeight = pow(lightLum, 1.8) * (0.45 + 1.1 * built);
        vec3 lights = lampTint * mix(midWeight, farWeight, far) * (1.0 - streetClose);
        vec3 night = c * vec3(0.022, 0.03, 0.06) + vec3(0.0008, 0.0012, 0.003) + lights * 0.72; // moonlit navy + crisp urban lights
        vec3 graded = mix(night, c * mix(0.78, 1.0, smoothstep(0.0, 0.35, sun)), day);
        vec3 crisp = clamp((mix(vec3(l), c, 1.08) - 0.5) * 1.06 + 0.5, 0.0, 1.0);
        vec3 streetLit = mix(c, crisp, 0.65) * mix(vec3(0.90, 0.92, 0.96), vec3(1.03, 1.01, 0.98), day);
        vec3 streetHaze = mix(vec3(0.16, 0.24, 0.38), vec3(0.56, 0.72, 0.88), day);
        // Keep foreground and city blocks razor-sharp: gentle aerial perspective only starts past 450 m.
        float farFog = smoothstep(450.0, 2800.0, distEC) * 0.18;
        streetLit = mix(streetLit, streetHaze, farFog);
        material.diffuse = mix(graded, streetLit, streetClose);
        // Subtle distant horizon softening while far tiles stream in (never veil foreground/city buildings).
        float loadFade = u_loadHaze * smoothstep(1800.0, 6000.0, distEC) * (1.0 - smoothstep(2.0e4, 6.0e4, distEC));
        material.diffuse = mix(material.diffuse, streetHaze, loadFade * 0.20);
      }`,
  });
}
