// The followed person (micro scales, ADR 0046), and the residents near the camera, as real animated
// 3D rigged PBR humans (Microsoft Rocketbox, MIT license) walking natively in the CesiumJS 3D
// street world in step with the Rust street sim's exact stride (zero foot sliding).
// The nearest ring ('full') uses pooled rigged 3D Rocketbox glTF models with live 82-bone Bip01
// skeletal animation (walk, run/flee, idle, sick hunch, deceased lie-down); the outer mid-distance
// ring ('simple') uses lightweight shaded 3D primitives; distant crowd stays street icons.
// Drawing only: it never changes the sim.
import {BODY, STRIDE_M, walkPose, figureColours, ARCADE} from './micro-rules.js';

const ROCKETBOX = {
  female: [
    './models/pedestrians/female-adult-01.glb',
    './models/pedestrians/female-adult-03.glb',
    './models/pedestrians/business-female-01.glb',
    './models/pedestrians/business-female-03.glb',
  ],
  male: [
    './models/pedestrians/male-adult-01.glb',
    './models/pedestrians/male-adult-03.glb',
    './models/pedestrians/business-male-01.glb',
    './models/pedestrians/business-male-03.glb',
  ],
};
// Calibrated against a 1.75 m reference pole in CesiumJS: rescales Bip01's 0.01 cm->m root 3x3
// while keeping Bip01 pelvis translation (~0.92 m) intact so feet rest on z = 0 at ~1.72-1.78 m.
const ROOT_SCALE = {female: 21.6, male: 21.9};
const ARM_DROP_Y = 0.66; // radians to lower Rocketbox A-pose arms naturally to the sides

// Mid-distance ring (45m-140m): lightweight shaded 3D primitives (head, torso, two legs).
const SIMPLE = {
  male: [
    ['head', 'ell', [0.11, 0.12, 0.13], 'skin'], ['torso', 'ell', [0.23, 0.14, 0.34], 'shirt'],
    ['legL', 'cyl', [BODY.thigh + BODY.shin, 0.08, 0.06], 'trousers'], ['legR', 'cyl', [BODY.thigh + BODY.shin, 0.08, 0.06], 'trousers'],
  ],
  female: [
    ['head', 'ell', [0.105, 0.115, 0.125], 'skin'], ['hairLong', 'ell', [0.125, 0.085, 0.2], 'hair'], ['torso', 'ell', [0.17, 0.12, 0.32], 'shirt'],
    ['skirt', 'cyl', [0.42, 0.16, 0.31], 'shirt'],
    ['legL', 'cyl', [BODY.thigh + BODY.shin, 0.065, 0.05], 'skin'], ['legR', 'cyl', [BODY.thigh + BODY.shin, 0.065, 0.05], 'skin'],
  ],
};
const SHADOW_IN = [0.22, 0.18, 0.008];
const SHADOW_OUT = [0.36, 0.30, 0.006];

