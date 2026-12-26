class_name Stroll
## The person in view, going about on the pavement in recorded motion: they walk down it, slow, come round in a tight
## curve on short steps, and walk back; then the same at the other end. Everything is a function of the time t, so the
## round closes exactly and any moment can be asked for. There is no recording of walking round a curve, so it is made
## from the walk: the steps shorten, the whole figure comes round about whichever foot is on the ground, that foot
## keeps the way it was put down (the leg turns in the hip over it), and the head and then the chest go first. They come
## round one way only and walk back beside the way they came; the next curve, the same way round, brings them onto it again.
const EVEN := 0.45      # seconds the hips' way is evened over, so the view does not sway with every step
const CURVE := 4.8      # seconds of the curve, with the slowing before it and the picking up after
const SLOW := 0.86      # how fast the steps go in it, of the walk's own pace
const SHORT := 0.34      # how much shorter they get
const WIDE := 1.2       # metres: the way back lies less than this to the right of the way out, whoever walks it: away from the kerb
const LIVELY := 1.4      # how much wider the chest goes about its middle than the recordings have it
const SWING := 1.2       # and the upper arms
const EASY := 0.72       # the forearms and hands go less far, or the elbow folds as in a march
const CLOSE := 0.06      # radians the arms hang nearer the body
const TUCK := 0.07       # and nearer still in the curve, where they hang and swing less
const PIVOT := 0.45       # how much of the turning waits for a foot to be off the ground
const BACK_BY := 1.4   # metres of the curve taken as behind them
const LEGS := ["L", "R"]
var mo: Motion
var clip_ := ""; var spin0 := 0.0  # the walk, and the turn that has it go along -Z
var parts := []         # one half: [clip, first frame in it, start time, seconds]; the first two are the steps out of the last curve, the last the next one
var half := 0.0         # seconds of one half
var late := 0.0         # how long before the straight a round begins
var from_ := Vector3.ZERO          # and where
var way := PackedVector3Array()    # the hips over one half, 30 a second, in the frame the half starts in
var even := PackedVector3Array()   # the same, evened out
var leg := Vector3.ZERO            # where a half ends
var ph := PackedFloat32Array()     # frames into the walk
var hd := PackedFloat32Array()     # how far round they have come
var tight := PackedFloat32Array()  # 0 walking on .. 1 in the curve
var tread := [PackedFloat32Array(), PackedFloat32Array()]   # per foot: how far it is turned from the way the hips have come
var _mean: Array = []; var _chain := [[], []]; var _upper := {}; var _arms := {}; var _wide := {}

