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

static func turn(v: Vector3) -> Vector3: return Vector3(v.z, v.y, -v.x)

func _ready() -> void:
	unit_m = 1.0; lo = -1.6; hi = 3.0; fade = 0.3
	street = load("res://assets/street/bay-ridge-72nd.glb").instantiate()
	street.rotation.y = TURN
	street.position = -turn(HAND + SPOT)
	add_child(street)
	_restyle(street)
	_find_near(street)
	person = load("res://assets/people/person-b.glb").instantiate()
	person.rotation.y = TURN
	person.position = -turn(HAND)
	add_child(person)
	rim = ShaderMaterial.new(); rim.shader = load("res://shaders/sick_rim.gdshader")
	var models := {"a": load("res://assets/people/person-a.glb"), "b": load("res://assets/people/person-b.glb")}
	crowd = Node3D.new(); add_child(crowd)
	for c in CROWD:
		var p: Node3D = models[c[3]].instantiate()
		p.rotation.y = TURN + deg_to_rad(c[2])
		p.position = street.position + turn(Vector3(c[0], 0.16, c[1]))
		crowd.add_child(p)
		if c[4]:
			_set_overlay(p, rim)
			coughs.append(_cough(p.position + Vector3(0, 1.6, 0), p.rotation.y))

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
	var sa := smoothstep(hi, hi - fade, l) * smoothstep(-0.9, -0.3, l)
	set_tree_alpha(street, sa)
	set_tree_alpha(crowd, sa)
	if asphalt != null and street.is_inside_tree():
		asphalt.set_shader_parameter("to_model", Projection(street.global_transform.affine_inverse()))
	for m in near: m.visible = l > 1.75
	set_tree_alpha(person, smoothstep(hi, hi - fade, l) * smoothstep(lo, lo + fade, l))
	rim.set_shader_parameter("strength", rig.outbreak * smoothstep(hi, hi - fade, l) * smoothstep(-0.9, -0.3, l))
	for cp in coughs: cp.emitting = rig.outbreak > 0.05 and l > -0.6
