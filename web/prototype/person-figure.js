// The followed person (micro scales, ADR 0046) as a shaded 3D figure in the Cesium view, in place
// of the street's flat icon: head, torso and limbs, walking in step with the Rust street sim's
// movement (the stride follows the distance actually walked), hunched when sick, lying grey when
// dead. Each part is one small Cesium primitive whose model matrix is set every frame, so nothing
// is rebuilt while it walks. Drawing only: it reads the street sim, never changes it.
import {BODY, STRIDE_M, walkPose, figureColours} from './micro-rules.js';

const PARTS = [ // name, shape, size, colour
  ['head', 'ell', [0.095, 0.105, 0.12], 'skin'], ['hair', 'ell', [0.1, 0.112, 0.085], 'hair'], ['neck', 'cyl', [0.09, 0.05, 0.05], 'skin'],
  ['torso', 'ell', [0.19, 0.12, 0.3], 'shirt'], ['pelvis', 'ell', [0.17, 0.11, 0.12], 'trousers'],
  ['thighL', 'cyl', [BODY.thigh, 0.075, 0.062], 'trousers'], ['thighR', 'cyl', [BODY.thigh, 0.075, 0.062], 'trousers'],
  ['shinL', 'cyl', [BODY.shin, 0.06, 0.045], 'trousers'], ['shinR', 'cyl', [BODY.shin, 0.06, 0.045], 'trousers'],
  ['footL', 'ell', [0.048, 0.11, 0.04], 'shoe'], ['footR', 'ell', [0.048, 0.11, 0.04], 'shoe'],
  ['upperArmL', 'cyl', [BODY.upperArm, 0.052, 0.045], 'shirt'], ['upperArmR', 'cyl', [BODY.upperArm, 0.052, 0.045], 'shirt'],
  ['forearmL', 'cyl', [BODY.forearm, 0.042, 0.034], 'skin'], ['forearmR', 'cyl', [BODY.forearm, 0.042, 0.034], 'skin'],
  ['handL', 'ell', [0.04, 0.045, 0.05], 'skin'], ['handR', 'ell', [0.04, 0.045, 0.05], 'skin'],
];

