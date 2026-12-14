// The followed person (micro scales, ADR 0046), and the residents near the camera, as shaded 3D
// figures in the Cesium view in place of the street's flat icons: head, torso and limbs, walking in
// step with the Rust street sim's movement (the stride follows the distance actually walked),
// hunched when sick, lying grey when dead, in look B's (Arcade) bold colours with a navy drop
// shadow. The nearest few nearby residents are full figures like the followed person; the next ring
// are simple ones (head, body, two legs); further out they stay the street's icon (streets.js picks
// who, by the budgets in micro-rules.js). Each part is one small Cesium primitive whose model
// matrix is set every frame, so nothing is rebuilt while they walk, and figures are pooled: a
// resident walking out of range frees theirs for the next. Drawing only: it never changes the sim.
import {BODY, STRIDE_M, walkPose, figureColours, ARCADE} from './micro-rules.js';

const FULL = [ // name, shape, size, colour
  ['head', 'ell', [0.095, 0.105, 0.12], 'skin'], ['hair', 'ell', [0.1, 0.112, 0.085], 'hair'], ['neck', 'cyl', [0.09, 0.05, 0.05], 'skin'],
  ['torso', 'ell', [0.19, 0.12, 0.3], 'shirt'], ['pelvis', 'ell', [0.17, 0.11, 0.12], 'trousers'],
  ['thighL', 'cyl', [BODY.thigh, 0.075, 0.062], 'trousers'], ['thighR', 'cyl', [BODY.thigh, 0.075, 0.062], 'trousers'],
  ['shinL', 'cyl', [BODY.shin, 0.06, 0.045], 'trousers'], ['shinR', 'cyl', [BODY.shin, 0.06, 0.045], 'trousers'],
  ['footL', 'ell', [0.048, 0.11, 0.04], 'shoe'], ['footR', 'ell', [0.048, 0.11, 0.04], 'shoe'],
  ['upperArmL', 'cyl', [BODY.upperArm, 0.052, 0.045], 'shirt'], ['upperArmR', 'cyl', [BODY.upperArm, 0.052, 0.045], 'shirt'],
  ['forearmL', 'cyl', [BODY.forearm, 0.042, 0.034], 'skin'], ['forearmR', 'cyl', [BODY.forearm, 0.042, 0.034], 'skin'],
  ['handL', 'ell', [0.04, 0.045, 0.05], 'skin'], ['handR', 'ell', [0.04, 0.045, 0.05], 'skin'],
];
// Far enough away that arms and knees are a few pixels: four parts, no arms, straight legs.
const SIMPLE = [
  ['head', 'ell', [0.11, 0.12, 0.13], 'skin'], ['torso', 'ell', [0.21, 0.13, 0.34], 'shirt'],
  ['legL', 'cyl', [BODY.thigh + BODY.shin, 0.08, 0.06], 'trousers'], ['legR', 'cyl', [BODY.thigh + BODY.shin, 0.08, 0.06], 'trousers'],
];
const SHADOW = [0.34, 0.34, 0.01];

