extends ZoomLevel
## The hand-built street and the person whose hand is the focus of the whole zoom.
## Both models are turned so model +Z -> local +X (south, toward the camera): the person stands
## on the far (north) sidewalk with her back to the road, and the camera looks at the back of her
## right hand across the road, so no building ever stands between camera and focus.
const HAND := Vector3(0.39, 0.835, 0.212)   # where the hand is over her spot on the pavement
const SPOT := Vector3(2.0, 0.16, -6.2)      # where she stands, in street-model space (north sidewalk)
const TURN := PI / 2.0
var street: Node3D
var person: Node3D
## The person whose hand is the focus differs from place to place: one of the textured rigged people, who
## walks up and down the sidewalk while the street is in view and stands still as the camera dives to the hand.
const CAST := ["r0", "r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8", "r9", "r10"]
## Rigged people (Microsoft Rocketbox, MIT), all on the same Bip01 skeleton: rN is RIGS[N].
const RIGS := ["female-adult-01", "male-adult-01", "female-adult-03", "male-adult-03", "female-adult-05",
	"male-adult-04", "female-adult-08", "male-adult-12", "female-adult-17", "male-adult-17", "female-adult-15"]
## How much light runs along the hair of those whose hair is not long and smooth: curls, a crop, a cap.
const HAIR_SHINE := {"male-adult-01": 0.18, "male-adult-03": 0.15, "male-adult-04": 0.06, "male-adult-12": 0.05, "male-adult-17": 0.0}
var cast := ""                    # who stands at the focus now
var hand_m := Vector3.ZERO        # the hand's point in the person's own model space, standing
var focus_sk: Skeleton3D = null
var focus_ids := {}
var hand_bone := -1
var focus_mask: Node3D
var stroll := 0.0                 # how far along the sidewalk she has walked (street-model x)
var aside := 0.0                  # and across it (street-model z)
var stroll_t := 0.0               # time into her round of standing, turning, walking and stopping (stroll.gd)
var mo: Motion
var walk: Stroll
const WRIST := 1.15   # radians: as far as it turns for the camera (_turn_wrist)
var stood := []                   # how she stands once the camera is down at the hand
var heading := 0.0                # the way her road runs: turns her and the people round her about the focus
var yaw := 0.0                    # extra turn of the body about the hand
var street_base := Vector3.ZERO
## Other people on the block, in street-model space: x, z, facing (deg), one of RIGS, infected.
const CROWD := [
	[-9.0, -5.4, 90.0, 2, true], [-15.5, 6.2, -80.0, 1, false], [12.0, 5.6, -100.0, 3, true],
	[8.5, -6.7, 200.0, 4, false], [-5.0, 6.6, 75.0, 0, false], [16.5, -5.3, -95.0, 1, true],
	[-1.6, -5.0, 120.0, 4, true],
]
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
var crowd_mats: Array[ShaderMaterial] = []   # the bystanders' and walkers' materials: sick, then healthy
var sick_mats: Array[ShaderMaterial] = []
var cars: MultiMeshInstance3D
var car_data := []   # [transform, custom data] of every car: the moving ones, then the parked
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
	vrim = ShaderMaterial.new(); vrim.shader = load("res://shaders/sick_rim.gdshader")
	vrim.set_shader_parameter("tint", Color(0.15, 1.0, 0.45)); vrim.set_shader_parameter("pulse_amt", 0.0)
	set_focus("r0")
	crowd = Node3D.new(); add_child(crowd)
	for c in CROWD:
		# A bystander stands and shifts, talks, looks about or coughs in recorded motion, on the GPU like the city's crowd.
		var p := _figure(c[3], sick_mats if c[4] else crowd_mats, Color(fposmod(c[0] * 0.37, 1.0), 0.0, (crowd_nodes.size() * 2 + 1.01) / 13.7 if c[4] else _random_of(crowd_nodes.size()), 0.0))
		p.rotation.y = -TURN + deg_to_rad(c[2])
		p.position = street.position + turn(Vector3(c[0], 0.16, c[1]))
		crowd.add_child(p)
		crowd_nodes.append(p); crowd_base.append(p.position); crowd_home.append(p.position)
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
	if person != null: person.queue_free()
	stroll = 0.0; aside = 0.0; stroll_t = 0.0; yaw = 0.0; _amp = 0.0; _still = 0.0
	# Whoever comes in stands at the focus: the street slid by an earlier stroll goes back.
	if street != null: street.position = street_base
	if crowd != null: crowd.position = Vector3.ZERO
	person = rig_model(int(k.substr(1)))
	focus_sk = person.find_children("*", "Skeleton3D", true, false)[0]; focus_ids = {}
	for b in BONES: focus_ids[b] = focus_sk.find_bone("Bip01 " + b)
	hand_bone = focus_sk.find_bone("Bip01 R Hand")
	focus_mask = _rig_mask(person)
	add_child(person)
	_dress_hand(k)
	_set_overlay(person, vrim)
	mo = Motion.new(focus_sk, _to_person(focus_sk))
	_pose(focus_sk, focus_ids); stood = mo.now(); _turn_wrist(); mo.pose(stood); hand_m = _live_hand()
	_find_lids(); _find_curl(); _add_contact()
	_leg = -1.0; _walk_for(rig.leg if rig != null else 0.0)
	_place(0.0)

