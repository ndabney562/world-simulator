// Per-scale verbs controller (ADR 0049 item 3):
// - Globe/City (Explore): Tsunami, Volcano, Vaccine, Quarantine
// - Streets & Person: Smite, Bless, Infect, Panic, Calm
// - Cell & Virus: Interactive Antibodies / Surge fight with live score & combo
// - Space: 3D Asteroid & Comet fling at Earth that triggers a real Meteor/Comet strike
// Self-starts once app.js publishes globalThis.worldSim.
import {
  scaleModeFor, verbsForScale, cellTapAllowed, pickImpactLatLon, createSpaceProjectile, stepSpaceProjectile,
  createCellFight, findCellTargets, scoreCellShot, pickStreetTarget, streetVerbMeta,
} from './scale-verbs-rules.js';
import {causalEffectFor, deepBandForL} from './deep-scales-rules.js';
import {iconHtml} from './icons.js';

const POLL_MS = 250;
const SPACE_POOL_SIZE = 6;

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  e.append(...kids.filter(k => k != null));
  return e;
}

function toast(msg, ms = 2800) {
  const t = document.getElementById('toast'); if (!t) return;
  t.textContent = msg; t.classList.add('show'); clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove('show'), ms);
}

export function initScaleVerbs(w) {
  const {sim, plague, streets, micro, fx, sfx, viewer, space, THREE, sscene, scam, earth} = w;
  const C = globalThis.Cesium;

  const flashEl = el('div', {id: 'sv-flash', 'aria-hidden': 'true'});
  document.body.append(flashEl);
  function screenFlash(color) {
    flashEl.style.background = color;
    flashEl.classList.remove('go');
    void flashEl.offsetWidth;
    flashEl.classList.add('go');
    setTimeout(() => flashEl.classList.remove('go'), 60);
  }

  const tagEl = el('span', {class: 'sv-tag'});
  const scoreEl = el('span', {class: 'sv-score', hidden: ''});
  const barEl = el('div', {id: 'scale-bar', class: 'glass', role: 'toolbar', 'aria-label': 'Scale actions', hidden: ''});
  document.body.append(barEl);

  let mode = 'globe';
  let lastBarKey = '';
  let activeGlobeVerb = null;
  let armedStreetVerb = null;
  let cellFight = createCellFight('antibodies');
  let spaceShotIndex = 0;
  const stats = {globeVerbs: 0, streetVerbs: 0, cellShots: 0, cellHits: 0, spaceFlings: 0, spaceImpacts: 0};

  // ---- Pooled 3D Space Projectiles + Solar Flare CME & Polar Aurora ----
  const spacePool = [];
  const activeSpaceProjs = [];
  let cmeMesh = null, auroraMesh = null, cmeT = -1, auroraT = -1;
  if (THREE && sscene) {
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const tailGeo = new THREE.ConeGeometry(0.9, 6.5, 10);
    tailGeo.rotateX(Math.PI / 2);
    tailGeo.translate(0, 0, -3.4);
    for (let i = 0; i < SPACE_POOL_SIZE; i++) {
      const grp = new THREE.Group();
      const rockMat = new THREE.MeshBasicMaterial({color: 0xffb347});
      const tailMat = new THREE.MeshBasicMaterial({color: 0xff5a1f, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false});
      const rock = new THREE.Mesh(rockGeo, rockMat);
      const tail = new THREE.Mesh(tailGeo, tailMat);
      grp.add(rock, tail);
      grp.visible = false;
      grp.frustumCulled = false;
      sscene.add(grp);
      spacePool.push({grp, rockMat, tailMat, busy: false});
    }
    cmeMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 32, 24),
      new THREE.MeshBasicMaterial({color: 0xf59e0b, transparent: true, opacity: 0, wireframe: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false}),
    );
    cmeMesh.visible = false; cmeMesh.frustumCulled = false; sscene.add(cmeMesh);
    auroraMesh = new THREE.Mesh(
      new THREE.TorusGeometry(6371000 * 1.18, 6371000 * 0.085, 16, 48),
      new THREE.MeshBasicMaterial({color: 0x34d399, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false}),
    );
    auroraMesh.rotation.x = Math.PI / 2;
    auroraMesh.visible = false; auroraMesh.frustumCulled = false; sscene.add(auroraMesh);
  }
  const tmpV = THREE ? new THREE.Vector3() : null;
  const zeroV = THREE ? new THREE.Vector3(0, 0, 0) : null;

  function flingFromSpace(kind = 'asteroid', aimedLat = null, aimedLon = null) {
    const slot = spacePool.find(s => !s.busy);
    if (!slot || !scam || !THREE) return false;
    const isComet = kind === 'comet';
    slot.busy = true;
    slot.rockMat.color.setHex(isComet ? 0xc8f4ff : 0xffd27d);
    slot.tailMat.color.setHex(isComet ? 0x38bdf8 : 0xff5a1f);

    const camPos = scam.position.clone();
    const dist = Math.max(2e7, camPos.length());
    const right = new THREE.Vector3().crossVectors(space.dir, space.up).normalize();
    const side = (spaceShotIndex % 2 === 0 ? 1 : -1) * dist * 0.28;
    const upOff = dist * 0.14;
    const start = camPos.clone().addScaledVector(space.dir, dist * 0.22).addScaledVector(right, side).addScaledVector(space.up, upOff);
    const {lat, lon} = pickImpactLatLon(spaceShotIndex++, aimedLat, aimedLon);
    const proj = createSpaceProjectile({kind, start: [start.x, start.y, start.z], end: [0, 0, 0], dur: isComet ? 1.25 : 1.15, lat, lon});
    slot.grp.position.copy(start);
    slot.grp.visible = true;
    activeSpaceProjs.push({slot, proj});
    stats.spaceFlings += 1;
    sfx?.play?.('comet');
    toast(isComet ? 'Comet incoming toward Earth' : 'Asteroid flung at Earth', 2000);
    return true;
  }

  function triggerSolarFlare() {
    cmeT = 0; auroraT = 0;
    stats.spaceFlings += 1;
    sfx?.play?.('smite');
    screenFlash('rgba(245,158,11,0.34)');
    const p1 = pickImpactLatLon(spaceShotIndex++), p2 = pickImpactLatLon(spaceShotIndex++);
    sim?.disaster?.(p1.lat, p1.lon);
    sim?.disaster?.(p2.lat, p2.lon);
    toast('Solar Flare CME hitting Earth — geomagnetic aurora active', 2600);
    return true;
  }

  w.onSpaceFrame?.((dt, dist) => {
    if (cmeT >= 0 && cmeMesh) {
      cmeT += dt;
      if (cmeT > 2.2) { cmeT = -1; cmeMesh.visible = false; }
      else {
        const u = cmeT / 2.2;
        cmeMesh.visible = true;
        cmeMesh.position.set(0, 0, 0);
        cmeMesh.scale.setScalar(Math.max(1e7, dist * (0.04 + u * 0.72)));
        cmeMesh.material.opacity = (1 - u) * 0.34;
      }
    }
    if (auroraT >= 0 && auroraMesh) {
      auroraT += dt;
      if (auroraT > 4.2) { auroraT = -1; auroraMesh.visible = false; }
      else {
        const u = auroraT / 4.2;
        auroraMesh.visible = true;
        auroraMesh.rotation.z += dt * 1.4;
        auroraMesh.material.color.setHex(u < 0.5 ? 0x34d399 : 0xa78bfa);
        auroraMesh.material.opacity = Math.sin(u * Math.PI) * 0.75;
      }
    }
    if (!activeSpaceProjs.length) return;
    const scale = Math.max(5e5, dist * 0.012);
    for (let i = activeSpaceProjs.length - 1; i >= 0; i--) {
      const item = activeSpaceProjs[i];
      const step = stepSpaceProjectile(item.proj, dt);
      tmpV.set(step.pos[0], step.pos[1], step.pos[2]);
      item.slot.grp.position.copy(tmpV);
      item.slot.grp.scale.setScalar(scale);
      item.slot.grp.lookAt(zeroV);
      if (step.justImpacted) {
        item.slot.grp.visible = false;
        item.slot.busy = false;
        activeSpaceProjs.splice(i, 1);
        stats.spaceImpacts += 1;
        const isComet = item.proj.kind === 'comet';
        screenFlash(isComet ? 'rgba(56,189,248,0.38)' : 'rgba(255,120,30,0.42)');
        sfx?.play?.(isComet ? 'flood' : 'fire');
        sim?.disaster?.(item.proj.lat, item.proj.lon);
        w.scaleDepth?.addCrater?.(item.proj.kind, item.proj.lat, item.proj.lon);
        toast(isComet ? 'Comet impact registered' : 'Asteroid impact registered', 2000);
      }
    }
  });

  // ---- Street & Person Verbs ----
  function currentStreetCoords() {
    if (streets?.area) return {lat: streets.area.lat, lon: streets.area.lon, placeId: streets.place};
    const cp = viewer?.camera?.positionCartographic;
    if (cp && C) return {lat: C.Math.toDegrees(cp.latitude), lon: C.Math.toDegrees(cp.longitude), placeId: sim?.nearestPlace?.(C.Math.toDegrees(cp.latitude), C.Math.toDegrees(cp.longitude)) ?? 0};
    return {lat: 40.633, lon: -74.026, placeId: 0};
  }

  function executeStreetVerb(verbId, tapX = null, tapY = null) {
    const meta = streetVerbMeta(verbId);
    if (!meta) return false;
    const loc = currentStreetCoords();
    const cx = Number.isFinite(tapX) ? tapX : innerWidth * 0.5;
    const cy = Number.isFinite(tapY) ? tapY : innerHeight * 0.45;
    stats.streetVerbs += 1;
    sfx?.play?.(meta.sfx);
    w.scaleDepth?.noteStreetVerb?.(verbId);

    if (verbId === 'panic') {
      streets?.setShelter?.(false);
      fx?.panicStreet?.(loc.lat, loc.lon, loc.placeId);
      fx?.spawn?.('quake', loc.lat, loc.lon);
      fx?.shake?.(0.5);
      toast('Evacuation underway — residents dispersing', 2000);
      return true;
    }
    if (verbId === 'calm') {
      const nextShelter = !streets?.sheltered;
      streets?.setShelter?.(nextShelter);
      fx?.calmStreet?.();
      if (nextShelter) fx?.spawnQuarantine?.(loc.lat, loc.lon);
      screenFlash(nextShelter ? 'rgba(245,158,11,0.22)' : 'rgba(96,210,255,0.22)');
      toast(nextShelter ? 'Shelter-in-place active — crowds moving indoors' : 'Shelter lifted — streets reopening', 2200);
      return true;
    }

    const onScreen = streets?.active ? (streets.onScreen?.() || []) : [];
    pickStreetTarget(onScreen, tapX, tapY, {selectedId: streets?.selected ?? -1, followId: micro?.person ?? -1});

    if (verbId === 'smite') {
      screenFlash('rgba(186,230,253,0.48)');
      fx?.spawnLightning?.(loc.lat, loc.lon);
      fx?.panicStreet?.(loc.lat, loc.lon, loc.placeId);
      fx?.shake?.(0.8);
      sim?.disaster?.(loc.lat, loc.lon);
      micro?.applyAction?.('smite');
    } else if (verbId === 'bless') {
      streets?.setShelter?.(false);
      screenFlash('rgba(120,245,200,0.26)');
      fx?.spawn?.('aid', loc.lat, loc.lon);
      fx?.calmStreet?.();
      sim?.aid?.(loc.lat, loc.lon);
      micro?.applyAction?.('bless');
    } else if (verbId === 'infect') {
      screenFlash('rgba(244,63,94,0.28)');
      fx?.spawn?.('outbreak', loc.lat, loc.lon);
      sim?.castOutbreak?.(loc.lat, loc.lon);
      micro?.applyAction?.('infect');
    }
    return true;
  }

  // Body casts go through the planet cast lifecycle (plague.js castAt): a refused cast (campaign points) gets
  // the refusal toast and no success effects; an accepted one starts the clock and refreshes the HUD.
  function bodyCast(power, lat, lon, run) {
    const placeId = run?.();
    if (!(placeId >= 1)) { toast('Not enough points for that power yet.'); return false; }
    if (plague?.acceptCast) plague.acceptCast(power, lat, lon, placeId);
    else plague?.start?.();
    return true;
  }

  // ---- Cell & Virus Interactive Fight ----
  function handleCellTap(x, y) {
    if (!cellTapAllowed({microActive: !!micro?.active, layerId: w.depthLayer?.() || null, microL: micro?.state?.L ?? 0, matterId: micro?.matter || 'human'})) return;
    stats.cellShots += 1;
    const isAb = cellFight.mode === 'antibodies';
    const virions = micro.virionsOnScreen?.() || [];
    let hitCount = 0;
    if (isAb) {
      const hits = findCellTargets(x, y, virions, 68);
      hitCount = hits.length || (virions.length ? 1 : 0);
    } else {
      const d = Math.hypot(x - innerWidth * 0.5, y - innerHeight * 0.5);
      hitCount = d < Math.min(innerWidth, innerHeight) * 0.45 ? 1 : 0;
    }
    const res = scoreCellShot(cellFight, hitCount, performance.now());
    sfx?.play?.(isAb ? 'shoot' : 'outbreak');
    if (res.points > 0) {
      stats.cellHits += hitCount;
      screenFlash(isAb ? 'rgba(56,220,190,0.2)' : 'rgba(244,63,94,0.22)');
      w.scaleDepth?.noteCellHit?.(cellFight.mode, hitCount);
      micro?.applyAction?.(isAb ? 'antibodies' : 'surge');
      if (res.triggerWorldEffect) {
        const loc = currentStreetCoords();
        if (isAb) sim?.aid?.(loc.lat, loc.lon);
        else sim?.castOutbreak?.(loc.lat, loc.lon);
      }
    }
    paintCellScore();
  }

  function paintCellScore() {
    scoreEl.hidden = true;
  }

  const spaceCanvas = document.getElementById('space');
  let downX = 0, downY = 0;
  spaceCanvas?.addEventListener('pointerdown', e => { downX = e.clientX; downY = e.clientY; }, true);
  spaceCanvas?.addEventListener('click', e => {
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 10) return;
    const layerId = w.depthLayer?.() || null;
    if (layerId === 'quantum' || (!layerId && micro?.active && micro.state.L < -7.25)) {
      const hit = micro.pickDeep?.(e.clientX, e.clientY);
      if (hit?.entry) {
        sfx?.play?.('click');
        w.discover?.inspect?.(hit.entry, deepBandForL(micro.state.L));
      } else {
        w.discover?.clearInspect?.();
      }
      return;
    }
    if (layerId === 'cellular' || (!layerId && micro?.active && micro.state.L < -1.0)) {
      handleCellTap(e.clientX, e.clientY);
    }
  });

  const earthEl = document.getElementById('earth');
  earthEl?.addEventListener('click', e => {
    if (!armedStreetVerb || mode !== 'street') return;
    const v = armedStreetVerb;
    armedStreetVerb = null;
    executeStreetVerb(v, e.clientX, e.clientY);
    paintPressed();
  });

  plague.onCast?.((power, lat, lon, placeId, meta) => {
    // A Body dock cast counts for missions but never fires or spends an armed Globe verb.
    if (!activeGlobeVerb || meta?.source === 'body') return;
    const v = activeGlobeVerb;
    activeGlobeVerb = null;
    paintPressed();
    stats.globeVerbs += 1;
    sfx?.play?.(v.sfx);
    if (v.id === 'tsunami') {
      fx?.spawn?.('tsunami', lat, lon);
      w.scaleDepth?.addCrater?.('tsunami', lat, lon);
      fx?.shake?.(0.75);
    } else if (v.id === 'volcano') {
      fx?.spawn?.('volcano', lat, lon);
      w.scaleDepth?.addCrater?.('volcano', lat, lon);
      fx?.shake?.(0.95);
    } else if (v.id === 'vaccine') {
      sim?.aid?.(lat + 0.6, lon + 0.6);
      fx?.spawn?.('aid', lat, lon);
    } else if (v.id === 'quarantine') {
      streets?.setShelter?.(true);
      fx?.spawnQuarantine?.(lat, lon);
      toast('Quarantine ring established — local streets sheltering', 2200);
    }
  });

  // ---- Contextual Bar Rendering (dirty-checked, zero idle DOM writes) ----
  const btns = new Map();
  function paintPressed() {
    for (const [id, btn] of btns) {
      const on = (mode === 'globe' && activeGlobeVerb?.id === id && !!plague.armed)
        || (mode === 'street' && armedStreetVerb === id)
        || (mode === 'micro' && cellFight.mode === id);
      btn.setAttribute('aria-pressed', String(on));
    }
  }

  function onVerbClick(verb) {
    sfx?.play?.('click');
    if (mode === 'globe') {
      if (activeGlobeVerb?.id === verb.id) { activeGlobeVerb = null; plague.arm(null); }
      else { activeGlobeVerb = verb; plague.arm(verb.basePower); toast(`${verb.name}: tap any place on Earth`, 2400); }
      paintPressed();
      return;
    }
    if (mode === 'street') {
      if (verb.id === 'panic' || verb.id === 'calm' || streets?.selected >= 0 || micro?.following || micro?.active) {
        armedStreetVerb = null;
        executeStreetVerb(verb.id);
      } else if (armedStreetVerb === verb.id) {
        armedStreetVerb = null;
        executeStreetVerb(verb.id);
      } else {
        armedStreetVerb = verb.id;
        toast(`${verb.name}: tap a resident, or tap again for nearest`, 2400);
      }
      paintPressed();
      return;
    }
    if (mode === 'body') {
      const loc = currentStreetCoords();
      // Rust keeps a deceased host Dead: then only the city-wide effect happened (health 2 = Dead). Read the simulated
      // result (micro.state.health from the Rust snapshot), not micro.host.health, which applyAction overwrites with the request.
      const hostAlive = () => !!micro?.host && (micro.state?.health ?? micro.host.health) !== 2;
      if (verb.id === 'bless') {
        if (!bodyCast('aid', loc.lat, loc.lon, () => sim?.aid?.(loc.lat, loc.lon))) return;
        screenFlash('rgba(120,245,200,0.26)');
        sfx?.play?.('bless');
        micro?.applyAction?.('bless');
        toast(hostAlive() ? 'Host healed — cellular immunity restored' : 'Aid sent to this neighbourhood — city-wide, not this one resident', 2400);
      } else if (verb.id === 'infect') {
        if (!bodyCast('outbreak', loc.lat, loc.lon, () => sim?.castOutbreak?.(loc.lat, loc.lon))) return;
        screenFlash('rgba(244,63,94,0.28)');
        sfx?.play?.('outbreak');
        micro?.applyAction?.('infect');
        toast(hostAlive() ? 'Pathogen introduced to host' : 'Outbreak seeded in this neighbourhood — city-wide, not this one resident', 2400);
      } else if (verb.id === 'fever') {
        screenFlash('rgba(245,158,11,0.24)');
        sfx?.play?.('quake');
        micro?.applyAction?.('fever');
        // Fever advances the host's immune simulation one step; the faster antibodies are a Cell-view effect.
        toast('Fever spike — the host\'s immune response steps forward. Dive to Cell to watch the antibodies.', 2600);
      } else if (verb.id === 'antiviral') {
        if (!bodyCast('aid', loc.lat, loc.lon, () => sim?.aid?.(loc.lat, loc.lon))) return;
        screenFlash('rgba(52,211,153,0.28)');
        sfx?.play?.('aid');
        micro?.applyAction?.('antiviral');
        toast('Systemic antiviral treatment administered', 2200);
      }
      return;
    }
    if (mode === 'micro') {
      if (verb.id === 'fever') {
        screenFlash('rgba(245,158,11,0.24)');
        sfx?.play?.('quake');
        micro?.applyAction?.('fever');
        toast('Thermal fever response — antibody speed boosted', 2200);
        return;
      }
      if (verb.id === 'antiviral') {
        screenFlash('rgba(52,211,153,0.28)');
        sfx?.play?.('aid');
        micro?.applyAction?.('antiviral');
        const loc = currentStreetCoords();
        sim?.aid?.(loc.lat, loc.lon);
        toast('Antiviral wave sweeping cell membrane & host city', 2200);
        return;
      }
      cellFight.mode = verb.id;
      micro?.applyAction?.(verb.id === 'antibodies' ? 'antibodies' : 'surge');
      toast(verb.id === 'antibodies' ? 'Homing antibodies deployed — tap virions to intercept' : 'Pathogen surge armed — tap the cell membrane', 2200);
      paintPressed();
      paintCellScore();
      return;
    }
    if (mode === 'space') {
      if (verb.id === 'solar_flare') triggerSolarFlare();
      else flingFromSpace(verb.id);
      return;
    }
    if (mode === 'galaxy' || mode === 'cosmic' || mode === 'molecular' || mode === 'atomic' || mode === 'nucleus' || mode === 'proton' || mode === 'planck') {
      triggerDeepOrCosmicVerb(verb.id, verb);
    }
  }

  function triggerDeepOrCosmicVerb(verbId, verbMeta = null) {
    const causal = causalEffectFor(verbId);
    sfx?.play?.(verbMeta?.sfx || (causal?.simEffect?.includes('disaster') ? 'smite' : 'shoot'));
    micro?.applyAction?.(verbId);
    if (causal?.microAction) micro?.applyAction?.(causal.microAction);
    const loc = currentStreetCoords();
    if (causal?.simEffect === 'aid') {
      sim?.aid?.(loc.lat, loc.lon);
    } else if (causal?.simEffect === 'outbreak') {
      sim?.castOutbreak?.(loc.lat, loc.lon);
    } else if (causal?.simEffect === 'disaster') {
      sim?.disaster?.(loc.lat, loc.lon);
    } else if (causal?.simEffect === 'disaster_global') {
      const p1 = pickImpactLatLon(spaceShotIndex++), p2 = pickImpactLatLon(spaceShotIndex++);
      sim?.disaster?.(p1.lat, p1.lon);
      sim?.disaster?.(p2.lat, p2.lon);
      w.scaleDepth?.addCrater?.('asteroid', p1.lat, p1.lon);
    } else if (causal?.simEffect === 'aid_global') {
      const p1 = pickImpactLatLon(spaceShotIndex++), p2 = pickImpactLatLon(spaceShotIndex++);
      sim?.aid?.(p1.lat, p1.lon);
      sim?.aid?.(p2.lat, p2.lon);
    }
    screenFlash(causal?.flash || 'rgba(56,189,248,0.24)');
    toast(causal?.toast || (verbMeta ? `${verbMeta.name}: ${verbMeta.desc}` : verbId), 2600);
    return true;
  }

  const MODE_LABEL = {
    globe: 'Earth', street: 'Street', body: 'Body', micro: 'Cell Fight', space: 'Space',
    galaxy: 'Milky Way', cosmic: 'Cosmic Web',
    molecular: 'Molecular', atomic: 'Atomic', nucleus: 'Nucleus', proton: 'Proton QCD', planck: 'Planck (Theory)',
  };

  const globeBtns = new Map();
  function syncGlobeButtons(verbs, inCampaign) {
    const powersEl = document.getElementById('powers');
    if (!powersEl) return;
    const activeIds = new Set(inCampaign ? [] : verbs.map(v => v.id));
    for (const v of verbs) {
      let btn = globeBtns.get(v.id);
      if (!btn) {
        const icoSpan = el('span', {class: 'ico', 'aria-hidden': 'true'});
        icoSpan.innerHTML = iconHtml(v.id, v.icon);
        btn = el('button', {
          type: 'button',
          class: 'sv-power',
          'data-verb': v.id,
          'aria-pressed': 'false',
          title: v.desc,
          onclick: () => onVerbClick(v),
        }, icoSpan, v.name);
        powersEl.append(btn);
        globeBtns.set(v.id, btn);
      }
      btn.hidden = !activeIds.has(v.id);
    }
    for (const [id, btn] of globeBtns) {
      if (!activeIds.has(id)) btn.hidden = true;
    }
  }

  barEl.addEventListener('scroll', () => {
    const canScroll = barEl.scrollWidth > barEl.clientWidth + 4;
    const atEnd = barEl.scrollLeft + barEl.clientWidth >= barEl.scrollWidth - 4;
    barEl.classList.toggle('fade-right', canScroll && !atEnd);
  }, {passive: true});

  function syncBar() {
    const matterId = micro?.matter || 'human';
    const nextMode = scaleModeFor({
      depthLayer: w.depthLayer?.() || null,
      spaceActive: !!space?.active,
      spaceL: space?.L ?? 12,
      microActive: !!micro?.active,
      microL: micro?.state?.L ?? 0,
      streetsActive: !!streets?.active,
      personFollowing: !!micro?.following,
    });
    const inCampaign = !!w.goals?.side;
    const verbs = verbsForScale(nextMode, {inCampaign, matterId});
    const isGlobe = nextMode === 'globe';
    const key = `${nextMode}|${matterId}|${inCampaign ? 1 : 0}|${verbs.map(v => v.id).join(',')}`;
    if (key === lastBarKey) return;
    lastBarKey = key;
    mode = nextMode;
    armedStreetVerb = null;

    const dockEl = document.getElementById('dock');
    if (isGlobe) {
      syncGlobeButtons(verbs, inCampaign);
      btns.clear();
      for (const [id, btn] of globeBtns) if (!btn.hidden) btns.set(id, btn);
      barEl.hidden = true;
      document.body.classList.remove('sv-open', 'sv-docked');
      if (barEl.parentElement !== document.body) document.body.append(barEl);
      paintPressed();
      paintCellScore();
      return;
    }

    if (!verbs.length) {
      barEl.hidden = true;
      document.body.classList.remove('sv-open', 'sv-docked');
      if (barEl.parentElement !== document.body) document.body.append(barEl);
      return;
    }
    btns.clear();
    tagEl.textContent = MODE_LABEL[mode] || mode;
    const kids = [tagEl];
    for (const v of verbs) {
      const icoSpan = el('span', {class: 'sv-ico', 'aria-hidden': 'true'});
      icoSpan.innerHTML = iconHtml(v.id, v.icon);
      const btn = el('button', {
        type: 'button',
        class: 'sv-btn',
        'data-verb': v.id,
        'aria-pressed': 'false',
        title: v.desc,
        onclick: () => onVerbClick(v),
      }, icoSpan, v.name);
      btns.set(v.id, btn);
      kids.push(btn);
    }
    kids.push(scoreEl);
    barEl.replaceChildren(...kids);
    barEl.hidden = false;
    if (dockEl) {
      if (barEl.parentElement !== dockEl) dockEl.append(barEl);
      document.body.classList.add('sv-docked');
      document.body.classList.remove('sv-open');
    } else {
      if (barEl.parentElement !== document.body) document.body.append(barEl);
      document.body.classList.remove('sv-docked');
      document.body.classList.add('sv-open');
    }
    paintPressed();
    paintCellScore();
  }

  plague.onReset?.(() => {
    activeGlobeVerb = null;
    armedStreetVerb = null;
    cellFight = createCellFight('antibodies');
    paintCellScore();
    paintPressed();
  });

  syncBar();
  setInterval(syncBar, POLL_MS);

  return {
    get mode() { return mode; },
    get cellFight() { return cellFight; },
    get stats() { return {...stats}; },
    flingFromSpace,
    executeStreetVerb,
    handleCellTap,
    triggerVerb: triggerDeepOrCosmicVerb,
    syncBar,
  };
}

if (typeof document !== 'undefined') {
  const wait = setInterval(() => {
    const w = globalThis.worldSim;
    if (!w || !w.plague || !w.sim) return;
    clearInterval(wait);
    w.scaleVerbs = initScaleVerbs(w);
  }, 140);
}
