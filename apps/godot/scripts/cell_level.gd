extends ZoomLevel
## Inside the skin. Unit: 10 um. The dead outer layer lies 25 um above the focus; below it
## living cells with nuclei. The focus is the membrane of one cell where a virus docks.
const SURF := 2.5                 # height of the skin surface above the focus (units, +X)
const PITCH := 50.0               # camera pitch at these scales (zoom_rig.pitch_for)
const R0 := 0.62                  # radius of the target cell
const VIRUS_R := 0.0055           # 55 nm
const NM := 55.0                  # nm in VIRUS_R
var dir: Vector3
var cmat: ShaderMaterial
var solid: Shader; var fading: Shader   # the cells' shader, and the one that can dither them out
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
var vir_far: MultiMeshInstance3D
var near_cells: MultiMeshInstance3D   # the lattice cells nearest the line of sight, drawn rounder
var fine_mesh: SphereMesh
var focus_cell: MultiMeshInstance3D   # the cell under the focus once you travel away from the target cell
var cell_mesh: SphereMesh
var ab_mat: ShaderMaterial
var cam_far := 1.0                    # the camera's distance from the focus (units)
var hero: Node3D                      # the docking virus, in full detail
var hero_mats: Array[ShaderMaterial] = []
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
	smat = ShaderMaterial.new(); smat.shader = load("res://shaders/stratum.gdshader"); smat.set_shader_parameter("grain", load("res://scripts/skin_level.gd").grain())
	smat.set_shader_parameter("mm_per_unit", 0.01); smat.set_shader_parameter("radius_mm", 1.0e6)
	surface = MeshInstance3D.new(); surface.mesh = pm; surface.material_override = smat
	surface.rotation.z = -PI / 2.0; surface.position.x = SURF
	surface.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(surface)
	solid = load("res://shaders/cell.gdshader"); fading = load("res://shaders/cell_fade.gdshader")
	cmat = ShaderMaterial.new(); cmat.shader = solid
	cmat.set_shader_parameter("noise", load("res://assets/molecules/cell_noise.res"))
	cell_mesh = SphereMesh.new(); cell_mesh.radius = 1.0; cell_mesh.height = 2.0; cell_mesh.radial_segments = 28; cell_mesh.rings = 14
	fine_mesh = SphereMesh.new(); fine_mesh.radius = 1.0; fine_mesh.height = 2.0; fine_mesh.radial_segments = 72; fine_mesh.rings = 36
	near_cells = MultiMeshInstance3D.new(); near_cells.material_override = cmat; near_cells.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(near_cells)
	cells = MultiMeshInstance3D.new(); cells.multimesh = _to_multimesh(generate(Vector2.ZERO, dir)); cells.material_override = cmat
	cells.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var fm := MultiMesh.new(); fm.transform_format = MultiMesh.TRANSFORM_3D; fm.use_custom_data = true
	fm.mesh = fine_mesh; fm.instance_count = 1; fm.set_instance_custom_data(0, Color(0.5, 0.0, 1.0, 1.0))   # as the target cell, not infected
	focus_cell = MultiMeshInstance3D.new(); focus_cell.multimesh = fm; focus_cell.material_override = cmat
	focus_cell.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(focus_cell)
	add_child(cells)
	vmat = ShaderMaterial.new(); vmat.shader = load("res://shaders/virus.gdshader")
	vir = MultiMeshInstance3D.new(); vir.multimesh = _viruses(); vir.material_override = vmat
	vir.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(vir)
	vir_far = MultiMeshInstance3D.new(); vir_far.multimesh = MultiMesh.new(); vir_far.multimesh.transform_format = MultiMesh.TRANSFORM_3D
	vir_far.multimesh.mesh = _virion_mesh(true); vir_far.multimesh.instance_count = vbase.size(); vir_far.material_override = vmat
	vir_far.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(vir_far)
	_build_hero()
	var ai := MultiMeshInstance3D.new(); ai.multimesh = _antibodies()
	var am := MolLevel._protein_mat(Color(0.62, 0.50, 0.22), Color(0.80, 0.66, 0.30), 12.0); am.set_shader_parameter("flex", 0.0)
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
	for i in range(-4, 3):   # packed this tight, nothing shows from deeper
		for j in range(j0 - 7, j0 + 8):
			for k in range(k0 - 7, k0 + 8):
				var rng := RandomNumberGenerator.new(); rng.seed = hash([i, j, k, 5])
				var p := centre + Vector3(float(i) * SP * 0.9, (j + 0.5 * (i % 2)) * SP, (k + 0.5 * (i % 2)) * SP)
				p += Vector3(rng.randf_range(-0.15, 0.15), rng.randf_range(-0.2, 0.2), rng.randf_range(-0.2, 0.2))
				var r := rng.randf_range(0.60, 0.78)   # packed tight: neighbours press flat against each other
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
	var foot := Vector3(0.0, r["at"].x, r["at"].y)
	var near := range(xf.size()).filter(func(n): var o: Vector3 = xf[n].origin - foot; return o.x > -1.6 and (o - dir * o.dot(dir)).length() < 2.6)
	near_cells.multimesh = _cells_of(xf, cd, near, fine_mesh)
	var rest := {}
	for n in near: rest[n] = true
	var mm := _cells_of(xf, cd, range(xf.size()).filter(func(n): return not rest.has(n)), cell_mesh)
	built_at = r["at"]
	return mm