var _leg := -1.0
## The round for a pavement clear for leg metres: strides enough to use it, three at the least.
func _walk_for(leg: float) -> void:
	if leg == _leg: return
	var ri := int(cast.substr(1)); var set_ := Motion.set_of(RIGS[ri]); var step: float = mo.stride(set_["walk"][ri % 4])
	var n := maxi(3, int((leg - 2.6) / step)); var id := "%s/%d" % [cast, n]
	if not _strolls.has(id): _strolls[id] = Stroll.new(mo, set_, n, ri)
	walk = _strolls[id]; walk.mo = mo; _leg = leg

var hand_skin: ShaderMaterial = null
static var _tones := {}   # cast key -> the colour of their hand
## The close-up skin over the person's own hand, in their own skin tone, as a second pass on the body.
func _dress_hand(k: String) -> void:
	var mi := _first_mesh(person); var best := -1; var most := 0.0; var tone := Vector3(0.51, 0.315, 0.235)
	hand_skin = null
	var bind := -1
	for b in mi.skin.get_bind_count():
		if String(mi.skin.get_bind_name(b)) == "Bip01 R Hand" or mi.skin.get_bind_bone(b) == hand_bone: bind = b
	for si in mi.mesh.get_surface_count():
		var arr := mi.mesh.surface_get_arrays(si); var bo = arr[Mesh.ARRAY_BONES]; var we = arr[Mesh.ARRAY_WEIGHTS]; var uv: PackedVector2Array = arr[Mesh.ARRAY_TEX_UV]
		var per: int = bo.size() / uv.size(); var on := PackedVector2Array()
		for v in uv.size():
			for j in per: if bo[v * per + j] == bind and we[v * per + j] > 0.7: on.append(uv[v])
		if on.size() <= most: continue
		var m := mi.get_active_material(si) as BaseMaterial3D
		if m == null or m.albedo_texture == null: continue
		most = on.size(); best = si
		if _tones.has(k): continue
		var im := m.albedo_texture.get_image(); if im.is_compressed(): im = im.duplicate(); im.decompress()
		var cs := []
		for q in on: cs.append(im.get_pixel(clampi(int(fposmod(q.x, 1.0) * im.get_width()), 0, im.get_width() - 1), clampi(int(fposmod(q.y, 1.0) * im.get_height()), 0, im.get_height() - 1)).srgb_to_linear())
		cs.sort_custom(func(a, b): return a.get_luminance() < b.get_luminance())
		var c: Color = cs[cs.size() * 6 / 10]; tone = Vector3(c.r, c.g, c.b)   # past the painted creases
	if best < 0: return
	if not _tones.has(k): _tones[k] = tone
	hand_skin = ShaderMaterial.new(); hand_skin.shader = load("res://shaders/skin_hand.gdshader"); hand_skin.set_shader_parameter("grain", load("res://scripts/skin_level.gd").grain())
	hand_skin.set_shader_parameter("tone", _tones[k]); hand_skin.set_shader_parameter("alpha", 0.0)
	hand_skin.set_shader_parameter("parts", load("res://assets/crowd/%s_parts.png" % RIGS[posmod(int(k.substr(1)), RIGS.size())]))
	var body := mi.get_active_material(best).duplicate(); body.next_pass = hand_skin; mi.set_surface_override_material(best, body)
	if rig != null: rig.skin_tone = _tones[k]

static var _strolls := {}   # cast key and strides -> their round, worked out once

