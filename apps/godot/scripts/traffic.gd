extends RefCounted
## Moving cars on the real roads. Streets are read as straight blocks between crossings; every crossing works to one shared
## signal, the streets that run with the focus street on one half of it and those across on the other. A car waits behind the
## stop bar at one end of its block, sets off on green, drives over the crossing and on to the next bar, and waits there. Every
## car on a road does so in step, and cars in the same place in the queue look alike, so where one block's car arrives the next
## block's car takes over unseen. Nobody is ever on a crossing while the other street has its green. car.gdshader moves them
## with the same sums as where(); a car's four numbers are packed by _signal below. Loaded by path (no class_name).
const CYCLE := 28.0        # seconds for both streets' turns
const LAG := 0.8           # after the light changes, before the first car moves
const HEADWAY := 1.25      # and between one car and the next
const GAP := 6.4           # metres from car to car in the queue
const GREEN := 10.0       # a street's light: green this long from the start of its half, then amber, then red
const AMBER := 3.0
const WALK := 6.0         # the walking man shows this long, then the hand flashes until CLEAR
const CLEAR := 12.0
const PULL := 2.4          # m/s2 setting off
const BRAKE := 2.8         # m/s2 coming to a stop
const V0 := 8.0            # packed speeds: V0 .. V0 + V1 m/s
const V1 := 10.0
const RUN_OUT := 26.0      # metres a car goes past the end of a block with no bar, having shrunk away
const BAR := 8.1           # from the crossing road's kerb to the middle of the first car: the bars, the stop line, half a car
const APART := 45.0        # crossings nearer than this to the last (the two halves of an avenue) are one
const WAY := ["motorway", "trunk", "primary", "secondary", "tertiary", "minor"]

## Packs a car: its place in the queue, which half of the cycle it goes in, and whether its block's ends have bars.
static func _signal(slot: int, half: int, from_bar: bool, to_bar: bool, v: float, dist: float, paint: float) -> Color:
	return Color((slot + 8 * half + 16 * int(from_bar) + 32 * int(to_bar)) / 256.0, 0.75 + 0.2 * clampf((v - V0) / V1, 0.0, 1.0), paint, dist / 400.0)

## What a street's lamp shows at time t: 0 red, 1 amber, 2 green; and those walking beside it: 0 hand, 1 flashing hand, 2 walk (signal.gdshader has the same sums).
static func light(half: int, t: float) -> int:
	var s := fposmod(t - half * CYCLE * 0.5, CYCLE)
	return 2 if s < GREEN else (1 if s < GREEN + AMBER else 0)
static func walk(half: int, t: float) -> int:
	var s := fposmod(t - half * CYCLE * 0.5, CYCLE)
	return 2 if s < WALK else (1 if s < CLEAR else 0)

static func signalled(cd: Color) -> bool: return cd.g > 0.7

## Metres from its block's start and how much of it shows, at time t.
static func where(cd: Color, t: float) -> Vector2:
	var len := cd.a * 400.0
	if not signalled(cd):
		var u := fposmod(cd.r + t * cd.g * 20.0 / len, 1.0)
		return Vector2(u * len, smoothstep(0.0, 0.05, u) * smoothstep(1.0, 0.95, u))
	var code := roundi(cd.r * 256.0); var slot := code % 8; var half := code / 8 % 2
	var tl := fposmod(t - half * CYCLE * 0.5, CYCLE) - LAG - slot * HEADWAY
	var v := minf(V0 + V1 * (cd.g - 0.75) / 0.2, sqrt(2.0 * len * PULL * BRAKE / (PULL + BRAKE)))
	var ta := v / PULL; var tb := v / BRAKE; var tc := (len - 0.5 * v * (ta + tb)) / v; var left := maxf(ta + tc + tb - tl, 0.0); var x := 0.0
	if tl > 0.0: x = 0.5 * PULL * tl * tl if tl < ta else (0.5 * v * ta + v * (tl - ta) if tl < ta + tc else len - 0.5 * BRAKE * left * left)
	x -= slot * GAP
	var s := 1.0
	if code / 16 % 2 == 0: s *= smoothstep(0.0, 5.0, x)
	if code / 32 % 2 == 0: s *= smoothstep(len - RUN_OUT, len - RUN_OUT - 5.0, x)
	return Vector2(x, s)

