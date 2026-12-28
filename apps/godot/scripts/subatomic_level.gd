extends ZoomLevel
## Below the atom, from the carbon nucleus to the Planck length (L -10.6 to -34.8).
## The focus carbon atom's nucleus sits at the focus: six protons and six neutrons, packed and
## jostling, one proton at the centre. Inside that proton: two up quarks and a down quark tied by
## flickering gluon flux tubes, with quark-antiquark pairs popping in and out. Past 10^-18 m nothing
## has been observed, and the view says so; near the Planck length a churning foam is shown, marked
## THEORETICAL (Noah chose this, 2026-12-20). Parts are placed in metres round the focus each frame.

const FM := 1.0e-15
const R_NUC := 0.84 * FM         # a nucleon's charge radius
const SHELL := 1.75 * FM         # where the outer eleven nucleons sit round the centre one
const PROTON := Color(0.88, 0.32, 0.28)
const NEUTRON := Color(0.45, 0.55, 0.78)
## Quark colour charges are labels, not colours: red, green and blue by convention.
const QUARKS := [["up", Color(1.0, 0.35, 0.3)], ["up", Color(0.35, 1.0, 0.45)], ["down", Color(0.4, 0.55, 1.0)]]

var t := 0.0
var nuc_glow: MeshInstance3D; var nuc_glow_mat: ShaderMaterial
var nucleons: Array[MeshInstance3D] = []
var n_mats: Array[ShaderMaterial] = []
var n_home: PackedVector3Array = []
var fields: Array[MeshInstance3D] = []; var field_mats: Array[ShaderMaterial] = []
var haze: MeshInstance3D; var haze_mat: ShaderMaterial
var quark_glows: Array[MeshInstance3D] = []
var q_mats: Array[ShaderMaterial] = []
var q_labels: Array[Label3D] = []
var tubes: Array[MeshInstance3D] = []
var tube_mats: Array[ShaderMaterial] = []
var sea: MeshInstance3D; var sea_mat: ShaderMaterial
var sea_pairs := []        # [centre fm, axis, born, life, colour]
var foam: MeshInstance3D; var foam_mat: ShaderMaterial
var theory_label: Label3D
var empty_label: Label3D
var rng := RandomNumberGenerator.new()

