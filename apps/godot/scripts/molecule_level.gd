extends ZoomLevel
## The cell's surface at the scale of molecules, then atoms, then one atom's electrons. Unit: 1 nm.
## Built in a scene frame (the pivot): +Y is the membrane's normal, the camera looks across it
## from +X, a little above. The focus is a carbon atom on top of a receptor protein that stands
## on the membrane. In an outbreak a virus comes down and a spike's tip grips the receptor there;
## with the vaccine an antibody holds the tip, so it cannot.
## Sizes are real (a SARS-CoV-2-sized virion, 90 nm envelope, 18 nm spikes; a 14 nm receptor;
## CPK atom colours and van der Waals sizes); the atoms are generated, not read from a structure.
const TIP := 18.1                     # spike length, foot to tip (nm)
const HEAD_R := 4.0                   # radius of the spike's top lobe
const ENV_R := 45.0                   # envelope radius
const REC_H := 14.0                   # receptor height above the membrane
const MEM_HALF := 3000.0               # half the drawn membrane's width (nm)
const REC_R := 3.5                    # radius of the receptor's top lobe
const PATCH_R := 3.0                  # atoms are built over this radius round the contact
const GAP_BOUND := 0.32               # nm between the two surfaces' atom centres when gripping
const GAP_BLOCKED := 1.3              # with an antibody on the tip: held off, still in view at 4 nm
const TILT := 12.0                    # degrees the camera sits above the membrane's plane
const PITCH := 50.0                   # the rig's camera pitch at these scales (zoom_rig.pitch_for)
## Elements: CPK colour, van der Waals radius (nm), Slater cloud (inner zeta /nm, electrons, valence zeta /nm, electrons).
const EL := {
	"C": [Color(0.32, 0.33, 0.35), 0.170, Vector4(107.2, 2.0, 30.7, 4.0)],
	"N": [Color(0.19, 0.31, 0.93), 0.155, Vector4(126.1, 2.0, 36.9, 5.0)],
	"O": [Color(0.90, 0.13, 0.09), 0.152, Vector4(144.8, 2.0, 43.0, 6.0)],
	"H": [Color(0.92, 0.92, 0.92), 0.110, Vector4(18.9, 1.0, 18.9, 0.0)],
	"S": [Color(0.93, 0.80, 0.18), 0.180, Vector4(300.0, 10.0, 34.3, 6.0)],
}
const SIZE := 0.8                     # drawn radius as a share of the van der Waals radius
const GOLD := Color(0.80, 0.62, 0.22) # the antibody's carbons
const TEAL := Color(0.22, 0.48, 0.47) # the receptor's carbons
const MAX_BONDS := 64
const CLOUD_R := 0.35

var pivot: Node3D
var bug: Node3D                       # the virion with its focus spike, tip atoms and antibodies
var rec_mat: ShaderMaterial
var spike_mat: ShaderMaterial
var focus_mat: ShaderMaterial
var abm: ShaderMaterial           # the antibodies on the virion (vaccine)
var env_mat: ShaderMaterial
var mem_mat: ShaderMaterial
var blob_mat: ShaderMaterial
var ab_mm: MultiMesh
var ab_pose: Array[Transform3D] = []
var ab_away: Array[Vector3] = []
var rec_atoms: MultiMeshInstance3D
var tip_atoms: MultiMeshInstance3D
var ab_atoms: MultiMeshInstance3D
var waters: MultiMeshInstance3D
var bonds: MultiMeshInstance3D
var clouds: MultiMeshInstance3D
var focus_spike: MeshInstance3D
var receptor: MeshInstance3D
var mem_node: MeshInstance3D
var blobs: Node3D
var atom_mat: ShaderMaterial
var bond_mat: ShaderMaterial
var cloud_mat: ShaderMaterial
var rec_polar: PackedVector3Array = []   # receptor N and O on its top surface (scene frame)
var tip_polar: PackedVector3Array = []   # spike-tip N and O (bug frame)
var ab_pairs: Array = []                 # [antibody atom, tip atom], both in the bug frame
var water0: Array = []
var clock := 0.0
var seam_bonds := 0                      # tip-to-receptor hydrogen bonds drawn this frame
var ab_bonds := 0                        # antibody-to-tip hydrogen bonds drawn this frame
var arrive := 0.0                        # 0: no virus about, 1: down on the receptor
var _reentered := true                   # hidden since the last update: start from this spot's outbreak
var gap := GAP_BLOCKED
var mol_oy := 0.0   # the skin offset (rig.micro_y, micro_z) where you came down to these scales, in 64-bit floats:
var mol_oz := 0.0   # a Vector2 would round a 5 cm offset to ~4 nm, more than the atomic patch's reach
const DRAG_GAIN := 3.0                   # the membrane is seen nearly edge-on: up drags travel further across it

