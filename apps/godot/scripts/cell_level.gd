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
var vir: MultiMeshInstance3D
var abs_mm: MultiMesh
var vbase: Array[Transform3D] = []    # resting transform of each virus
var vrnd := PackedFloat32Array()      # per virus: random, for drift and for masks thinning them out
var ab_of := PackedInt32Array()       # antibody -> virus index
var ab_rel: Array[Transform3D] = []   # antibody pose relative to its virus (unit-radius virus space)
var clock := 0.0
var cells: MultiMeshInstance3D
var focus_cell: MultiMeshInstance3D   # the cell under the focus once you travel away from the target cell
var cell_mesh: SphereMesh
var ab_mat: StandardMaterial3D
var built_at := Vector2.ZERO          # (y, z) in units round which the lattice was last built
var _task := -1
var _result: Dictionary
var _task_at := Vector2.ZERO
var _o_seen := Vector2.INF            # the lattice origin (rig.cell_oy, cell_oz) the cells were built for
const SP := 1.22                      # lattice pitch (units)
const REBUILD := 3.0                  # rebuild once the focus is this far (units) from built_at
const MolLevel := preload("res://scripts/molecule_level.gd")
const DOCK_T := 8.0                   # seconds for one dock-and-enter cycle
func _ready() -> void:
	unit_m = 1.0e-5; lo = -6.9; hi = -2.9; fade = 0.35; frame = "cell"
	dir = Vector3(cos(deg_to_rad(PITCH)), sin(deg_to_rad(PITCH)), 0.0)
	# The dead outer layer (4 mm): it follows the focus and slides its pattern back (update).
	var pm := PlaneMesh.new(); pm.size = Vector2(400, 400)
	smat = ShaderMaterial.new(); smat.shader = load("res://shaders/stratum.gdshader")
	smat.set_shader_parameter("mm_per_unit", 0.01); smat.set_shader_parameter("radius_mm", 1.0e6)
	surface = MeshInstance3D.new(); surface.mesh = pm; surface.material_override = smat
	surface.rotation.z = -PI / 2.0; surface.position.x = SURF
	surface.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(surface)
	cmat = ShaderMaterial.new(); cmat.shader = load("res://shaders/cell.gdshader")
	cell_mesh = SphereMesh.new(); cell_mesh.radius = 1.0; cell_mesh.height = 2.0; cell_mesh.radial_segments = 32; cell_mesh.rings = 16
	cells = MultiMeshInstance3D.new(); cells.multimesh = _to_multimesh(generate(Vector2.ZERO, dir)); cells.material_override = cmat
	cells.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var fm := MultiMesh.new(); fm.transform_format = MultiMesh.TRANSFORM_3D; fm.use_custom_data = true
	fm.mesh = cell_mesh; fm.instance_count = 1; fm.set_instance_custom_data(0, Color(0.5, 0.0, 1.0, 1.0))   # as the target cell, not infected
	focus_cell = MultiMeshInstance3D.new(); focus_cell.multimesh = fm; focus_cell.material_override = cmat
	focus_cell.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(focus_cell)
	add_child(cells)
	vmat = ShaderMaterial.new(); vmat.shader = load("res://shaders/virus.gdshader")
	vir = MultiMeshInstance3D.new(); vir.multimesh = _viruses(); vir.material_override = vmat
	vir.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(vir)
	var ai := MultiMeshInstance3D.new(); ai.multimesh = _antibodies()
	var am := StandardMaterial3D.new(); am.albedo_color = Color(0.95, 0.88, 0.5); am.roughness = 0.5
	am.emission_enabled = true; am.emission = Color(0.9, 0.8, 0.35); am.emission_energy_multiplier = 0.35
	am.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_HASH   # dithers out with the level fade, like the cells
	ab_mat = am
	ai.material_override = am; ai.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(ai)

static func _seg_dist(p: Vector3, d: Vector3) -> float:
	var t := maxf(p.dot(d), 0.0)
	return (p - d * t).length()