## The rigged figure's right hand in its own model space, as posed now.
## Standing for the camera the wrist is turned as far as a wrist goes, so the back of the hand faces the view, knuckles
## and all: from its thumb side a hand close up reads as an arm or a leg.
func _turn_wrist() -> void:
	var at := func(n: String) -> Vector3: return mo.up * focus_sk.get_bone_global_pose(focus_sk.find_bone("Bip01 R " + n)).origin
	var wrist: Vector3 = at.call("Hand"); var axis: Vector3 = (at.call("Finger2") - wrist).normalized()
	var back: Vector3 = axis.cross(at.call("Finger1") - at.call("Finger4")).normalized()   # out of the back of a right hand
	if back.dot(at.call("Finger22") - at.call("Finger2")) > 0.0: back = -back   # fingers curl to the palm
	var view := Basis(Vector3.UP, -TURN).inverse() * Vector3.RIGHT; view = (view - axis * view.dot(axis)).normalized()
	var angle := clampf(back.signed_angle_to(view, axis), -WRIST, WRIST)
	for b in focus_sk.get_bone_count():
		var n := focus_sk.get_bone_name(b); var share := 0.45 if n == "Bip01 R Forearm" else (1.0 if n.begins_with("Bip01 R Hand") or n.begins_with("Bip01 R Finger") else 0.0)
		if share > 0.0 and mo.col[b] >= 0: stood[mo.col[b] + 1] = (Quaternion(axis, angle * share) * (stood[mo.col[b] + 1] as Quaternion)).normalized()

func _live_hand() -> Vector3:
	# The middle of the back of the hand, past any cuff: most of the way from the wrist to the middle knuckle.
	var hb := focus_sk.get_bone_global_pose(hand_bone).origin; var kn := focus_sk.find_bone("Bip01 R Finger2")
	if kn >= 0: hb = hb.lerp(focus_sk.get_bone_global_pose(kn).origin, 0.65)
	var rel := _to_person(focus_sk) * hb
	return rel

func _to_person(n: Node3D) -> Transform3D:
	var t := Transform3D.IDENTITY
	var x: Node = n
	while x != person and x is Node3D:
		t = (x as Node3D).transform * t
		x = x.get_parent()
	return t

## Rigged person i, ready to show: the hair and lash cards are cut by their alpha and drawn on both
## sides (a cut, not a blend, so they sort with the body and cost no extra pass on the iPhone).
static func rig_model(i: int) -> Node3D:
	var n: Node3D = load("res://assets/people/%s.glb" % RIGS[posmod(i, RIGS.size())]).instantiate()
	var mi := _first_mesh(n)
	mi.mesh = load("res://assets/people/%s_round.res" % RIGS[posmod(i, RIGS.size())])   # the same body with its corners rounded (scripts/pack_godot_round.gd)
	var shine: float = HAIR_SHINE.get(RIGS[posmod(i, RIGS.size())], 0.24)
	for si in mi.mesh.get_surface_count():
		var locks := mi.mesh.surface_get_material(si) as ShaderMaterial
		if locks != null: locks = locks.duplicate(); locks.set_shader_parameter("shine", shine); mi.set_surface_override_material(si, locks)
		var m := mi.mesh.surface_get_material(si) as BaseMaterial3D
		if m == null: continue
		if m.resource_name.ends_with("head"):
			var h := ShaderMaterial.new(); h.shader = load("res://shaders/head.gdshader"); h.resource_name = m.resource_name
			h.set_shader_parameter("albedo", m.albedo_texture); h.set_shader_parameter("bumps", m.normal_texture); h.set_shader_parameter("shine", shine)
			mi.set_surface_override_material(si, h); continue
		var c := m.duplicate() as BaseMaterial3D
		light_person(c)
		mi.set_surface_override_material(si, c)
		if not m.resource_name.ends_with("opacity"): continue
		c.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR; c.alpha_scissor_threshold = 0.5
		c.cull_mode = BaseMaterial3D.CULL_DISABLED
	return n

## How light sits on a person: skin has a soft sheen and lets the sun glow red through ears and nose, hair shines in
## a band across the strands, and cloth is dull.
static func light_person(m: BaseMaterial3D) -> void:
	var part := m.resource_name
	if part.ends_with("head"):
		m.roughness = 0.62; m.metallic_specular = 0.30
		m.backlight_enabled = true; m.backlight = Color(0.12, 0.036, 0.018)
	elif part.ends_with("opacity"):
		m.roughness = 0.60; m.metallic_specular = 0.28
		m.anisotropy_enabled = true; m.anisotropy = 0.6
		m.backlight_enabled = true; m.backlight = Color(0.05, 0.04, 0.03)
	else:
		m.roughness = 0.94; m.metallic_specular = 0.14   # wool and cotton: no gloss, but the nap catches a little light at the edge
		m.rim_enabled = true; m.rim = 0.12; m.rim_tint = 0.85