## How far (nm) you can travel from the receptor at this L: across the membrane at molecular
## scales, over the 6 nm patch of atoms, and not at all once one atom fills the view.
static func reach(l: float) -> float:
	return lerpf(lerpf(500.0, 1.5, smoothstep(-7.4, -8.2, l)), 0.0, smoothstep(-8.8, -9.2, l))

## The scene-frame offset for a skin offset d (metres) at L l.
static func travel(d: Vector2, l: float) -> Vector3:
	var o := Vector3(DRAG_GAIN * d.x, 0.0, -d.y) * 1e9
	var r := reach(l)
	if o.length() > r: o = o.normalized() * r
	return o

## 0 above the handoff from the cell scale's docking virus, 1 below it.
static func handoff(l: float) -> float: return smoothstep(-6.42, -6.62, l)

func _notification(what: int) -> void:
	if what == NOTIFICATION_VISIBILITY_CHANGED and not visible: _reentered = true

## Where a render-space ray meets the membrane, in scene coordinates (nm), or null.
## With grow, the scene as it will be drawn once the view has zoomed in by that factor (this level
## sits at the origin, so a zoom scales it about the origin). Hits off the drawn membrane are null.
func membrane_point(o: Vector3, d: Vector3, grow := 1.0, bounded := true) -> Variant:
	var gt := Transform3D(Basis.from_scale(Vector3.ONE * grow), Vector3.ZERO) * pivot.global_transform
	var inv := gt.affine_inverse()
	var lo := inv * o; var ld := inv.basis * d
	if ld.y >= 0.0: return null
	var t := (-REC_H - lo.y) / ld.y
	if t <= 0.0: return null
	var hit := lo + ld * t
	if bounded and (absf(hit.x) > MEM_HALF or absf(hit.z) > MEM_HALF): return null
	return hit

## The change in skin offset (metres, as rig.micro_y, micro_z) that brings the membrane under
## screen point p to the centre of the view. Pinches use it so the lipid under the fingers stays
## put: the membrane is tilted and sits below the focus, so the rig's skin-plane hit is off here.
func membrane_delta(p: Vector2) -> Variant:
	var cam: Camera3D = rig.cam
	var q = membrane_point(cam.project_ray_origin(p), cam.project_ray_normal(p))
	var c = membrane_point(cam.global_position, -cam.global_position.normalized())
	if q == null or c == null: return null
	var dq: Vector3 = (c as Vector3) - (q as Vector3)
	return Vector2(dq.x / (DRAG_GAIN * 1e9), -dq.z / 1e9)

## The change in skin offset that keeps the lipid under screen point p under it once the view has
## zoomed from rig.L to l_target. The membrane lies below the zoom's centre, so its apparent scale
## does not follow the zoom factor: compare the pinch ray's hits before and after the zoom.
func membrane_zoom_delta(p: Vector2, l_target: float) -> Variant:
	var cam: Camera3D = rig.cam
	var o := cam.project_ray_origin(p); var d := cam.project_ray_normal(p)
	var q = membrane_point(o, d)
	# Only the lipid under the fingers now must be on the drawn membrane; after a zoom out the same
	# ray may pass its unshifted edge, and the pan that keeps that lipid in place is still wanted.
	var qt = membrane_point(o, d, pow(10.0, rig.L - l_target), false)
	if q == null or qt == null: return null
	var dq: Vector3 = (qt as Vector3) - (q as Vector3)
	return Vector2(dq.x / (DRAG_GAIN * 1e9), -dq.z / 1e9)

## Keeps the drag target inside what travel() can show at this L, so drags never pile up past the
## edge (reversing then moves the view at once). Called by the rig after its own clamp.
func clamp_micro(l_target: float) -> void:
	if l_target > -6.5: return
	# The view has not reached these scales yet (a fast zoom): the origin is where you are now,
	# as update() will set it, never one left from an earlier visit.
	if rig.L > -6.5: mol_oy = rig.micro_y; mol_oz = rig.micro_z
	var dy: float = rig.micro_y_t - mol_oy; var dz: float = rig.micro_z_t - mol_oz
	var ox := DRAG_GAIN * dy * 1e9; var oz := dz * 1e9
	var len := sqrt(ox * ox + oz * oz); var r := reach(l_target)
	if len <= r: return
	var k := r / len
	rig.micro_y_t = mol_oy + dy * k; rig.micro_z_t = mol_oz + dz * k

func _ready() -> void:
	unit_m = 1.0e-9; lo = -11.2; hi = -6.2; fade = 0.35; frame = ""
	pivot = Node3D.new(); add_child(pivot)
	pivot.basis = scene_basis(PITCH)
	_build_membrane()
	_build_virus()
	_build_atoms()

