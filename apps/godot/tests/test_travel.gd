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
	check(Scales.length_text(5.0e-35) == "5.0 × 10^-35 m", "below quectometres the number keeps its mantissa: " + Scales.length_text(5.0e-35))
	var HudS = load("res://scripts/hud.gd")
	var cap_at := func(l: float) -> String:
		for bd in HudS.BANDS:
			if l >= bd[0]: return bd[1]
		return ""
	check(cap_at.call(-11.4) == "The nucleus" and cap_at.call(-13.1) == "A carbon nucleus" and cap_at.call(-14.5) == "Inside a proton",
		"subatomic captions follow what is drawn (%s, %s, %s)" % [cap_at.call(-11.4), cap_at.call(-13.1), cap_at.call(-14.5)])
	# L as a 64-bit float survives both ends of the ladder.
	check(absf(log(pow(10.0, Scales.PLANCK_L)) / log(10.0) - Scales.PLANCK_L) < 1e-9, "L round trip at Planck")
	check(absf(log(pow(10.0, Scales.TOP_L)) / log(10.0) - Scales.TOP_L) < 1e-9, "L round trip at top")
	# The ladder covers the range with no gaps, and the built range is what the zoom clamps to.
	var prev_lo := Scales.TOP_L
	for b in Scales.LADDER:
		check(is_equal_approx(b[1], prev_lo), "ladder gap at " + b[2]); prev_lo = b[0]
	check(is_equal_approx(prev_lo, Scales.PLANCK_L), "ladder ends at the Planck length")
	check(Scales.band_at(0.0)[2] == "Street" and Scales.band_at(-30.0)[2] == "Below 10^-18 m", "band_at")
	check(Scales.unbuilt_above() == 0 and Scales.unbuilt_below() == 0, "unbuilt counts %d %d" % [Scales.unbuilt_above(), Scales.unbuilt_below()])
	# Travel frames and reach.
	var Rig = load("res://scripts/zoom_rig.gd")
	check(Rig.pan_frame(3.0) == "world" and Rig.pan_frame(-3.0) == "micro" and Rig.pan_frame(7.0) == "" and Rig.pan_frame(0.0) == "", "pan_frame")
	check(Rig.world_reach(1.0) == 0.0 and Rig.world_reach(3.0) == 900.0 and Rig.world_reach(3.9) == Rig.REGION_REACH, "world_reach")
	# Cells are seeded by lattice index: two builds 4 cells apart draw the same cells where they overlap.
	var Cell = load("res://scripts/cell_level.gd")
	var dv := Vector3(cos(deg_to_rad(50.0)), sin(deg_to_rad(50.0)), 0.0)
	var c1: Dictionary = Cell.generate(Vector2(30.0, 0.0), dv)
	var c2: Dictionary = Cell.generate(Vector2(30.0 + 4.0 * 1.22, 0.0), dv)
	var seen := {}
	for t in c1["xf"]:
		if absf(t.origin.y - 32.4) < 2.0 and absf(t.origin.z) < 2.0: seen[t.origin.snapped(Vector3.ONE * 0.001)] = true
	var hit := 0
	for t in c2["xf"]:
		if seen.has(t.origin.snapped(Vector3.ONE * 0.001)): hit += 1
	check(seen.size() > 10 and hit == seen.size(), "cells are the same from any build centre (%d of %d)" % [hit, seen.size()])
	var Hud = load("res://scripts/hud.gd")
	check(Hud.place_title("One block, 72nd St", Vector2.ZERO, Vector2.ZERO) == "One block, 72nd St" \
		and Hud.place_title("One block, 72nd St", Vector2(260, 0), Vector2(260, 0)) == "One block" \
		and Hud.place_title("Bay Ridge, Brooklyn", Vector2.ZERO, Vector2(6000, 0)).ends_with("6.0 km from Bay Ridge"), "titles follow the focus")
	# The start point is a street on land, so the hand-built block stays where it was modelled.
	var City = load("res://scripts/city_level.gd")
	check(City.anchor_for(Vector2.ZERO, Vector2(1, 1)) == Vector2.ZERO, "start point is its own street anchor")
	var far_a: Vector2 = City.anchor_for(Vector2(6000, -3000), Vector2.ZERO)
	check(far_a.distance_to(Vector2(6000, -3000)) < 800.0 and City.street_ok(far_a), "a street is found near a far focus (%s)" % far_a)
	# Every block has its own seed: two builds centred 300 m apart agree on the trees they share.
	var g1: Dictionary = City.generate(Vector2.ZERO, 10.0)
	var g2: Dictionary = City.generate(Vector2(260, 0), 10.0)
	var near := {}
	for t in g1["txf"]:
		var o: Vector3 = t.origin * 10.0
		if Vector2(-o.z, o.x).length() < 200.0: near[o.snapped(Vector3.ONE * 0.01)] = true
	var same := 0
	for t in g2["txf"]:
		if near.has((t.origin * 10.0).snapped(Vector3.ONE * 0.01)): same += 1
	check(near.size() > 20 and same == near.size(), "blocks are the same from any build centre (%d of %d)" % [same, near.size()])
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
	check(absf(rig.world_e_t - Rig.world_reach(rig.L_target)) < 0.01, "city reach clamps (%f)" % rig.world_e_t)
	# Below L 3.0 the reach is round the street anchor, not the start point.
	rig.anchor_g = Vector2(2600, -840); rig.world_e_t = 0.0; rig.world_n_t = 0.0; rig.L_target = 2.4
	rig._clamp_targets()
	check(absf(Vector2(rig.world_e_t - 2600.0, rig.world_n_t - 840.0).length() - 300.0) < 0.01, "reach closes in on the street anchor")
	rig.L_target = 4.0; rig.world_e_t = 90000.0; rig.world_n_t = 0.0; rig._clamp_targets()
	check(absf(rig.world_e_t - Rig.REGION_REACH) < 0.01, "region reach is the terrain map")
	rig.anchor_g = Vector2.ZERO; rig.L_target = 3.0
	# Zooming twice before the view settles still lands the point under the cursor: the second
	# shift is measured from the current focus, not from the first target.
	rig.world_e = 0.0; rig.world_n = 0.0; rig.world_e_t = 0.0; rig.world_n_t = 0.0
	rig.L = 3.2; rig.L_target = 3.2
	rig.zoom_at(mid + Vector2(100, 0), -0.1); var e1: float = rig.world_e_t
	rig.zoom_at(mid + Vector2(100, 0), -0.1)
	check(rig.world_e_t > e1 * 1.5 and rig.world_e_t < e1 * 2.5, "two quick zooms add up (%f then %f)" % [e1, rig.world_e_t])
	# Micro frame (skin and cells): the camera looks along -X at these scales.
	cam.position = Vector3(cos(deg_to_rad(50.0)), sin(deg_to_rad(50.0)), 0.0) * 10.0
	cam.look_at(Vector3.ZERO, Vector3(-1, 0, 0))
	rig.world_e_t = 0.0; rig.world_n_t = 0.0; rig.world_e = 0.0; rig.world_n = 0.0
	rig.L = -2.2; rig.L_target = -2.2
	rig._drag(mid, Vector2(40, 0))
	var dz: float = rig.micro_z_t; var dy: float = rig.micro_y_t
	check(absf(dz) + absf(dy) > 0.0, "micro drag moves the skin focus")
	# Dragging right then left by the same amount returns (the step is a pure function of the drag).
	rig._drag(mid, Vector2(-40, 0))
	check(absf(rig.micro_z_t) < 1e-6 and absf(rig.micro_y_t) < 1e-6, "micro drag is reversible (%.7f, %.7f)" % [rig.micro_y_t, rig.micro_z_t])
	# Skin reach, then cell reach around the re-based origin.
	rig.micro_y_t = 1.0; rig._clamp_targets()
	check(absf(rig.micro_y_t - rig.MICRO_REACH) < 1e-9, "skin reach clamps (%.7f)" % rig.micro_y_t)
	rig.micro_y_t = 0.004; rig.micro_z_t = 0.0; rig.micro_y = 0.004; rig.micro_z = 0.0
	rig._update_focus(0.016)   # L -2.2: cells out of view, so their origin follows the skin spot
	check(is_equal_approx(rig.cell_oy, rig.micro_y), "cell origin re-bases while cells are hidden")
	rig.L = -4.4; rig.L_target = -4.4
	rig.micro_y_t = 0.004 + rig.CELL_REACH + 1.0e-3; rig._clamp_targets()
	check(absf(rig.micro_y_t - (rig.cell_oy + rig.CELL_REACH)) < 1e-9, "cell reach clamps around its origin (%.7f)" % rig.micro_y_t)
	# Zooming back out returns each frame to the spot its outer scale is built around.
	rig.L_target = 0.0; rig._update_focus(0.016)
	check(rig.micro_y_t == 0.0 and rig.world_e_t == 0.0, "zooming out past the body resets the skin focus")
	rig.world_e_t = 500.0; rig.L_target = 1.0; rig._update_focus(0.016)
	check(rig.world_e_t == 0.0, "zooming into the street returns to the person")
	rig.free()
	# Streaming: a fast zoom-in from far away rebuilds the city round the focus before the reach
	# clamp closes in, so the focus stays where the player zoomed (not pulled back to the start).
	var rig2 = Rig.new(); rig2.cam = cam
	var city = City.new(); city.rig = rig2; root.add_child(city); rig2.levels.append(city)
	check(rig2.anchor_g == Vector2.ZERO and city.builds == 1, "city starts round the start point")
	rig2.world_e_t = 6000.0; rig2.world_n_t = 3000.0; rig2.world_e = 6000.0; rig2.world_n = 3000.0
	rig2.L = 2.6; rig2.L_target = 2.6; rig2._clamp_targets()
	var fg := Vector2(6000.0, -3000.0)
	check(rig2.anchor_g.distance_to(fg) < 800.0 and city.builds == 2, "fast zoom-in rebuilds round the focus (%s, %d builds)" % [rig2.anchor_g, city.builds])
	check(Vector2(rig2.world_e_t, -rig2.world_n_t).distance_to(rig2.anchor_g) <= rig2.world_reach(2.6) + 1e-6, "focus kept within reach of the new anchor")
	check(Vector2(rig2.world_e_t, -rig2.world_n_t).distance_to(fg) < 800.0, "focus stays near where the player zoomed in")
	# A rebuild on the worker thread lands on the next frames and moves the anchor.
	rig2.world_e = 6000.0 + 1500.0; rig2.world_e_t = rig2.world_e
	check(City.anchor_for(Vector2(rig2.world_e, -rig2.world_n), city.built_anchor) != city.built_anchor, "precondition: a new anchor 1.5 km on")
	rig2.L = 3.6; rig2.L_target = 3.6   # the city-scale pan this stream call stands for
	city._stream(3.6)
	check(city._task >= 0, "travel past the rebuild distance starts a worker build")
	for i in 600:
		await process_frame
		city._stream(3.6)
		if city._task < 0: break
	check(city.builds == 3 and city.built_anchor == rig2.anchor_g, "worker build applied (%d builds)" % city.builds)
	# Over open water there is no street: zooming in holds above the streets instead of pulling the
	# focus back to the last anchor.
	var sea := Vector2.INF
	for k in 64:   # a spiral of points inside the region reach
		var cand := Vector2.from_angle(k * 2.4) * (12000.0 + k * 400.0)
		if Terrain.land(cand) < -3000.0 and City.anchor_for(cand, Vector2(1, 1)) == Vector2(1, 1): sea = cand; break
	check(sea != Vector2.INF, "precondition: open water within the terrain map")
	if sea != Vector2.INF:
		var a0: Vector2 = rig2.anchor_g
		rig2.world_e_t = sea.x; rig2.world_n_t = -sea.y; rig2.L_target = 2.6; rig2._clamp_targets()
		check(rig2.L_target > 3.0 and rig2.anchor_g == a0 and Vector2(rig2.world_e_t, -rig2.world_n_t) == sea, "no street over open water: the zoom holds and the focus stays")
		City._misses.clear()
		var tw := Time.get_ticks_usec(); City.nearest_street(sea); var miss_ms := (Time.get_ticks_usec() - tw) / 1000.0
		var same_w: Vector2 = (Vector2(roundf(sea.x / City.B.x), roundf(sea.y / City.B.y)) + Vector2(0.2, -0.2)) * City.B
		tw = Time.get_ticks_usec(); City.nearest_street(same_w); var again_ms := (Time.get_ticks_usec() - tw) / 1000.0
		print("  open-water search: %.1f ms, again in the same window: %.3f ms" % [miss_ms, again_ms])
		check(again_ms < 1.0, "a miss is reused for the same search window (%.3f ms)" % again_ms)
		# A cached miss never hides a street that a moved window reaches: walk from the sea toward
		# land one block at a time; the first window with a street finds it although the last missed.
		var step: Vector2 = Vector2(-signf(sea.x) * City.B.x, 0.0) if absf(sea.x) > absf(sea.y) else Vector2(0.0, -signf(sea.y) * City.B.y)
		var hits: Array[int] = []
		for pass_i in 2:   # pass 0 with misses cached as it goes, pass 1 from an empty cache each step
			var walk := sea; var hit_k := -1
			for k in 400:
				walk += step
				if pass_i == 1: City._misses.clear()
				if City.nearest_street(walk) != Vector2.INF: hit_k = k; break
			hits.append(hit_k)
			City._misses.clear(); City.nearest_street(sea)
		check(hits[0] >= 0 and hits[0] == hits[1], "a cached miss never hides a street a moved window reaches (steps %s)" % [hits])
	# On land, zooming in deep between block corners still lands on the street (reach 0 at L 1.0).
	rig2.world_e_t = 6100.0; rig2.world_n_t = 3050.0; rig2.L_target = 1.0; rig2._clamp_targets()
	check(rig2.L_target == 1.0 and Vector2(rig2.world_e_t, -rig2.world_n_t) == rig2.anchor_g, "deep zoom on land lands on the street")
	# Walking: at street scale a drag walks along the road, up to WALK_REACH; zooming in to the
	# person or out to the city brings the focus back to her.
	check(Rig.walking(1.2) and not Rig.walking(0.5) and not Rig.walking(1.9), "walking band")
	rig2.yaw = 0.0; rig2.L = 1.2; rig2.L_target = 1.2
	rig2.walk(Vector2(-200.0, 0.0))   # drag left: the street slides left, so you walk east
	var walked: float = rig2.world_e_t - rig2.anchor_g.x
	check(walked > 1.0 and rig2.world_n_t == -rig2.anchor_g.y, "a sideways drag walks east along the road (%.1f m)" % walked)
	for i in 400: rig2.walk(Vector2(-400.0, 0.0))
	check(is_equal_approx(rig2.world_e_t - rig2.anchor_g.x, Rig.WALK_REACH), "walking stops at the end of the reach (%.1f m)" % (rig2.world_e_t - rig2.anchor_g.x))
	# A street that ends short of the reach (water or a park ahead): the walk stops at its end.
	var short_a := Vector2.INF; var short_e := Vector2.ZERO
	for gy in range(-4000, 4001, 40):
		for gx in range(2000, 10001, 40):
			var ga := Vector2(gx, gy)
			if not City.street_ok(ga): continue
			var en: Vector2 = Rig.walk_ends(ga)
			if en.y > 20.0 and en.y < Rig.WALK_REACH - 20.0: short_a = ga; short_e = en; break
		if short_a != Vector2.INF: break
	check(short_a != Vector2.INF, "a street that ends within the reach exists in this field")
	if short_a != Vector2.INF:
		var pe := short_a + Vector2(short_e.y, 0.0); var pb := pe + Vector2(Rig.WALK_STEP, 0.0)
		check(Terrain.land(pe) >= 45.0 and Terrain.park(pe) <= -0.03 and (Terrain.land(pb) < 45.0 or Terrain.park(pb) > -0.03),
			"the road end is the last step on open land (%.0f m)" % short_e.y)
		var keep_a: Vector2 = rig2.anchor_g; var keep_w: float = rig2.walk_e
		rig2.world_e_t -= rig2.walk_applied; rig2.walk_applied = 0.0; rig2.walk_e = 0.0
		rig2.anchor_g = short_a; rig2.world_e_t = short_a.x; rig2.world_n_t = -short_a.y
		for i in 400: rig2.walk(Vector2(-400.0, 0.0))
		check(absf(rig2.world_e_t - short_a.x - short_e.y) < 1e-6, "walking stops at the end of the road (%.1f of %.1f m)" % [rig2.world_e_t - short_a.x, short_e.y])
		rig2.world_e_t -= rig2.walk_applied; rig2.walk_applied = 0.0; rig2.walk_e = keep_w
		rig2.anchor_g = keep_a; rig2.world_e_t = keep_a.x; rig2.world_n_t = -keep_a.y; rig2._clamp_targets()
	var anc: Vector2 = rig2.anchor_g; var nb: int = city.builds; var we: float = rig2.world_e_t
	for i in 30: rig2._clamp_targets()
	check(rig2.anchor_g == anc and city.builds == nb and rig2.world_e_t == we, "after a walk the anchor, the city and the walk stay put")
	rig2.world_e = rig2.world_e_t; rig2.L = 0.7
	rig2.L_target = 0.3; rig2._update_focus(0.016)
	check(rig2.L > Rig.WALK_LO, "zooming in from a walk holds at the street until the view is back on her (L %.2f)" % rig2.L)
	check(Vector2(rig2.world_e_t, -rig2.world_n_t) == rig2.anchor_g and rig2.walk_e == 0.0, "zooming in to the person walks back to her")
	rig2.world_e = rig2.world_e_t + 0.3; rig2.world_n = rig2.world_n_t; rig2.L = 0.5; rig2._update_focus(0.0)
	check(rig2.L > Rig.WALK_LO, "still 0.3 m off her: the hold keeps the street (L %.2f)" % rig2.L)
	rig2.world_e = rig2.world_e_t; rig2.world_n = rig2.world_n_t + 2.0; rig2.L = 0.5; rig2._update_focus(0.0)
	check(rig2.L > Rig.WALK_LO, "off her to the north only: the hold keeps the street (L %.2f)" % rig2.L)
	rig2.world_e = rig2.world_e_t; rig2.world_n = rig2.world_n_t; rig2.L = 0.5; rig2._update_focus(0.0)
	check(rig2.L == 0.5, "back on her: the zoom carries on in")
	rig2.L_target = 1.2; rig2._clamp_targets()
	check(rig2.world_e_t == rig2.anchor_g.x, "zooming back out to the street starts at her again")
	city.queue_free()
	# Cells: when the origin re-bases while they are hidden, the lattice is rebuilt for the new
	# origin on the way back in, even if the old build sat at the same offset from the old origin.
	var cl = Cell.new(); cl.rig = rig2; root.add_child(cl)
	rig2.cell_oy = 0.0; rig2.micro_y = 0.0; cl._stream(-4.4)
	var b0: Transform3D = cl.cells.multimesh.get_instance_transform(1)
	rig2.cell_oy = 0.003; rig2.micro_y = 0.003   # re-based 3 mm along the skin while hidden
	var t0 := Time.get_ticks_usec()
	cl._stream(-4.4)
	var ms := (Time.get_ticks_usec() - t0) / 1000.0
	check(cl._o_seen == Vector2(0.003, 0.0) and cl.built_at == Vector2.ZERO, "cells rebuilt for the new origin")
	check(ms < 50.0, "cell rebuild on re-base is quick (%.1f ms)" % ms)
	check(b0 == cl.cells.multimesh.get_instance_transform(1), "same local lattice round the new origin")
	# Outbreak patches reach cells far from the target cell too.
	var far_c: Dictionary = Cell.generate(Vector2(300.0, 200.0), dv)
	var n_inf := 0
	for c in far_c["cd"]: if c.g > 0.3: n_inf += 1
	check(n_inf > 0, "infected patches far from the target cell (%d)" % n_inf)
	# The docking virus is one particle at both scales: at the handoff it is drawn as large, turned the same way
	# and in the same place on screen as the molecular scale's.
	var Mo = load("res://scripts/molecule_level.gd")
	rig2.L = -6.42; rig2.vax_k = 0.0; rig2.outbreak_local = 1.0; cl.cam_far = 1.374 * pow(10.0, -6.42) / cl.unit_m
	var hv: Transform3D = cl._virus_now(0); var eye: Vector3 = cl.dir * cl.cam_far; var pose: Basis = Mo.scene_basis(Cell.PITCH) * Basis(Vector3(0, 0, 1), PI)
	var there: Vector3 = -(pose * Vector3.UP) * (Mo.TIP + Mo.ENV_R) / Cell.NM * Cell.VIRUS_R
	check((hv.origin - eye).normalized().angle_to((there - eye).normalized()) < 0.01, "the virus stays put on screen between the cell and molecular scales")
	var big: float = (hv.basis.get_scale().x / hv.origin.distance_to(eye)) / (Cell.VIRUS_R / there.distance_to(eye))
	check(absf(big - 1.0) < 0.04, "and is drawn as large (%.3f)" % big)
	check(Quaternion(hv.basis.orthonormalized()).angle_to(Quaternion(pose)) < 0.02, "and is turned the same way")
	check((hv.origin.dot(cl.dir) - hv.basis.get_scale().x * (Mo.ENV_R + Mo.TIP) / Cell.NM) > 0.0, "and floats clear in front of the cell")
	check(cl.hero.get_child(1).multimesh.instance_count == Mo.spike_poses().size() + 1, "with the same spikes")
	cl.queue_free()
	# Molecules: the outbreak brings a virus spike down onto the receptor and hydrogen bonds hold
	# it; the vaccine's antibody holds the tip off (no bonds across the seam, its own bonds instead).
	var Mol = load("res://scripts/molecule_level.gd")
	var ml = Mol.new(); ml.rig = rig2; root.add_child(ml)
	rig2.micro_y = 0.0; rig2.micro_z = 0.0
	rig2.outbreak_local = 0.6; rig2.vax_k = 0.0
	ml.update(-6.4, 4e-7, 1e-9, 1.0); ml.update(-8.6, 2.5e-9, 2e-12, 1.0)
	check(ml.arrive == 1.0 and is_equal_approx(ml.gap, Mol.GAP_BOUND) and ml.bug.visible, "outbreak: the spike is down on the receptor")
	check(ml.seam_bonds > 0 and ml.ab_bonds == 0, "outbreak: hydrogen bonds hold the tip (%d)" % ml.seam_bonds)
	rig2.vax_k = 1.0; ml.update(-8.6, 2.5e-9, 2e-12, 1.0)
	check(is_equal_approx(ml.gap, Mol.GAP_BLOCKED) and ml.seam_bonds == 0 and ml.ab_bonds > 0, "vaccine: the antibody holds the tip off (%d antibody bonds)" % ml.ab_bonds)
	rig2.outbreak_local = 0.0; rig2.vax_k = 0.0; ml.clock = -1.0; ml.update(-8.6, 2.5e-9, 2e-12, 1.0)
	check(not ml.bug.visible and ml.seam_bonds == 0, "no outbreak: no virus")
	ml.update(-9.9, 1.3e-10, 1e-13, 1.0)
	check(ml.clouds.visible and not ml.mem_node.visible and not ml.rec_atoms.visible, "one atom: its electron cloud, nothing else")
	check(Mol.reach(-7.0) == 500.0 and Mol.reach(-9.5) == 0.0 and Mol.travel(Vector2(1e-6, 0.0), -7.0).length() == 500.0, "molecular travel reach")
	rig2.micro_y = 1e-7; ml.update(-7.0, 1e-7, 1e-10, 1.0)
	check(ml.pivot.position.length() > 100.0, "a drag slides the membrane under you")
	# After travelling 5 cm through the tissue, a 0.1 nm drag in the atomic patch still moves the
	# view (a 32-bit origin rounds in ~4 nm steps), and drags never pile up past the patch's edge.
	rig2.micro_y = 0.05; rig2.micro_z = 0.0; ml.update(-6.4, 4e-7, 1e-9, 1.0)
	rig2.micro_y = 0.05 + 1e-10; ml.update(-8.6, 2.5e-9, 2e-12, 1.0)
	var want_nm: float = Mol.travel(Vector2(1e-10, 0.0), -8.6).length()
	check(want_nm > 0.1 and absf(ml.pivot.position.length() - want_nm) < 0.05, "a 0.1 nm drag after 5 cm of travel moves the atoms (%.3f of %.3f nm)" % [ml.pivot.position.length(), want_nm])
	rig2.micro_y_t = 0.05 + 1e-3; rig2.micro_z_t = 0.0; ml.clamp_micro(-8.6)
	var ox: float = Mol.DRAG_GAIN * (rig2.micro_y_t - ml.mol_oy) * 1e9
	check(absf(ox - Mol.reach(-8.6)) < 0.01, "a long drag stops at the edge of the atomic patch (%.3f nm)" % ox)
	# A fast zoom from somewhere new: the target crosses into these scales before the view does,
	# and the clamp must not pull the focus back to the last visit's spot.
	rig2.levels.append(ml)
	rig2.L = -5.0; rig2.L_target = -8.6
	rig2.micro_y = 0.07; rig2.micro_z = 0.0; rig2.micro_y_t = 0.07; rig2.micro_z_t = 0.0
	rig2._clamp_targets()
	check(rig2.micro_y_t == 0.07 and ml.mol_oy == 0.07, "a fast zoom keeps the spot you zoomed into (%.9f)" % rig2.micro_y_t)
	# Coming back down somewhere healthy after docking at an infected spot: no virus, not one
	# retreating from the last visit.
	ml.clock = 5.0; ml.arrive = 1.0; rig2.outbreak_local = 0.0
	ml.visible = false; ml.visible = true
	ml.update(-8.6, 2.5e-9, 2e-12, 1.0)
	check(ml.arrive == 0.0 and not ml.bug.visible, "back down on healthy tissue: no virus from the last visit")
	check(Mol.handoff(-6.3) == 0.0 and Mol.handoff(-6.7) == 1.0, "one docking virus: the cell's hands over to the molecule's")
	ml.arrive = 1.0; ml.update(-6.3, 5e-7, 4e-10, 1.0)
	check(float(ml.focus_mat.get_shader_parameter("fade")) == 0.0 and float(ml.abm.get_shader_parameter("fade")) == 0.0 and float(ml.rec_mat.get_shader_parameter("fade")) > 0.5,
		"above the handoff the virion's focus spike and antibodies are hidden; the receptor is not")
	# A pinch among molecules keeps the membrane under the fingers: the change membrane_delta
	# gives brings that lipid to the centre of the view.
	cam.position = Vector3(cos(deg_to_rad(50.0)), sin(deg_to_rad(50.0)), 0.0) * Rig.CAM_DIST
	cam.look_at(Vector3.ZERO, Vector3.UP)
	rig2.L = -7.6; rig2.L_target = -7.6; rig2.micro_y = ml.mol_oy; rig2.micro_z = ml.mol_oz
	var vm := pow(10.0, -7.6); ml.apply(-7.6, vm, vm / Rig.VIEW_UNITS, vm / 1278.0)
	var mid2: Vector2 = root.get_visible_rect().size * 0.5
	var pp := mid2 + Vector2(120.0, 90.0)
	var q0 = ml.membrane_point(cam.project_ray_origin(pp), cam.project_ray_normal(pp))
	var md = ml.membrane_delta(pp)
	check(q0 != null and md != null, "the pinch point is on the membrane")
	rig2.micro_y += md.x; rig2.micro_z += md.y; ml.apply(-7.6, vm, vm / Rig.VIEW_UNITS, vm / 1278.0)
	var mc1 = ml.membrane_point(cam.global_position, -cam.global_position.normalized())
	check((mc1 - q0).length() < 0.5, "the lipid under the pinch comes to the centre (%.2f nm off)" % (mc1 - q0).length())
	rig2.micro_y -= md.x; rig2.micro_z -= md.y; rig2.micro_y_t = rig2.micro_y; rig2.micro_z_t = rig2.micro_z
	ml.apply(-7.6, vm, vm / Rig.VIEW_UNITS, vm / 1278.0)
	rig2.zoom_at(pp, -0.2)
	rig2.L = rig2.L_target; rig2.micro_y = rig2.micro_y_t; rig2.micro_z = rig2.micro_z_t
	var vt := pow(10.0, rig2.L); ml.apply(rig2.L, vt, vt / Rig.VIEW_UNITS, vt / 1278.0)
	var q1 = ml.membrane_point(cam.project_ray_origin(pp), cam.project_ray_normal(pp))
	check(q1 != null and (q1 - q0).length() < 0.5, "after a pinch among molecules the same lipid is still under the fingers (%.2f nm off)" % ((q1 - q0).length() if q1 != null else -1.0))
	# Just below the membrane's horizon the ray meets the plane far off the drawn membrane: no pan.
	rig2.micro_y_t = rig2.micro_y; rig2.micro_z_t = rig2.micro_z
	# Find the first pixel up the screen whose ray meets the membrane's plane beyond the drawn mesh.
	var hz := Vector2(-1.0, -1.0)
	var inv_p: Transform3D = ml.pivot.global_transform.affine_inverse()
	for yy in range(int(mid2.y), 0, -1):
		var ro := inv_p * cam.project_ray_origin(Vector2(mid2.x, yy)); var rd := inv_p.basis * cam.project_ray_normal(Vector2(mid2.x, yy))
		var hp: Vector3 = ro + rd * ((-Mol.REC_H - ro.y) / rd.y) if rd.y < 0.0 else Vector3.ZERO
		if rd.y < 0.0 and maxf(absf(hp.x), absf(hp.z)) > Mol.MEM_HALF:
			hz = Vector2(mid2.x, yy); break
	check(hz.y > 0.0, "the membrane's far edge is on screen at this pitch (y %d)" % hz.y)
	check(ml.membrane_point(cam.project_ray_origin(hz), cam.project_ray_normal(hz)) == null, "a ray past the edge of the drawn membrane finds no lipid")
	var my0: float = rig2.micro_y_t
	rig2.zoom_at(hz, -0.2)
	check(rig2.micro_y_t == my0, "a pinch over empty space does not pan toward an invisible point")
	ml.queue_free(); rig2.free()
	# Space: real places for the date, the view's centre moving out, orbiting drags.
	var Space = load("res://scripts/space_level.gd")
	var rs = Rig.new(); rs.cam = cam
	var sp = Space.new(); sp.rig = rs; root.add_child(sp)
	var e_lon := rad_to_deg(atan2(Space.helio(2, Space.DAYS_J2000).y, Space.helio(2, Space.DAYS_J2000).x))
	check(absf(e_lon - 89.5) < 1.5, "Earth at the solstice: the Sun seen at 270 degrees (Earth at %.1f)" % e_lon)
	var sun_m: Vector3 = sp.ecl_basis * (-Space.helio(2, Space.DAYS_J2000))
	check(sun_m.normalized().dot((Rig.SUN as Vector3).normalized()) > 0.9999, "the Sun sits where the globe's sunlight comes from")
	var pole: Vector3 = Space.eq_to_ecl(2.53, 89.26)
	check(pole.dot(Vector3(0.0, sin(Space.EPS), cos(Space.EPS))) > 0.9998, "Polaris lies above Earth's north pole")
	sun_m *= Space.AU
	check(sp.centre_m(9.0, sun_m) == Vector3.ZERO and sp.centre_m(12.0, sun_m).is_equal_approx(sun_m), "centre: Earth, then the Sun")
	var gc_kly: float = ((sp.centre_m(21.7, sun_m) - sun_m) / Space.KLY).length()   # divide first: metres squared overflow a float
	check(absf(gc_kly - Space.GC_DIST) < 0.5, "centre: the middle of the Milky Way, 26,000 ly from the Sun (%.2f kly)" % gc_kly)
	check(Space.day_rate(8.0) == 0.0 and Space.day_rate(12.0) > 1.0, "time runs only out where orbits show")
	sp.update(12.3, 2e12, 2e12 / 1278.0, 1.0)
	check(sp.planet_nodes[4].visible and not sp.moon.visible and sp.web == null, "solar system: planets, no Moon; the cosmic web not built until needed")
	check(not sp.ring.visible or float(sp.ring_mat.get_shader_parameter("fade")) > 0.5, "Saturn drawn as a dot still has its rings")
	sp.update(17.0, 1e17, 1e17 / 1278.0, 1.0)
	check(sp.web == null and sp._web_task >= 0, "the cosmic web starts building in the background long before it shows")
	# A fresh space level started at the top of the zoom renders at once and builds the web behind it.
	var sp_top = Space.new(); sp_top.rig = rs; root.add_child(sp_top)
	# A worker held on a semaphore stands in for a slow one: update() must render without it.
	var gate := Semaphore.new(); var gb_t: Basis = sp_top.gal_basis; var eb_t: Basis = sp_top.ecl_basis
	sp_top._web_task = WorkerThreadPool.add_task(func(): gate.wait(); sp_top._web_result = Space.web_data(gb_t, eb_t))
	# A watchdog lets the worker go after 2 s, so an update() that joins it fails the check below
	# (the mesh would be there) instead of hanging the suite.
	var watchdog := Thread.new()   # its own thread: a one-slot pool is busy with the held worker
	watchdog.start(func(): OS.delay_msec(2000); gate.post())
	rs.L = 25.9; sp_top.visible = true
	sp_top.update(25.9, 10.0 ** 25.9, 10.0 ** 25.9 / 1278.0, 1.0)
	check(sp_top.web == null and sp_top.shot_wait(), "a direct start at the top renders without waiting for the cosmic web; still frames wait for it")
	watchdog.wait_to_finish()
	for wt in 10000:   # bounded (~10 s); a task already collected has id -1
		if sp_top._web_task < 0 or WorkerThreadPool.is_task_completed(sp_top._web_task): break
		OS.delay_msec(1)
	sp_top.update(25.9, 10.0 ** 25.9, 10.0 ** 25.9 / 1278.0, 1.0)
	check(sp_top.web != null and sp_top.web.visible and not sp_top.shot_wait(), "the cosmic web appears once the worker has it")
	sp_top.queue_free()
	for wt2 in 10000:   # bounded (~10 s)
		if sp._web_task < 0 or WorkerThreadPool.is_task_completed(sp._web_task): break
		OS.delay_msec(1)
	sp.update(25.9, 10.0 ** 25.9, 10.0 ** 25.9 / 1278.0, 1.0)
	check(sp.web != null, "the cosmic web is built at the top")
	if sp.web == null: sp.web = MeshInstance3D.new()   # keep the checks below from crashing
	sp.update(25.9, 10.0 ** 25.9, 10.0 ** 25.9 / 1278.0, 1.0)
	var mw = sp.labels.filter(func(e): return e[1] == "mw_far")
	check(mw.size() == 1 and (mw[0][0] as Label3D).modulate.a > 0.9, "the Milky Way stays marked at the top of the zoom")
	sp.update(25.0, 1e25, 1e25 / 1278.0, 1.0)
	check(sp.web.visible and sp.web_out.visible and not sp.planet_nodes[4].visible and not sp.stars.visible, "top of the zoom: the cosmic web alone")
	# Back near Earth after a long stay out: the Moon is lit from the globe's Sun while both show,
	# and the date does not rewind (which spun the Moon round its orbit).
	sp.d_off = 4000.0; rs.L = 11.0; sp.update(11.0, 1e11, 1e11 / 1278.0, 1.0)   # coming down past the blend
	rs.L = 9.0; sp.update(9.0, 1e9, 1e9 / 1278.0, 1.0)
	var mld: Vector3 = sp.moon_mat.get_shader_parameter("light_dir")
	var gsun: Vector3 = (sp.content.basis * (Rig.SUN as Vector3)).normalized()
	check(sp.moon.visible and mld.normalized().dot(gsun) > 0.999, "near Earth the Moon and the globe share one Sun (%.4f)" % mld.normalized().dot(gsun))
	var mp0: Vector3 = sp.moon.position
	sp.update(9.0, 1e9, 1e9 / 1278.0, 1.0)
	check(sp.d_off >= 4000.0 and rad_to_deg(mp0.angle_to(sp.moon.position)) < 1.0, "the Moon holds its place as the view settles near Earth (%.2f deg)" % rad_to_deg(mp0.angle_to(sp.moon.position)))
	sp.d_off = 4000.0; rs.L = 7.5; sp.visible = false
	check(sp.d_off == 0.0, "back down to Earth the date is today again, so the Moon and the globe share one Sun")
	sp.visible = true
	rs.L = 12.0; rs.yaw = 0.0; rs.tilt = 0.0
	rs._drag(Vector2(300, 600), Vector2(100.0, 50.0))
	check(rs.yaw != 0.0 and rs.tilt != 0.0, "a drag in space turns the view round the Sun")
	var ft := Vector2(rs.world_e_t, rs.world_n_t)
	rs.L_target = 12.0
	rs.zoom_at(Vector2(10, 10), 0.5)
	check(Vector2(rs.world_e_t, rs.world_n_t) == ft and is_equal_approx(rs.L_target, 12.5), "zooming in space stays centred")
	sp.queue_free(); rs.free()
	# Below the atom: the nucleus, a proton, one quark, the empty stretch and the THEORETICAL foam.
	var Sub = load("res://scripts/subatomic_level.gd")
	var rb = Rig.new(); rb.cam = cam
	var sb = Sub.new(); sb.rig = rb; root.add_child(sb)
	var sub_at := func(l: float) -> void:
		var vs := pow(10.0, l); sb.update(l, vs, vs / 1278.0, 1.0)
	sub_at.call(-13.8)
	var nshown := 0
	for n in sb.nucleons: nshown += 1 if n.visible else 0
	check(nshown == 12 and not sb.quark_glows[0].visible and not sb.foam.visible, "nucleus: all twelve nucleons, no quarks yet")
	var protons := 0
	for m in sb.n_mats: protons += 1 if m.get_shader_parameter("col") == Sub.PROTON else 0
	check(protons == 6, "carbon-12 has six protons (%d)" % protons)
	sub_at.call(-14.9)
	check(not sb.nucleons[1].visible and sb.quark_glows[0].visible and sb.quark_glows[2].visible and sb.tubes[0].visible, "inside the proton: three quarks and their strings, the other nucleons gone")
	sub_at.call(-17.5)
	check(sb.quark_glows[0].visible and not sb.quark_glows[1].visible and sb.quark_at(0, -17.5) == Vector3.ZERO, "one quark left, at the focus")
	sub_at.call(-25.0)
	var drawn := false
	for n in sb.nucleons + sb.quark_glows + sb.tubes: drawn = drawn or n.visible
	check(not drawn and not sb.foam.visible and sb.empty_label.visible, "below 10^-19 m: nothing drawn, labelled nothing observed here")
	sub_at.call(-34.5)
	check(sb.foam.visible and sb.theory_label.visible and sb.theory_label.text == "THEORETICAL" and not sb.empty_label.visible, "Planck scale: the foam, marked THEORETICAL")
	check(Rig.L_MIN == Scales.PLANCK_L, "the zoom reaches the Planck length")
	sb.queue_free(); rb.free()
	var plan: Array = Rig.tour_plan()
	var tk: Array = plan[0]; var ordered := true
	for i in range(1, tk.size()): ordered = ordered and tk[i][0] >= tk[i - 1][0]
	check(ordered and tk[0][1] == Scales.BUILT_MAX and tk[-1][1] == Scales.PLANCK_L and plan[1].size() == 3, "the tour runs top to bottom with the three actions")
	# Globe travel. The globe pick ray finds the focus where it is drawn, and a drag keeps the
	# place under the finger: dragging down brings the land to the north toward the focus.
	var rig3 = Rig.new(); rig3.cam = cam
	cam.position = Vector3(cos(deg_to_rad(70.0)), sin(deg_to_rad(70.0)), 0.0) * 10.0
	cam.look_at(Vector3.ZERO, Vector3.UP)
	rig3.L = 6.0; rig3.L_target = 6.0
	var at = rig3.globe_lat_lon(cam.unproject_position(Vector3.ZERO))
	check(at != null and absf(at.x - Terrain.LAT) < 0.05 and absf(at.y - Terrain.LON) < 0.05, "globe pick at the focus (%s)" % [at])
	var c0: Vector2 = cam.unproject_position(Vector3.ZERO)
	rig3._globe_drag(c0 + Vector2(0, 40), Vector2(0, 40))
	check(rig3.focus_lat > Terrain.LAT + 0.1 and absf(rig3.focus_lon - Terrain.LON) < 0.05, "drag down moves the focus north (%.3f, %.3f)" % [rig3.focus_lat, rig3.focus_lon])
	rig3._globe_drag(c0 + Vector2(40, 0), Vector2(40, 0))
	check(rig3.focus_lon < Terrain.LON - 0.1, "drag right moves the focus west (%.3f)" % rig3.focus_lon)
	rig3.move_globe(Terrain.LAT, Terrain.LON)
	# After region travel the globe is drawn slid by the offset: the pick follows it, and a drag
	# starts from the place in view instead of snapping back to the field's centre.
	rig3.L = 5.0; rig3.world_e = 30000.0; rig3.world_n = -12000.0
	var want_v: Vector2 = Terrain.lat_lon(Vector2(30000.0, 12000.0))
	var at_v = rig3.globe_lat_lon(cam.unproject_position(Vector3.ZERO))
	check(at_v != null and (at_v as Vector2).distance_to(want_v) < 0.01, "globe pick follows the region offset (%s vs %s)" % [at_v, want_v])
	check(rig3.view_lat_lon().distance_to(want_v) < 1.0e-6, "the view centre includes the region offset")
	rig3._globe_drag(c0 + Vector2(0, 1), Vector2(0, 1))
	check(absf(rig3.focus_lon - want_v.y) < 0.01 and absf(rig3.focus_lat - want_v.x) < 0.05, "a drag after region travel starts from the place in view (%.3f, %.3f)" % [rig3.focus_lat, rig3.focus_lon])
	rig3.move_globe(Terrain.LAT, Terrain.LON)
	# A zoom step that takes the view from the globe into the region map heads for the touched place.
	rig3.L = 4.7; rig3.L_target = 4.7
	var east_px: Vector2 = cam.unproject_position(Terrain.to_local(Vector2(8000.0, 0.0)) / (pow(10.0, 4.7) / rig3.VIEW_UNITS) * Vector3(1, 0, 1))
	rig3.zoom_at(east_px, -0.3)
	check(rig3.L_target < rig3.GLOBE_L and rig3.world_e_t > 1000.0 and absf(rig3.world_n_t) < 1000.0 and rig3.focus_lat == Terrain.LAT, \
		"a zoom from the globe into the map heads for the touched place (%.0f, %.0f)" % [rig3.world_e_t, rig3.world_n_t])
	rig3.world_e = 0.0; rig3.world_n = 0.0; rig3.world_e_t = 0.0; rig3.world_n_t = 0.0
	# The outbreak stays where it started: travel elsewhere and the new place is clean.
	rig3.L = 6.0; rig3.L_target = 6.0
	rig3.start_outbreak(); rig3.outbreak = 0.3
	check(absf(rig3.ob_lat - Terrain.LAT) < 1e-6 and absf(rig3.outbreak_at(Vector2.ZERO) - 0.3) < 1e-6, "the outbreak starts at the place in view (%.4f, %.6f)" % [rig3.ob_lat, rig3.outbreak_at(Vector2.ZERO)])
	check(rig3.outbreak_dir().distance_to(Vector3.UP) < 1e-4, "on the globe it is drawn at the focus")
	# A new focus rebuilds the field on a worker; until it is ready the view waits above the city.
	rig3.move_globe(48.857, 2.352)
	check(not rig3.terrain_ready(), "a globe move waits for its field")
	rig3._pump_terrain()
	check(rig3._ter_task >= 0, "the field builds on a worker")
	WorkerThreadPool.wait_for_task_completion(rig3._ter_task)
	var task: int = rig3._ter_task; rig3._ter_task = -1
	var d_paris: Dictionary = rig3._ter_out; rig3._ter_out = {}
	rig3._use_terrain(d_paris)
	check(rig3.terrain_ready() and Terrain.lat == 48.857, "the field is built round Paris (task %d)" % task)
	check(Terrain.land(Vector2.ZERO) > 0.0 and Terrain.urban(Vector2.ZERO) > 0.45, "Paris is land and town (%.0f, %.2f)" % [Terrain.land(Vector2.ZERO), Terrain.urban(Vector2.ZERO)])
	var hud_near: Array = Places.nearest(48.857, 2.352)
	check(not hud_near.is_empty() and hud_near[0] == "Paris" and hud_near[1] == "France", "nearest place is Paris (%s)" % [hud_near])
	check(rig3.outbreak_at(Vector2.ZERO) == 0.0 and rig3.outbreak_at(Terrain.ground_of(Terrain.LAT, Terrain.LON)) > 0.29, "Paris is clean; the outbreak is still in New York")
	check(rig3.outbreak_dir().y < cos(deg_to_rad(40.0)), "the globe draws it at New York, not at the Paris focus (%.2f)" % rig3.outbreak_dir().y)
	# Far places: the ground measures the outbreak's distance as the globe does (great circle).
	var arc := Terrain.arc_m(48.857, 2.352, rig3.ob_lat, rig3.ob_lon)
	var flat := Terrain.ground_of(rig3.ob_lat, rig3.ob_lon).length()
	check(absf(Terrain.far_ground_of(rig3.ob_lat, rig3.ob_lon).length() - arc) < 1.0 and absf(flat - arc) > 50000.0, \
		"ground distance to the outbreak is the great-circle one (%.0f km; flat map %.0f km)" % [arc / 1000.0, flat / 1000.0])
	var ang := acos(clampf(Terrain.earth_dir(48.857, 2.352).dot(Terrain.earth_dir(rig3.ob_lat, rig3.ob_lon)), -1.0, 1.0))
	check(absf(arc - ang * 6371000.0) < 2000.0, "the globe's angle and the ground's distance agree")
	# Off the centre too: the street's outbreak uses the point's own great circle. With a front
	# reaching Paris, the old flat measure gives a different, nonzero share.
	var ob_was: float = rig3.outbreak; rig3.outbreak = 0.92
	var off := Vector2(0.0, 20000.0)
	var off_ll := Terrain.lat_lon(off)
	var fr: float = Rig.front_m(rig3.outbreak)
	var want: float = rig3.outbreak * (1.0 - smoothstep(0.0, 1.0, Terrain.arc_m(off_ll.x, off_ll.y, rig3.ob_lat, rig3.ob_lon) / fr))
	var old: float = rig3.outbreak * (1.0 - smoothstep(0.0, 1.0, off.distance_to(Terrain.far_ground_of(rig3.ob_lat, rig3.ob_lon)) / fr))
	check(want > 0.001 and is_equal_approx(rig3.outbreak_at(off), want) and absf(want - old) > 1e-4, \
		"the outbreak 20 km off the centre is measured along its own great circle (%.4f; flat %.4f)" % [want, old])
	rig3.outbreak = ob_was
	# A nearby source stays where it started on the ground and roofs too.
	var near_src := Vector2(35000.0, -19000.0)
	var nll := Terrain.lat_lon(near_src)
	check(Terrain.far_ground_of(nll.x, nll.y).distance_to(near_src) < 1.0, "a source 40 km away is drawn where it started")
	# Near the centre the distance keeps its metres: a source 500 m north stays 500 m north.
	var near_g := Terrain.far_ground_of(48.857 + 500.0 / 111320.0, 2.352)
	check(absf(near_g.y + 500.0) < 2.0 and absf(near_g.x) < 1.0, "an outbreak 500 m off the centre is drawn there (%s)" % near_g)
	# One front for every view: a city inside the globe's red is red close up too.
	var o3 := 0.3
	var near_front: float = Rig.front_m(o3) * 0.5
	check(near_front > 300000.0 * 0.5 and Rig.front_m(o3) / 6371000.0 > o3 * o3 * 1.1 * 0.99, "the ground front matches the globe front (%.0f km)" % (Rig.front_m(o3) / 1000.0))
	check(ResourceLoader.exists("res://data/places.json") and ResourceLoader.get_recognized_extensions_for_type("JSON").has("json"), "place names are a resource, packed by exports")
	check(Hud.place_title("US East Coast", Vector2.ZERO, Vector2.ZERO, hud_near) == "Near Paris, France" \
		and Hud.place_title("New York City", Vector2.ZERO, Vector2.ZERO, hud_near) == "Paris area", "titles name the place travelled to")
	# Over open water after a globe jump the old street anchor is no street: the zoom holds above
	# the street scales instead of landing in the old street.
	var city3 = City.new(); city3.rig = rig3; root.add_child(city3); rig3.levels.assign([city3])
	rig3.move_globe(20.0, -150.0)   # the open Pacific
	var pac_o: Vector2 = Terrain.offset_of(20.0, -150.0)
	rig3._use_terrain(Terrain.build(20.0, -150.0, pac_o.x, pac_o.y).merged({"kind": "globe"}))
	while city3.busy(): city3._stream(3.5); OS.delay_msec(5)
	rig3.L = 3.2; rig3.L_target = 2.6; rig3._clamp_targets()
	check(not rig3.anchor_ok and rig3.L_target > 3.0, "no street over the open Pacific: the zoom holds (anchor ok %s, L %.2f)" % [rig3.anchor_ok, rig3.L_target])
	city3.queue_free(); rig3.levels.clear()
	# Country roads: the painted grid and the cars use the same offsets.
	Terrain.grid_off = Vector2i(80, -83)
	check(Terrain.road_off() == Vector2(0, 7), "road offset is the block offset modulo the road periods (%s)" % Terrain.road_off())
	# A re-centre keeps the anchored projection: the day tint at a ground point is the same from
	# both fields, even far east of centre at high latitude (it used the new centre's latitude).
	var sv_an := Vector4(78.2, 15.6, 0.0, 0.0)
	var sv_a: Dictionary = Terrain.build(78.2, 15.6, 0.0, 0.0, sv_an)
	var sv_sh := 12.0 * Terrain.EXTENT / Terrain.TN   # whole tint pixels north
	var sv_b: Dictionary = Terrain.build(78.2 + sv_sh / 111320.0, 15.6, 0.0, -sv_sh, sv_an)
	var ta: Image = sv_a["tint"]; var tb: Image = sv_b["tint"]; var tdiff := 0.0
	for tj in range(0, Terrain.TN - 12):
		for ti in Terrain.TN:
			var ca := ta.get_pixel(ti, tj); var cb := tb.get_pixel(ti, tj + 12)
			tdiff = maxf(tdiff, maxf(absf(ca.r - cb.r), maxf(absf(ca.g - cb.g), absf(ca.b - cb.b))))
	check(tdiff < 1e-6, "after a re-centre the day tint stays registered to the ground (max diff %.4f)" % tdiff)
	# A real shore along a tile edge (near 59.81 N, 153 W the coast runs 1.4 km down the meridian)
	# keeps exact distances: the cells either side of it are within a cell of the shore.
	var ak_an := Vector4(59.807, -153.0, 0.0, 0.0)
	var ak_d: PackedFloat32Array = Terrain._coast_field(ak_an, 0.0, 0.0)
	var ak_cellm := Terrain.EXTENT / Terrain.N; var ak_worst := 0.0
	for ak_jj in range(Terrain.N / 2 - 2, Terrain.N / 2 + 3):
		var ak_nearest := INF
		for ak_ii in range(Terrain.N / 2 - 2, Terrain.N / 2 + 2): ak_nearest = minf(ak_nearest, absf(ak_d[ak_jj * Terrain.N + ak_ii]))
		ak_worst = maxf(ak_worst, ak_nearest)
	check(ak_worst < ak_cellm, "beside a shore on a tile edge the distance is exact (worst %.0f m, cell %.0f m)" % [ak_worst, ak_cellm])
	# A clipping seam with land on both sides (47.496 N, 70 W; only part of that tile edge is
	# shared) is not shore: about 100 m east of it the real shore is some 330 m off.
	var qc_d: PackedFloat32Array = Terrain._coast_field(Vector4(47.496, -70.0, 0.0, 0.0), 0.0, 0.0)
	var qc_i := Terrain.N / 2   # the cell centred ~98 m east of the meridian
	var qc_v := absf(qc_d[(Terrain.N / 2) * Terrain.N + qc_i])
	check(qc_v > 200.0, "a part-shared tile edge through land is not taken for shore (%.0f m)" % qc_v)
	# Two overlapping clip edges with water both sides (47.503 N, 70 W) cancel, as in the mask fill:
	# the seam is not shore there either.
	var qd2: PackedFloat32Array = Terrain._coast_field(Vector4(47.503, -70.0, 0.0, 0.0), 0.0, 0.0)
	var qv2 := absf(qd2[(Terrain.N / 2) * Terrain.N + Terrain.N / 2])
	check(qv2 > 150.0, "overlapping clip edges on a tile seam cancel and are not shore (%.0f m)" % qv2)
	# Back from a long stay out: the turn that lines the Sun up near Earth is at most half a turn.
	var mv_rig = Rig.new(); mv_rig.cam = cam
	var mv_sp = Space.new(); mv_sp.rig = mv_rig; root.add_child(mv_sp)
	var mv_max := 0.0; var mv_prev := Vector3.ZERO
	for st_i in 41:
		var ml_l := 10.8 - st_i * 0.025
		mv_sp.d_off = 4000.0; mv_rig.L = ml_l; mv_sp.update(ml_l, pow(10.0, ml_l), pow(10.0, ml_l) / 1278.0, 0.0)
		var mdir: Vector3 = (mv_sp.moon.position - mv_sp.moon_orbit.position).normalized()   # round Earth
		if st_i > 0: mv_max = maxf(mv_max, rad_to_deg(mv_prev.angle_to(mdir)))
		mv_prev = mdir
	check(mv_max < 15.0, "zooming back to Earth the Moon never whips round (largest step %.1f deg)" % mv_max)
	# Inside the blend with the date running on past the half-turn: no flip.
	mv_sp.d_off = 4000.0; mv_rig.L = 11.0; mv_sp.update(11.0, 1e11, 1e11 / 1278.0, 0.0)
	var e_rate := deg_to_rad(float(Space.PLANETS[2][4]))
	var d_flip := (2.0 * ceilf((e_rate * 4000.0 / PI - 1.0) / 2.0) + 1.0) * PI / e_rate   # date of the next half-turn
	var fl_prev := Vector3.ZERO; var fl_max := 0.0
	for fi in 21:
		mv_sp.d_off = d_flip - 1.0 + fi * 0.1
		mv_rig.L = 10.3; mv_sp.update(10.3, pow(10.0, 10.3), pow(10.0, 10.3) / 1278.0, 0.0)
		var fd: Vector3 = (mv_sp.moon.position - mv_sp.moon_orbit.position).normalized()
		if fi > 0: fl_max = maxf(fl_max, rad_to_deg(fl_prev.angle_to(fd)))
		fl_prev = fd
	check(fl_max < 15.0, "the alignment does not flip as the date passes the half-turn (largest step %.1f deg)" % fl_max)
	# A long pause inside the blend (ten years of date at L 10.3), then on toward Earth: bounded.
	mv_sp.d_off = 4000.0; mv_rig.L = 11.0; mv_sp.update(11.0, 1e11, 1e11 / 1278.0, 0.0)
	mv_sp.d_off = 4000.0 + 3652.0; mv_rig.L = 10.3; mv_sp.update(10.3, pow(10.0, 10.3), pow(10.0, 10.3) / 1278.0, 0.0)
	var pz_turn: float = absf(deg_to_rad(float(Space.PLANETS[2][4])) * mv_sp.d_off + mv_sp._turn_wraps * TAU)
	var pz_prev := Vector3.ZERO; var pz_max := 0.0
	for pi_ in 41:
		var pz_l := 10.3 - pi_ * 0.0125
		mv_rig.L = pz_l; mv_sp.update(pz_l, pow(10.0, pz_l), pow(10.0, pz_l) / 1278.0, 0.0)
		var pzd: Vector3 = (mv_sp.moon.position - mv_sp.moon_orbit.position).normalized()
		if pi_ > 0: pz_max = maxf(pz_max, rad_to_deg(pz_prev.angle_to(pzd)))
		pz_prev = pzd
	check(pz_turn <= Space.TURN_MAX + 0.05 and pz_max < 15.0, "a long pause inside the blend keeps the alignment bounded (%.2f rad; largest step %.1f deg)" % [pz_turn, pz_max])
	# Down to Earth (the date resets with its alignment), then a second ascent: no stale turns.
	mv_rig.L = 8.0; mv_sp.visible = false; mv_sp.visible = true
	check(mv_sp.d_off == 0.0 and mv_sp._turn_wraps == 0.0, "a visit home resets the date and its alignment together")
	var as_prev := Vector3.ZERO; var as_max := 0.0
	for ai in 41:
		var al_l := 9.8 + ai * 0.025
		mv_rig.L = al_l; mv_sp.update(al_l, pow(10.0, al_l), pow(10.0, al_l) / 1278.0, 0.0)
		var ad: Vector3 = (mv_sp.moon.position - mv_sp.moon_orbit.position).normalized()
		if ai > 0: as_max = maxf(as_max, rad_to_deg(as_prev.angle_to(ad)))
		as_prev = ad
	check(as_max < 15.0, "a second ascent after a visit home never sweeps the Moon round (largest step %.1f deg)" % as_max)
	mv_sp.queue_free(); mv_rig.free()
	# Countryside: the middle of Kansas is fields, not town.
	var ks_o: Vector2 = Terrain.offset_of(38.5, -98.5)
	Terrain.use(Terrain.build(38.5, -98.5, ks_o.x, ks_o.y))
	check(Terrain.urban(Vector2.ZERO) < 0.45 and not City.town_block(0, 0), "rural Kansas is countryside (%.2f)" % Terrain.urban(Vector2.ZERO))
	# Countryside has farmsteads (a house and a barn on some blocks), in the local style.
	var ks_city: Dictionary = City.generate(Vector2.ZERO, 10.0)
	check((ks_city["bv"] as PackedVector3Array).size() > 0 and ks_city["style"] == "brick", "Kansas countryside has farmsteads (%d vertices, %s)" % [(ks_city["bv"] as PackedVector3Array).size(), ks_city["style"]])
	# Styles meet block by block: just east of the 100th meridian the field is "brick", but its
	# western blocks stand in "stucco_west" and their roofs must carry that style's roof.
	var bd_o: Vector2 = Terrain.offset_of(38.5, -99.99)
	Terrain.use(Terrain.build(38.5, -99.99, bd_o.x, bd_o.y))
	var bd: Dictionary = City.generate(Vector2.ZERO, 10.0)
	var bd_uv: PackedVector2Array = bd["buv"]; var bd_uv2: PackedVector2Array = bd["buv2"]
	var bd_seen := {}; var wrong := 0
	for bd_vi in bd_uv2.size():
		if bd_uv2[bd_vi].y < 5.0e6: continue
		var bd_cg := Vector2(bd_uv2[bd_vi].x, bd_uv2[bd_vi].y - 1.0e7)
		var bd_bo: Vector2 = Terrain.ORIGIN + ((bd_cg - Terrain.ORIGIN) / City.B).floor() * City.B
		var rk_want: float = City.block_style(bd_bo)["roof_k"]
		bd_seen[rk_want] = true
		if absf(bd_uv[bd_vi].x - rk_want) > 1e-4: wrong += 1
	check(wrong == 0 and bd_seen.has(0.0) and bd_seen.has(0.5), "across the 100th meridian each block roofs take its own style (%d wrong, styles %s)" % [wrong, bd_seen.keys()])
	# Local building styles by where the field is.
	var BS := preload("res://scripts/building_style.gd")
	for c in [[Terrain.LAT, Terrain.LON, "brick"], [41.01, 28.98, "mediterranean"], [60.39, 5.32, "nordic"], [35.69, 139.70, "east_asian"],
			[48.857, 2.352, "european"], [34.05, -118.24, "stucco_west"], [30.04, 31.24, "desert"], [6.52, 3.38, "tropical"], [-33.87, 151.21, "concrete"]]:
		check(BS.name_for(c[0], c[1]) == c[2], "%.2f, %.2f builds %s (got %s)" % [c[0], c[1], c[2], BS.name_for(c[0], c[1])])
	for k in BS.STYLES:
		var st: Dictionary = BS.STYLES[k]
		check((st["walls"] as Array).size() >= 3 and (st["h"] as Vector2).x < (st["h"] as Vector2).y and (st["tall_h"] as Vector2).x < (st["tall_h"] as Vector2).y, "style %s is complete" % k)
	# Re-centring a whole number of blocks along keeps the ground and the block seeds.
	Terrain.use(Terrain.build(Terrain.LAT, Terrain.LON, 0.0, 0.0))
	var probe := Vector2(21000.0, -7000.0)
	var land0 := Terrain.land(probe); var park0 := Terrain.park(probe)
	var r0: int = City._block_rng(80, -83, 7).randi()
	var sh := Vector2(80.0 * Terrain.BLOCK.x, -83.0 * Terrain.BLOCK.y)
	var ll: Vector2 = Terrain.lat_lon(sh)
	Terrain.use(Terrain.build(ll.x, ll.y, sh.x, sh.y, Terrain.proj))
	check(Terrain.grid_off == Vector2i(80, -83), "grid offset follows the shift (%s)" % Terrain.grid_off)
	check(absf(Terrain.land(probe - sh) - land0) < 60.0 and absf(Terrain.park(probe - sh) - park0) < 0.06, \
		"ground carries on across a re-centre (land %.0f vs %.0f, park %.3f vs %.3f; the field grid is 195 m)" % [Terrain.land(probe - sh), land0, Terrain.park(probe - sh), park0])
	check(City._block_rng(0, 0, 7).randi() == r0, "block seeds carry on across a re-centre")
	# A finished field waits while a level is building from the old one, then swaps in.
	var busy_lv := BusyLevel.new(); rig3.levels.assign([busy_lv])
	rig3.move_globe(51.507, -0.128)
	rig3._pump_terrain()
	var t_wait: int = rig3._ter_task
	while not WorkerThreadPool.is_task_completed(t_wait): OS.delay_msec(20)
	for k in 5: rig3._pump_terrain()
	check(rig3._ter_task == t_wait and not rig3.terrain_ready(), "a finished field stays pending while a level builds")
	busy_lv.b = false
	rig3._pump_terrain()
	check(rig3._ter_task < 0 and rig3.terrain_ready() and Terrain.lat == 51.507, "it swaps in once the level is idle")
	busy_lv.free(); rig3.levels.clear()
	# Light: a warm sun that casts soft shadows from the sun direction the globe uses, a cooler sky fill
	# well under it, and a filmic tone with haze in the sky's colour.
	var lsun: DirectionalLight3D = Rig.make_sun()
	check(lsun.shadow_enabled and lsun.light_color.r > lsun.light_color.b and lsun.light_energy > 1.0 and lsun.shadow_blur > 0.0, "the sun is warm, strong and casts soft shadows")
	check((-lsun.transform.basis.z).normalized().dot(-(Rig.SUN as Vector3).normalized()) > 0.999, "street sunlight comes from the globe's sun direction")
	var lenv: Environment = Rig.make_env(ShaderMaterial.new())
	check(lenv.ambient_light_energy < lsun.light_energy * 0.5, "sky fill is well under the sun, so shadows read")
	check(lenv.tonemap_mode == Environment.TONE_MAPPER_AGX and lenv.adjustment_enabled and lenv.fog_aerial_perspective > 0.0, "filmic tone, graded, haze in the sky's colour")
	check(not lenv.ssao_enabled and not lenv.ssr_enabled, "no effects the mobile renderer lacks")
	lsun.free()
	# The city's ground plate draws before its buildings (both fade, so both are transparent).
	var city_p: ZoomLevel = load("res://scripts/city_level.gd").new()
	city_p.rig = rig3; root.add_child(city_p)
	check(city_p.ground.render_priority < city_p.bmat.render_priority, "the ground plate draws under the buildings")
	# Buildings wear photographed brick, stucco and concrete, mipmapped (no sparkle from afar) and
	# GPU-compressed (iPhone memory).
	for k in ["brick", "wbrick", "plaster", "roof"]:
		var t: Texture2D = city_p.bmat.get_shader_parameter("t_" + k)
		var nt: Texture2D = city_p.bmat.get_shader_parameter("n_" + k)
		check(t != null and nt != null and t.get_image().has_mipmaps() and t.get_image().is_compressed() and nt.get_image().has_mipmaps(), "building surface %s: textured, mipmapped, compressed" % k)
	check(is_equal_approx(city_p.bmat.get_shader_parameter("unit_m"), city_p.unit_m), "the roof texture scale knows the city's unit")
	# Each map's mean (linear) matches the shader's divisor, so a textured wall averages its style colour.
	var code: String = city_p.bmat.shader.code
	for k in [["M_BRICK", "brick"], ["M_WBRICK", "wbrick"], ["M_PLASTER", "plaster"], ["M_ROOF", "roof"]]:
		_check_divisor(code, k[0], city_p.bmat.get_shader_parameter("t_" + k[1]))
	# Up close the ground's roads wear photographed asphalt and its sidewalks concrete; the street's
	# own roadway the same asphalt. Same rules: mipmapped, compressed, divided by their linear mean.
	for k in [["M_ASPH", "t_asph"], ["M_WALK", "t_walk"]]:
		var gt: Texture2D = city_p.ground.get_shader_parameter(k[1])
		check(gt != null and gt.get_image().has_mipmaps() and gt.get_image().is_compressed(), "ground %s: textured, mipmapped, compressed" % k[1])
		_check_divisor(city_p.ground.shader.code, k[0], gt)
	var sasph: ShaderMaterial = load("res://scripts/street_level.gd").asphalt_material()
	_check_divisor(sasph.shader.code, "M_ASPH", sasph.get_shader_parameter("t_asph"))
	# The shaders compile: each lists its own texture uniforms (a failed compile lists none).
	for e in [[city_p.bmat.shader, ["t_brick", "t_wbrick", "t_plaster", "t_roof", "n_brick", "n_roof"]],
			[city_p.ground.shader, ["t_asph", "t_walk", "g_mask"]], [sasph.shader, ["t_asph", "to_model"]]]:
		var names := (e[0] as Shader).get_shader_uniform_list().map(func(u): return u["name"])
		for un in e[1]:
			check(names.has(un), "%s compiles and has %s" % [(e[0] as Shader).resource_path.get_file(), un])
	# The ground's detail shows at street level: the plate's footprint there (view / screen height,
	# set each frame by city_level.update) is under the shader's fade-out start.
	# Contact shading: walls darken toward the pavement (UV.y is metres up the wall), dimmest at the foot,
	# back to full below the ground-floor windows, and roofs untouched.
	var ctc: String = city_p.bmat.shader.code
	var cti := ctc.find("float contact = mix(")
	check(cti >= 0 and ctc.contains("ALBEDO = col * contact;"), "the walls' contact shading is applied")
	if cti >= 0:
		var ctl := ctc.substr(cti, ctc.find(";", cti) - cti)
		var ctm := ctl.substr(20).split(",")
		var cts := ctl.substr(ctl.find("smoothstep(") + 11).split(",")
		check(float(ctm[0]) > 0.4 and float(ctm[0]) < 0.85 and float(ctm[1]) == 1.0, "darkest at the foot, never black (%s)" % ctm[0])
		check(float(cts[0]) == 0.0 and float(cts[1]) > 1.0 and float(cts[1]) < 3.0 and cts[2].strip_edges().begins_with("UV.y"), "the ramp spans the first metres of wall")
		check(ctl.contains("(1.0 - roof) + roof"), "roofs are not darkened")
	# Cars: a shaped body, cabin and four wheels at real size, skinned facing outward; the city's
	# version stays lighter than the box car it replaced (264 triangles, thousands on screen).
	for fine in [true, false]:
		var car: ArrayMesh = ZoomLevel.car_mesh(fine); var cf := car.get_faces(); var csz := car.get_aabb()
		check(csz.size.x > 4.2 and csz.size.x < 4.9 and csz.size.z < 2.0 and csz.size.y > 1.35 and csz.size.y < 1.6 and absf(csz.position.y) < 0.02, "a car is car-sized, wheels on the road (%s)" % csz)
		check(cf.size() / 3 <= (1200 if fine else 264), "car triangle budget, fine %s (%d)" % [fine, cf.size() / 3])
		var inward := 0
		for fi in range(0, cf.size(), 3):
			var fn := (cf[fi + 2] - cf[fi]).cross(cf[fi + 1] - cf[fi]).normalized(); var fc := (cf[fi] + cf[fi + 1] + cf[fi + 2]) / 3.0
			if absf(fc.z) > 0.72 and fc.y > 0.7 and fn.z * fc.z < 0.0: inward += 1   # body and cabin sides
			if fc.y > 1.38 and fn.y < 0.0: inward += 1   # roof
		check(inward == 0, "the car's skin faces outward, fine %s (%d inward)" % [fine, inward])
	var car_code: String = city_p.carmat.shader.code
	check(car_code.contains("WHEEL_X = %s;" % ZoomLevel.CAR_WHEEL_X) and car_code.contains("WHEEL_R = %s;" % ZoomLevel.CAR_WHEEL_R), "painted rims and arches sit on the mesh's wheels")
	# City trees: a trunk and a crown of leaf cards that sample the leaf-cluster image and cut out.
	var tm: ArrayMesh = city_p._tree_mesh()
	var tarr := tm.surface_get_arrays(0)
	var tcol: PackedColorArray = tarr[Mesh.ARRAY_COLOR]; var tuv: PackedVector2Array = tarr[Mesh.ARRAY_TEX_UV]
	var crown_uv := 0
	for vi in tcol.size():
		if tcol[vi].g > 0.5 and tuv[vi] != Vector2.ZERO: crown_uv += 1
	check(crown_uv > 30 * 4, "city tree crowns are UV-mapped leaf cards (%d)" % crown_uv)
	check(tm.get_aabb().size.y > 6.0 and tm.get_aabb().size.y < 8.5, "a city tree stands about 7 m tall")
	var tcode: String = city_p.tmat.shader.code
	check(city_p.tmat.get_shader_parameter("leaf_tex") != null and tcode.contains("cull_disabled") and tcode.contains("ALPHA_SCISSOR_THRESHOLD") and tcode.contains("ALPHA = mix(1.0, lt.a, crown)") and tcode.contains("if (!FRONT_FACING && crown > 0.5) NORMAL = -NORMAL;"), "city tree leaves cut out of the leaf image, seen from both sides")
	# Painted-on shop fronts, awnings, doors and trim carry no brick relief.
	var bcode: String = city_p.bmat.shader.code
	var fp := bcode.find("float flat_part = ")
	check(fp >= 0 and fp < bcode.find("NORMAL_MAP_DEPTH ="), "the flat-part mask is set before the relief depth")
	var nmd := bcode.substr(bcode.find("NORMAL_MAP_DEPTH ="), 120)
	check(nmd.substr(0, nmd.find(";")).contains("(1.0 - flat_part)"), "relief depth is zero on flat parts")
	for part in ["trim", "shop", "awn", "door"]:
		check(bcode.substr(fp, bcode.find(";", fp) - fp).contains(part), "the flat-part mask covers %s" % part)
	var gcode: String = city_p.ground.shader.code
	var ni := gcode.find("float near = 1.0 - smoothstep(")
	check(ni >= 0, "the ground declares its near-detail fade")
	if ni >= 0:
		var nargs := gcode.substr(ni + 30, gcode.find(")", ni + 30) - ni - 30).split(",")
		# Footprint = view height / screen height (zoom_rig: px_m = view_m / viewport height).
		var scr_h := float(ProjectSettings.get_setting("display/window/size/viewport_height"))
		var walk_px := pow(10.0, Rig.WALK_LO) / scr_h
		var entry_px := pow(10.0, Rig.HOLD_L - 0.15) / scr_h   # just under where the zoom first reaches the street
		check(Rig.WALK_LO < Rig.HOLD_L, "the walk band sits under the street hold")
		check(walk_px < float(nargs[0]) and entry_px < float(nargs[1]), "road and sidewalk texture is full on a walk (px %.3f m) and still shows as the street comes in (px %.3f m)" % [walk_px, entry_px])
		check(pow(10.0, 2.3) / scr_h < float(nargs[1]), "and still shows with 200 m in view")
	city_p.free()
	# Real coasts (Natural Earth): straits, lagoons and open ocean are water; city centres are land.
	for c in [[41.085, 29.056, false, "the Bosporus"], [45.42, 12.29, false, "the Venice lagoon"],
			[0.0, -150.0, false, "the open Pacific"], [48.857, 2.352, true, "Paris"],
			[40.78, -73.97, true, "Manhattan"], [41.01, 28.98, true, "old Istanbul"],
			[44.0, -87.0, false, "Lake Michigan"], [47.5, -87.5, false, "Lake Superior"]]:
		var c_off: Vector2 = Terrain.offset_of(c[0], c[1])
		Terrain.use(Terrain.build(c[0], c[1], c_off.x, c_off.y))
		check((Terrain.land(Vector2.ZERO) > 0.0) == c[2], "%s is %s" % [c[3], "land" if c[2] else "water"])
	var pac: Vector2 = Terrain.offset_of(0.0, -150.0)
	Terrain.use(Terrain.build(0.0, -150.0, pac.x, pac.y))
	check(Terrain.land(Vector2(30000, 30000)) < 0.0 and Terrain.land(Vector2(-30000, -30000)) < 0.0, "the open Pacific has no land in the whole field")
	# The shore keeps its ground place when the field re-centres (Bergen's fjords, 20 km north).
	var bg_o: Vector2 = Terrain.offset_of(60.39, 5.32)
	Terrain.use(Terrain.build(60.39, 5.32, bg_o.x, bg_o.y))
	var bg_probe: Array[Vector2] = []; var bg_land := PackedFloat32Array()
	for py in range(-9000, 9001, 450):
		for px in range(-15000, 15001, 450):
			var g := Vector2(px + 37.0, py - 11.0); bg_probe.append(g); bg_land.append(Terrain.land(g))
	var bsh := Vector2(0.0, -238.0 * Terrain.BLOCK.y)
	var bll: Vector2 = Terrain.lat_lon(bsh)
	Terrain.use(Terrain.build(bll.x, bll.y, bg_o.x + bsh.x, bg_o.y + bsh.y, Terrain.proj))
	var flips := 0; var worst := 0.0
	for k in bg_probe.size():
		var v := Terrain.land(bg_probe[k] - bsh)
		if absf(bg_land[k]) > 60.0 and (v > 0.0) != (bg_land[k] > 0.0): flips += 1
		if absf(bg_land[k]) < 300.0: worst = maxf(worst, absf(v - bg_land[k]))   # near the shore
	check(flips == 0 and worst < 60.0, "Bergen's shore stays put across a re-centre (%d of %d probes flip; near the shore the land value moves %.0f m at most)" % [flips, bg_probe.size(), worst])
	# Home is unchanged by the field rebuild code: the start block is still its own street.
	Terrain.use(Terrain.build(Terrain.LAT, Terrain.LON, 0.0, 0.0))
	check(Terrain.grid_off == Vector2i.ZERO and City.anchor_for(Vector2.ZERO, Vector2(1, 1)) == Vector2.ZERO, "home field restored")
	rig3.free()
	print("tests: %s" % ("PASS" if fails == 0 else "%d FAILED" % fails))
	quit(1 if fails > 0 else 0)

