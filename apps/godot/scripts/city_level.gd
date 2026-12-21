extends ZoomLevel
## The city plate: painted ground out to the horizon plus a few thousand buildings
## laid out on the same block grid the ground shader paints.
const RADIUS_M := 1500.0
const STREET_RECT := Rect2(-24.6, -7.4, 44.6, 26.8)  # ground-space hole for the hand-built street
var ground: ShaderMaterial
var bmat: ShaderMaterial
var buildings: MeshInstance3D
var trees: MultiMeshInstance3D
var tmat: ShaderMaterial
var cars: MultiMeshInstance3D
var carmat: ShaderMaterial

func _ready() -> void:
	unit_m = 10.0; lo = 0.6; hi = 4.75; fade = 0.3; frame = "world"
	var pm := PlaneMesh.new(); pm.size = Vector2(9000, 9000); pm.subdivide_width = 8; pm.subdivide_depth = 8
	ground = ShaderMaterial.new(); ground.shader = load("res://shaders/city_ground.gdshader")
	ground.set_shader_parameter("g_mask", Terrain.mask()); ground.set_shader_parameter("g_origin", Terrain.ORIGIN)
	ground.set_shader_parameter("unit_m", unit_m)
	var gi := MeshInstance3D.new(); gi.mesh = pm; gi.material_override = ground
	gi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	# The focus is a hand ~1 m above the street: the plate sits just under the street's own ground.
	gi.position.y = -1.05 / unit_m
	add_child(gi)
	bmat = ShaderMaterial.new(); bmat.shader = load("res://shaders/building.gdshader")
	buildings = MeshInstance3D.new(); buildings.mesh = _build(); buildings.material_override = bmat
	add_child(buildings)
	tmat = ShaderMaterial.new(); tmat.shader = load("res://shaders/tree.gdshader")
	trees = MultiMeshInstance3D.new(); trees.multimesh = _trees(); trees.material_override = tmat
	add_child(trees)
	carmat = ShaderMaterial.new(); carmat.shader = load("res://shaders/car.gdshader")
	cars = MultiMeshInstance3D.new(); cars.multimesh = _cars(); cars.material_override = carmat
	cars.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(cars)

func _box(v: PackedVector3Array, nrm: PackedVector3Array, uv: PackedVector2Array, uv2: PackedVector2Array, col: PackedColorArray,
		g0: Vector2, g1: Vector2, h: float, c: Color) -> void:
	# Corners in local units (x south, z west), from ground-space metres.
	var x0 := g0.y / unit_m; var x1 := g1.y / unit_m; var z0 := -g1.x / unit_m; var z1 := -g0.x / unit_m
	var hh := h / unit_m
	var quads := [
		[Vector3(x1, 0, z0), Vector3(x1, 0, z1), Vector3(x1, hh, z1), Vector3(x1, hh, z0), Vector3(1, 0, 0), g1.x - g0.x, 0.0],
		[Vector3(x0, 0, z1), Vector3(x0, 0, z0), Vector3(x0, hh, z0), Vector3(x0, hh, z1), Vector3(-1, 0, 0), g1.x - g0.x, 0.0],
		[Vector3(x1, 0, z1), Vector3(x0, 0, z1), Vector3(x0, hh, z1), Vector3(x1, hh, z1), Vector3(0, 0, 1), g1.y - g0.y, 0.0],
		[Vector3(x0, 0, z0), Vector3(x1, 0, z0), Vector3(x1, hh, z0), Vector3(x0, hh, z0), Vector3(0, 0, -1), g1.y - g0.y, 0.0],
		[Vector3(x0, hh, z0), Vector3(x1, hh, z0), Vector3(x1, hh, z1), Vector3(x0, hh, z1), Vector3(0, 1, 0), 1.0, 1.0],
	]
	for q in quads:
		var w: float = q[5]; var r: float = q[6]
		var uvs := [Vector2(0, 0), Vector2(w, 0), Vector2(w, h), Vector2(0, h)]
		for k in [0, 1, 2, 0, 2, 3]:
			v.append(q[k]); nrm.append(q[4]); uv.append(uvs[k]); uv2.append(Vector2(r, ((g0 + g1) * 0.5).length())); col.append(c)

