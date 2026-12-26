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
	corner_signs()
	furniture()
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
	var in_it := 0; var things := 0; var still := 0
	var brushed := 0; var at_turn := 0; var shut := 0; var worst := INF; var near_ := 0; var long_ := 0; var own := Vector2.LEFT   # the road's direction for a person on this side of it (CityLevel.road_c)
	for sd in 40:
		var o_: Dictionary = StreetNet.build(me, [g], 10.0, -1.0, Vector2.ZERO, Rect2(), sd)
		var stood := []
		for k in o_["props"]: for t in o_["props"][k]: stood.append(ground.call(t))
		things += stood.size()
		for i in o_["people_xf"].size():
			if o_["people_cd"][i].g > 0.0: continue
			still += 1; var at_: Vector2 = ground.call(o_["people_xf"][i])
			for k in o_["props"]:
				for t in o_["props"][k]:
					if ground.call(t).distance_to(at_) < StreetNet.STAND.get(k, StreetNet.REACH[k]) + 0.75: in_it += 1   # a bicycle counts at its whole length
		# Nothing stands where the person in view walks, out or back, arms and all; nothing bulky where they turn before the camera;
		# and no passer-by's way, up or back, goes through anything.
		var far_: float = o_["leg"]; var turns := [me, me - own * (far_ - 2.6)]
		for k in o_["props"]:
			for t in o_["props"][k]:
				var q: Vector2 = ground.call(t); var d: Vector2 = q - me; var out_by := Vector2(clampf(-d.dot(own), 0.0, far_), clampf(d.dot(own.orthogonal()), 0.0, Stroll.WIDE))
				var gap: float = (me - own * out_by.x + own.orthogonal() * out_by.y).distance_to(q) - StreetNet.REACH[k]; worst = minf(worst, gap); brushed += int(gap < 0.6)
				if k in StreetNet.BULKY: at_turn += int(turns.any(func(z): return z.distance_to(q) < 5.0))
		for i in o_["people_xf"].size():
			var way: float = o_["people_cd"][i].a * 100.0; if way <= 0.0: continue
			var x: Transform3D = o_["people_xf"][i]; var p: Vector2 = ground.call(x); var f := Vector2(-x.basis.z.z, x.basis.z.x).normalized(); var rt := Vector2(-x.basis.x.z, x.basis.x.x).normalized() * StreetNet.WALK_BACK
			if absf(p.y) < 12.0 and p.x < 90.0: near_ += 1; long_ += int(way > 60.0)
			for k in o_["props"]:
				for t in o_["props"][k]:
					var q: Vector2 = ground.call(t)
					if minf(Geometry2D.get_closest_point_to_segment(q, p, p + f * way).distance_to(q), Geometry2D.get_closest_point_to_segment(q, p + rt, p + rt + f * way).distance_to(q)) < StreetNet.REACH[k] + 0.28: shut += 1
	check(still > 40 and things > 40 and in_it == 0, "nobody stands in a bicycle or a bin (%d of %d do, %d things)" % [in_it, still, things])
	check(brushed == 0, "nothing stands in the way of the person in view (%d do, nearest %.2f m)" % [brushed, worst])
	check(at_turn == 0, "nothing bulky stands where they turn round (%d do)" % at_turn)
	check(shut == 0, "nobody walks through a bicycle or a planter (%d do)" % shut)
	check(near_ > 80 and long_ >= near_ * 0.7, "passers-by on their street go the length of the block (%d of %d)" % [long_, near_])
	check(not StreetNet.fits("planter", me - own * 20.0 + own.orthogonal() * 1.81, me, own, own.orthogonal(), 43.0) and StreetNet.fits("planter", me - own * 20.0 + own.orthogonal() * (Stroll.WIDE + 1.0), me, own, own.orthogonal(), 43.0), "the planter walked through before has to go, one further in may stay")
	check(not StreetNet.fits("news", me - own * 42.0 + own.orthogonal() * 3.0, me, own, own.orthogonal(), 43.0), "no box by the far turn")
	check(bad == 0, "nobody starts in the roadway (%d do)" % bad)
	check(through == 0, "nobody walks through the person in view (%d do)" % through)
	# The person walks on along their pavement, and nobody's way crosses theirs; passers-by go a whole block, not round in circles in view.
	var leg: float = out["leg"]; check(leg > 15.0, "the pavement is clear for a real walk (%.0f m)" % leg)
	var u := Vector2.LEFT; var on_way := 0
	for i in out["people_xf"].size():
		var x: Transform3D = out["people_xf"][i]; var p: Vector2 = ground.call(x); var f := Vector2(-x.basis.z.z, x.basis.z.x).normalized(); var way: float = out["people_cd"][i].a * 100.0
		for k in 13:
			var q := me - u * leg * k / 12.0; var q2 := q + u.orthogonal() * 0.9   # the way out, and the way back beside it by the houses
			if Geometry2D.get_closest_point_to_segment(q, p, p + f * way).distance_to(q) < 0.85 or Geometry2D.get_closest_point_to_segment(q2, p, p + f * way).distance_to(q2) < 0.85: on_way += 1; break
	check(on_way == 0, "nobody is in the way as they walk (%d are)" % on_way)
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

