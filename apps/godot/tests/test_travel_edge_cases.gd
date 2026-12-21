extends SceneTree
## Non-visual headless contract tests for World.Simulator zoom_rig edge cases.
## Run: godot --headless --path apps/godot -s tests/test_travel_edge_cases.gd

var fails := 0

func check(cond: bool, msg: String) -> void:
	if not cond:
		fails += 1
		printerr("FAIL: %s" % msg)

func _initialize() -> void:
	_run.call_deferred()

func _run() -> void:
	await process_frame
	var Rig = load("res://scripts/zoom_rig.gd")
	var rig = Rig.new()
	var cam := Camera3D.new()
	cam.fov = 40.0
	rig.cam = cam
	root.add_child(cam)
	cam.position = Vector3(cos(deg_to_rad(48.0)), sin(deg_to_rad(48.0)), 0.0) * 10.0
	cam.look_at(Vector3.ZERO, Vector3.UP)
	var mid: Vector2 = root.get_visible_rect().size * 0.5

	# 1. Zero-delta drag preserves world focus targets
	rig.world_e = 12.5; rig.world_n = -7.25
	rig.world_e_t = 12.5; rig.world_n_t = -7.25
	rig.L = 3.2; rig.L_target = 3.2
	rig._drag(mid, Vector2.ZERO)
	check(is_equal_approx(rig.world_e_t, 12.5) and is_equal_approx(rig.world_n_t, -7.25), "zero-delta drag preserves world focus")

	# 2. Extreme diagonal micro offsets clamp radially onto the MICRO_REACH disk while preserving quadrant
	rig.L = -2.2; rig.L_target = -2.2
	rig.micro_y_t = -50.0; rig.micro_z_t = 50.0
	rig._clamp_targets()
	check(absf(Vector2(rig.micro_y_t, rig.micro_z_t).length() - rig.MICRO_REACH) < 1e-6, "diagonal micro offset clamps radially to MICRO_REACH")
	check(rig.micro_y_t < 0.0 and rig.micro_z_t > 0.0, "radial clamp preserves negative-Y / positive-Z quadrant")

	# 3. Repeated _update_focus ticks converge cleanly without NaN or Inf
	rig.world_e_t = 100.0; rig.world_n_t = -100.0; rig.L = 3.5; rig.L_target = 3.5
	for _i in 60:
		rig._update_focus(0.016)
	check(not is_nan(rig.world_e) and not is_inf(rig.world_e), "converged world_e is finite")
	check(not is_nan(rig.world_n) and not is_inf(rig.world_n), "converged world_n is finite")

	rig.free()
	print("edge_tests: %s" % ("PASS" if fails == 0 else "%d FAILED" % fails))
	quit(1 if fails > 0 else 0)
