shader_type spatial;
render_mode cull_disabled;
// The loose locks over a person's painted hair: cards cut out by the picture's alpha. Their normals point out
// from the head (scripts/pack_godot_round.gd), whichever side of a card is seen, so they are lit as the hair under them.
uniform sampler2D albedo : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform vec3 tint = vec3(1.0);   // brings the locks to the colour of the hair painted on this head
uniform float fade = 1.0;
void fragment() {
	vec4 c = texture(albedo, UV);
	if (fade < 1.0 && fract(52.9829189 * fract(dot(floor(FRAGCOORD.xy), vec2(0.06711056, 0.00583715)))) >= fade) discard;
	ALBEDO = c.rgb * tint;
	if (!FRONT_FACING) NORMAL = -NORMAL;
	ROUGHNESS = 0.62; SPECULAR = 0.35;
	ALPHA = c.a; ALPHA_SCISSOR_THRESHOLD = 0.42;
}
