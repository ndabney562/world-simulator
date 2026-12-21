extends ZoomLevel
## The back of the hand, from a few centimetres to dead skin cells. Unit: 1 mm.
## The surface passes through the focus with normal +X (the hand's own normal there).
var mat: ShaderMaterial

func _ready() -> void:
	unit_m = 1.0e-3; lo = -3.4; hi = -0.6; fade = 0.35
	var pm := PlaneMesh.new(); pm.size = Vector2(120, 120)
	mat = ShaderMaterial.new(); mat.shader = load("res://shaders/skin.gdshader")
	var mi := MeshInstance3D.new(); mi.mesh = pm; mi.material_override = mat
	mi.rotation.z = -PI / 2.0   # plane normal +Y -> +X
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(mi)

func update(l: float, view_m: float, px_m: float, a: float) -> void:
	mat.set_shader_parameter("px_mm", px_m * 1000.0)
	mat.set_shader_parameter("alpha", a)
	# Travel over the skin: the pattern slides; the plane itself stays under the camera.
	# The plane is turned -90 degrees about Z, so its pattern x runs along world -Y.
	mat.set_shader_parameter("offset_mm", Vector2(-rig.micro_y, rig.micro_z) * 1000.0)
	# A 3 cm disk blends into the hand at first, then fills the screen.
	mat.set_shader_parameter("radius_mm", lerpf(28.0, 120.0, smoothstep(-1.2, -1.8, l)))
	mat.set_shader_parameter("outbreak", rig.outbreak_local)
