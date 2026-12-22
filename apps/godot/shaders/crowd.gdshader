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
void fragment() {
	vec4 t = texture(body, UV);
	if (cut > 0.5 && t.a < 0.5) discard;
	if (!FRONT_FACING) NORMAL = -NORMAL;
	if (dress > 0.5) {
		// Skin keeps its colour; cloth turns to another hue, some of it nearly grey, lighter or darker.
		float skin = smoothstep(1.12, 1.25, t.r / max(t.g, 0.001)) * smoothstep(2.6, 2.1, t.r / max(t.g, 0.001)) * smoothstep(1.05, 1.2, t.g / max(t.b, 0.001)) * smoothstep(0.12, 0.2, t.r);
		float a = dye.x * TAU; vec3 k = vec3(0.57735);
		vec3 h = t.rgb * cos(a) + cross(k, t.rgb) * sin(a) + k * dot(k, t.rgb) * (1.0 - cos(a));
		float l = dot(t.rgb, vec3(0.3, 0.59, 0.11));
		h = mix(vec3(l), max(h, vec3(0.0)), 0.25 + 0.6 * dye.y) * mix(0.45, 1.25, dye.z);
		t.rgb = mix(h, t.rgb, skin);
	}
	ALBEDO = t.rgb * mix(vec3(0.72, 0.76, 0.84), vec3(1.08, 1.02, 0.94), shade);
	ROUGHNESS = 0.82; SPECULAR = 0.25;
	float rim = pow(1.0 - clamp(dot(normalize(NORMAL), VIEW), 0.0, 1.0), 2.0);
	EMISSION = mix(vec3(1.0, 0.08, 0.03), vec3(0.15, 0.45, 1.0), protect) * sick * rim * 1.4;
}