func _init(m: Motion, clips: Dictionary, cycles := 4, seed_ := 0) -> void:
	mo = m; clip_ = clips["walk"][seed_ % clips["walk"].size()]
	var c := Motion.clip(clip_); var wn := int(c["frames"]); spin0 = PI - atan2(c["way"][0], c["way"][1])
	var names: Array = Motion.info()["bones"]
	for f in 2:
		for b in ["Pelvis", "Spine", "%s Thigh", "%s Calf", "%s Foot", "%s Toe0"]: _chain[f].append(names.find("Bip01 " + (b % LEGS[f] if "%" in b else b)))   # the thighs hang from the lowest spine bone
	for i in names.size():   # what goes first into the curve, and by how much of the head's lead
		if i in _chain[0] or i in _chain[1]: continue
		_upper[i] = {"Bip01 Spine1": 0.25, "Bip01 Spine2": 0.4, "Bip01 Neck": 0.7}.get(names[i], 0.4 if _is_arm(names[i]) else 1.0)
		if _upper[i] < 0.5: _wide[i] = LIVELY if not _is_arm(names[i]) else (SWING if "Clavicle" in names[i] or "UpperArm" in names[i] else EASY)
		if _is_arm(names[i]) and not "Clavicle" in names[i]: _arms[i] = -1.0 if " L " in names[i] else 1.0   # facing +Z, left is +X
	_mean = mo.turns(clip_, 0.0, spin0)   # the middle of the stride, which shorter steps keep closer to
	for f in range(1, wn): _mean = Motion.mix(_mean, mo.turns(clip_, f, spin0), 1.0 / (f + 1.0))
	# The curve takes the frames it takes; the straight before it fills up whole strides, so that the walk runs on into the next half.
	var cn := int(CURVE * 30.0); var took := 0.0; var k := PackedFloat32Array(); k.resize(cn)
	for i in cn:
		var u := i / float(cn); k[i] = smoothstep(0.0, 0.26, u) * smoothstep(1.0, 0.74, u); took += lerpf(1.0, SLOW, k[i])
	var sn := cycles * wn - int(ceilf(took)) % wn
	var over := ceilf((sn + took) / wn) * wn - sn - took   # under a frame, spread over the curve
	var n := sn + cn + 1; half = (n - 1) / 30.0
	ph.resize(n); tight.resize(n); hd.resize(n); var at_ := 0.0
	for i in n:
		ph[i] = at_; tight[i] = k[i - sn] if i >= sn and i < n - 1 else 0.0
		at_ += 1.0 if i < sn else lerpf(1.0, SLOW, tight[i]) + over / cn
	_trace(sn, cn)
	_even()
	# A round begins as they come out of the curve, half a metre behind the spot they are found on: they never go further back.
	while late < CURVE * 0.4 and _path(-late).z < BACK_BY: late += 1.0 / 30.0
	from_ = _path(-late); var a := maxf(late, 0.6)
	parts = [[clip_, 0.0, 0.0, 0.4], [clip_, 0.0, 0.4, a - 0.4], [clip_, 0.0, a, sn / 30.0 + late - a], [clip_, float(sn), sn / 30.0 + late, CURVE]]

## The evened way at time u from the start of a half's straight, going on into the half before and the half after.
func _path(u: float) -> Vector3:
	if u < 0.0: return leg - _at(even, u + half)
	return _at(even, u) if u <= half else leg - _at(even, u - half)

static func _wider(q: Quaternion, k: float) -> Quaternion:
	if q.w < 0.0: q = -q
	var v := Vector3(q.x, q.y, q.z); var l := v.length()
	return Quaternion(v / l, 2.0 * atan2(l, q.w) * k) if l > 1e-5 else q

static func _is_arm(b: String) -> bool:
	for w in ["Clavicle", "Arm", "arm", "Hand", "Finger"]: if w in b: return true
	return false

## The walk's pose at frame f with its steps shortened by how tight the curve is, going along -Z.
func _stride(f: float, k: float) -> Array: return Motion.mix(mo.turns(clip_, f, spin0), _mean, SHORT * k)

## Where a joint down leg f is from the hips' middle, in pose p.
func _down(p: Array, f: int, joints: int) -> Vector3:
	var v := Vector3.ZERO
	for j in joints:
		var a: int = mo.ids[_chain[f][j]]; var b: int = mo.ids[_chain[f][j + 1]]
		v += (p[_chain[f][j] + 1] as Quaternion) * (mo.up * mo.sk.get_bone_global_rest(b).origin - mo.up * mo.sk.get_bone_global_rest(a).origin)
	return v

