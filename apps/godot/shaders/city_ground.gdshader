shader_type spatial;
#include "ground.gdshaderinc"
uniform float unit_m = 10.0;
uniform float px_m = 10.0;
uniform float alpha = 1.0;
varying vec3 lpos;
void vertex() { lpos = VERTEX; }
void fragment() {
	vec2 pm = vec2(-lpos.z, lpos.x) * unit_m;
	// Footprint grows with distance from the focus (perspective), keeps the grid from shimmering.
	float fw = max(px_m, length(fwidth(pm)) * 0.7);
	vec4 g = g_ground(pm, fw);
	ALBEDO = g.rgb * 1.5;
	ROUGHNESS = mix(0.92, 0.12, g.a);
	SPECULAR = mix(0.3, 0.6, g.a);
	ALPHA = alpha;
}
