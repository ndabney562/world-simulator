shader_type spatial;
// A gluon flux tube between a quark and the junction: a flickering glowing string.
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, fog_disabled, shadows_disabled;
uniform vec4 col : source_color = vec4(1.0, 0.85, 0.5, 1.0);
uniform float fade = 1.0;
uniform float phase = 0.0;
void fragment() {
	float n = 0.5 + 0.5 * sin(UV.y * 34.0 - TIME * 9.0 + phase + 2.0 * sin(UV.y * 7.0 + TIME * 3.1 + phase));
	float f = abs(dot(normalize(NORMAL), vec3(0.0, 0.0, 1.0)));
	ALBEDO = col.rgb * (0.25 + 0.75 * n) * f * fade;
	ALPHA = 1.0;
}
