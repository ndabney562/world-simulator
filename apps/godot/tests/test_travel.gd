extends SceneTree
## Headless checks for the full-range scale table and travel input.
## Run: godot --headless --path apps/godot -s tests/test_travel.gd  (exit code 0 = pass)
var fails := 0

func check(ok: bool, what: String) -> void:
	if not ok:
		fails += 1; print("FAIL: ", what)

func _initialize() -> void:
	_run.call_deferred()

func _run() -> void:
	await process_frame
	# Units across the whole ladder.
	check(Scales.length_text(1.0e7) == "10,000 km", "km: " + Scales.length_text(1.0e7))
	check(Scales.length_text(1.0e26).ends_with("Gpc"), "Gpc: " + Scales.length_text(1.0e26))
	check(Scales.length_text(1.0e21).ends_with("kpc"), "kpc: " + Scales.length_text(1.0e21))
	check(Scales.length_text(1.0e13).ends_with("AU"), "AU: " + Scales.length_text(1.0e13))
	check(Scales.length_text(1.0e-9) == "1.0 nm", "nm: " + Scales.length_text(1.0e-9))
	check(Scales.length_text(1.0e-15) == "1.0 fm", "fm: " + Scales.length_text(1.0e-15))
	check(Scales.length_text(1.616e-35) == "1.0 Planck lengths", "Planck: " + Scales.length_text(1.616e-35))
	# L as a 64-bit float survives both ends of the ladder.
	check(absf(log(pow(10.0, Scales.PLANCK_L)) / log(10.0) - Scales.PLANCK_L) < 1e-9, "L round trip at Planck")
	check(absf(log(pow(10.0, Scales.TOP_L)) / log(10.0) - Scales.TOP_L) < 1e-9, "L round trip at top")
	# The ladder covers the range with no gaps, and the built range is what the zoom clamps to.
	var prev_lo := Scales.TOP_L
	for b in Scales.LADDER:
		check(is_equal_approx(b[1], prev_lo), "ladder gap at " + b[2]); prev_lo = b[0]
	check(is_equal_approx(prev_lo, Scales.PLANCK_L), "ladder ends at the Planck length")
	check(Scales.band_at(0.0)[2] == "Street" and Scales.band_at(-30.0)[2] == "Below 10^-18 m", "band_at")
	check(Scales.unbuilt_above() == 18 and Scales.unbuilt_below() == 29, "unbuilt counts %d %d" % [Scales.unbuilt_above(), Scales.unbuilt_below()])
	# Travel frames and reach.
	var Rig = load("res://scripts/zoom_rig.gd")
	check(Rig.pan_frame(3.0) == "world" and Rig.pan_frame(-3.0) == "micro" and Rig.pan_frame(7.0) == "" and Rig.pan_frame(0.0) == "", "pan_frame")
	check(Rig.world_reach(1.0) == 0.0 and Rig.world_reach(3.9) == 1200.0, "world_reach")
	# Dragging: with the default view (north up), a drag to the right carries the ground east, so
	# the focus moves west; a drag down carries it south, so the focus moves north.
	var rig = Rig.new(); var cam := Camera3D.new(); cam.fov = 40.0; rig.cam = cam
	root.add_child(cam)
	cam.position = Vector3(cos(deg_to_rad(48.0)), sin(deg_to_rad(48.0)), 0.0) * 10.0
	cam.look_at(Vector3.ZERO, Vector3.UP)
	rig.L = 3.2; rig.L_target = 3.2
	var mid: Vector2 = root.get_visible_rect().size * 0.5
	rig._drag(mid, Vector2(40, 0))
	check(rig.world_e_t < 0.0 and absf(rig.world_n_t) < absf(rig.world_e_t) * 0.1, "drag right -> west (%f, %f)" % [rig.world_e_t, rig.world_n_t])
	rig.world_e_t = 0.0; rig.world_n_t = 0.0
	rig._drag(mid, Vector2(0, 40))
	check(rig.world_n_t > 0.0, "drag down -> north (%f)" % rig.world_n_t)
	# Zooming in at a point right of centre moves the focus east, toward that point.
	rig.world_e_t = 0.0; rig.world_n_t = 0.0
	rig.zoom_at(mid + Vector2(100, 0), -0.2)
	check(rig.world_e_t > 0.0, "zoom at a point right of centre -> east (%f)" % rig.world_e_t)
	# Reach: the focus target never leaves what the scale has built.
	rig.world_e_t = 5000.0; rig._clamp_targets()
	check(rig.world_e_t <= 900.01, "city reach clamps (%f)" % rig.world_e_t)
	rig.free()
	print("tests: %s" % ("PASS" if fails == 0 else "%d FAILED" % fails))
	quit(1 if fails > 0 else 0)
