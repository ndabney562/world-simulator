class_name Furniture
## What stands about on a city pavement besides the photographed pieces (Facade.prop_mesh): bicycles locked to racks,
## parking meters, news boxes, planters by the doors, shops' chalk boards and rails round the street trees.
## Metres, painted by vertex colour; X runs along the kerb, +Z away from the road.

const KINDS := ["bike", "meter", "news", "planter", "board", "guard"]

## What sets planter i apart, for planter.gdshader: steps that never bring two alike next to each other.
static func planter_look(i: int) -> Color: return Color(fposmod(i * 0.618 + 0.1, 1.0), fposmod(i * 0.382 + 0.55, 1.0), fposmod(i * 0.755 + 0.2, 1.0), fposmod(i * 0.445 + 0.05, 1.0))

static func mesh(kind: String) -> ArrayMesh:
	var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var rng := RandomNumberGenerator.new(); rng.seed = hash(kind)
	var tag := [1.0]   # goes in every colour's alpha: which bicycle of the rack a part belongs to, and whether it turns with the bars (bike.gdshader)
	var box := func(at: Vector3, size: Vector3, col: Color, turn := Basis()) -> void:
		var m := BoxMesh.new(); m.size = size; ZoomLevel.add_prim(st, m, Transform3D(turn, at), Color(col, tag[0]))
	var tube := func(a: Vector3, b: Vector3, r: float, col: Color, sides := 6) -> void:
		var m := CylinderMesh.new(); m.top_radius = r; m.bottom_radius = r; m.height = a.distance_to(b); m.radial_segments = sides; m.rings = 0
		var y := (b - a).normalized(); var x := y.cross(Vector3.RIGHT if absf(y.x) < 0.9 else Vector3.BACK).normalized()
		ZoomLevel.add_prim(st, m, Transform3D(Basis(x, y, x.cross(y)), (a + b) * 0.5), Color(col, tag[0]))
	var ring := func(at: Vector3, r0: float, r1: float, col: Color, sides := 6) -> void:   # standing upright, seen from the side
		var m := TorusMesh.new(); m.inner_radius = r0; m.outer_radius = r1; m.rings = 28; m.ring_segments = sides
		ZoomLevel.add_prim(st, m, Transform3D(Basis(Vector3.RIGHT, PI * 0.5), at), Color(col, tag[0]))
	var saddle := func(at: Vector3, way: float, col: Color) -> void:   # a broad back narrowing to a nose, rounded over
		var m := SphereMesh.new(); m.radius = 0.5; m.height = 1.0; m.radial_segments = 12; m.rings = 6
		ZoomLevel.add_prim(st, m, Transform3D(Basis.from_scale(Vector3(0.15, 0.065, 0.165)), at - Vector3(0.055 * way, 0, 0)), Color(col, tag[0]))
		ZoomLevel.add_prim(st, m, Transform3D(Basis.from_scale(Vector3(0.24, 0.05, 0.06)), at + Vector3(0.05 * way, 0.002, 0)), Color(col, tag[0]))
	var steel := Color(0.34, 0.35, 0.36); var iron := Color(0.035, 0.037, 0.04); var rubber := Color(0.025, 0.025, 0.027)
	match kind:
		"bike":
			for x in [-0.36, 0.36]: tube.call(Vector3(x, 0.0, 0.0), Vector3(x, 0.74, 0.0), 0.024, steel, 8)
			tube.call(Vector3(-0.3, 0.86, 0.0), Vector3(0.3, 0.86, 0.0), 0.024, steel, 8)
			for x in [-1.0, 1.0]: tube.call(Vector3(x * 0.36, 0.73, 0.0), Vector3(x * 0.29, 0.865, 0.0), 0.024, steel, 8)
			for k in 2:   # one leant on either side
				var z := 0.13 if k == 0 else -0.13; var o := Vector3(-0.1 if k == 0 else 0.16, 0.0, z); var way := 1.0 if k == 0 else -1.0
				var paint := Color(1, 0, 1)   # each gets its own from bike.gdshader
				var body := (1 + k * 2) / 8.0; var front := (2 + k * 2) / 8.0
				var p := func(x: float, y: float, dz := 0.0) -> Vector3: return o + Vector3(x * way, y, dz)
				for x in [-0.52, 0.52]:
					tag[0] = front if x > 0.0 else body
					ring.call(p.call(x, 0.34), 0.31, 0.345, rubber); ring.call(p.call(x, 0.34), 0.297, 0.313, steel, 4)
					tube.call(p.call(x, 0.34, -0.045), p.call(x, 0.34, 0.045), 0.022, steel)
				var seat: Vector3 = p.call(-0.2, 0.83); var head: Vector3 = p.call(0.33, 0.86); var crank: Vector3 = p.call(-0.06, 0.29); var fork: Vector3 = p.call(0.36, 0.70)
				tag[0] = body
				for t in [[seat, head], [crank, fork], [crank, seat]]: tube.call(t[0], t[1], 0.017, paint)
				for dz in [-0.035, 0.035]:
					tag[0] = body
					tube.call(p.call(-0.52, 0.34, dz), p.call(-0.19, 0.78, dz * 0.4), 0.009, paint); tube.call(p.call(-0.52, 0.34, dz), p.call(-0.06, 0.29, dz), 0.011, paint)
					tag[0] = front; tube.call(p.call(0.52, 0.34, dz), p.call(0.36, 0.72, dz * 0.8), 0.012, paint)
				tag[0] = body; tube.call(seat, p.call(-0.235, 0.96), 0.013, steel); saddle.call(p.call(-0.23, 0.985), float(way), iron)
				tag[0] = front; tube.call(fork, head, 0.017, paint); tube.call(head, p.call(0.315, 0.99), 0.013, steel)
				# Bars that rise from the stem and sweep back to the grips, brake levers, cables down to the frame, and spokes.
				for sd in [-1.0, 1.0]:
					var bar := [p.call(0.36, 1.0, 0.0), p.call(0.37, 1.01, sd * 0.07), p.call(0.35, 1.055, sd * 0.15), p.call(0.30, 1.065, sd * 0.23)]
					for i in 3: tube.call(bar[i], bar[i + 1], 0.0115, steel, 8)
					tube.call(bar[3], p.call(0.18, 1.06, sd * 0.275), 0.016, iron, 8)
					tube.call(p.call(0.31, 1.05, sd * 0.215), p.call(0.22, 1.02, sd * 0.255), 0.005, steel)
					tube.call(p.call(0.32, 1.055, sd * 0.2), p.call(0.41, 0.93, sd * 0.05), 0.0035, iron); tube.call(p.call(0.41, 0.93, sd * 0.05), p.call(0.35, 0.80, sd * 0.02), 0.0035, iron)
				tube.call(p.call(0.315, 0.985), p.call(0.365, 1.0), 0.015, steel)
				for x in [-0.52, 0.52]:
					tag[0] = front if x > 0.0 else body
					for i in 14: tube.call(p.call(x, 0.34, 0.02 if i % 2 else -0.02), p.call(x + 0.3 * cos(TAU * i / 14.0), 0.34 + 0.3 * sin(TAU * i / 14.0)), 0.0018, steel, 3)
				tag[0] = body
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
			var core := SphereMesh.new(); core.radius = 0.5; core.height = 1.0; core.radial_segments = 14; core.rings = 7   # the shade inside, so no daylight shows between the leaves
			ZoomLevel.add_prim(st, core, Transform3D(Basis().scaled(Vector3(0.68, 0.44, 0.34)), Vector3(0, 0.70, 0)), Color(0.012, 0.024, 0.009))
			# A clipped bush: leaves lie like shingles over the whole outside, and looser shoots stand off it.
			for i in 3400:
				var y := 1.0 - 2.0 * (i + 0.5) / 2600.0; var skin := i < 2600; var a := i * 2.39996 + rng.randf() * 0.5
				if not skin: y = rng.randf_range(-0.2, 1.0)
				var rad := sqrt(maxf(1.0 - y * y, 0.0)); var out := Vector3(cos(a) * rad, y, sin(a) * rad); var lump := 1.0 + 0.07 * sin(out.x * 7.0 + 1.0) * cos(out.z * 6.0) + 0.05 * sin(out.y * 9.0)
				var at := Vector3(0, 0.70, 0) + out * Vector3(0.38, 0.25, 0.195) * lump * (rng.randf_range(0.93, 1.03) if skin else rng.randf_range(1.02, 1.16))
				out = (out / Vector3(0.38, 0.25, 0.195)).normalized()
				var t := out.cross(Vector3.UP.rotated(out, rng.randf() * TAU) + Vector3(0.01, 0, 0)).normalized(); t = (t + out * rng.randf_range(0.15, 0.9)).normalized(); var b := out.cross(t).normalized(); var l := rng.randf_range(0.032, 0.052) * (1.0 if skin else 0.75)
				var tip := t * l; var c := Color(0.026, 0.058, 0.018).lerp(Color(0.080, 0.135, 0.040), rng.randf() * (0.45 + 0.55 * maxf(y, 0.0))) * lerpf(0.45, 1.0, smoothstep(-0.9, 0.5, y))
				var sag := out * l * 0.16
				for q in [at, at + tip * 0.45 + b * l * 0.27 + sag, at + tip, at, at + tip, at + tip * 0.45 - b * l * 0.27 + sag]: st.set_color(c); st.set_normal((out + t * 0.35 + Vector3.UP * 0.25).normalized()); st.add_vertex(q)
		"board":
			for s in [-1.0, 1.0]:
				var lean := Basis(Vector3.RIGHT, -0.2 * s); var mid := Vector3(0, 0.47, 0.105 * s)
				for f in [[Vector3(0, 0, 0), Vector3(0.52, 0.86, 0.018), Color(0.03, 0.034, 0.033)], [Vector3(-0.27, 0, 0), Vector3(0.045, 0.94, 0.032), Color(0.20, 0.12, 0.065)], [Vector3(0.27, 0, 0), Vector3(0.045, 0.94, 0.032), Color(0.20, 0.12, 0.065)],
						[Vector3(0, 0.44, 0), Vector3(0.56, 0.045, 0.03), Color(0.20, 0.12, 0.065)], [Vector3(0, -0.36, 0), Vector3(0.56, 0.045, 0.03), Color(0.20, 0.12, 0.065)]]: box.call(mid + lean * f[0], f[1], f[2], lean)
				var y := 0.33
				for row in [["TODAY", 0.075, 0], ["Soup of the day", 0.036, 1], ["Egg & cheese  5", 0.036, 1], ["HOT COFFEE  2.50", 0.036, 2], ["Bagel + lox  11", 0.036, 1], ["Iced tea  3", 0.036, 1], ["Open till 9", 0.036, 2]]:
					var t := TextMesh.new(); t.text = row[0]; t.font_size = 32; t.pixel_size = row[1] / 24.0; t.depth = 0.0; t.curve_step = 4.0
					ZoomLevel.add_prim(st, t, Transform3D(lean * Basis(Vector3.UP, 0.0 if s > 0.0 else PI) * Basis(Vector3.BACK, rng.randf_range(-0.012, 0.012)), mid + lean * Vector3(0, y, 0.0105 * s)), Color(0.62, 0.62, 0.58) if row[2] < 2 else Color(0.60, 0.42, 0.16))
					y -= 0.13 if row[2] == 0 else 0.092
		"guard":
			for sd in 3:   # open towards the road, so car doors clear it
				var turn := Basis(Vector3.UP, [0.0, PI * 0.5, -PI * 0.5][sd])
				for y in [0.12, 0.42]: tube.call(turn * Vector3(-0.68, y, 0.68), turn * Vector3(0.68, y, 0.68), 0.011, iron)
				for i in 10: var x := -0.68 + i * 1.36 / 9.0; tube.call(turn * Vector3(x, 0.0, 0.68), turn * Vector3(x, 0.47 if i % 9 > 0 else 0.56, 0.68), 0.008 if i % 9 > 0 else 0.016, iron, 5)
	st.index()
	var out := st.commit()
	if kind == "planter":
		var pm := ShaderMaterial.new(); pm.shader = load("res://shaders/planter.gdshader"); out.surface_set_material(0, pm); return out
	if kind == "bike":
		var bm := ShaderMaterial.new(); bm.shader = load("res://shaders/bike.gdshader"); out.surface_set_material(0, bm); return out
	var m := StandardMaterial3D.new(); m.vertex_color_use_as_albedo = true; m.roughness = 0.55; m.metallic = 0.0
	out.surface_set_material(0, m)
	return out
