extends ZoomLevel
## Inside the skin. Unit: 10 um. The dead outer layer lies 25 um above the focus; below it
## living cells with nuclei. The focus is the membrane of one cell where a virus docks.
const SURF := 2.5                 # height of the skin surface above the focus (units, +X)
const PITCH := 50.0               # camera pitch at these scales (zoom_rig.pitch_for)
const R0 := 0.62                  # radius of the target cell
const VIRUS_R := 0.0055           # 55 nm
var dir: Vector3
var cmat: ShaderMaterial
var vmat: ShaderMaterial
var smat: ShaderMaterial
var surface: MeshInstance3D

func _ready() -> void:
	unit_m = 1.0e-5; lo = -99.0; hi = -2.9; fade = 0.35
	dir = Vector3(cos(deg_to_rad(PITCH)), sin(deg_to_rad(PITCH)), 0.0)
	var pm := PlaneMesh.new(); pm.size = Vector2(400, 400)
	smat = ShaderMaterial.new(); smat.shader = load("res://shaders/stratum.gdshader")
	smat.set_shader_parameter("mm_per_unit", 0.01); smat.set_shader_parameter("radius_mm", 1.0e6)
	surface = MeshInstance3D.new(); surface.mesh = pm; surface.material_override = smat
	surface.rotation.z = -PI / 2.0; surface.position.x = SURF
	surface.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(surface)
	cmat = ShaderMaterial.new(); cmat.shader = load("res://shaders/cell.gdshader")
	var cells := MultiMeshInstance3D.new(); cells.multimesh = _cells(); cells.material_override = cmat
	cells.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(cells)
	vmat = ShaderMaterial.new(); vmat.shader = load("res://shaders/virus.gdshader")
	var vir := MultiMeshInstance3D.new(); vir.multimesh = _viruses(); vir.material_override = vmat
	vir.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(vir)

func _seg_dist(p: Vector3) -> float:
	var t := maxf(p.dot(dir), 0.0)
	return (p - dir * t).length()

func _cells() -> MultiMesh:
	var rng := RandomNumberGenerator.new(); rng.seed = 5
	var centre := -dir * R0
	var xf: Array[Transform3D] = []; var cd := PackedColorArray()
	xf.append(Transform3D(Basis().scaled(Vector3.ONE * R0), centre)); cd.append(Color(0.5, 1.0, 1.0, 0))
	var sp := 1.22
	for i in range(-7, 3):
		for j in range(-7, 8):
			for k in range(-7, 8):
				var x := float(i) * sp * 0.9 + (0.5 * sp if (j + k) % 2 == 0 else 0.0) * 0.0
				var p := centre + Vector3(x, (j + 0.5 * (i % 2)) * sp, (k + 0.5 * (i % 2)) * sp)
				p += Vector3(rng.randf_range(-0.15, 0.15), rng.randf_range(-0.2, 0.2), rng.randf_range(-0.2, 0.2))
				if p.x > SURF - 0.7: continue
				if (p - centre).length() < sp * 0.9: continue
				var r := rng.randf_range(0.52, 0.66)
				if _seg_dist(p) < r + 0.35: continue
				# Cells flatten toward the surface (granular layer).
				var flat := clampf((p.x - (SURF - 2.6)) / 2.0, 0.0, 1.0)
				var b := Basis(Vector3(rng.randf(), rng.randf(), rng.randf()).normalized(), rng.randf() * TAU)
				b = Basis().scaled(Vector3(r * (1.0 - 0.45 * flat), r * (1.0 + 0.15 * flat), r * (1.0 + 0.15 * flat))) * b
				var inf := clampf(1.6 - (p - centre).length() / 1.6, 0.0, 1.0) * (1.0 if rng.randf() < 0.75 else 0.0)
				xf.append(Transform3D(b, p)); cd.append(Color(rng.randf(), inf, 0.0, 0))
	var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.use_custom_data = true
	var sm := SphereMesh.new(); sm.radius = 1.0; sm.height = 2.0; sm.radial_segments = 32; sm.rings = 16
	# Nearest to the camera first, so the depth test rejects most of the hidden cells' pixels.
	var order := range(1, xf.size())
	order.sort_custom(func(a, b): return xf[a].origin.dot(dir) > xf[b].origin.dot(dir))
	order.push_front(0)
	var xs: Array[Transform3D] = []; var cs := PackedColorArray()
	for n in order: xs.append(xf[n]); cs.append(cd[n])
	xf = xs; cd = cs
	mm.mesh = sm; mm.instance_count = xf.size()
	for n in xf.size():
		mm.set_instance_transform(n, xf[n]); mm.set_instance_custom_data(n, cd[n])
	print("cell: %d cells" % xf.size())
	return mm