## Scene frame to render space: scene +X points at the camera tilted down by TILT, scene +Y is up on screen.
static func scene_basis(pitch_deg: float) -> Basis:
	var p := deg_to_rad(pitch_deg - TILT)
	var x := Vector3(cos(p), sin(p), 0.0)
	var y := Vector3(-sin(p), cos(p), 0.0)
	return Basis(x, y, x.cross(y))

## Height of a lobe's surface below its apex, for a point r from its axis (apex at 0, outward +Y).
static func dome(r2: float, rad: float) -> float:
	return sqrt(maxf(rad * rad - r2, 0.0)) - rad

## A molecule's surface (scripts/build_godot_proteins.py): nm, its foot at y = 0, standing along +Y.
static func protein(name: String) -> Mesh:
	var n: Node = load("res://assets/molecules/%s.glb" % name).instantiate()
	var m: Mesh = (n.find_children("*", "MeshInstance3D", true, false) + [n]).filter(func(x): return x is MeshInstance3D)[0].mesh
	n.free()
	return m

static func _basis_up(u: Vector3, twist: float) -> Basis:
	var a := Vector3.UP if absf(u.y) < 0.9 else Vector3.RIGHT
	var x := a.cross(u).normalized(); var z := x.cross(u)
	return Basis(u, twist) * Basis(x, u, z)

static func _protein_mat(stalk: Color, head: Color, len: float) -> ShaderMaterial:
	var m := ShaderMaterial.new(); m.shader = load("res://shaders/mol_spike.gdshader")
	m.set_shader_parameter("stalk_col", Vector3(stalk.r, stalk.g, stalk.b))
	m.set_shader_parameter("head_col", Vector3(head.r, head.g, head.b))
	m.set_shader_parameter("TIP", len)
	return m

## The membrane, the receptor at the focus, and other proteins scattered over the membrane.
func _build_membrane() -> void:
	mem_mat = ShaderMaterial.new(); mem_mat.shader = load("res://shaders/membrane.gdshader")
	var pm := PlaneMesh.new(); pm.size = Vector2(6000, 6000)
	var mem := MeshInstance3D.new(); mem.mesh = pm; mem.material_override = mem_mat; mem_node = mem
	mem.position = Vector3(0, -REC_H, 0)
	pivot.add_child(mem)
	rec_mat = _protein_mat(Color(0.13, 0.30, 0.34), Color(0.17, 0.44, 0.46), REC_H)
	rec_mat.set_shader_parameter("flex", 0.0)
	var rm := protein("receptor")
	receptor = MeshInstance3D.new(); receptor.mesh = rm; receptor.material_override = rec_mat
	receptor.position = Vector3(0, -REC_H, 0)
	pivot.add_child(receptor)
	# Other proteins on the membrane: more receptors, and low lumps.
	blob_mat = _protein_mat(Color(0.20, 0.24, 0.36), Color(0.34, 0.32, 0.46), REC_H)
	blob_mat.set_shader_parameter("flex", 0.6)
	# What else stands on it: receptors, channels and sugar-coated strands, crowded as on a real cell.
	var rng := RandomNumberGenerator.new(); rng.seed = 404
	var kinds := ["receptor-far", "channel-far", "mucin-far"]; var xf := [[], [], []]; var spots := PackedVector2Array(); var tries := 0
	while spots.size() < 620 and tries < 8000:
		tries += 1
		var wide := 90.0 + 640.0 * rng.randf()
		var p := Vector2(rng.randf_range(-1, 1), rng.randf_range(-1, 1)) * wide
		var clear := p.length() < 15.0 or (p.x > 0.0 and absf(p.y) < 12.0 and p.x < 160.0)   # off the line of sight
		if clear: continue
		var ok := true
		for q in spots: if q.distance_squared_to(p) < 72.0: ok = false; break
		if not ok: continue
		spots.append(p)
		var roll := rng.randf(); var k := 0 if roll < 0.42 else (1 if roll < 0.75 else 2)
		var b := Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3.ONE * rng.randf_range(0.8, 1.1))
		b = Basis(Vector3(rng.randf_range(-1, 1), 0, rng.randf_range(-1, 1)).normalized(), rng.randf_range(0.0, 0.3)) * b
		xf[k].append(Transform3D(b, Vector3(p.x, -REC_H - 0.3, p.y)))
	# The fluid above is as crowded: loose proteins at every depth, thinning into the haze. None in the way of the view.
	kinds.append("channel-far"); kinds.append("antibody"); xf.append([]); xf.append([])
	for n in 420:
		var r := 26.0 + 420.0 * pow(rng.randf(), 0.7); var a := rng.randf() * TAU
		var q := Vector3(cos(a) * r, -REC_H + 24.0 + rng.randf() * (40.0 + r * 0.9), sin(a) * r)
		if q.x > -8.0 and absf(q.z) < 16.0 + q.x * 0.45: continue
		var turn := Basis(Vector3(rng.randf_range(-1, 1), rng.randf_range(-1, 1), rng.randf_range(-1, 1)).normalized(), rng.randf() * TAU)
		xf[4 if n % 6 == 0 else 3].append(Transform3D(turn.scaled(Vector3.ONE * rng.randf_range(0.45, 0.95)), q))
	blobs = Node3D.new(); pivot.add_child(blobs)
	for k in kinds.size():
		var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.use_custom_data = true
		mm.mesh = protein(kinds[k]); mm.instance_count = xf[k].size()
		for i in xf[k].size():
			mm.set_instance_transform(i, xf[k][i]); mm.set_instance_custom_data(i, Color(rng.randf(), 0, 0, 0))
		var mi := MultiMeshInstance3D.new(); mi.multimesh = mm; mi.material_override = blob_mat; blobs.add_child(mi)

