shader_type spatial;
render_mode cull_disabled;
// Street tree crowns: leaf cards cut out of the photographed leaf cluster. The cards' normals point out
// from the crown's centre; back faces keep that normal (Godot would flip it), so the whole crown shades
// as one soft mass, lit side bright and underside dark.
uniform sampler2D leaf_tex : source_color, filter_linear_mipmap_anisotropic;
uniform vec3 tint = vec3(0.62, 0.78, 0.55);
void fragment() {
	vec4 t = texture(leaf_tex, UV);
	if (!FRONT_FACING) NORMAL = -NORMAL;
	ALBEDO = t.rgb * tint;
	ALPHA = t.a;
	ALPHA_SCISSOR_THRESHOLD = 0.5;
	ROUGHNESS = 0.8;
	BACKLIGHT = vec3(0.15, 0.22, 0.06);   // sun through the leaves
}