## The rigged figure's mask follows its head bone.
func _rig_mask(p: Node3D) -> Node3D:
	var m := MeshInstance3D.new()
	var sm := SphereMesh.new(); sm.radius = 0.5; sm.height = 1.0; sm.radial_segments = 16; sm.rings = 8
	m.mesh = sm
	var mat := StandardMaterial3D.new(); mat.albedo_color = Color(0.62, 0.8, 0.92); mat.roughness = 0.8
	m.material_override = mat; m.scale = Vector3.ZERO
	p.add_child(m)
	return m

## Puts the figure at the focus: standing (still 1) the back of the hand is exactly on it, walking (0) it goes by the
## body's middle at the hand's height, so the view keeps level while the hand swings.
func _place(still: float) -> void:
	var b := Basis(Vector3.UP, -TURN + yaw)
	person.transform = Transform3D(b, -(b * _live_hand()).lerp(Vector3(0.0, hand_m.y, 0.0), 1.0 - still))
	if focus_mask != null:
		var hd := focus_sk.find_bone("Bip01 Head"); var t := _to_person(focus_sk) * focus_sk.get_bone_global_pose(hd)
		var turned := t.basis.get_rotation_quaternion() * mo.rest[hd].inverse()
		focus_mask.position = t.origin + turned * Vector3(0.0, 0.09, 0.1); focus_mask.basis = Basis(turned).scaled_local(focus_mask.scale)

## One frame of the focus person: l is the zoom, dt the step. In the street she goes about in recorded motion;
## as the camera dives to the hand her step dies away and she stands, back to the road.
func animate_focus(l: float, dt: float) -> void:
	_still = move_toward(_still, 0.0 if l > 0.3 else 1.0, dt * (1.6 if l > 0.3 else 3.2))
	var s := smoothstep(0.0, 1.0, _still)
	if rig != null and rig.leg != _leg:   # the street came in: taken up with their next first steps, where every round starts, and all rounds are alike there
		var u := fposmod(stroll_t, walk.half * 2.0)
		if u < float(walk.parts[1][2]): stroll_t = u; _walk_for(rig.leg)
	stroll_t += dt * (1.0 - s)
	var a := walk.at(stroll_t); _amp = a[3] * (1.0 - s)
	stroll = a[2].z; aside = -a[2].x
	yaw = lerp_angle(heading - PI / 2.0 + a[1], heading * smoothstep(0.3, 1.0, l), s)
	var p: Array = Motion.mix(walk.glance(a[0], stroll_t, a[3]), stood, s)
	mo.pose(p)
	var lift := mo.feet() * (1.0 - s)
	if absf(lift) > 1e-5: mo.pose(p, lift)
	for c in _curl: focus_sk.set_bone_pose_rotation(c[0], focus_sk.get_bone_pose_rotation(c[0]) * Quaternion(c[1], c[2] * (1.0 - s)))
	_touch()
	_blink_t += dt; _blink(_blink_t if dt > 0.0 else 0.0)
	_place(maxf(s, smoothstep(0.3, -0.3, l)))   # however fast the dive, the hand is there for the camera
	var off := turn(Vector3(stroll, 0.0, aside))
	street.position = street_base - off
	crowd.position = -off.rotated(Vector3.UP, heading)

var _contact := []   # [quad, foot bone, toe bone, their heights standing]; the last quad lies under the whole figure
## Where a shoe meets the pavement no light gets in: a soft dark patch under each sole, and a faint wide one under the body.
func _add_contact() -> void:
	_contact = []; var sh := load("res://shaders/contact.gdshader"); var to := _to_person(focus_sk)
	for n in ["L", "R", ""]:
		var q := MeshInstance3D.new(); var pm := PlaneMesh.new(); pm.size = Vector2(0.16, 0.35) if n != "" else Vector2(0.62, 0.62); q.mesh = pm
		var m := ShaderMaterial.new(); m.shader = sh; m.set_shader_parameter("core", 0.55 if n != "" else 0.1); q.material_override = m; q.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF; person.add_child(q)
		var f := focus_sk.find_bone("Bip01 %s Foot" % n); var t := focus_sk.find_bone("Bip01 %s Toe0" % n)
		if n != "" and f >= 0 and t >= 0: _contact.append([q, f, t, (to * focus_sk.get_bone_global_rest(f).origin).y, (to * focus_sk.get_bone_global_rest(t).origin).y])
		else: _contact.append([q])

