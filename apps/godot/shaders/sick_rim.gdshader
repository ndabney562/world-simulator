shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_back;
// Overlay on infected people: a red rim that pulses.
uniform float strength = 0.0;
uniform vec3 tint = vec3(1.0, 0.12, 0.04);
uniform float pulse_amt = 0.25;
void fragment() {
	float f = pow(clamp(1.0 - abs(dot(normalize(NORMAL), normalize(VIEW))), 0.0, 1.0), 2.0);
	float pulse = 1.0 - pulse_amt + pulse_amt * sin(TIME * 3.0);
	ALBEDO = tint * (0.08 + f * 0.9) * strength * pulse;
}
