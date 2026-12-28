extends SceneTree

# Members, not locals: a lambda only gets a copy of a local number, so failures were never counted.
var passed := 0
var failed := 0

func _init() -> void:
	var check := func(cond: bool, msg: String) -> void:
		if cond:
			print("  ok   " + msg)
			passed += 1
		else:
			print("  FAIL " + msg)
			failed += 1

	check.call(Terrain.EXTENT == 100000.0, "Terrain.EXTENT is 100000.0")
	check.call(Terrain.N == 512, "Terrain.N is 512")
	var v1 := Terrain.to_local(Vector2(10.0, 20.0), 5.0)
	check.call(v1 == Vector3(20.0, 5.0, -10.0), "Terrain.to_local maps (east, south, h) -> (south, h, -east)")
	var l1 := Terrain.land(Vector2.ZERO)
	var l2 := Terrain.land(Vector2.ZERO)
	check.call(is_finite(l1) and l1 == l2, "Terrain.land(0,0) is deterministic and finite")
	var p1 := Terrain.park(Vector2(500.0, -300.0))
	var p2 := Terrain.park(Vector2(500.0, -300.0))
	check.call(is_finite(p1) and p1 == p2, "Terrain.park is deterministic and finite")
	if failed > 0:
		print("terrain_contract_tests: FAIL (%d failed)" % failed)
		quit(1)
	else:
		print("terrain_contract_tests: PASS (%d passed)" % passed)
		quit(0)
