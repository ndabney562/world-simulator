extends ZoomLevel
## The back of the hand, from a few centimetres to dead skin cells. Unit: 1 mm.
## The surface passes through the focus with normal +X (the hand's own normal there).
const HANDOVER := -3.28   # from here in, the cell scale's outer layer draws this same skin; never both at once
var mat: ShaderMaterial
var plane: MeshInstance3D
static var _grain: ImageTexture

## The table of random numbers the skin shaders draw their fine grain from (skin.gdshaderinc, tn and plates).
static func grain() -> ImageTexture:
	if _grain == null:
		var rng := RandomNumberGenerator.new(); rng.seed = 7
		var b := PackedByteArray(); b.resize(256 * 256 * 4)
		for i in 256 * 256: b.encode_u32(i * 4, rng.randi())
		_grain = ImageTexture.create_from_image(Image.create_from_data(256, 256, false, Image.FORMAT_RGBA8, b))
	return _grain

func _ready() -> void:
	unit_m = 1.0e-3; lo = -3.7; hi = -0.6; fade = 0.35
	var pm := PlaneMesh.new(); pm.size = Vector2(120, 120)
	mat = ShaderMaterial.new(); mat.shader = load("res://shaders/skin.gdshader"); mat.set_shader_parameter("grain", grain())
	var mi := MeshInstance3D.new(); mi.mesh = pm; mi.material_override = mat
	mi.rotation.z = -PI / 2.0   # plane normal +Y -> +X
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(mi); plane = mi

func update(l: float, view_m: float, px_m: float, a: float) -> void:
	plane.visible = l > HANDOVER
	mat.set_shader_parameter("px_mm", px_m * 1000.0)
	# The hand itself wears this skin first (street_level); the plane takes over once it fills the view.
	mat.set_shader_parameter("alpha", a * smoothstep(-1.2, -1.45, l)); mat.set_shader_parameter("tone", rig.skin_tone)
	# Travel over the skin: the pattern slides; the plane itself stays under the camera.
	# The plane is turned -90 degrees about Z, so its pattern x runs along world -Y.
	mat.set_shader_parameter("offset_mm", Vector2(-rig.micro_y, rig.micro_z) * 1000.0)
	mat.set_shader_parameter("radius_mm", 120.0)
	mat.set_shader_parameter("outbreak", rig.outbreak_local)