static func _cells_of(xf: Array[Transform3D], cd: PackedColorArray, which: Array, mesh: Mesh) -> MultiMesh:
	var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.use_custom_data = true
	mm.mesh = mesh; mm.instance_count = which.size()
	for n in which.size(): mm.set_instance_transform(n, xf[which[n]]); mm.set_instance_custom_data(n, cd[which[n]])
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

## The virions round about, each a single mesh: envelope radius 1 = VIRUS_R. Near ones have every spike; those only
## specks on screen (far) the same spikes as plain knobs.
func _virion_mesh(far := false) -> ArrayMesh:
	var k := 1.0 / NM
	var pv := PackedVector3Array(); var nv := PackedVector3Array(); var cv := PackedColorArray(); var iv := PackedInt32Array()
	var body := SphereMesh.new(); body.radius = MolLevel.ENV_R * k; body.height = body.radius * 2.0; body.radial_segments = 16 if far else 48; body.rings = 8 if far else 24
	var sa := body.get_mesh_arrays()
	pv.append_array(sa[Mesh.ARRAY_VERTEX]); nv.append_array(sa[Mesh.ARRAY_NORMAL]); iv.append_array(sa[Mesh.ARRAY_INDEX])
	cv.resize(pv.size()); cv.fill(Color(0.9, 0.0, 0.0, 0.0))
	var sp := _knob(MolLevel.protein("spike-lo").get_aabb()) if far else MolLevel.protein("spike-lo").surface_get_arrays(0)
	var poses := MolLevel.spike_poses(); var mid := Vector3(0, MolLevel.TIP + MolLevel.ENV_R, 0)
	for n in poses.size():
		var t := poses[n]; var o := pv.size()
		for i in sp[Mesh.ARRAY_VERTEX].size():
			pv.append((t * sp[Mesh.ARRAY_VERTEX][i] + mid) * k); nv.append(t.basis * sp[Mesh.ARRAY_NORMAL][i])
			var c: Color = sp[Mesh.ARRAY_COLOR][i]; c.a = 1.0; cv.append(c)
		for i in sp[Mesh.ARRAY_INDEX]: iv.append(o + i)
	var arr := []; arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = pv; arr[Mesh.ARRAY_NORMAL] = nv; arr[Mesh.ARRAY_COLOR] = cv; arr[Mesh.ARRAY_INDEX] = iv
	var m := ArrayMesh.new(); m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	return m