class BusyLevel extends ZoomLevel:
	var b := true
	func busy() -> bool:
		return b

## The shader constant `name` (vec3(...) or a float) matches texture t's linear mean on every channel,
## so a mean-divided texture keeps the tone it multiplies.
func _check_divisor(code: String, name: String, t: Texture2D) -> void:
	var at := code.find(name + " = ")
	check(at >= 0 and t != null, "%s is declared and its texture bound" % name)
	if at < 0 or t == null: return
	var rest := code.substr(at + name.length() + 3)
	var lit := rest.substr(0, rest.find(";")).replace("vec3(", "").replace(")", "")
	var parts := lit.split(",")
	var im: Image = t.get_image().duplicate()
	if im.is_compressed(): im.decompress()
	im.clear_mipmaps()
	var m := Vector3.ZERO; var n := 0
	for y in range(0, im.get_height(), 2):   # every other pixel of the full-size map: no resampling bias
		for x in range(0, im.get_width(), 2):
			var c := im.get_pixel(x, y).srgb_to_linear(); m += Vector3(c.r, c.g, c.b); n += 1
	m /= float(n)
	for ch in 3:
		var g := float(parts[mini(ch, parts.size() - 1)])
		check(g > 0.0 and absf(m[ch] / g - 1.0) < 0.12, "%s channel %d divisor %.3f matches the map's linear mean %.3f" % [name, ch, g, m[ch]])