## Where the virion's spikes stand (nm, in the focus spike's frame, whose own place is left free). The cell scale's
## docking virus uses the same ones, so it is the same particle at both scales.
static func spike_poses() -> Array[Transform3D]:
	var centre := Vector3(0, -TIP - ENV_R, 0)
	var rng := RandomNumberGenerator.new(); rng.seed = 31
	var xf: Array[Transform3D] = []
	var n := 96
	for i in n:
		var yy := 1.0 - 2.0 * (i + 0.5) / n
		var r := sqrt(1.0 - yy * yy); var th := PI * (3.0 - sqrt(5.0)) * i
		var u := Vector3(r * cos(th), yy, r * sin(th))
		if u.y > 0.96: continue   # the focus spike's place
		u = (u + Vector3(rng.randf_range(-1, 1), rng.randf_range(-1, 1), rng.randf_range(-1, 1)) * 0.06).normalized()
		xf.append(Transform3D(_basis_up(u, rng.randf() * TAU), centre + u * ENV_R))
	return xf

## The virion. The bug node's frame is the focus spike's: its apex at the origin, +Y outward.
## In the scene the spike points down onto the receptor.
func _build_virus() -> void:
	bug = Node3D.new(); pivot.add_child(bug)
	bug.basis = Basis(Vector3(0, 0, 1), PI)   # spike +Y to scene -Y
	env_mat = ShaderMaterial.new(); env_mat.shader = load("res://shaders/mol_envelope.gdshader")
	var centre := Vector3(0, -TIP - ENV_R, 0)
	var sm := SphereMesh.new(); sm.radius = ENV_R; sm.height = ENV_R * 2.0; sm.radial_segments = 64; sm.rings = 32
	var env := MeshInstance3D.new(); env.mesh = sm; env.material_override = env_mat; env.position = centre
	bug.add_child(env)
	spike_mat = _protein_mat(Color(0.46, 0.16, 0.12), Color(0.70, 0.27, 0.15), TIP)
	var mesh := protein("spike-far")
	var rng := RandomNumberGenerator.new(); rng.seed = 32
	var xf := spike_poses()
	var spikes := MultiMesh.new(); spikes.transform_format = MultiMesh.TRANSFORM_3D; spikes.use_custom_data = true
	spikes.mesh = mesh; spikes.instance_count = xf.size()
	for i in xf.size():
		spikes.set_instance_transform(i, xf[i]); spikes.set_instance_custom_data(i, Color(rng.randf(), 0, 0, 0))
	var smi := MultiMeshInstance3D.new(); smi.multimesh = spikes; smi.material_override = spike_mat
	bug.add_child(smi)
	focus_mat = _protein_mat(Color(0.46, 0.16, 0.12), Color(0.70, 0.27, 0.15), TIP)
	focus_spike = MeshInstance3D.new(); focus_spike.mesh = protein("spike"); focus_spike.material_override = focus_mat
	focus_spike.position = Vector3(0, -TIP, 0)
	bug.add_child(focus_spike)
	# Antibodies (vaccine): one on the focus spike's tip, others on every fifth spike.
	abm = _protein_mat(Color(0.62, 0.50, 0.22), Color(0.80, 0.66, 0.30), 12.0); abm.set_shader_parameter("flex", 0.0)
	var side := Vector3(0, 0, 1)
	_add_antibody(Vector3(0, -HEAD_R, 0) + (Vector3.UP * 0.35 + side).normalized() * HEAD_R, (Vector3.UP * 0.25 + side).normalized())
	for i in range(0, xf.size(), 5):
		var t := xf[i]
		var up := t.basis.y.normalized(); var sd := t.basis.x.normalized()
		_add_antibody(t.origin + up * (TIP - HEAD_R) + (up * 0.55 + sd * 0.83).normalized() * HEAD_R, (up * 0.4 + sd).normalized())
	ab_mm = MultiMesh.new(); ab_mm.transform_format = MultiMesh.TRANSFORM_3D; ab_mm.mesh = protein("antibody")
	ab_mm.instance_count = ab_pose.size()
	var ami := MultiMeshInstance3D.new(); ami.multimesh = ab_mm; ami.material_override = abm
	bug.add_child(ami)

