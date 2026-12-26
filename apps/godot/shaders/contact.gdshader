shader_type spatial;
render_mode unshaded, depth_draw_never, shadows_disabled, blend_mix;
// The dark where a shoe meets the ground (street_level.gd _add_contact): deepest under the sole, gone at the quad's edge.
uniform float dark = 0.5;
uniform float wall = 0.0;   // 1: along the foot of a wall (facade.gd shade_mesh), deepest at the wall
uniform float core = 0.25;   // how far out from the middle it stays at its darkest
void fragment() {
	float r = length(UV * 2.0 - 1.0);
	ALBEDO = vec3(0.015, 0.014, 0.016); ALPHA = dark * mix((1.0 - smoothstep(core, 1.0, r)), pow(1.0 - UV.y, 2.5), wall);
}