func _ready() -> void:
	unit_m = 1.0; lo = -99.0; hi = -10.6; fade = 0.2; frame = ""
	rng.seed = 5
	var glow_shader: Shader = load("res://shaders/space_glow.gdshader")
	var quad := QuadMesh.new(); quad.size = Vector2(2, 2)
	nuc_glow_mat = ShaderMaterial.new(); nuc_glow_mat.shader = glow_shader
	nuc_glow_mat.set_shader_parameter("col", Color(1.0, 0.8, 0.65))
	nuc_glow = _mi(quad, nuc_glow_mat)
	# Carbon-12: one proton at the centre and eleven nucleons on the corners of an icosahedron (one
	# corner left empty), five more protons and six neutrons.
	var phi := (1.0 + sqrt(5.0)) / 2.0
	var corners: Array[Vector3] = []
	for s1 in [-1.0, 1.0]:
		for s2 in [-1.0, 1.0]:
			corners.append(Vector3(0, s1, s2 * phi)); corners.append(Vector3(s1, s2 * phi, 0)); corners.append(Vector3(s1 * phi, 0, s2))
	n_home.append(Vector3.ZERO)
	for i in 11: n_home.append(corners[i].normalized() * SHELL)
	var ball := SphereMesh.new(); ball.radius = 1.0; ball.height = 2.0; ball.radial_segments = 40; ball.rings = 20
	var nuc_shader: Shader = load("res://shaders/nucleon.gdshader")
	for i in n_home.size():
		var m := ShaderMaterial.new(); m.shader = nuc_shader
		var is_p := i == 0 or (i % 2 == 1 and i < 11)   # the centre and five odd corners: six protons, six neutrons
		m.set_shader_parameter("col", PROTON if is_p else NEUTRON)
		m.set_shader_parameter("phase", float(i) * 1.7)
		n_mats.append(m)
		nucleons.append(_mi(ball, m))
	haze_mat = ShaderMaterial.new(); haze_mat.shader = load("res://shaders/proton_haze.gdshader")
	haze_mat.set_shader_parameter("col", PROTON)
	haze = _mi(ball, haze_mat)
	# The electron cloud you fall through on the way to the nucleus, and the gluon field round a lone quark.
	for c in [Color(0.34, 0.50, 0.86), Color(0.62, 0.20, 0.17)]:
		var m := ShaderMaterial.new(); m.shader = haze_mat.shader; m.set_shader_parameter("col", c)
		m.set_shader_parameter("calm", 1.0 if fields.is_empty() else 0.0)
		field_mats.append(m); fields.append(_mi(ball, m))
	# Quarks: points with a glow (no size has been measured), joined to a junction by flux tubes.
	var tube_mesh := CylinderMesh.new(); tube_mesh.top_radius = 1.0; tube_mesh.bottom_radius = 1.0; tube_mesh.height = 1.0
	tube_mesh.radial_segments = 8; tube_mesh.rings = 1; tube_mesh.cap_top = false; tube_mesh.cap_bottom = false
	var tube_shader: Shader = load("res://shaders/flux_tube.gdshader")
	for i in 3:
		var m := ShaderMaterial.new(); m.shader = glow_shader
		m.set_shader_parameter("col", QUARKS[i][1])
		q_mats.append(m)
		quark_glows.append(_mi(quad, m))
		var tm := ShaderMaterial.new(); tm.shader = tube_shader
		tm.set_shader_parameter("phase", float(i) * 2.1)
		tube_mats.append(tm)
		tubes.append(_mi(tube_mesh, tm))
		var lab := Label3D.new(); lab.text = QUARKS[i][0]
		lab.billboard = BaseMaterial3D.BILLBOARD_ENABLED; lab.fixed_size = true; lab.no_depth_test = true
		lab.pixel_size = 0.0011; lab.font_size = 19; lab.outline_size = 7; lab.offset = Vector2(0, 22)
		lab.modulate = (QUARKS[i][1] as Color).lightened(0.3); lab.outline_modulate = Color(0, 0, 0, 0.8)
		lab.render_priority = 10; lab.outline_render_priority = 9
		add_child(lab); q_labels.append(lab)
	sea_mat = ShaderMaterial.new(); sea_mat.shader = load("res://shaders/space_points.gdshader")
	sea = _mi(ArrayMesh.new(), sea_mat)
	for i in 14: sea_pairs.append(_new_pair(-rng.randf() * 1.5))
	foam_mat = ShaderMaterial.new(); foam_mat.shader = load("res://shaders/foam.gdshader")
	foam = _mi(quad, foam_mat)
	theory_label = Label3D.new(); theory_label.text = "THEORETICAL"
	theory_label.billboard = BaseMaterial3D.BILLBOARD_ENABLED; theory_label.fixed_size = true; theory_label.no_depth_test = true
	theory_label.pixel_size = 0.0011; theory_label.font_size = 34; theory_label.outline_size = 10
	theory_label.modulate = Color(1.0, 0.78, 0.3); theory_label.outline_modulate = Color(0, 0, 0, 0.85)
	theory_label.render_priority = 10; theory_label.outline_render_priority = 9
	add_child(theory_label)
	empty_label = Label3D.new(); empty_label.text = "nothing observed here"
	empty_label.billboard = BaseMaterial3D.BILLBOARD_ENABLED; empty_label.fixed_size = true; empty_label.no_depth_test = true
	empty_label.pixel_size = 0.0011; empty_label.font_size = 21; empty_label.outline_size = 8
	empty_label.modulate = Color(0.8, 0.85, 0.95); empty_label.outline_modulate = Color(0, 0, 0, 0.85)
	empty_label.render_priority = 10; empty_label.outline_render_priority = 9
	add_child(empty_label)

func _mi(mesh: Mesh, mat: Material) -> MeshInstance3D:
	var mi := MeshInstance3D.new(); mi.mesh = mesh; mi.material_override = mat
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mi.extra_cull_margin = 16000.0
	add_child(mi)
	return mi