## The living cells round (y, z) = at, in level units: the target cell at the origin, then a
## jittered lattice (cell.gdshader clears the line of sight from the focus to the camera) in which each cell is seeded by its own lattice index, so a rebuild round a
## new spot draws the same cells where the old and new builds overlap. Runs on a worker thread.
static func generate(at: Vector2, d: Vector3) -> Dictionary:
	var centre := -d * R0
	var xf: Array[Transform3D] = []; var cd := PackedColorArray()
	if at.length() < 12.0:
		xf.append(Transform3D(Basis().scaled(Vector3.ONE * R0), centre)); cd.append(Color(0.5, 1.0, 1.0, 1.0))
	var j0 := roundi(at.x / SP); var k0 := roundi(at.y / SP)
	for i in range(-7, 3):
		for j in range(j0 - 7, j0 + 8):
			for k in range(k0 - 7, k0 + 8):
				var rng := RandomNumberGenerator.new(); rng.seed = hash([i, j, k, 5])
				var p := centre + Vector3(float(i) * SP * 0.9, (j + 0.5 * (i % 2)) * SP, (k + 0.5 * (i % 2)) * SP)
				p += Vector3(rng.randf_range(-0.15, 0.15), rng.randf_range(-0.2, 0.2), rng.randf_range(-0.2, 0.2))
				var r := rng.randf_range(0.52, 0.66)
				var ax := Vector3(rng.randf(), rng.randf(), rng.randf()).normalized(); var ang := rng.randf() * TAU
				var rnd := rng.randf(); var inf_roll := rng.randf(); var div_roll := rng.randf()
				if p.x > SURF - 0.7: continue
				if (p - centre).length() < SP * 0.9: continue
				# Cells flatten toward the surface (granular layer).
				var flat := clampf((p.x - (SURF - 2.6)) / 2.0, 0.0, 1.0)
				var b := Basis(ax, ang)
				b = Basis().scaled(Vector3(r * (1.0 - 0.45 * flat), r * (1.0 + 0.15 * flat), r * (1.0 + 0.15 * flat))) * b
				# Infection: round the target cell, and in patches through the tissue, each patch of
				# 6 x 6 lattice columns infected or not by its own seed (so travel meets them too).
				var pj := floori(j / 6.0); var pk := floori(k / 6.0)
				var prng := RandomNumberGenerator.new(); prng.seed = hash([pj, pk, 13])
				var patch := 0.0
				if prng.randf() < 0.4:
					var pc := Vector2((pj + 0.5) * 6.0 + prng.randf_range(-1.5, 1.5), (pk + 0.5) * 6.0 + prng.randf_range(-1.5, 1.5)) * SP
					patch = clampf(1.6 - Vector2(p.y, p.z).distance_to(pc) / (SP * 2.2), 0.0, 1.0)
				var inf := maxf(clampf(1.6 - (p - centre).length() / 1.6, 0.0, 1.0), patch) * (1.0 if inf_roll < 0.75 else 0.0)
				var div := 1.0 if (p.x > SURF - 2.0 - 1.3 * 2 and div_roll < 0.12) else 0.0
				xf.append(Transform3D(b, p)); cd.append(Color(rnd, inf, div, 0))
	# Nearest to the camera first, so the depth test rejects most of the hidden cells' pixels.
	var order := range(xf.size())
	order.sort_custom(func(a, c): return xf[a].origin.dot(d) > xf[c].origin.dot(d))
	var xs: Array[Transform3D] = []; var cs := PackedColorArray()
	for n in order: xs.append(xf[n]); cs.append(cd[n])
	return {"at": at, "xf": xs, "cd": cs}

func _to_multimesh(r: Dictionary) -> MultiMesh:
	var xf: Array[Transform3D] = r["xf"]; var cd: PackedColorArray = r["cd"]
	var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.use_custom_data = true
	mm.mesh = cell_mesh; mm.instance_count = xf.size()
	for n in xf.size():
		mm.set_instance_transform(n, xf[n]); mm.set_instance_custom_data(n, cd[n])
	built_at = r["at"]
	return mm

