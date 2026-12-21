shader_type spatial;
#include "ground.gdshaderinc"
uniform float unit_m = 10.0;
uniform float px_m = 10.0;
uniform float alpha = 1.0;
// Up close, roads wear photographed asphalt and sidewalks concrete (ambientCG Asphalt031 and
// Concrete034, CC0), each divided by its linear mean so the painted tone stays.
uniform sampler2D t_asph : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D t_walk : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
const float M_ASPH = 0.195;
const float M_WALK = 0.482;
varying vec3 lpos;
void vertex() { lpos = VERTEX; }
void fragment() {
	vec2 pm = vec2(-lpos.z, lpos.x) * unit_m;
	// Footprint grows with distance from the focus (perspective), keeps the grid from shimmering.
	float fw = max(px_m, length(fwidth(pm)) * 0.7);
	vec2 surf;
	vec4 g = g_ground_m(pm, fw, surf);
	// Texels finer than a pixel just average out: skip them. Derivatives are taken outside the branch
	// (textureGrad), so the mip level stays right where the branch turns.
	float near = 1.0 - smoothstep(0.08, 0.6, fw);
	vec2 ua = pm / 2.5; vec2 uw = pm / 2.0;
	vec2 ax = dFdx(ua); vec2 ay = dFdy(ua); vec2 wx = dFdx(uw); vec2 wy = dFdy(uw);
	vec3 det = vec3(1.0);
	if (near > 0.0) {
		vec3 ta = clamp(textureGrad(t_asph, ua, ax, ay).rgb / M_ASPH, 0.0, 2.5);
		vec3 tw = clamp(textureGrad(t_walk, uw, wx, wy).rgb / M_WALK, 0.0, 2.5);
		det = mix(vec3(1.0), ta, surf.x * near);
		det = mix(det, tw, surf.y * near);
	}
	ALBEDO = g.rgb * 1.5 * det;
	ROUGHNESS = mix(0.92, 0.12, g.a);
	SPECULAR = mix(0.3, 0.6, g.a);
	ALPHA = alpha;
}