func _virus_mesh() -> ArrayMesh:
	var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var body := SphereMesh.new(); body.radius = 1.0; body.height = 2.0; body.radial_segments = 24; body.rings = 12
	_add(st, body, Transform3D(), Color(0, 0, 0))
	var stalk := CylinderMesh.new(); stalk.top_radius = 0.06; stalk.bottom_radius = 0.09; stalk.height = 0.32; stalk.radial_segments = 6; stalk.rings = 1
	var club := SphereMesh.new(); club.radius = 0.13; club.height = 0.2; club.radial_segments = 8; club.rings = 4
	var n := 42
	for i in n:   # Fibonacci sphere
		var y := 1.0 - (i + 0.5) * 2.0 / n; var rr := sqrt(1.0 - y * y); var ph := i * 2.39996
		var d := Vector3(cos(ph) * rr, y, sin(ph) * rr)
		var b := Basis(Quaternion(Vector3.UP, d))
		_add(st, stalk, Transform3D(b, d * 1.12), Color(0, 1, 0))
		_add(st, club, Transform3D(b, d * 1.32), Color(0, 1, 0))
	return st.commit()

## Adds a primitive's triangles with one vertex colour (append_from would copy the source's colours).
static func _add(st: SurfaceTool, m: PrimitiveMesh, xf: Transform3D, col: Color) -> void:
	var a := m.get_mesh_arrays()
	var v: PackedVector3Array = a[Mesh.ARRAY_VERTEX]; var nr: PackedVector3Array = a[Mesh.ARRAY_NORMAL]
	for i in a[Mesh.ARRAY_INDEX]:
		st.set_color(col); st.set_normal((xf.basis * nr[i]).normalized()); st.add_vertex(xf * v[i])

func _viruses() -> MultiMesh:
	var rng := RandomNumberGenerator.new(); rng.seed = 9
	var xf: Array[Transform3D] = []
	var rb := func() -> Basis: return Basis(Vector3(rng.randf() - 0.5, rng.randf() - 0.5, rng.randf() - 0.5).normalized(), rng.randf() * TAU)
	# The one docking at the focus, spikes touching the membrane.
	xf.append(Transform3D(rb.call().scaled(Vector3.ONE * VIRUS_R), dir * VIRUS_R * 1.25))
	# Others landing on the same cell and drifting in the gap above it.
	for i in 70:
		var u := Vector3(rng.randf_range(-1, 1), rng.randf_range(-1, 1), rng.randf_range(-1, 1)).normalized()
		var p: Vector3
		if i < 26:
			var c := -dir * R0
			var d := (dir + u * rng.randf_range(0.03, 0.5)).normalized()
			p = c + d * (R0 + VIRUS_R * 1.25)
		else:
			p = dir * rng.randf_range(0.02, 3.0) + u * rng.randf_range(0.01, 0.35)
		xf.append(Transform3D(rb.call().scaled(Vector3.ONE * VIRUS_R * rng.randf_range(0.9, 1.1)), p))
	var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = _virus_mesh(); mm.instance_count = xf.size()
	for n in xf.size(): mm.set_instance_transform(n, xf[n])
	return mm

func update(l: float, view_m: float, px_m: float, a: float) -> void:
	var px_u := px_m / unit_m
	cmat.set_shader_parameter("px_u", px_u)
	cmat.set_shader_parameter("outbreak", rig.outbreak)
	vmat.set_shader_parameter("outbreak", rig.outbreak)
	# The dead outer layer thins away as the camera reaches it.
	var cam_u := 1.374 * view_m / unit_m
	smat.set_shader_parameter("px_mm", px_m * 1000.0)
	smat.set_shader_parameter("outbreak", rig.outbreak)
	smat.set_shader_parameter("alpha", a * smoothstep(SURF / dir.x * 1.05, SURF / dir.x * 2.2, cam_u))
	surface.visible = cam_u > SURF / dir.x * 1.05
