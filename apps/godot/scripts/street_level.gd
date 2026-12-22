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
## The person whose hand is the focus differs from place to place: the scan (who stands and shifts
## her weight) or one of the textured rigged people (who stroll along the sidewalk while the street
## is in view, and stand still as the camera dives to the hand).
## (person-a, arms crossed, has no hand in view: he stays in the crowd.)
const CAST := ["b", "r0", "r1", "r2", "r3", "r4"]
## Rigged people (Microsoft Rocketbox, MIT), all on the same Bip01 skeleton: rN is RIGS[N].
const RIGS := ["female-adult-01", "male-adult-01", "female-adult-03", "male-adult-03", "female-adult-05"]
var cast := ""                    # who stands at the focus now
var hand_m := Vector3.ZERO        # the hand's point in the person's own model space, standing
var focus_sk: Skeleton3D = null   # the rigged figure's skeleton (null for a scan)
var focus_ids := {}
var hand_bone := -1
var focus_mask: Node3D
var stroll := 0.0                 # how far along the sidewalk she has walked (street-model x)
var stroll_t := 0.0               # time into the stroll's walk-stand-walk-stand loop
var stroll_ph := 0.0              # gait phase
var heading := 0.0                # the way her road runs: turns her and the people round her about the focus
var yaw := 0.0                    # extra turn of the body about the hand
const STROLL_T := [7.0, 4.0, 7.0, 4.0]   # walk on, stand, walk back, stand (seconds)
const STROLL_V := 1.1                    # m/s
var street_base := Vector3.ZERO
## Other people on the block, in street-model space: x, z, facing (deg), model, infected.
const CROWD := [
	[-9.0, -5.4, 90.0, "a", true], [-15.5, 6.2, -80.0, "a", false], [12.0, 5.6, -100.0, "a", true],
	[8.5, -6.7, 200.0, "b", false], [-5.0, 6.6, 75.0, "a", false], [16.5, -5.3, -95.0, "a", true],
	[-1.6, -5.0, 120.0, "a", true],
]
var rim: ShaderMaterial
var asphalt: ShaderMaterial
var plaster := {}   # model material name -> its plastered replacement
var leaves: ShaderMaterial   # the street trees' crowns and trunks
var bark: StandardMaterial3D
var crowd: Node3D
var coughs: Array[CPUParticles3D] = []
## Meshes on the near (south) side of the road: they fade out as the camera comes down, so their
## roofs never fill the bottom of the frame.
var near: Array[GeometryInstance3D] = []
var vrim: ShaderMaterial          # green outline on healthy people once vaccinated
var crowd_base: Array[Vector3] = []
var crowd_nodes: Array[Node3D] = []
var _spot_checked := []
var crowd_home: Array[Vector3] = []   # where each stands on the modelled block
var cough_of: Array[int] = []      # crowd index of each cough emitter
var masks: Array[Node3D] = []      # one face mask per person (including her), scaled in with the masks toggle
var walkers: Array = []            # [node, skeleton, bone ids, x, z, dir, speed, phase]
var cars: MultiMeshInstance3D
var car_data := []   # [transform, custom data] of every car: the moving ones, then the parked
var clock := 0.0
## People walking along the sidewalks, in street-model space: x start, z, direction, speed m/s (each one of RIGS).
const WALK := [[-14.0, -5.6, 1.0, 1.35], [9.0, -5.1, -1.0, 1.2], [-4.0, 5.7, -1.0, 1.4], [15.0, 6.3, 1.0, 1.25]]
## Meshes of the street model that are Bay Ridge's own (its row houses and shops): shown only on
## the modelled block. Anywhere else the street keeps its road, sidewalks, lamps and trees, and the
## city's buildings (the real ones where map data is in) line it.
const LOCAL := ["Bldg", "Cornice", "Stoop", "StoreFrame", "StoreGlass", "Awning", "Belt", "HVAC", "WinPane", "WinSill"]
var local_parts: Array[Node3D] = []
var home_shown := true
const WALK_X := 21.0   # they walk to the end of the hand-built street, fade, and come back on

static func turn(v: Vector3) -> Vector3: return Vector3(v.z, v.y, -v.x)

