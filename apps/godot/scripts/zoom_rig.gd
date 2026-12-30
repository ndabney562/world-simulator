extends Node3D
## One unbroken zoom. L is log10 of the view height in metres at the focus.
## Every level is authored around the same focus point (the origin) in its own
## unit, and is rescaled each frame so the camera never moves: only the world does.

## The zoom is clamped to the scales this build has finished (scales.gd holds the whole ladder).
const L_MAX := Scales.BUILT_MAX
const L_MIN := Scales.BUILT_MIN
const CAM_DIST := 10.0
const FOV := 40.0
const STREET_OFF := 0.17     # how far off the line of the street the camera stands (radians)
const VIEW_UNITS := 2.0 * CAM_DIST * 0.36397  # tan(20 deg): view height at the focus, in units
const SUN := Vector3(0.52, 0.62, 0.59)

var L := 7.6
var L_target := 7.6
var outbreak := 0.0      # 0..1, how far the outbreak has spread (one user action starts it)
var outbreak_on := false
## Where the outbreak started (degrees). It stays there however far the view travels.
var ob_lat := Terrain.LAT
var ob_lon := Terrain.LON
var outbreak_local := 0.0   # the outbreak at the street anchor: what the street, body and cells show
## Interventions: each is a toggle; *_k eases 0..1 so every level can show it arriving.
var vaccine := false
var masks := false
var vax_k := 0.0
var mask_k := 0.0
var day := 0.0
const R0 := 2.6          # reproduction number with no interventions
var yaw := 0.0
var street_yaw := 0.0         # the turn that looks down the focus person's street (set once their street is known)
var touches := {}   # touch index -> position, for two-finger pinch on iPhone
var pinch_d := 0.0
var pinch_a := 0.0   # angle between two fingers: twisting turns the view
## Where the player is. World frame (planet, city, street): metres east and north of the start
## point, as 64-bit floats (Vector3 is 32-bit and would lose millimetres). Micro frame (skin and
## cells): metres along the skin plane (+Y, +Z; the skin's normal is +X). *_t is the input target;
## the view eases toward it at the same rate as L, so zooming at a point and panning stay smooth.
var world_e := 0.0
var world_n := 0.0
var world_e_t := 0.0
var world_n_t := 0.0
var micro_y := 0.0
var micro_z := 0.0
var micro_y_t := 0.0
var micro_z_t := 0.0
## The cell lattice is finite, so the cell level keeps its own origin: re-based to the current
## skin position whenever the cells are out of view, and only the local part moves the lattice.
var cell_oy := 0.0
## Ground point (metres east, south of the start) of the block the street scale is built at: the
## city sets it to the nearest street on land as the focus travels (city_level.anchor_for).
var anchor_g := Vector2.ZERO
var anchor_ok := true
var terrain_shift := Vector2.ZERO   # the last field re-centre in ground metres (new = old - shift)   # the anchor is a street in the current field (a globe jump can leave it over water)
## Region and city travel stays on the region's terrain map (Terrain.EXTENT, 100 km square).
const REGION_REACH := 40000.0
var cell_oz := 0.0
## Where on Earth the focus is. The terrain field (Terrain, 100 km) is built round it; a globe drag
## moves it and rebuilds the field on a worker thread, and region travel past RECENTRE_M re-centres
## the field a whole number of blocks along so the ground carries on.
var focus_lat := Terrain.LAT
var focus_lon := Terrain.LON
const RECENTRE_M := 20000.0
const GLOBE_L := 4.6           # above this one-finger drags turn the globe
const CITY_HOLD_L := 3.75      # a dive waits here, a few km up, until the real buildings below are ready
const GLOBE_HOLD_L := 4.8      # the view waits above the city here while a new field builds
const SPACE_L := 9.6           # above this one-finger drags orbit the view (the globe is a dot)
var tilt := 0.0                # extra camera pitch (radians) set by dragging at space scales
var _ter_task := -1
var _ter_out := {}
const CELL_REACH := 0.1        # metres you can travel through the cells from where you entered (the lattice streams)
var skin_tone := Vector3(0.51, 0.315, 0.235)   # the focus person's skin, linear (street_level.set_focus)
const MICRO_REACH := 0.1       # metres of skin you can travel over the back of the hand
var cam: Camera3D
var env: Environment
var sky_mat: ShaderMaterial
var sun: DirectionalLight3D
var levels: Array[ZoomLevel] = []
var shots: PackedFloat32Array = []
var shot_dir := ""
var demo := false
var reported := false
var first_frame_ms := 0
var demo_t := 0.0
var frame_ms: PackedFloat32Array = []
var frame_l: PackedFloat32Array = []
var hud: CanvasLayer
var earth: ZoomLevel   # real ground (earth_level.gd)
var city: ZoomLevel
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
## The full tour (--tour): from the cosmic web to the Planck length, holding at each scale.
const TOUR_STOPS := [26.0, 24.4, 22.0, 20.4, 17.4, 14.6, 12.2, 10.2, 9.0, 7.4, 5.2, 3.2, 1.0, -1.0, -3.2, -5.6,
	-7.6, -9.4, -10.4, -12.4, -13.8, -14.65, -17.0, -25.0, Scales.PLANCK_L]
var demo_keys: Array = DEMO_KEYS
var demo_acts: Array = DEMO_ACTS

## Keys and actions for the tour: hold 2.6 s at each stop, travel 2 s (3 s across the long empty runs).
static func tour_plan() -> Array:
	var keys := [[0.0, TOUR_STOPS[0]]]; var acts := [[0.8, "outbreak"]]
	var t := 0.0
	for i in TOUR_STOPS.size():
		if i > 0:
			t += 2.0 if absf(TOUR_STOPS[i] - TOUR_STOPS[i - 1]) < 4.0 else 3.0
			keys.append([t, TOUR_STOPS[i]])
		if TOUR_STOPS[i] == 1.0: acts.append([t + 0.6, "masks"])
		if TOUR_STOPS[i] == -7.6: acts.append([t + 0.4, "vaccine"])
		t += 2.6
		keys.append([t, TOUR_STOPS[i]])
	return [keys, acts]
var demo_act := 0

## The sunlight (its direction is SUN, the same light the globe is lit by).
static func make_sun() -> DirectionalLight3D:
	var light := DirectionalLight3D.new()
	light.look_at_from_position(SUN * 10.0, Vector3.ZERO)
	# Late-afternoon sun: warm and strong, so lit faces glow against cool, sky-lit shadows.
	light.light_energy = 1.55; light.light_color = Color(1.0, 0.88, 0.72)
	light.shadow_enabled = true; light.directional_shadow_max_distance = 80.0
	light.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
	# The finer of the two maps has to reach past the person, who is CAM_DIST away, to the shop fronts beside them.
	light.directional_shadow_split_1 = 0.24; light.directional_shadow_blend_splits = true
	light.shadow_blur = 2.2; light.shadow_bias = 0.03; light.shadow_normal_bias = 1.2
	return light