func _touch() -> void:
	var to := _to_person(focus_sk); var mid := Vector3.ZERO; var feet := 0
	for c in _contact:
		var q: MeshInstance3D = c[0]; var m: ShaderMaterial = q.material_override
		if c.size() == 1: q.position = Vector3(mid.x / maxi(feet, 1), 0.006, mid.z / maxi(feet, 1)); m.set_shader_parameter("dark", 0.36); continue
		var f := to * focus_sk.get_bone_global_pose(c[1]).origin; var t := to * focus_sk.get_bone_global_pose(c[2]).origin
		var up := maxf(minf(f.y - c[3], t.y - c[4]), 0.0); var way := Vector2(t.x - f.x, t.z - f.z)
		q.position = Vector3(lerpf(f.x, t.x, 0.55), 0.009, lerpf(f.z, t.z, 0.55)); q.rotation.y = atan2(way.x, way.y)
		m.set_shader_parameter("dark", 0.88 * smoothstep(0.10, 0.0, up)); mid += q.position; feet += 1

## The eyelids: shut for a moment every few seconds. Their bones sit at the lids' edges, so the upper one goes down to the
## lower one, over the front of the eye.
func _blink(t: float) -> void:
	var i := floorf(t / 3.1); var at_ := t - i * 3.1 - fposmod(sin(i * 78.233) * 43758.5453, 1.0) * 2.6
	var k := smoothstep(0.0, 0.07, at_) * smoothstep(0.24, 0.12, at_)
	if _lid_mat != null: _lid_mat.set_shader_parameter("lid", k)
	for sd in ["L", "R"]:
		var top := focus_sk.find_bone("Bip01 %sEyeBlinkTop" % sd); var low := focus_sk.find_bone("Bip01 %sEyeBlinkBottom" % sd)
		if top < 0 or low < 0: continue
		var a := focus_sk.get_bone_rest(top).origin; var b := focus_sk.get_bone_rest(low).origin
		focus_sk.set_bone_pose_position(top, a + ((b - a) * 0.8 + Vector3(0.0, 0.25 * a.distance_to(b), 0.0) * sin(k * PI * 0.75)) * k)
		focus_sk.set_bone_pose_position(low, b + (a - b) * 0.1 * k)

var _lid_mat: ShaderMaterial = null
static var _lid_at := {}   # cast key -> [both upper lids' places in the photograph, their size]
## Tells the head's shader where the upper lids are, so that a shut eye is skin (head.gdshader).
func _find_lids() -> void:
	_lid_mat = null; var mi := _first_mesh(person)
	for si in mi.mesh.get_surface_count():
		var h := mi.get_active_material(si) as ShaderMaterial
		if h == null or not h.resource_name.ends_with("head"): continue
		if not _lid_at.has(cast):
			var arr := mi.mesh.surface_get_arrays(si); var bo = arr[Mesh.ARRAY_BONES]; var we = arr[Mesh.ARRAY_WEIGHTS]; var uv: PackedVector2Array = arr[Mesh.ARRAY_TEX_UV]
			var per: int = bo.size() / uv.size(); var at := []; var size := 0.0
			for sd in ["L", "R"]:
				var on: Array[Vector2] = []; var bone := "Bip01 %sEyeBlinkTop" % sd
				for b in mi.skin.get_bind_count():
					if String(mi.skin.get_bind_name(b)) != bone and mi.skin.get_bind_bone(b) != focus_sk.find_bone(bone): continue
					for v in uv.size(): for j in per: if bo[v * per + j] == b and we[v * per + j] > 0.4: on.append(uv[v])
				if on.is_empty(): continue
				var xs := on.map(func(q): return q.x); var ys := on.map(func(q): return q.y); xs.sort(); ys.sort()
				var mid := Vector2(xs[xs.size() / 2], ys[ys.size() / 2])
				on.assign(on.filter(func(q): return q.distance_to(mid) < 0.04))   # lashes may lie elsewhere in the photograph
				mid = Vector2.ZERO
				for q in on: mid += q / on.size()
				for q in on: size = maxf(size, q.distance_to(mid))
				at.append(mid)
			_lid_at[cast] = [at, size]
		var f: Array = _lid_at[cast]
		if f[0].size() == 2 and f[1] < 0.1:
			_lid_mat = h; h.set_shader_parameter("lids", Vector4(f[0][0].x, f[0][0].y, f[0][1].x, f[0][1].y)); h.set_shader_parameter("lid_r", f[1])