func _build() -> ArrayMesh:
	var v := PackedVector3Array(); var nrm := PackedVector3Array(); var uv := PackedVector2Array()
	var uv2 := PackedVector2Array(); var col := PackedColorArray()
	var rng := RandomNumberGenerator.new(); rng.seed = 72
	var B := Vector2(260.0, 84.0)
	# Linear tints matched to the street model: red brick, brownstone, tan brick, limestone, dark brick.
	var tints := [Color(0.30, 0.09, 0.05), Color(0.34, 0.21, 0.16), Color(0.42, 0.29, 0.18), Color(0.55, 0.50, 0.42), Color(0.22, 0.08, 0.05), Color(0.36, 0.13, 0.07)]
	var ci0 := int(floor((-RADIUS_M - Terrain.ORIGIN.x) / B.x)); var ci1 := int(ceil((RADIUS_M - Terrain.ORIGIN.x) / B.x))
	var cj0 := int(floor((-RADIUS_M - Terrain.ORIGIN.y) / B.y)); var cj1 := int(ceil((RADIUS_M - Terrain.ORIGIN.y) / B.y))
	for cj in range(cj0, cj1):
		for ci in range(ci0, ci1):
			var o := Terrain.ORIGIN + Vector2(ci, cj) * B
			var mid := o + B * 0.5
			if mid.length() > RADIUS_M: continue
			var tall_block := rng.randf() < 0.12
			for row in 2:
				var x := 9.0
				while x < B.x - 15.0:
					var wdt := 13.0 if not tall_block else rng.randf_range(18.0, 30.0)
					var dep := rng.randf_range(17.0, 21.0) if not tall_block else 22.0
					var y0 := 8.0 if row == 0 else B.y - 8.0 - dep
					var g0 := o + Vector2(x, y0); var g1 := g0 + Vector2(wdt - 0.15, dep)
					x += wdt
					var c := (g0 + g1) * 0.5
					if Terrain.land(c) < 45.0 or Terrain.park(c) > -0.03: continue
					if STREET_RECT.grow(4.0).intersects(Rect2(g0, g1 - g0)): continue
					var h := rng.randf_range(8.5, 12.5) if not tall_block else rng.randf_range(16.0, 38.0)
					var t: Color = tints[rng.randi() % tints.size()]
					t = t.lightened(rng.randf_range(-0.0, 0.12)); t.a = rng.randf()
					_box(v, nrm, uv, uv2, col, g0, g1, h, t)
	var arr := []; arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = v; arr[Mesh.ARRAY_NORMAL] = nrm; arr[Mesh.ARRAY_TEX_UV] = uv
	arr[Mesh.ARRAY_TEX_UV2] = uv2; arr[Mesh.ARRAY_COLOR] = col
	var m := ArrayMesh.new(); m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	print("city: %d building triangles" % (v.size() / 3))
	return m

## One tree: a trunk and a lumpy crown, in metres (scaled to units per instance).
func _tree_mesh() -> ArrayMesh:
	var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var trunk := CylinderMesh.new(); trunk.top_radius = 0.12; trunk.bottom_radius = 0.16; trunk.height = 3.0; trunk.radial_segments = 6; trunk.rings = 1
	var crown := SphereMesh.new(); crown.radius = 1.0; crown.height = 1.7; crown.radial_segments = 10; crown.rings = 6
	add_prim(st, trunk, Transform3D(Basis(), Vector3(0, 1.5, 0)), Color(0, 0, 0))
	add_prim(st, crown, Transform3D(Basis().scaled(Vector3(2.2, 2.0, 2.2)), Vector3(0, 4.6, 0)), Color(0, 1, 0))
	add_prim(st, crown, Transform3D(Basis().scaled(Vector3(1.5, 1.4, 1.5)), Vector3(0.9, 5.6, 0.5)), Color(0, 1, 0))
	add_prim(st, crown, Transform3D(Basis().scaled(Vector3(1.4, 1.3, 1.4)), Vector3(-0.8, 5.4, -0.6)), Color(0, 1, 0))
	st.index()
	return st.commit()

func _trees() -> MultiMesh:
	var rng := RandomNumberGenerator.new(); rng.seed = 7
	var B := Vector2(260.0, 84.0); var R := 900.0
	var xf: Array[Transform3D] = []; var rnd := PackedFloat32Array()
	var ci0 := int(floor((-R - Terrain.ORIGIN.x) / B.x)); var ci1 := int(ceil((R - Terrain.ORIGIN.x) / B.x))
	var cj0 := int(floor((-R - Terrain.ORIGIN.y) / B.y)); var cj1 := int(ceil((R - Terrain.ORIGIN.y) / B.y))
	var spots: Array[Vector2] = []
	for cj in range(cj0, cj1):
		for ci in range(ci0, ci1):
			var o := Terrain.ORIGIN + Vector2(ci, cj) * B
			# Street trees on both kerbs of the street along the block's north edge.
			for side in [-6.0, 6.0]:
				var x := rng.randf_range(10.0, 16.0)
				while x < B.x - 10.0:
					if rng.randf() > 0.18: spots.append(o + Vector2(x, side + rng.randf_range(-0.3, 0.3)))
					x += rng.randf_range(7.0, 10.0)
			# A few backyard trees in the middle of the block.
			for k in 7:
				spots.append(o + Vector2(rng.randf_range(12.0, B.x - 12.0), rng.randf_range(32.0, 52.0)))
	for g in spots:
		if g.length() > R: continue
		if Terrain.land(g) < 30.0: continue
		if STREET_RECT.grow(2.0).has_point(g): continue
		var s := rng.randf_range(0.75, 1.25)
		var b := Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3(s, s * rng.randf_range(0.9, 1.2), s) / unit_m)
		xf.append(Transform3D(b, Terrain.to_local(g) / unit_m)); rnd.append(rng.randf())
	var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.use_custom_data = true
	mm.mesh = _tree_mesh(); mm.instance_count = xf.size()
	for i in xf.size():
		mm.set_instance_transform(i, xf[i]); mm.set_instance_custom_data(i, Color(rnd[i], 0, 0, 0))
	print("city: %d trees" % xf.size())
	return mm

