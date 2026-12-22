extends SceneTree
## Non-visual contract tests for ZoomRig constants and default bounds invariants.
const ScalesScript := preload("res://scripts/scales.gd")
const ZoomRigScript := preload("res://scripts/zoom_rig.gd")

var fails := 0

func ok(cond: bool, msg: String) -> void:
	if cond:
		print("  ok   ", msg)
	else:
		print("  FAIL ", msg)
		fails += 1

func _init() -> void:
	ok(is_equal_approx(float(ZoomRigScript.L_MAX), float(ScalesScript.BUILT_MAX)), "L_MAX matches Scales.BUILT_MAX")
	ok(is_equal_approx(float(ZoomRigScript.L_MIN), float(ScalesScript.BUILT_MIN)), "L_MIN matches Scales.BUILT_MIN")
	ok(ZoomRigScript.L_MAX > ZoomRigScript.L_MIN, "L_MAX > L_MIN")
	ok(is_equal_approx(float(ZoomRigScript.CAM_DIST), 10.0), "CAM_DIST == 10.0")
	ok(is_equal_approx(float(ZoomRigScript.FOV), 40.0), "FOV == 40.0")
	ok(float(ZoomRigScript.VIEW_UNITS) > 0.0, "VIEW_UNITS > 0")
	ok(ZoomRigScript.SUN.length() > 0.5, "SUN vector is non-zero")
	# The street sun: over the road and ahead for any street, high enough to clear the houses; from space it is the globe's.
	for k in 16:
		var u := Vector2.from_angle(k * TAU / 16.0); var to_road := Vector2(-u.y, u.x) * (1.0 if k % 2 == 0 else -1.0)
		var sd: Vector3 = ZoomRigScript.street_sun(u, to_road); var east_south := Vector2(-sd.z, sd.x)
		ok(east_south.dot(to_road) > 0.5 and east_south.dot(u) > 0.3, "the street sun shines from over the road and ahead")
		ok(sd.y > 0.6 and sd.y < 0.8 and absf(sd.length() - 1.0) < 1e-4, "the street sun stands 40 to 50 degrees high")
		ok(ZoomRigScript.sun_at(5.3, sd).is_equal_approx(ZoomRigScript.SUN.normalized()), "from space the sun is the globe's")
		ok(ZoomRigScript.sun_at(3.0, sd).is_equal_approx(sd), "the sun has settled before street shadows show")
		ok(ZoomRigScript.sun_at(-0.7, sd).is_equal_approx(sd) and ZoomRigScript.sun_at(-1.5, sd).is_equal_approx(ZoomRigScript.SUN.normalized()), "it stays put in the street and lights the bare skin from the side")

	# Past tall houses: open street, the usual sun; a wall ahead that shades it, another bearing; roofs are asked in metres.
	var City = load("res://scripts/city_level.gd"); var ue := Vector2(1, 0); var rs := Vector2(0, 1)
	ok(ZoomRigScript.street_sun_past(ue, rs, func(_o, _g, _r): return true).distance_to(ZoomRigScript.street_sun(ue, rs)) < 0.02, "an open street keeps the usual sun")
	var ring := PackedVector2Array([Vector2(20, 40), Vector2(190, 40), Vector2(190, 90), Vector2(20, 90)])
	var tops: PackedFloat32Array = City._tops([[[ring], 90.0, 0.0]], Vector2.ZERO)
	ok(not City.sunlit(tops, Vector2.ZERO, Vector2(60, 0), Vector2(0, 1), 1.0) and City.sunlit(tops, Vector2.ZERO, Vector2(60, 0), Vector2(0, 1), 3.0) and City.sunlit(tops, Vector2.ZERO, Vector2(60, 0), Vector2(0, -1), 0.2), "a tall house shades what lies behind it, up to its height")
	var past := func(o, g, r): return City.sunlit(tops, Vector2.ZERO, o, g, r)
	var sp: Vector3 = ZoomRigScript.street_sun_past(ue, rs, past); var sg := Vector2(-sp.z, sp.x).normalized(); var su: Vector3 = ZoomRigScript.street_sun(ue, rs); var ug := Vector2(-su.z, su.x).normalized()
	var count := func(g, r): return range(9).filter(func(s): return past.call(ue * (s * 7.0 - 4.0), g, r)).size()
	ok(absf(sp.length() - 1.0) < 1e-4 and count.call(sg, sp.y / sqrt(1.0 - sp.y * sp.y)) > count.call(ug, su.y / sqrt(1.0 - su.y * su.y)), "the chosen sun lights more of the pavement than the usual one")

	var rig: Node3D = ZoomRigScript.new()
	ok(rig.L >= ZoomRigScript.L_MIN and rig.L <= ZoomRigScript.L_MAX, "Default rig.L within [L_MIN, L_MAX]")
	ok(is_equal_approx(rig.L, rig.L_target), "Default rig.L equals rig.L_target")
	ok(rig.outbreak >= 0.0 and rig.outbreak <= 1.0, "Default outbreak within [0, 1]")
	rig.free()

	print("zoom_rig_contract_tests: ", "PASS" if fails == 0 else "FAIL (%d)" % fails)
	quit(0 if fails == 0 else 1)