func _add_antibody(contact: Vector3, away: Vector3) -> void:
	var y := away; var x := y.cross(Vector3(0, 0, 1))
	if x.length() < 0.5: x = y.cross(Vector3(1, 0, 0))
	x = x.normalized()
	ab_pose.append(Transform3D(Basis(x, y, x.cross(y)), contact)); ab_away.append(away)

## Atoms on two surfaces that face each other: the receptor's top (scene frame) and the spike's
## tip (bug frame), the antibody's binding loops on the tip's side, waters, and electron clouds.
func _build_atoms() -> void:
	var sphere := SphereMesh.new(); sphere.radius = 1.0; sphere.height = 2.0; sphere.radial_segments = 14; sphere.rings = 7
	atom_mat = ShaderMaterial.new(); atom_mat.shader = load("res://shaders/atom.gdshader")
	var rng := RandomNumberGenerator.new(); rng.seed = 77
	var rec := [[Vector3.ZERO, "C", 0.0]]   # the focus atom: a carbon at the very top of the receptor
	rec.append_array(_surface_atoms(rng, REC_R, true, rec_polar))
	rec_atoms = _atom_instance(sphere, rec, TEAL, pivot)
	var tip := _surface_atoms(rng, HEAD_R, false, tip_polar)
	_match_interface(tip)
	tip_atoms = _atom_instance(sphere, tip, EL["C"][0], bug)
	# The antibody's binding loops, on the tip's +Z side (where its arm grips).
	var abl := []
	for i in range(-9, 10):
		for j in range(1, 12):
			for k in 4:
				var x := i * 0.28 + rng.randf_range(-0.06, 0.06); var z := j * 0.28 + rng.randf_range(-0.06, 0.06)
				if z < 0.5 or x * x + z * z > 3.0 * 3.0 or rng.randf() < 0.25: continue
				var y := dome(x * x + z * z, HEAD_R) + 0.30 + k * 0.25 + rng.randf_range(-0.05, 0.05)
				var e := _pick(rng, true)
				var p := Vector3(x, y, z)
				abl.append([p, e, 1.0])
				if k == 0 and (e == "N" or e == "O"):
					var best := Vector3.INF; var bd := 0.45
					for q in tip_polar:
						if q.distance_to(p) < bd: bd = q.distance_to(p); best = q
					if best != Vector3.INF: ab_pairs.append([p, best])
	ab_atoms = _atom_instance(sphere, abl, GOLD, bug)
	# Waters in the seam and round it, kept off the line from the camera to the focus.
	while water0.size() < 40:
		var x := rng.randf_range(-3.2, 3.2); var z := rng.randf_range(-3.2, 3.2)
		if x * x + z * z > 3.3 * 3.3 or (x > -0.2 and absf(z) < 0.7): continue
		var y := dome(x * x + z * z, REC_R) + rng.randf_range(0.30, 2.2)
		water0.append([Vector3(x, y, z), Vector3(rng.randf() * TAU, rng.randf() * TAU, rng.randf() * TAU),
			Vector3(rng.randf_range(-1, 1), rng.randf_range(-1, 1), rng.randf_range(-1, 1)).normalized()])
	var wm := MultiMesh.new(); wm.transform_format = MultiMesh.TRANSFORM_3D; wm.use_colors = true; wm.use_custom_data = true
	wm.mesh = sphere; wm.instance_count = water0.size() * 3
	for i in wm.instance_count:
		wm.set_instance_color(i, EL["O"][0] if i % 3 == 0 else EL["H"][0]); wm.set_instance_custom_data(i, Color(0, 0, 0, 0))
	waters = MultiMeshInstance3D.new(); waters.multimesh = wm; waters.material_override = atom_mat
	pivot.add_child(waters)
	bond_mat = ShaderMaterial.new(); bond_mat.shader = load("res://shaders/hbond.gdshader")
	var cyl := CylinderMesh.new(); cyl.top_radius = 0.018; cyl.bottom_radius = 0.018; cyl.height = 1.0; cyl.radial_segments = 6; cyl.rings = 1
	var bm := MultiMesh.new(); bm.transform_format = MultiMesh.TRANSFORM_3D; bm.use_custom_data = true
	bm.mesh = cyl; bm.instance_count = MAX_BONDS
	bonds = MultiMeshInstance3D.new(); bonds.multimesh = bm; bonds.material_override = bond_mat
	pivot.add_child(bonds)
	# Electron clouds: the focus carbon and its nearest neighbours.
	cloud_mat = ShaderMaterial.new(); cloud_mat.shader = load("res://shaders/e_cloud.gdshader")
	cloud_mat.set_shader_parameter("r_nm", CLOUD_R)
	var near := rec.filter(func(at): return (at[0] as Vector3).length() < 0.32)
	var cm := MultiMesh.new(); cm.transform_format = MultiMesh.TRANSFORM_3D; cm.use_custom_data = true
	var cs := SphereMesh.new(); cs.radius = 1.0; cs.height = 2.0; cs.radial_segments = 24; cs.rings = 12
	cm.mesh = cs; cm.instance_count = near.size()
	for i in near.size():
		cm.set_instance_transform(i, Transform3D(Basis().scaled(Vector3.ONE * CLOUD_R), near[i][0]))
		var z4: Vector4 = EL[near[i][1]][2]
		var nb := 1.0 if (near[i][0] as Vector3).length() < 1e-3 else -1.0   # neighbours: fewer samples (e_cloud)
		cm.set_instance_custom_data(i, Color(z4.x, z4.y * nb, z4.z, z4.w))
	clouds = MultiMeshInstance3D.new(); clouds.multimesh = cm; clouds.material_override = cloud_mat
	clouds.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	pivot.add_child(clouds)

