extends ZoomLevel
## The city plate: painted ground out to the horizon plus a few thousand buildings
## laid out on the same block grid the ground shader paints.
const RADIUS_M := 1500.0
const STREET_RECT := Rect2(-25.0, -20.0, 50.0, 30.0)  # ground-space hole for the hand-built street
var ground: ShaderMaterial
var bmat: ShaderMaterial
var buildings: MeshInstance3D

func _ready() -> void:
	unit_m = 10.0; lo = 0.6; hi = 4.75; fade = 0.3
	var pm := PlaneMesh.new(); pm.size = Vector2(9000, 9000); pm.subdivide_width = 8; pm.subdivide_depth = 8
	ground = ShaderMaterial.new(); ground.shader = load("res://shaders/city_ground.gdshader")
	ground.set_shader_parameter("g_mask", Terrain.mask()); ground.set_shader_parameter("g_origin", Terrain.ORIGIN)
	ground.set_shader_parameter("unit_m", unit_m)
	var gi := MeshInstance3D.new(); gi.mesh = pm; gi.material_override = ground
	gi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(gi)
	bmat = ShaderMaterial.new(); bmat.shader = load("res://shaders/building.gdshader")
	buildings = MeshInstance3D.new(); buildings.mesh = _build(); buildings.material_override = bmat
	add_child(buildings)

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
		for k in [0, 2, 1, 0, 3, 2]:
			v.append(q[k]); nrm.append(q[4]); uv.append(uvs[k]); uv2.append(Vector2(r, 0)); col.append(c)

func _build() -> ArrayMesh:
	var v := PackedVector3Array(); var nrm := PackedVector3Array(); var uv := PackedVector2Array()
	var uv2 := PackedVector2Array(); var col := PackedColorArray()
	var rng := RandomNumberGenerator.new(); rng.seed = 72
	var B := Vector2(260.0, 84.0)
	var tints := [Color(0.20, 0.09, 0.06), Color(0.27, 0.19, 0.13), Color(0.16, 0.11, 0.09), Color(0.30, 0.27, 0.22), Color(0.12, 0.10, 0.10), Color(0.24, 0.12, 0.08)]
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
					var dep := rng.randf_range(13.0, 17.0) if not tall_block else 20.0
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

func update(l: float, _view_m: float, px_m: float, a: float) -> void:
	ground.set_shader_parameter("px_m", px_m); ground.set_shader_parameter("alpha", smoothstep(hi, hi - 0.35, l))
	bmat.set_shader_parameter("px_m", px_m)
	var ba := smoothstep(4.2, 3.7, l)
	buildings.visible = ba > 0.0
	bmat.set_shader_parameter("alpha", ba)
	buildings.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if l < 3.0 else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