## Sky, ambient, tone and haze. Mobile renderer: no SSAO or SSR, so contact shading is in the shaders.
static func make_env(sky_m: ShaderMaterial) -> Environment:
	var e := Environment.new()
	var sky := Sky.new(); sky.sky_material = sky_m; sky.process_mode = Sky.PROCESS_MODE_REALTIME
	e.background_mode = Environment.BG_SKY; e.sky = sky
	e.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	# Shade is lit by the sky and by light bounced off ground and walls: sky alone turns it deep blue.
	e.ambient_light_color = Color(0.86, 0.84, 0.82); e.ambient_light_sky_contribution = 0.35
	e.ambient_light_energy = 0.75   # shadows stay readable but darker than the sunlit side
	e.tonemap_mode = Environment.TONE_MAPPER_AGX; e.tonemap_exposure = 0.85
	e.adjustment_enabled = true; e.adjustment_contrast = 1.15; e.adjustment_saturation = 1.1
	e.glow_enabled = true; e.glow_intensity = 0.35; e.glow_hdr_threshold = 1.1
	# Haze takes the sky's own colour toward the horizon (aerial perspective), lit warm toward the sun.
	e.fog_light_color = Color(0.62, 0.72, 0.84); e.fog_sun_scatter = 0.3; e.fog_sky_affect = 0.0
	e.fog_aerial_perspective = 0.6   # fog itself is switched on per frame for the street and city views (_process)
	return e

var lens := CameraAttributesPractical.new()
func _ready() -> void:
	cam = Camera3D.new(); cam.attributes = lens; cam.fov = FOV; cam.near = 0.05; cam.far = 20000.0
	add_child(cam)
	sun = make_sun(); add_child(sun)
	var we := WorldEnvironment.new()
	sky_mat = ShaderMaterial.new(); sky_mat.shader = load("res://shaders/sky.gdshader")
	sky_mat.set_shader_parameter("stars", load("res://assets/earth/sky-milky-way.jpg"))
	sky_mat.set_shader_parameter("sun_dir", SUN)
	env = make_env(sky_mat)
	we.environment = env; add_child(we)

	for script_path in ["space_level", "planet_level", "earth_level", "city_level", "street_level", "skin_level", "cell_level", "molecule_level", "subatomic_level"]:
		var path := "res://scripts/%s.gd" % script_path
		if ResourceLoader.exists(path):
			var lv: ZoomLevel = load(path).new()
			lv.rig = self; add_child(lv); levels.append(lv)
			if script_path == "earth_level": earth = lv
			elif script_path == "city_level": city = lv

	for a in OS.get_cmdline_user_args():
		if a.begins_with("--shots="):
			for s in a.trim_prefix("--shots=").split(","): shots.append(float(s))
		elif a.begins_with("--out="): shot_dir = a.trim_prefix("--out=")
		elif a == "--demo": demo = true
		elif a == "--tour":
			demo = true; var plan := tour_plan(); demo_keys = plan[0]; demo_acts = plan[1]
		elif a.begins_with("--dive="):   # one unbroken zoom from the globe down to this L, then back out
			var to := float(a.trim_prefix("--dive="))
			demo = true; demo_acts = []; demo_keys = [[0.0, 7.6], [2.0, 7.6], [12.0, to], [14.0, to], [19.0, 7.0], [20.0, 7.0]]
		elif a.begins_with("--outbreak="): outbreak = float(a.trim_prefix("--outbreak=")); outbreak_on = outbreak > 0.0
		elif a == "--nohud": nohud = true
		elif a.begins_with("--globe="):
			var ll := a.trim_prefix("--globe=").split(",")
			move_globe(float(ll[0]), float(ll[1]))
			Terrain.load_images(); var d := Terrain.build(focus_lat, focus_lon, Terrain.offset_of(focus_lat, focus_lon).x, Terrain.offset_of(focus_lat, focus_lon).y)
			d["kind"] = "globe"; _use_terrain(d)
		elif a == "--vax": vaccine = true; vax_k = 1.0
		elif a == "--masks": masks = true; mask_k = 1.0
		elif a.begins_with("--hide="): hide_parts = a.trim_prefix("--hide=").split(",")
		elif a == "--bench": bench = true
		elif a.begins_with("--L="): L = float(a.trim_prefix("--L=")); L_target = L
		elif a.begins_with("--world="):   # metres east,north of the start point
			var v := a.trim_prefix("--world=").split(",")
			world_e = float(v[0]); world_n = float(v[1]); world_e_t = world_e; world_n_t = world_n
		elif a.begins_with("--micro="):   # metres along the skin, y,z
			var v := a.trim_prefix("--micro=").split(",")
			micro_y = float(v[0]); micro_z = float(v[1]); micro_y_t = micro_y; micro_z_t = micro_z
		elif a.begins_with("--walk="): walk_e = float(a.trim_prefix("--walk="))   # metres along the street
		elif a.begins_with("--yaw="): yaw = float(a.trim_prefix("--yaw="))
	if world_e != 0.0 or world_n != 0.0:
		for lv in levels:
			if lv.has_method("rebuild_now"): lv.rebuild_now()
	# A start-up outbreak starts at the start-up view (after --globe and --world).
	if outbreak_on:
		var ll := view_lat_lon(); ob_lat = ll.x; ob_lon = ll.y
	if not nohud:
		hud = load("res://scripts/hud.gd").new(); hud.rig = self; add_child(hud)
	for h in hide_parts:
		for lv in levels:
			for c in lv.get_children():
				# Stop rendering it but keep it in the tree, so level scripts that touch it stay valid.
				if c.get_class() == h or c.name == h: _no_render(c)
	if shots.size() > 0: _run_shots()
	# Still frames, recordings and timings are always at full resolution.
	elif not bench and not OS.has_feature("movie") and DisplayServer.get_name() != "headless": add_child(load("res://scripts/frame_keeper.gd").new())