## Two layers of atoms on a lobe's surface (apex at the origin, outward +Y), packed about 0.26 nm apart.
## The focus atom's spot is left free on the receptor.
static func _surface_atoms(rng: RandomNumberGenerator, rad: float, focus_free: bool, polar: PackedVector3Array) -> Array:
	var out := []
	var sp := 0.26
	var nn := int(PATCH_R / sp) + 1
	for layer in 2:
		for i in range(-nn, nn + 1):
			for j in range(-nn, nn + 1):
				var x := (i + 0.5 * layer) * sp + rng.randf_range(-0.08, 0.08)
				var z := (j + 0.5 * layer) * sp + rng.randf_range(-0.08, 0.08)
				var r2 := x * x + z * z
				if r2 > PATCH_R * PATCH_R: continue
				if focus_free and layer == 0 and r2 < 0.2 * 0.2: continue
				var y := dome(r2, rad) - 0.24 * layer + rng.randf_range(-0.03, 0.03)
				var e := _pick(rng, layer == 0)
				out.append([Vector3(x, y, z), e, 1.0])
				if layer == 0 and (e == "N" or e == "O"): polar.append(Vector3(x, y, z))
	return out

## A binding interface is complementary: where the receptor has an N or O near the centre, the
## spike tip has one opposite it, reaching across the seam to hydrogen-bond distance (0.29 nm) when
## the tip is down. The bug frame is the scene frame turned half round Z, so scene (x, z) is bug (-x, z).
func _match_interface(tip: Array) -> void:
	var used := {}
	for r in rec_polar:
		if r.x * r.x + r.z * r.z > 0.9 * 0.9 or used.size() >= 6: continue
		var bi := -1; var bd := 0.2
		for i in tip.size():
			var q: Vector3 = tip[i][0]
			if used.has(i) or q.y < dome(q.x * q.x + q.z * q.z, HEAD_R) - 0.12: continue   # top layer only
			var d := Vector2(q.x + r.x, q.z - r.z).length()
			if d < bd: bd = d; bi = i
		if bi < 0: continue
		used[bi] = true
		var q2: Vector3 = tip[bi][0]
		q2 = Vector3(-r.x, GAP_BOUND - r.y - 0.29, r.z)
		var old: Vector3 = tip[bi][0]
		var k := tip_polar.find(old)
		if k >= 0: tip_polar.remove_at(k)
		tip[bi] = [q2, "O" if (tip[bi][1] as String) != "N" else "N", 1.0]
		tip_polar.append(q2)

static func _pick(rng: RandomNumberGenerator, top: bool) -> String:
	var u := rng.randf()
	if top: return "C" if u < 0.50 else ("O" if u < 0.70 else ("N" if u < 0.84 else ("H" if u < 0.98 else "S")))
	return "C" if u < 0.6 else ("O" if u < 0.8 else "N")

func _atom_instance(sphere: Mesh, list: Array, carbon: Color, parent: Node3D) -> MultiMeshInstance3D:
	var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.use_colors = true; mm.use_custom_data = true
	mm.mesh = sphere; mm.instance_count = list.size()
	var rng := RandomNumberGenerator.new(); rng.seed = 5 + list.size()
	for i in list.size():
		var e: String = list[i][1]
		mm.set_instance_transform(i, Transform3D(Basis().scaled(Vector3.ONE * EL[e][1] * SIZE), list[i][0]))
		mm.set_instance_color(i, carbon if e == "C" else EL[e][0])
		mm.set_instance_custom_data(i, Color(rng.randf(), list[i][2], 0, 0))
	var mi := MultiMeshInstance3D.new(); mi.multimesh = mm; mi.material_override = atom_mat
	parent.add_child(mi)
	return mi

