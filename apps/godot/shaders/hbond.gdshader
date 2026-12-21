shader_type spatial;
// Hydrogen bonds as yellow dashes (one MultiMesh of unit cylinders, y along the bond).
// INSTANCE_CUSTOM.x: bond length (nm), .y: strength 0..1 (it flickers as the atoms jiggle).
render_mode unshaded, cull_disabled;
uniform float fade = 1.0;
varying float v_len;
varying float v_on;
void vertex() { v_len = INSTANCE_CUSTOM.x; v_on = INSTANCE_CUSTOM.y; }
void fragment() {
	float dash = step(0.5, fract(UV.y * v_len / 0.05));
	float d = fract(sin(dot(FRAGCOORD.xy, vec2(12.9898, 78.233))) * 43758.5453);
	if (dash < 0.5 || d > v_on * fade) discard;
	ALBEDO = vec3(1.0, 0.85, 0.25);
}