func _new_pair(born: float) -> Array:
	var d := Vector3(rng.randfn(), rng.randfn(), rng.randfn()).normalized()
	var c := Vector3(rng.randfn(), rng.randfn(), rng.randfn()).normalized() * 0.7 * pow(rng.randf(), 0.5)
	var col: Color = QUARKS[rng.randi() % 3][1]
	return [c, d, t + born, rng.randf_range(0.5, 1.1), col]

func apply(l: float, view_m: float, m_per_unit: float, px_m: float) -> void:
	unit_m = m_per_unit   # parts are placed in render units below, so the level itself is not scaled
	super.apply(l, view_m, m_per_unit, px_m)

static func band(l: float, a: float, b: float, c: float, d: float) -> float:
	return smoothstep(a, b, l) * (1.0 - smoothstep(c, d, l))

## Where quark i is, in fm round the centre proton's middle. The first one settles on the focus as
## the view closes in on it, so the zoom ends on one quark.
func quark_at(i: int, l: float) -> Vector3:
	var w: Vector3 = [Vector3(1.1, 1.7, 1.3), Vector3(1.5, 0.9, 1.9), Vector3(0.8, 1.3, 1.6)][i]
	var ph := float(i) * 2.09
	var p := Vector3(sin(t * w.x + ph), sin(t * w.y + ph * 1.3), sin(t * w.z + ph * 0.7)) * 0.2
	if i == 0: p *= 1.0 - smoothstep(-15.0, -15.8, l)
	return p