## Electrons per nm^2 along a line passing b nm from an atom's nucleus (Slater shells as in e_cloud).
static func column(z4: Vector4, b: float) -> float:
	var s := 0.0; var n := 200
	var half := sqrt(maxf(CLOUD_R * CLOUD_R - b * b, 0.0))
	var a1 := 2.0 * z4.x; var a2 := 2.0 * z4.z
	for i in n:   # t = half * u^3, as in e_cloud
		var u := -1.0 + 2.0 * (i + 0.5) / n
		var t := half * u * u * u
		var w := 3.0 * half * u * u * 2.0 / n
		var r := sqrt(b * b + t * t)
		s += (z4.y * a1 * a1 * a1 / (8.0 * PI) * exp(-a1 * r) + z4.w * pow(a2, 5.0) / (96.0 * PI) * r * r * exp(-a2 * r)) * w
	return s

func update(l: float, view_m: float, px_m: float, a: float) -> void:
	var dt := get_process_delta_time()
	clock += dt
	var view_nm := view_m * 1e9
	var vk: float = rig.vax_k
	var ob: float = rig.outbreak_local
	# Travel: one-finger drags move the skin offset; the scene slides under the camera with it.
	if l > -6.5: mol_oy = rig.micro_y; mol_oz = rig.micro_z
	pivot.position = pivot.basis * travel(Vector2(rig.micro_y - mol_oy, rig.micro_z - mol_oz), l)
	# The virus comes down as the outbreak reaches here; the vaccine's antibody holds its tip off.
	var want := 1.0 if ob > 0.02 else 0.0
	# On the first frame, and whenever you come back down (perhaps somewhere else), the virus starts
	# where this spot's outbreak puts it; it only glides for changes while you watch.
	arrive = want if clock <= dt or _reentered else move_toward(arrive, want, dt / 4.0)
	_reentered = false
	var down := arrive * arrive * (3.0 - 2.0 * arrive)
	gap = lerpf(GAP_BOUND, GAP_BLOCKED, smoothstep(0.1, 0.6, vk))
	bug.position = Vector3(0, gap + 260.0 * (1.0 - down), 0)
	bug.visible = arrive > 0.001 and l > -9.6
	mem_mat.set_shader_parameter("fade", a); mem_mat.set_shader_parameter("px_nm", px_m * 1e9)
	blob_mat.set_shader_parameter("fade", a)
	# Handoff: this virus comes in as the cell scale's docking virus shrinks away (cell_level), so
	# the zoom follows one virus, never two.
	for m in [env_mat, spike_mat]: m.set_shader_parameter("fade", a * handoff(l))
	spike_mat.set_shader_parameter("vax", vk)
	var mesh_k := a * smoothstep(-8.7, -8.0, l)
	mem_node.visible = l > -9.6; blobs.visible = l > -9.6
	# The focus spike and the antibodies belong to the virion, so they take its handoff too; the
	# receptor is the cell's and does not.
	focus_mat.set_shader_parameter("fade", mesh_k * handoff(l)); rec_mat.set_shader_parameter("fade", mesh_k)
	abm.set_shader_parameter("fade", a * handoff(l))
	focus_mat.set_shader_parameter("flex", 0.4 * smoothstep(-8.0, -7.2, l) * (1.0 - down * (1.0 - vk)))
	focus_spike.visible = mesh_k > 0.0; receptor.visible = mesh_k > 0.0
	for k in ab_pose.size():
		var in_k := smoothstep(float(k % 5) / 5.0 * 0.6, float(k % 5) / 5.0 * 0.6 + 0.4, vk)
		var t := ab_pose[k]
		t.origin += ab_away[k] * (40.0 * (1.0 - in_k))
		t.basis = t.basis.scaled(Vector3.ONE * maxf(in_k, 0.0001))
		ab_mm.set_instance_transform(k, t)
	# Atoms.
	var at_k := a * smoothstep(-7.8, -8.3, l) * (1.0 - smoothstep(-9.2, -9.7, l))
	rec_atoms.visible = at_k > 0.0; waters.visible = at_k > 0.0; bonds.visible = at_k > 0.0
	tip_atoms.visible = at_k > 0.0 and bug.visible
	ab_atoms.visible = tip_atoms.visible and vk > 0.01
	ab_atoms.position = Vector3(0, 0, 1) * 4.0 * (1.0 - smoothstep(0.1, 0.6, vk))
	atom_mat.set_shader_parameter("fade", at_k)
	# Atoms between the camera (10 view units out) and the focus give way, more so close in, so the
	# focus atom stays in sight once one atom fills the view.
	atom_mat.set_shader_parameter("near_cut", lerpf(5.5, 9.3, smoothstep(-9.0, -9.7, l)))
	bond_mat.set_shader_parameter("fade", at_k)
	if at_k > 0.0: _move_waters_and_bonds(vk, down)
	# Electron clouds, exposed so the view's own scale reads (the inner shell shows once you are inside).
	var ck := a * smoothstep(-9.0, -9.5, l)
	clouds.visible = ck > 0.0
	cloud_mat.set_shader_parameter("fade", ck)
	if ck > 0.0: cloud_mat.set_shader_parameter("ref_col", maxf(column(EL["C"][2], 0.25 * view_nm), 1e-3))