export function initPersonFigure({C, viewer, streets}) {
  const scene = viewer.scene;
  const solid = new C.PerInstanceColorAppearance({flat: false, translucent: false, closed: true});
  const shade = new C.PerInstanceColorAppearance({flat: true, translucent: true, closed: true});
  const vf = C.PerInstanceColorAppearance.VERTEX_FORMAT, vfFlat = C.PerInstanceColorAppearance.FLAT_VERTEX_FORMAT;
  const geoms = new Map(); // one geometry description per part shape, shared by every figure
  const geometry = (shape, size, simple, flat) => {
    const key = `${shape}:${size}:${simple}:${flat}`;
    if (!geoms.has(key)) geoms.set(key, shape === 'ell'
      ? new C.EllipsoidGeometry({radii: new C.Cartesian3(...size), vertexFormat: flat ? vfFlat : vf, stackPartitions: simple ? 8 : 16, slicePartitions: simple ? 10 : 20})
      : new C.CylinderGeometry({length: size[0], topRadius: size[2], bottomRadius: size[1], vertexFormat: vf, slices: simple ? 10 : 20}));
    return geoms.get(key);
  };
  const addPart = (id, geom, appearance, colour) => scene.primitives.add(new C.Primitive({
    geometryInstances: new C.GeometryInstance({geometry: geom, id, attributes: {color: C.ColorGeometryInstanceAttribute.fromColor(colour)}}),
    appearance, asynchronous: false, show: false, modelMatrix: C.Matrix4.IDENTITY.clone(),
  }));

  // ---- scratch vectors: reused every frame, so walking figures make no garbage ----
  const pool = []; let pi = 0;
  const v = () => pool[pi] || (pool[pi] = new C.Cartesian3()), next = () => { const r = v(); pi++; return r; };
  const R = new C.Cartesian3(), Fw = new C.Cartesian3(), U = new C.Cartesian3(), O = new C.Cartesian3(), t1 = new C.Cartesian3(), t2 = new C.Cartesian3(), m3 = new C.Matrix3();
  const xA = new C.Cartesian3(), yA = new C.Cartesian3();
  const at = (x, y, z, out) => { // body point -> Earth-fixed
    C.Cartesian3.multiplyByScalar(R, x, out);
    C.Cartesian3.add(out, C.Cartesian3.multiplyByScalar(Fw, y, t1), out);
    C.Cartesian3.add(out, C.Cartesian3.multiplyByScalar(U, z, t1), out);
    return C.Cartesian3.add(out, O, out);
  };
  const dir = (x, y, z, out) => C.Cartesian3.normalize(C.Cartesian3.subtract(at(x, y, z, out), O, out), out); // body direction -> unit vector
  const along = (from, d, len) => C.Cartesian3.add(from, C.Cartesian3.multiplyByScalar(d, len, t2), next());

  // One figure: its primitives and its walking state.
  function makeFigure(kind) {
    const parts = kind === 'full' ? FULL : SIMPLE, simple = kind === 'simple';
    const prims = parts.map(([name, shape, size]) => { const p = addPart(name, geometry(shape, size, simple, false), solid, C.Color.WHITE); p._name = name; return p; });
    if (!simple) { const s = addPart('shadow', geometry('ell', SHADOW, false, true), shade, C.Color.WHITE); s._name = 'shadow'; prims.push(s); }
    const byName = Object.fromEntries(prims.map(p => [p._name, p]));
    const F = {kind, id: -1, health: -1, fleeing: false, foot: new C.Cartesian3(), last: null, fwd: null, phase: 0, speed: 0, shown: false};
    // Places part `name` at `centre` with its local z along `zAxis` (and x as close to R as it can be).
    function place(name, centre, zAxis) {
      C.Cartesian3.cross(zAxis, C.Cartesian3.cross(R, zAxis, t2), xA); // R minus its z part
      if (C.Cartesian3.magnitudeSquared(xA) < 1e-8) C.Cartesian3.clone(Fw, xA);
      C.Cartesian3.normalize(xA, xA); C.Cartesian3.cross(zAxis, xA, yA);
      C.Matrix3.setColumn(m3, 0, xA, m3); C.Matrix3.setColumn(m3, 1, yA, m3); C.Matrix3.setColumn(m3, 2, zAxis, m3);
      C.Matrix4.fromRotationTranslation(m3, centre, byName[name].modelMatrix);
    }
    const limb = (name, from, d, len) => { place(name, along(from, d, len / 2), d); return along(from, d, len); };
    function setColours() {
      const c = figureColours(F.id, F.health, F.fleeing), shoe = F.health === 2 ? 0x6a6c70 : 0x1d1f24;
      for (const p of prims) {
        const key = p._name === 'shadow' ? 'shadow' : parts.find(q => q[0] === p._name)[3];
        const hex = key === 'shoe' ? shoe : key === 'shadow' ? ARCADE.navy : c[key];
        const col = C.Color.fromBytes((hex >> 16) & 255, (hex >> 8) & 255, hex & 255, key === 'shadow' ? 110 : 255);
        p._colour = col; p._coloured = false;
      }
      paint();
    }
    // A new primitive has no attributes until Cesium has built it (its first render), so colours
    // wait here and are applied on the first frame the part is ready (else it would draw white).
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
    // Poses the figure for resident `id` standing at their feet this frame; false when not drawn.
    function draw(id, dt) {
      if (!streets.footOf(id, F.foot)) { show(false); return false; }
      if (id !== F.id) { F.id = id; F.last = null; F.fwd = null; F.phase = 0; F.speed = 0; F.health = -1; }
      const health = streets.healthOf(id), fleeing = streets.lookOf?.(id) === 'fleeing';
      if (health !== F.health || fleeing !== F.fleeing) { F.health = health; F.fleeing = fleeing; setColours(); } else paint();
      C.Ellipsoid.WGS84.geodeticSurfaceNormal(F.foot, U);
      // Heading and stride from the distance actually walked since the last frame.
      let moved = 0;
      if (F.last) {
        const d = C.Cartesian3.subtract(F.foot, F.last, next());
        C.Cartesian3.subtract(d, C.Cartesian3.multiplyByScalar(U, C.Cartesian3.dot(d, U), t1), d);
        moved = C.Cartesian3.magnitude(d);
        if (moved > 2) moved = 0; // a jump (the street reset), not a step
        else if (moved > 1e-3) { C.Cartesian3.normalize(d, d); F.fwd = F.fwd ? C.Cartesian3.normalize(C.Cartesian3.lerp(F.fwd, d, Math.min(1, dt * 6), F.fwd), F.fwd) : C.Cartesian3.clone(d); }
      }
      F.last = C.Cartesian3.clone(F.foot, F.last || new C.Cartesian3());
      if (dt > 0) F.speed += (moved / dt - F.speed) * Math.min(1, dt * 4);
      F.phase = (F.phase + moved / STRIDE_M * 2 * Math.PI) % (2 * Math.PI * 1000);
      if (!F.fwd) { F.fwd = C.Cartesian3.cross(C.Cartesian3.UNIT_Z, U, new C.Cartesian3()); C.Cartesian3.normalize(C.Cartesian3.cross(U, F.fwd, F.fwd), F.fwd); }
      // Body frame; the dead lie on their back along the way they were walking.
      const dead = health === 2;
      C.Cartesian3.clone(F.fwd, Fw); C.Cartesian3.normalize(C.Cartesian3.cross(Fw, U, R), R);
      C.Cartesian3.clone(F.foot, O);
      if (byName.shadow) { place('shadow', along(F.foot, U, 0.02), U); }
      if (dead) { const up = C.Cartesian3.clone(U, next()); C.Cartesian3.negate(up, Fw); C.Cartesian3.clone(F.fwd, U); C.Cartesian3.add(F.foot, C.Cartesian3.multiplyByScalar(up, 0.13, t1), O); C.Cartesian3.add(O, C.Cartesian3.multiplyByScalar(F.fwd, -0.85, t1), O); }
      const P = walkPose(F.phase, F.speed, health), hipZ = BODY.hip - P.bob;
      const spine = dir(0, Math.sin(P.lean), Math.cos(P.lean), next());
      const hip = at(0, 0, hipZ, next());
      if (simple) {
        place('torso', along(hip, spine, 0.3), spine);
        place('head', along(hip, spine, BODY.head - BODY.hip + 0.05), spine);
        for (const [side, sx] of [['L', -1], ['R', 1]]) limb('leg' + side, at(sx * BODY.hipW, 0, hipZ, next()), dir(0, Math.sin(P['leg' + side]), -Math.cos(P['leg' + side]), next()), BODY.thigh + BODY.shin);
        show(true); return true;
      }
      place('pelvis', hip, dir(0, 0, 1, next()));
      place('torso', along(hip, spine, 0.3), spine);
      limb('neck', along(hip, spine, BODY.shoulder - BODY.hip + 0.04), spine, 0.09);
      const headC = along(hip, spine, BODY.head - BODY.hip + 0.06);
      place('head', headC, spine);
      place('hair', C.Cartesian3.add(along(headC, spine, 0.05), C.Cartesian3.multiplyByScalar(Fw, -0.015, t1), next()), spine);
      for (const [side, sx] of [['L', -1], ['R', 1]]) {
        const leg = P['leg' + side], knee = P['knee' + side], arm = P['arm' + side];
        const kneeP = limb('thigh' + side, at(sx * BODY.hipW, 0, hipZ, next()), dir(0, Math.sin(leg), -Math.cos(leg), next()), BODY.thigh);
        const ankle = limb('shin' + side, kneeP, dir(0, Math.sin(leg - knee), -Math.cos(leg - knee), next()), BODY.shin);
        place('foot' + side, C.Cartesian3.add(along(ankle, Fw, 0.06), C.Cartesian3.multiplyByScalar(U, -0.01, t1), next()), dir(0, 0, 1, next()));
        const sh = C.Cartesian3.add(along(hip, spine, BODY.shoulder - BODY.hip - 0.03), C.Cartesian3.multiplyByScalar(R, sx * BODY.shoulderW, t1), next());
        const elbowP = limb('upperArm' + side, sh, dir(sx * 0.12, Math.sin(arm), -Math.cos(arm), next()), BODY.upperArm);
        const fore = dir(sx * 0.06, Math.sin(arm + P.elbow), -Math.cos(arm + P.elbow), next());
        const wrist = limb('forearm' + side, elbowP, fore, BODY.forearm);
        place('hand' + side, along(wrist, dir(0, Math.sin(arm + P.elbow), -Math.cos(arm + P.elbow), next()), 0.05), dir(0, 0, 1, next()));
      }
      show(true); return true;
    }
    return {F, draw, show, prims, uncoloured: () => prims.filter(p => !p._coloured).length};
  }

  // ---- the followed person, and the crowd's pools of figures ----
  const person = makeFigure('full');
  const pools = {full: [], simple: []};            // created on first need, kept for reuse
  const held = new Map();                           // resident id -> crowd figure drawing them
  const stats = {full: [], simple: [], ms: 0};

  // Light the figures from over the viewer's shoulder whatever the time of day (the photoreal tiles are unlit).
  let saved = null;
  function light(on, foot) {
    if (on && !saved) { saved = {light: scene.light}; scene.light = new C.DirectionalLight({direction: new C.Cartesian3(0, 0, -1), intensity: 2.2}); }
    else if (!on && saved) { scene.light = saved.light; saved = null; }
    if (on && scene.light instanceof C.DirectionalLight) { // from above, behind the camera
      const cam = viewer.camera, d = C.Cartesian3.add(C.Cartesian3.multiplyByScalar(cam.directionWC, 0.6, next()), C.Cartesian3.multiplyByScalar(C.Ellipsoid.WGS84.geodeticSurfaceNormal(foot, t2), -0.8, t1), next());
      C.Cartesian3.add(d, C.Cartesian3.multiplyByScalar(cam.rightWC, 0.3, t1), d);
      scene.light.direction = C.Cartesian3.normalize(d, scene.light.direction);
    }
  }

  function crowd(dt) {
    const tiers = streets.tiers ? streets.tiers() : new Map();
    // Free the figures of residents who left their tier, then draw everyone who has one.
    for (const [id, fig] of held) if (tiers.get(id) !== fig.F.kind) { fig.show(false); fig.F.id = -1; held.delete(id); }
    stats.full.length = 0; stats.simple.length = 0;
    for (const [id, kind] of tiers) {
      let fig = held.get(id);
      if (!fig) {
        fig = pools[kind].find(f => f.F.id < 0 && !held.has(f.F.id)) || (pools[kind].push(makeFigure(kind)), pools[kind][pools[kind].length - 1]);
        fig.F.id = -2; held.set(id, fig);
      }
      if (fig.draw(id, dt)) stats[kind].push(id);
    }
    return stats.full.length + stats.simple.length > 0;
  }

  // Called every frame with the followed resident's id (-1 for none) and whether figures show.
  function frame(id, visible, dt) {
    const t0 = performance.now(); pi = 0;
    if (!visible) { // the micro view covers the street: everyone hides
      person.show(false); if (id < 0) { person.F.id = -1; person.F.last = null; }
      for (const [k, fig] of held) { fig.show(false); fig.F.id = -1; held.delete(k); }
      stats.full.length = 0; stats.simple.length = 0; light(false); return;
    }
    let anyone = false;
    if (id >= 0 && person.draw(id, dt)) anyone = true;
    else { person.show(false); if (id < 0) { person.F.id = -1; person.F.last = null; } }
    if (crowd(dt)) anyone = true;
    light(anyone, person.F.shown ? person.F.foot : viewer.camera.positionWC);
    stats.ms = performance.now() - t0;
  }
  return {
    frame, get shown() { return person.F.shown; }, get pose() { return {phase: person.F.phase, speed: person.F.speed, health: person.F.health}; },
    // Who is drawn as which figure this frame, how many figures exist, and what the frame cost (for tests).
    get crowd() { return {full: [...stats.full], simple: [...stats.simple], pooled: {full: pools.full.length, simple: pools.simple.length}, ms: stats.ms,
      uncoloured: [person, ...held.values()].filter(f => f.F.shown).reduce((n, f) => n + f.uncoloured(), 0)}; },
    // Every figure primitive (the street's ground sampling looks through them).
    primitives: () => [person, ...pools.full, ...pools.simple].flatMap(f => f.prims),
  };
}
