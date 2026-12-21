extends SceneTree
## Non-visual contract tests for ZoomLevel and Scales zoom-band transitions.
const ScalesScript := preload("res://scripts/scales.gd")
const ZoomLevelScript := preload("res://scripts/zoom_level.gd")

var fails := 0

func ok(cond: bool, msg: String) -> void:
	if cond:
		print("  ok   ", msg)
	else:
		print("  FAIL ", msg)
		fails += 1

func _init() -> void:
	# 1. Scales.LADDER contiguous monotonic coverage from BUILT_MIN to BUILT_MAX
	var ladder: Array = ScalesScript.LADDER
	ok(ladder.size() == 16, "LADDER has 16 scale bands")
	ok(is_equal_approx(float(ladder[0][1]), ScalesScript.BUILT_MAX), "Top band ends at BUILT_MAX")
	ok(is_equal_approx(float(ladder[-1][0]), ScalesScript.BUILT_MIN), "Bottom band starts at BUILT_MIN")
	var contiguous := true
	for i in range(ladder.size() - 1):
		if not is_equal_approx(float(ladder[i][0]), float(ladder[i + 1][1])):
			contiguous = false
	ok(contiguous, "Adjacent LADDER bands share exact boundaries")
	ok(ScalesScript.unbuilt_above() == 0, "unbuilt_above() == 0")
	ok(ScalesScript.unbuilt_below() == 0, "unbuilt_below() == 0")

	# 2. Scales.band_at midpoint + clamp checks
	for b in ladder:
		var mid: float = (float(b[0]) + float(b[1])) * 0.5
		var res: Array = ScalesScript.band_at(mid)
		ok(String(res[2]) == String(b[2]), "band_at midpoint matches %s" % String(b[2]))
	ok(String(ScalesScript.band_at(30.0)[2]) == "Cosmic web", "band_at(30.0) clamps to Cosmic web")
	ok(String(ScalesScript.band_at(-50.0)[2]) == "Below 10^-18 m", "band_at(-50.0) clamps to bottom band")

	# 3. ZoomLevel.apply visibility gating & scale math (non-visual)
	var zl: Node3D = ZoomLevelScript.new()
	zl.unit_m = 10.0
	zl.lo = 2.0
	zl.hi = 4.0
	zl.apply(1.5, 100.0, 2.0, 0.01)
	ok(not zl.visible, "ZoomLevel hidden below lo")
	zl.apply(4.5, 100.0, 2.0, 0.01)
	ok(not zl.visible, "ZoomLevel hidden above hi")
	zl.apply(3.0, 100.0, 2.0, 0.01)
	ok(zl.visible, "ZoomLevel visible inside (lo, hi)")
	ok(zl.scale.is_equal_approx(Vector3(5.0, 5.0, 5.0)), "ZoomLevel scale equals unit_m / m_per_unit")

	# 4. set_tree_alpha clamp and idempotency on headless Node3D
	ZoomLevelScript.set_tree_alpha(zl, 1.5)
	ok(is_equal_approx(float(zl.get_meta("tree_alpha")), 1.0), "set_tree_alpha clamps >1.0 to 1.0")
	ZoomLevelScript.set_tree_alpha(zl, -0.5)
	ok(is_equal_approx(float(zl.get_meta("tree_alpha")), 0.0), "set_tree_alpha clamps <0.0 to 0.0")
	zl.free()

	print("zoom_level_contract_tests: ", "PASS" if fails == 0 else "FAIL (%d)" % fails)
	quit(0 if fails == 0 else 1)
