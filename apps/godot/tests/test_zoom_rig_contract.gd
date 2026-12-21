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

	var rig: Node3D = ZoomRigScript.new()
	ok(rig.L >= ZoomRigScript.L_MIN and rig.L <= ZoomRigScript.L_MAX, "Default rig.L within [L_MIN, L_MAX]")
	ok(is_equal_approx(rig.L, rig.L_target), "Default rig.L equals rig.L_target")
	ok(rig.outbreak >= 0.0 and rig.outbreak <= 1.0, "Default outbreak within [0, 1]")
	rig.free()

	print("zoom_rig_contract_tests: ", "PASS" if fails == 0 else "FAIL (%d)" % fails)
	quit(0 if fails == 0 else 1)
