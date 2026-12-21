shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_back;
// Overlay on infected people: a red rim that pulses.
uniform float strength = 0.0;
void fragment() {
	float f = pow(1.0 - abs(dot(normalize(NORMAL), normalize(VIEW))), 2.0);
	float pulse = 0.75 + 0.25 * sin(TIME * 3.0);
	ALBEDO = vec3(1.0, 0.12, 0.04) * (0.08 + f * 0.9) * strength * pulse;
}