## A bug-frame point in the scene frame.
func _to_scene(p: Vector3) -> Vector3: return bug.transform * p

func _move_waters_and_bonds(vk: float, down: float) -> void:
	var wm := waters.multimesh; var bm := bonds.multimesh
	var nb := 0
	seam_bonds = 0; ab_bonds = 0
	var ro: float = EL["O"][1] * SIZE; var rh: float = EL["H"][1] * SIZE
	var tip_on := bug.visible and down > 0.99
	for i in water0.size():
		var p0: Vector3 = water0[i][0]; var ph: Vector3 = water0[i][1]; var ax: Vector3 = water0[i][2]
		var p := p0 + Vector3(sin(clock * 0.5 + ph.x), sin(clock * 0.37 + ph.y), sin(clock * 0.43 + ph.z)) * 0.35
		var r2 := p.x * p.x + p.z * p.z
		var floor_y := dome(r2, REC_R) + 0.3
		var ceil_y := (gap - dome(r2, HEAD_R) - 0.3) if tip_on else 99.0
		p.y = clampf(p.y, floor_y, maxf(ceil_y, floor_y))
		if ceil_y < floor_y + 0.25: p.y = -50.0   # squeezed out of the seam
		var b := Basis(ax, clock * (0.8 + 0.4 * sin(ph.x)))
		wm.set_instance_transform(i * 3, Transform3D(Basis().scaled(Vector3.ONE * ro), p))
		wm.set_instance_transform(i * 3 + 1, Transform3D(Basis().scaled(Vector3.ONE * rh), p + b * Vector3(0.0757, 0.0586, 0.0)))
		wm.set_instance_transform(i * 3 + 2, Transform3D(Basis().scaled(Vector3.ONE * rh), p + b * Vector3(-0.0757, 0.0586, 0.0)))
		var best := Vector3.INF; var bd := 0.36
		for q in rec_polar:
			if q.distance_to(p) < bd: bd = q.distance_to(p); best = q
		if best != Vector3.INF and nb < MAX_BONDS:
			_set_bond(bm, nb, p, best, smoothstep(0.36, 0.29, bd)); nb += 1
	if tip_on:
		# Tip to receptor: hydrogen bonds across the seam while it grips (none once the antibody holds it off).
		var grip := 1.0 - smoothstep(0.1, 0.5, vk)
		for q in tip_polar:
			if nb >= MAX_BONDS or grip <= 0.0: break
			var qs := _to_scene(q)
			var best := Vector3.INF; var bd := 0.40
			for r in rec_polar:
				if r.distance_to(qs) < bd: bd = r.distance_to(qs); best = r
			if best == Vector3.INF: continue
			var flick := 0.75 + 0.25 * sin(clock * 9.0 + q.x * 13.0)
			_set_bond(bm, nb, qs, best, grip * flick); nb += 1; seam_bonds += 1
		# The antibody's own bonds to the tip.
		var hold := smoothstep(0.3, 0.8, vk)
		for pr in ab_pairs:
			if nb >= MAX_BONDS or hold <= 0.0: break
			var flick := 0.75 + 0.25 * sin(clock * 9.0 + (pr[0] as Vector3).x * 13.0)
			_set_bond(bm, nb, _to_scene(pr[0] + ab_atoms.position), _to_scene(pr[1]), hold * flick); nb += 1; ab_bonds += 1
	for k in range(nb, MAX_BONDS):
		bm.set_instance_transform(k, Transform3D(Basis().scaled(Vector3.ZERO), Vector3.ZERO))

static func _set_bond(bm: MultiMesh, k: int, p: Vector3, q: Vector3, on: float) -> void:
	var d := q - p; var len := d.length()
	var y := d / maxf(len, 1e-6)
	var x := y.cross(Vector3(0, 0, 1)); if x.length() < 0.1: x = y.cross(Vector3(1, 0, 0))
	x = x.normalized()
	bm.set_instance_transform(k, Transform3D(Basis(x, y * len, x.cross(y)), (p + q) * 0.5))
	bm.set_instance_custom_data(k, Color(len, on, 0, 0))