func _run_shots() -> void:
	for s in shots:
		L = s; L_target = s
		_update_focus(30.0)   # a still frame: the focus settles at once instead of easing
		for i in 6: await get_tree().process_frame
		# Builds already running finish first (a start-up globe jump's city; after a re-centre, so a
		# repeated L shows the same view before and after it).
		while _ter_task >= 0 or levels.any(func(lv): return (lv.has_method("busy") and lv.busy()) or (lv.has_method("shot_wait") and lv.shot_wait())): await get_tree().process_frame
		for i in 3: await get_tree().process_frame
		await RenderingServer.frame_post_draw
		get_viewport().get_texture().get_image().save_png("%s/L%+.2f.png" % [shot_dir, s])
	get_tree().quit()

func _unhandled_input(ev: InputEvent) -> void:
	if ev is InputEventScreenTouch:
		if ev.pressed: touches[ev.index] = ev.position
		else: touches.erase(ev.index)
		pinch_d = _pinch_dist(); pinch_a = _pinch_angle()
		return
	if ev is InputEventScreenDrag:
		touches[ev.index] = ev.position
		if touches.size() >= 2:
			# Two fingers: spreading zooms in at the point between them; twisting turns the view.
			var d := _pinch_dist(); var an := _pinch_angle()
			if pinch_d > 1.0 and d > 1.0: zoom_at(_pinch_mid(), -log(d / pinch_d) / log(10.0) * 1.6)
			if pinch_d > 1.0: yaw += wrapf(an - pinch_a, -PI, PI)
			pinch_d = d; pinch_a = an
			return
		_drag(ev.position, ev.relative)
		return
	if ev is InputEventMouseButton and ev.pressed:
		if ev.button_index == MOUSE_BUTTON_WHEEL_UP: zoom_at(ev.position, -0.12)
		elif ev.button_index == MOUSE_BUTTON_WHEEL_DOWN: zoom_at(ev.position, 0.12)
	elif ev is InputEventMagnifyGesture: zoom_at(ev.position, -log(ev.factor) / log(10.0) * 1.6)
	elif ev is InputEventPanGesture: zoom_at(ev.position, ev.delta.y * 0.02)
	# Mouse motion copied from touches is ignored while a finger is down.
	elif ev is InputEventMouseMotion and touches.is_empty():
		if ev.button_mask & MOUSE_BUTTON_MASK_RIGHT: yaw -= ev.relative.x * 0.006
		elif ev.button_mask & MOUSE_BUTTON_MASK_LEFT: _drag(ev.position, ev.relative)

## One finger (or the left mouse button): moves the ground with the finger where this scale can be
## travelled; elsewhere it turns the view.
func _drag(pos: Vector2, rel: Vector2) -> void:
	if walking(L):
		walk(rel)
		return
	if L >= SPACE_L:
		yaw -= rel.x * 0.006
		tilt = clampf(tilt + rel.y * 0.004, -1.25, 0.35)
		return
	var fr := pan_frame(L)
	if fr == "" and L >= GLOBE_L:
		_globe_drag(pos, rel)
		return
	if fr == "":
		yaw -= rel.x * 0.006
		return
	var h0 = _hit(pos - rel, fr); var h1 = _hit(pos, fr)
	if h0 == null or h1 == null: return
	move_focus(fr, (h0 as Vector3) - (h1 as Vector3), pow(10.0, L) / VIEW_UNITS)

## Walking: between L 0.6 and 1.8 the focus can leave the person and walk along the street, up
## to WALK_REACH either way (the road runs east-west through the anchor). Below WALK_LO it goes back
## to the person, whose hand the body scales are built round.
const WALK_LO := 0.6
const WALK_HOLD_L := WALK_LO + 0.05   # where a zoom in from a walk waits for the view to reach her
const WALK_HOLD_M := 0.1   # how close (m) the view must be back on her before zooming in past the street
const WALK_REACH := 250.0
const WALK_STEP := 5.0   # metres between the road-end checks
const HOLD_L := 3.0 + 1.0e-3   # the zoom holds here, just above the street, when it cannot go in
var _resume_L := INF            # the zoom asked for while a street was being built
var stroll_off := Vector3.ZERO   # metres the city slides under the focus person as she walks (street_level)
## Whether the city draws the real streets here itself (street_net.gd).
func city_streets() -> bool: return city != null and city.get("streets") != null and city.streets.get_meta("on", false)
var walk_lim := Vector2(INF, INF)   # west/east walk limits from the city's mapped street (INF: none)
const WALK_PACE := 2.0   # metres walked per metre of view a drag crosses
var walk_e := 0.0   # metres walked east of the person along the road; back to 0 off the street scales
var leg := 0.0                     # metres the person can walk along the pavement before stopping (street_net)
var road_dir := Vector2(1, 0)       # the way the person's road runs (east, south)
var _walk_dir := Vector2(1, 0)      # the way of the walk last added to the target
var walk_applied := 0.0   # the walk added to world_e_t last time, taken out before the anchor is checked
static func walking(l: float) -> bool: return l >= WALK_LO and l < 1.8

## How far (m) the road runs back (x, west) and on (y, east) along u from anchor a, up to WALK_REACH: it ends where the
## land does (water) or a park starts, the same test that keeps buildings off the ground there.
static func walk_ends(a: Vector2, u := Vector2(1, 0)) -> Vector2:
	var out := Vector2.ZERO
	for side in 2:
		var s := -1.0 if side == 0 else 1.0
		var d := 0.0
		while d < WALK_REACH:
			var p := a + u * s * (d + WALK_STEP)
			if Terrain.land(p) < 45.0 or Terrain.park(p) > -0.03: break
			d += WALK_STEP
		out[side] = minf(d, WALK_REACH)
	return out

## A drag at street scale walks along the road: sideways drags move with the finger, and up
## drags walk forward when the view looks along the street. A two-finger twist turns the view.
func walk(rel: Vector2) -> void:
	var a := view_yaw()
	var vp := get_viewport()
	var h := vp.get_visible_rect().size.y if vp else float(ProjectSettings.get_setting("display/window/size/viewport_height"))
	var px_m := pow(10.0, L) / h
	var step := Vector2(-cos(a) * rel.x - sin(a) * rel.y, -sin(a) * rel.x + cos(a) * rel.y)   # east, south
	walk_e += step.dot(road_dir) * px_m * WALK_PACE
	_clamp_targets()

## Which frame one-finger drags travel in at this L: "world" over the region, city and street,
## "micro" over the skin and through the cells, "" where a drag turns the view (the whole globe,
## and the body, which is reached from the person you zoomed in on).
static func pan_frame(l: float) -> String:
	if l >= 1.8 and l <= 4.6: return "world"
	if l <= -1.8: return "micro"
	return ""