var _force := ""   # --focus=<cast key>: always this person (shots)
func _ready() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--focus=") and CAST.has(arg.substr(8)): _force = arg.substr(8)
	unit_m = 1.0; lo = -1.6; hi = 3.0; fade = 0.3; frame = "world"
	street = load("res://assets/street/bay-ridge-72nd.glb").instantiate()
	street.rotation.y = TURN
	street.position = -turn(HAND + SPOT)
	street_base = street.position
	add_child(street)
	_restyle(street)
	_find_near(street)
	for n in street.find_children("*", "MeshInstance3D", true, false):
		if LOCAL.any(func(k): return String(n.name).begins_with(k + "_")): local_parts.append(n)
	rim = ShaderMaterial.new(); rim.shader = load("res://shaders/sick_rim.gdshader")
	vrim = ShaderMaterial.new(); vrim.shader = load("res://shaders/sick_rim.gdshader")
	vrim.set_shader_parameter("tint", Color(0.15, 1.0, 0.45)); vrim.set_shader_parameter("pulse_amt", 0.0)
	set_focus("b")
	var models := {"a": load("res://assets/people/person-a.glb"), "b": load("res://assets/people/person-b.glb")}
	crowd = Node3D.new(); add_child(crowd)
	for c in CROWD:
		var p: Node3D = models[c[3]].instantiate()
		p.rotation.y = TURN + deg_to_rad(c[2])
		p.position = street.position + turn(Vector3(c[0], 0.16, c[1]))
		crowd.add_child(p)
		crowd_nodes.append(p); crowd_base.append(p.position); crowd_home.append(p.position)
		masks.append(_mask(p, models[c[3]]))
		_set_overlay(p, rim if c[4] else vrim)
		for g in p.find_children("*", "GeometryInstance3D", true, false): g.lod_bias = 0.12   # scans of 100,000 triangles, never seen close
		if c[4]:
			coughs.append(_cough(p.position + Vector3(0, 1.6, 0), p.rotation.y))
			cough_of.append(crowd_nodes.size() - 1)
	_add_walkers()
	_add_cars()

## Which of CAST stands at the focus round ground point g: the same person each visit to a place.
static func focus_pick(g: Vector2) -> String:
	var ll := Terrain.lat_lon(g)
	return CAST[posmod(hash(Vector2i(roundi(ll.x * 2e3), roundi(ll.y * 2e3))), CAST.size())]

## Puts person k at the focus (a new place, a new person).
func set_focus(k: String) -> void:
	if k == cast: return
	cast = k
	if person != null:
		masks.erase(focus_mask); person.queue_free()
	focus_sk = null; focus_ids = {}; hand_bone = -1
	stroll = 0.0; stroll_t = 0.0; yaw = 0.0; _amp = 0.0; _dir = 1.0
	# Whoever comes in stands at the focus: the street slid by an earlier stroll goes back.
	if street != null: street.position = street_base
	if crowd != null: crowd.position = Vector3.ZERO
	if k == "b":
		var scn: PackedScene = load("res://assets/people/person-b.glb")
		person = scn.instantiate()
		hand_m = HAND
		focus_mask = _mask(person, scn)
	else:
		person = rig_model(int(k.substr(1)))
		focus_sk = person.find_children("*", "Skeleton3D", true, false)[0]
		for b in BONES: focus_ids[b] = focus_sk.find_bone("Bip01 " + b)
		hand_bone = focus_sk.find_bone("Bip01 R Hand")
		focus_mask = _rig_mask(person)
	add_child(person)
	masks.insert(0, focus_mask)
	_set_overlay(person, vrim)
	if focus_sk != null:
		_pose(focus_sk, focus_ids, 0.0, 0.0)
		hand_m = _live_hand()
	_place(0.0)

## The rigged figure's right hand in its own model space, as posed now.
func _live_hand() -> Vector3:
	var hb := focus_sk.get_bone_global_pose(hand_bone).origin
	var rel := _to_person(focus_sk) * hb
	return rel

func _to_person(n: Node3D) -> Transform3D:
	var t := Transform3D.IDENTITY
	var x: Node = n
	while x != person and x is Node3D:
		t = (x as Node3D).transform * t
		x = x.get_parent()
	return t

