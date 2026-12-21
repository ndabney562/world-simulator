extends ZoomLevel
## The hand-built street and the person whose hand is the focus of the whole zoom.
## Both models are turned so model +Z -> local +X (south, toward the camera): the person stands
## on the far (north) sidewalk with her back to the road, and the camera looks at the back of her
## right hand across the road, so no building ever stands between camera and focus.
const HAND := Vector3(0.39, 0.835, 0.212)   # on person-b: middle of the back of the right hand
const SPOT := Vector3(2.0, 0.16, -6.2)      # where she stands, in street-model space (north sidewalk)
const TURN := PI / 2.0
var street: Node3D
var person: Node3D
## Other people on the block, in street-model space: x, z, facing (deg), model, infected.
const CROWD := [
	[-9.0, -5.4, 90.0, "a", true], [-15.5, 6.2, -80.0, "a", false], [12.0, 5.6, -100.0, "a", true],
	[8.5, -6.7, 200.0, "b", false], [-5.0, 6.6, 75.0, "a", false], [16.5, -5.3, -95.0, "a", true],
	[-1.6, -5.0, 120.0, "a", true],
]
var rim: ShaderMaterial
var asphalt: ShaderMaterial
var crowd: Node3D
var coughs: Array[CPUParticles3D] = []
## Meshes on the near (south) side of the road: they fade out as the camera comes down, so their
## roofs never fill the bottom of the frame.
var near: Array[GeometryInstance3D] = []
var vrim: ShaderMaterial          # green outline on healthy people once vaccinated
var crowd_base: Array[Vector3] = []
var crowd_nodes: Array[Node3D] = []
var cough_of: Array[int] = []      # crowd index of each cough emitter
var masks: Array[Node3D] = []      # one face mask per person (including her), scaled in with the masks toggle
var walkers: Array = []            # [node, skeleton, bone ids, x, z, dir, speed, phase]
var cars: MultiMeshInstance3D
var clock := 0.0
## People walking along the sidewalks, in street-model space: x start, z, direction, speed m/s, shirt.
const WALK := [[-14.0, -5.6, 1.0, 1.35, Color(0.12, 0.2, 0.42)], [9.0, -5.1, -1.0, 1.2, Color(0.5, 0.12, 0.1)],
	[-4.0, 5.7, -1.0, 1.4, Color(0.2, 0.32, 0.18)], [15.0, 6.3, 1.0, 1.25, Color(0.55, 0.5, 0.42)]]
## Meshes of the street model that are Bay Ridge's own (its row houses and shops): shown only on
## the modelled block. Anywhere else the street keeps its road, sidewalks, lamps and trees, and the
## city's buildings (the real ones where map data is in) line it.
const LOCAL := ["Bldg", "Cornice", "Stoop", "StoreFrame", "StoreGlass", "Awning", "Belt", "HVAC", "WinPane", "WinSill"]
var local_parts: Array[Node3D] = []
var home_shown := true
const WALK_X := 21.0   # they walk to the end of the hand-built street, fade, and come back on

static func turn(v: Vector3) -> Vector3: return Vector3(v.z, v.y, -v.x)

func _ready() -> void:
	unit_m = 1.0; lo = -1.6; hi = 3.0; fade = 0.3; frame = "world"
	street = load("res://assets/street/bay-ridge-72nd.glb").instantiate()
	street.rotation.y = TURN
	street.position = -turn(HAND + SPOT)
	add_child(street)
	_restyle(street)
	_find_near(street)
	for n in street.find_children("*", "MeshInstance3D", true, false):
		if LOCAL.any(func(k): return String(n.name).begins_with(k + "_")): local_parts.append(n)
	person = load("res://assets/people/person-b.glb").instantiate()
	person.rotation.y = TURN
	person.position = -turn(HAND)
	add_child(person)
	rim = ShaderMaterial.new(); rim.shader = load("res://shaders/sick_rim.gdshader")
	vrim = ShaderMaterial.new(); vrim.shader = load("res://shaders/sick_rim.gdshader")
	vrim.set_shader_parameter("tint", Color(0.15, 1.0, 0.45)); vrim.set_shader_parameter("pulse_amt", 0.0)
	masks.append(_mask(person, load("res://assets/people/person-b.glb")))
	var models := {"a": load("res://assets/people/person-a.glb"), "b": load("res://assets/people/person-b.glb")}
	crowd = Node3D.new(); add_child(crowd)
	for c in CROWD:
		var p: Node3D = models[c[3]].instantiate()
		p.rotation.y = TURN + deg_to_rad(c[2])
		p.position = street.position + turn(Vector3(c[0], 0.16, c[1]))
		crowd.add_child(p)
		crowd_nodes.append(p); crowd_base.append(p.position)
		masks.append(_mask(p, models[c[3]]))
		_set_overlay(p, rim if c[4] else vrim)
		if c[4]:
			coughs.append(_cough(p.position + Vector3(0, 1.6, 0), p.rotation.y))
			cough_of.append(crowd_nodes.size() - 1)
	_set_overlay(person, vrim)
	_add_walkers()
	_add_cars()