## Where a screen point's ray meets the ground of a frame, in render units around the focus.
## World ground is the plane y = 0; the skin is the plane x = 0. Null past the horizon.
func _hit(p: Vector2, fr: String):
	var o := cam.project_ray_origin(p); var d := cam.project_ray_normal(p)
	var t: float
	if fr == "world":
		if d.y > -0.02: return null
		t = -o.y / d.y
	else:
		if d.x > -0.02: return null
		t = -o.x / d.x
	if t <= 0.0 or t > CAM_DIST * 8.0: return null
	return o + d * t

## Moves the focus target by a render-space step (focus-relative units) at m_per_unit metres each.
func move_focus(fr: String, step: Vector3, m_per_unit: float) -> void:
	if fr == "world":
		# Local +X is south, +Z is west (planet_level.gd).
		world_n_t -= step.x * m_per_unit; world_e_t -= step.z * m_per_unit
	else:
		micro_y_t += step.y * m_per_unit; micro_z_t += step.z * m_per_unit
	_clamp_targets()

## Zooms by dl (negative = in) keeping the point under p where it is on screen.
func zoom_at(p: Vector2, dl: float) -> void:
	var l0 := L_target
	L_target = clampf(L_target + dl, L_MIN, L_MAX)
	dl = L_target - l0
	if L >= SPACE_L: return   # out in space the zoom is centred: there is no ground to keep under the finger
	var fr := pan_frame(L_target)
	if L >= GLOBE_L and (fr == "" or pan_frame(L) != fr):
		# Globe on screen (also when this step takes the zoom below it): turn the touched place
		# toward the focus by the share the zoom closes in.
		var g = globe_lat_lon(p)
		if g == null: return
		var f := 1.0 - pow(10.0, L_target - L)
		var gp := Terrain.ground_of((g as Vector2).x, (g as Vector2).y)
		if terrain_ready() and gp.length() < REGION_REACH * 0.9:
			# Inside the built field: steer the region focus there, so the target carries into the map.
			world_e_t = world_e + (gp.x - world_e) * f; world_n_t = world_n + (-gp.y - world_n) * f
			_clamp_targets()
			return
		var v := view_lat_lon()
		move_globe(v.x + ((g as Vector2).x - v.x) * f, v.y + wrapf((g as Vector2).y - v.y, -180.0, 180.0) * f)
		return
	if fr == "" or pan_frame(L) != fr: return
	if fr == "micro" and L <= -6.5 and L_target <= -6.5:
		# Among molecules the membrane under the fingers is what has to stay put (molecule_level).
		for lv in levels:
			if lv.visible and lv.has_method("membrane_zoom_delta"):
				var md = lv.membrane_zoom_delta(p, L_target)
				if md == null: return   # off the membrane (over empty space): zoom about the centre
				micro_y_t = micro_y + (md as Vector2).x; micro_z_t = micro_z + (md as Vector2).y
				_clamp_targets()
				return
	var h = _hit(p, fr)
	if h == null: return
	# The point under p is d metres from the focus as drawn now (current L and focus). For it to
	# stay under p once the zoom settles, the settled focus is focus_now + d * (1 - 10^(L_target - L)).
	# Measured from the current state, not the old target, so zooming again mid-ease stays exact.
	var d: Vector3 = (h as Vector3) * (pow(10.0, L) / VIEW_UNITS)
	var f := 1.0 - pow(10.0, L_target - L)
	if fr == "world":
		world_n_t = world_n - d.x * f; world_e_t = world_e - d.z * f
	else:
		micro_y_t = micro_y + d.y * f; micro_z_t = micro_z + d.z * f
	_clamp_targets()

## How far the world focus may go at this L. Above L 3.0: anywhere on the region's terrain map.
## Below it the focus closes in on the street anchor (900 m at L 3.0, 300 m at 2.4, on it at 1.8),
## because the street, person and body scales are built round that one block.
static func world_reach(l: float) -> float:
	if l > 3.0: return REGION_REACH
	var keys := [[1.8, 0.0], [2.4, 300.0], [3.0, 900.0]]
	if l <= keys[0][0]: return 0.0
	for i in range(1, keys.size()):
		if l <= keys[i][0]:
			var t: float = (l - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0])
			return lerpf(keys[i - 1][1], keys[i][1], t * t * (3.0 - 2.0 * t))
	return keys[-1][1]

## Scale factor that brings (a, b) within radius r. Plain floats: Vector2 is 32-bit and would
## round the 64-bit focus.
static func _clamp_k(a: float, b: float, r: float) -> float:
	var len := sqrt(a * a + b * b)
	return 1.0 if len <= r or len == 0.0 else r / len

func _clamp_targets() -> void:
	# The anchor is chosen from where the person stands, never from where the walk has got to;
	# otherwise a long walk would pick the next block's anchor and walk on from there.
	world_e_t -= walk_applied * _walk_dir.x; world_n_t += walk_applied * _walk_dir.y; walk_applied = 0.0
	# No street here: stay above the streets. (While a new field builds, the check waits for it.)
	# A street still being built holds the zoom just above it and carries on to the zoom asked for
	# once it lands (unless the player has zoomed elsewhere meanwhile).
	var resumed := _resume_L < INF and L_target == HOLD_L and not _build_pending() and terrain_ready()
	if resumed: L_target = _resume_L
	elif L_target != HOLD_L: _resume_L = INF   # the player zoomed elsewhere meanwhile
	if L_target <= 3.0 and terrain_ready() and not _settle_anchor():
		_resume_L = L_target if _settle_waiting() else INF
		L_target = HOLD_L
	elif resumed: _resume_L = INF
	var ae := anchor_g.x if L_target <= 3.0 else 0.0
	var an := -anchor_g.y if L_target <= 3.0 else 0.0
	var k := _clamp_k(world_e_t - ae, world_n_t - an, world_reach(L_target))
	world_e_t = ae + (world_e_t - ae) * k; world_n_t = an + (world_n_t - an) * k
	if walking(L_target):
		var ends := walk_ends(anchor_g, road_dir).min(walk_lim)   # a mapped street also ends where it ends or turns
		walk_e = clampf(walk_e, -ends.x, ends.y)
	else: walk_e = 0.0
	_walk_dir = road_dir
	world_e_t += walk_e * _walk_dir.x; world_n_t -= walk_e * _walk_dir.y; walk_applied = walk_e   # below L 1.8 the reach is 0: the person plus the walk
	var cells := L_target <= -2.9
	var oy := cell_oy if cells else 0.0
	var oz := cell_oz if cells else 0.0
	k = _clamp_k(micro_y_t - oy, micro_z_t - oz, CELL_REACH if cells else MICRO_REACH)
	micro_y_t = oy + (micro_y_t - oy) * k; micro_z_t = oz + (micro_z_t - oz) * k
	for lv in levels:
		if lv.has_method("clamp_micro"): lv.clamp_micro(L_target)

