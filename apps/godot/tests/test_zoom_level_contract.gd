extends SceneTree
## Non-visual headless contract tests for Scales.LADDER contiguity and ZoomRig.world_reach range invariants.
## Run: godot --headless --path apps/godot -s tests/test_zoom_level_contract.gd

var fails := 0

func check(cond: bool, msg: String) -> void:
	if not cond:
		fails += 1
		printerr("FAIL: %s" % msg)

func _initialize() -> void:
	_run.call_deferred()

func _run() -> void:
	await process_frame

	check(Scales.LADDER.size() >= 5, "Scales.LADDER has at least 5 bands (%d)" % Scales.LADDER.size())

	var prev_lo := -1e9
	for b in Scales.LADDER:
		var lo: float = float(b[0])
		var hi: float = float(b[1])
		var label: String = String(b[2])
		check(lo >= prev_lo, "LADDER band %s lo (%.3f) >= prev_lo (%.3f)" % [label, lo, prev_lo])
		check(hi > lo, "LADDER band %s hi (%.3f) > lo (%.3f)" % [label, hi, lo])
		var resolved_lo: Array = Scales.band_at(lo)
		check(resolved_lo.size() >= 3 and String(resolved_lo[2]) != "", "band_at(%.3f) returns valid band" % lo)
		prev_lo = lo

	var Rig = load("res://scripts/zoom_rig.gd")
	var prev_r := -1.0
	for step in range(0, 61):
		var lv := float(step) * 0.1
		var r: float = Rig.world_reach(lv)
		check(r > 0.0, "world_reach(%.1f) > 0 (got %.3f)" % [lv, r])
		check(r >= prev_r, "world_reach(%.1f)=%.3f monotonic >= %.3f" % [lv, r, prev_r])
		prev_r = r

	print("zoom_level_contract_tests: %s" % ("PASS" if fails == 0 else "%d FAILED" % fails))
	quit(1 if fails > 0 else 0)