var _curl := []   # per finger joint: [bone, the axis it bends on, radians]
## A hand at rest is half closed, the little finger most; the recordings hold it a little too open (more than this and it is a claw).
func _find_curl() -> void:
	_curl = []
	for sd in ["L", "R"]:
		var at := func(b: String) -> Vector3: return focus_sk.get_bone_global_rest(focus_sk.find_bone("Bip01 %s %s" % [sd, b])).origin
		if focus_sk.find_bone("Bip01 %s Finger42" % sd) < 0: continue
		var axis: Vector3 = at.call("Finger2") - at.call("Hand"); var palm := axis.cross(at.call("Finger1") - at.call("Finger4")).normalized()
		if palm.dot(at.call("Finger22") - at.call("Finger2")) < 0.0: palm = -palm   # fingers curl to the palm
		for f in range(1, 5):
			for j in 3:
				var b := focus_sk.find_bone("Bip01 %s Finger%d%s" % [sd, f, "" if j == 0 else str(j)]); var g := focus_sk.get_bone_global_rest(b)
				var way: Vector3 = at.call("Finger%d2" % f) - at.call("Finger%d" % f)
				_curl.append([b, (g.basis.orthonormalized().inverse() * way.cross(palm)).normalized(), [0.10, 0.20, 0.13][j] * (0.8 + 0.16 * f)])

var _blink_t := 0.0
var _amp := 0.0       # how much she is walking, 0..1
var _still := 0.0     # 1: she stands for the camera at her hand
var _above := true    # the view was above the street (L >= hi) last frame; true at start, so the
                      # first frame picks the start place's person

static func _first_mesh(n: Node) -> MeshInstance3D:
	if n is MeshInstance3D: return n
	for c in n.get_children():
		var r := _first_mesh(c)
		if r != null: return r
	return null

const BONES := ["L UpperArm", "R UpperArm", "L Forearm", "R Forearm"]
## A figure of the crowd (CityLevel.person_mesh), alone in its batch. cd: as crowd.gdshader's INSTANCE_CUSTOM.
func _figure(rig_i: int, mats: Array[ShaderMaterial], cd: Color) -> MultiMeshInstance3D:
	var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.use_custom_data = true
	mm.mesh = load("res://scripts/city_level.gd").person_mesh(RIGS[posmod(rig_i, RIGS.size())], "", mats)
	mm.instance_count = 1; mm.set_instance_transform(0, Transform3D.IDENTITY); mm.set_instance_custom_data(0, cd)
	var n := MultiMeshInstance3D.new(); n.multimesh = mm
	n.custom_aabb = AABB(Vector3(-1.5, -0.2, -1.5), Vector3(3.0, 2.4, 3.0 + cd.a * 100.0))
	return n

## True where someone standing at p (metres from the person in view) does not stand between them and the camera.
static func _in_view(p: Vector2, to_cam: Vector2) -> bool:
	var near_ := p.dot(to_cam)
	return near_ < -5.5 or absf(p.cross(to_cam)) > 1.15 + 0.1 * maxf(near_, 0.0)   # the walk takes them 6 m further along

## A number that is random enough: people beside each other differ in clothes, height and what they do.
static func _random_of(i: int) -> float: return fposmod(0.137 + i * 0.6180339, 1.0)

func _add_walkers() -> void:
	for i in WALK.size():
		var w: Array = WALK[i]; var len := 2.0 * WALK_X - 2.0
		var n := _figure(i + 2, crowd_mats, Color(0.5 * (w[0] + WALK_X) / (2.0 * WALK_X), w[3] / 2.0, _random_of(i + 20), len / 100.0))
		n.position = Vector3((-WALK_X + 1.0) * w[2], 0.16, w[1]); n.rotation.y = PI / 2.0 * w[2]
		street.add_child(n)

