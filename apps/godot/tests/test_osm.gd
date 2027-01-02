extends SceneTree
## OpenStreetMap vector tiles: decoding a real tile (fixture, no network) and placing it on the ground.
var fails := 0
func check(ok: bool, what: String) -> void:
	if not ok: fails += 1; print("FAIL: ", what)

## Runs the city's stream at zoom l until a started build has landed.
func _settle(city, l: float) -> void:
	city._stream(l)
	for i in 600:
		await process_frame
		if city._task < 0: break
	city._stream(l)
	for i in 600:
		await process_frame
		if city._task < 0: break

func _initialize() -> void:
	var t := OsmTiles.tile_of(40.627, -74.03)
	check(t == Vector2i(4822, 6165), "Bay Ridge is in z14 tile 4822/6165 (%s)" % t)
	var ll := OsmTiles.lat_lon_of(t, 0.5, 0.5)
	# Near the 180th meridian the needed tiles are a small block on both sides, not a whole row.
	var am: Array = load("res://scripts/city_level.gd").osm_need(Terrain.ground_of(40.6, 179.9999))
	check(am.size() <= 16 and am.any(func(x): return x.x == 0) and am.any(func(x): return x.x == (1 << OsmTiles.Z) - 1), "tiles across the 180th meridian stay few (%d)" % am.size())
	check(OsmTiles.tile_of(ll.x, ll.y) == t, "a tile's centre maps back to the tile")
	var b := FileAccess.get_file_as_bytes("res://tests/fixtures/osm_14_4822_6165.pbf")
	var t0 := Time.get_ticks_msec()
	var d := OsmTiles.decode(b)
	for cut in [b.size() / 2, b.size() - 3, 7]:   # a cut-off download is refused, never hangs
		check(OsmTiles.decode(b.slice(0, cut)).has("error"), "a tile cut at %d bytes is refused" % cut)
	check(OsmTiles.decode(PackedByteArray([0x1a, 0xff, 0xff, 0xff, 0xff, 0x0f])).has("error"), "a layer longer than its tile is refused")
	var neg := PackedByteArray([0x0a, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01])   # a name of length -1
	var negl := PackedByteArray([0x1a, neg.size()]); negl.append_array(neg)
	check(OsmTiles.decode(negl).has("error"), "a negative length is refused, never read backwards")
	var ext0 := PackedByteArray([0x0a, 8]); ext0.append_array("building".to_utf8_buffer()); ext0.append_array(PackedByteArray([0x28, 0x00]))
	var ext0l := PackedByteArray([0x1a, ext0.size()]); ext0l.append_array(ext0)
	check(OsmTiles.decode(ext0l).has("error"), "a layer with extent 0 is refused")
	# A value whose float runs past its own entry (into the next field) marks the tile bad.
	var val := PackedByteArray([0x15, 0, 0])   # float field with only 2 of its 4 bytes
	var lay := PackedByteArray([0x0a, 8]); lay.append_array("building".to_utf8_buffer()); lay.append_array(PackedByteArray([0x22, val.size()])); lay.append_array(val)
	lay.append_array(PackedByteArray([0x28, 0x05, 0x28, 0x80, 0x20]))   # two whole fields after: an overshoot would read on cleanly
	var layl := PackedByteArray([0x1a, lay.size()]); layl.append_array(lay)
	check(OsmTiles.decode(layl).has("error"), "a value cut short inside its entry is refused")
	var ms := Time.get_ticks_msec() - t0
	print("  decode: %d ms, layers %s" % [ms, d.keys()])
	var rings := 0
	if d.has("building"):
		for f in d["building"]["features"]: rings += (f["geom"] as Array).size()
	check(rings > 3000, "the tile has its buildings (%d outlines)" % rings)
	check(d.has("transportation") and d["transportation"]["features"].size() > 100, "the tile has its streets")
	Terrain.load_images(); Terrain.use(Terrain.build(40.627, -74.03, 0.0, 0.0))
	var g := OsmTiles.to_ground(t, d)
	# Buildings sit round the field centre, within the tile's 1.6 km, at believable heights.
	var near := 0; var hs := PackedFloat32Array()
	for bl in g["buildings"]:
		var r: PackedVector2Array = bl[0][0]
		if r[0].length() < 600.0: near += 1
		hs.append(bl[1])
	hs.sort()
	check(near > 300, "hundreds of real buildings within 600 m of the centre (%d)" % near)
	check(hs.size() > 0 and hs[hs.size() / 2] > 5.0 and hs[hs.size() / 2] < 20.0, "median building height is a row house's (%.1f m)" % (hs[hs.size() / 2] if hs.size() > 0 else 0.0))
	# The streets are where the coast model says land is.
	var on_land := 0; var tot := 0
	for rd in g["roads"]:
		var ln: PackedVector2Array = rd[0]
		if ln[0].length() < 700.0: tot += 1; on_land += 1 if Terrain.land(ln[0]) > 0.0 else 0
	check(tot > 50 and on_land > tot * 0.9, "streets fall on land (%d of %d)" % [on_land, tot])
	# The ground image: streets and the Narrows' water where they are.
	var t1 := Time.get_ticks_msec()
	var img := OsmTiles.raster(Vector2.ZERO, 1500.0, 1024, [g])
	print("  raster: %d ms" % (Time.get_ticks_msec() - t1))
	var roads := 0; var water := 0
	for j in range(0, 1024, 4):
		for i in range(0, 1024, 4):
			var c := img.get_pixel(i, j)
			if c.r > 0.5: roads += 1
			if c.b > 0.5: water += 1
	check(roads > 2000, "the ground image has streets (%d samples)" % roads)
	check(water > 500, "the ground image has the Narrows (%d samples)" % water)
	# A pixel on a street of the data is road in the image.
	var hit := 0; var tried := 0
	for rd in g["roads"]:
		if rd[1] != "minor": continue
		var q: Vector2 = rd[0][0]
		if absf(q.x) > 1400.0 or absf(q.y) > 1400.0: continue
		tried += 1
		var u := (q + Vector2(1500, 1500)) / 3000.0 * 1024.0
		if img.get_pixel(int(u.x), int(u.y)).r > 0.5: hit += 1
	check(tried > 20 and hit > tried * 0.95, "street points are road in the image (%d of %d)" % [hit, tried])
	# A city build from map data: real buildings, the street on a real east-west street away from home.
	var City = load("res://scripts/city_level.gd")
	var tc := OsmTiles.lat_lon_of(t, 0.5, 0.5)
	var c0 := Terrain.ground_of(tc.x, tc.y)
	var tiles := {}
	for nt in City.osm_need(c0): tiles[nt] = {}
	tiles[t] = d
	var b0 := Time.get_ticks_msec()
	var out: Dictionary = City.generate(c0, 10.0, tiles)
	print("  osm build: %d ms" % (Time.get_ticks_msec() - b0))
	check(out.get("osm", false), "a build with every tile in is made from the map")
	check((out["bv"] as PackedVector3Array).size() > 100000, "real buildings are drawn (%d vertices)" % (out["bv"] as PackedVector3Array).size())
	check(out.has("osm_img") and (out["osm_img"] as Image).get_width() == 1024, "the ground image comes with it")
	var a0: Vector2 = out["anchor"]
	check(a0 != c0 and a0.distance_to(c0) < City.SNAP_R + 10.0 and not Terrain.at_home(a0), "away from home the street moves onto a real street (%s from %s)" % [a0, c0])
	var road_ok := false
	for rd in OsmTiles.to_ground(t, d)["roads"]:
			var ln: PackedVector2Array = rd[0]
			for i in ln.size() - 1:
				if Geometry2D.get_closest_point_to_segment(a0 + City.ROAD_C, ln[i], ln[i + 1]).distance_to(a0 + City.ROAD_C) < 0.5: road_ok = true
	check(road_ok, "the hand-built road lies on a street of the map")
	# No building is drawn in the hand-built road.
	var hole: Rect2 = City.street_hole(a0)
	var inside := 0
	var bv: PackedVector3Array = out["bv"]
	for i in range(0, bv.size(), 3):
		var gp := Vector2(-bv[i].z, bv[i].x) * 10.0
		if hole.has_point(gp): inside += 1
	check(inside == 0, "no building stands in the hand-built road (%d vertices)" % inside)
	check(out.get("street", false), "a street found on the map can be visited")
	# Map data that comes in while the street is in view: the city is rebuilt round the same anchor.
	var still: Dictionary = City.generate(c0, 10.0, tiles, false)
	check(still.get("osm", false) and still["anchor"] == c0, "with the street in view the anchor stays put")
	check(still.get("snap_owed", false) and not out.get("snap_owed", true), "an in-place map build owes the move onto a real street")
	# The tiles fetched cover the raster after the street moves.
	var ll0 := Terrain.lat_lon(a0)
	check(OsmTiles.tiles_round(ll0.x, ll0.y, City.RADIUS_M).all(func(x): return City.osm_need(c0).has(x)), "the tiles needed cover the moved street's build")
	# Over open water there is no street: map data does not make it visitable.
	var sea := Terrain.ground_of(40.60, -74.05)
	for i in 40:
		if Terrain.land(sea) < -300.0: break
		sea += Vector2(0, 200)   # south, into the Lower Bay
	var tiles_sea := {}
	for nt in City.osm_need(sea): tiles_sea[nt] = {}
	var wet: Dictionary = City.generate(sea, 10.0, tiles_sea)
	check(wet.get("osm", false) and not wet.get("street", true), "no street is found over water")
	# Missing a tile: the generated city stands in.
	var part := tiles.duplicate(); part.erase(City.osm_need(c0)[0])
	check(not (City.generate(c0, 10.0, part) as Dictionary).get("osm", false), "without every tile the city is the generated one")
	# Home: the modelled block keeps its place and its own whole-block hole.
	Terrain.use(Terrain.build(Terrain.LAT, Terrain.LON, 0.0, 0.0))
	check(Terrain.at_home(Vector2.ZERO) and not Terrain.at_home(Vector2(0, 84)), "home is the modelled block only")
	check(City.street_hole(Vector2.ZERO).size == City.STREET_RECT.size and City.street_hole(Vector2(260, 0)).size == City.ROAD_RECT.size, "the whole-block hole only at home")
	# Titles: away from Bay Ridge the street is not 72nd St, even with the anchor at the field centre.
	var Hud = load("res://scripts/hud.gd")
	Terrain.use(Terrain.build(48.857, 2.352, 0.0, 0.0))
	check(Hud.place_title("One block, 72nd St", Vector2.ZERO, Vector2.ZERO, ["Paris", "France", 1.0]) == "A street near Paris", "a Paris street is named for Paris")
	check(Hud.place_title("One block, 72nd St", Vector2.ZERO, Vector2.ZERO) == "One block", "an unnamed street is just a block")
	# Parts a level hides stay hidden when the level fades in.
	var root3 := Node3D.new(); var mi := MeshInstance3D.new(); mi.mesh = BoxMesh.new(); root3.add_child(mi)
	mi.set_meta("keep_hidden", true); mi.visible = false
	ZoomLevel.set_tree_alpha(root3, 0.5); ZoomLevel.set_tree_alpha(root3, 1.0)
	check(not mi.visible, "a fade does not show a hidden part")
	root3.free()
	# Bay Ridge's own buildings and shops show only at home.
	var Rig0 = load("res://scripts/zoom_rig.gd"); var rig0 = Rig0.new()
	var st = load("res://scripts/street_level.gd").new(); st.rig = rig0; root.add_child(st); await process_frame
	check(st.local_parts.size() > 20, "the street finds its Bay Ridge parts (%d)" % st.local_parts.size())
	rig0.anchor_g = Vector2(900000.0, 0.0); st.update(0.0, 1.0, 1.0, 1.0)
	check(st.local_parts.all(func(n): return not n.visible and n.has_meta("keep_hidden")), "away from home every Bay Ridge part is hidden")
	rig0.anchor_g = Terrain.ground_of(Terrain.LAT, Terrain.LON); st.update(0.0, 1.0, 1.0, 1.0)
	check(st.local_parts.all(func(n): return not n.has_meta("keep_hidden")), "at home they come back")
	# Brownstone fronts and limestone trim wear photographed plaster, tinted to the model's colour.
	var plastered := 0; var bare := 0
	for smi in st.find_children("*", "MeshInstance3D", true, false):
		if smi.mesh == null: continue
		for si in smi.mesh.get_surface_count():
			var sm = smi.mesh.surface_get_material(si)
			if sm == null or not (sm.resource_name in ["Brownstone", "Limestone"]): continue
			var ov = smi.get_surface_override_material(si) as StandardMaterial3D
			if ov != null and ov.albedo_texture != null and ov.normal_texture != null and ov.uv1_triplanar and not ov.uv1_world_triplanar:
				plastered += 1
				var pt_c: Color = sm.albedo_color.srgb_to_linear(); var po_c: Color = ov.albedo_color.srgb_to_linear()
				check(absf(po_c.r * st.M_PLASTER.x - pt_c.r) < 0.02 * maxf(pt_c.r, 0.05) and absf(po_c.b * st.M_PLASTER.z - pt_c.b) < 0.02 * maxf(pt_c.b, 0.05), "%s plaster keeps its colour" % sm.resource_name)
			elif smi.material_override == null: bare += 1   # cornices wear their own roof material
	check(plastered >= 8 and bare == 0, "every brownstone and limestone surface is plastered (%d, %d bare)" % [plastered, bare])
	# Street trees: crowns of photographed leaf cards (alpha-cut, two-sided) filling the model's crown
	# box, trunks in photographed bark.
	var crowns := 0; var trunks := 0; var n_crown := 0; var n_trunk := 0
	for tmi in st.find_children("*", "MeshInstance3D", true, false):
		if tmi.name.begins_with("Crown"):
			n_crown += 1
			var lm := tmi.material_override as ShaderMaterial
			var ca: AABB = tmi.get_aabb(); var src: AABB = tmi.get_meta("crown_box", AABB())
			var cuv: PackedVector2Array = tmi.mesh.surface_get_arrays(0)[Mesh.ARRAY_TEX_UV]
			# cards reach at most their own size (0.5 * 0.55 * |box|) past the crown box on each side
			var reach: float = src.size.length() * 0.28
			if lm != null and lm.get_shader_parameter("leaf_tex") != null and tmi.mesh.get_faces().size() >= 46 * 2 * 2 * 3 and cuv.size() > 0 \
					and src.size.x > 1.0 and ca.size.x < src.size.x + 2.0 * reach and ca.size.x > src.size.x * 0.5:
				crowns += 1
		elif tmi.name.begins_with("Trunk"):
			n_trunk += 1
			var bkm := tmi.material_override as StandardMaterial3D
			if bkm != null and bkm.albedo_texture != null and bkm.normal_texture != null and bkm.uv1_triplanar and not bkm.uv1_world_triplanar: trunks += 1
	var lcode: String = load("res://shaders/leaf.gdshader").code
	check(lcode.contains("cull_disabled") and lcode.contains("ALPHA_SCISSOR_THRESHOLD") and lcode.contains("if (!FRONT_FACING) NORMAL = -NORMAL;"), "street leaves cut out, two-sided, and keep their outward normals on back faces")
	var ctest: MeshInstance3D = st.find_children("Crown*", "MeshInstance3D", true, false)[0]
	var cbox: AABB = ctest.get_meta("crown_box"); var cwas := ctest.get_aabb(); st._restyle(ctest)
	check(ctest.get_meta("crown_box") == cbox and ctest.get_aabb().is_equal_approx(cwas), "restyling a crown twice leaves it the same")
	# A shader that fails to compile lists no uniforms.
	for sh_u in [["leaf", ["leaf_tex", "tint"]], ["tree", ["leaf_tex", "grow", "near_cut"]], ["car", ["grow"]]]:
		var u_names: Array = load("res://shaders/%s.gdshader" % sh_u[0]).get_shader_uniform_list().map(func(d): return d["name"])
		check(sh_u[1].all(func(k): return k in u_names), "%s.gdshader compiles (%s)" % [sh_u[0], u_names])
	# The model's two box cars are replaced by shaped ones parked in their places.
	var cmm: MultiMesh = st.cars.multimesh; var parked_ok := 0; var boxes_shown := 0
	for bx in st.find_children("*", "MeshInstance3D", true, false):
		if String(bx.name).begins_with("Car") or String(bx.name).begins_with("Wheel_"): boxes_shown += int(bx.visible or not bx.has_meta("keep_hidden"))
		if not String(bx.name).begins_with("CarBody_"): continue
		# (headless Godot keeps no MultiMesh data, so the placement is checked at its source)
		for pk in st.car_data:
			var pd: Color = pk[1]
			if pd.g == 0.0 and (pk[0] * Vector3(pd.r * pd.a * 400.0, 0, 0)).distance_to(Vector3(bx.position.x, 0, bx.position.z)) < 0.01: parked_ok += 1
	check(parked_ok == 2 and boxes_shown == 0, "parked cars stand where the box cars were (%d placed, %d boxes shown)" % [parked_ok, boxes_shown])
	# The moving cars drive the street end to end, two each way, and every drawn car has its data.
	var ways := [0, 0]
	for mv in st.car_data:
		var md: Color = mv[1]
		if md.g == 0.0: continue
		var m0: Vector3 = mv[0].origin; var m1: Vector3 = mv[0] * Vector3(md.a * 400.0, 0, 0)
		if absf(m0.x + m1.x) < 0.01 and absf(absf(m1.x) - 24.0) < 0.01 and absf(absf(m0.z) - 1.3) < 0.01: ways[int(m1.x > 0.0)] += 1
	check(ways == [2, 2] and cmm.instance_count == st.car_data.size() and st.car_data.size() == 6, "two moving cars each way, every drawn car set up (%s of %d)" % [ways, cmm.instance_count])
	check(n_crown > 0 and n_trunk > 0 and crowns == n_crown and trunks == n_trunk, "street trees wear leaf-card crowns and bark (%d/%d crowns, %d/%d trunks)" % [crowns, n_crown, trunks, n_trunk])
	var lc_img: Image = (load("res://assets/textures/leaf001_cluster.png") as Texture2D).get_image()
	check(lc_img.detect_alpha() != Image.ALPHA_NONE and lc_img.has_mipmaps(), "the leaf-cluster image has a cut-out and mipmaps")
	var bm: ShaderMaterial = ShaderMaterial.new(); bm.shader = load("res://shaders/building.gdshader")
	var mcode := bm.shader.code
	var mi0 := mcode.find("M_PLASTER = vec3(")
	check(mi0 >= 0, "the building shader declares M_PLASTER")
	if mi0 >= 0:
		var mp := mcode.substr(mi0 + 17, mcode.find(")", mi0) - mi0 - 17).split(",")
		for ch in 3:
			check(mp.size() == 3 and absf(float(mp[ch]) - st.M_PLASTER[ch]) < 0.001, "the street's plaster mean matches the building shader's (channel %d)" % ch)
	# The person at the focus differs from place to place, and is the same person on a revisit.
	var Street = load("res://scripts/street_level.gd")
	var picks := {}
	for i in 40:
		var pg := Vector2(i * 1700.0, -i * 900.0)
		var k: String = Street.focus_pick(pg)
		check(Street.CAST.has(k) and Street.focus_pick(pg) == k, "a place picks one person, every time (%s)" % k)
		picks[k] = true
	check(picks.size() >= 3, "different places, different people (%s)" % [picks.keys()])
	# Every person keeps the hand on the focus once the camera is down at the hand.
	for k in Street.CAST:
		st.set_focus(k)
		for i in 30: st.animate_focus(-0.5, 0.1)
		var hand_now: Vector3 = st.person.transform * (st._live_hand() if st.focus_sk != null else st.hand_m)
		check(st.cast == k and hand_now.length() < 0.01, "%s: the hand sits on the focus (%s)" % [k, hand_now])
	# The rigged figure strolls along the sidewalk while the street is in view: the street slides
	# past her, the crowd with it, and she comes back round.
	st.set_focus("r0")
	var base: Vector3 = st.street_base
	for i in 50: st.animate_focus(1.5, 0.1)
	var moved: Vector3 = st.street.position - base
	check(moved.length() > 3.0 and moved.is_equal_approx(st.crowd.position) and absf(moved.y) < 1e-4, "she walks: the street slides by %s" % moved)
	check(st._amp > 0.5, "her legs swing while she walks")
	var far_s: float = absf(st.stroll)
	for i in 170: st.animate_focus(1.5, 0.1)
	check(absf(st.stroll) < far_s and absf(st.stroll) <= 7.0 * 1.1 + 0.01, "she turns back within her stretch (%.2f)" % st.stroll)
	# Many loops later she is still on her stretch: no drift along the street.
	st.set_focus("b"); st.set_focus("r0")
	var span := 0.0
	for i in 2200:
		st.animate_focus(1.5, 0.1)
		span = maxf(span, absf(st.stroll))
	check(span < 7.0 * 1.1 + 0.6 and absf(fposmod(st.stroll_t, 22.0)) < 0.01 and absf(st.stroll) < 0.3, "after 10 loops she is back where she started (%.2f m, widest %.2f)" % [st.stroll, span])
	# Diving mid-walk, she stops where she is: the stroll freezes and the hand stays on the focus
	# while her legs settle.
	st.set_focus("b"); st.set_focus("r0")
	for i in 30: st.animate_focus(1.5, 0.1)   # 3 s into the first walk
	check(st._amp > 0.5 and absf(st.stroll) > 2.0, "mid-walk before the dive (%.2f)" % st.stroll)
	var at_s: float = st.stroll
	var worst := 0.0
	for i in 10:
		st.animate_focus(-0.5, 0.1)
		worst = maxf(worst, (st.person.transform * st._live_hand()).length())
	# (she slows over her last step, about a third of a second, so her feet don't skate)
	check(absf(st.stroll - at_s) < 0.3 and worst < 0.01, "she stops near where she was, hand on the focus while her legs settle (%.2f m, %.4f)" % [st.stroll - at_s, worst])
	var settled: float = st.stroll
	for i in 10: st.animate_focus(-0.5, 0.1)
	check(st._amp < 0.01 and st.stroll == settled, "and stands still")
	# A new person at the same street puts the street back: no shift left from her stroll.
	st.set_focus("b")
	check(st.street.position.is_equal_approx(st.street_base) and st.crowd.position == Vector3.ZERO, "a new person brings the street back to the focus")
	# No swap mid-view: walking the road (L 1.5) keeps the person whatever the anchor's place.
	st.set_focus("r1")
	st._force = ""
	var kept0 := true
	for i in 40:
		rig0.anchor_g = Vector2(i * 1700.0, -i * 900.0)
		st.update(1.5, 1.0, 1.0, 1.0)
		kept0 = kept0 and st.cast == "r1"
	check(kept0 and st.cast == "r1", "the person stays while the street is in view (%s)" % st.cast)
	var kept := true
	for i in 20:
		rig0.anchor_g = Vector2(i * 1700.0, -i * 900.0)
		st.update(2.8, 1.0, 1.0, 1.0)
		kept = kept and st.cast == "r1"
	check(kept, "still the same person while the street fades (L 2.8)")
	# Above the street, panning picks nobody; coming down into it picks the new place's person.
	var other := Vector2.ZERO
	for i in 40:
		other = Vector2(5000.0 + i * 1700.0, i * 900.0)
		if Street.focus_pick(other) != "r1": break
	var none := true
	for i in 20:
		rig0.anchor_g = Vector2(i * 1700.0, -i * 900.0)
		st.update(3.5, 1.0, 1.0, 1.0)
		none = none and st.cast == "r1"
	check(none, "panning above the street builds no new person")
	rig0.anchor_g = other; st.update(3.5, 1.0, 1.0, 1.0); st.update(2.9, 1.0, 1.0, 1.0)
	check(st.cast == Street.focus_pick(other) and st.street.position.distance_to(st.street_base) < 0.2, "coming down into a new place brings its person (%s)" % st.cast)
	# The masks fit the rigged figure: on, it sits small on the face.
	rig0.mask_k = 1.0; st.update(1.5, 1.0, 1.0, 1.0)
	check(st.focus_mask.scale.x > 0.1 and st.focus_mask.scale.x < 0.3, "the figure's mask is on and face-sized (%s)" % st.focus_mask.scale)
	rig0.mask_k = 0.0
	# Every rigged person is the real, photographed model: body and head carry colour and normal
	# maps; the hair and lash cards are cut by alpha and drawn on both sides; one skeleton for all.
	for ri in Street.RIGS.size():
		var ped: Node3D = Street.rig_model(ri)
		var pmi: MeshInstance3D = Street._first_mesh(ped)
		var psk: Skeleton3D = ped.find_children("*", "Skeleton3D", true, false)[0]
		var ok := pmi.mesh.get_surface_count() == 3 and psk.find_bone("Bip01 R Hand") >= 0
		var hair_ok := false
		for si in pmi.mesh.get_surface_count():
			var m: BaseMaterial3D = pmi.get_active_material(si)
			if m.resource_name.ends_with("opacity"):
				hair_ok = m.transparency == BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR and m.cull_mode == BaseMaterial3D.CULL_DISABLED and m.albedo_texture != null
			else:
				ok = ok and m.albedo_texture != null and m.normal_enabled and m.normal_texture != null and m.albedo_texture.get_image().is_compressed() and m.albedo_texture.get_image().has_mipmaps()
		var ph := pmi.mesh.get_aabb().size.y
		check(ok and hair_ok and ph > 1.6 and ph < 1.95, "%s: textured (mipmapped, compressed), hair cut and two-sided, %.2f m tall" % [Street.RIGS[ri], ph])
		ped.free()
	st.queue_free(); rig0.free()
	# A roof with a courtyard: the pieces cover the ring minus the courtyard, never the courtyard.
	var City2 = load("res://scripts/city_level.gd")
	var sq := PackedVector2Array([Vector2(0, 0), Vector2(30, 0), Vector2(30, 30), Vector2(0, 30)])
	if Geometry2D.is_polygon_clockwise(sq): sq.reverse()
	var yard := PackedVector2Array([Vector2(10, 10), Vector2(10, 20), Vector2(20, 20), Vector2(20, 10)])
	var area := 0.0; var in_yard := 0; var out_wall := 0
	for pc in City2.roof_pieces([sq, yard]):
		var idx := Geometry2D.triangulate_polygon(pc)
		for k in range(0, idx.size(), 3):
			var a3: Vector2 = pc[idx[k]]; var b3: Vector2 = pc[idx[k + 1]]; var c3: Vector2 = pc[idx[k + 2]]
			area += absf((b3 - a3).cross(c3 - a3)) / 2.0
			for w in [Vector3(1, 1, 1), Vector3(4, 1, 1), Vector3(1, 4, 1), Vector3(1, 1, 4)]:
				var m3: Vector2 = (a3 * w.x + b3 * w.y + c3 * w.z) / (w.x + w.y + w.z)
				if Geometry2D.is_point_in_polygon(m3, yard): in_yard += 1
				if not Geometry2D.is_point_in_polygon(m3, sq): out_wall += 1
	check(absf(area - 800.0) < 2.0 and in_yard == 0 and out_wall == 0, "courtyard roofs leave the courtyard open (area %.1f, %d in yard, %d outside)" % [area, in_yard, out_wall])
	# The street only snaps onto a mapped road it lies on from end to end.
	var straight := PackedVector2Array([Vector2(-100, 0), Vector2(100, 0)])
	var steep := PackedVector2Array([Vector2(-30, -10), Vector2(30, 10)])
	check(City2._fits(straight, Vector2.ZERO, 4.0) and not City2._fits(steep, Vector2.ZERO, 4.0), "the hand-built road must lie along the mapped road")
	# A building with a courtyard across a tile seam, as two tiles carry it (each copy cut at its
	# own buffer): built once, in two halves that meet at the seam with no wall there, the
	# courtyard open, the halves matching.
	var west := [PackedVector2Array([Vector2(3980, 100), Vector2(4160, 100), Vector2(4160, 300), Vector2(3980, 300)]),
		PackedVector2Array([Vector2(4060, 160), Vector2(4060, 240), Vector2(4130, 240), Vector2(4130, 160)])]
	var east := [PackedVector2Array([Vector2(-64, 100), Vector2(116, 100), Vector2(116, 300), Vector2(-64, 300)]),
		PackedVector2Array([Vector2(-36, 160), Vector2(-36, 240), Vector2(34, 240), Vector2(34, 160)])]
	var st0: Dictionary = load("res://scripts/building_style.gd").STYLES.values()[0]
	var roof_a := 0.0; var seam_walls := 0; var in_court := 0
	for side in 2:
		var cp: Array = west if side == 0 else east
		var seam_x := 4096.0 if side == 0 else 0.0
		var shift := 0.0 if side == 0 else 4096.0
		for sp in OsmTiles.clip_to_tile(cp, 4096.0):
			var sv := PackedVector3Array(); var sn_ := PackedVector3Array(); var su := PackedVector2Array(); var su2 := PackedVector2Array(); var sc := PackedColorArray()
			City2._osm_building(sv, sn_, su, su2, sc, sp[0], 12.0, 0.0, Color.WHITE, st0, 1.0, sp[1])
			for ti in range(0, sv.size(), 3):
				var p0 := sv[ti]; var p1 := sv[ti + 1]; var p2 := sv[ti + 2]
				if sn_[ti] == Vector3.UP:
					roof_a += (p1 - p0).cross(p2 - p0).length() / 2.0
					var cg := Vector2(-(p0.z + p1.z + p2.z) / 3.0 + shift, (p0.x + p1.x + p2.x) / 3.0)
					if Rect2(4061, 161, 68, 78).has_point(cg): in_court += 1
				elif absf(p0.z + seam_x) < 0.01 and absf(p1.z + seam_x) < 0.01 and absf(p2.z + seam_x) < 0.01: seam_walls += 1
	check(absf(roof_a - (232.0 * 200.0 - 70.0 * 80.0)) < 2.0, "a seam building's two halves roof it once (%.0f m2)" % roof_a)
	check(seam_walls == 0 and in_court == 0, "no wall along the seam, the courtyard open (%d walls, %d in yard)" % [seam_walls, in_court])
	# A building over a four-tile corner, and one over a single seam, each grouped under a different
	# map id in every tile (as tiles do): all its pieces get one seed (one look, one stand-in height).
	for case in [[4000.0, 4000.0, 4], [4000.0, 1000.0, 2]]:
		var seeds := []
		for q in case[2]:
			var dx := 0.0 if q % 2 == 0 else -4096.0; var dy := 0.0 if q < 2 else -4096.0
			var x0: float = case[0] + dx; var y0: float = case[1] + dy
			var sq4 := PackedVector2Array([Vector2(x0, y0), Vector2(x0 + 200, y0), Vector2(x0 + 200, y0 + 200), Vector2(x0, y0 + 200)])
			var fk := {"building": {"extent": 4096.0, "features": [{"id": 1000 + q, "type": 3, "tags": {}, "geom": [sq4]}]}}
			for bl in OsmTiles.to_ground(t + Vector2i(q % 2, q / 2), fk)["buildings"]:
				seeds.append(City2.piece_seed(bl[4], true) if bl[4] != Vector2.INF else -1)
		check(seeds.size() == case[2] and seeds.count(seeds[0]) == seeds.size() and seeds[0] != -1, "a cut building's %d pieces share one seed %s" % [case[2], seeds])
	# Walking keeps to the mapped street: a 120 m road gives about 60 m each way from its middle.
	var short_rd := {"roads": [[PackedVector2Array([Vector2(-60, 0), Vector2(60, 0)]), "minor"]]}
	var sn: Array = City2._osm_snap(Vector2.ZERO - City2.ROAD_C, [short_rd])
	var lim: Vector2 = sn[1]
	check(lim.x < 70.0 and lim.y < 70.0 and lim.x + lim.y > 60.0, "walking stops where the mapped street ends (%s)" % lim)
	# An empty tile (no data sent) leaves the coast alone; a tile with data marks what it covers.
	var g_empty: Dictionary = OsmTiles.to_ground(t, {})
	var g_full: Dictionary = OsmTiles.to_ground(t, d)
	var ctr: Vector2 = (g_full["square"][0] + g_full["square"][2]) / 2.0
	var img_e := OsmTiles.raster(ctr, 300.0, 64, [g_empty]); var img_f := OsmTiles.raster(ctr, 300.0, 64, [g_full])
	check(not g_empty["has_data"] and img_e.get_pixel(32, 32).a < 0.01 and img_f.get_pixel(32, 32).a > 0.99, "an empty map tile does not turn water into land")
	# The bundled tile's features carry their map ids.
	check(d["building"]["features"][0]["id"] > 0, "map features keep their ids")
	# A straight street mapped in short pieces still takes the street.
	var pieces := PackedVector2Array()
	for k in 7: pieces.append(Vector2(-60.0 + 20.0 * k, 3.0))
	var sn2: Array = City2._osm_snap(Vector2.ZERO - City2.ROAD_C, [{"roads": [[pieces, "minor"]]}])
	check(sn2[1].x < INF, "a street mapped in 20 m pieces is used (%s)" % [sn2])
	# A street fits where the stretch round it lies along the road, not only at a vertex.
	var bent := PackedVector2Array([Vector2(-30, 30), Vector2(0, 0), Vector2(10, 0), Vector2(33, 0), Vector2(45, 0), Vector2(75, 30)])
	var sn3: Array = City2._osm_snap(Vector2.ZERO - City2.ROAD_C, [{"roads": [[bent, "minor"]]}])
	check(sn3[1].x < INF and sn3[0].x + City2.ROAD_C.x > 10.5 and sn3[0].x + City2.ROAD_C.x < 32.5, "the street is placed between a road's vertices where it fits (%s)" % [sn3])
	# A car's segment split by a seam still runs once: its start decides the tile.
	var seg := PackedVector2Array([Vector2(-18, 0), Vector2(22, 0)])
	var west_own := [PackedVector2Array([Vector2(-18, 0), Vector2(0, 0)])]; var east_own := [PackedVector2Array([Vector2(0, 0), Vector2(22, 0)])]
	var st_w := Vector2(-18, 0) + Vector2(1, 0); var st_e := Vector2(22, 0) + Vector2(-1, 0)
	check(City2._on_lines(st_w, west_own) and not City2._on_lines(st_w, east_own) and City2._on_lines(st_e, east_own) and not City2._on_lines(st_e, west_own), "each direction of a seam-split road is driven from one tile")
	# Trees and cars go only on the part of a road inside its own tile: two tiles' copies of a road,
	# cut at different buffer edges, plant the shared stretch once.
	var tg: Dictionary = OsmTiles.to_ground(t, d)
	var cut_any := false
	for rd in tg["roads"]:
		var own_len := 0.0; var all_len := 0.0
		for ln in rd[2]:
			for k in ln.size() - 1: own_len += ln[k].distance_to(ln[k + 1])
		for k in rd[0].size() - 1: all_len += rd[0][k].distance_to(rd[0][k + 1])
		if own_len < all_len - 1.0: cut_any = true
	check(cut_any, "the bundled tile's buffer roads are cut back to the tile for trees and cars")
	var spans := 0.0
	for side in 2:
		var line := PackedVector2Array([Vector2(3900, 500), Vector2(4130, 500)]) if side == 0 else PackedVector2Array([Vector2(-30, 500), Vector2(200, 500)])
		var fake := {"transportation": {"extent": 4096.0, "features": [{"type": 2, "tags": {"class": "minor"}, "geom": [line]}]}}
		var tile_g: Dictionary = OsmTiles.to_ground(t + Vector2i(side, 0), fake)
		for ln in tile_g["roads"][0][2]: spans += ln[0].distance_to(ln[ln.size() - 1])
	var m_per := (OsmTiles.to_ground(t, {"transportation": {"extent": 4096.0, "features": [{"type": 2, "tags": {"class": "minor"}, "geom": [PackedVector2Array([Vector2(0, 500), Vector2(4096, 500)])]}]}})["roads"][0][2][0] as PackedVector2Array)
	var unit := m_per[0].distance_to(m_per[1]) / 4096.0
	check(absf(spans - (196.0 + 200.0) * unit) < 0.5, "a road over a seam is planted along its length once (%.1f m vs %.1f m)" % [spans, 396.0 * unit])
	# Short mapped heights are real; only the stand-in 5 m height takes the local height.
	check(not City2._stand_in_h(3.0, false, 500.0) and City2._stand_in_h(5.0, false, 500.0) and not City2._stand_in_h(5.0, false, 40.0) and City2._stand_in_h(5.0, true, 40.0), "a 3 m garage keeps its height")
	# A refresh that would move the street, landing after the player zoomed onto it, is redone in place;
	# the move comes after zooming back out.
	Terrain.use(Terrain.build(Terrain.LAT, Terrain.LON, 0.0, 0.0))
	var c1 := Terrain.ground_of(tc.x, tc.y)
	var tl1 := {}
	for nt in City2.osm_need(c1): tl1[nt] = {}
	tl1[t] = d
	var Rig = load("res://scripts/zoom_rig.gd")
	var rig = Rig.new(); rig.cam = Camera3D.new(); root.add_child(rig.cam)
	var city = City2.new(); city.rig = rig; root.add_child(city)
	for i in 5: await process_frame   # the city's first build lands
	city.built_anchor = c1; city.osm = tl1; rig.L = 3.6
	city._stream(3.6)
	check(city._task >= 0 and city._refresh, "map data for the drawn city starts a refresh")
	rig.L = 2.0
	await _settle(city, 2.0)
	check(city.built_anchor == c1, "a refresh that would move the street under the player is dropped")
	await _settle(city, 2.0)
	check(city.built_osm and city.built_anchor == c1 and city._snap_owed, "it is rebuilt in place from the map")
	rig.L = 3.6
	await _settle(city, 3.6)
	check(city.built_anchor != c1 and not city._snap_owed, "after zooming out the street moves onto a real street")
	# A still view whose street snapped onto a road 200 m off settles: the search finds the place
	# the drawn build was asked for and starts no new build.
	var fq := Vector2(rig.world_e, -rig.world_n)
	city.built_req = city._search_centre(fq, City2.anchor_for(fq, city.built_anchor))
	city.built_anchor = city.built_req + Vector2(200.0, 0.0); city._searched_f = Vector2.INF
	city._stream(3.2)
	check(city._task < 0, "a still view does not rebuild a build it already has")
	check(OsmTiles.drawn() == false, "no map credit while nothing draws the map")
	# With the map in round the focus, a far town answer gives way to the focus itself.
	var fg2 := (fq / 100.0).round() * 100.0
	for nt in City2.osm_need(fg2): if not city.osm.has(nt): city.osm[nt] = tl1.get(nt, {})
	check(city._search_centre(fq, fq + Vector2(5000.0, 0.0)) == fg2, "the build is asked for at the focus when its map data is in")
	# A still focus whose generated-town answer is already drawn, and whose map tiles are not all in: the search finds
	# nothing. Once the last tile comes through the decoder, the same focus searches again and asks
	# for a build there.
	var fs: Vector2 = sea
	var need_s: Array = City2.osm_need(City2.focus_q(fs))
	var t_miss: Vector2i = need_s[0]
	for nt in need_s: if nt != t_miss: city.osm[nt] = {}
	city.osm.erase(t_miss)
	city._task = -1; city.built_osm = true; city._snap_owed = false
	city.built_anchor = fs + Vector2(3000.0, 0.0)
	city.built_req = City2.anchor_for(fs, city.built_anchor)   # the generated search's answer is already drawn
	rig.world_e = fs.x; rig.world_n = -fs.y; rig.world_e_t = fs.x; rig.world_n_t = -fs.y
	city._searched_f = Vector2.INF
	city._stream(3.2)
	check(city._task < 0 and city._searched_f == fs, "precondition: a search ran and found nothing (task %d, searched %s, fs %s, tb %s, anchor %s)" % [city._task, city._searched_f, fs, rig.terrain_building(), city._task_anchor])
	city._stream(3.2)
	check(city._task < 0, "precondition: the same search is not rerun")
	city._dec_queue.append([t_miss, PackedByteArray()])
	for i in 200:
		city._osm_pump(3.2)
		if city.osm.has(t_miss): break
		await process_frame
	check(city.osm.has(t_miss), "the last tile comes in through the decoder")
	city._stream(3.2)
	check(city._task >= 0 and city._task_anchor == City2.focus_q(fs), "new map tiles rerun the search at the focus")
	for i in 600:
		await process_frame
		if WorkerThreadPool.is_task_completed(city._task): break
	city._finish_task()
	rig.world_e = fq.x; rig.world_n = -fq.y
	# Zooming onto a street that needs a map build holds the zoom while the worker builds it, then
	# carries on to the zoom asked for.
	city.built_anchor = fg2 + Vector2(3000.0, 0.0); city.built_req = city.built_anchor; city.built_street = true   # an old street, far off
	rig.anchor_g = city.built_anchor; rig.anchor_ok = false
	rig.focus_lat = Terrain.lat; rig.focus_lon = Terrain.lon
	if not rig.levels.has(city): rig.levels.append(city)
	rig.world_e_t = fq.x; rig.world_n_t = -fq.y; rig.L_target = 1.0
	rig._clamp_targets()
	check(city._task >= 0 and rig.L_target == rig.HOLD_L, "a map build for the street runs on the worker while the zoom holds")
	rig.L = rig.HOLD_L   # the camera reaches the hold before the build lands
	for i in 600:
		await process_frame
		if WorkerThreadPool.is_task_completed(city._task): break
	city._finish_task()   # landing from the city's own frame, while the zoom is still held
	rig._clamp_targets()
	check(city._task < 0 and city.built_req == city._search_centre(fq, City2.nearest_street(fq)), "the held build lands (task %d, req %s, want %s, fg2 %s)" % [city._task, city.built_req, city._search_centre(fq, City2.nearest_street(fq)), fg2])
	check(rig.L_target == (1.0 if city.built_street else rig.HOLD_L), "the zoom carries on once the street is built (L %.3f, street %s)" % [rig.L_target, city.built_street])
	# A zoom into a place whose map tiles are still coming holds (for a while) rather than landing
	# on a made-up street; when they are in, it goes on.
	var far_f: Vector2 = fq + Vector2(20000.0, 0.0)
	for nt in City2.osm_need(City2.focus_q(far_f)): city.osm.erase(nt)
	city.wants_map = true; city._dive_since = -1
	rig.L = 3.6
	city.built_anchor = far_f; city.built_req = far_f; city.built_street = true; city.built_osm = false
	var held: bool = not city.settle_anchor(far_f, 50.0)
	check(held and city.settle_waiting and city.pending(), "a zoom onto a generated street whose map is still loading waits for it")
	for nt in City2.osm_need(City2.focus_q(far_f)): city.osm_bad[nt] = true
	check(not city.pending(), "the wait ends as soon as the tiles are settled")
	for nt in City2.osm_need(City2.focus_q(far_f)): city.osm_bad.erase(nt)
	city._dive_since -= City2.DIVE_WAIT_MS + 1
	check(not city.pending(), "the wait for map data is bounded")
	rig.L = 2.0
	check(city.settle_anchor(far_f, 50.0), "a street the player is already on is not held or moved")
	city.wants_map = false; city._dive_since = -1
	# A dive over a place with no generated street (a road only the map knows) waits for the map too.
	city.wants_map = true; city._dive_since = -1; rig.L = 3.6; city.built_osm = false
	var sea_f: Vector2 = sea
	for nt in City2.osm_need(City2.focus_q(sea_f)): city.osm.erase(nt); city.osm_bad.erase(nt)
	check(not city.settle_anchor(sea_f, 50.0) and city.settle_waiting, "a dive where only the map may have a road waits for it")
	# ... and after panning away from a city already drawn from map data.
	city._dive_since = -1; city.built_osm = true; city.built_anchor = fq; city.built_street = true
	check(not city.settle_anchor(sea_f, 50.0) and city.settle_waiting, "after a pan from a mapped city, a dive still waits for the new place's map")
	# A generated street whose map tiles have all come in is rebuilt from the map on the way down.
	var rc: Vector2 = City2.focus_q(far_f)   # away from home: home keeps its modelled street
	for nt in City2.osm_need(rc): city.osm[nt] = {}
	city._dive_since = -1; city.built_osm = false; city.built_anchor = rc; city.built_req = rc; city.built_street = true; rig.L = 3.6
	check(not city.settle_anchor(rc, 50.0) and city._task >= 0, "a generated street is rebuilt from the map once its tiles are in")
	for i in 600:
		await process_frame
		if WorkerThreadPool.is_task_completed(city._task): break
	city._finish_task()
	check(city.built_osm, "the rebuild is drawn from the map")
	# A road right where the street was asked for counts as found.
	var at_c := {"roads": [[PackedVector2Array([Vector2(-100, 0), Vector2(100, 0)]), "minor"]]}
	check(City2.street_found(City2._osm_snap(Vector2.ZERO - City2.ROAD_C, [at_c])), "a road right at the asked-for spot is a street")
	# A held zoom does not resume while a new field is still building.
	rig._resume_L = 1.0; rig.L_target = rig.HOLD_L; var keep_lat: float = rig.focus_lat; rig.focus_lat = keep_lat + 1.0
	rig._clamp_targets()
	check(rig.L_target == rig.HOLD_L, "a held zoom waits for a new field before resuming")
	rig.focus_lat = keep_lat; rig._resume_L = INF; rig.L_target = 3.6
	city.wants_map = false; city._dive_since = -1
	# Downloads: a tile that arrives is cached and decoded; a 204 (nothing mapped) is cached as empty;
	# a failed one is marked missing; a TileJSON without tiles turns the map off.
	var ht := Vector2i(1, 1); var hpath := ProjectSettings.globalize_path(OsmTiles.cache_path(ht))
	var had_h := FileAccess.file_exists(hpath); var keep_h := FileAccess.get_file_as_bytes(hpath) if had_h else PackedByteArray()
	city._dec_queue.clear(); city.osm_bad.erase(ht)
	city._http_tile = ht; city._on_http(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(), PackedByteArray([1, 2, 3]))
	check(city._dec_queue.size() == 1 and city._dec_queue[0][0] == ht and FileAccess.get_file_as_bytes(hpath) == PackedByteArray([1, 2, 3]) and city._http_tile == Vector2i(-2, -2), "a downloaded tile is cached and queued")
	city._dec_queue.clear()
	city._http_tile = ht; city._on_http(HTTPRequest.RESULT_SUCCESS, 204, PackedStringArray(), PackedByteArray())
	check(city._dec_queue.size() == 1 and FileAccess.file_exists(hpath) and FileAccess.get_file_as_bytes(hpath).is_empty(), "a 204 tile is kept as an empty tile")
	check(OsmTiles.decode(PackedByteArray()).is_empty(), "an empty tile decodes to no layers")
	city._dec_queue.clear()
	city._http_tile = ht; city._on_http(HTTPRequest.RESULT_TIMEOUT, 0, PackedStringArray(), PackedByteArray())
	check(city.osm_bad.has(ht) and city._dec_queue.is_empty(), "a failed download is marked missing")
	city.osm_bad.erase(ht)
	if had_h: var fh := FileAccess.open(hpath, FileAccess.WRITE); fh.store_buffer(keep_h); fh.close()
	else: DirAccess.remove_absolute(hpath)
	var off0: bool = city._osm_off; var url0: String = city._osm_url
	var tj_real := ProjectSettings.globalize_path(OsmTiles.CACHE.path_join("tilejson.json"))
	var had_tj := FileAccess.file_exists(tj_real); var keep_tj := FileAccess.get_file_as_string(tj_real) if had_tj else ""
	city._osm_off = false; city._http_tile = Vector2i(-1, -1); city._on_http(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(), "{\"tiles\": []}".to_utf8_buffer())
	check(city._osm_off, "a TileJSON with no tiles turns the map off")
	city._osm_off = false; city._http_tile = Vector2i(-1, -1); city._on_http(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(), "{\"tiles\": [\"https://t/{z}/{x}/{y}.pbf\"]}".to_utf8_buffer())
	check(not city._osm_off and city._osm_url == "https://t/{z}/{x}/{y}.pbf", "a TileJSON gives the tile address")
	city._osm_off = off0; city._osm_url = url0
	if had_tj: var ftj := FileAccess.open(tj_real, FileAccess.WRITE); ftj.store_string(keep_tj); ftj.close()
	elif FileAccess.file_exists(tj_real): DirAccess.remove_absolute(tj_real)
	# A big park whose first corner is far off still plants trees at the street inside it.
	check(City2.park_near(Rect2(Vector2(-3000, -3000), Vector2(6000, 6000)), Vector2.ZERO) and not City2.park_near(Rect2(Vector2(5000, 5000), Vector2(10, 10)), Vector2.ZERO), "a park counts by its whole area")
	# A held dive that moves to another spot waits for the new spot's map, not the old one's.
	city.wants_map = true; city._dive_since = -1; city.built_osm = false; rig.L = 3.6
	var spot2: Vector2 = sea_f + Vector2(5000.0, 0.0)
	for nt in City2.osm_need(City2.focus_q(spot2)): city.osm.erase(nt); city.osm_bad.erase(nt)
	city.settle_anchor(sea_f, 50.0)
	for nt in City2.osm_need(City2.focus_q(sea_f)): city.osm[nt] = {}   # the first spot's tiles land
	check(not city.settle_anchor(spot2, 50.0) and city.settle_waiting and city._dive_f == spot2, "a dive moved to a new spot waits for that spot's map")
	city.wants_map = false; city._dive_since = -1
	# While a download is in flight, cached tiles further down the list still go to the decoder.
	var was_off: bool = city._osm_off; var was_ba: Vector2 = city.built_anchor
	city._osm_off = false; city.built_anchor = sea_f; rig.world_e = sea_f.x; rig.world_n = -sea_f.y
	var nd: Array = City2.osm_need(sea_f)
	for nt in nd: city.osm.erase(nt); city.osm_bad.erase(nt)
	var cached_t: Vector2i = nd[nd.size() - 1]; var cpath := ProjectSettings.globalize_path(OsmTiles.cache_path(cached_t))
	var had_file := FileAccess.file_exists(cpath)
	DirAccess.make_dir_recursive_absolute(cpath.get_base_dir())
	if not had_file: var fw := FileAccess.open(cpath, FileAccess.WRITE); fw.store_buffer(PackedByteArray([0])); fw.close()
	for nt in nd: if nt != cached_t and FileAccess.file_exists(ProjectSettings.globalize_path(OsmTiles.cache_path(nt))): city.osm[nt] = {}
	city._dec_queue.clear(); city._http_tile = Vector2i(-1, -1)   # the TileJSON is still loading
	city._osm_queue(nd)
	check(city._dec_queue.any(func(e): return e[0] == cached_t), "a cached tile is decoded while a download is in flight")
	if not had_file: DirAccess.remove_absolute(cpath)
	city._dec_queue.clear(); city._http_tile = Vector2i(-2, -2); city._osm_off = was_off; city.built_anchor = was_ba
	# Decoded tiles are capped as they come in; tiles round the drawn city stay.
	for k in 40: city.osm[Vector2i(100000 + k, 0)] = {}
	for nt in City2.osm_need(city.built_anchor): city.osm[nt] = {}
	city._osm_evict()
	check(city.osm.size() <= city.osm_cap() and city.osm_cap() < 60 and City2.osm_need(city.built_anchor).all(func(nt): return city.osm.has(nt)), "decoded tiles are capped (%d), the drawn city's kept" % city.osm.size())
	# 24h TileJSON disk cache + stale CDN URL invalidation + bounded LRU user://osm/*.pbf cache.
	var tdir := "user://osm_test_%d" % Time.get_ticks_usec()
	var tdir_abs := ProjectSettings.globalize_path(tdir)
	DirAccess.make_dir_recursive_absolute(tdir_abs)
	var tj_path := tdir.path_join(City2.OSM_TILEJSON_FILE)
	var now_u := 1700000000
	City2.write_tilejson_cache(tj_path, "https://cdn.example/{z}/{x}/{y}.pbf", now_u)
	check(City2.read_tilejson_cache(tj_path, now_u + 100) == "https://cdn.example/{z}/{x}/{y}.pbf", "fresh tilejson.json (<24h) with https + {z}/{x}/{y} is accepted")
	check(City2.read_tilejson_cache(tj_path, now_u + 86400) == "", "expired tilejson.json (>=24h) is rejected")
	City2.write_tilejson_cache(tj_path, "http://insecure/{z}/{x}/{y}.pbf", now_u)
	check(City2.read_tilejson_cache(tj_path, now_u + 10) == "https://cdn.example/{z}/{x}/{y}.pbf", "non-https tilejson URL is rejected and not overwritten")
	var fbad := FileAccess.open(tj_path, FileAccess.WRITE); fbad.store_string(JSON.stringify({"url": "https://cdn.example/{z}/{x}.pbf", "fetched_at": now_u})); fbad.close()
	check(City2.read_tilejson_cache(tj_path, now_u + 10) == "", "tilejson URL missing {y} is rejected")
	City2.write_tilejson_cache(tj_path, "https://cdn.example/{z}/{x}/{y}.pbf", now_u)
	var keep_dir: String = city._osm_cache_dir
	city._osm_cache_dir = tdir
	city._osm_url = ""; city._osm_url_from_cache = false; city._osm_url_refreshed = false; city._osm_off = false
	city._load_tilejson_cache(now_u + 60)
	check(city._osm_url == "https://cdn.example/{z}/{x}/{y}.pbf" and city._osm_url_from_cache and not city._osm_url_refreshed, "startup loader marks _osm_url as loaded from cache")
	for scode in [401, 403, 404, 410]:
		City2.write_tilejson_cache(tj_path, "https://stale.example/{z}/{x}/{y}.pbf", now_u)
		city._load_tilejson_cache(now_u + 60)
		var st_tile := Vector2i(77, scode)
		city.osm_bad.erase(st_tile); city._osm_off = false; city._http_tile = st_tile
		city._on_http(HTTPRequest.RESULT_SUCCESS, scode, PackedStringArray(), PackedByteArray())
		check(not FileAccess.file_exists(tj_path) and city._osm_url == "" and not city._osm_url_from_cache and city._osm_url_refreshed and not city.osm_bad.has(st_tile), "HTTP %d invalidates cached tilejson.json once" % scode)
	# A second 404 after already refreshing once this session does not loop or clear again.
	city._osm_url = "https://fresh.example/{z}/{x}/{y}.pbf"; city._osm_url_from_cache = false; city._osm_url_refreshed = true
	var st2 := Vector2i(78, 404)
	city.osm_bad.erase(st2); city._http_tile = st2
	city._on_http(HTTPRequest.RESULT_SUCCESS, 404, PackedStringArray(), PackedByteArray())
	check(city.osm_bad.has(st2) and city._osm_url == "https://fresh.example/{z}/{x}/{y}.pbf", "tile failure after session refresh marks osm_bad without infinite refresh")
	# Bounded LRU disk cache on *.pbf only; skips active & queued tiles; preserves tilejson.json and non-.pbf files.
	check(City2.OSM_DISK_MAX_FILES == 250 and City2.OSM_DISK_MAX_BYTES == 64 * 1024 * 1024, "OSM disk caps match 250 files / 64 MiB")
	City2.write_tilejson_cache(tj_path, "https://keep.example/{z}/{x}/{y}.pbf", now_u)
	var note_path := tdir.path_join("notes.txt")
	var fn := FileAccess.open(note_path, FileAccess.WRITE); fn.store_string("keep"); fn.close()
	var active_tiles: Dictionary = city._osm_active()
	var active_t: Vector2i = active_tiles.keys()[0] if not active_tiles.is_empty() else Vector2i(0, 0)
	var queued_t := Vector2i(9001, 9001)
	city._dec_queue.clear(); city._dec_queue.append([queued_t, PackedByteArray([1])])
	# Write in reverse tile order with strictly increasing mtimes so mtime (not filename) governs eviction.
	var lru_tiles := [active_t, queued_t, Vector2i(9005, 4), Vector2i(9004, 3), Vector2i(9003, 2), Vector2i(9002, 1)]
	for idx in lru_tiles.size():
		var pbf: String = city._osm_cache_path(lru_tiles[idx])
		var fp := FileAccess.open(pbf, FileAccess.WRITE)
		var buf := PackedByteArray(); buf.resize(512); fp.store_buffer(buf); fp.close()
		OS.execute("touch", ["-t", "2026010100%02d" % idx, ProjectSettings.globalize_path(pbf)])
	var ev_count: int = city._osm_disk_evict(3, 1024 * 1024)
	check(ev_count == 3, "disk eviction trims 6 pbfs down to cap 3 (evicted %d)" % ev_count)
	check(FileAccess.file_exists(tj_path) and FileAccess.file_exists(note_path), "disk eviction never deletes tilejson.json or non-.pbf files")
	check(FileAccess.file_exists(city._osm_cache_path(active_t)) and FileAccess.file_exists(city._osm_cache_path(queued_t)), "disk eviction skips tiles in _osm_active() and _dec_queue")
	check(not FileAccess.file_exists(city._osm_cache_path(Vector2i(9005, 4))) and not FileAccess.file_exists(city._osm_cache_path(Vector2i(9004, 3))) and not FileAccess.file_exists(city._osm_cache_path(Vector2i(9003, 2))) and FileAccess.file_exists(city._osm_cache_path(Vector2i(9002, 1))), "disk eviction removes oldest mtime unprotected pbfs first")
	# Byte cap check: 3 remaining files * 512 B = 1536 B; capping at 1100 B evicts oldest unprotected (9002, 1).
	var ev_bytes: int = city._osm_disk_evict(250, 1100)
	check(ev_bytes == 1 and not FileAccess.file_exists(city._osm_cache_path(Vector2i(9002, 1))) and FileAccess.file_exists(city._osm_cache_path(active_t)) and FileAccess.file_exists(city._osm_cache_path(queued_t)), "disk eviction enforces byte cap while protecting active/queued tiles")
	# Clean up isolated test cache dir
	var dclean := DirAccess.open(tdir_abs)
	if dclean:
		dclean.list_dir_begin()
		while true:
			var df := dclean.get_next()
			if df == "": break
			if not dclean.current_is_dir(): DirAccess.remove_absolute(tdir_abs.path_join(df))
		dclean.list_dir_end()
		DirAccess.remove_absolute(tdir_abs)
	city._dec_queue.clear(); city._osm_cache_dir = keep_dir
	if city._task >= 0:
		for i in 600:
			await process_frame
			if WorkerThreadPool.is_task_completed(city._task): break
		city._finish_task()
	city.free(); rig.cam.free(); rig.free()
	print("osm_tests: ", "PASS" if fails == 0 else "%d FAILED" % fails)
	quit(1 if fails else 0)