## Clothes on the rigged figure (its model is untextured): painted per vertex in its T-pose, so the
## hands are skin, the top a shirt, the legs trousers and the feet shoes; the hair cards go dark.
## Rigged person i, ready to show: the hair and lash cards are cut by their alpha and drawn on both
## sides (a cut, not a blend, so they sort with the body and cost no extra pass on the iPhone).
static func rig_model(i: int) -> Node3D:
	var n: Node3D = load("res://assets/people/%s.glb" % RIGS[posmod(i, RIGS.size())]).instantiate()
	var mi := _first_mesh(n)
	for si in mi.mesh.get_surface_count():
		var m := mi.mesh.surface_get_material(si) as BaseMaterial3D
		if m == null or not m.resource_name.ends_with("opacity"): continue
		var c := m.duplicate() as BaseMaterial3D
		c.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR; c.alpha_scissor_threshold = 0.5
		c.cull_mode = BaseMaterial3D.CULL_DISABLED
		mi.set_surface_override_material(si, c)
	return n

## The rigged figure's mask follows its head bone.
func _rig_mask(p: Node3D) -> Node3D:
	var m := MeshInstance3D.new()
	var sm := SphereMesh.new(); sm.radius = 0.5; sm.height = 1.0; sm.radial_segments = 16; sm.rings = 8
	m.mesh = sm
	var mat := StandardMaterial3D.new(); mat.albedo_color = Color(0.62, 0.8, 0.92); mat.roughness = 0.8
	m.material_override = mat; m.scale = Vector3.ZERO
	p.add_child(m)
	return m

## Turns the body (yaw about the hand) and keeps the hand at the origin. While she walks the hand
## swings about the origin (pin 0); standing still it sits exactly on it (pin 1).
func _place(pin: float) -> void:
	var b := Basis(Vector3.UP, (TURN if focus_sk == null else -TURN) + yaw)
	var h := hand_m.lerp(_live_hand(), pin) if focus_sk != null else hand_m
	person.transform = Transform3D(b, -(b * h))
	if focus_sk != null and focus_mask != null:
		var hd := focus_sk.find_bone("Bip01 Head")
		if hd >= 0:
			var at := _to_person(focus_sk) * focus_sk.get_bone_global_pose(hd).origin
			focus_mask.position = at + Vector3(0.0, 0.09, 0.1)

## One frame of the focus person: l is the zoom, dt the step.
func animate_focus(l: float, dt: float) -> void:
	if focus_sk == null:
		# A scan shifts her weight: a slow sway about the hand, and breathing.
		yaw = 0.06 * sin(clock * 0.45) + heading * smoothstep(0.3, 1.0, l)
		var sy := 1.0 + 0.006 * sin(clock * 1.6)
		_place(0.0)
		person.transform.basis = person.transform.basis.scaled(Vector3(1.0, sy, 1.0))
		person.position = -(person.transform.basis * hand_m)
		return
	# The rigged figure strolls while the street is in view and stops as the camera dives.
	var wk := smoothstep(0.3, 1.0, l)
	var tot := 0.0
	for x in STROLL_T: tot += x
	stroll_t = fmod(stroll_t + dt * wk, tot)
	var ph := 0; var acc := 0.0
	while ph < 3 and stroll_t >= acc + STROLL_T[ph]: acc += STROLL_T[ph]; ph += 1
	var walking := ph == 0 or ph == 2
	var dir := 1.0 if ph == 0 else -1.0
	var amp := wk * (1.0 if walking else 0.0)
	var ea := amp_s(amp, dt)   # the street slides as fast as the legs swing: no skating feet
	if walking: _dir = dir     # easing out of a leg keeps its way, so every leg nets the same length
	stroll = clampf(stroll + _dir * STROLL_V * dt * ea, -0.5, STROLL_T[0] * STROLL_V + 0.5)
	stroll_ph += dt * STROLL_V * 4.6 * ea
	# Facing: along the walk, or (standing, or diving) back to the road like the scans.
	var want := heading - dir * PI / 2.0 if walking and wk > 0.5 else heading * wk   # model +Z along the walk
	yaw = lerp_angle(yaw, want, clampf(dt * 3.0, 0.0, 1.0))
	_pose(focus_sk, focus_ids, stroll_ph, ea)
	_place(1.0 - wk)
	var off := turn(Vector3(stroll, 0.0, 0.0))
	street.position = street_base - off
	crowd.position = -off.rotated(Vector3.UP, heading)

var _amp := 0.0
var _above := true    # the view was above the street (L >= hi) last frame; true at start, so the
                      # first frame picks the start place's person