## How a rigged figure stands for the camera at its hand: upright, arms at its sides.
static func _pose(sk: Skeleton3D, ids: Dictionary) -> void:
	var rot := func(b: String, ang: float, pre := Quaternion.IDENTITY) -> void:
		var i: int = ids[b]
		if i >= 0: sk.set_bone_pose_rotation(i, sk.get_bone_rest(i).basis.get_rotation_quaternion() * pre * Quaternion(Vector3(0, 0, 1), ang))
	rot.call("L UpperArm", -0.07, Quaternion(Vector3(0, 1, 0), 0.66))
	rot.call("R UpperArm", -0.07, Quaternion(Vector3(0, 1, 0), -0.66))
	rot.call("L Forearm", 0.04)
	rot.call("R Forearm", 0.04)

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

func update(l: float, view_m: float, px_m: float, a: float) -> void:
	if hand_skin != null:   # close-up skin fades in on the hand itself as its own picture runs out of detail
		hand_skin.set_shader_parameter("alpha", smoothstep(0.1, -0.5, l)); hand_skin.set_shader_parameter("px_mm", px_m * 1000.0)
		hand_skin.set_shader_parameter("mm_per_unit", view_m / rig.VIEW_UNITS * 1000.0); hand_skin.set_shader_parameter("radius_mm", 46.0)
		hand_skin.set_shader_parameter("offset_mm", Vector2(-rig.micro_y, rig.micro_z) * 1000.0); hand_skin.set_shader_parameter("outbreak", rig.outbreak_local)
	anchor_m = Terrain.to_local(rig.anchor_g)
	var home := Terrain.at_home(rig.anchor_g)
	var rd: Vector2 = rig.road_dir
	heading = atan2(-rd.y, rd.x); crowd.rotation.y = heading
	rig.stroll_off = -turn(Vector3(stroll, 0.0, aside)).rotated(Vector3.UP, heading)
	if home != home_shown:
		home_shown = home
		for n in local_parts:
			if home: n.remove_meta("keep_hidden")
			else: n.set_meta("keep_hidden", true)
			n.visible = home and is_visible_in_tree()
	var dt := get_process_delta_time()
	# Distancing: people step apart from each other; masks go on.
	var mk: float = rig.mask_k
	# Nobody stands in a roadway: round a corner the real street may run where a bystander would be.
	var ca: float = rig.street_yaw + rig.yaw; var to_cam := Vector2(cos(ca), sin(ca))   # the camera's side of the person in view
	var spot := [rig.anchor_g, heading, rig.city.builds if rig.city else 0, snappedf(ca, 0.2)]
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
					if k > 0.5 and k < 2.0 and absf(b.x) > 1.1 and rig.city.room_at(rig.anchor_g + Vector2(-q.z, q.x), 2.1) and _in_view(Vector2(q.x, q.z), to_cam): crowd_base[i] = b; in_road = false; break
			if in_road: crowd_nodes[i].set_meta("keep_hidden", true)   # the level's fade leaves it hidden
			else: crowd_nodes[i].remove_meta("keep_hidden")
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
	focus_mask.scale = Vector3(0.17, 0.11, 0.06) * maxf(ms, 0.0001)
	for m in crowd_mats: m.set_shader_parameter("masks", ms); m.set_shader_parameter("vaxed", rig.vax_k * 0.45)
	for m in sick_mats: m.set_shader_parameter("masks", ms); m.set_shader_parameter("outbreak", rig.outbreak_local); m.set_shader_parameter("vaxed", rig.vax_k * 0.45)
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
	if arriving: stroll_t = float(walk.parts[2][2]) + 0.4   # found on their way, past their first steps
	animate_focus(l, dt)
	var sa := smoothstep(hi, hi - fade, l) * smoothstep(-1.6, -1.3, l)   # the street stays behind the hand until skin fills the view
	# Away from the modelled block the street is the place's own, drawn by city_level from the map.
	street.visible = home or not rig.city_streets()
	if street.visible: set_tree_alpha(street, sa)
	set_tree_alpha(crowd, sa)
	if asphalt != null and street.is_inside_tree():
		asphalt.set_shader_parameter("to_model", Projection(street.global_transform.affine_inverse()))
	for m in near: m.visible = l > 1.75 and not m.has_meta("keep_hidden")
	set_tree_alpha(person, smoothstep(hi, hi - fade, l) * smoothstep(lo, lo + fade, l))
	for cp in coughs: cp.emitting = rig.outbreak_local > 0.05 and l > -0.6
