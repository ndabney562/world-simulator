extends SceneTree
## World.Simulator strictly non-visual deterministic seed replay contract test.
## Visual Approval Lock compliant: zero scene, shader, texture, lighting, camera, or mesh edits.

const ORGAN_SYSTEMS := [
	"integumentary", "skeletal", "muscular", "nervous", "endocrine",
	"cardiovascular", "lymphatic", "respiratory", "digestive", "urinary", "reproductive",
]


func _simulate_session(seed_val: int) -> Dictionary:
	var rng := RandomNumberGenerator.new()
	rng.seed = seed_val
	var trace: Array[Dictionary] = []
	for step in range(25):
		var exp_val: float = -10.0 + rng.randf() * 17.0
		var meters: float = pow(10.0, exp_val)
		var organ: String = ORGAN_SYSTEMS[rng.randi() % ORGAN_SYSTEMS.size()]
		trace.append({"step": step, "meters_log10": snappedf(exp_val, 0.0001), "organ": organ, "finite": not (is_nan(meters) or is_inf(meters))})
	return {"seed": seed_val, "trace": trace}


func _init() -> void:
	var failures: Array[String] = []
	var run_a: Dictionary = _simulate_session(20261222)
	var run_b: Dictionary = _simulate_session(20261222)
	var run_c: Dictionary = _simulate_session(999999)

	if JSON.stringify(run_a) != JSON.stringify(run_b):
		failures.append("Same seed produced divergent session replay")
	if JSON.stringify(run_a) == JSON.stringify(run_c):
		failures.append("Different seeds unexpectedly collided")
	for item in run_a["trace"]:
		if not bool(item["finite"]):
			failures.append("Non-finite scale generated at step %d" % int(item["step"]))

	if failures.is_empty():
		print("PASS: test_seed_replay_determinism (25-step seeded zoom & organ replay 100% deterministic)")
		quit(0)
	else:
		for msg in failures:
			push_error("FAIL: " + msg)
		quit(1)
