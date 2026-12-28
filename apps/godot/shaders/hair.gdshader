shader_type spatial;
render_mode cull_disabled, alpha_to_coverage;
#include "res://shaders/strands.gdshaderinc"
// The loose locks over a person's painted hair: cards cut out by the picture's alpha. Their normals point out
// from the head (scripts/pack_godot_round.gd), whichever side of a card is seen, so they are lit as the hair under them.
uniform sampler2D albedo : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform vec3 tint = vec3(1.0);   // brings the locks to the colour of the hair painted on this head
uniform float shine = 0.4;
uniform float fade = 1.0;
varying float strand; varying float coarse;
float lum(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
void fragment() {
	vec4 c = texture(albedo, UV);
	if (fade < 1.0 && fract(52.9829189 * fract(dot(floor(FRAGCOORD.xy), vec2(0.06711056, 0.00583715)))) >= fade) discard;
	strand = clamp(lum(c.rgb) / max(lum(textureLod(albedo, UV, 4.0).rgb), 0.002), 0.2, 3.0);
	ALBEDO = hair_base(c.rgb * tint, strand);
	if (!FRONT_FACING) NORMAL = -NORMAL;
	coarse = hair_rough(UV, strand); ROUGHNESS = mix(0.55, 0.95, coarse); SPECULAR = 0.10;
	EMISSION = hair_sky(NORMAL, VIEW, normalize((VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz), strand, coarse, ALBEDO) * shine * 1.6;
	// A lock seen from its edge is thinner than a pixel and breaks up into dots: it goes before that.
	float side = abs(dot(normalize(cross(dFdx(VERTEX), dFdy(VERTEX))), VIEW));
	ALPHA = c.a * smoothstep(0.05, 0.22, side); ALPHA_SCISSOR_THRESHOLD = 0.42; ALPHA_ANTIALIASING_EDGE = 0.55; ALPHA_TEXTURE_COORDINATE = UV * vec2(textureSize(albedo, 0));
}
void light() {
	vec3 lit = ATTENUATION * LIGHT_COLOR;
	DIFFUSE_LIGHT += clamp(dot(NORMAL, LIGHT), 0.0, 1.0) * lit / PI;
	SPECULAR_LIGHT += hair_glint(NORMAL, LIGHT, VIEW, normalize((VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz), strand, coarse, ALBEDO) * lit * shine * 1.5;
}