export function initPersonFigure({C, viewer, streets}) {
  const scene = viewer.scene;
  const solid = new C.PerInstanceColorAppearance({flat: false, translucent: false, closed: true});
  const shade = new C.PerInstanceColorAppearance({flat: true, translucent: true, closed: true});
  const vf = C.PerInstanceColorAppearance.VERTEX_FORMAT, vfFlat = C.PerInstanceColorAppearance.FLAT_VERTEX_FORMAT;
  const geoms = new Map();
  const geometry = (shape, size, simple, flat) => {
    const key = `${shape}:${size}:${simple}:${flat}`;
    if (!geoms.has(key)) geoms.set(key, shape === 'ell'
      ? new C.EllipsoidGeometry({radii: new C.Cartesian3(...size), vertexFormat: flat ? vfFlat : vf, stackPartitions: simple ? 8 : 14, slicePartitions: simple ? 10 : 18})
      : new C.CylinderGeometry({length: size[0], topRadius: size[2], bottomRadius: size[1], vertexFormat: vf, slices: simple ? 10 : 18}));
    return geoms.get(key);
  };
  const addPart = (id, geom, appearance, colour) => scene.primitives.add(new C.Primitive({
    geometryInstances: new C.GeometryInstance({geometry: geom, id, attributes: {color: C.ColorGeometryInstanceAttribute.fromColor(colour)}}),
    appearance, asynchronous: false, show: false, modelMatrix: C.Matrix4.IDENTITY.clone(),
  }));

  // ---- scratch vectors & matrices: reused every frame so walking crowds make zero garbage ----
  const pool = []; let pi = 0;
  const v = () => pool[pi] || (pool[pi] = new C.Cartesian3()), next = () => { const r = v(); pi++; return r; };
  const R = new C.Cartesian3(), Lft = new C.Cartesian3(), Fw = new C.Cartesian3(), U = new C.Cartesian3(), O = new C.Cartesian3();
  const t1 = new C.Cartesian3(), t2 = new C.Cartesian3(), xA = new C.Cartesian3(), yA = new C.Cartesian3();
  const m3 = new C.Matrix3(), r3 = new C.Matrix3(), rotM4 = new C.Matrix4(), tmpM4 = new C.Matrix4(), tmpM4b = new C.Matrix4();
  const at = (x, y, z, out) => {
    C.Cartesian3.multiplyByScalar(R, x, out);
    C.Cartesian3.add(out, C.Cartesian3.multiplyByScalar(Fw, y, t1), out);
    C.Cartesian3.add(out, C.Cartesian3.multiplyByScalar(U, z, t1), out);
    return C.Cartesian3.add(out, O, out);
  };
  const dir = (x, y, z, out) => C.Cartesian3.normalize(C.Cartesian3.subtract(at(x, y, z, out), O, out), out);
  const along = (from, d, len) => C.Cartesian3.add(from, C.Cartesian3.multiplyByScalar(d, len, t2), next());

  function updateStride(F, dt) {
    C.Ellipsoid.WGS84.geodeticSurfaceNormal(F.foot, U);
    let moved = 0;
    if (F.last) {
      const d = C.Cartesian3.subtract(F.foot, F.last, next());
      C.Cartesian3.subtract(d, C.Cartesian3.multiplyByScalar(U, C.Cartesian3.dot(d, U), t1), d);
      moved = C.Cartesian3.magnitude(d);
      if (moved > 2) moved = 0;
      else if (moved > 1e-3) {
        C.Cartesian3.normalize(d, d);
        F.fwd = F.fwd ? C.Cartesian3.normalize(C.Cartesian3.lerp(F.fwd, d, 1 - Math.exp(-dt * 6), F.fwd), F.fwd) : C.Cartesian3.clone(d);
      }
    }
    F.last = C.Cartesian3.clone(F.foot, F.last || new C.Cartesian3());
    if (dt > 0) {
      const instSpeed = dt > 1e-4 ? Math.min(4.5, moved / dt) : F.speed;
      const rate = moved > 1e-4 ? 5.5 : 2.6;
      F.speed += (instSpeed - F.speed) * (1 - Math.exp(-dt * rate));
      if (F.speed < 0.03) F.speed = 0;
    }
    F.phase = (F.phase + (F.speed * dt / STRIDE_M) * 2 * Math.PI) % (2 * Math.PI * 1000);
    if (!F.fwd) {
      F.fwd = C.Cartesian3.cross(C.Cartesian3.UNIT_Z, U, new C.Cartesian3());
      C.Cartesian3.normalize(C.Cartesian3.cross(U, F.fwd, F.fwd), F.fwd);
    }
  }

  // ---- Rigged 3D PBR Rocketbox Human ('full' tier + followed resident) ----
  function makeRocketboxFigure(sex, variantIdx = 0) {
    const urls = ROCKETBOX[sex];
    const url = urls[Math.abs(variantIdx) % urls.length];
    const shadowOut = addPart('shadowOut', geometry('ell', SHADOW_OUT, false, true), shade, C.Color.fromBytes(10, 14, 24, 24));
    const shadowIn = addPart('shadowIn', geometry('ell', SHADOW_IN, false, true), shade, C.Color.fromBytes(10, 14, 24, 58));
    shadowOut._name = 'shadowOut'; shadowIn._name = 'shadowIn';
    shadowOut._coloured = shadowIn._coloured = true;
    const F = {kind: 'full', sex, variant: Math.abs(variantIdx) % urls.length, id: -1, health: -1, fleeing: false, pathogen: 'virus',
      foot: new C.Cartesian3(), last: null, fwd: null, phase: 0, speed: 0, shown: false, hideShadow: false, ready: false, model: null, bones: null};
    const prims = [shadowOut, shadowIn];

    if (C.Model?.fromGltfAsync) {
      C.Model.fromGltfAsync({url, modelMatrix: C.Matrix4.IDENTITY.clone(), scale: 1.0, show: false, enableShowOutline: false})
        .then(m => {
          F.model = m;
          if (C.ImageBasedLighting) m.imageBasedLighting = new C.ImageBasedLighting({imageBasedLightingFactor: new C.Cartesian2(0.85, 0.55)});
          scene.primitives.add(m);
          prims.push(m);
          const onReady = () => {
            const root = m.getNode('Bip01');
            if (root) {
              const mat = root.matrix.clone();
              const fac = ROOT_SCALE[sex];
              for (const idx of [0, 1, 2, 4, 5, 6, 8, 9, 10]) mat[idx] *= fac;
              root.matrix = mat;
            }
            const grab = name => { const n = m.getNode(name); return n ? {node: n, rest: n.matrix.clone(), out: n.matrix.clone()} : null; };
            F.bones = {
              pelvis: grab('Bip01 Pelvis'),
              spine: grab('Bip01 Spine'),
              spine1: grab('Bip01 Spine1'),
              head: grab('Bip01 Head'),
              lThigh: grab('Bip01 L Thigh'), rThigh: grab('Bip01 R Thigh'),
              lCalf: grab('Bip01 L Calf'), rCalf: grab('Bip01 R Calf'),
              lFoot: grab('Bip01 L Foot'), rFoot: grab('Bip01 R Foot'),
              lArm: grab('Bip01 L UpperArm'), rArm: grab('Bip01 R UpperArm'),
              lFore: grab('Bip01 L Forearm'), rFore: grab('Bip01 R Forearm'),
            };
            F.ready = true;
          };
          if (m.ready) onReady(); else m.readyEvent.addEventListener(onReady);
        })
        .catch(e => console.warn('rocketbox load failed', url, e));
    }

    function setBoneX(b, rad) {
      if (!b) return;
      C.Matrix3.fromRotationX(rad, r3);
      C.Matrix4.fromRotation(r3, rotM4);
      C.Matrix4.multiply(b.rest, rotM4, b.out);
      b.node.matrix = b.out;
    }
    function setBoneZ(b, rad) {
      if (!b) return;
      C.Matrix3.fromRotationZ(rad, r3);
      C.Matrix4.fromRotation(r3, rotM4);
      C.Matrix4.multiply(b.rest, rotM4, b.out);
      b.node.matrix = b.out;
    }
    function setBoneXZ(b, radX, radZ) {
      if (!b) return;
      C.Matrix3.fromRotationX(radX, r3);
      C.Matrix4.fromRotation(r3, rotM4);
      C.Matrix4.multiply(b.rest, rotM4, tmpM4);
      C.Matrix3.fromRotationZ(radZ, r3);
      C.Matrix4.fromRotation(r3, rotM4);
      C.Matrix4.multiply(tmpM4, rotM4, b.out);
      b.node.matrix = b.out;
    }
    function setBoneYZ(b, radY, radZ) {
      if (!b) return;
      C.Matrix3.fromRotationY(radY, r3);
      C.Matrix4.fromRotation(r3, rotM4);
      C.Matrix4.multiply(b.rest, rotM4, tmpM4);
      C.Matrix3.fromRotationZ(radZ, r3);
      C.Matrix4.fromRotation(r3, rotM4);
      C.Matrix4.multiply(tmpM4, rotM4, b.out);
      b.node.matrix = b.out;
    }
    function placeShadow(centre, zAxis) {
      C.Cartesian3.cross(zAxis, C.Cartesian3.cross(R, zAxis, t2), xA);
      if (C.Cartesian3.magnitudeSquared(xA) < 1e-8) C.Cartesian3.clone(Fw, xA);
      C.Cartesian3.normalize(xA, xA); C.Cartesian3.cross(zAxis, xA, yA);
      C.Matrix3.setColumn(m3, 0, xA, m3); C.Matrix3.setColumn(m3, 1, yA, m3); C.Matrix3.setColumn(m3, 2, zAxis, m3);
      C.Matrix4.fromRotationTranslation(m3, centre, shadowOut.modelMatrix);
      C.Matrix4.fromRotationTranslation(m3, centre, shadowIn.modelMatrix);
    }
    function applyStatusTint(health, fleeing, pathogen) {
      if (!F.model) return;
      if (health === 2) {
        F.model.color = C.Color.fromBytes(130, 136, 145, 255);
        F.model.colorBlendMode = C.ColorBlendMode.MIX;
        F.model.colorBlendAmount = 0.65;
      } else if (health === 1) {
        const sc = figureColours(F.id, 1, false, 0, pathogen).shirt;
        F.model.color = C.Color.fromBytes((sc >> 16) & 255, (sc >> 8) & 255, sc & 255, 255);
        F.model.colorBlendMode = C.ColorBlendMode.MIX;
        F.model.colorBlendAmount = 0.30;
      } else if (fleeing) {
        F.model.color = C.Color.fromBytes(255, 165, 65, 255);
        F.model.colorBlendMode = C.ColorBlendMode.MIX;
        F.model.colorBlendAmount = 0.22;
      } else {
        F.model.color = C.Color.WHITE;
        F.model.colorBlendAmount = 0.0;
      }
    }
    function syncShadow() { shadowIn.show = shadowOut.show = F.shown && !F.hideShadow; }
    function show(on) {
      if (F.shown !== on) {
        F.shown = on;
        if (F.model) F.model.show = on;
      }
      syncShadow();
    }
    function draw(id, dt, isFollowed = false) {
      if (!F.ready || !F.model || !streets.footOf(id, F.foot)) { show(false); return false; }
      if (id !== F.id) { F.id = id; F.last = null; F.fwd = null; F.phase = (id * 1.7) % (Math.PI * 2); F.speed = 0; F.health = -1; F._boned = false; }
      const health = streets.healthOf(id), fleeing = streets.lookOf?.(id) === 'fleeing', pathogen = streets.pathogen || 'virus';
      if (health !== F.health || fleeing !== F.fleeing || pathogen !== F.pathogen) {
        F.health = health; F.fleeing = fleeing; F.pathogen = pathogen;
        applyStatusTint(health, fleeing, pathogen);
      }
      updateStride(F, dt);
      const dead = health === 2;
      C.Cartesian3.clone(F.fwd, Fw);
      C.Cartesian3.normalize(C.Cartesian3.cross(Fw, U, R), R);
      C.Cartesian3.negate(R, Lft);
      placeShadow(along(F.foot, U, 0.02), U);

      const P = walkPose(F.phase, F.speed, health);
      const gaitK = dead ? 0 : Math.min(1, F.speed / 1.15);
      const ph = F.phase;
      // Natural biomechanical gait timing: double-peak bob, pelvis counter-twist, soft heel-strike knee bend, ankle push-off
      const natBob = gaitK * 0.032 * (0.5 - 0.5 * Math.cos(ph * 2));
      if (dead) {
        C.Cartesian3.negate(U, xA);
        C.Cartesian3.clone(Lft, yA);
        C.Matrix3.setColumn(m3, 0, xA, m3);
        C.Matrix3.setColumn(m3, 1, yA, m3);
        C.Matrix3.setColumn(m3, 2, Fw, m3);
        C.Cartesian3.add(F.foot, C.Cartesian3.multiplyByScalar(U, 0.14, t1), O);
        C.Cartesian3.add(O, C.Cartesian3.multiplyByScalar(Fw, -0.82, t1), O);
      } else {
        C.Matrix3.setColumn(m3, 0, Fw, m3);
        C.Matrix3.setColumn(m3, 1, Lft, m3);
        C.Matrix3.setColumn(m3, 2, U, m3);
        C.Cartesian3.add(F.foot, C.Cartesian3.multiplyByScalar(U, -natBob, t1), O);
      }
      C.Matrix4.fromRotationTranslation(m3, O, F.model.modelMatrix);

      // Drive lifelike Bip01 skeletal gait (full 60Hz for followed person, 2-frame staggered for background crowd)
      const b = F.bones;
      if (b && (!F._boned || (dt > 0 && (isFollowed || ((animTick + (id & 1)) & 1) === 0)))) {
        F._boned = true;
        const tSec = performance.now() * 0.001;
        const idleBreath = dead ? 0 : (1 - gaitK) * Math.sin(tSec * 1.9 + F.id) * 0.018;
        const sinP = Math.sin(ph), cosP = Math.cos(ph);
        // Smooth asymmetric stride: leg swings slightly further forward than back, knee bends cleanly during swing + softens at heel strike
        const thighL = gaitK * (0.48 * sinP + 0.06 * Math.sin(ph * 2));
        const thighR = gaitK * (-0.48 * sinP - 0.06 * Math.sin(ph * 2));
        const kneeL = gaitK * (0.78 * Math.pow(Math.max(0, -cosP), 1.35) + 0.14 * Math.max(0, sinP));
        const kneeR = gaitK * (0.78 * Math.pow(Math.max(0, cosP), 1.35) + 0.14 * Math.max(0, -sinP));
        const footL = gaitK * (0.24 * Math.max(0, cosP) - 0.28 * Math.max(0, -sinP));
        const footR = gaitK * (0.24 * Math.max(0, -cosP) - 0.28 * Math.max(0, sinP));
        const armSwingL = -0.07 + gaitK * (0.34 * sinP);
        const armSwingR = -0.07 + gaitK * (-0.34 * sinP);
        const elbowL = dead ? 0.05 : -0.08 + gaitK * (0.04 + 0.18 * Math.max(0, -sinP) - 0.10 * Math.max(0, sinP));
        const elbowR = dead ? 0.05 : -0.08 + gaitK * (0.04 + 0.18 * Math.max(0, sinP) - 0.10 * Math.max(0, -sinP));
        const spineTwist = gaitK * 0.04 * sinP;

        setBoneX(b.pelvis, 0);
        setBoneXZ(b.spine, 0, -(dead ? 0 : P.lean * 0.85 + idleBreath));
        setBoneXZ(b.spine1, -spineTwist, -idleBreath * 0.8);
        setBoneX(b.head, spineTwist * 0.5);

        setBoneZ(b.lThigh, thighL);
        setBoneZ(b.rThigh, thighR);
        setBoneZ(b.lCalf, -kneeL);
        setBoneZ(b.rCalf, -kneeR);
        setBoneZ(b.lFoot, footL);
        setBoneZ(b.rFoot, footR);
        setBoneYZ(b.lArm, ARM_DROP_Y, armSwingL);
        setBoneYZ(b.rArm, -ARM_DROP_Y, armSwingR);
        setBoneZ(b.lFore, -elbowL);
        setBoneZ(b.rFore, -elbowR);
      }
      show(true);
      return true;
    }
    return {F, draw, show, syncShadow, prims, uncoloured: () => 0};
  }

  // ---- Lightweight Mid-Distance 3D Primitive Figure ('simple' tier, 45m-140m) ----
  function makeSimpleFigure(sex) {
    const parts = SIMPLE[sex], female = sex === 'female';
    const prims = parts.map(([name, shape, size]) => { const p = addPart(name, geometry(shape, size, true, false), solid, C.Color.WHITE); p._name = name; return p; });
    const byName = Object.fromEntries(prims.map(p => [p._name, p]));
    const F = {kind: 'simple', sex, id: -1, health: -1, fleeing: false, pathogen: 'virus', foot: new C.Cartesian3(), last: null, fwd: null, phase: 0, speed: 0, shown: false};
    function place(name, centre, zAxis) {
      C.Cartesian3.cross(zAxis, C.Cartesian3.cross(R, zAxis, t2), xA);
      if (C.Cartesian3.magnitudeSquared(xA) < 1e-8) C.Cartesian3.clone(Fw, xA);
      C.Cartesian3.normalize(xA, xA); C.Cartesian3.cross(zAxis, xA, yA);
      C.Matrix3.setColumn(m3, 0, xA, m3); C.Matrix3.setColumn(m3, 1, yA, m3); C.Matrix3.setColumn(m3, 2, zAxis, m3);
      C.Matrix4.fromRotationTranslation(m3, centre, byName[name].modelMatrix);
    }
    const limb = (name, from, d, len) => { place(name, along(from, d, len / 2), d); return along(from, d, len); };
    function setColours() {
      const c = figureColours(F.id, F.health, F.fleeing, F.shirt, F.pathogen);
      for (const p of prims) {
        const key = parts.find(q => q[0] === p._name)[3];
        const hex = c[key];
        p._colour = C.Color.fromBytes((hex >> 16) & 255, (hex >> 8) & 255, hex & 255, 255);
        p._coloured = false;
      }
      return paint();
    }
    function paint() {
      let left = 0;
      for (const p of prims) {
        if (p._coloured || !p._colour) continue;
        const a = p.ready ? p.getGeometryInstanceAttributes(p._name) : null;
        if (a) { a.color = C.ColorGeometryInstanceAttribute.toValue(p._colour); p._coloured = true; } else left++;
      }
      return left;
    }
    function show(on) { if (F.shown !== on) { F.shown = on; for (const p of prims) p.show = on; } }
    function draw(id, dt) {
      if (!streets.footOf(id, F.foot)) { show(false); return false; }
      if (id !== F.id) { F.id = id; F.last = null; F.fwd = null; F.phase = 0; F.speed = 0; F.health = -1; }
      const health = streets.healthOf(id), fleeing = streets.lookOf?.(id) === 'fleeing', shirt = streets.shirtOf ? streets.shirtOf(id) : undefined, pathogen = streets.pathogen || 'virus';
      const left = health !== F.health || fleeing !== F.fleeing || shirt !== F.shirt || pathogen !== F.pathogen ? (F.health = health, F.fleeing = fleeing, F.shirt = shirt, F.pathogen = pathogen, setColours()) : paint();
      F.painted = left === 0;
      updateStride(F, dt);
      const dead = health === 2;
      C.Cartesian3.clone(F.fwd, Fw); C.Cartesian3.normalize(C.Cartesian3.cross(Fw, U, R), R);
      C.Cartesian3.clone(F.foot, O);
      if (dead) { const up = C.Cartesian3.clone(U, next()); C.Cartesian3.negate(up, Fw); C.Cartesian3.clone(F.fwd, U); C.Cartesian3.add(F.foot, C.Cartesian3.multiplyByScalar(up, 0.13, t1), O); C.Cartesian3.add(O, C.Cartesian3.multiplyByScalar(F.fwd, -0.85, t1), O); }
      const P = walkPose(F.phase, F.speed, health), hipZ = BODY.hip - P.bob;
      const spine = dir(0, Math.sin(P.lean), Math.cos(P.lean), next());
      const hip = at(0, 0, hipZ, next());
      place('torso', along(hip, spine, 0.3), spine);
      const headS = along(hip, spine, BODY.head - BODY.hip + 0.05);
      place('head', headS, spine);
      if (female) {
        place('hairLong', C.Cartesian3.add(along(headS, spine, -0.07), C.Cartesian3.multiplyByScalar(Fw, -0.05, t1), next()), spine);
        limb('skirt', along(hip, spine, 0.12), dir(0, 0, -1, next()), 0.42);
      }
      for (const [side, sx] of [['L', -1], ['R', 1]]) limb('leg' + side, at(sx * BODY.hipW, 0, hipZ, next()), dir(0, Math.sin(P['leg' + side]), -Math.cos(P['leg' + side]), next()), BODY.thigh + BODY.shin);
      show(F.painted); return F.painted;
    }
    return {F, draw, show, prims, uncoloured: () => prims.filter(p => !p._coloured).length};
  }

  // ---- the followed person (variant-matched Rocketbox) and the crowd pools ----
  const sexOf = id => streets.sexOf?.(id) === 'female' ? 'female' : 'male';
  const variantOf = id => Math.abs(id) % 4;
  let animTick = 0;
  const people = {
    male: [0, 1, 2, 3].map(v => makeRocketboxFigure('male', v)),
    female: [0, 1, 2, 3].map(v => makeRocketboxFigure('female', v)),
  };
  let person = people.male[0];
  const pools = {full: {male: [], female: []}, simple: {male: [], female: []}};
  const held = new Map();
  const stats = {full: [], simple: [], ms: 0};

  // World-locked PBR concrete sidewalk stage beneath the followed human (zero foot sliding, soft Gaussian contact shadow)
  const stageMat = new C.Material({
    fabric: {
      type: 'WorldSimStreetPavement',
      uniforms: {
        albedo: './assets/matter/concrete_macro.webp',
        offset: new C.Cartesian2(0, 0),
        fwd: new C.Cartesian2(1, 0),
        stride: 0.0,
        opacity: 0.0,
      },
      source: `czm_material czm_getMaterial(czm_materialInput materialInput) {
        czm_material m = czm_getDefaultMaterial(materialInput);
        vec2 pLocal = (materialInput.st - vec2(0.5)) * 8.0;
        vec2 worldM = pLocal + offset;
        vec3 texA = texture(albedo, fract(worldM / 2.2)).rgb;
        vec3 texB = texture(albedo, fract(worldM / 5.7 + vec2(0.37, 0.19))).rgb;
        vec3 rawConc = mix(texA, texB, 0.32);
        vec3 conc = mix(vec3(0.34, 0.37, 0.42), rawConc * vec3(0.46, 0.48, 0.53), 0.80);
        vec2 g = abs(fract(worldM / 1.25) - 0.5);
        float joint = smoothstep(0.0, 0.022, min(g.x, g.y));
        conc *= mix(0.84, 1.0, joint);
        float bodyAo = exp(-dot(pLocal / vec2(0.36, 0.36), pLocal / vec2(0.36, 0.36)) * 2.4) * 0.46;
        vec2 side = vec2(-fwd.y, fwd.x);
        vec2 footL = pLocal - fwd * (0.22 * stride) + side * 0.10;
        vec2 footR = pLocal + fwd * (0.22 * stride) - side * 0.10;
        float shoeAo = (exp(-dot(footL, footL) * 28.0) + exp(-dot(footR, footR) * 28.0)) * 0.32;
        float shadow = clamp(bodyAo + shoeAo, 0.0, 0.62);
        float edge = smoothstep(3.8, 0.75, length(pLocal));
        m.diffuse = vec3(0.0);
        m.specular = 0.0;
        m.emission = conc * (1.0 - shadow);
        m.alpha = edge * opacity;
        return m;
      }`,
    },
    translucent: true,
  });
  const streetStage = scene.primitives.add(new C.Primitive({
    geometryInstances: new C.GeometryInstance({
      geometry: C.PlaneGeometry.createGeometry(new C.PlaneGeometry({vertexFormat: C.MaterialAppearance.MaterialSupport.TEXTURED.vertexFormat})),
    }),
    appearance: new C.MaterialAppearance({
      material: stageMat,
      translucent: true,
      closed: false,
      faceForward: false,
      materialSupport: C.MaterialAppearance.MaterialSupport.TEXTURED,
    }),
    asynchronous: false,
    show: false,
    modelMatrix: C.Matrix4.IDENTITY.clone(),
  }));
  const stageAnchor = new C.Cartesian3(), eE = new C.Cartesian3(), eN = new C.Cartesian3(), stagePos = new C.Cartesian3();
  let stageHasAnchor = false;
  function updateStreetStage(activePerson) {
    if (!activePerson || !activePerson.F.shown) {
      streetStage.show = false;
      stageHasAnchor = false;
      return;
    }
    const f = activePerson.F;
    const camDist = C.Cartesian3.distance(viewer.camera.positionWC, f.foot);
    const op = Math.max(0, Math.min(1, (26 - camDist) / 14)) * 0.88;
    if (op <= 0.01) {
      streetStage.show = false;
      f.hideShadow = false;
      activePerson.syncShadow();
      return;
    }
    if (!stageHasAnchor || C.Cartesian3.distanceSquared(f.foot, stageAnchor) > 40000) {
      C.Cartesian3.clone(f.foot, stageAnchor);
      stageHasAnchor = true;
    }
    C.Ellipsoid.WGS84.geodeticSurfaceNormal(f.foot, U);
    C.Cartesian3.cross(C.Cartesian3.UNIT_Z, U, eE);
    if (C.Cartesian3.magnitudeSquared(eE) < 1e-8) C.Cartesian3.clone(C.Cartesian3.UNIT_X, eE);
    C.Cartesian3.normalize(eE, eE);
    C.Cartesian3.cross(U, eE, eN);
    C.Cartesian3.subtract(f.foot, stageAnchor, t1);
    stageMat.uniforms.offset.x = C.Cartesian3.dot(t1, eE);
    stageMat.uniforms.offset.y = C.Cartesian3.dot(t1, eN);
    if (f.fwd) {
      stageMat.uniforms.fwd.x = C.Cartesian3.dot(f.fwd, eE);
      stageMat.uniforms.fwd.y = C.Cartesian3.dot(f.fwd, eN);
    }
    const gaitK = f.health === 2 ? 0 : Math.min(1, f.speed / 1.15);
    stageMat.uniforms.stride = Math.sin(f.phase) * gaitK;
    stageMat.uniforms.opacity = op;
    C.Cartesian3.multiplyByScalar(eE, 8, xA);
    C.Cartesian3.multiplyByScalar(eN, 8, yA);
    C.Matrix3.setColumn(m3, 0, xA, m3);
    C.Matrix3.setColumn(m3, 1, yA, m3);
    C.Matrix3.setColumn(m3, 2, U, m3);
    C.Cartesian3.add(f.foot, C.Cartesian3.multiplyByScalar(U, -0.002, t1), stagePos);
    C.Matrix4.fromRotationTranslation(m3, stagePos, streetStage.modelMatrix);
    streetStage.show = true;
    f.hideShadow = true;
    activePerson.syncShadow();
  }

  // Warm natural key light over the viewer's shoulder so PBR Rocketbox humans look sculptural at any time of day.
  let saved = null;
  function light(on, foot) {
    if (on && !saved) { saved = {light: scene.light}; scene.light = new C.DirectionalLight({direction: new C.Cartesian3(0, 0, -1), color: C.Color.fromCssColorString('#fff5e4'), intensity: 2.15}); }
    else if (!on && saved) { scene.light = saved.light; saved = null; }
    if (on && scene.light instanceof C.DirectionalLight) {
      const cam = viewer.camera, d = C.Cartesian3.add(C.Cartesian3.multiplyByScalar(cam.directionWC, 0.55, next()), C.Cartesian3.multiplyByScalar(C.Ellipsoid.WGS84.geodeticSurfaceNormal(foot, t2), -0.85, t1), next());
      C.Cartesian3.add(d, C.Cartesian3.multiplyByScalar(cam.rightWC, 0.42, t1), d);
      scene.light.direction = C.Cartesian3.normalize(d, scene.light.direction);
    }
  }

  function crowd(dt) {
    const tiers = streets.tiers ? streets.tiers() : new Map();
    for (const [id, fig] of held) if (tiers.get(id) !== fig.F.kind) { fig.show(false); fig.F.id = -1; held.delete(id); }
    stats.full.length = 0; stats.simple.length = 0;
    for (const [id, kind] of tiers) {
      let fig = held.get(id);
      if (!fig) {
        const sex = sexOf(id), pool = pools[kind][sex];
        if (kind === 'full') {
          const wantVar = variantOf(id);
          fig = pool.find(f => f.F.id < 0 && f.F.variant === wantVar)
            || pool.find(f => f.F.id < 0)
            || (pool.push(makeRocketboxFigure(sex, wantVar)), pool[pool.length - 1]);
        } else {
          fig = pool.find(f => f.F.id < 0) || (pool.push(makeSimpleFigure(sex)), pool[pool.length - 1]);
        }
        fig.F.id = -2; held.set(id, fig);
      }
      if (fig.draw(id, dt, false)) stats[kind].push(id);
    }
    return stats.full.length + stats.simple.length > 0;
  }

  function frame(id, visible, dt) {
    const t0 = performance.now(); pi = 0; animTick++;
    const want = id >= 0 ? people[sexOf(id)][variantOf(id)] : person;
    if (want !== person) { person.show(false); person.F.id = -1; person.F.last = null; person = want; }
    if (!visible) {
      person.show(false); if (id < 0) { person.F.id = -1; person.F.last = null; }
      for (const [k, fig] of held) { fig.show(false); fig.F.id = -1; held.delete(k); }
      stats.full.length = 0; stats.simple.length = 0; updateStreetStage(null); light(false); return;
    }
    let anyone = false;
    if (id >= 0 && person.draw(id, dt, true)) anyone = true;
    else { person.show(false); if (id < 0) { person.F.id = -1; person.F.last = null; } }
    if (crowd(dt)) anyone = true;
    updateStreetStage(id >= 0 && person.F.shown ? person : null);
    light(anyone, person.F.shown ? person.F.foot : viewer.camera.positionWC);
    stats.ms = performance.now() - t0;
  }
  return {
    frame, isDrawn: (id, kind) => { const f = held.get(id)?.F; return f?.shown === true && f.kind === kind; }, get shown() { return person.F.shown; }, get pose() { return {phase: person.F.phase, speed: person.F.speed, health: person.F.health}; },
    get sex() { return person.F.sex; },
    sexes: () => Object.fromEntries([...held].filter(([, f]) => f.F.shown).map(([id, f]) => [id, f.F.sex])),
    get crowd() { return {full: [...stats.full], simple: [...stats.simple], ms: stats.ms,
      pooled: {full: pools.full.male.length + pools.full.female.length, simple: pools.simple.male.length + pools.simple.female.length},
      uncoloured: [person, ...held.values()].filter(f => f.F.shown).reduce((n, f) => n + f.uncoloured(), 0)}; },
    primitives: () => [...people.male, ...people.female, ...Object.values(pools.full).flat(), ...Object.values(pools.simple).flat()].flatMap(f => f.prims).concat([streetStage]),
  };
}
