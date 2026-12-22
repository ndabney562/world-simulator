shader_type spatial;
render_mode cull_disabled;
// People on the pavements (one MultiMesh a person): recorded walking and standing (Microsoft Rocketbox,
// MIT), baked per vertex by scripts/build_godot_crowd.py. UV2.x is the vertex's column in anim.
// INSTANCE_CUSTOM: x phase, y speed / 2 m/s (0: standing), z random, w metres walked / 100.
uniform sampler2D anim : filter_nearest, repeat_disable;
uniform sampler2D body : source_color, filter_linear_mipmap_anisotropic;
uniform float dress = 0.0;      // 1: clothes, dyed differently on each person
uniform float cut = 0.0;        // 1: hair and lash cards, cut by their alpha
uniform float stride = 1.214;   // metres one walk cycle covers
uniform float grow = 1.0;
uniform float outbreak = 0.0;   // share infected here
uniform float protect = 0.0;
uniform sampler2D parts : filter_linear_mipmap;   // r skin, g trousers, b top (scripts/build_godot_crowd_masks.py)
uniform float mean_top = 0.3;    // each garment's mean brightness in its photograph
uniform float mean_low = 0.1;
const int F = 24;
varying float sick; varying float shade; varying vec3 dye;
vec3 row(int c, int r) { return texelFetch(anim, ivec2(c, r), 0).xyz; }
void vertex() {
	float len = INSTANCE_CUSTOM.w * 100.0; float v = INSTANCE_CUSTOM.y * 2.0;
	bool walk = v > 0.01;
	float u = walk ? fract(INSTANCE_CUSTOM.x + TIME * v / len) : 0.0;
	// The feet cover exactly the ground the body does: the cycle follows the distance walked.
	float f = (walk ? fract(u * len / stride) : fract(INSTANCE_CUSTOM.x + TIME / 12.0)) * float(F);
	int a = int(f) % F; int b = (a + 1) % F; int base = walk ? 0 : F;
	int c = int(UV2.x * float(textureSize(anim, 0).x));
	vec3 p = mix(row(c, base + a), row(c, base + b), fract(f));
	NORMAL = normalize(mix(row(c, 2 * F + base + a), row(c, 2 * F + base + b), fract(f)));
	float tall = 0.94 + 0.12 * fract(INSTANCE_CUSTOM.z * 7.3);
	float ends = walk ? smoothstep(0.0, 0.7, u * len) * smoothstep(0.0, 0.7, len - u * len) : 1.0;
	VERTEX = p * tall * ends * grow + vec3(0.0, 0.0, u * len);
	sick = step(fract(INSTANCE_CUSTOM.z * 13.7), outbreak * 0.8) * step(0.0005, outbreak);
	dye = vec3(fract(INSTANCE_CUSTOM.z * 17.3), fract(INSTANCE_CUSTOM.z * 47.9), fract(INSTANCE_CUSTOM.z * 83.3));
	shade = fract(INSTANCE_CUSTOM.z * 31.1);
}
vec3 skin_tone(float r) {
	return r < 0.4 ? vec3(1.0) : r < 0.6 ? vec3(0.80, 0.74, 0.68) : r < 0.8 ? vec3(0.52, 0.43, 0.37) : vec3(0.30, 0.235, 0.20);
}
vec3 top_dye(float r) {
	int k = int(r * 10.0);
	return k == 0 ? vec3(0.62, 0.61, 0.58) : k == 1 ? vec3(0.025, 0.026, 0.03) : k == 2 ? vec3(0.03, 0.05, 0.11) : k == 3 ? vec3(0.20, 0.21, 0.22) : k == 4 ? vec3(0.09, 0.10, 0.05)
		: k == 5 ? vec3(0.17, 0.025, 0.03) : k == 6 ? vec3(0.42, 0.34, 0.23) : k == 7 ? vec3(0.24, 0.36, 0.50) : k == 8 ? vec3(0.07, 0.075, 0.085) : vec3(0.36, 0.17, 0.06);
}
vec3 low_dye(float r) {
	int k = int(r * 6.0);
	return k == 0 ? vec3(0.022, 0.024, 0.03) : k == 1 ? vec3(0.045, 0.085, 0.16) : k == 2 ? vec3(0.025, 0.04, 0.085) : k == 3 ? vec3(0.27, 0.21, 0.13) : k == 4 ? vec3(0.10, 0.105, 0.11) : vec3(0.075, 0.075, 0.045);
}
void fragment() {
	vec4 t = texture(body, UV);
	if (cut > 0.5 && t.a < 0.5) discard;
	if (!FRONT_FACING) NORMAL = -NORMAL;
	vec3 tone = skin_tone(dye.x);
	if (dress > 0.5) {
		// Skin takes the person's tone; top and trousers each take a colour cloth really comes in, folds and weave kept.
		vec3 pt = texture(parts, UV).rgb; float l = dot(t.rgb, vec3(0.3, 0.59, 0.11));
		vec3 c = t.rgb;
		if (dye.y > 0.2) c = mix(c, top_dye(fract(dye.y * 7.7)) * min(l / mean_top, 2.2), pt.b);
		if (dye.z > 0.3) c = mix(c, low_dye(fract(dye.z * 5.3)) * min(l / mean_low, 2.2), pt.g);
		t.rgb = mix(c, t.rgb * tone, pt.r);
	} else t.rgb *= tone;
	ALBEDO = t.rgb * mix(0.88, 1.06, shade);
	ROUGHNESS = 0.82; SPECULAR = 0.25;
	float rim = pow(1.0 - clamp(dot(normalize(NORMAL), VIEW), 0.0, 1.0), 2.0);
	EMISSION = mix(vec3(1.0, 0.08, 0.03), vec3(0.15, 0.45, 1.0), protect) * sick * rim * 1.4;
}