## A light blue surgical mask over the mouth, placed from the model's own head vertices.
var _heads := {}
func _mask(p: Node3D, model: PackedScene) -> Node3D:
	if not _heads.has(model):
		var mi: MeshInstance3D = _first_mesh(p)
		var v: PackedVector3Array = mi.mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
		var top := -1e9
		for q in v: top = maxf(top, q.y)
		# Mouth height ~0.16 m below the crown; the scans face model -Z, so the front is the smallest z.
		var c := Vector3.ZERO; var nn := 0; var front := 1e9
		for q in v:
			if q.y > top - 0.2 and q.y < top - 0.12:
				c += q; nn += 1; front = minf(front, q.z)
		c /= maxf(nn, 1)
		_heads[model] = Transform3D(Basis(), mi.transform * Vector3(c.x, top - 0.165, front + 0.022))
	var m := MeshInstance3D.new()
	var sm := SphereMesh.new(); sm.radius = 0.5; sm.height = 1.0; sm.radial_segments = 16; sm.rings = 8
	m.mesh = sm
	var mat := StandardMaterial3D.new(); mat.albedo_color = Color(0.62, 0.8, 0.92); mat.roughness = 0.8
	m.material_override = mat
	m.transform = _heads[model]
	m.scale = Vector3.ZERO
	p.add_child(m)
	return m

static func _first_mesh(n: Node) -> MeshInstance3D:
	if n is MeshInstance3D: return n
	for c in n.get_children():
		var r := _first_mesh(c)
		if r != null: return r
	return null

func _add_walkers() -> void:
	var scn: PackedScene = load("res://assets/people/ped-male-01.glb")
	for w in WALK:
		var n: Node3D = scn.instantiate()
		street.add_child(n)
		var sk: Skeleton3D = n.find_children("*", "Skeleton3D", true, false)[0]
		var ids := {}
		for b in ["Pelvis", "Spine", "Spine1", "L Thigh", "R Thigh", "L Calf", "R Calf", "L Foot", "R Foot",
				"L UpperArm", "R UpperArm", "L Forearm", "R Forearm"]:
			ids[b] = sk.find_bone("Bip01 " + b)
		# Untextured model: give each walker a shirt colour and a skin tone.
		var mi := _first_mesh(n)
		for i in mi.mesh.get_surface_count():
			var m: Material = mi.mesh.surface_get_material(i)
			if m is BaseMaterial3D:
				var c: BaseMaterial3D = m.duplicate()
				if m.resource_name.ends_with("head"): c.albedo_color = Color(0.55, 0.36, 0.26) * (0.75 + 0.3 * randf())
				elif m.resource_name.ends_with("body"): c.albedo_color = w[4]
				mi.set_surface_override_material(i, c)
		walkers.append([n, sk, ids, w[0], w[1], w[2], w[3], randf() * TAU])

