extends Node3D
## One unbroken zoom. L is log10 of the view height in metres at the focus.
## Every level is authored around the same focus point (the origin) in its own
## unit, and is rescaled each frame so the camera never moves: only the world does.

const L_MAX := 7.72
const L_MIN := -5.25
const CAM_DIST := 10.0
const FOV := 40.0
const VIEW_UNITS := 2.0 * CAM_DIST * 0.36397  # tan(20 deg): view height at the focus, in units
const SUN := Vector3(0.52, 0.62, 0.59)

var L := 7.6
var L_target := 7.6
var yaw := 0.0
var cam: Camera3D
var env: Environment
var sky_mat: ShaderMaterial
var sun: DirectionalLight3D
var levels: Array[ZoomLevel] = []
var shots: PackedFloat32Array = []
var shot_dir := ""
var demo := false
var demo_t := 0.0
var frame_ms: PackedFloat32Array = []

func _ready() -> void:
	cam = Camera3D.new(); cam.fov = FOV; cam.near = 0.05; cam.far = 20000.0
	add_child(cam)
	sun = DirectionalLight3D.new()
	sun.look_at_from_position(SUN * 10.0, Vector3.ZERO)
	sun.light_energy = 1.25; sun.light_color = Color(1.0, 0.96, 0.9)
	sun.shadow_enabled = true; sun.directional_shadow_max_distance = 60.0
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
	add_child(sun)
	var we := WorldEnvironment.new(); env = Environment.new()
	sky_mat = ShaderMaterial.new(); sky_mat.shader = load("res://shaders/sky.gdshader")
	sky_mat.set_shader_parameter("stars", load("res://assets/earth/sky-milky-way.jpg"))
	sky_mat.set_shader_parameter("sun_dir", SUN)
	var sky := Sky.new(); sky.sky_material = sky_mat; sky.process_mode = Sky.PROCESS_MODE_REALTIME
	env.background_mode = Environment.BG_SKY; env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	env.glow_enabled = true; env.glow_intensity = 0.35; env.glow_hdr_threshold = 1.1
	env.fog_light_color = Color(0.62, 0.72, 0.84); env.fog_sun_scatter = 0.15; env.fog_sky_affect = 0.0
	we.environment = env; add_child(we)

	for script_path in ["planet_level", "city_level", "street_level", "skin_level", "cell_level"]:
		var path := "res://scripts/%s.gd" % script_path
		if ResourceLoader.exists(path):
			var lv: ZoomLevel = load(path).new()
			lv.rig = self; add_child(lv); levels.append(lv)

	for a in OS.get_cmdline_user_args():
		if a.begins_with("--shots="):
			for s in a.trim_prefix("--shots=").split(","): shots.append(float(s))
		elif a.begins_with("--out="): shot_dir = a.trim_prefix("--out=")
		elif a == "--demo": demo = true
		elif a.begins_with("--L="): L = float(a.trim_prefix("--L=")); L_target = L
	if shots.size() > 0: _run_shots()

func _run_shots() -> void:
	for s in shots:
		L = s; L_target = s
		for i in 6: await get_tree().process_frame
		await RenderingServer.frame_post_draw
		get_viewport().get_texture().get_image().save_png("%s/L%+.2f.png" % [shot_dir, s])
	get_tree().quit()

func _unhandled_input(ev: InputEvent) -> void:
	if ev is InputEventMouseButton and ev.pressed:
		if ev.button_index == MOUSE_BUTTON_WHEEL_UP: L_target -= 0.12
		elif ev.button_index == MOUSE_BUTTON_WHEEL_DOWN: L_target += 0.12
	elif ev is InputEventMagnifyGesture: L_target -= log(ev.factor) / log(10.0) * 1.6
	elif ev is InputEventPanGesture: L_target += ev.delta.y * 0.02
	elif ev is InputEventScreenDrag or (ev is InputEventMouseMotion and ev.button_mask & MOUSE_BUTTON_MASK_LEFT):
		yaw -= ev.relative.x * 0.006
	L_target = clampf(L_target, L_MIN, L_MAX)

## Camera pitch above the horizon for a given L (degrees).
func pitch_for(l: float) -> float:
	var keys := [[-1.2, 0.0], [0.3, 7.0], [1.2, 16.0], [2.2, 26.0], [3.6, 44.0], [5.0, 62.0], [6.6, 78.0]]
	if l <= keys[0][0]: return keys[0][1]
	for i in range(1, keys.size()):
		if l <= keys[i][0]:
			var t: float = (l - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0])
			t = t * t * (3.0 - 2.0 * t)
			return lerpf(keys[i - 1][1], keys[i][1], t)
	return keys[-1][1]

func _process(dt: float) -> void:
	if demo:
		demo_t += dt
		var u := clampf(demo_t / 46.0, 0.0, 1.0)
		L_target = lerpf(7.6, L_MIN + 0.05, u * u * (3.0 - 2.0 * u)); L = L_target
		if demo_t > 48.0: get_tree().quit()
	else:
		L = lerpf(L, L_target, 1.0 - exp(-dt * 7.0))
	frame_ms.append(dt * 1000.0)
	var view_m := pow(10.0, L)
	var m_per_unit := view_m / VIEW_UNITS
	# Free orbit at large scales; locks onto the skin normal (+X) as we close in.
	var free := smoothstep(-0.5, 1.5, L)
	var a := yaw * free
	if free < 0.001: yaw = 0.0
	var p := deg_to_rad(pitch_for(L))
	var dir := Vector3(cos(p) * cos(a), sin(p), cos(p) * sin(a))
	cam.position = dir * CAM_DIST
	var up := Vector3.UP if p < 1.5 else Vector3(-cos(a), 0, -sin(a))
	cam.look_at(Vector3.ZERO, up)
	sky_mat.set_shader_parameter("day", smoothstep(5.3, 4.3, L))
	sky_mat.set_shader_parameter("micro", smoothstep(-3.6, -3.9, L))
	sun.shadow_enabled = L < 3.0 and L > -1.5
	env.fog_enabled = L < 4.6 and L > -1.0
	env.fog_density = 0.0011 * smoothstep(4.6, 3.8, L) * smoothstep(-1.0, 0.5, L)
	var px_m := view_m / float(get_viewport().get_visible_rect().size.y)
	for lv in levels:
		lv.apply(L, view_m, m_per_unit, px_m)

func _exit_tree() -> void:
	if demo and frame_ms.size() > 30:
		var s := frame_ms.slice(10); s.sort()
		print("FRAMES n=%d median=%.2fms p95=%.2fms max=%.2fms" % [s.size(), s[s.size() / 2], s[int(s.size() * 0.95)], s[-1]])
