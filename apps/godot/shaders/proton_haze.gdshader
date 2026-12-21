shader_type spatial;
// The proton's edge seen from inside: a faint glow, brighter toward the rim.
render_mode unshaded, blend_add, depth_draw_never, cull_front, fog_disabled, shadows_disabled;
uniform vec4 col : source_color = vec4(0.85, 0.3, 0.28, 1.0);
uniform float fade = 1.0;
void fragment() {
	float f = pow(1.0 - abs(dot(normalize(NORMAL), vec3(0.0, 0.0, 1.0))), 1.5);
	ALBEDO = col.rgb * (0.05 + 0.25 * f) * fade;
	ALPHA = 1.0;
}
