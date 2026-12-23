shader_type spatial;
render_mode cull_disabled;
// People on the pavements: recorded walking and standing (Microsoft Rocketbox, MIT), several of each, as the
// matrices of the figure's bones in every frame (scripts/pack_godot_motion.gd). CUSTOM0: a vertex's bones, CUSTOM1: weights.
// INSTANCE_CUSTOM: x phase, y speed / 2 m/s (0: standing), z random, w metres to the far end of the walk / 100.
// A walker goes up the pavement, turns on a half circle and comes back WALK_R * 2 m to the side (its +X).
uniform sampler2D anim : filter_nearest, repeat_disable;
uniform vec3 walks[4];          // first row, frames, metres one cycle covers
uniform vec3 stands[7];         // the last one is a cough; z 1: they hold a phone
uniform bool fine = true;       // near: four bones a vertex and the pose between two frames
uniform float head_y = 1.55;    // height of the head bone in the T-pose
uniform float masks = 0.0;
uniform float vaxed = 0.0;
uniform sampler2D body : source_color, filter_linear_mipmap_anisotropic;
uniform float dress = 0.0;      // 1: clothes, dyed differently on each person
uniform float cut = 0.0;        // 1: hair and lash cards, cut by their alpha
uniform float grow = 1.0;
uniform float outbreak = 0.0;   // share infected here
uniform float protect = 0.0;
uniform sampler2D parts : filter_linear_mipmap;   // r skin, g trousers, b top (scripts/build_godot_crowd_masks.py)
uniform float mean_top = 0.3;    // each garment's mean brightness in its photograph
uniform float mean_low = 0.1;
uniform vec3 eye = vec3(0.0);     // the camera, and how far it is from the person in view: anyone much nearer it than they are fades
uniform float eye_d = 0.0;
varying float near_fade;
const float WALK_R = 0.35;
varying float sick; varying float shade; varying vec3 dye; varying vec3 rest;
varying float phone;   // 0 the figure, 1 the phone's case, 2 its screen (UV.x 10, 11)
mat4 bone(int b, int r) {
	vec4 x = texelFetch(anim, ivec2(b * 3, r), 0), y = texelFetch(anim, ivec2(b * 3 + 1, r), 0), z = texelFetch(anim, ivec2(b * 3 + 2, r), 0);
	return transpose(mat4(x, y, z, vec4(0.0, 0.0, 0.0, 1.0)));
}
void vertex() {
	float len = INSTANCE_CUSTOM.w * 100.0; float v = INSTANCE_CUSTOM.y * 2.0; float rnd = INSTANCE_CUSTOM.z;
	bool walk = v > 0.01;
	sick = step(fract(rnd * 13.7), outbreak * 0.8) * step(0.0005, outbreak);
	float tall = 0.94 + 0.12 * fract(rnd * 7.3);
	vec3 clip; float f; vec2 at = vec2(0.0); float face = 0.0;
	if (walk) {
		// The recorded walk made at nearest this pace (each is 30 frames a second), so nobody hurries or drags; a close second now and then.
		float miss = 9.0;
		for (int i = 0; i < 4; i++) { float m_ = abs(log(v * walks[i].y / (30.0 * walks[i].z * tall))) + 0.10 * fract(rnd * 5.7 + float(i) * 0.37); if (m_ < miss) { miss = m_; clip = walks[i]; } }
		float arc = PI * WALK_R; float all = 2.0 * (len + arc);
		float s = fract(INSTANCE_CUSTOM.x + TIME * v / all) * all;
		// The feet cover exactly the ground the body does: the cycle follows the distance walked.
		f = fract(s / (clip.z * tall) + rnd * 3.1) * clip.y;
		float back = step(len + arc, s); s -= back * (len + arc);
		float a = clamp((s - len) / WALK_R, 0.0, PI);
		at = vec2(WALK_R - WALK_R * cos(a), min(s, len) + WALK_R * sin(a));
		if (back > 0.5) at = vec2(2.0 * WALK_R - at.x, len - at.y);
		face = a + back * PI;
	} else {
		clip = stands[sick > 0.5 && fract(rnd * 3.3) < 0.6 ? 6 : int(fract(rnd * 5.7) * 6.0)];
		f = fract(INSTANCE_CUSTOM.x + TIME * 30.0 / clip.y) * clip.y;
	}
	phone = max(floor(UV.x + 0.5) - 9.0, 0.0);
	int r = int(clip.x) + int(f);   // every clip ends with a copy of its first row
	mat4 m = bone(int(CUSTOM0.x), r) * CUSTOM1.x + bone(int(CUSTOM0.y), r) * CUSTOM1.y;
	if (fine) {
		m += bone(int(CUSTOM0.z), r) * CUSTOM1.z + bone(int(CUSTOM0.w), r) * CUSTOM1.w;
		mat4 n = bone(int(CUSTOM0.x), r + 1) * CUSTOM1.x + bone(int(CUSTOM0.y), r + 1) * CUSTOM1.y + bone(int(CUSTOM0.z), r + 1) * CUSTOM1.z + bone(int(CUSTOM0.w), r + 1) * CUSTOM1.w;
		m = m * (1.0 - fract(f)) + n * fract(f);
	}
	rest = VERTEX;
	mat3 spin = mat3(vec3(cos(face), 0.0, -sin(face)), vec3(0.0, 1.0, 0.0), vec3(sin(face), 0.0, cos(face)));
	VERTEX = spin * (m * vec4(VERTEX, 1.0)).xyz * tall * grow + vec3(at.x, 0.0, at.y);
	if (phone > 0.5 && (walk || clip.z < 0.5)) VERTEX = vec3(at.x, 0.0, at.y);   // no phone in this hand: folded to a point
	near_fade = eye_d > 0.0 ? smoothstep(0.30, 0.50, distance((MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz, eye) / eye_d) : 1.0;
	NORMAL = normalize(spin * mat3(m) * NORMAL);
	dye = vec3(fract(rnd * 17.3), fract(rnd * 47.9), fract(rnd * 83.3));
	shade = fract(rnd * 31.1);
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
	if (near_fade < 0.99 && fract(52.9829189 * fract(dot(floor(FRAGCOORD.xy), vec2(0.06711056, 0.00583715)))) > near_fade) discard;
	if (!FRONT_FACING) NORMAL = -NORMAL;
	vec3 tone = skin_tone(dye.x); float hair = 0.0;
	if (dress > 0.5) {
		// Skin takes the person's tone; top and trousers each take a colour cloth really comes in, folds and weave kept.
		vec3 pt = texture(parts, UV).rgb; float l = dot(t.rgb, vec3(0.3, 0.59, 0.11));
		vec3 c = t.rgb;
		if (dye.y > 0.2) c = mix(c, top_dye(fract(dye.y * 7.7)) * min(l / mean_top, 2.2), pt.b);
		if (dye.z > 0.3) c = mix(c, low_dye(fract(dye.z * 5.3)) * min(l / mean_low, 2.2), pt.g);
		t.rgb = mix(c, t.rgb * tone, pt.r);
	} else {
		// Near: hair, told from skin as in head.gdshader, shows its strands and does not shine as a surface.
		if (fine) {
			float l = dot(t.rgb, vec3(0.3, 0.59, 0.11)); float wide = dot(textureLod(body, UV, cut > 0.5 ? 4.0 : 5.5).rgb, vec3(0.3, 0.59, 0.11));
			float cheek = dot(textureLod(body, vec2(0.33, 0.42), 4.0).rgb, vec3(0.3, 0.59, 0.11));
			hair = cut > 0.5 ? 1.0 : (1.0 - smoothstep(0.20, 0.42, wide / cheek)) * (1.0 - smoothstep(0.30, 0.62, l / cheek));
			t.rgb = mix(t.rgb, (t.rgb + vec3(0.020, 0.0125, 0.0080)) * mix(0.55, 1.55, clamp(l / max(wide, 0.002) * 0.5, 0.0, 1.0)), hair);   // hair_base in strands.gdshaderinc
		}
		t.rgb *= tone;
	}
	float mouth = smoothstep(0.075, 0.06, abs(rest.y - head_y - 0.05)) * step(0.02, rest.z) * (1.0 - dress) * (1.0 - cut);
	t.rgb = mix(t.rgb, vec3(0.55, 0.74, 0.88), mouth * masks);
	ALBEDO = t.rgb * mix(0.88, 1.06, shade);
	ROUGHNESS = mix(0.82, 0.95, hair); SPECULAR = mix(0.25, 0.06, hair);
	if (phone > 0.5) { ALBEDO = vec3(0.018, 0.019, 0.022); ROUGHNESS = 0.16; SPECULAR = 0.5; }
	// Who is ill (red), protected (blue) or vaccinated (green) shows as a thin edge of light, not a glow: they stay people.
	float rim = smoothstep(0.55, 1.0, 1.0 - clamp(dot(normalize(NORMAL), VIEW), 0.0, 1.0)) * (1.0 - cut);
	EMISSION = mix(vec3(1.0, 0.08, 0.03), vec3(0.15, 0.45, 1.0), protect) * sick * rim * 0.55 + vec3(0.15, 1.0, 0.45) * vaxed * (1.0 - sick) * rim * 0.4;
	if (phone > 0.5) EMISSION = vec3(0.30, 0.36, 0.44) * step(1.5, phone);
}
