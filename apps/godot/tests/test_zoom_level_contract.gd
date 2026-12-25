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

func _initialize() -> void:
	_run.call_deferred()

# zoom_rig.gd needs the autoloads, so it is loaded after the first frame.
func _run() -> void:
	await process_frame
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

	# 5. ZoomRig.world_reach non-negative and non-decreasing for levels 0.0 to 6.0 in 0.1 steps
	var rig = load("res://scripts/zoom_rig.gd")
	# A script that fails to parse would raise inside _run and never reach quit().
	if rig == null or not rig.can_instantiate():
		ok(false, "scripts/zoom_rig.gd loads")
		quit(1)
		return
	var prev_reach := -1.0
	var reach_non_neg := true
	var reach_non_dec := true
	for step in range(0, 61):
		var lv := float(step) * 0.1
		var r: float = rig.world_reach(lv)
		if r < 0.0:
			reach_non_neg = false
			print("  FAIL world_reach(%.1f) < 0 (got %.3f)" % [lv, r])
		if step > 0 and r < prev_reach:
			reach_non_dec = false
			print("  FAIL world_reach(%.1f)=%.3f < prev %.3f" % [lv, r, prev_reach])
		prev_reach = r
	ok(reach_non_neg, "ZoomRig.world_reach(0.0..6.0, step 0.1) is >= 0")
	ok(reach_non_dec, "ZoomRig.world_reach(0.0..6.0, step 0.1) never decreases")

	print("zoom_level_contract_tests: ", "PASS" if fails == 0 else "FAIL (%d)" % fails)
	quit(0 if fails == 0 else 1)
