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

	var rig: Node3D = ZoomRigScript.new()
	ok(rig.L >= ZoomRigScript.L_MIN and rig.L <= ZoomRigScript.L_MAX, "Default rig.L within [L_MIN, L_MAX]")
	ok(is_equal_approx(rig.L, rig.L_target), "Default rig.L equals rig.L_target")
	ok(rig.outbreak >= 0.0 and rig.outbreak <= 1.0, "Default outbreak within [0, 1]")
	rig.free()

	print("zoom_rig_contract_tests: ", "PASS" if fails == 0 else "FAIL (%d)" % fails)
	quit(0 if fails == 0 else 1)
