extends SceneTree
## The close-up street built from mapped roads (street_net.gd): a crossroads 100 m from the person.
var fails := 0
func check(ok: bool, what: String) -> void:
	if not ok: fails += 1; print("FAIL: ", what)

## Where someone is at time t, as crowd.gdshader moves them: up their lane, round, and back beside it.
func _where(p: Vector2, x: Transform3D, cd: Color, t: float) -> Vector2:
	var len := cd.a * 100.0
	if len <= 0.0: return p
	var f := Vector2(-x.basis.z.z, x.basis.z.x).normalized(); var right := Vector2(-x.basis.x.z, x.basis.x.x).normalized()
	var r := StreetNet.WALK_BACK * 0.5; var all := 2.0 * (len + PI * r); var s := fposmod(cd.r + t * cd.g * 2.0 / all, 1.0) * all
	if s < len: return p + f * s
	if s < len + PI * r: return p + f * (len + r * sin((s - len) / r)) + right * r * (1.0 - cos((s - len) / r))
	if s < 2.0 * len + PI * r: return p + f * (2.0 * len + PI * r - s) + right * 2.0 * r
	var a := (s - 2.0 * len - PI * r) / r
	return p - f * r * sin(a) + right * r * (1.0 + cos(a))

func _initialize() -> void:
	Terrain.load_images(); Terrain.use(Terrain.build(48.857, 2.352, 0.0, 0.0))
	var me := Vector2(0.0, 5.99)   # as far from the middle of their own road as in the game (CityLevel.ROAD_C)
	var roads := []
	for ln in [PackedVector2Array([Vector2(-280, 0), Vector2(100, 0), Vector2(280, 0)]), PackedVector2Array([Vector2(100, -280), Vector2(100, 0), Vector2(100, 280)])]:
		roads.append([ln, "minor", [ln]])
	var house := PackedVector2Array([Vector2(-60, 20), Vector2(-40, 20), Vector2(-40, 40), Vector2(-60, 40)])
	var g := {"roads": roads, "buildings": [[[house], 12.0, 0.0]], "water": [], "park": []}
	var out := StreetNet.build(me, [g], 10.0, -1.0, Vector2.ZERO, Rect2(), 7)
	var im: Image = out["near_img"]; var r: Vector4 = out["near_rect"]
	var kerb := func(p: Vector2) -> float:
		var q := (p - Vector2(r.x, r.y)) / r.z * im.get_width()
		return im.get_pixel(int(q.x), int(q.y)).r
	check(kerb.call(Vector2(0, 0)) < -3.0, "the middle of the road is roadway (%.2f)" % kerb.call(Vector2(0, 0)))
	check(absf(kerb.call(me) - (5.99 - StreetNet.OWN_HW)) < 0.8, "the person stands on the pavement of their own road (%.2f m in)" % kerb.call(me))
	var ground := func(x: Transform3D) -> Vector2: return Vector2(-x.origin.z, x.origin.x) * 10.0
	check(out["people_xf"].size() > 5, "people are out (%d)" % out["people_xf"].size())
	var bad := 0; var through := 0
	for i in out["people_xf"].size():
		var x: Transform3D = out["people_xf"][i]; var p: Vector2 = ground.call(x)
		if kerb.call(p) < 0.0: bad += 1
		var f := Vector2(-x.basis.z.z, x.basis.z.x).normalized(); var way: float = out["people_cd"][i].a * 100.0
		if Geometry2D.get_closest_point_to_segment(me, p, p + f * way).distance_to(me) < 0.95: through += 1
	check(bad == 0, "nobody starts in the roadway (%d do)" % bad)
	check(through == 0, "nobody walks through the person in view (%d do)" % through)
	# The person walks on along their pavement, and nobody's way crosses theirs; passers-by go a whole block, not round in circles in view.
	var leg: float = out["leg"]; check(leg > 15.0, "the pavement is clear for a real walk (%.0f m)" % leg)
	var u := Vector2.LEFT; var on_way := 0; var long_ := 0; var near_ := 0   # the road's direction for a person on this side of it (CityLevel.road_c)
	for i in out["people_xf"].size():
		var x: Transform3D = out["people_xf"][i]; var p: Vector2 = ground.call(x); var f := Vector2(-x.basis.z.z, x.basis.z.x).normalized(); var way: float = out["people_cd"][i].a * 100.0
		for k in 13:
			var q := me - u * leg * k / 12.0
			if Geometry2D.get_closest_point_to_segment(q, p, p + f * way).distance_to(q) < 0.85: on_way += 1; break
		if way > 0.0 and absf(p.y) < 12.0 and p.x < 90.0: near_ += 1; long_ += int(way > 60.0)
	check(on_way == 0, "nobody is in the way as they walk (%d are)" % on_way)
	check(near_ > 5 and long_ >= near_ * 0.8, "passers-by on their street go the length of the block (%d of %d)" % [long_, near_])
	# Everyone going about: those on one stretch keep their distance the whole way round, out and back.
	var close := INF
	for t in [0.0, 7.3, 19.1, 42.7]:
		var at := []
		for i in out["people_xf"].size(): at.append(_where(ground.call(out["people_xf"][i]), out["people_xf"][i], out["people_cd"][i], t))
		for i in at.size():
			for j in i:
				if out["people_xf"][i].origin.is_equal_approx(out["people_xf"][j].origin) and out["people_cd"][i].a > 0.0: close = minf(close, at[i].distance_to(at[j]))
	check(close > 0.6, "walkers on one lane never touch (%.2f m)" % close)
	check(out["pxf"].size() > 5, "cars are parked (%d)" % out["pxf"].size())
	var off_road := 0; var overlap := 0
	for i in out["pxf"].size():
		var p: Vector2 = ground.call(out["pxf"][i])
		if kerb.call(p) > 0.0: off_road += 1
		for j in i:
			if p.distance_to(ground.call(out["pxf"][j])) < 1.9: overlap += 1
	check(off_road == 0 and overlap == 0, "parked cars stand on the road, clear of each other (%d off, %d overlap)" % [off_road, overlap])
	check((out["mark_v"] as PackedVector3Array).size() > 100, "lane lines and crossings are painted")
	check(not (out["lamps"] as Array).is_empty(), "lamps stand along the street")
	check((out["kerb_trees"] as PackedVector2Array).size() > 3, "trees stand along the street")
	for q in out["kerb_trees"]: check(kerb.call(q) > 0.0, "a street tree is on the pavement (%.2f)" % kerb.call(q))
	# A short block between two crossings, with a lane mapped along the pavement itself.
	var sb := [[PackedVector2Array([Vector2(-21, 0), Vector2(21, 0)]), "minor"], [PackedVector2Array([Vector2(-21, -90), Vector2(-21, 90)]), "minor"], [PackedVector2Array([Vector2(21, -90), Vector2(21, 90)]), "minor"], [PackedVector2Array([Vector2(-16, 7), Vector2(16, 7)]), "service"]]
	var sg := {"roads": sb.map(func(x): return [x[0], x[1], [x[0]]]), "buildings": [[[house], 12.0, 0.0]], "water": [], "park": []}
	out = StreetNet.build(me, [sg], 10.0, -1.0, Vector2.ZERO, Rect2(), 7); im = out["near_img"]; r = out["near_rect"]
	check(kerb.call(me) > 0.5, "a lane mapped along the pavement leaves the person their pavement (%.2f)" % kerb.call(me))
	check(kerb.call(Vector2.ZERO) < -3.0, "and their own road stays (%.2f)" % kerb.call(Vector2.ZERO))
	var here := 0
	for i in out["people_xf"].size():
		var x: Transform3D = out["people_xf"][i]; var q := _where(ground.call(x), x, out["people_cd"][i], 0.0)
		if absf(q.x) < 14.0 and absf(q.y) < 9.0: here += 1
	check(here > 2, "a short block between crossings has people on it (%d)" % here)
	print("street_net_tests: ", "PASS" if fails == 0 else "%d FAILED" % fails)
	quit(1 if fails else 0)