## Procedural walk on the Bip01 rig (angles as in the web prototype's person-figure.js).
func _walk(w: Array, dt: float) -> void:
	var n: Node3D = w[0]; var sk: Skeleton3D = w[1]; var ids: Dictionary = w[2]
	w[3] += w[5] * w[6] * dt
	if absf(w[3]) > WALK_X: w[3] = -WALK_X * signf(w[3])
	n.position = Vector3(w[3], 0.16, w[4])
	n.rotation.y = PI / 2.0 if w[5] > 0.0 else -PI / 2.0     # model +Z along the walk
	var edge := smoothstep(WALK_X, WALK_X - 2.0, absf(w[3]))
	n.scale = Vector3.ONE * maxf(edge, 0.001)
	w[7] += dt * w[6] * 4.6
	var ph: float = w[7]; var sp := sin(ph); var cp := cos(ph)
	var rot := func(b: String, axis: Vector3, ang: float, pre := Quaternion.IDENTITY) -> void:
		var i: int = ids[b]
		if i < 0: return
		sk.set_bone_pose_rotation(i, sk.get_bone_rest(i).basis.get_rotation_quaternion() * pre * Quaternion(axis, ang))
	var Z := Vector3(0, 0, 1)
	rot.call("L Thigh", Z, 0.48 * sp + 0.06 * sin(ph * 2.0))
	rot.call("R Thigh", Z, -0.48 * sp - 0.06 * sin(ph * 2.0))
	rot.call("L Calf", Z, -(0.78 * pow(maxf(0.0, -cp), 1.35) + 0.14 * maxf(0.0, sp)))
	rot.call("R Calf", Z, -(0.78 * pow(maxf(0.0, cp), 1.35) + 0.14 * maxf(0.0, -sp)))
	rot.call("L Foot", Z, 0.24 * maxf(0.0, cp) - 0.28 * maxf(0.0, -sp))
	rot.call("R Foot", Z, 0.24 * maxf(0.0, -cp) - 0.28 * maxf(0.0, sp))
	rot.call("L UpperArm", Z, -0.07 + 0.34 * sp, Quaternion(Vector3(0, 1, 0), 0.66))
	rot.call("R UpperArm", Z, -0.07 - 0.34 * sp, Quaternion(Vector3(0, 1, 0), -0.66))
	rot.call("L Forearm", Z, -(-0.04 + 0.18 * maxf(0.0, -sp)))
	rot.call("R Forearm", Z, -(-0.04 + 0.18 * maxf(0.0, sp)))
	rot.call("Spine1", Vector3(1, 0, 0), -0.04 * sp)

## Cars along 72nd St, both directions, in street-model space (x along the road, lanes at z = +-1.3).
func _add_cars() -> void:
	var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.use_custom_data = true
	mm.mesh = car_mesh()
	var lanes := [[-1.3, 1.0, 0.1, 0.42, 0.05], [-1.3, 1.0, 0.6, 0.42, 0.62], [1.3, -1.0, 0.3, 0.45, 0.4], [1.3, -1.0, 0.85, 0.45, 0.75]]   # one speed per lane: no overlaps
	mm.instance_count = lanes.size()
	for i in lanes.size():
		var l: Array = lanes[i]
		var b := Basis() if l[1] > 0.0 else Basis(Vector3.UP, PI)
		mm.set_instance_transform(i, Transform3D(b, Vector3(-24.0 * l[1], 0.0, l[0])))
		mm.set_instance_custom_data(i, Color(l[2], l[3], l[4], 48.0 / 400.0))
	cars = MultiMeshInstance3D.new(); cars.multimesh = mm
	var cm := ShaderMaterial.new(); cm.shader = load("res://shaders/car.gdshader")
	cars.material_override = cm
	street.add_child(cars)

## Tar roofs instead of white slabs, lit shop interiors instead of blank blue glass, lighter asphalt.
func _restyle(n: Node) -> void:
	if n is MeshInstance3D:
		var mi: MeshInstance3D = n
		if mi.name.begins_with("Cornice"):
			var roof := StandardMaterial3D.new(); roof.albedo_color = Color(0.16, 0.15, 0.14); roof.roughness = 0.95
			mi.material_override = roof
		elif mi.name == "GroundSkirt":
			mi.position.y -= 0.03
		elif mi.name.begins_with("StoreGlass"):
			var g := ShaderMaterial.new(); g.shader = load("res://shaders/shop_glass.gdshader")
			mi.material_override = g
		else:
			for i in mi.mesh.get_surface_count():
				var m := mi.get_active_material(i)
				if m != null and m.resource_name == "Asphalt":
					if asphalt == null:
						asphalt = ShaderMaterial.new(); asphalt.shader = load("res://shaders/asphalt.gdshader")
					mi.set_surface_override_material(i, asphalt)
	for c in n.get_children(): _restyle(c)

func _find_near(n: Node) -> void:
	if n is MeshInstance3D:
		var mi: MeshInstance3D = n
		var c: Vector3 = street.transform.affine_inverse() * (_rel(mi) * mi.get_aabb().get_center())
		if c.z > 6.9: near.append(mi)
	for k in n.get_children(): _find_near(k)