## Every moving car within reach of c: {"at": [start, direction] of each, "cd": its numbers}. u is the way the focus street
## runs, mid a point on it and own_hw its half width. skip(a, b) leaves a stretch out.
static func plan(grounds: Array, c: Vector2, reach: float, u: Vector2, mid: Vector2, own_hw: float, seed_: int, skip: Callable) -> Dictionary:
	var rng := RandomNumberGenerator.new(); rng.seed = seed_
	var pts := PackedVector2Array(); var arms := []; var cells := {}
	var node := func(p: Vector2) -> int:   # one number for one place, also where two map tiles meet
		var k := Vector2i((p / 1.5).floor())
		for x in range(-1, 2):
			for y in range(-1, 2):
				for i in cells.get(k + Vector2i(x, y), []): if pts[i].distance_to(p) < 1.2: return i
		pts.append(p); arms.append([]); cells.get_or_add(k, []).append(pts.size() - 1)
		return pts.size() - 1
	for g in grounds:
		for rd in g["roads"]:
			if not WAY.has(rd[1]): continue
			for ln: PackedVector2Array in (rd[2] if rd.size() > 2 else [rd[0]]):
				for i in ln.size() - 1:
					if Geometry2D.get_closest_point_to_segment(c, ln[i], ln[i + 1]).distance_to(c) > reach + 60.0: continue
					var a: int = node.call(ln[i]); var b: int = node.call(ln[i + 1])
					if a == b or arms[a].any(func(o): return o[0] == b): continue
					var d := (pts[b] - pts[a]).normalized(); var hw := StreetNet.half_w(rd[1]); var bars: bool = StreetNet.WALKED.has(rd[1])
					if Geometry2D.get_closest_point_to_segment(mid, pts[a], pts[b]).distance_to(mid) < 2.5: hw = own_hw
					arms[a].append([b, d, hw, bars, rd[1]]); arms[b].append([a, -d, hw, bars, rd[1]])
	# How far before the middle of node n a car going along d waits; 0: no crossing there.
	var bar := func(n: int, d: Vector2) -> float:
		if arms[n].size() < 3: return 0.0
		var far_ := 0.0
		for o in arms[n]:
			var sn := absf(d.cross(o[1]))
			if sn > 0.5: far_ = maxf(far_, o[2] / sn + BAR) if o[3] else far_
		return far_
	var on := func(n: int, d: Vector2) -> Array:   # the arm that carries straight on
		var best := []
		for o in arms[n]: if o[1].dot(d) > (0.985 if best.is_empty() else best[1].dot(d)): best = o
		return best
	var at := []; var cd := PackedColorArray()
	for n in pts.size():
		for arm in arms[n]:
			if not (on.call(n, -arm[1]) as Array).is_empty(): continue   # not the road's first end
			# Along the road, a block at a time: [node, metres of bar, whether the road came from before it].
			var start := n; var came := false; var way := [n]; var o: Array = arm; var guard := 0
			while not o.is_empty() and guard < 800:
				guard += 1
				var q: int = o[0]; var bent := false
				for k in way: bent = bent or Geometry2D.get_closest_point_to_segment(pts[k], pts[start], pts[q]).distance_to(pts[k]) > 0.9
				if bent:   # the block ends where the road stops being straight
					var last: int = way[-1]
					_block(at, cd, pts[start], pts[last], bar.call(start, o[1]) if came else 0.0, 0.0, 0.0, o, c, reach, u, rng, skip)
					start = last; came = false; way = [last]
				way.append(q)
				var next: Array = on.call(q, o[1]); var stop: float = bar.call(q, o[1]) if o[3] else 0.0; var run := pts[start].distance_to(pts[q])
				if next.is_empty() or (stop > 0.0 and run >= APART) or run > 330.0:
					var goes: bool = not next.is_empty() and stop > 0.0
					_block(at, cd, pts[start], pts[q], bar.call(start, o[1]) if came and o[3] else 0.0, stop if goes else 0.0, stop if not goes else 0.0, o, c, reach, u, rng, skip)
					start = q; came = goes; way = [q]
				o = next
	return {"at": at, "cd": cd}

## The cars of one block, one way: a to b, waiting from_bar metres before a and to_bar before b (0: no bar there), or gone trim metres short of b.
static func _block(at: Array, cd: PackedColorArray, a: Vector2, b: Vector2, from_bar: float, to_bar: float, trim: float, road: Array, c: Vector2, reach: float, u: Vector2, rng: RandomNumberGenerator, skip: Callable) -> void:
	var len := a.distance_to(b) - trim
	if len < 25.0 or a.distance_to(c) > reach or at.size() > 5000 or skip.call(a, b): return
	var d := (b - a).normalized(); var near := Geometry2D.get_closest_point_to_segment(c, a, b).distance_to(c); var side := Vector2(-d.y, d.x) * StreetNet.lane(StreetNet.half_w(road[4]))
	if from_bar <= 0.0 and to_bar <= 0.0:   # nothing to wait for: they come and go, spaced out at one pace
		if rng.randf() > (0.9 if near < 130.0 else 0.45): return
		len = minf(len, 395.0); var many := clampi(int(len / 24.0), 1, 4) if near < 130.0 else 1; var first := rng.randf(); var pace := rng.randf_range(7.0, 12.0) / 20.0
		for m in many: at.append([a + side, d]); cd.append(Color(fposmod(first + (m + rng.randf_range(-0.15, 0.15)) / many, 1.0), pace, rng.randf(), len / 400.0))
		return
	var dist := len + from_bar - to_bar + (RUN_OUT if to_bar <= 0.0 else 0.0)
	if dist > 398.0: return
	var slots := clampi(int((dist - 8.0) / GAP), 1, 4 if near < 300.0 else 2)
	# Fast enough that the last of them is waiting at the next bar before the lights come round again.
	var v := 10.0; var time := CYCLE - LAG - (slots - 1) * HEADWAY - 0.4
	while v < V0 + V1 and dist / v + 0.5 * v * (1.0 / PULL + 1.0 / BRAKE) > time: v += 0.5
	# What is in each place of the queue goes by the road and the way along it, so it is the same on every block.
	var ax := d if d.x > 0.0 else -d; var road_ := Vector3i(roundi(ax.angle() * 8.0), roundi((a - c).dot(ax.orthogonal()) / 9.0), int(d.x > 0.0))
	for m in slots:
		var h := hash([road_, m]); if h % 100 >= 78: continue
		at.append([a + side - d * from_bar, d]); cd.append(_signal(m, 0 if absf(d.dot(u)) > 0.707 else 1, from_bar > 0.0, to_bar > 0.0, v, dist, (h / 100) % 1000 / 1000.0))