export function initPersonFigure({C, viewer, streets}) {
  const scene = viewer.scene;
  const appearance = new C.PerInstanceColorAppearance({flat: false, translucent: false, closed: true});
  const vf = C.PerInstanceColorAppearance.VERTEX_FORMAT;
  const prims = PARTS.map(([name, shape, size]) => {
    const geometry = shape === 'ell'
      ? new C.EllipsoidGeometry({radii: new C.Cartesian3(...size), vertexFormat: vf, stackPartitions: 16, slicePartitions: 20})
      : new C.CylinderGeometry({length: size[0], topRadius: size[2], bottomRadius: size[1], vertexFormat: vf, slices: 20});
    const p = scene.primitives.add(new C.Primitive({
      geometryInstances: new C.GeometryInstance({geometry, id: name, attributes: {color: C.ColorGeometryInstanceAttribute.fromColor(C.Color.WHITE)}}),
      appearance, asynchronous: false, show: false, modelMatrix: C.Matrix4.IDENTITY.clone(),
    }));
    p._name = name; return p;
  });
  const byName = Object.fromEntries(prims.map(p => [p._name, p]));
  const F = {id: -1, health: -1, foot: new C.Cartesian3(), last: null, fwd: null, phase: 0, speed: 0, shown: false, light: null};

  // ---- small vector helpers in the body frame (R right, Fw forward, U up; Earth-fixed) ----
  const v = () => new C.Cartesian3();
  const R = v(), Fw = v(), U = v(), O = v(), t1 = v(), t2 = v(), m3 = new C.Matrix3();
  const at = (x, y, z, out) => { // body point -> Earth-fixed
    C.Cartesian3.multiplyByScalar(R, x, out);
    C.Cartesian3.add(out, C.Cartesian3.multiplyByScalar(Fw, y, t1), out);
    C.Cartesian3.add(out, C.Cartesian3.multiplyByScalar(U, z, t1), out);
    return C.Cartesian3.add(out, O, out);
  };
  const dir = (x, y, z, out) => { // body direction -> Earth-fixed unit vector
    C.Cartesian3.multiplyByScalar(R, x, out);
    C.Cartesian3.add(out, C.Cartesian3.multiplyByScalar(Fw, y, t1), out);
    C.Cartesian3.add(out, C.Cartesian3.multiplyByScalar(U, z, t1), out);
    return C.Cartesian3.normalize(out, out);
  };
  // Places part `name` at `centre` with its local z along `zAxis` (and x as close to R as it can be).
  const xA = v(), yA = v();
  function place(name, centre, zAxis) {
    C.Cartesian3.cross(zAxis, C.Cartesian3.cross(R, zAxis, t2), xA); // R minus its z part
    if (C.Cartesian3.magnitudeSquared(xA) < 1e-8) C.Cartesian3.clone(Fw, xA);
    C.Cartesian3.normalize(xA, xA); C.Cartesian3.cross(zAxis, xA, yA);
    C.Matrix3.setColumn(m3, 0, xA, m3); C.Matrix3.setColumn(m3, 1, yA, m3); C.Matrix3.setColumn(m3, 2, zAxis, m3);
    C.Matrix4.fromRotationTranslation(m3, centre, byName[name].modelMatrix);
  }
  const limb = (name, from, d, len) => { const c = C.Cartesian3.add(from, C.Cartesian3.multiplyByScalar(d, len / 2, t2), v()); place(name, c, d); return C.Cartesian3.add(from, C.Cartesian3.multiplyByScalar(d, len, v()), v()); };

  function setColours(id, health) {
    const c = figureColours(id, health), shoe = health === 2 ? 0x6a6c70 : 0x1d1f24;
    for (const p of prims) {
      const key = PARTS.find(q => q[0] === p._name)[3], hex = key === 'shoe' ? shoe : c[key];
      const col = C.Color.fromBytes((hex >> 16) & 255, (hex >> 8) & 255, hex & 255, 255);
      const set = () => { const a = p.getGeometryInstanceAttributes(p._name); if (a) a.color = C.ColorGeometryInstanceAttribute.toValue(col); };
      if (p.ready) set(); else p.readyPromise ? p.readyPromise.then(set) : setTimeout(set, 0);
      p._colour = col;
    }
  }
  function show(on) {
    if (F.shown === on) return;
    F.shown = on; for (const p of prims) p.show = on;
    // Light the figure from over the viewer's shoulder whatever the time of day (the photoreal tiles are unlit).
    if (on) { F.light = scene.light; scene.light = new C.DirectionalLight({direction: new C.Cartesian3(0, 0, -1), intensity: 2.2}); }
    else if (F.light) { scene.light = F.light; F.light = null; }
  }

  // Called every frame with the followed resident's id (-1 for none) and whether the figure shows.
  function frame(id, visible, dt) {
    if (id < 0 || !visible || !streets.footOf(id, F.foot)) { show(false); if (id < 0) { F.id = -1; F.last = null; } return; }
    if (id !== F.id) { F.id = id; F.last = null; F.fwd = null; F.phase = 0; F.speed = 0; F.health = -1; }
    const health = streets.healthOf(id);
    if (health !== F.health) { F.health = health; setColours(id, health); }
    C.Ellipsoid.WGS84.geodeticSurfaceNormal(F.foot, U);
    // Heading and stride from the distance actually walked since the last frame.
    let moved = 0;
    if (F.last) {
      const d = C.Cartesian3.subtract(F.foot, F.last, v());
      C.Cartesian3.subtract(d, C.Cartesian3.multiplyByScalar(U, C.Cartesian3.dot(d, U), t1), d);
      moved = C.Cartesian3.magnitude(d);
      if (moved > 2) moved = 0; // a jump (the street reset), not a step
      else if (moved > 1e-3) { C.Cartesian3.normalize(d, d); F.fwd = F.fwd ? C.Cartesian3.normalize(C.Cartesian3.lerp(F.fwd, d, Math.min(1, dt * 6), F.fwd), F.fwd) : d; }
    }
    F.last = C.Cartesian3.clone(F.foot, F.last || v());
    if (dt > 0) F.speed += (moved / dt - F.speed) * Math.min(1, dt * 4);
    F.phase = (F.phase + moved / STRIDE_M * 2 * Math.PI) % (2 * Math.PI * 1000);
    if (!F.fwd) { F.fwd = C.Cartesian3.cross(C.Cartesian3.UNIT_Z, U, v()); C.Cartesian3.normalize(C.Cartesian3.cross(U, F.fwd, F.fwd), F.fwd); }
    // Body frame; the dead lie on their back along the way they were walking.
    const dead = health === 2;
    C.Cartesian3.clone(F.fwd, Fw); C.Cartesian3.normalize(C.Cartesian3.cross(Fw, U, R), R);
    C.Cartesian3.clone(F.foot, O);
    if (dead) { const up = C.Cartesian3.clone(U, v()); C.Cartesian3.negate(up, Fw); C.Cartesian3.clone(F.fwd, U); C.Cartesian3.add(F.foot, C.Cartesian3.multiplyByScalar(up, 0.13, t1), O); C.Cartesian3.add(O, C.Cartesian3.multiplyByScalar(F.fwd, -0.85, t1), O); }
    const P = walkPose(F.phase, F.speed, health), hipZ = BODY.hip - P.bob;
    const spine = dir(0, Math.sin(P.lean), Math.cos(P.lean), v());
    const hip = at(0, 0, hipZ, v());
    place('pelvis', hip, dir(0, 0, 1, v()));
    const torsoC = C.Cartesian3.add(hip, C.Cartesian3.multiplyByScalar(spine, 0.3, t2), v()); place('torso', torsoC, spine);
    const neckB = C.Cartesian3.add(hip, C.Cartesian3.multiplyByScalar(spine, BODY.shoulder - BODY.hip + 0.04, t2), v());
    limb('neck', neckB, spine, 0.09);
    const headC = C.Cartesian3.add(hip, C.Cartesian3.multiplyByScalar(spine, BODY.head - BODY.hip + 0.06, t2), v());
    place('head', headC, spine);
    const hairC = C.Cartesian3.add(headC, C.Cartesian3.add(C.Cartesian3.multiplyByScalar(spine, 0.05, v()), C.Cartesian3.multiplyByScalar(Fw, -0.015, t1), v()), v());
    place('hair', hairC, spine);
    for (const [side, sx] of [['L', -1], ['R', 1]]) {
      const leg = P['leg' + side], knee = P['knee' + side], arm = P['arm' + side];
      const hj = at(sx * BODY.hipW, 0, hipZ, v());
      const kneeP = limb('thigh' + side, hj, dir(0, Math.sin(leg), -Math.cos(leg), v()), BODY.thigh);
      const ankle = limb('shin' + side, kneeP, dir(0, Math.sin(leg - knee), -Math.cos(leg - knee), v()), BODY.shin);
      place('foot' + side, C.Cartesian3.add(ankle, C.Cartesian3.add(C.Cartesian3.multiplyByScalar(Fw, 0.06, v()), C.Cartesian3.multiplyByScalar(U, -0.01, t1), v()), v()), dir(0, 0, 1, v()));
      const sh = C.Cartesian3.add(C.Cartesian3.add(hip, C.Cartesian3.multiplyByScalar(spine, BODY.shoulder - BODY.hip - 0.03, t2), v()), C.Cartesian3.multiplyByScalar(R, sx * BODY.shoulderW, t1), v());
      const elbowP = limb('upperArm' + side, sh, dir(sx * 0.12, Math.sin(arm), -Math.cos(arm), v()), BODY.upperArm);
      const wrist = limb('forearm' + side, elbowP, dir(sx * 0.06, Math.sin(arm + P.elbow), -Math.cos(arm + P.elbow), v()), BODY.forearm);
      place('hand' + side, C.Cartesian3.add(wrist, C.Cartesian3.multiplyByScalar(dir(0, Math.sin(arm + P.elbow), -Math.cos(arm + P.elbow), v()), 0.05, t2), v()), dir(0, 0, 1, v()));
    }
    show(true);
    if (scene.light instanceof C.DirectionalLight && F.light) { // from above, behind the camera
      const cam = viewer.camera, d = C.Cartesian3.add(C.Cartesian3.multiplyByScalar(cam.directionWC, 0.6, v()), C.Cartesian3.multiplyByScalar(C.Ellipsoid.WGS84.geodeticSurfaceNormal(F.foot, t2), -0.8, t1), v());
      C.Cartesian3.add(d, C.Cartesian3.multiplyByScalar(cam.rightWC, 0.3, t1), d);
      scene.light.direction = C.Cartesian3.normalize(d, scene.light.direction);
    }
  }
  return {frame, get shown() { return F.shown; }, get pose() { return {phase: F.phase, speed: F.speed, health: F.health}; }};
}