func _rel(mi: Node3D) -> Transform3D:
	var t := Transform3D.IDENTITY
	var x: Node = mi
	while x != street and x is Node3D:
		t = (x as Node3D).transform * t
		x = x.get_parent()
	return street.transform * t

static func _set_overlay(n: Node, m: Material) -> void:
	if n is GeometryInstance3D: n.material_overlay = m
	for c in n.get_children(): _set_overlay(c, m)

## A slow cloud of droplets in front of an infected person's face.
func _cough(at: Vector3, facing: float) -> CPUParticles3D:
	var cp := CPUParticles3D.new()
	cp.position = at; cp.amount = 90; cp.lifetime = 4.0; cp.local_coords = true; cp.emitting = false
	var fwd := Vector3(0, 0, -1).rotated(Vector3.UP, facing)
	cp.direction = fwd; cp.spread = 35.0; cp.initial_velocity_min = 0.15; cp.initial_velocity_max = 0.6
	cp.gravity = Vector3(0, -0.04, 0); cp.damping_min = 0.05; cp.damping_max = 0.1
	cp.scale_amount_min = 0.6; cp.scale_amount_max = 1.4
	var sm := SphereMesh.new(); sm.radius = 0.012; sm.height = 0.024; sm.radial_segments = 6; sm.rings = 3
	var m := StandardMaterial3D.new(); m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.albedo_color = Color(1.0, 0.2, 0.1); m.emission_enabled = true; m.emission = Color(1.0, 0.15, 0.05); m.emission_energy_multiplier = 2.0
	sm.material = m; cp.mesh = sm
	crowd.add_child(cp)
	return cp

func update(l: float, _view_m: float, _px_m: float, a: float) -> void:
	anchor_m = Terrain.to_local(rig.anchor_g)
	var home := Terrain.at_home(rig.anchor_g)
	if home != home_shown:
		home_shown = home
		for n in local_parts:
			if home: n.remove_meta("keep_hidden")
			else: n.set_meta("keep_hidden", true)
			n.visible = home and is_visible_in_tree()
	var dt := get_process_delta_time(); clock += dt
	var sa := smoothstep(hi, hi - fade, l) * smoothstep(-0.9, -0.3, l)
	if sa > 0.0:
		for w in walkers: _walk(w, dt)
	# Distancing: people step apart from each other; masks go on.
	var mk: float = rig.mask_k
	for i in crowd_nodes.size():
		var b := crowd_base[i]
		var c := street.position
		# Only along the sidewalk (street-model x is parent -z), so nobody walks into a shop or the road.
		crowd_nodes[i].position = b + (b - c) * Vector3(0.0, 0.0, 0.22) * mk
	var ms := smoothstep(0.0, 1.0, mk)
	for m in masks:
		m.scale = Vector3(0.17, 0.11, 0.06) * maxf(ms, 0.0001)
	for k in coughs.size():
		var cp: CPUParticles3D = coughs[k]
		cp.position = crowd_nodes[cough_of[k]].position + Vector3(0, 1.6, 0)
		cp.initial_velocity_max = lerpf(0.6, 0.08, mk); cp.initial_velocity_min = lerpf(0.15, 0.02, mk)
		cp.lifetime = lerpf(4.0, 1.5, mk)
	vrim.set_shader_parameter("strength", rig.vax_k * 0.45 * smoothstep(hi, hi - fade, l) * smoothstep(-0.9, -0.3, l))
	# Breathing: her chest rises and falls about the hand, so the focus never moves.
	var sy := 1.0 + 0.006 * sin(clock * 1.6)
	person.scale = Vector3(1.0, sy, 1.0)
	person.position = -turn(HAND) * Vector3(1.0, sy, 1.0)
	set_tree_alpha(street, sa)
	set_tree_alpha(crowd, sa)
	if asphalt != null and street.is_inside_tree():
		asphalt.set_shader_parameter("to_model", Projection(street.global_transform.affine_inverse()))
	for m in near: m.visible = l > 1.75 and not m.has_meta("keep_hidden")
	set_tree_alpha(person, smoothstep(hi, hi - fade, l) * smoothstep(lo, lo + fade, l))
	rim.set_shader_parameter("strength", rig.outbreak_local * smoothstep(hi, hi - fade, l) * smoothstep(-0.9, -0.3, l))
	for cp in coughs: cp.emitting = rig.outbreak_local > 0.05 and l > -0.6