## Below L 3.0 the world reach closes in on the street anchor. If a fast zoom from far away gets
## there before the city has rebuilt round the focus, the city builds at once (city_level), so the
## focus is never pulled back to an anchor it has left.
## Returns false when there is no street near the focus (open water).
## A dive has come down to CITY_HOLD_L from above and the town under it is not there yet.
func _city_hold(was: float) -> bool:
	return L < CITY_HOLD_L and was >= CITY_HOLD_L - 1.0e-3 and shots.is_empty() and earth != null and city != null and terrain_ready() and city.arriving()

func _build_pending() -> bool:
	for lv in levels:
		if lv.has_method("pending") and lv.pending(): return true
	return false

func _settle_waiting() -> bool:
	for lv in levels:
		if lv.get("settle_waiting"): return true
	return false

func _settle_anchor() -> bool:
	var f := Vector2(world_e_t, -world_n_t)
	var reach := world_reach(L_target)
	# Already on the street: it stays. Coming down onto it, the city checks it first (its map
	# data may still be on the way).
	if anchor_ok and L < 3.05 and f.distance_to(anchor_g) <= reach + 1.0: return true
	var ok := true
	for lv in levels:
		if lv.has_method("settle_anchor"): ok = lv.settle_anchor(f, reach) and ok
	return ok

## Eases the focus toward its target and keeps it inside what this L has built.
## The point of the globe under screen position p, as (lat, lon) degrees, or null off the globe.
## Exact ray-sphere hit in 64-bit floats (the sphere is up to ~1e5 units across here).
func globe_lat_lon(p: Vector2) -> Variant:
	var s := 1.0e6 / (pow(10.0, L) / VIEW_UNITS)      # render units per planet unit (planet_level.unit_m)
	var r := 6.371 * s
	var o := cam.project_ray_origin(p); var d := cam.project_ray_normal(p)
	# The planet is drawn at (0, -r, 0) slid by the region offset (the level's world frame).
	var mpu := pow(10.0, L) / VIEW_UNITS
	var ox := float(o.x) - world_n / mpu; var oy := float(o.y) + r; var oz := float(o.z) - world_e / mpu
	var b := ox * d.x + oy * d.y + oz * d.z
	var c := ox * ox + oy * oy + oz * oz - r * r
	var disc := b * b - c
	if disc < 0.0: return null
	var t := -b - sqrt(disc)
	if t <= 0.0: return null
	var n := Vector3((ox + d.x * t) / r, (oy + d.y * t) / r, (oz + d.z * t) / r)
	var e := Terrain.to_earth_basis(focus_lat, focus_lon) * n
	return Vector2(rad_to_deg(asin(clampf(e.y, -1.0, 1.0))), rad_to_deg(atan2(-e.z, e.x)))

## The place at the centre of the view: the field's centre moved by the region offset.
func view_lat_lon() -> Vector2:
	return Terrain.lat_lon(Vector2(world_e, -world_n)) if terrain_ready() else Vector2(focus_lat, focus_lon)

## One finger on the globe: the place under the finger stays under it.
func _globe_drag(pos: Vector2, rel: Vector2) -> void:
	var a = globe_lat_lon(pos - rel); var b = globe_lat_lon(pos)
	if a == null or b == null: return
	var v := view_lat_lon()
	move_globe(v.x + (a as Vector2).x - (b as Vector2).x, v.y + wrapf((a as Vector2).y - (b as Vector2).y, -180.0, 180.0))

## Moves the focus to (la, lon) on the globe. The field rebuilds there (_pump_terrain).
func move_globe(la: float, lo: float) -> void:
	focus_lat = clampf(la, -80.0, 80.0); focus_lon = wrapf(lo, -180.0, 180.0)
	world_e = 0.0; world_n = 0.0; world_e_t = 0.0; world_n_t = 0.0

## A terrain field is being built (levels hold new builds so the swap is not held up).
func terrain_building() -> bool:
	return _ter_task >= 0

## Whether the terrain field is built round the focus.
func terrain_ready() -> bool:
	return Terrain.lat == focus_lat and Terrain.lon == focus_lon

## 0..1: how far the real ground has taken over from the painted one at zoom l.
func earth_covers(l: float) -> float:
	return earth.covers(l) if earth else 0.0

## Starts and collects terrain builds: round a new globe focus, or a whole number of blocks along
## once region travel nears the field's edge. A result the focus has since left is dropped.
func _pump_terrain() -> void:
	if _ter_task >= 0:
		if not WorkerThreadPool.is_task_completed(_ter_task): return
		# Swap only when no level is building from the old field: a level's build reads it. Until
		# then the finished result stays pending (the task stays open, so no new build starts).
		for lv in levels:
			if lv.has_method("busy") and lv.busy(): return
		WorkerThreadPool.wait_for_task_completion(_ter_task); _ter_task = -1
		var d := _ter_out; _ter_out = {}
		if d["kind"] == "globe" and d["lat"] == focus_lat and d["lon"] == focus_lon: _use_terrain(d)
		elif d["kind"] == "shift" and terrain_ready() and d["from"] == Vector2(Terrain.ox, Terrain.oy): _use_terrain(d)
		return
	var la := focus_lat; var lo := focus_lon; var o := Terrain.offset_of(la, lo)
	var req := {"kind": "globe"}
	if terrain_ready():
		var s := Vector2(world_e, -world_n)
		if L <= 3.05 or s.length() < RECENTRE_M: return
		var B := Terrain.BLOCK
		s = Vector2(roundf(s.x / B.x) * B.x, roundf(s.y / B.y) * B.y)
		var ll := Terrain.lat_lon(s); la = ll.x; lo = ll.y
		o = Vector2(Terrain.ox, Terrain.oy) + s
		req = {"kind": "shift", "shift": s, "from": Vector2(Terrain.ox, Terrain.oy)}
	# A re-centre keeps the projection anchor, so the coast stays put; a globe jump starts a new one.
	var an: Vector4 = Terrain.proj if req["kind"] == "shift" else Vector4(INF, 0.0, 0.0, 0.0)
	Terrain.load_images()
	_ter_task = WorkerThreadPool.add_task(func() -> void:
		var d := Terrain.build(la, lo, o.x, o.y, an); d.merge(req); _ter_out = d)