## A spike seen from afar: a ball for the head on a thin stalk, filling the same box.
static func _knob(box: AABB) -> Array:
	var ball := SphereMesh.new(); ball.radius = 0.5; ball.height = 1.0; ball.radial_segments = 6; ball.rings = 3
	var a := ball.get_mesh_arrays(); var out := []; out.resize(Mesh.ARRAY_MAX)
	var pv := PackedVector3Array(); var nv := PackedVector3Array(); var cv := PackedColorArray(); var iv := PackedInt32Array()
	for part in 2:   # the head is at the low end: the tip points down
		var size := box.size * (Vector3(0.95, 0.55, 0.95) if part == 0 else Vector3(0.3, 0.6, 0.3))
		var at := box.get_center(); at.y = box.position.y + size.y * 0.5 if part == 0 else box.end.y - size.y * 0.5
		var o := pv.size()
		for i in a[Mesh.ARRAY_VERTEX].size():
			pv.append(at + a[Mesh.ARRAY_VERTEX][i] * size); nv.append(a[Mesh.ARRAY_NORMAL][i]); cv.append(Color(0.85, 1.0 - part, 0.3))
		for i in a[Mesh.ARRAY_INDEX]: iv.append(o + i)
	out[Mesh.ARRAY_VERTEX] = pv; out[Mesh.ARRAY_NORMAL] = nv; out[Mesh.ARRAY_COLOR] = cv; out[Mesh.ARRAY_INDEX] = iv
	return out

## The virus docking at the focus: the molecular scale's own virion with lighter spikes, about its centre, in nm.
func _build_hero() -> void:
	hero = Node3D.new(); add_child(hero)
	var mid := Vector3(0, MolLevel.TIP + MolLevel.ENV_R, 0)
	var em := ShaderMaterial.new(); em.shader = load("res://shaders/mol_envelope.gdshader")
	var sm := SphereMesh.new(); sm.radius = MolLevel.ENV_R; sm.height = sm.radius * 2.0; sm.radial_segments = 64; sm.rings = 32
	var env := MeshInstance3D.new(); env.mesh = sm; env.material_override = em; hero.add_child(env)
	var pm := MolLevel._protein_mat(Color(0.46, 0.16, 0.12), Color(0.70, 0.27, 0.15), MolLevel.TIP)
	var xf := MolLevel.spike_poses(); xf.append(Transform3D(Basis(), Vector3(0, -MolLevel.TIP, 0)))   # with the focus spike
	var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.use_custom_data = true
	mm.mesh = MolLevel.protein("spike-mid"); mm.instance_count = xf.size()
	for i in xf.size():
		mm.set_instance_transform(i, Transform3D(xf[i].basis, xf[i].origin + mid)); mm.set_instance_custom_data(i, Color(vrnd[i % vrnd.size()], 0, 0, 0))
	var mi := MultiMeshInstance3D.new(); mi.multimesh = mm; mi.material_override = pm; hero.add_child(mi)
	hero_mats = [em, pm]
	for c in hero.get_children(): c.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF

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
	mm.mesh = _virion_mesh(); mm.instance_count = xf.size()
	for n in xf.size():
		mm.set_instance_transform(n, xf[n]); vbase.append(xf[n]); vrnd.append(rng.randf())
	vrnd[0] = 1.0   # the docking virus is never thinned out by masks
	return mm

## Antibodies: each binds the tip of a spike with one arm (mesh in nm, that arm's tip at its origin, +Y away).
func _antibodies() -> MultiMesh:
	var rng := RandomNumberGenerator.new(); rng.seed = 21
	for v in vbase.size():
		var n := 14 if v == 0 else 7
		for k in n:
			var d := Vector3(rng.randf_range(-1, 1), rng.randf_range(-1, 1), rng.randf_range(-1, 1)).normalized()
			var b := Basis(Quaternion(Vector3.UP, d)).rotated(d, rng.randf() * TAU).scaled(Vector3.ONE / NM)
			ab_rel.append(Transform3D(b, d * 1.12)); ab_of.append(v)
	abs_mm = MultiMesh.new(); abs_mm.transform_format = MultiMesh.TRANSFORM_3D
	abs_mm.mesh = MolLevel.protein("antibody-lo"); abs_mm.instance_count = ab_rel.size()
	return abs_mm

