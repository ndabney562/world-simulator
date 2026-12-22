class_name Stroll
## The person in view, going about on the pavement in recorded motion: they stand a while, turn right round, walk on,
## slow and stop; then the same the other way, back to where they were. Everything is a function of the time t, so
## the round closes exactly and any moment can be asked for. The feet stay where the recording planted them: the
## figure's way along the pavement is the recorded hips' own way, only evened out.
const BLEND := 0.35     # seconds from one clip into the next
const EVEN := 0.45      # seconds the hips' way is evened over, so the view does not sway with every step
var mo: Motion
var parts := []         # one half: [clip, first frame in it, start time, seconds, heading before it, frames a second]
var half := 0.0         # seconds of one half (a stand, a turn, a walk, a stop)
var way := PackedVector3Array()    # the hips over one half, 30 a second, in the frame the half starts in
var even := PackedVector3Array()   # the same, evened out
var leg := Vector3.ZERO            # where a half ends
var idles: Array = []

func _init(m: Motion, clips: Dictionary, cycles := 4, seed_ := 0) -> void:
	mo = m; idles = clips["idle"]
	var walk: String = clips["walk"][seed_ % clips["walk"].size()]; var turn: String = clips["turn"]; var stop: String = clips["stop"]
	var wn := int(Motion.clip(walk)["frames"]); var tn := int(Motion.clip(turn)["frames"]); var sn := int(Motion.clip(stop)["frames"])
	# Where the turn's last steps run into the walk, and the walk into the stop's first: the closest poses.
	var ta := _meet(turn, range(int(tn * 0.55), tn - 2), walk, wn); var sa := _meet(stop, range(1, int(sn * 0.4)), walk, wn)
	var stand := 1.8; var w0: int = ta[1]; var steps := cycles * wn + posmod(int(sa[1]) - w0, wn)
	var hw := _head(walk, 0.0)
	parts = [["", 0.0, 0.0, stand, 0.0]]
	var tl: float = ta[0] / 30.0
	# Facing +Z at the start; the turn leaves them facing the way the walk goes.
	parts.append([turn, 0.0, stand, tl, 0.0])
	parts.append([walk, float(w0), stand + tl, steps / 30.0, 0.0])
	parts.append([stop, float(sa[0]), stand + tl + steps / 30.0, (sn - 1 - int(sa[0])) / 30.0, 0.0])
	half = stand + tl + steps / 30.0 + float(parts[3][3])
	# Each clip is turned so that it goes on the way the one before it was going.
	parts[2][4] = PI - hw; parts[1][4] = PI - _head(turn, ta[0]); parts[3][4] = PI - _head(stop, sa[0])
	_trace()

## The way walk or turn k is heading at frame f: the way the hips go in a walk, else the way they face.
static func _face(k: String, f: float) -> float:
	var c := Motion.clip(k); var i: int = Motion.info()["bones"].find("Bip01 Pelvis"); var n := int(c["frames"])
	var q := Motion._q(int(c["row"]) + clampi(int(f), 0, n - 1), i); var d := q * Vector3.BACK
	return atan2(d.x, d.z)

func _head(k: String, f: float) -> float:
	var c := Motion.clip(k); var n := int(c["frames"])
	if not c["once"]: return atan2(c["way"][0], c["way"][1])
	var a := Motion._off(int(c["row"]) + clampi(int(f) - 10, 0, n - 1)); var b := Motion._off(int(c["row"]) + clampi(int(f) + 10, 0, n - 1)); var d := b - a
	return atan2(d.x, d.z)

func _meet(k: String, fs: Array, walk: String, wn: int) -> Array:
	var best := [fs[0], 0]; var bd := INF; var hw := _head(walk, 0.0)
	for f in fs:
		var a: Array = mo.turns(k, f, -_head(k, f))
		for w in wn:
			var b: Array = mo.turns(walk, w, -hw); var d := 0.0
			for i in range(1, a.size()): d += 1.0 - absf((a[i] as Quaternion).dot(b[i]))
			if d < bd: bd = d; best = [f, w]
	return best

