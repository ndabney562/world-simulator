extends SceneTree
## The close-up street built from mapped roads (street_net.gd): a crossroads 100 m from the person.
var fails := 0
func check(ok: bool, what: String) -> void:
	if not ok: fails += 1; print("FAIL: ", what)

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
	print("street_net_tests: ", "PASS" if fails == 0 else "%d FAILED" % fails)
	quit(1 if fails else 0)