## Where each virus is now: free ones drift, the focus one docks and slips in, masks thin them out.
func _virus_now(i: int) -> Transform3D:
	var t := vbase[i]
	var r := vrnd[i]
	var keep := smoothstep(rig.mask_k * 0.55 - 0.05, rig.mask_k * 0.55 + 0.05, r) if i > 0 else 1.0
	if i == 0:
		var c := fmod(clock, DOCK_T) / DOCK_T
		var v: float = rig.vax_k
		var near := smoothstep(-5.7, -6.3, rig.L)   # close in it stays docked, posed as the molecular scale's virion
		var gap := VIRUS_R * (12.0 * (1.0 - smoothstep(0.0, 0.45, c)) * (1.0 - near) + 1.6 * v * (1.0 - near))   # glides in; held off when vaccinated
		var enter := smoothstep(0.6, 0.9, c) * (1.0 - v) * (1.0 - near)
		var out := (MolLevel.TIP + MolLevel.ENV_R) / NM
		var pose := MolLevel.scene_basis(PITCH) * Basis(Vector3(0, 0, 1), PI)
		var up := -(pose * Vector3.UP)              # from the receptor to the virion's centre
		var pos := (dir.lerp(up, near)).normalized() * (VIRUS_R * out + gap - VIRUS_R * 2.6 * enter)
		var s := 1.0 - smoothstep(0.82, 0.95, c) * (1.0 - v) * (1.0 - near)
		var q := Quaternion(t.basis.orthonormalized().rotated(dir, clock * 0.3)).slerp(Quaternion(pose), near)
		# There the membrane is seen edge on, here face on: it stands clear in front of the cell, drawn just as large and in the same place on screen.
		var clear := VIRUS_R * 80.0 / NM * near; var k := maxf(1.0 - clear / maxf(cam_far, clear * 2.0), 0.1)
		return Transform3D(Basis(q).scaled(Vector3.ONE * VIRUS_R * maxf(s, 1e-4) * lerpf(1.0, k, near)), pos * lerpf(1.0, k, near) + dir * clear)
	if i > 26:
		var off := Vector3(sin(clock * 0.4 + r * 30.0), cos(clock * 0.33 + r * 17.0), sin(clock * 0.37 + r * 9.0)) * VIRUS_R * 3.0
		t.origin += off
		t.basis = t.basis.rotated(Vector3(r, 1.0 - r, 0.5).normalized(), clock * (0.2 + r * 0.3))
	# An outbreak brings more of them, one after another; each is its full size.
	t.basis = t.basis * maxf(keep * smoothstep(r * 0.92, r * 0.92 + 0.06, rig.outbreak_local), 1e-6)
	return t

func _exit_tree() -> void:
	if _task >= 0: WorkerThreadPool.wait_for_task_completion(_task); _task = -1