## The hips' place at local time u of a half, before evening: each clip carries on where the last one left them.
func _trace() -> void:
	var n := int(half * 30.0) + 1; way.resize(n); var at := Vector3.ZERO; var last := Vector3.ZERO; var lp := -1
	for i in n:
		var u := i / 30.0; var k := _part(u); var p: Array = parts[k]; var here := Vector3.ZERO
		if k > 0:
			var f: float = p[1] + (u - p[2]) * 30.0; var c := Motion.clip(p[0]); var r := mo._row(p[0], f)
			here = Motion._off(int(r.x)).lerp(Motion._off(int(r.y)), r.z)
			if not c["once"]:
				var g := f / float(c["frames"]); here += Vector3(c["way"][0], 0.0, c["way"][1]) * g
				if int(r.y) < int(r.x): here = Motion._off(int(r.x)) + Vector3(c["way"][0], 0.0, c["way"][1]) * g   # the loop's seam
			here = here.rotated(Vector3.UP, p[4]) * mo.hip; here.y = 0.0
		if k != lp: last = here; lp = k
		at += here - last; last = here; way[i] = at
	leg = way[n - 1]
	even.resize(n); var h := int(EVEN * 30.0)
	for i in n:
		var s := Vector3.ZERO; var cnt := 0
		for j in range(-mini(h, mini(i, n - 1 - i)), mini(h, mini(i, n - 1 - i)) + 1): s += way[i + j]; cnt += 1
		even[i] = s / cnt

func _part(u: float) -> int:
	var k := 0
	while k < parts.size() - 1 and u >= float(parts[k + 1][2]): k += 1
	return k

func _at(a: PackedVector3Array, u: float) -> Vector3:
	var f := clampf(u * 30.0, 0.0, a.size() - 1.0); var i := int(f)
	return a[i].lerp(a[mini(i + 1, a.size() - 1)], f - i)

func _clip_pose(k: int, u: float, which: int) -> Array:
	var p: Array = parts[k]
	if k == 0:
		var id: String = idles[which % idles.size()]
		return mo.turns(id, u * 30.0 + which * 71.0, -_face(id, 0.0))
	return mo.turns(p[0], p[1] + (u - p[2]) * 30.0, p[4])

## At time t: [the pose, facing +Z on the whole; the way it faces; the place along the pavement; how much it walks 0..1].
func at(t: float) -> Array:
	var tot := half * 2.0; var round_ := int(floorf(t / tot)); var u := fposmod(t, tot); var second := u >= half
	if second: u -= half
	var which := round_ * 2 + (1 if second else 0)
	var k := _part(u); var p: Array = parts[k]; var pose := _clip_pose(k, u, which)
	var s := (u - float(p[2])) / BLEND; var sway: Vector3 = pose[0] if k == 0 else Vector3.ZERO   # a stander's hips sway over still feet
	if s < 1.0:   # out of the clip before
		var before: Array
		if k > 0: before = _clip_pose(k - 1, u, which)
		else: before = _spin(_clip_pose(3, half, which), PI)   # the half before this one ended facing the other way
		s = smoothstep(0.0, 1.0, s)
		sway = sway * s if k != 1 else (before[0] as Vector3) * (1.0 - s)
		pose = Motion.mix(before, pose, s)
	var pel: int = Motion.info()["bones"].find("Bip01 Pelvis") + 1
	var d: Vector3 = (pose[pel] as Quaternion) * Vector3.BACK; var face := atan2(d.x, d.z)
	var e := _at(even, u); pose = _spin(pose, -face)
	var off := (_at(way, u) - e + Vector3(sway.x, 0.0, sway.z)).rotated(Vector3.UP, -face); pose[0] = Vector3(off.x, (pose[0] as Vector3).y, off.z)
	var amp := 0.0 if k == 0 else smoothstep(0.0, 0.5, u - float(parts[1][2])) * smoothstep(0.0, 0.7, half - u)
	if second: face += PI; e = leg - e
	return [pose, face, e, amp]

## Looks about as they walk (k_ 1; a stander's clip has looks of its own): every few seconds the head goes to something else along the street, the neck part of the way with it.
func glance(p: Array, t: float, k_: float) -> Array:
	var i := floorf(t / 3.4); var s := smoothstep(0.0, 0.55, t - i * 3.4)
	var a := lerpf(_look(i - 1.0), _look(i), s) * k_; var out := p.duplicate(); var names: Array = Motion.info()["bones"]
	for b in [["Bip01 Neck", 0.4], ["Bip01 Head", 1.0]]:
		var k: int = names.find(b[0]) + 1
		if k > 0: out[k] = Quaternion(Vector3.UP, a * b[1]) * (p[k] as Quaternion)
	return out

static func _look(i: float) -> float:
	var r := fposmod(sin(i * 12.9898 + 4.1) * 43758.5453, 1.0)
	return 0.0 if r < 0.4 else (r - 0.7) * 1.8   # ahead as often as not, else up to 30 degrees to a side

static func _spin(p: Array, a: float) -> Array:
	var q := Quaternion(Vector3.UP, a); var out := [q * (p[0] as Vector3)]
	for i in range(1, p.size()): out.append(q * (p[i] as Quaternion))
	return out
