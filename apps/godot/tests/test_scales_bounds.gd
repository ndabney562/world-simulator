extends SceneTree
## Non-visual headless contract tests for Scales.LADDER bounds and ZoomRig.world_reach monotonicity.
## Run: godot --headless --path apps/godot -s tests/test_scales_bounds.gd

var fails := 0

func check(cond: bool, msg: String) -> void:
	if not cond:
		fails += 1
		printerr("FAIL: %s" % msg)

func _initialize() -> void:
	_run.call_deferred()

func _run() -> void:
	await process_frame

	# 1. Every Scales.LADDER band has strictly lo < hi and non-empty label, and band_at(mid) resolves to it
	for b in Scales.LADDER:
		var lo: float = float(b[0])
		var hi: float = float(b[1])
		var label: String = String(b[2])
		check(lo < hi and label != "", "band %s has valid lo < hi" % label)
		var mid := (lo + hi) * 0.5
		check(Scales.band_at(mid)[2] == label, "band_at(%.3f) resolves to %s" % [mid, label])

	# 2. length_text produces non-empty strings across extreme positive & negative powers of 10
	for exp_i in [-35, -18, -9, -3, 0, 3, 7, 13, 21, 26]:
		var s: String = Scales.length_text(pow(10.0, float(exp_i)))
		check(s.length() > 0, "length_text(1e%d) is non-empty" % exp_i)

	# 3. ZoomRig.world_reach is non-decreasing across street-to-city scale L = 1.0..4.5
	var Rig = load("res://scripts/zoom_rig.gd")
	var prev_reach := -1.0
	for step in range(10, 46):
		var lv := float(step) * 0.1
		var r: float = Rig.world_reach(lv)
		check(r >= prev_reach, "world_reach(%.1f)=%.2f >= prev %.2f" % [lv, r, prev_reach])
		prev_reach = r

	print("scales_tests: %s" % ("PASS" if fails == 0 else "%d FAILED" % fails))
	quit(1 if fails > 0 else 0)