func update(l: float, view_m: float, px_m: float, a: float) -> void:
	cam_far = 1.374 * view_m / unit_m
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
	cmat.set_shader_parameter("px_u", px_u); cmat.set_shader_parameter("dive", dir)
	cmat.set_shader_parameter("outbreak", rig.outbreak_local)
	# The level fade dithers the cells, viruses and antibodies out too, not only the skin plane.
	var sh := solid if a >= 0.999 else fading
	if cmat.shader != sh: cmat.shader = sh
	cmat.set_shader_parameter("fade", a); vmat.set_shader_parameter("fade", a); ab_mat.set_shader_parameter("fade", a)
	for m in hero_mats: m.set_shader_parameter("fade", a * (1.0 - MolLevel.handoff(l)))
	hero_mats[1].set_shader_parameter("vax", rig.vax_k)
	var grown := smoothstep(0.0, 0.03, rig.outbreak_local)   # the docking one comes with the first sign of it
	vmat.set_shader_parameter("outbreak", 1.0)
	vmat.set_shader_parameter("vax", rig.vax_k)
	cmat.set_shader_parameter("protect", rig.vax_k)
	clock += get_process_delta_time()
	# Each frame the ones in view go to the detailed mesh or, as specks, to the light one; the first is drawn by hero.
	var now: Array[Transform3D] = []; var close: Array[int] = []; var far_n := 0; var eye := dir * cam_far
	for i in vbase.size():
		var t := _virus_now(i); now.append(t)
		var size := t.basis.x.length() * 1.4; var off := t.origin - eye; var deep := -off.dot(dir)
		if i == 0: close.append(0); continue
		if size < VIRUS_R * 0.01 or deep < size * 0.2 or (off + dir * deep).length() > deep * 0.9 + size: continue
		if size / deep > 0.02: close.append(i)
		else: vir_far.multimesh.set_instance_transform(far_n, t); far_n += 1
	# Those near each other push apart instead of passing through; the docking one holds its place.
	for m in close.size():
		for n in range(m + 1, close.size()):
			var i := close[m]; var k := close[n]; var far_by := 1.0
			var gap := now[k].origin - now[i].origin
			if i == 0:   # it is drawn nearer the camera than it is (_virus_now), so these two are compared as seen
				far_by = (now[k].origin - eye).dot(dir) / (now[0].origin - eye).dot(dir)
				gap = eye + (now[k].origin - eye) / far_by - now[0].origin
			var short := (now[i].basis.x.length() + now[k].basis.x.length() / far_by) * 1.42 - gap.length()
			if short <= 0.0: continue
			var push := gap.normalized() * short * far_by
			if i > 0: push *= 0.5; now[i].origin -= push
			now[k].origin += push
	var near_n := close.size() - 1
	for n in near_n: vir.multimesh.set_instance_transform(n, now[close[n + 1]])
	vir.multimesh.visible_instance_count = near_n; vir_far.multimesh.visible_instance_count = far_n
	hero.transform = now[0] * Transform3D(Basis().scaled(Vector3.ONE * maxf(grown, 1e-4) / NM), Vector3.ZERO)
	hero.visible = rig.outbreak_local > 0.001 and l < -3.6 and MolLevel.handoff(l) < 1.0
	# Antibodies arrive one by one once the vaccine is on, each binding onto its virus.
	var vk: float = rig.vax_k * minf(rig.outbreak_local * 4.0, 1.0)
	for k in ab_rel.size():
		var arrive := smoothstep(float(k % 7) / 7.0 * 0.6, float(k % 7) / 7.0 * 0.6 + 0.4, vk)
		var rel := ab_rel[k]
		rel.origin *= 1.0 + 2.5 * (1.0 - arrive)   # they come in from further out
		var t := now[ab_of[k]] * rel.scaled(Vector3.ONE * (maxf(grown, 1e-4) if ab_of[k] == 0 else 1.0))
		t.basis = t.basis * maxf(arrive, 0.0001)
		abs_mm.set_instance_transform(k, t)
	# The dead outer layer thins away as the camera reaches it.
	var cam_u := 1.374 * view_m / unit_m
	smat.set_shader_parameter("px_mm", px_m * 1000.0); smat.set_shader_parameter("tone", rig.skin_tone)
	# The outer layer's pattern continues the skin above. The plane sits over the focus, and its
	# pattern is offset by the focus (plane x is level -y, plane z is level z), so it stays put.
	surface.position = Vector3(SURF, at.y, at.z)
	smat.set_shader_parameter("offset_mm", Vector2(-rig.micro_y, rig.micro_z) * 1000.0)
	smat.set_shader_parameter("outbreak", rig.outbreak_local)
	smat.set_shader_parameter("alpha", a * smoothstep(SURF / dir.x * 1.05, SURF / dir.x * 2.2, cam_u))
	surface.visible = cam_u > SURF / dir.x * 1.05 and l <= load("res://scripts/skin_level.gd").HANDOVER
	var open := cam_u < SURF / dir.x * 2.2   # under a whole outer layer nothing below is drawn
	cells.visible = open; near_cells.visible = open; focus_cell.visible = focus_cell.visible and open; vir.visible = open; vir_far.visible = open