## Rebuilds the lattice round the focus once it has travelled REBUILD units from the last build.
func _stream(l: float) -> void:
	var at := Vector2(rig.micro_y - rig.cell_oy, rig.micro_z - rig.cell_oz) / unit_m
	# The origin re-bases while the cells are hidden (zoom_rig, L > -2.9). On the way back in, a
	# lattice built for an older origin would sit in the wrong place (built_at was measured from that
	# origin, so it cannot be compared with at), so it is rebuilt at once.
	var o := Vector2(rig.cell_oy, rig.cell_oz)
	if l <= -2.9 and o != _o_seen:
		_o_seen = o
		if _task >= 0: WorkerThreadPool.wait_for_task_completion(_task); _task = -1
		cells.multimesh = _to_multimesh(generate(at, dir))
		return
	if _task >= 0:
		if WorkerThreadPool.is_task_completed(_task):
			WorkerThreadPool.wait_for_task_completion(_task); _task = -1
			cells.multimesh = _to_multimesh(_result)
		return
	if at.distance_to(built_at) < REBUILD: return
	_task_at = at
	var d := dir
	_task = WorkerThreadPool.add_task(func(): _result = generate(_task_at, d))

func _virus_mesh() -> ArrayMesh:
	var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var body := SphereMesh.new(); body.radius = 1.0; body.height = 2.0; body.radial_segments = 24; body.rings = 12
	add_prim(st, body, Transform3D(), Color(0, 0, 0))
	var stalk := CylinderMesh.new(); stalk.top_radius = 0.06; stalk.bottom_radius = 0.09; stalk.height = 0.32; stalk.radial_segments = 6; stalk.rings = 1
	var club := SphereMesh.new(); club.radius = 0.13; club.height = 0.2; club.radial_segments = 8; club.rings = 4
	var n := 42
	for i in n:   # Fibonacci sphere
		var y := 1.0 - (i + 0.5) * 2.0 / n; var rr := sqrt(1.0 - y * y); var ph := i * 2.39996
		var d := Vector3(cos(ph) * rr, y, sin(ph) * rr)
		var b := Basis(Quaternion(Vector3.UP, d))
		add_prim(st, stalk, Transform3D(b, d * 1.12), Color(0, 1, 0))
		add_prim(st, club, Transform3D(b, d * 1.32), Color(0, 1, 0))
	st.index()
	return st.commit()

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
	for n in xf.size():
		mm.set_instance_transform(n, xf[n]); vbase.append(xf[n]); vrnd.append(rng.randf())
	vrnd[0] = 1.0   # the docking virus is never thinned out by masks
	return mm

## An antibody: a Y of three short rods, ~0.5 virus radii tall. Tips of the arms point along -Y,
## so a pose that puts -Y at the virus centre binds the arms onto the spikes.
func _antibody_mesh() -> ArrayMesh:
	var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var rod := CapsuleMesh.new(); rod.radius = 0.045; rod.height = 0.3; rod.radial_segments = 6; rod.rings = 2
	add_prim(st, rod, Transform3D(Basis(), Vector3(0, 0.15, 0)), Color.WHITE)
	for sgn in [-1.0, 1.0]:
		var b := Basis(Vector3(0, 0, 1), sgn * 2.5)
		add_prim(st, rod, Transform3D(b, Vector3(sgn * 0.09, -0.06, 0)), Color.WHITE)
	st.index()
	return st.commit()

func _antibodies() -> MultiMesh:
	var rng := RandomNumberGenerator.new(); rng.seed = 21
	for v in vbase.size():
		var n := 14 if v == 0 else 7
		for k in n:
			var d := Vector3(rng.randf_range(-1, 1), rng.randf_range(-1, 1), rng.randf_range(-1, 1)).normalized()
			var b := Basis(Quaternion(Vector3.UP, d)).rotated(d, rng.randf() * TAU)
			ab_rel.append(Transform3D(b, d * 1.62)); ab_of.append(v)
	abs_mm = MultiMesh.new(); abs_mm.transform_format = MultiMesh.TRANSFORM_3D
	abs_mm.mesh = _antibody_mesh(); abs_mm.instance_count = ab_rel.size()
	return abs_mm