## The hips' way over a half, frame by frame, from the foot on the ground: it stays, so they go where it sends them.
func _trace(sn: int, cn: int) -> void:
	var n := ph.size(); way.resize(n); way[0] = Vector3.ZERO; var toes := []
	var apart := PackedFloat32Array(); var most := 0.01
	for i in n:
		var p := _stride(ph[i], tight[i]); toes.append([_down(p, 0, 5), _down(p, 1, 5)])
		apart.append(absf((toes[i][0] - toes[i][1]).z)); if i >= sn: most = maxf(most, apart[i])
	# The body comes round step by step: over the one foot as the other swings past it, hardly while both are down.
	var sum := 0.0
	for i in n:
		var u := clampf((i - sn) / float(cn), 0.0, 1.0)
		sum += maxf(smootherstep(0.2, 0.8, u) - smootherstep(0.2, 0.8, u - 1.0 / cn), 0.0) * (1.0 - PIVOT * smoothstep(0.15, 1.0, apart[i] / most)); hd[i] = sum
	for i in n: hd[i] *= -PI / sum
	var on := [PackedFloat32Array(), PackedFloat32Array()]
	for i in n:
		var j := mini(i + 1, n - 1); var q := j - 1
		var d: float = ((toes[j][0] - toes[q][0]) - (toes[j][1] - toes[q][1])).z   # they go along -Z: the foot on the ground goes back, +Z
		var w := smoothstep(-0.012, 0.012, d); on[0].append(w); on[1].append(1.0 - w)
	for i in n - 1:
		var step := Vector3.ZERO
		for f in 2: step += (toes[i][f].rotated(Vector3.UP, hd[i]) - toes[i + 1][f].rotated(Vector3.UP, hd[i + 1])) * on[f][i]
		way[i + 1] = way[i] + Vector3(step.x, 0.0, step.z)
	leg = way[n - 1]
	# A foot stands the way the hips face half way through its time on the ground, and swings round to the next.
	for f in 2:
		var mids := []; var from := -1
		for i in n + 1:
			var down: bool = i < n and on[f][i] > 0.5
			if down and from < 0: from = i
			if not down and from >= 0:
				mids.append([from, i - 1, hd[(from + i - 1) / 2]]); from = -1
		var a := PackedFloat32Array(); a.resize(n); var g := 0
		for i in n:
			while g < mids.size() - 1 and i > mids[g][1]: g += 1
			var h: float = mids[g][2]
			if i < mids[g][0] and g > 0: h = lerpf(mids[g - 1][2], h, smoothstep(mids[g - 1][1], mids[g][0], i))
			a[i] = clampf(h - hd[i], -0.6, 0.6)
		tread[f] = a

static func smootherstep(a: float, b: float, x: float) -> float:
	var t := clampf((x - a) / (b - a), 0.0, 1.0); return t * t * t * (t * (t * 6.0 - 15.0) + 10.0)

## The hips' way evened out; past the ends of a half it goes on into the halves before and after, which are the same way about.
func _even() -> void:
	var n := way.size(); even.resize(n); var h := int(EVEN * 30.0)
	for i in n:
		var s := Vector3.ZERO
		for j in range(i - h, i + h + 1): s += way[j] if j >= 0 and j < n else (leg - way[n - 1 + j] if j < 0 else leg - way[j - n + 1])
		even[i] = s / (2.0 * h + 1.0)

func _at(a: PackedVector3Array, u: float) -> Vector3:
	var f := clampf(u * 30.0, 0.0, a.size() - 1.0); var i := int(f)
	return a[i].lerp(a[mini(i + 1, a.size() - 1)], f - i)

func _num(a: PackedFloat32Array, u: float) -> float:
	var f := clampf(u * 30.0, 0.0, a.size() - 1.0); var i := int(f)
	return lerpf(a[i], a[mini(i + 1, a.size() - 1)], f - i)

