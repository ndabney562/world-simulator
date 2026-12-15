// Real depth in every section (ADR 0049 item 5):
// - Persistent impact craters visible on Earth from Space orbit + lasting ground scars in Cesium
// - Reactive crowded/stressed cell interior responding to infection and Cell Fight actions
// - Persistent street mood badges and ongoing panic/calm behaviour on streets
// Self-starts once app.js publishes globalThis.worldSim.
import {
  MAX_CRATERS, R_EARTH_M, createDepthState, craterPosition, recordImpact,
  cellStressState, streetMood,
} from './scale-depth-rules.js';

const POLL_MS = 400;

export function initScaleDepth(w) {
  const {viewer, plague, streets, micro, fx, THREE, earth} = w;
  const C = globalThis.Cesium;
  const state = createDepthState();

  // ---- Pooled Three.js orbital craters attached to Earth (visible from Space) ----
  const craterPool = [];
  const groundScars = new Map(); // id -> Cesium Entity
  if (THREE && earth) {
    const ringGeo = new THREE.RingGeometry(0.55, 1.0, 20);
    const coreGeo = new THREE.CircleGeometry(0.56, 16);
    const upZ = new THREE.Vector3(0, 0, 1);
    for (let i = 0; i < MAX_CRATERS; i++) {
      const grp = new THREE.Group();
      const coreMat = new THREE.MeshBasicMaterial({color: 0x24140d, side: THREE.DoubleSide, transparent: true, opacity: 0.9});
      const rimMat = new THREE.MeshBasicMaterial({color: 0xff6b2b, side: THREE.DoubleSide, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false});
      grp.add(new THREE.Mesh(coreGeo, coreMat), new THREE.Mesh(ringGeo, rimMat));
      grp.visible = false;
      earth.add(grp);
      craterPool.push({grp, coreMat, rimMat, upZ});
    }
  }

  function syncCraters() {
    for (let i = 0; i < craterPool.length; i++) {
      const slot = craterPool[i];
      const c = state.craters[i];
      if (!c) { slot.grp.visible = false; continue; }
      const [x, y, z] = craterPosition(c.lat, c.lon, R_EARTH_M * 1.012);
      slot.grp.position.set(x, y, z);
      const n = new THREE.Vector3(x, y, z).normalize();
      slot.grp.quaternion.setFromUnitVectors(slot.upZ, n);
      const scale = Math.max(260000, c.radiusM * 16); // visible clearly from orbit
      slot.grp.scale.setScalar(scale);
      const isIcy = c.kind === 'comet' || c.kind === 'tsunami';
      slot.rimMat.color.setHex(isIcy ? 0x38bdf8 : 0xff6b2b);
      slot.coreMat.color.setHex(isIcy ? 0x0e2a42 : 0x22120b);
      slot.grp.visible = true;
    }

    // Persistent Cesium ground scars for craters.
    if (viewer && C) {
      const activeIds = new Set(state.craters.map(c => c.id));
      for (const [id, ent] of groundScars) {
        if (!activeIds.has(id)) { viewer.entities.remove(ent); groundScars.delete(id); }
      }
      for (const c of state.craters) {
        if (groundScars.has(c.id)) continue;
        const isIcy = c.kind === 'comet' || c.kind === 'tsunami';
        const ent = viewer.entities.add({
          position: C.Cartesian3.fromDegrees(c.lon, c.lat, 0),
          ellipse: {
            semiMajorAxis: c.radiusM,
            semiMinorAxis: c.radiusM,
            material: C.Color.fromCssColorString(isIcy ? '#1d4f7a' : '#2a160c').withAlpha(0.52),
            outline: true,
            outlineColor: C.Color.fromCssColorString(isIcy ? '#60d2ff' : '#ff8a3d').withAlpha(0.75),
            classificationType: C.ClassificationType.BOTH,
          },
        });
        groundScars.set(c.id, ent);
      }
    }
  }

  function addCrater(kind, lat, lon) {
    const day = plague?.snapshot?.day ?? 0;
    const item = recordImpact(state, {kind, lat, lon, day});
    syncCraters();
    return item;
  }

  // ---- Street mood & Cell stress updates ----
  let lastBannerMood = '';
  let lastPanicPulse = 0;

  function tickDepth() {
    const now = performance.now();

    // Update Cell reactive interior state.
    if (micro?.setFightState) {
      const place = streets?.active ? plague?.snapshot?.place(streets.place) : null;
      const ppm = place?.infected && place?.pop ? (place.infected / place.pop) * 1e6 : 0;
      const cs = cellStressState({infectedPpm: ppm, abHits: state.cell.abHits, virionHits: state.cell.virionHits});
      micro.setFightState(cs);
    }

    // Update Street banner mood badge.
    const banner = document.getElementById('streets-banner');
    if (streets?.active && banner && !banner.hidden) {
      const place = plague?.snapshot?.place(streets.place);
      const ppm = place?.infected && place?.pop ? (place.infected / place.pop) * 1e6 : 0;
      const mood = streetMood({
        panickedUntil: state.street.panickedUntil,
        blessedUntil: state.street.blessedUntil,
        infectedUntil: state.street.infectedUntil,
        infectedPpm: ppm,
        disasterKind: place?.disaster || 0,
        nowMs: now,
      });
      if (mood.badge !== lastBannerMood) {
        lastBannerMood = mood.badge;
        const base = (banner.dataset.baseText || banner.textContent).split(' · 😱')[0].split(' · ✨')[0].split(' · 🦠')[0].split(' · ⚠️')[0];
        banner.dataset.baseText = base;
        banner.textContent = mood.badge ? `${base} · ${mood.badge}` : base;
      }
      // While panicked, send a subtle secondary crowd scatter pulse every 5s.
      if (mood.id === 'panicked' && now - lastPanicPulse > 5000 && streets.area) {
        lastPanicPulse = now;
        fx?.panicStreet?.(streets.area.lat, streets.area.lon, streets.place);
      }
    } else {
      lastBannerMood = '';
    }
  }

  function noteStreetVerb(verbId) {
    const now = performance.now();
    if (verbId === 'panic' || verbId === 'smite') {
      state.street.panickedUntil = now + 18000;
      state.street.blessedUntil = 0;
      if (verbId === 'smite') state.street.smittenCount += 1;
    } else if (verbId === 'calm' || verbId === 'bless') {
      state.street.panickedUntil = 0;
      state.street.blessedUntil = now + 20000;
    } else if (verbId === 'infect') {
      state.street.infectedUntil = now + 25000;
    }
    tickDepth();
  }

  function noteCellHit(mode, hits = 1) {
    if (mode === 'antibodies') state.cell.abHits += hits;
    else state.cell.virionHits += hits;
    tickDepth();
  }

  plague.onReset?.(() => {
    state.craters.length = 0;
    state.street.panickedUntil = state.street.blessedUntil = state.street.infectedUntil = 0;
    state.street.smittenCount = 0;
    state.cell.abHits = state.cell.virionHits = 0;
    syncCraters();
    tickDepth();
  });

  setInterval(tickDepth, POLL_MS);

  return {
    get state() { return state; },
    addCrater,
    noteStreetVerb,
    noteCellHit,
    tickDepth,
  };
}

// Self-start once app.js publishes globalThis.worldSim.
if (typeof document !== 'undefined') {
  const wait = setInterval(() => {
    const w = globalThis.worldSim;
    if (!w || !w.plague || !w.sim) return;
    clearInterval(wait);
    w.scaleDepth = initScaleDepth(w);
  }, 150);
}