## Street-name signs: at real crossings only, on the pavement, each blade along its own street and readable from both sides.
func corner_signs() -> void:
	check(CornerSigns.short("East 7th Street") == "E 7 St" and CornerSigns.short("1st Avenue") == "1 Av" and CornerSigns.short("St Marks Place") == "St Marks Pl" and CornerSigns.short("Avenue A") == "Avenue A", "names as an American sign has them")
	var ew := PackedVector2Array([Vector2(-100, 0), Vector2(100, 0)]); var ns := PackedVector2Array([Vector2(20, -100), Vector2(20, 100)])
	var lines := [[ew, "East 7th Street", "minor"], [ns, "1st Avenue", "primary"], [PackedVector2Array([Vector2(32, -100), Vector2(32, 100)]), "1st Avenue", "primary"], [PackedVector2Array([Vector2(-100, 1), Vector2(100, 1)]), "East 7th Street", "minor"]]
	var x := CornerSigns.crossings(lines, Vector2.ZERO)
	check(x.size() == 1 and x[0][0].distance_to(Vector2(20, 0)) < 13.0, "one crossing, however many lines the streets are drawn with (%d)" % x.size())
	var kerb := func(g: Vector2) -> float: return maxf(0.0, minf(absf(g.y) - 5.0, absf(g.x - 20.0) - 9.0))
	var s := CornerSigns.build(lines.slice(0, 2), Vector2.ZERO, 2.0, -0.8, kerb, true)
	check(s["posts"].size() == 2 and s["names"].size() == 2, "a post on two corners, both names (%s)" % [s["names"]])
	for p in s["posts"]: check(kerb.call(p) > 0.5 and kerb.call(p) < 2.6, "the post stands on the pavement by the kerb (%s)" % p)
	var facing := true; var level := true; var reads := 0
	for i in range(0, s["v"].size(), 3):
		var a: Vector3 = s["v"][i]; var b: Vector3 = s["v"][i + 1]; var c: Vector3 = s["v"][i + 2]; var n: Vector3 = s["n"][i]
		facing = facing and (c - a).cross(b - a).normalized().dot(n) > 0.99
		level = level and minf(a.y, minf(b.y, c.y)) > -0.41 and maxf(a.y, maxf(b.y, c.y)) < 1.5
		var du: Vector2 = s["uv"][i + 1] - s["uv"][i]
		if i % 6 == 0 and du.x > 0.1:   # a lettered face: its text runs to the reader's right
			reads += 1; check((b - a).normalized().dot((-n).cross(Vector3.UP)) > 0.99, "the name is not back to front")
	check(facing and level and reads == 8, "every face shows outward, within a sign's height; 2 posts x 2 blades x 2 sides (%d)" % reads)
	var img: Image = s["img"]; var white := 0
	for y in 64: for px in 576: if img.get_pixel(px, y).r > 0.7: white += 1
	check(white > 1500 and img.get_pixel(20, 12).g > img.get_pixel(20, 12).r + 0.1, "white names on green (%d)" % white)
	check(CornerSigns.build([], Vector2.ZERO, 1.0, 0.0, kerb, true).is_empty(), "nowhere to put one: nothing made")

## Racks, planters and the rest: real models of a sane size, right way out, none on another, in the road or on the way of the person in view.
func furniture() -> void:
	for k in Furniture.KINDS:
		var m := Furniture.mesh(k); var bb := m.get_aabb(); var tris := m.surface_get_array_index_len(0) / 3
		check(bb.position.y > -0.05 and bb.end.y > 0.4 and bb.end.y < 1.9 and bb.size.x < 2.2 and bb.size.z < 1.6 and tris < 9000, "%s: %s, %d triangles" % [k, bb, tris])
	var props := {}
	for k in StreetNet.PROPS: props[k] = [] as Array[Transform3D]
	var ln := PackedVector2Array([Vector2(-90, 0), Vector2(90, 0)]); var trees := PackedVector2Array([Vector2(10, 6), Vector2(20, 6), Vector2(30, 6), Vector2(-20, 6)])
	var up := func(p: Vector2, y: float) -> Vector3: return Vector3(p.y, y, -p.x) / 2.0
	var clear := func(p: Vector2) -> bool: return p.y < 10.0
	StreetNet._furnish(props, [ln, PackedFloat32Array([0.0, 180.0]), 5.0, "minor", []], 1.0, Vector2.ZERO, 2.0, up, func(p: Vector2, _s: float, _m: float) -> bool: return clear.call(p) and absf(p.y - 7.8) > 0.75, clear, trees, 3)
	var spots := PackedVector2Array(); var fine := true
	for k in Furniture.KINDS:
		for t in props[k]:
			var p := Vector2(-t.origin.z, t.origin.x) * 2.0
			fine = fine and p.y > 5.4 and p.y < 9.8 and absf(p.y - 7.8) > 0.7 and absf(t.basis.y.length() - 0.5) < 1e-3 and (k == "board" or t.basis.z.normalized().x > 0.95 or k == "bike")
			if k != "guard":
				for o in spots: fine = fine and o.distance_to(p) > 1.3
				spots.append(p)
	check(fine, "everything stands on the pavement, facing out, clear of the rest")
	check(props["bike"].size() > 2 and props["planter"].size() > 2 and props["guard"].size() > 0 and spots.size() > 14, "a street has plenty of it (%d)" % spots.size())
