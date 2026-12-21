extends Node3D
## One unbroken zoom. L is log10 of the view height in metres at the focus.
## Every level is authored around the same focus point (the origin) in its own
## unit, and is rescaled each frame so the camera never moves: only the world does.

const L_MAX := 7.72
const L_MIN := -6.0
const CAM_DIST := 10.0
const FOV := 40.0
const VIEW_UNITS := 2.0 * CAM_DIST * 0.36397  # tan(20 deg): view height at the focus, in units
const SUN := Vector3(0.52, 0.62, 0.59)

var L := 7.6
var L_target := 7.6
var outbreak := 0.0      # 0..1, how far the outbreak has spread (one user action starts it)
var outbreak_on := false
## Interventions: each is a toggle; *_k eases 0..1 so every level can show it arriving.
var vaccine := false
var masks := false
var vax_k := 0.0
var mask_k := 0.0
var day := 0.0
const R0 := 2.6          # reproduction number with no interventions
var yaw := 0.0
var touches := {}   # touch index -> position, for two-finger pinch on iPhone
var pinch_d := 0.0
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
var frame_l: PackedFloat32Array = []
var hud: CanvasLayer
var nohud := false
var bench := false   # hold L for 300 frames, print frame times
var hide_parts: PackedStringArray = []
## Demo path: [seconds, L]. Holds (two keys at one L) pause at each power of ten.
const DEMO_KEYS := [[0.0, 7.6], [9.0, 7.6], [14.0, 6.0], [17.0, 6.0], [21.0, 4.6], [24.0, 4.6],
	[27.5, 3.0], [30.5, 3.0], [34.0, 1.5], [39.0, 1.5], [42.5, 0.25], [45.5, 0.25], [49.0, -1.0],
	[52.0, -1.0], [55.0, -2.0], [58.0, -2.0], [61.0, -3.0], [63.5, -3.0], [66.5, -4.0], [69.0, -4.0],
	[72.0, -5.0], [75.5, -5.0], [79.0, -5.95], [88.0, -5.95], [96.0, 7.0], [103.0, 7.0]]
## Demo actions: [seconds, action].
const DEMO_ACTS := [[1.5, "outbreak"], [35.5, "masks"], [81.0, "vaccine"]]
var demo_act := 0

func _ready() -> void:
	cam = Camera3D.new(); cam.fov = FOV; cam.near = 0.05; cam.far = 20000.0
	add_child(cam)
	sun = DirectionalLight3D.new()
	sun.look_at_from_position(SUN * 10.0, Vector3.ZERO)
	sun.light_energy = 1.0; sun.light_color = Color(1.0, 0.96, 0.9)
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
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC; env.tonemap_exposure = 0.9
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
		elif a.begins_with("--outbreak="): outbreak = float(a.trim_prefix("--outbreak=")); outbreak_on = outbreak > 0.0
		elif a == "--nohud": nohud = true
		elif a == "--vax": vaccine = true; vax_k = 1.0
		elif a == "--masks": masks = true; mask_k = 1.0
		elif a.begins_with("--hide="): hide_parts = a.trim_prefix("--hide=").split(",")
		elif a == "--bench": bench = true
		elif a.begins_with("--L="): L = float(a.trim_prefix("--L=")); L_target = L
	if not nohud:
		hud = load("res://scripts/hud.gd").new(); hud.rig = self; add_child(hud)
	for h in hide_parts:
		for lv in levels:
			for c in lv.get_children():
				# Stop rendering it but keep it in the tree, so level scripts that touch it stay valid.
				if c.get_class() == h or c.name == h: _no_render(c)
	if shots.size() > 0: _run_shots()

func _run_shots() -> void:
	for s in shots:
		L = s; L_target = s
		for i in 6: await get_tree().process_frame
		await RenderingServer.frame_post_draw
		get_viewport().get_texture().get_image().save_png("%s/L%+.2f.png" % [shot_dir, s])
	get_tree().quit()

func _unhandled_input(ev: InputEvent) -> void:
	if ev is InputEventScreenTouch:
		if ev.pressed: touches[ev.index] = ev.position
		else: touches.erase(ev.index)
		pinch_d = _pinch_dist()
		return
	if ev is InputEventScreenDrag:
		touches[ev.index] = ev.position
		if touches.size() >= 2:
			# Two fingers: spreading them zooms in by the change in log distance.
			var d := _pinch_dist()
			if pinch_d > 1.0 and d > 1.0: L_target -= log(d / pinch_d) / log(10.0) * 1.6
			pinch_d = d
			L_target = clampf(L_target, L_MIN, L_MAX)
			return
	if ev is InputEventMouseButton and ev.pressed:
		if ev.button_index == MOUSE_BUTTON_WHEEL_UP: L_target -= 0.12
		elif ev.button_index == MOUSE_BUTTON_WHEEL_DOWN: L_target += 0.12
	elif ev is InputEventMagnifyGesture: L_target -= log(ev.factor) / log(10.0) * 1.6
	elif ev is InputEventPanGesture: L_target += ev.delta.y * 0.02
	# Mouse motion copied from touches is ignored while a finger is down; touch orbits via ScreenDrag.
	elif ev is InputEventScreenDrag or (ev is InputEventMouseMotion and touches.is_empty() and ev.button_mask & MOUSE_BUTTON_MASK_LEFT):
		yaw -= ev.relative.x * 0.006
	L_target = clampf(L_target, L_MIN, L_MAX)