var _dir := 1.0       # the way she last walked: held while her stride eases out
## The gait eases in and out over about a third of a second, at any frame rate.
func amp_s(a: float, dt: float) -> float:
	_amp = move_toward(_amp, a, dt * 3.0)
	return _amp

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

const BONES := ["Pelvis", "Spine", "Spine1", "L Thigh", "R Thigh", "L Calf", "R Calf", "L Foot", "R Foot",
	"L UpperArm", "R UpperArm", "L Forearm", "R Forearm"]
func _add_walkers() -> void:
	for wi in WALK.size():
		var w: Array = WALK[wi]
		var n: Node3D = rig_model(wi + 2)   # people other than the first focus rigs, so a walker rarely twins her
		street.add_child(n)
		var sk: Skeleton3D = n.find_children("*", "Skeleton3D", true, false)[0]
		var ids := {}
		for b in BONES: ids[b] = sk.find_bone("Bip01 " + b)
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
	_pose(sk, ids, w[7], 1.0)

## A walking pose at gait phase ph; amp 0 is standing, arms at the sides.
static func _pose(sk: Skeleton3D, ids: Dictionary, ph: float, amp: float) -> void:
	var sp := sin(ph) * amp; var cp := cos(ph)
	var s2 := sin(ph * 2.0) * amp
	var rot := func(b: String, axis: Vector3, ang: float, pre := Quaternion.IDENTITY) -> void:
		var i: int = ids[b]
		if i < 0: return
		sk.set_bone_pose_rotation(i, sk.get_bone_rest(i).basis.get_rotation_quaternion() * pre * Quaternion(axis, ang))
	var Z := Vector3(0, 0, 1)
	rot.call("L Thigh", Z, 0.48 * sp + 0.06 * s2)
	rot.call("R Thigh", Z, -0.48 * sp - 0.06 * s2)
	rot.call("L Calf", Z, -(0.78 * pow(maxf(0.0, -cp), 1.35) * amp + 0.14 * maxf(0.0, sp)))
	rot.call("R Calf", Z, -(0.78 * pow(maxf(0.0, cp), 1.35) * amp + 0.14 * maxf(0.0, -sp)))
	rot.call("L Foot", Z, 0.24 * maxf(0.0, cp) * amp - 0.28 * maxf(0.0, -sp))
	rot.call("R Foot", Z, 0.24 * maxf(0.0, -cp) * amp - 0.28 * maxf(0.0, sp))
	rot.call("L UpperArm", Z, -0.07 + 0.34 * sp, Quaternion(Vector3(0, 1, 0), 0.66))
	rot.call("R UpperArm", Z, -0.07 - 0.34 * sp, Quaternion(Vector3(0, 1, 0), -0.66))
	rot.call("L Forearm", Z, -(-0.04 + 0.18 * maxf(0.0, -sp)))
	rot.call("R Forearm", Z, -(-0.04 + 0.18 * maxf(0.0, sp)))   # standing: the same slight bend
	rot.call("Spine1", Vector3(1, 0, 0), -0.04 * sp)

## Moving cars: lane z, direction, start phase, speed / 20 m/s, paint. One speed per lane: no overlaps.
const LANES := [[-1.3, 1.0, 0.1, 0.42, 0.05], [-1.3, 1.0, 0.6, 0.42, 0.62], [1.3, -1.0, 0.3, 0.45, 0.4], [1.3, -1.0, 0.85, 0.45, 0.75]]

## Cars along 72nd St, both directions, in street-model space (x along the road, lanes at z = +-1.3).
func _add_cars() -> void:
	var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.use_custom_data = true
	mm.mesh = car_mesh(true)
	# The model's parked box cars give way to the same car, standing still in their places.
	var parked := []
	for n in street.find_children("*", "MeshInstance3D", true, false):
		var nm := String(n.name)
		if nm.begins_with("CarBody_"): parked.append(n)
		if ["CarBody_", "CarCabin_", "CarRoof_", "CarTail_", "Wheel_"].any(func(k): return nm.begins_with(k)):
			n.set_meta("keep_hidden", true); n.visible = false
	car_data = []
	for l in LANES: car_data.append(moving_car(l))
	for i in parked.size(): car_data.append(parked_car(parked[i].position, [0.9, 0.5][i % 2]))
	mm.instance_count = car_data.size()
	for i in car_data.size():
		mm.set_instance_transform(i, car_data[i][0]); mm.set_instance_custom_data(i, car_data[i][1])
	cars = MultiMeshInstance3D.new(); cars.multimesh = mm
	var cm := ShaderMaterial.new(); cm.shader = load("res://shaders/car.gdshader")
	cars.material_override = cm
	street.add_child(cars)

