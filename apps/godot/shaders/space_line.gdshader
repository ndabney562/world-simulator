shader_type spatial;
// Orbit lines.
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, fog_disabled, shadows_disabled;
uniform vec4 col : source_color = vec4(0.5, 0.65, 1.0, 1.0);
uniform float fade = 1.0;
void fragment() {
	ALBEDO = col.rgb * col.a * fade;
	ALPHA = 1.0;
}