static func _no_render(n: Node) -> void:
	if n is VisualInstance3D: n.layers = 0
	for c in n.get_children(): _no_render(c)

func _pinch_dist() -> float:
	if touches.size() < 2: return 0.0
	var k := touches.keys()
	return (touches[k[0]] as Vector2).distance_to(touches[k[1]])

## Camera pitch above the horizon for a given L (degrees).
func pitch_for(l: float) -> float:
	# Steep (>= 40 deg) until the camera is inside the street canyon, so the near row never blocks the view.
	var keys := [[-3.2, 50.0], [-1.9, 40.0], [-0.8, 0.0], [0.2, 5.0], [0.6, 16.0], [1.05, 40.0], [2.2, 42.0], [3.6, 48.0], [5.0, 62.0], [6.6, 78.0]]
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
		while demo_act < DEMO_ACTS.size() and demo_t >= DEMO_ACTS[demo_act][0]:
			var act: String = DEMO_ACTS[demo_act][1]
			if act == "outbreak": start_outbreak()
			elif act == "masks": set_masks(true)
			elif act == "vaccine": set_vaccine(true)
			if hud: hud.flash(act)
			demo_act += 1
		L_target = demo_l(demo_t); L = L_target
		if demo_t > DEMO_KEYS[-1][0]: get_tree().quit()
	else:
		L = lerpf(L, L_target, 1.0 - exp(-dt * 7.0))
	if demo or bench: frame_ms.append(dt * 1000.0)   # samples only when they are printed
	if bench and frame_ms.size() > 330: demo = true; get_tree().quit()
	if demo or bench: frame_l.append(L)
	var view_m := pow(10.0, L)
	var m_per_unit := view_m / VIEW_UNITS
	# Free orbit at large scales; locks onto the skin normal (+X) as we close in.
	var free := smoothstep(-0.5, 1.5, L)
	# Wrap only while the orbit is fully free (same view), so zooming in turns the short way home without a jump.
	if free >= 1.0: yaw = wrapf(yaw, -PI, PI)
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
	# Fog is set per metre, so a street-sized view gets almost none and a city-sized one gets haze.
	env.fog_density = minf(0.0011, 9.0e-6 * m_per_unit) * smoothstep(4.6, 3.8, L)
	var px_m := view_m / float(get_viewport().get_visible_rect().size.y)
	vax_k = move_toward(vax_k, 1.0 if vaccine else 0.0, dt / 2.5)
	mask_k = move_toward(mask_k, 1.0 if masks else 0.0, dt / 2.0)
	if outbreak_on:
		# Growth follows R: above 1 it spreads (30 s to everywhere at R0), below 1 it recedes.
		var g := clampf((r_now() - 1.0) / (R0 - 1.0), -0.35, 1.0)
		outbreak = clampf(outbreak + dt / 30.0 * g, minf(outbreak, 0.08), 1.0)
		day += dt * 2.0
	if L < -3.3:
		env.fog_enabled = true; env.fog_density = 0.03 * smoothstep(-3.3, -3.8, L)
		env.fog_light_color = Color(0.32, 0.07, 0.09)
	else:
		env.fog_light_color = Color(0.62, 0.72, 0.84)
	for lv in levels:
		lv.apply(L, view_m, m_per_unit, px_m)
	if hud: hud.update(L, view_m)

func demo_l(t: float) -> float:
	for i in range(1, DEMO_KEYS.size()):
		if t <= DEMO_KEYS[i][0]:
			var u: float = (t - DEMO_KEYS[i - 1][0]) / (DEMO_KEYS[i][0] - DEMO_KEYS[i - 1][0])
			# Mostly linear in L with soft ends, so the zoom never stops dead between keys.
			u = lerpf(u, u * u * (3.0 - 2.0 * u), 0.5)
			return lerpf(DEMO_KEYS[i - 1][1], DEMO_KEYS[i][1], u)
	return DEMO_KEYS[-1][1]

## Reproduction number right now: masks and distance cut contacts, the vaccine cuts infections.
func r_now() -> float:
	return R0 * (1.0 - 0.45 * mask_k) * (1.0 - 0.62 * vax_k)

func set_vaccine(on: bool) -> void: vaccine = on
func set_masks(on: bool) -> void: masks = on

## The first user action: the outbreak starts at the focus and spreads from there at every level.
func start_outbreak() -> void:
	outbreak_on = true
	outbreak = maxf(outbreak, 0.001)

func _exit_tree() -> void:
	if demo and frame_ms.size() > 30:
		var s := frame_ms.slice(10); s.sort()
		var slow := {}
		for i in range(10, frame_ms.size()):
			if frame_ms[i] > 20.0:
				var k := floori(frame_l[i] * 2.0) / 2.0
				slow[k] = slow.get(k, 0) + 1
		print("SLOW by L: ", slow)
		print("FRAMES n=%d median=%.2fms p95=%.2fms max=%.2fms" % [s.size(), s[s.size() / 2], s[int(s.size() * 0.95)], s[-1]])