func update(l: float, view_m: float, px_m: float, _a: float) -> void:
	t += get_process_delta_time()
	var mpu: float = view_m / rig.VIEW_UNITS
	var px_u := px_m / mpu
	var u := FM / mpu   # render units per femtometre

	# The whole nucleus as a bright point inside the electron cloud, until its parts show.
	var gk := band(l, -10.8, -11.1, -12.6, -13.0)
	nuc_glow.visible = gk > 0.0
	nuc_glow.scale = Vector3.ONE * maxf(SHELL * 2.5 / mpu, 22.0 * px_u)
	nuc_glow_mat.set_shader_parameter("fade", gk)

	# Nucleons: in from L -12.2, the outer eleven give way from -14.2 as the view enters the centre one.
	var nk := smoothstep(-12.2, -12.8, l)
	var inside := smoothstep(-14.4, -14.6, l)   # the camera is inside the centre proton
	for i in nucleons.size():
		var n := nucleons[i]
		# The outer eleven go at once rather than dithering out; the near cut has already opened the way.
		var k := nk * (1.0 if i > 0 else 1.0 - inside)
		n.visible = k > 0.0 and (i == 0 or l > -14.45)
		if not n.visible: continue
		var j := Vector3(sin(t * 1.9 + i), sin(t * 2.3 + i * 1.7), sin(t * 1.6 + i * 2.9)) * 0.12 * FM
		if i == 0: j *= 0.3
		n.position = (n_home[i] + j) / mpu
		n.scale = Vector3.ONE * R_NUC / mpu
		n_mats[i].set_shader_parameter("fade", k)
		# Nucleons between the camera (10 units out) and the focus give way once the view closes in.
		n_mats[i].set_shader_parameter("near_cut", lerpf(0.0, 9.0, smoothstep(-13.4, -14.0, l)) if i > 0 else 0.0)
	var hk := band(l, -14.4, -14.6, -15.4, -15.9)
	haze.visible = hk > 0.0
	haze.scale = Vector3.ONE * R_NUC / mpu
	haze_mat.set_shader_parameter("fade", hk)

	var fd := [band(l, -10.6, -11.2, -12.4, -13.2) * 0.75, band(l, -15.3, -15.9, -17.6, -19.4) * 0.8]
	for i in 2:
		fields[i].visible = fd[i] > 0.0
		fields[i].scale = Vector3.ONE * 60.0
		field_mats[i].set_shader_parameter("fade", fd[i]); field_mats[i].set_shader_parameter("zoom", -l)

	# Quarks and flux tubes.
	var qk := band(l, -14.3, -14.6, -18.2, -19.6)
	var tk := band(l, -14.35, -14.6, -15.2, -15.6)
	var lk := band(l, -14.45, -14.6, -15.2, -15.5)
	var qp: Array[Vector3] = []
	for i in 3: qp.append(quark_at(i, l) * u)
	var junction := (qp[0] + qp[1] + qp[2]) / 3.0
	for i in 3:
		var g := quark_glows[i]
		var k := qk if i == 0 else qk * (1.0 - smoothstep(-15.2, -15.6, l))
		g.visible = k > 0.0
		g.position = qp[i]
		g.scale = Vector3.ONE * lerpf(46.0, 18.0, smoothstep(-15.4, -16.4, l)) * px_u
		q_mats[i].set_shader_parameter("fade", k * 1.4)
		q_labels[i].visible = lk > 0.02
		q_labels[i].position = qp[i]
		q_labels[i].modulate.a = lk; q_labels[i].outline_modulate.a = 0.8 * lk
		var tb := tubes[i]
		var d := junction - qp[i]
		tb.visible = tk > 0.0 and d.length() > 1e-6
		if tb.visible:
			var y := d.normalized()
			var x := y.cross(Vector3.UP if absf(y.y) < 0.9 else Vector3.RIGHT).normalized()
			var r := 5.0 * px_u   # drawn as a thin string; a real flux tube is about as wide as the proton
			tb.transform = Transform3D(Basis(x * r, y * d.length(), y.cross(x) * r), qp[i] + d * 0.5)
			tube_mats[i].set_shader_parameter("fade", tk)
	# Sea quarks: pairs born from the gluon field that separate a little and vanish again.
	var sk := band(l, -14.4, -14.65, -15.2, -15.6)
	sea.visible = sk > 0.0
	if sea.visible:
		var pos := PackedVector3Array(); var col := PackedColorArray(); var uv := PackedVector2Array()
		for i in sea_pairs.size():
			var p: Array = sea_pairs[i]
			var age: float = (t - float(p[2])) / float(p[3])
			if age > 1.0:
				sea_pairs[i] = _new_pair(rng.randf() * 0.4); continue
			if age < 0.0: continue
			var sep := sin(age * PI) * 0.12
			var b := sin(age * PI)
			var c: Color = p[4]
			for s in [-1.0, 1.0]:
				pos.append(((p[0] as Vector3) + (p[1] as Vector3) * sep * s) * u)
				var cc := c if s > 0.0 else Color(1.0 - c.r, 1.0 - c.g, 1.0 - c.b)   # the antiquark carries the anticolour
				cc.a = b; col.append(cc); uv.append(Vector2(5.0, 0.0))
		var am := sea.mesh as ArrayMesh
		am.clear_surfaces()
		if pos.size() > 0:
			var arr := []; arr.resize(Mesh.ARRAY_MAX)
			arr[Mesh.ARRAY_VERTEX] = pos; arr[Mesh.ARRAY_COLOR] = col; arr[Mesh.ARRAY_TEX_UV] = uv
			am.add_surface_from_arrays(Mesh.PRIMITIVE_POINTS, arr)
		sea_mat.set_shader_parameter("fade", sk)
		sea_mat.set_shader_parameter("px_scale", get_viewport().get_visible_rect().size.y / 1278.0 * 2.0)

	# Near the Planck length: the foam, marked THEORETICAL. Its cells grow as the view closes in.
	var fk := smoothstep(-32.6, -33.6, l)
	foam.visible = fk > 0.0
	foam.scale = Vector3.ONE * 1.3 * rig.VIEW_UNITS
	foam_mat.set_shader_parameter("fade", fk)
	foam_mat.set_shader_parameter("cells", 5.0 * pow(10.0, clampf(l - Scales.PLANCK_L, 0.0, 3.0) * 0.6))
	theory_label.visible = fk > 0.02
	theory_label.position = Vector3(0.0, 0.18 * rig.VIEW_UNITS, 0.0)
	theory_label.modulate.a = fk; theory_label.outline_modulate.a = 0.85 * fk
	# The empty stretch: no experiment reaches below about 10^-19 m, so nothing is drawn.
	var ek := band(l, -19.4, -20.0, -32.2, -32.8)
	empty_label.visible = ek > 0.02
	empty_label.position = Vector3.ZERO
	empty_label.modulate.a = 0.85 * ek; empty_label.outline_modulate.a = 0.85 * ek