func _use_terrain(d: Dictionary) -> void:
	for lv in levels:
		if lv.has_method("before_terrain_swap"): lv.before_terrain_swap()
	Terrain.use(d)
	focus_lat = Terrain.lat; focus_lon = Terrain.lon
	var s: Vector2 = d.get("shift", Vector2.ZERO)
	print_verbose("terrain: field at %.4f, %.4f, shifted %s" % [Terrain.lat, Terrain.lon, s])
	world_e -= s.x; world_e_t -= s.x; world_n += s.y; world_n_t += s.y
	anchor_g -= s; terrain_shift = s
	for lv in levels:
		if lv.has_method("terrain_moved"): lv.terrain_moved()

## What is left of the way between the view and the person's street after coming down from view height a to b: none of it
## from ALIGN_LO down. Spread over the whole descent, the view never slides sideways all at once above the roofs.
static func align_left(a: float, b: float) -> float:
	if b >= a or b >= ALIGN_HI: return 1.0
	if b <= ALIGN_LO: return 0.0
	return (b - ALIGN_LO) / (minf(a, ALIGN_HI) - ALIGN_LO)
const ALIGN_HI := 3.3
const ALIGN_LO := 1.95
var _align_was := INF

func _update_focus(dt: float) -> void:
	_clamp_targets()
	if anchor_ok and L_target < 3.0:
		var left := align_left(_align_was, L)
		world_e_t = anchor_g.x + (world_e_t - anchor_g.x) * left; world_n_t = -anchor_g.y + (world_n_t + anchor_g.y) * left
	_align_was = L
	# Zooming in past the street returns to the person the body scales are built around; zooming
	# out of the skin returns to the spot on her hand the person view shows.
	if L_target < 1.8: world_e_t = anchor_g.x + walk_e; world_n_t = -anchor_g.y
	# Going on down to the street, the view lines up over it early, above the rooftops: closing in
	# later would carry the camera sideways through buildings.
	elif L_target < 2.3 and L > L_target + 0.02:
		var r := world_reach(L_target - 0.5); var dv := Vector2(world_e_t - anchor_g.x, world_n_t + anchor_g.y)
		var kk := _clamp_k(dv.x, dv.y, r)
		world_e_t = anchor_g.x + dv.x * kk; world_n_t = -anchor_g.y + dv.y * kk
	# Zooming in from a walk: hold at the street until the view is back on the person, so the body
	# scales open on her hand and not on an empty stretch of road.
	# Held until she is centred on both axes (a re-centred walk can leave a north offset too).
	# Held just above WALK_LO: the generated street (CityLevel's lower edge is WALK_LO, exclusive) stays drawn.
	if L_target < WALK_LO and Vector2(world_e - world_e_t, world_n - world_n_t).length() > WALK_HOLD_M: L = maxf(L, WALK_HOLD_L)
	if L_target > -1.8: micro_y_t = 0.0; micro_z_t = 0.0
	var k := 1.0 - exp(-dt * 7.0)
	world_e = lerpf(world_e, world_e_t, k); world_n = lerpf(world_n, world_n_t, k)
	micro_y = lerpf(micro_y, micro_y_t, k); micro_z = lerpf(micro_z, micro_z_t, k)
	if L > -2.9: cell_oy = micro_y; cell_oz = micro_z

static func _no_render(n: Node) -> void:
	if n is VisualInstance3D: n.layers = 0
	for c in n.get_children(): _no_render(c)

func _pinch_mid() -> Vector2:
	var k := touches.keys()
	return ((touches[k[0]] as Vector2) + (touches[k[1]] as Vector2)) * 0.5

func _pinch_angle() -> float:
	if touches.size() < 2: return 0.0
	var k := touches.keys()
	return ((touches[k[1]] as Vector2) - (touches[k[0]] as Vector2)).angle()

func _pinch_dist() -> float:
	if touches.size() < 2: return 0.0
	var k := touches.keys()
	return (touches[k[0]] as Vector2).distance_to(touches[k[1]])

## How far the view has come down into the street (1) from the plan above it or the close-up below it (0).
static func street_k(l: float) -> float: return smoothstep(2.4, 1.5, l) * smoothstep(-0.1, 0.7, l)

## How far the camera has turned to look down the street: slowly, from high up, and done before it comes down among the houses.
static func turn_k(l: float) -> float: return smoothstep(4.8, 2.5, l) * smoothstep(-0.1, 0.7, l)

## 1 while the camera keeps to the line of the street, where no house stands in the way and none has to be hidden.
func open_view() -> float: return smoothstep(0.6, 0.3, absf(wrapf(yaw, -PI, PI))) if not _look_for.is_empty() else 0.0

## The camera's whole turn: the user's own, plus the street's.
func view_yaw() -> float: return yaw * smoothstep(-0.5, 1.5, L) + street_yaw * turn_k(L)

## The turn that puts the camera behind a person who faces along u (east, south), a little out over the road (to_road),
## so the street runs away ahead.
static func street_turn(u: Vector2, to_road: Vector2) -> float:
	var g := -u * cos(STREET_OFF) + to_road * sin(STREET_OFF)
	return atan2(-g.x, g.y)   # local +X is south, +Z is west

## How far (m) the road beside the person runs clear along u: the view is worth more the longer it is.
func _sight_along(u: Vector2, n: Vector2) -> float:
	var d := 0.0
	while d < 160.0:
		var open := false
		for w in [3.0, 6.0, 9.0]: open = open or city.kerb_at(anchor_g + u * (d + 8.0) + n * w) < 0.0
		if not open: break
		d += 8.0
	return d

var _look_for := []   # the place street_yaw was worked out for
var _look_to := 0.0
const SHADOW_L := 3.75   # shadows show below this view height

## Where the sun stands for a street seen along u with its road toward to_road: over the road and ahead, so the pavement,
## the shop fronts and the people on them are sunlit and throw their shadows toward the viewer.
static func street_sun(u: Vector2, to_road: Vector2) -> Vector3:
	var g := (to_road * 0.8 + u * 0.6).normalized()
	return Vector3(g.y * cos(0.75), sin(0.75), -g.x * cos(0.75))

## Of the places the sun could stand, over the road and ahead and higher if need be, the nearest to street_sun from which
## it reaches most of the pavement ahead: a street in the houses' shade looks flat. lit(ground point offset, bearing, rise) -> bool.
static func street_sun_past(u: Vector2, to_road: Vector2, lit: Callable) -> Vector3:
	var best := street_sun(u, to_road); var top := -1.0
	for up in [0.75, 0.88, 1.02]:
		for a in [0.93, 0.7, 1.16, 0.45, 1.4, 0.22, 1.7, 1.95]:   # radians from straight ahead toward the road
			var g := u * cos(a) + to_road * sin(a); var n := 0
			for s in 9: n += int(lit.call(u * (s * 7.0 - 4.0), g, tan(up)))
			var score: float = n / 9.0 - 0.10 * absf(a - 0.93) - 0.5 * (up - 0.75)
			if score > top: top = score; best = Vector3(g.y * cos(up), sin(up), -g.x * cos(up))
	return best