## Traffic: cars drive one block at a time along every street and avenue, both directions.
func _cars() -> MultiMesh:
	var rng := RandomNumberGenerator.new(); rng.seed = 11
	var B := Vector2(260.0, 84.0); var R := 1000.0
	var xf: Array[Transform3D] = []; var cd := PackedColorArray()
	var ci0 := int(floor((-R - Terrain.ORIGIN.x) / B.x)); var ci1 := int(ceil((R - Terrain.ORIGIN.x) / B.x))
	var cj0 := int(floor((-R - Terrain.ORIGIN.y) / B.y)); var cj1 := int(ceil((R - Terrain.ORIGIN.y) / B.y))
	for cj in range(cj0, cj1):
		for ci in range(ci0, ci1):
			var o := Terrain.ORIGIN + Vector2(ci, cj) * B
			# Street along the block's north edge (east-west), then the avenue on its west edge.
			for seg in [[o, Vector2(1, 0), B.x], [o, Vector2(0, 1), B.y]]:
				var a: Vector2 = seg[0]; var d: Vector2 = seg[1]; var len: float = seg[2]
				for dirn in [1.0, -1.0]:
					var n := 2 if len > 100.0 else 1
					for k in n:
						if rng.randf() < 0.3: continue
						var side: Vector2 = Vector2(-d.y, d.x) * 1.9 * dirn   # drive on the right
						var start: Vector2 = a + side + (d * len if dirn < 0.0 else Vector2.ZERO)
						var mid: Vector2 = start + d * dirn * len * 0.5
						if mid.length() > R or Terrain.land(mid) < 20.0: continue
						if STREET_RECT.grow(8.0).intersects(Rect2(a - Vector2(5, 5), d * len + Vector2(10, 10))): continue
						# Ground (east, south) -> local (+X south, +Z west); the car's +X points along its travel.
						var gd: Vector2 = d * dirn
						var fwd := Vector3(gd.y, 0.0, -gd.x)
						var b := Basis(fwd, Vector3.UP, fwd.cross(Vector3.UP)).scaled(Vector3.ONE / unit_m)
						var p := Terrain.to_local(start) / unit_m
						xf.append(Transform3D(b, p + Vector3(0, -1.05 / unit_m, 0)))
						cd.append(Color(rng.randf(), rng.randf_range(7.0, 12.0) / 20.0, rng.randf(), len / 400.0))
	var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.use_custom_data = true
	mm.mesh = car_mesh(); mm.instance_count = xf.size()
	for i in xf.size():
		mm.set_instance_transform(i, xf[i]); mm.set_instance_custom_data(i, cd[i])
	var near := 0
	for t in xf: if t.origin.length() * unit_m < 300.0: near += 1
	return mm

func update(l: float, _view_m: float, px_m: float, a: float) -> void:
	ground.set_shader_parameter("px_m", px_m); ground.set_shader_parameter("g_outbreak", rig.outbreak); ground.set_shader_parameter("alpha", smoothstep(hi, hi - 0.35, l))
	bmat.set_shader_parameter("px_m", px_m); bmat.set_shader_parameter("outbreak", rig.outbreak)
	var pr: float = maxf(rig.vax_k, rig.mask_k * 0.6)
	bmat.set_shader_parameter("protect", pr); ground.set_shader_parameter("g_protect", pr)
	var ba := smoothstep(4.2, 3.7, l)
	buildings.visible = ba > 0.0
	bmat.set_shader_parameter("alpha", ba)
	var tg := smoothstep(3.5, 3.0, l)
	trees.visible = tg > 0.0
	tmat.set_shader_parameter("grow", tg)
	var cg := smoothstep(3.3, 2.8, l)
	cars.visible = cg > 0.0
	carmat.set_shader_parameter("grow", cg)
	trees.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if l < 2.4 else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	buildings.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if l < 3.0 else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