## Where each virus is now: free ones drift, the focus one docks and slips in, masks thin them out.
func _virus_now(i: int) -> Transform3D:
	var t := vbase[i]
	var r := vrnd[i]
	var keep := smoothstep(rig.mask_k * 0.55 - 0.05, rig.mask_k * 0.55 + 0.05, r) if i > 0 else 1.0
	if i == 0:
		var c := fmod(clock, DOCK_T) / DOCK_T
		var v: float = rig.vax_k
		var gap := VIRUS_R * (12.0 * (1.0 - smoothstep(0.0, 0.45, c)) + 1.6 * v)   # glides in; held off when vaccinated
		var enter := smoothstep(0.6, 0.9, c) * (1.0 - v)
		var pos := dir * (VIRUS_R * 1.25 + gap - VIRUS_R * 2.6 * enter)
		var s := 1.0 - smoothstep(0.82, 0.95, c) * (1.0 - v)
		s *= 1.0 - MolLevel.handoff(rig.L) + 1e-4   # hands over to the molecular scale's virus
		return Transform3D(t.basis.rotated(dir, clock * 0.3) * s, pos)
	if i > 26:
		var off := Vector3(sin(clock * 0.4 + r * 30.0), cos(clock * 0.33 + r * 17.0), sin(clock * 0.37 + r * 9.0)) * VIRUS_R * 3.0
		t.origin += off
		t.basis = t.basis.rotated(Vector3(r, 1.0 - r, 0.5).normalized(), clock * (0.2 + r * 0.3))
	t.basis = t.basis * keep
	return t

func _exit_tree() -> void:
	if _task >= 0: WorkerThreadPool.wait_for_task_completion(_task); _task = -1

func update(l: float, view_m: float, px_m: float, a: float) -> void:
	_stream(l)
	# Away from the target cell the focus rests on a cell membrane too, as it does at the start:
	# a focus cell sits under it and the lattice cells it overlaps shrink aside (cell.gdshader).
	var at := Vector3(0.0, rig.micro_y - rig.cell_oy, rig.micro_z - rig.cell_oz) / unit_m
	var fk := smoothstep(1.2, 2.2, at.length())
	var fc := -dir * R0 + at
	focus_cell.multimesh.set_instance_transform(0, Transform3D(Basis().scaled(Vector3.ONE * R0 * maxf(fk, 0.001)), fc))
	focus_cell.visible = fk > 0.0
	cmat.set_shader_parameter("focus_k", fk)
	cmat.set_shader_parameter("focus_c", to_global(fc))
	cmat.set_shader_parameter("focus_r", SP * 0.95 * scale.x)
	var px_u := px_m / unit_m
	cmat.set_shader_parameter("px_u", px_u)
	cmat.set_shader_parameter("outbreak", rig.outbreak_local)
	# The level fade dithers the cells, viruses and antibodies out too, not only the skin plane.
	cmat.set_shader_parameter("fade", a); vmat.set_shader_parameter("fade", a); ab_mat.albedo_color.a = a
	vmat.set_shader_parameter("outbreak", rig.outbreak_local)
	vmat.set_shader_parameter("vax", rig.vax_k)
	cmat.set_shader_parameter("protect", rig.vax_k)
	clock += get_process_delta_time()
	var mm := vir.multimesh
	var now: Array[Transform3D] = []
	for i in vbase.size():
		var t := _virus_now(i); now.append(t); mm.set_instance_transform(i, t)
	# Antibodies arrive one by one once the vaccine is on, each binding onto its virus.
	var vk: float = rig.vax_k * minf(rig.outbreak_local * 4.0, 1.0)
	for k in ab_rel.size():
		var arrive := smoothstep(float(k % 7) / 7.0 * 0.6, float(k % 7) / 7.0 * 0.6 + 0.4, vk)
		var rel := ab_rel[k]
		rel.origin *= 1.0 + 2.5 * (1.0 - arrive)   # they come in from further out
		var t := now[ab_of[k]] * rel.scaled(Vector3.ONE * maxf(rig.outbreak_local, 0.0001))   # the virus mesh scales with outbreak
		t.basis = t.basis * maxf(arrive, 0.0001)
		abs_mm.set_instance_transform(k, t)
	# The dead outer layer thins away as the camera reaches it.
	var cam_u := 1.374 * view_m / unit_m
	smat.set_shader_parameter("px_mm", px_m * 1000.0)
	# The outer layer's pattern continues the skin above. The plane sits over the focus, and its
	# pattern is offset by the focus (plane x is level -y, plane z is level z), so it stays put.
	surface.position = Vector3(SURF, at.y, at.z)
	smat.set_shader_parameter("offset_mm", Vector2(-rig.micro_y, rig.micro_z) * 1000.0)
	smat.set_shader_parameter("outbreak", rig.outbreak_local)
	smat.set_shader_parameter("alpha", a * smoothstep(SURF / dir.x * 1.05, SURF / dir.x * 2.2, cam_u))
	surface.visible = cam_u > SURF / dir.x * 1.05