## The sun at view height l: the globe's own (SUN) from space, the street's by the time shadows show (L 3).
static func sun_at(l: float, street: Vector3) -> Vector3:
	# Close up on the skin it is a studio lamp from the upper left again: a street's sun can lie flat along the hand.
	var k := smoothstep(5.2, 3.3, l) * smoothstep(-1.4, -0.8, l) if street != Vector3.ZERO else 0.0
	return SUN.normalized().slerp(street.normalized(), k) if k > 0.0 else SUN.normalized()

var _sun_to := Vector3.ZERO   # street_sun of the place below, once its streets are known

func _look_down_street(dt: float) -> void:
	if city == null or not city.has_method("kerb_at") or not city_streets(): return
	var at := [anchor_g, road_dir, city.builds]
	if at != _look_for:
		_look_for = at
		var n := Vector2(-road_dir.y, road_dir.x)
		if n.y < 0.0: n = -n
		if not Terrain.at_home(anchor_g) and city.kerb_at(anchor_g - n * 3.0) < city.kerb_at(anchor_g + n * 3.0): n = -n
		var u := road_dir if road_dir.y <= 0.0 else -road_dir   # looking away from the south, as the plan view does
		if _sight_along(-u, n) > _sight_along(u, n) + 40.0: u = -u
		_look_to = street_turn(u, n)
		if L > 3.0 or _sun_to == Vector3.ZERO: _sun_to = street_sun_past(u, n, func(o: Vector2, g: Vector2, rise: float) -> bool: return city.sunlit(city.roofs, city.roofs_at, anchor_g + o, g, rise))   # chosen from above: no shadow swings round in the street
	street_yaw = _look_to if turn_k(L) < 0.01 else lerp_angle(street_yaw, _look_to, 1.0 - exp(-dt * 2.0))

## Camera pitch above the horizon for a given L (degrees).
func pitch_for(l: float) -> float:
	# Down to eye level along the street: buildings on the camera's side sink away (building.gdshader near_cut).
	var keys := [[-3.2, 50.0], [-1.9, 40.0], [-0.8, 0.0], [0.2, 5.0], [0.6, 6.0], [1.1, 9.0], [1.6, 22.0], [2.4, 36.0], [3.4, 42.0], [5.0, 64.0], [6.6, 78.0], [9.4, 78.0], [11.0, 58.0], [19.6, 58.0], [21.0, 48.0]]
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
		while demo_act < demo_acts.size() and demo_t >= demo_acts[demo_act][0]:
			var act: String = demo_acts[demo_act][1]
			if act == "outbreak": start_outbreak()
			elif act == "masks": set_masks(true)
			elif act == "vaccine": set_vaccine(true)
			if hud: hud.flash(act)
			demo_act += 1
		var was := L
		L_target = demo_l(demo_t); L = L_target
		if _city_hold(was): L = maxf(L, minf(was, CITY_HOLD_L)); demo_t -= dt   # the plan waits with the view
		if demo_acts.is_empty():   # a dive comes down onto the person, and holds for the street, as a player's zoom does
			if L > HOLD_L or L < was: L_target = minf(L, demo_l(demo_t + 1.0))   # a player's target runs ahead of the view
			_update_focus(dt)
			if _resume_L < INF and L < HOLD_L: L = maxf(L, minf(was, HOLD_L)); demo_t -= dt
		if demo_t > demo_keys[-1][0]:
			_report_frames()
			get_tree().quit()   # ignored on iOS, so the report cannot wait for _exit_tree
	else:
		var l0 := L
		L = lerpf(L, L_target, 1.0 - exp(-dt * 7.0))
		_pump_terrain()
		if _city_hold(l0): L = maxf(L, minf(l0, CITY_HOLD_L))
		if not terrain_ready(): L = maxf(L, GLOBE_HOLD_L)   # wait above the city for the new field
		# The focus (and the hold at the street) settles before the camera and the render scale are
		# worked out from L, so no frame is drawn below the hold.
		_update_focus(dt)
	if demo and first_frame_ms == 0: first_frame_ms = Time.get_ticks_msec()
	if demo or bench: frame_ms.append(dt * 1000.0)   # samples only when they are printed
	if bench and frame_ms.size() > 330: demo = true; get_tree().quit()
	if demo or bench: frame_l.append(L)
	var view_m := pow(10.0, L)
	var m_per_unit := view_m / VIEW_UNITS
	# Free orbit at large scales; locks onto the skin normal (+X) as we close in.
	var free := smoothstep(-0.5, 1.5, L)
	# Wrap only while the orbit is fully free (same view), so zooming in turns the short way home without a jump.
	if free >= 1.0: yaw = wrapf(yaw, -PI, PI)
	_look_down_street(dt)
	var a := view_yaw()
	if free < 0.001: yaw = 0.0
	if L < SPACE_L - 0.2: tilt = lerpf(tilt, 0.0, 1.0 - exp(-dt * 3.0))
	var p := clampf(deg_to_rad(pitch_for(L)) + tilt * smoothstep(SPACE_L - 0.2, SPACE_L, L), -1.45, 1.45)
	var dir := Vector3(cos(p) * cos(a), sin(p), cos(p) * sin(a))
	cam.position = dir * CAM_DIST
	var up := Vector3.UP if p < 1.5 else Vector3(-cos(a), 0, -sin(a))
	cam.look_at(Vector3.ZERO, up)
	cam.v_offset = 0.17 * VIEW_UNITS * street_k(L)   # the person in the lower third, the street and sky above
	env.ambient_light_energy = lerpf(0.75, 1.25, smoothstep(3.2, 2.4, L) * smoothstep(-0.6, 0.4, L))   # down in a street, walls and paving light the shade
	# At a hand the camera is a close-up lens: the street behind goes soft.
	var soft := smoothstep(0.05, -0.55, L)
	lens.dof_blur_far_enabled = soft > 0.0 and L > -1.45   # below, the skin sheet leaves no depth to go by
	if lens.dof_blur_far_enabled:
		lens.dof_blur_far_distance = CAM_DIST + 0.25 / m_per_unit; lens.dof_blur_far_transition = 1.4 / m_per_unit; lens.dof_blur_amount = 0.11 * soft
	sky_mat.set_shader_parameter("day", smoothstep(5.3, 4.3, L))
	sky_mat.set_shader_parameter("micro", smoothstep(-3.6, -3.9, L))
	var mh := micro_haze(L).srgb_to_linear(); sky_mat.set_shader_parameter("haze", Vector3(mh.r, mh.g, mh.b))
	sky_mat.set_shader_parameter("deep", smoothstep(18.8, 20.2, L))
	var sd := sun_at(L, _sun_to); var low := smoothstep(4.6, 3.3, L) * smoothstep(-1.45, -0.85, L)
	sun.look_at_from_position(sd * 10.0, Vector3.ZERO); sky_mat.set_shader_parameter("sun_dir", sd)
	# A clear day in the street: strong sun against cooler shade, exposed for the sunlit side.
	sun.light_energy = lerpf(1.55, 3.1, low); sun.light_color = Color(1.0, 0.88, 0.72).lerp(Color(1.0, 0.92, 0.80), low)
	env.ambient_light_sky_contribution = lerpf(0.35, 0.5, low); env.tonemap_exposure = lerpf(0.85, 0.75, low)
	env.ambient_light_energy *= lerpf(1.0, 0.82, low)
	sun.shadow_enabled = L < SHADOW_L and L > -1.5; sun.shadow_opacity = smoothstep(SHADOW_L, SHADOW_L - 0.35, L)   # they fade in from high up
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
	outbreak_local = outbreak_at(anchor_g)
	if L < -3.3:
		env.fog_enabled = true; env.fog_density = lerpf(0.03, 0.045, smoothstep(-6.0, -7.0, L)) * smoothstep(-3.3, -3.8, L)
		env.fog_light_color = micro_haze(L); env.fog_sun_scatter = 0.0; env.fog_aerial_perspective = 0.0
	else:
		env.fog_light_color = Color(0.62, 0.72, 0.84); env.fog_sun_scatter = 0.3; env.fog_aerial_perspective = 0.6
	for lv in levels:
		if lv.has_method("poll"): lv.poll()
	for lv in levels:
		lv.apply(L, view_m, m_per_unit, px_m)
		if not lv.visible: continue   # far from its band a level's offset in render units overflows a float
		# Travel: the level slides under the fixed camera by the focus offset, in render units.
		if lv.frame == "world": lv.position = (Vector3(world_n, 0.0, world_e) + lv.anchor_m) / m_per_unit
		elif lv.frame == "cell": lv.position = -Vector3(0.0, micro_y - cell_oy, micro_z - cell_oz) / m_per_unit
	if hud: hud.update(L, view_m)