## A LANES row as car.gdshader's instance data: it drives the 48 m of the hand-built street.
static func moving_car(l: Array) -> Array:
	return [Transform3D(Basis() if l[1] > 0.0 else Basis(Vector3.UP, PI), Vector3(-24.0 * l[1], 0.0, l[0])), Color(l[2], l[3], l[4], 48.0 / 400.0)]

## A car standing at a kerb spot, as car.gdshader's instance data: speed 0, half way along a 4 m drive,
## so its origin sits 2 m behind it. The south kerb's car faces +x, the north kerb's -x.
static func parked_car(at: Vector3, paint: float) -> Array:
	var south := at.z > 0.0
	return [Transform3D(Basis() if south else Basis(Vector3.UP, PI), Vector3(at.x + (-2.0 if south else 2.0), 0.0, at.z)), Color(0.5, 0.0, paint, 4.0 / 400.0)]

## The roadway's material: street asphalt over the photographed Asphalt031 map.
static func asphalt_material() -> ShaderMaterial:
	var m := ShaderMaterial.new(); m.shader = load("res://shaders/asphalt.gdshader")
	m.set_shader_parameter("t_asph", load("res://assets/textures/asphalt031_color.jpg"))
	return m

## Linear mean of plaster001_color.jpg (building.gdshader M_PLASTER): the tint is divided by it so a
## plastered front keeps its own colour on average.
const M_PLASTER := Vector3(0.679, 0.653, 0.630)

## Brownstone fronts and limestone trim in photographed plaster (ambientCG Plaster001, CC0), tinted
## to the colour the model gave them, laid out in model metres (the model's faces carry no texture UVs).
static func plaster_material(src: BaseMaterial3D) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	var c := src.albedo_color.srgb_to_linear()
	m.albedo_color = Color(c.r / M_PLASTER.x, c.g / M_PLASTER.y, c.b / M_PLASTER.z).linear_to_srgb()
	m.albedo_texture = load("res://assets/textures/plaster001_color.jpg")
	m.normal_enabled = true; m.normal_texture = load("res://assets/textures/plaster001_normalgl.jpg"); m.normal_scale = 0.8
	m.uv1_triplanar = true; m.uv1_scale = Vector3.ONE / 1.6   # model space: it slides with the street
	m.roughness = 0.92
	m.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	m.resource_name = src.resource_name
	return m

## A street tree's crown as photographed leaf clusters (leaf001_cluster.png, built from ambientCG
## Leaf001): 46 crossed cards through an ellipsoid of the crown's size (add_leaf_cards).
static func leaf_canopy(size: Vector3, centre: Vector3, seed_i: int) -> ArrayMesh:
	var rng := RandomNumberGenerator.new(); rng.seed = seed_i
	var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	add_leaf_cards(st, size, centre, rng, 46, Color.WHITE)
	var m := ArrayMesh.new()
	st.commit(m)
	return m

static func leaf_material() -> ShaderMaterial:
	var m := ShaderMaterial.new(); m.shader = load("res://shaders/leaf.gdshader")
	m.set_shader_parameter("leaf_tex", load("res://assets/textures/leaf001_cluster.png"))
	m.resource_name = "Foliage"
	return m

## Trunks: photographed bark (ambientCG Bark012), darkened to a city plane tree's grey-brown.
static func bark_material() -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_texture = load("res://assets/textures/bark012_color.jpg"); m.albedo_color = Color(0.62, 0.56, 0.5)
	m.normal_enabled = true; m.normal_texture = load("res://assets/textures/bark012_normalgl.jpg")
	m.uv1_triplanar = true; m.uv1_scale = Vector3.ONE / 0.9
	m.roughness = 0.95
	m.resource_name = "Bark"
	return m

