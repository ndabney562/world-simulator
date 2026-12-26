extends SceneTree
## Two rules of a believable street: a shop never repeats a near neighbour's sign, and nobody near the person in view is their double.
var fails := 0
func check(ok: bool, what: String) -> void:
	if not ok: fails += 1; print("FAIL: ", what)

func _initialize() -> void:
	# A window's room and curtains must not change as the view moves: nothing random may come from where a bay is in the world.
	for line in FileAccess.get_file_as_string("res://shaders/facade.gdshader").split("\n"):
		if line.strip_edges().begins_with("rnd ="): check(not line.get_slice("//", 0).contains("MODEL_MATRIX"), "a window keeps its room as the view moves")
	var rng := RandomNumberGenerator.new(); var same := 0; var signs := {}
	for street in 20:
		rng.seed = street; var trades := []
		for k in 12:
			var id: float = Facade._trade(rng, Vector2(k * 6.0, 0.0), trades); signs[Facade.sign_of(id)] = true
			check(id >= 0.0 and id <= 1.0, "a trade's number fits a colour (%.3f)" % id)
		for i in trades.size():
			for j in i:
				if (trades[i][0] as Vector2).distance_to(trades[j][0]) < Facade.SIGN_R and trades[i][1] == trades[j][1]: same += 1
	check(same == 0, "no shop has the sign of another within 45 m (%d do)" % same)
	check(signs.size() >= 12, "most signs are used (%d of 16)" % signs.size())
	# What a shop sells decides its window, and each window can be had.
	for want in 4:
		var trades := []
		for k in 3: check(Facade.window_of(Facade._trade(rng, Vector2(k * 6.0, 0.0), trades, want)) == want, "a shop of kind %d has its own goods in the window" % want)
	# Real shops go on the wall they open onto: the street side of their own house, in their order along it.
	var ring := PackedVector2Array([Vector2(0, 0), Vector2(0, 12), Vector2(24, 12), Vector2(24, 0)])   # outward is (d.y, -d.x)
	var house := [[[ring], 14.0, 0.0, Color(0.5, 0.3, 0.2, 0.9)], Rect2(0, 0, 24, 12)]
	var road := func(g: Vector2) -> float: return absf(g.y + 4.0)   # a kerb along y = -4
	var shops := [[Vector2(18, 3), "Second", 0], [Vector2(4, 3), "First", 1], [Vector2(500, 3), "Far away", 1], [Vector2(10, 200), "No house near", 1]]
	var got := Facade._fronts([house], Vector2(12, -2), road, shops)
	check(got["count"] == 2 and got.has(0) and got[0].size() == 1 and got[0].has(3), "both shops, and only they, open onto the street wall (%s)" % got)
	var bays := Facade._let(got[0][3] if got.has(0) and got[0].has(3) else [], 8, 3.0, 0.0); var seen := []
	for b in bays: if b != null and (seen.is_empty() or seen[-1] != b[0][1]): seen.append(b[0][1])
	check(bays.size() == 8 and bays.count(null) == 4 and seen == ["Second", "First"], "two bays each, in order along the wall (%s)" % [seen])
	check(Facade._let([[1.0, shops[0]], [2.0, shops[1]], [3.0, shops[2]]], 2, 3.0, 0.0).count(null) == 0, "more shops than bays: every bay is let, none twice over")
	# Names are drawn in their own place on the sheet, and stay inside it.
	var sheet := Signs.sheet([["Saifee Hardware", 2], ["A name far too long for any sign board that was ever put up over a shop in the whole of the city", 0]])
	var inked := [0, 0, 0]
	for y in range(0, 128): for x in range(0, 2048, 2): if sheet.get_pixel(x, y).r > 0.5: inked[2 if y >= 64 else x / 1024] += 1
	check(inked[0] > 500 and inked[1] > 500 and inked[2] == 0 and sheet.has_mipmaps(), "each name keeps to its own slot (%s)" % [inked])
	# Ten of each kind of person, all of them within reach of the one in view, some walking a whole block past them.
	var City = load("res://scripts/city_level.gd"); var city = City.new(); city.unit_m = 10.0
	var kinds := 5; var nodes: Array[MultiMeshInstance3D] = []; var meshes := []; var xf: Array[Transform3D] = []; var cd := PackedColorArray()
	for i in kinds * 2: nodes.append(MultiMeshInstance3D.new()); meshes.append(BoxMesh.new())
	for i in kinds * 10:
		var walks := i % 3 == 0
		xf.append(Transform3D(Basis.IDENTITY, Vector3(0.2, 0.0, -9.0) if walks else Vector3(0.5 + i * 0.02, 0.0, 0.0))); cd.append(Color(0.1, 0.6, 0.5, 1.8 if walks else 0.0))
	city._split(meshes, nodes, xf, cd, Vector3.ZERO, kinds, 2)
	var all := 0
	for n in nodes: all += n.multimesh.instance_count
	check(nodes[2].multimesh.instance_count == 0 and nodes[2 + kinds].multimesh.instance_count == 0, "nobody whose way passes the person in view is their double")
	check(all == kinds * 10, "everyone is still there (%d)" % all)
	for n in nodes: n.free()
	city.free()
	# The stone base is closed at both ends, facing out, or its hollow shows beside a shop.
	var kit: Node = load("res://assets/kit/facade.glb").instantiate(); var arr := Facade._capped((kit.find_child("base", true, false) as MeshInstance3D).mesh).surface_get_arrays(0); kit.free()
	var ends := {-1.0: 0, 1.0: 0}; var ix: PackedInt32Array = arr[Mesh.ARRAY_INDEX]; var vs: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
	for i in range(0, ix.size(), 3):
		var out := (vs[ix[i + 2]] - vs[ix[i]]).cross(vs[ix[i + 1]] - vs[ix[i]]).normalized()   # fronts run clockwise
		if absf(out.x) > 0.9 and signf(out.x) == signf(vs[ix[i]].x + 1.5): ends[signf(out.x)] += 1
	check(ends[-1.0] == 2 and ends[1.0] == 2, "the stone base has both its ends (%s)" % ends)
	print("shops_and_crowd_tests: ", "PASS" if fails == 0 else "%d FAILED" % fails)
	quit(1 if fails else 0)
