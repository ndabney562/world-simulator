extends SceneTree
## Two rules of a believable street: a shop never repeats a near neighbour's sign, and nobody near the person in view is their double.
var fails := 0
func check(ok: bool, what: String) -> void:
	if not ok: fails += 1; print("FAIL: ", what)

func _initialize() -> void:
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
	print("shops_and_crowd_tests: ", "PASS" if fails == 0 else "%d FAILED" % fails)
	quit(1 if fails else 0)
