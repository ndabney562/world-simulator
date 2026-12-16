// Per-scale verbs controller (ADR 0049 item 3):
// - Globe/City (Explore): Tsunami, Volcano, Vaccine, Quarantine
// - Streets & Person: Smite, Bless, Infect, Panic, Calm
// - Cell & Virus: Interactive Antibodies / Surge fight with live score & combo
// - Space: 3D Asteroid & Comet fling at Earth that triggers a real Meteor/Comet strike
// Self-starts once app.js publishes globalThis.worldSim.
import {
  scaleModeFor, verbsForScale, pickImpactLatLon, createSpaceProjectile, stepSpaceProjectile,
  createCellFight, findCellTargets, scoreCellShot, pickStreetTarget, streetVerbMeta,
} from './scale-verbs-rules.js';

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

  // ---- Pooled 3D Space Projectiles (zero per-frame allocations) ----
  const spacePool = [];
  const activeSpaceProjs = [];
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

    // Launch from a dramatic offset near the camera toward Earth at (0,0,0).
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
    toast(isComet ? '🌠 Comet incoming toward Earth!' : '☄️ Asteroid flung at Earth!', 2000);
    return true;
  }

  w.onSpaceFrame?.((dt, dist) => {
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
        screenFlash(isComet ? 'rgba(56,189,248,0.6)' : 'rgba(255,120,30,0.65)');
        sfx?.play?.(isComet ? 'flood' : 'fire');
        sim?.disaster?.(item.proj.lat, item.proj.lon);
        w.scaleDepth?.addCrater?.(item.proj.kind, item.proj.lat, item.proj.lon);
        fx?.float?.(isComet ? '🌠 COMET IMPACT! +75' : '☄️ METEOR IMPACT! +75', 'dead', innerWidth * 0.5, innerHeight * 0.42);
        w.missions?.recordAction?.('disaster', 75);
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
      fx?.panicStreet?.(loc.lat, loc.lon, loc.placeId);
      fx?.shake?.(0.5);
      fx?.float?.(meta.label, meta.kind, cx, cy);
      w.missions?.recordAction?.('disaster', meta.points);
      return true;
    }
    if (verbId === 'calm') {
      fx?.calmStreet?.();
      screenFlash('rgba(96,210,255,0.35)');
      fx?.float?.(meta.label, meta.kind, cx, cy);
      w.missions?.recordAction?.('aid', meta.points);
      return true;
    }

    const onScreen = streets?.active ? (streets.onScreen?.() || []) : [];
    const targetId = pickStreetTarget(onScreen, tapX, tapY, {selectedId: streets?.selected ?? -1, followId: micro?.person ?? -1});
    const hitItem = onScreen.find(r => r.id === targetId);
    const fxX = hitItem ? hitItem.x : cx;
    const fxY = hitItem ? hitItem.y - 24 : cy;

    if (verbId === 'smite') {
      screenFlash('rgba(255,245,170,0.8)');
      fx?.spawn?.('fire', loc.lat, loc.lon);
      fx?.panicStreet?.(loc.lat, loc.lon, loc.placeId);
      fx?.shake?.(0.95);
      fx?.float?.(meta.label, meta.kind, fxX, fxY);
      sim?.disaster?.(loc.lat, loc.lon);
      micro?.applyAction?.('smite');
      w.missions?.recordAction?.('disaster', meta.points);
    } else if (verbId === 'bless') {
      screenFlash('rgba(160,255,210,0.45)');
      fx?.spawn?.('aid', loc.lat, loc.lon);
      fx?.calmStreet?.();
      fx?.float?.(meta.label, meta.kind, fxX, fxY);
      sim?.aid?.(loc.lat, loc.lon);
      micro?.applyAction?.('bless');
      w.missions?.recordAction?.('aid', meta.points);
    } else if (verbId === 'infect') {
      screenFlash('rgba(110,235,120,0.45)');
      fx?.spawn?.('outbreak', loc.lat, loc.lon);
      fx?.float?.(meta.label, meta.kind, fxX, fxY);
      sim?.castOutbreak?.(loc.lat, loc.lon);
      micro?.applyAction?.('infect');
      w.missions?.recordAction?.('outbreak', meta.points);
    }
    return true;
  }

  // ---- Cell & Virus Interactive Fight ----
  function handleCellTap(x, y) {
    if (!micro?.active || micro.state.L >= -1.0) return;
    stats.cellShots += 1;
    const isAb = cellFight.mode === 'antibodies';
    const virions = micro.virionsOnScreen?.() || [];
    let hitCount = 0;
    if (isAb) {
      const hits = findCellTargets(x, y, virions, 68);
      hitCount = hits.length || (virions.length ? 1 : 0); // generous phone hit-box when virions are on screen
    } else {
      // Surge mode: tapping anywhere near the focus cell (centre 45% of screen) drives pathogens in.
      const d = Math.hypot(x - innerWidth * 0.5, y - innerHeight * 0.5);
      hitCount = d < Math.min(innerWidth, innerHeight) * 0.45 ? 1 : 0;
    }
    const res = scoreCellShot(cellFight, hitCount, performance.now());
    sfx?.play?.(isAb ? 'shoot' : 'outbreak');
    if (res.points > 0) {
      stats.cellHits += hitCount;
      screenFlash(isAb ? 'rgba(90,240,190,0.28)' : 'rgba(255,90,90,0.28)');
      const comboText = res.combo > 1 ? ` x${res.combo}!` : '';
      fx?.float?.(`${isAb ? '🛡️' : '🦠'} +${res.points}${comboText}`, isAb ? 'aid' : 'infected', x, y - 16);
      w.scaleDepth?.noteCellHit?.(cellFight.mode, hitCount);
      micro?.applyAction?.(isAb ? 'antibodies' : 'surge');
      w.missions?.recordAction?.(isAb ? 'aid' : 'outbreak', res.points);
      if (res.triggerWorldEffect) {
        const loc = currentStreetCoords();
        if (isAb) sim?.aid?.(loc.lat, loc.lon);
        else sim?.castOutbreak?.(loc.lat, loc.lon);
      }
    } else {
      fx?.float?.(isAb ? 'Tap a virion!' : 'Tap the cell!', 'infected', x, y - 16);
    }
    paintCellScore();
  }

  function paintCellScore() {
    if (mode !== 'micro') { scoreEl.hidden = true; return; }
    scoreEl.hidden = false;
    const combo = cellFight.combo > 1 ? ` · ${cellFight.combo}×` : '';
    scoreEl.textContent = `${cellFight.score} pts${combo}`;
  }

  // Listen to taps on #space canvas for Cell fight (and Space tap-to-fling when Earth is clicked)
  const spaceCanvas = document.getElementById('space');
  let downX = 0, downY = 0;
  spaceCanvas?.addEventListener('pointerdown', e => { downX = e.clientX; downY = e.clientY; }, true);
  spaceCanvas?.addEventListener('click', e => {
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 10) return;
    if (micro?.active && micro.state.L < -1.0) {
      handleCellTap(e.clientX, e.clientY);
    }
  });

  // Listen to taps on Cesium canvas when a Street verb is armed
  const earthEl = document.getElementById('earth');
  earthEl?.addEventListener('click', e => {
    if (!armedStreetVerb || mode !== 'street') return;
    const v = armedStreetVerb;
    armedStreetVerb = null;
    executeStreetVerb(v, e.clientX, e.clientY);
    paintPressed();
  });

  // Globe specialty verb hook on plague.onCast
  plague.onCast?.((power, lat, lon, placeId) => {
    if (!activeGlobeVerb) return;
    const v = activeGlobeVerb;
    activeGlobeVerb = null;
    paintPressed();
    stats.globeVerbs += 1;
    sfx?.play?.(v.sfx);
    if (v.id === 'tsunami') {
      fx?.spawn?.('flood', lat, lon);
      w.scaleDepth?.addCrater?.('tsunami', lat, lon);
      fx?.shake?.(0.85);
      fx?.float?.('🌊 TSUNAMI!', 'dead', innerWidth * 0.5, innerHeight * 0.44);
    } else if (v.id === 'volcano') {
      fx?.spawn?.('fire', lat, lon);
      fx?.spawn?.('quake', lat, lon);
      w.scaleDepth?.addCrater?.('volcano', lat, lon);
      fx?.shake?.(1.0);
      fx?.float?.('🌋 ERUPTION!', 'dead', innerWidth * 0.5, innerHeight * 0.44);
    } else if (v.id === 'vaccine') {
      sim?.aid?.(lat + 0.6, lon + 0.6);
      fx?.spawn?.('aid', lat, lon);
      fx?.float?.('💉 VACCINATED!', 'aid', innerWidth * 0.5, innerHeight * 0.44);
    } else if (v.id === 'quarantine') {
      fx?.spawn?.('aid', lat, lon);
      fx?.float?.('🚧 QUARANTINED!', 'aid', innerWidth * 0.5, innerHeight * 0.44);
    }
    w.missions?.recordAction?.(null, 50);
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
      else { activeGlobeVerb = verb; plague.arm(verb.basePower); toast(`${verb.icon} ${verb.name}: tap any place on Earth`, 2400); }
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
        toast(`${verb.icon} ${verb.name}: tap a person (or tap again to strike nearest)`, 2400);
      }
      paintPressed();
      return;
    }
    if (mode === 'micro') {
      cellFight.mode = verb.id;
      toast(verb.id === 'antibodies' ? '🛡️ Tap virions to neutralize them!' : '🦠 Tap the cell to surge pathogens!', 2200);
      paintPressed();
      paintCellScore();
      return;
    }
    if (mode === 'space') {
      flingFromSpace(verb.id);
    }
  }

  const MODE_LABEL = {globe: 'Earth', street: 'Street', micro: 'Cell Fight', space: 'Space'};

  const globeBtns = new Map();
  function syncGlobeButtons(verbs, inCampaign) {
    const powersEl = document.getElementById('powers');
    if (!powersEl) return;
    const activeIds = new Set(inCampaign ? [] : verbs.map(v => v.id));
    for (const v of verbs) {
      let btn = globeBtns.get(v.id);
      if (!btn) {
        btn = el('button', {
          type: 'button',
          class: 'sv-power',
          'data-verb': v.id,
          'aria-pressed': 'false',
          title: v.desc,
          onclick: () => onVerbClick(v),
        }, el('span', {class: 'ico'}, v.icon), v.name);
        powersEl.append(btn);
        globeBtns.set(v.id, btn);
      }
      btn.hidden = !activeIds.has(v.id);
    }
    for (const [id, btn] of globeBtns) {
      if (!activeIds.has(id)) btn.hidden = true;
    }
  }

  function syncBar() {
    const nextMode = scaleModeFor({
      spaceActive: !!space?.active,
      microActive: !!micro?.active,
      microL: micro?.state?.L ?? 0,
      streetsActive: !!streets?.active,
      personFollowing: !!micro?.following,
    });
    const inCampaign = !!w.goals?.side;
    const verbs = verbsForScale(nextMode, {inCampaign});
    const isGlobe = nextMode === 'globe';
    const key = `${nextMode}|${inCampaign ? 1 : 0}|${verbs.map(v => v.id).join(',')}`;
    if (key === lastBarKey) return;
    lastBarKey = key;
    mode = nextMode;
    armedStreetVerb = null;

    const dockEl = document.getElementById('dock');
    if (isGlobe) {
      // Unify Globe specialty verbs right into #powers (never a second stacked bar above #dock).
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
      const btn = el('button', {
        type: 'button',
        class: 'sv-btn',
        'data-verb': v.id,
        'aria-pressed': 'false',
        title: v.desc,
        onclick: () => onVerbClick(v),
      }, el('span', {class: 'sv-ico'}, v.icon), v.name);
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
    syncBar,
  };
}

// Self-start once app.js publishes globalThis.worldSim.
if (typeof document !== 'undefined') {
  const wait = setInterval(() => {
    const w = globalThis.worldSim;
    if (!w || !w.plague || !w.sim) return;
    clearInterval(wait);
    w.scaleVerbs = initScaleVerbs(w);
  }, 140);
}
