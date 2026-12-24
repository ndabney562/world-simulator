shader_type spatial;
render_mode unshaded, depth_draw_never, shadows_disabled, blend_mix;
// The dark where a shoe meets the ground (street_level.gd _add_contact): deepest under the sole, gone at the quad's edge.
uniform float dark = 0.5;
void fragment() {
	float r = length(UV * 2.0 - 1.0);
	ALBEDO = vec3(0.015, 0.014, 0.016); ALPHA = dark * smoothstep(1.0, 0.25, r);
}