## What distance fades into inside the body: deep red among cells, lit mauve fluid among molecules, near black among atoms.
static func micro_haze(l: float) -> Color:
	return Color(0.24, 0.09, 0.11).lerp(Color(0.33, 0.25, 0.33), smoothstep(-5.6, -7.0, l)).lerp(Color(0.05, 0.06, 0.12), smoothstep(-8.2, -9.2, l))

func demo_l(t: float) -> float:
	for i in range(1, demo_keys.size()):
		if t <= demo_keys[i][0]:
			var u: float = (t - demo_keys[i - 1][0]) / (demo_keys[i][0] - demo_keys[i - 1][0])
			# Mostly linear in L with soft ends, so the zoom never stops dead between keys.
			u = lerpf(u, u * u * (3.0 - 2.0 * u), 0.5)
			return lerpf(demo_keys[i - 1][1], demo_keys[i][1], u)
	return demo_keys[-1][1]

## How far the outbreak has reached at ground point g of the current field (0 outside the front).
## The same front the ground and building shaders draw (ground.gdshaderinc).
func outbreak_at(g: Vector2) -> float:
	if outbreak <= 0.0: return 0.0
	# The great circle from this point (the ground and roof shaders use the flat distance to
	# far_ground_of, exact at the field's centre and within ~0.5 % of the front elsewhere).
	var ll := Terrain.lat_lon(g)
	var d := Terrain.arc_m(ll.x, ll.y, ob_lat, ob_lon)
	return outbreak * (1.0 - smoothstep(0.0, 1.0, d / front_m(outbreak)))

## How far the outbreak's front is from where it started, in metres. One front for every view:
## the globe, the ground and roofs, and the street (ground.gdshaderinc, building.gdshader and
## planet.gdshader repeat this formula).
static func front_m(o: float) -> float:
	return 300.0 + 200000.0 * o + 7.0e6 * o * o

## The outbreak's start in the planet's local frame (the focus is +Y).
func outbreak_dir() -> Vector3:
	return Terrain.to_earth_basis(focus_lat, focus_lon).transposed() * Terrain.earth_dir(ob_lat, ob_lon)

## Reproduction number right now: masks and distance cut contacts, the vaccine cuts infections.
func r_now() -> float:
	return R0 * (1.0 - 0.45 * mask_k) * (1.0 - 0.62 * vax_k)

func set_vaccine(on: bool) -> void: vaccine = on
func set_masks(on: bool) -> void: masks = on

## The first user action: the outbreak starts at the focus and spreads from there at every level.
func start_outbreak() -> void:
	if not outbreak_on:
		var ll := Terrain.lat_lon(Vector2(world_e, -world_n)) if terrain_ready() else Vector2(focus_lat, focus_lon)
		ob_lat = ll.x; ob_lon = ll.y
	outbreak_on = true
	outbreak = maxf(outbreak, 0.001)

func _exit_tree() -> void:
	if _ter_task >= 0: WorkerThreadPool.wait_for_task_completion(_ter_task)
	_report_frames()

## Prints the frame times once and saves them to user://frames.txt (readable from a phone).
func _report_frames() -> void:
	if demo and not reported and frame_ms.size() > 30:
		reported = true
		var s := frame_ms.slice(10); s.sort()
		var slow := {}
		for i in range(10, frame_ms.size()):
			if frame_ms[i] > 20.0:
				var k := floori(frame_l[i] * 2.0) / 2.0
				slow[k] = slow.get(k, 0) + 1
		var vram := RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_VIDEO_MEM_USED) / 1048576.0
		var out := "SLOW by L: %s\nFRAMES n=%d median=%.2fms p95=%.2fms max=%.2fms\nFIRST_FRAME_MS %d VIDEO_MEM_MB %.0f" % [slow, s.size(), s[s.size() / 2], s[int(s.size() * 0.95)], s[-1], first_frame_ms, vram]
		print(out)
		var f := FileAccess.open("user://frames.txt", FileAccess.WRITE)
		if f: f.store_string(out + "\n")
