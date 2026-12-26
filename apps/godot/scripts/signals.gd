extends RefCounted
## Traffic lights at the crossings near the person, as New York hangs them: a tapered steel pole on two corners across from
## each other with a mast arm out over each street, three-lens heads under the arm seen from both ways, and a walk / don't
## walk box facing each crosswalk. The two corners with street-name posts (corner_signs.gd) carry walk boxes too. One mesh,
## made on a worker thread (loaded by path, no class_name); signal.gdshader lights it by the clock the cars drive by (traffic.gd light(), walk()).

const MOST := 20                         # poles at most
const ARM_Y := 5.55                      # a mast arm's height over the pavement (m)
const HEAD := Vector3(0.36, 1.06, 0.22)  # a head's width, height, depth
const LENS := 0.135                      # a lens's half width on its square
const FLAT := 0; const LAMP := 10; const BOX := 30   # what a face is, in the colour's alpha (x/255): a lamp adds 4 * half + lens, a walk box its half
const Traffic := preload("res://scripts/traffic.gd")

static func half_of(d: Vector2, u: Vector2) -> int: return 0 if absf(d.dot(u)) > 0.707 else 1

## lines: [[points, name, class], ...] as CornerSigns has them; u: the way the focus street runs; signs: the name posts.
## clear(ground point): whether nobody stands or walks there. Returns {} or {"v", "n", "uv", "foot", "col" (the mesh), "posts" (ground points), "heads": [[ground point, way it faces, half], ...]}.
static func build(lines: Array, c: Vector2, unit_m: float, gy: float, kerb: Callable, u: Vector2, signs: PackedVector2Array, americas: bool, clear := func(_g: Vector2) -> bool: return true) -> Dictionary:
	var v := PackedVector3Array(); var n := PackedVector3Array(); var uv := PackedVector2Array(); var col := PackedColorArray(); var foot := PackedVector2Array()
	var posts := PackedVector2Array(); var heads := []
	var dir := func(d: Vector2) -> Vector3: return Vector3(d.y, 0.0, -d.x)
	var quad := func(p: Array, face: Vector3, tint: Color, kind := FLAT) -> void:   # any order round; it is turned to face the right way
		var t := [Vector2(-1, 1), Vector2(1, 1), Vector2(1, -1), Vector2(-1, -1)]
		var o := [0, 1, 2, 0, 2, 3] if (p[2] - p[0]).cross(p[1] - p[0]).dot(face) > 0.0 else [0, 2, 1, 0, 3, 2]
		for i in o: v.append(p[i] / unit_m); n.append(face); uv.append(t[i]); col.append(Color(tint, kind / 255.0))
	var panel := func(at: Vector3, face: Vector3, up: Vector3, hw: float, hh: float, tint: Color, kind := FLAT) -> void:
		var r := (-face).cross(up) * hw; var h := up * hh
		quad.call([at - r + h, at + r + h, at + r - h, at - r - h], face, tint, kind)
	var block := func(at: Vector3, face: Vector3, size: Vector3, tint: Color) -> void:
		var r := (-face).cross(Vector3.UP)
		for s in [1.0, -1.0]:
			panel.call(at + face * s * size.z * 0.5, face * s, Vector3.UP, size.x * 0.5, size.y * 0.5, tint)
			panel.call(at + r * s * size.x * 0.5, r * s, Vector3.UP, size.z * 0.5, size.y * 0.5, tint)
			panel.call(at + Vector3.UP * s * size.y * 0.5, Vector3.UP * s, r, size.z * 0.5, size.x * 0.5, tint)
	var tube := func(a: Vector3, b: Vector3, r0: float, r1: float, sides: int, tint: Color) -> void:
		var y := (b - a).normalized(); var x := y.cross(Vector3.RIGHT if absf(y.x) < 0.9 else Vector3.BACK).normalized(); var z := x.cross(y)
		for i in sides:
			var e := [x * cos(i * TAU / sides) + z * sin(i * TAU / sides), x * cos((i + 1) * TAU / sides) + z * sin((i + 1) * TAU / sides)]
			quad.call([a + e[0] * r0, a + e[1] * r0, b + e[1] * r1, b + e[0] * r1], (e[0] + e[1]).normalized(), tint)
	var steel := Color(0.30, 0.31, 0.31); var black := Color(0.018, 0.018, 0.019)
	var case_ := Color(0.40, 0.235, 0.022) if americas else black   # New York's dark yellow
	var head := func(at: Vector3, face: Vector3, half: int) -> void:
		block.call(at, face, HEAD, case_)
		panel.call(at + face * (HEAD.z * 0.5 + 0.004), face, Vector3.UP, HEAD.x * 0.46, HEAD.y * 0.485, black)
		var r := (-face).cross(Vector3.UP)
		for l in 3:
			var m := at + Vector3.UP * (1 - l) * 0.345 + face * (HEAD.z * 0.5 + 0.010)
			panel.call(m, face, Vector3.UP, LENS, LENS, black, LAMP + 4 * half + l)
			for i in 6:   # the hood: most of a tube, open below, longer at the top
				var e := []
				for k in 2:
					var a := lerpf(-0.30, PI + 0.30, (i + k) / 6.0); var out := r * cos(a) + Vector3.UP * sin(a)
					e.append(m + out * (LENS + 0.012)); e.append(m + out * (LENS + 0.012) + face * lerpf(0.10, 0.25, clampf(sin(a), 0.0, 1.0)))
				quad.call([e[0], e[2], e[3], e[1]], (e[0] + e[2] - m * 2.0).normalized(), black)
	var walk := func(at: Vector3, face: Vector3, half: int) -> void:
		block.call(at, face, Vector3(0.44, 0.46, 0.20), case_)
		panel.call(at + face * 0.106, face, Vector3.UP, 0.195, 0.205, black, BOX + half)
		for s in [Vector3.UP * 0.215, (-face).cross(Vector3.UP) * 0.21, face.cross(Vector3.UP) * 0.21]:   # a shallow brow on three sides
			var up: Vector3 = s.normalized(); block.call(at + s + face * 0.15, face if absf(up.y) > 0.5 else up, Vector3(0.44, 0.012, 0.10) if absf(up.y) > 0.5 else Vector3(0.10, 0.44, 0.012), black)
	var done := func(g: Vector2) -> void:
		while foot.size() < v.size(): foot.append(Vector2(g.y, -g.x) / unit_m)
	for x in CornerSigns.crossings(lines.filter(func(l): return Traffic.WAY.has(l[2])), c):
		var a: Vector2 = x[1]; var b: Vector2 = x[3]
		# The name posts stand on the other two corners (the same choice as CornerSigns.build makes, turned round).
		var way: Vector2 = (a - b).normalized() if hash(Vector2i(x[0])) % 2 == 0 else (a + b).normalized()
		for side in [1.0, -1.0]:
			if posts.size() >= MOST: break
			var g := Vector2.INF
			for k in range(12, 120):
				for j in [0.0, 0.5, -0.5, 1.0, -1.0]:
					var q: Vector2 = x[0] + way * side * k * 0.25 + way.orthogonal() * j; var off: float = kerb.call(q)
					if g == Vector2.INF and off > 0.55 and off < 2.5 and clear.call(q): g = q
				if g != Vector2.INF: break
			if g == Vector2.INF: continue
			var near := false
			for o in posts: near = near or o.distance_to(g) < 5.0
			for o in signs: near = near or o.distance_to(g) < 3.0
			if near: continue
			posts.append(g)
			var base: Vector3 = dir.call(g) + Vector3.UP * gy
			tube.call(base, base + Vector3.UP * 0.42, 0.19, 0.15, 8, steel); tube.call(base + Vector3.UP * 0.42, base + Vector3.UP * 6.3, 0.105, 0.075, 8, steel)
			tube.call(base + Vector3.UP * 6.3, base + Vector3.UP * 6.42, 0.095, 0.02, 8, steel)
			for i in 2:
				var d: Vector2 = [a, b][i];   # the street these lights are for
				d *= 1.0 if (g - x[0]).dot(d) > 0.0 else -1.0
				var over := Vector2(-d.y, d.x); if (x[0] - g).dot(over) < 0.0: over = -over   # out over that street
				var half := half_of(d, u); var o3: Vector3 = dir.call(over); var f3: Vector3 = dir.call(-d); var y := Vector3.UP * (ARM_Y + i * 0.22)
				var reach := clampf(absf((x[0] - g).dot(over)) * 0.85, 2.4, 5.6)
				var tip := base + y + o3 * reach + Vector3.UP * 0.25
				tube.call(base + y, base + y + o3 * reach * 0.5 + Vector3.UP * 0.18, 0.062, 0.05, 6, steel); tube.call(base + y + o3 * reach * 0.5 + Vector3.UP * 0.18, tip, 0.05, 0.036, 6, steel)
				tube.call(base + Vector3.UP * 6.25, base + y + o3 * reach * 0.62 + Vector3.UP * 0.20, 0.012, 0.012, 4, steel)   # the stay
				for f in [1.0, -1.0]:   # back to back: one for those driving at the pole from across the crossing, one for those coming the other way
					head.call(tip - o3 * 0.22 + Vector3.UP * -0.62 + f3 * f * 0.125, f3 * f, half)
					heads.append([g + over * (reach - 0.22), -d * f, half])
				tube.call(tip - o3 * 0.22, tip - o3 * 0.22 - Vector3.UP * 0.10, 0.03, 0.03, 6, black)
				# Low on the pole, facing back over the crosswalk that runs along this street.
				walk.call(base + Vector3.UP * (2.75 + i * 0.52) + f3 * 0.22, f3, half)
			done.call(g)
		for g in signs:
			if g.distance_to(x[0]) > 25.0 or (g - x[0]).normalized().dot(way) > 0.6 or (g - x[0]).normalized().dot(-way) > 0.6: continue
			for i in 2:
				var d: Vector2 = [a, b][i]; d *= 1.0 if (g - x[0]).dot(d) > 0.0 else -1.0
				var f3: Vector3 = dir.call(-d); walk.call(dir.call(g) + Vector3.UP * (gy + 2.18 + i * 0.50) + f3 * 0.15, f3, half_of(d, u))
			done.call(g)
	if posts.is_empty(): return {}
	return {"v": v, "n": n, "uv": uv, "foot": foot, "col": col, "posts": posts, "heads": heads}
