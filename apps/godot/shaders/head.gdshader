shader_type spatial;
#include "res://shaders/strands.gdshaderinc"
// A person's head from one photograph of face and hair. Skin has a soft sheen and lets the sun glow red through ears
// and nose. Hair (told from skin by how dark it is beside the cheek) does not shine as a surface: light runs along the
// strands the photograph shows, each at its own place, so a dark head of hair is not a polished helmet.
uniform sampler2D albedo : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D bumps : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
const vec2 CHEEK = vec2(0.33, 0.42);   // where every head's photograph shows the cheek
uniform float shine = 0.4;       // 0: a cap, or curls that send light every way
uniform float fade = 1.0;
uniform float lid = 0.0;         // how far the eyes are shut
uniform vec4 lids = vec4(-9.0);  // where the upper lids are in the photograph, and how big
uniform float lid_r = 0.01;
varying float hair; varying float strand; varying float coarse;
float lum(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
void fragment() {
	if (fade < 1.0 && fract(52.9829189 * fract(dot(floor(FRAGCOORD.xy), vec2(0.06711056, 0.00583715)))) >= fade) discard;
	vec3 c = texture(albedo, UV).rgb; float l = lum(c); float wide = lum(textureLod(albedo, UV, 5.5).rgb);
	float cheek = lum(textureLod(albedo, CHEEK, 4.0).rgb);
	hair = (1.0 - smoothstep(0.20, 0.42, wide / cheek)) * (1.0 - smoothstep(0.30, 0.62, l / cheek));
	strand = clamp(l / max(wide, 0.002), 0.2, 3.0);
	ALBEDO = mix(c, hair_base(c, strand), hair);
	// A lid drawn down over the eye is skin: the photograph has only its dark rim to stretch over it.
	if (lid > 0.0) ALBEDO = mix(ALBEDO, textureLod(albedo, CHEEK, 4.0).rgb * 0.82, 0.8 * lid * smoothstep(lid_r * 1.5, lid_r * 0.8, min(distance(UV, lids.xy), distance(UV, lids.zw))));
	NORMAL_MAP = texture(bumps, UV).rgb; NORMAL_MAP_DEPTH = mix(1.0, 1.4, hair);
	coarse = hair_rough(UV, strand); ROUGHNESS = mix(0.62, mix(0.55, 0.95, coarse), hair); SPECULAR = mix(0.30, 0.10, hair);
	EMISSION = hair_sky(NORMAL, VIEW, normalize((VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz), strand, coarse, ALBEDO) * hair * shine * 1.6;
	BACKLIGHT = vec3(0.12, 0.036, 0.018) * (1.0 - hair);
}
void light() {
	float nl = dot(NORMAL, LIGHT); vec3 lit = ATTENUATION * LIGHT_COLOR;
	// Light goes into skin and comes out a little further on, red furthest: the edge of a shadow on a face is soft and warm.
	vec3 wrap = vec3(0.34, 0.20, 0.15) * (1.0 - hair); vec3 soft = clamp((nl + wrap) / (1.0 + wrap), 0.0, 1.0); soft *= mix(vec3(1.0), soft, 0.25);
	DIFFUSE_LIGHT += (soft + BACKLIGHT * clamp(-nl, 0.0, 1.0)) * lit / PI;
	vec3 h = normalize(LIGHT + VIEW); float nh = max(dot(NORMAL, h), 0.0);
	float a = ROUGHNESS * ROUGHNESS; float k = nh * nh * (a * a - 1.0) + 1.0; float gloss = a * a / (PI * k * k) * 0.25 * 0.08 * 0.30 / max(0.1, dot(LIGHT, h) * dot(LIGHT, h));
	SPECULAR_LIGHT += gloss * clamp(nl, 0.0, 1.0) * lit * (1.0 - hair);
	SPECULAR_LIGHT += hair_glint(NORMAL, LIGHT, VIEW, normalize((VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz), strand, coarse, ALBEDO) * lit * hair * shine * 1.5;
}
