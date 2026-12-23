class_name Furniture
## What stands about on a city pavement besides the photographed pieces (Facade.prop_mesh): bicycles locked to racks,
## parking meters, news boxes, planters by the doors, shops' chalk boards and rails round the street trees.
## Metres, painted by vertex colour; X runs along the kerb, +Z away from the road.

const KINDS := ["bike", "meter", "news", "planter", "board", "guard"]

static func mesh(kind: String) -> ArrayMesh:
	var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var rng := RandomNumberGenerator.new(); rng.seed = hash(kind)
	var box := func(at: Vector3, size: Vector3, col: Color, turn := Basis()) -> void:
		var m := BoxMesh.new(); m.size = size; ZoomLevel.add_prim(st, m, Transform3D(turn, at), col)
	var tube := func(a: Vector3, b: Vector3, r: float, col: Color, sides := 6) -> void:
		var m := CylinderMesh.new(); m.top_radius = r; m.bottom_radius = r; m.height = a.distance_to(b); m.radial_segments = sides; m.rings = 0
		var y := (b - a).normalized(); var x := y.cross(Vector3.RIGHT if absf(y.x) < 0.9 else Vector3.BACK).normalized()
		ZoomLevel.add_prim(st, m, Transform3D(Basis(x, y, x.cross(y)), (a + b) * 0.5), col)
	var ring := func(at: Vector3, r0: float, r1: float, col: Color, sides := 6) -> void:   # standing upright, seen from the side
		var m := TorusMesh.new(); m.inner_radius = r0; m.outer_radius = r1; m.rings = 28; m.ring_segments = sides
		ZoomLevel.add_prim(st, m, Transform3D(Basis(Vector3.RIGHT, PI * 0.5), at), col)
	var steel := Color(0.34, 0.35, 0.36); var iron := Color(0.035, 0.037, 0.04); var rubber := Color(0.025, 0.025, 0.027)
	match kind:
		"bike":
			for x in [-0.36, 0.36]: tube.call(Vector3(x, 0.0, 0.0), Vector3(x, 0.74, 0.0), 0.024, steel, 8)
			tube.call(Vector3(-0.3, 0.86, 0.0), Vector3(0.3, 0.86, 0.0), 0.024, steel, 8)
			for x in [-1.0, 1.0]: tube.call(Vector3(x * 0.36, 0.73, 0.0), Vector3(x * 0.29, 0.865, 0.0), 0.024, steel, 8)
			for k in 2:   # one leant on either side
				var z := 0.13 if k == 0 else -0.13; var o := Vector3(-0.1 if k == 0 else 0.16, 0.0, z); var way := 1.0 if k == 0 else -1.0
				var paint := Color(0.36, 0.045, 0.035) if k == 0 else Color(0.03, 0.10, 0.17)
				var p := func(x: float, y: float, dz := 0.0) -> Vector3: return o + Vector3(x * way, y, dz)
				for x in [-0.52, 0.52]:
					ring.call(p.call(x, 0.34), 0.31, 0.345, rubber); ring.call(p.call(x, 0.34), 0.297, 0.313, steel, 4)
					tube.call(p.call(x, 0.34, -0.045), p.call(x, 0.34, 0.045), 0.022, steel)
				var seat: Vector3 = p.call(-0.2, 0.83); var head: Vector3 = p.call(0.33, 0.86); var crank: Vector3 = p.call(-0.06, 0.29); var fork: Vector3 = p.call(0.36, 0.70)
				for t in [[seat, head], [crank, fork], [crank, seat], [fork, head]]: tube.call(t[0], t[1], 0.017, paint)
				for dz in [-0.035, 0.035]:
					tube.call(p.call(-0.52, 0.34, dz), p.call(-0.19, 0.78, dz * 0.4), 0.009, paint); tube.call(p.call(-0.52, 0.34, dz), p.call(-0.06, 0.29, dz), 0.011, paint)
					tube.call(p.call(0.52, 0.34, dz), p.call(0.36, 0.72, dz * 0.8), 0.012, paint)
				tube.call(seat, p.call(-0.235, 0.96), 0.013, steel); box.call(p.call(-0.23, 0.985), Vector3(0.26, 0.05, 0.13), iron)
				tube.call(head, p.call(0.315, 0.99), 0.013, steel); tube.call(p.call(0.33, 0.995, -0.27), p.call(0.33, 0.995, 0.27), 0.012, iron)
				for dz in [-0.24, 0.24]: tube.call(p.call(0.33, 0.995, dz - 0.05), p.call(0.33, 0.995, dz + 0.05), 0.018, iron)
				ring.call(p.call(-0.06, 0.29, 0.05), 0.075, 0.095, steel, 4)
				tube.call(p.call(-0.06, 0.29, 0.06), p.call(0.05, 0.16, 0.06), 0.01, steel); box.call(p.call(0.05, 0.155, 0.1), Vector3(0.09, 0.02, 0.07), iron)
		"meter":
			box.call(Vector3(0, 0.03, 0), Vector3(0.40, 0.06, 0.34), steel); box.call(Vector3(0, 0.78, 0), Vector3(0.31, 1.45, 0.25), Color(0.085, 0.10, 0.105))
			box.call(Vector3(0, 1.17, -0.128), Vector3(0.19, 0.13, 0.012), Color(0.23, 0.29, 0.25)); box.call(Vector3(0, 0.98, -0.128), Vector3(0.21, 0.12, 0.012), steel)
			box.call(Vector3(0.05, 0.80, -0.128), Vector3(0.09, 0.035, 0.014), iron); box.call(Vector3(0, 0.52, -0.128), Vector3(0.16, 0.10, 0.012), iron)
			box.call(Vector3(0, 1.36, -0.128), Vector3(0.26, 0.10, 0.012), Color(0.03, 0.12, 0.36)); tube.call(Vector3(0, 1.5, 0), Vector3(0, 1.74, 0), 0.018, steel)
			box.call(Vector3(0, 1.76, 0), Vector3(0.28, 0.02, 0.24), Color(0.02, 0.025, 0.05), Basis(Vector3.RIGHT, 0.35))
		"news":
			var cols := [Color(0.42, 0.03, 0.025), Color(0.025, 0.10, 0.32), Color(0.50, 0.50, 0.47)]
			for i in 3:
				var x := (i - 1) * 0.47; var c: Color = cols[i]; var tall := 0.98 + 0.07 * (i % 2)
				box.call(Vector3(x, 0.09, 0), Vector3(0.34, 0.18, 0.32), iron); box.call(Vector3(x, 0.18 + tall * 0.4, 0), Vector3(0.42, tall * 0.8, 0.40), c)
				box.call(Vector3(x, 0.2 + tall * 0.8, 0.015), Vector3(0.44, 0.03, 0.45), c * 0.8)
				box.call(Vector3(x, 0.71, 0.203), Vector3(0.33, 0.31, 0.012), Color(0.05, 0.055, 0.06)); box.call(Vector3(x, 0.68, 0.211), Vector3(0.25, 0.21, 0.006), Color(0.52, 0.51, 0.47))
				box.call(Vector3(x, 0.75, 0.215), Vector3(0.21, 0.03, 0.004), Color(0.07, 0.07, 0.08)); box.call(Vector3(x - 0.05, 0.66, 0.215), Vector3(0.10, 0.09, 0.004), Color(0.28, 0.25, 0.22))
				box.call(Vector3(x, 0.50, 0.215), Vector3(0.22, 0.025, 0.03), steel); box.call(Vector3(x, 0.36, 0.203), Vector3(0.34, 0.10, 0.008), c * 1.5)
		"planter":
			box.call(Vector3(0, 0.25, 0), Vector3(0.86, 0.5, 0.36), Color(0.055, 0.05, 0.045))
			for y in [0.02, 0.48]: box.call(Vector3(0, y, 0), Vector3(0.92, 0.05, 0.42), Color(0.075, 0.068, 0.06))
			box.call(Vector3(0, 0.495, 0), Vector3(0.82, 0.03, 0.32), Color(0.045, 0.032, 0.022))
			for i in 900:   # leaves, thickest in the middle, a few in flower
				var a := rng.randf() * TAU; var y := pow(rng.randf(), 0.8); var w := sqrt(rng.randf()) * (1.0 - 0.45 * y * y)
				var at := Vector3(cos(a) * w * 0.44, 0.5 + y * 0.52, sin(a) * w * 0.23); var out := Vector3(at.x, (y - 0.3) * 0.5, at.z * 2.0).normalized()
				var t := out.cross(Vector3.UP.rotated(out, rng.randf() * TAU)).normalized(); var b := out.cross(t); var l := rng.randf_range(0.028, 0.05)
				var tip := (t + out * 0.5).normalized() * l; var c := Color(0.035, 0.085, 0.022).lerp(Color(0.10, 0.17, 0.045), rng.randf() * (0.35 + 0.65 * y))
				if rng.randf() < 0.07 and y > 0.45: c = Color(0.62, 0.20, 0.24); tip *= 0.6
				for q in [at, at + tip * 0.5 + b * l * 0.32, at + tip, at, at + tip, at + tip * 0.5 - b * l * 0.32]: st.set_color(c * (0.55 + 0.45 * y)); st.set_normal((out + Vector3.UP * 0.4).normalized()); st.add_vertex(q)
		"board":
			for s in [-1.0, 1.0]:
				var lean := Basis(Vector3.RIGHT, -0.2 * s); var mid := Vector3(0, 0.47, 0.105 * s)
				for f in [[Vector3(0, 0, 0), Vector3(0.52, 0.86, 0.018), Color(0.03, 0.034, 0.033)], [Vector3(-0.27, 0, 0), Vector3(0.045, 0.94, 0.032), Color(0.20, 0.12, 0.065)], [Vector3(0.27, 0, 0), Vector3(0.045, 0.94, 0.032), Color(0.20, 0.12, 0.065)],
						[Vector3(0, 0.44, 0), Vector3(0.56, 0.045, 0.03), Color(0.20, 0.12, 0.065)], [Vector3(0, -0.36, 0), Vector3(0.56, 0.045, 0.03), Color(0.20, 0.12, 0.065)]]: box.call(mid + lean * f[0], f[1], f[2], lean)
				var y := 0.33
				for i in 6:   # chalk writing, as it looks from across the pavement
					var big := i == 0; var x := -0.2; var ink := Color(0.62, 0.62, 0.58) if i != 3 else Color(0.60, 0.42, 0.16)
					while x < (0.18 if not big else 0.14):
						var w := rng.randf_range(0.03, 0.09); box.call(mid + lean * Vector3((x + w * 0.5) * s, y, 0.0105 * s), Vector3(w, 0.055 if big else 0.02, 0.002), ink, lean); x += w + 0.02
					y -= 0.13 if big else 0.095
		"guard":
			for sd in 3:   # open towards the road, so car doors clear it
				var turn := Basis(Vector3.UP, [0.0, PI * 0.5, -PI * 0.5][sd])
				for y in [0.12, 0.42]: tube.call(turn * Vector3(-0.68, y, 0.68), turn * Vector3(0.68, y, 0.68), 0.011, iron)
				for i in 10: var x := -0.68 + i * 1.36 / 9.0; tube.call(turn * Vector3(x, 0.0, 0.68), turn * Vector3(x, 0.47 if i % 9 > 0 else 0.56, 0.68), 0.008 if i % 9 > 0 else 0.016, iron, 5)
	st.index()
	var out := st.commit(); var m := StandardMaterial3D.new(); m.vertex_color_use_as_albedo = true; m.roughness = 0.55; m.metallic = 0.0
	if kind == "planter": m.cull_mode = BaseMaterial3D.CULL_DISABLED; m.roughness = 0.85
	out.surface_set_material(0, m)
	return out