## Tar roofs instead of white slabs, lit shop interiors instead of blank blue glass, lighter asphalt.
func _restyle(n: Node) -> void:
	if n is MeshInstance3D:
		var mi: MeshInstance3D = n
		if mi.name.begins_with("Cornice"):
			var roof := StandardMaterial3D.new(); roof.albedo_color = Color(0.16, 0.15, 0.14); roof.roughness = 0.95
			mi.material_override = roof
		elif mi.name == "GroundSkirt":
			mi.position.y -= 0.03
		elif mi.name.begins_with("Crown"):
			if not mi.has_meta("crown_box"): mi.set_meta("crown_box", mi.get_aabb())   # the model's crown, kept so a second pass does not grow it
			var ab: AABB = mi.get_meta("crown_box")
			mi.mesh = leaf_canopy(ab.size, ab.get_center(), hash(String(mi.name)))
			if leaves == null: leaves = leaf_material()
			mi.material_override = leaves
		elif mi.name.begins_with("Trunk"):
			if bark == null: bark = bark_material()
			mi.material_override = bark
		elif mi.name.begins_with("StoreGlass"):
			var g := ShaderMaterial.new(); g.shader = load("res://shaders/shop_glass.gdshader")
			mi.material_override = g
		else:
			for i in mi.mesh.get_surface_count():
				var m := mi.get_active_material(i)
				if m != null and m.resource_name == "Asphalt":
					if asphalt == null: asphalt = asphalt_material()
					mi.set_surface_override_material(i, asphalt)
				elif m is BaseMaterial3D and m.resource_name in ["Brownstone", "Limestone"]:
					if not plaster.has(m.resource_name): plaster[m.resource_name] = plaster_material(m)
					mi.set_surface_override_material(i, plaster[m.resource_name])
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
	var rd: Vector2 = rig.road_dir
	heading = atan2(-rd.y, rd.x); crowd.rotation.y = heading
	rig.stroll_off = -turn(Vector3(stroll, 0.0, 0.0)).rotated(Vector3.UP, heading)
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
	# Nobody stands in a roadway: round a corner the real street may run where a bystander would be.
	var spot := [rig.anchor_g, heading, rig.city.builds if rig.city else 0]
	if spot != _spot_checked:
		_spot_checked = spot
		for i in crowd_nodes.size():
			var in_road := false
			crowd_base[i] = crowd_home[i]
			if not home and rig.city != null:
				in_road = true
				for dx in [0.0, 1.3, -1.3, 2.6, -2.6, 4.0, -4.0, 5.5, -5.5]:   # across the road, to the nearest pavement clear of the line the person in view walks
					var b: Vector3 = crowd_home[i] + Vector3(dx, 0.0, 0.0)
					var q := b.rotated(Vector3.UP, heading)
					var k: float = rig.city.kerb_at(rig.anchor_g + Vector2(-q.z, q.x))
					if k > 0.5 and k < 2.0 and absf(b.x) > 1.1: crowd_base[i] = b; in_road = false; break
			crowd_nodes[i].visible = not in_road
			if cough_of.has(i):
				var cp: CPUParticles3D = coughs[cough_of.find(i)]
				if in_road: cp.set_meta("keep_hidden", true)   # the level's fade leaves it hidden
				else: cp.remove_meta("keep_hidden")
				cp.visible = not in_road
	for i in crowd_nodes.size():
		var b := crowd_base[i]
		var c := street_base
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
	# A place picks its person as the camera comes down into the street (L falls below hi): never
	# while the street is in view, and not on every pan above it (each pick builds a model).
	var arriving := l < hi and _above
	_above = l >= hi
	if cast == "" or _force != "" or arriving: set_focus(_force if _force != "" else focus_pick(rig.anchor_g))
	animate_focus(l, dt)
	# Away from the modelled block the street is the place's own, drawn by city_level from the map.
	street.visible = home or not rig.city_streets()
	if street.visible: set_tree_alpha(street, sa)
	set_tree_alpha(crowd, sa)
	if asphalt != null and street.is_inside_tree():
		asphalt.set_shader_parameter("to_model", Projection(street.global_transform.affine_inverse()))
	for m in near: m.visible = l > 1.75 and not m.has_meta("keep_hidden")
	set_tree_alpha(person, smoothstep(hi, hi - fade, l) * smoothstep(lo, lo + fade, l))
	rim.set_shader_parameter("strength", rig.outbreak_local * smoothstep(hi, hi - fade, l) * smoothstep(-0.9, -0.3, l))
	for cp in coughs: cp.emitting = rig.outbreak_local > 0.05 and l > -0.6
