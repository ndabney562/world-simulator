// The globe from far away (ADR 0049 item 6): a lit Earth with a real night side, city lights, a drifting cloud
// layer and the atmosphere, in the style of Google Earth. Close in, the Google photoreal tiles take over
// (look-rules.js tilesShown). Textures: Solar System Scope (CC BY 4.0, from NASA data), docs/legal/third-party-textures.md.
import {tilesShown, cloudAlpha, simClockMs} from './look-rules.js';

const TEX = 'textures/';

export function initGlobeLook({C, viewer, tileset, simDay}) {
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
  // Cesium fades lighting out as the camera nears the ground; keep it down to the tiles. (The ground atmosphere's
  // night darkness keeps its default fade: fully dark, it hides the city lights.)
  globe.lightingFadeOutDistance = 6e5; globe.lightingFadeInDistance = 1.5e6;
    globe.atmosphereLightIntensity = 12;
  scene.skyAtmosphere.show = true;
  if (scene.sun) scene.sun.glowFactor = 1.4;
  const start = Date.now();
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

  const state = {tiles: false, clouds, day, night, cloudAlpha: 0};
  let lastT = performance.now();
  scene.preRender.addEventListener(() => {
    const t = performance.now(), dt = Math.min(0.5, (t - lastT) / 1000); lastT = t;
    setClock(simDay());
    const height = viewer.camera.positionCartographic.height;
    const ts = tileset();
    state.tiles = !!ts && tilesShown(height, state.tiles);
    if (ts && ts.show !== state.tiles) ts.show = state.tiles;
    const globeOn = !state.tiles || !ts.__worldSimReady; // the lit globe stays under the tiles until they first load
    if (globe.show !== globeOn) globe.show = globeOn;
    state.cloudAlpha = state.tiles ? 0 : cloudAlpha(height);
    clouds.show = state.cloudAlpha > 0.005;
    material.uniforms.opacity = state.cloudAlpha;
    material.uniforms.drift = (material.uniforms.drift + dt * 0.0006) % 1; // one turn in about 28 minutes
  });
  return state;
}
