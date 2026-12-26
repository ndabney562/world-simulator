extends ZoomLevel
## Earth, with the focus (Terrain.lat, lon: Bay Ridge, Brooklyn at the start) at the origin and
## local up = +Y. Travel round the globe moves the focus; the globe turns under the camera.
const R := 6.371
var mat: ShaderMaterial
var atmo: ShaderMaterial
var t := 0.0
var spin := 0.0     # sun angle about the Earth axis: day and night sweep across while we look at the globe
var axis := Vector3.UP

func _ready() -> void:
	unit_m = 1.0e6; lo = 3.9; hi = 9.8; fade = 0.3; frame = "world"   # space_level draws Earth beyond
	var mesh := SphereMesh.new(); mesh.radius = R; mesh.height = R * 2.0
	mesh.radial_segments = 256; mesh.rings = 128
	mat = ShaderMaterial.new(); mat.shader = load("res://shaders/planet.gdshader")
	mat.set_shader_parameter("day_tex", load("res://assets/earth/earth-day.jpg"))
	mat.set_shader_parameter("night_tex", load("res://assets/earth/earth-night.jpg"))
	mat.set_shader_parameter("cloud_tex", load("res://assets/earth/earth-clouds.jpg"))
	mat.set_shader_parameter("sun_dir", rig.SUN)
	mat.set_shader_parameter("g_mask", Terrain.mask()); mat.set_shader_parameter("g_tint", Terrain.tint()); mat.set_shader_parameter("g_origin", Terrain.ORIGIN)
	mat.set_shader_parameter("radius", R); mat.set_shader_parameter("unit_m", unit_m)
	mat.render_priority = -2   # under the city's ground plate (-1) while they cross-fade
	_set_frame()
	var mi := MeshInstance3D.new(); mi.mesh = mesh; mi.material_override = mat
	mi.position = Vector3(0, -R, 0); mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mi.extra_cull_margin = 16000.0
	add_child(mi)
	var am := SphereMesh.new(); am.radius = R * 1.025; am.height = R * 2.05
	am.radial_segments = 96; am.rings = 48
	atmo = ShaderMaterial.new(); atmo.shader = load("res://shaders/atmo.gdshader")
	atmo.set_shader_parameter("sun_dir", rig.SUN); atmo.set_shader_parameter("radius", R)
	atmo.render_priority = -2
	var ai := MeshInstance3D.new(); ai.mesh = am; ai.material_override = atmo
	ai.position = Vector3(0, -R, 0); ai.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(ai)

func _set_frame() -> void:
	var te := Terrain.to_earth_basis(rig.focus_lat, rig.focus_lon)
	mat.set_shader_parameter("to_earth", te)
	axis = (te.transposed() * Vector3.UP).normalized()   # Earth's north pole in the local frame
	# The local terrain patch is drawn only while the field is built round this very focus.
	mat.set_shader_parameter("g_ready", 1.0 if rig.terrain_ready() else 0.0)

func terrain_moved() -> void:
	mat.set_shader_parameter("g_grid", Terrain.grid_off_mod()); mat.set_shader_parameter("g_road", Terrain.road_off())

func update(l: float, view_m: float, px_m: float, a: float) -> void:
	_set_frame()
	t += get_process_delta_time()
	mat.set_shader_parameter("view_m", view_m); mat.set_shader_parameter("px_m", px_m)
	var dt := get_process_delta_time()
	mat.set_shader_parameter("cloud_shift", t * 0.0011)
	# Day and night sweep while the whole globe is in view; back to the city's own sun before we land.
	if l > 6.3 and l < 8.3: spin = wrapf(spin + dt * 0.07, -PI, PI)
	else: spin = lerpf(spin, 0.0, 1.0 - exp(-dt * 1.5))   # out in space the sunlight comes from the Sun drawn there
	var sd: Vector3 = rig.SUN.rotated(axis, spin)
	mat.set_shader_parameter("sun_dir", sd); atmo.set_shader_parameter("sun_dir", sd)
	var pr: float = maxf(rig.vax_k, rig.mask_k * 0.6)
	mat.set_shader_parameter("protect", pr); mat.set_shader_parameter("g_protect", pr)
	mat.set_shader_parameter("alpha", a)
	mat.set_shader_parameter("outbreak", rig.outbreak); mat.set_shader_parameter("g_outbreak", rig.outbreak)
	mat.set_shader_parameter("ob_dir", rig.outbreak_dir()); mat.set_shader_parameter("g_ob", Terrain.far_ground_of(rig.ob_lat, rig.ob_lon))
	get_child(0).position.y = -R - 40.0 / unit_m * smoothstep(4.9, 4.5, l)
	atmo.set_shader_parameter("alpha", smoothstep(5.0, 6.0, l))
	# Under the real ground the globe sinks out of its way, then stops being drawn.
	var rc: float = rig.earth_covers(l)
	if l < 5.0 and rc > 0.0: get_child(0).position.y -= 0.012 * rc
	mat.set_shader_parameter("over", 1.0 if rc > 0.0 and l >= 5.0 else 0.0)
	if l >= 5.0: mat.set_shader_parameter("alpha", a * (1.0 - rc))
	get_child(0).visible = rc < 1.0