## At time t: [the pose, facing +Z on the whole; the way it faces; the place along the pavement; how much it walks 0..1].
func at(t: float) -> Array:
	var u := fposmod(t - late, half * 2.0); var second := u >= half
	if second: u -= half
	var k := _num(tight, u); var h := _num(hd, u); var pose := _stride(_num(ph, u), k)
	for i in _wide:   # chest, shoulders and arms swing about their middle; the head stays level
		pose[i + 1] = (_mean[i + 1] as Quaternion) * _wider((_mean[i + 1] as Quaternion).inverse() * (pose[i + 1] as Quaternion), lerpf(_wide[i], minf(_wide[i], 0.8), k))
	if k > 0.0:
		for f in 2:   # the leg turned about the line from hip to toe, so the foot stays where it is
			var top := _down(pose, f, 2); var toe := _down(pose, f, 5); var q := Quaternion((top - toe).normalized(), _num(tread[f], u))
			for j in range(2, 6): pose[_chain[f][j] + 1] = q * (pose[_chain[f][j] + 1] as Quaternion)
		var lead := clampf(_num(hd, u + 0.45) - h, -0.6, 0.6); var turning := (_num(hd, u + 0.1) - _num(hd, u - 0.1)) / 0.2
		var lean := Quaternion(Vector3.FORWARD, -0.058 * clampf(turning, -2.0, 2.0))   # into the curve
		for i in _upper: pose[i + 1] = Quaternion(Vector3.UP, lead * _upper[i]) * (lean if _upper[i] < 0.5 else Quaternion.IDENTITY) * (pose[i + 1] as Quaternion)
	var pel: int = Motion.info()["bones"].find("Bip01 Pelvis") + 1
	pose = _spin(pose, h); var d: Vector3 = (_mean[pel] as Quaternion) * Vector3.BACK; var face := atan2(d.x, d.z) + h   # the way they are going: the hips swing about it
	var e := _at(even, u); pose = _spin(pose, -face)
	for i in _arms: pose[i + 1] = Quaternion(Vector3.BACK, _arms[i] * (CLOSE + TUCK * k)) * (pose[i + 1] as Quaternion)
	var off := (_at(way, u) - e).rotated(Vector3.UP, -face); pose[0] = Vector3(off.x, (pose[0] as Vector3).y, off.z)
	if second: face += PI; e = leg - e
	return [pose, face, e - from_, 1.0 - 0.4 * k]

## Looks about as they walk (k_ 1; a stander's clip has looks of its own): every few seconds the head goes to something else along the street, the neck part of the way with it.
func glance(p: Array, t: float, k_: float) -> Array:
	var i := floorf(t / 3.4); var s := smoothstep(0.0, 0.55, t - i * 3.4)
	var a := lerpf(_look(i - 1.0), _look(i), s) * k_; var out := p.duplicate(); var names: Array = Motion.info()["bones"]
	# A pose holds each bone's own direction, not one relative to its parent: eyes, jaw, lips and cheeks turn with the head,
	# or the mouth is dragged across the face.
	var neck := names.find("Bip01 Neck"); var head := names.find("Bip01 Head"); var nose := names.find("Bip01 MNose")
	if neck >= 0: out[neck + 1] = Quaternion(Vector3.UP, a * 0.4) * (p[neck + 1] as Quaternion)
	if head >= 0:
		var nod := lerpf(_down_by(i - 1.0), _down_by(i), s) * k_; var q := Quaternion(Vector3.UP, a) * Quaternion(Vector3.RIGHT, nod)
		for j in range(head, maxi(head, nose) + 1): out[j + 1] = q * (p[j + 1] as Quaternion)
		# The eyes are there first, and rest a little further round than the head does.
		var eye := lerpf(_look(i - 1.0), _look(i), smoothstep(0.0, 0.09, t - i * 3.4)) * 1.25 * k_ - a
		for b in ["Bip01 REye", "Bip01 LEye"]:
			var j := names.find(b)
			if j >= 0: out[j + 1] = Quaternion(Vector3.UP, clampf(eye, -0.38, 0.38)) * (out[j + 1] as Quaternion)
	return out

## How far down they look with glance i: now and then at the pavement ahead (facing +Z, a turn about +X is a nod).
static func _down_by(i: float) -> float: return 0.02 + 0.15 * smoothstep(0.55, 0.9, fposmod(sin(i * 39.425 + 1.7) * 24634.6345, 1.0))

static func _look(i: float) -> float:
	var r := fposmod(sin(i * 12.9898 + 4.1) * 43758.5453, 1.0)
	return 0.0 if r < 0.2 else (r - 0.6) * 0.9 + signf(r - 0.6) * 0.18   # ahead now and then, else 10 to 30 degrees to a side

static func _spin(p: Array, a: float) -> Array:
	var q := Quaternion(Vector3.UP, a); var out := [q * (p[0] as Vector3)]
	for i in range(1, p.size()): out.append(q * (p[i] as Quaternion))
	return out
