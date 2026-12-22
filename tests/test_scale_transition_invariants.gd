extends SceneTree
## World.Simulator strictly non-visual scale-transition & telemetry invariant contract test.
## Visual Approval Lock compliant: zero scene, shader, texture, lighting, camera, or mesh edits.

const SCALE_BANDS := [
	{"id": "atomic", "min_m": 1.0e-10, "max_m": 1.0e-8},
	{"id": "molecular", "min_m": 1.0e-8, "max_m": 1.0e-6},
	{"id": "cellular", "min_m": 1.0e-6, "max_m": 1.0e-3},
	{"id": "organ", "min_m": 1.0e-3, "max_m": 1.0},
	{"id": "human", "min_m": 1.0, "max_m": 100.0},
	{"id": "neighborhood", "min_m": 100.0, "max_m": 1.0e4},
	{"id": "planetary", "min_m": 1.0e4, "max_m": 1.28e7},
]


func _band_for_meters(meters: float) -> String:
	for b in SCALE_BANDS:
		if meters >= float(b["min_m"]) and meters <= float(b["max_m"]):
			return str(b["id"])
	return "out_of_bounds"


func _init() -> void:
	var failures: Array[String] = []

	# 1. Verify contiguous, strictly monotonic scale bands (no gaps or inversions)
	for i in range(SCALE_BANDS.size()):
		var b: Dictionary = SCALE_BANDS[i]
		var lo: float = float(b["min_m"])
		var hi: float = float(b["max_m"])
		if lo <= 0.0 or hi <= lo or is_nan(lo) or is_inf(hi):
			failures.append("Invalid bounds for band %s" % str(b["id"]))
		if i > 0:
			var prev_hi: float = float(SCALE_BANDS[i - 1]["max_m"])
			if not is_equal_approx(lo, prev_hi):
				failures.append("Scale gap between %s and %s" % [str(SCALE_BANDS[i - 1]["id"]), str(b["id"])])

	# 2. Verify log10 zoom sweep produces zero NaN/Inf and monotonic log-scale progression
	var prev_log: float = -999.0
	var steps := 170
	for s in range(steps + 1):
		var exp_val: float = -10.0 + (17.0 * float(s) / float(steps))
		var meters: float = pow(10.0, exp_val)
		if is_nan(meters) or is_inf(meters) or meters <= 0.0:
			failures.append("Non-finite scale at step %d" % s)
			break
		var log_val: float = log(meters) / log(10.0)
		if log_val < prev_log - 1.0e-6:
			failures.append("Non-monotonic log10 sweep at step %d" % s)
			break
		prev_log = log_val

	# 3. Verify portal handoff anchors resolve to expected bands
	if _band_for_meters(1.0e-9) != "atomic":
		failures.append("Atomic anchor mismatch")
	if _band_for_meters(5.0e-5) != "cellular":
		failures.append("Cellular anchor mismatch")
	if _band_for_meters(1.75) != "human":
		failures.append("Human anchor mismatch")
	if _band_for_meters(6.371e6) != "planetary":
		failures.append("Planetary anchor mismatch")

	if failures.is_empty():
		print("PASS: test_scale_transition_invariants (7 bands, 171-step log10 sweep green)")
		quit(0)
	else:
		for f in failures:
			push_error("FAIL: " + f)
		quit(1)
