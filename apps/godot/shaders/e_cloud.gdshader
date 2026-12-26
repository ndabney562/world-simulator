shader_type spatial;
// Electron clouds: the density of an atom's electrons, integrated along each view ray through a
// sphere round the atom. Slater orbitals: 1s, and the n = 2 (or n = 3) valence shell.
// INSTANCE_CUSTOM = (zeta of the inner shell /nm, electrons in it, valence zeta /nm, valence electrons).
// A negative electron count marks a neighbour atom: it is drawn with half the samples.
render_mode unshaded, cull_front, depth_draw_never, fog_disabled;   // fog would use the far back face
uniform float fade = 1.0;
uniform float r_nm = 0.35;    // sphere radius, nm (mesh radius 1)
uniform float ref_col = 160.0; // electrons/nm^2 that read as half bright (set from the view size)
varying vec4 v_z;
varying vec3 v_c;     // sphere centre, view space (MODEL_MATRIX leaves out the instance transform)
varying float v_rv;   // sphere radius, view units
float h3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float n3(vec3 p) {
	vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
		mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
void vertex() {
	v_z = INSTANCE_CUSTOM;
	v_c = (MODELVIEW_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
	v_rv = length(MODELVIEW_MATRIX[0].xyz);
}
void fragment() {
	vec3 c = v_c;
	float rv = v_rv;
	float upn = rv / r_nm;                       // view units per nm
	vec3 d = normalize(VERTEX);
	float b = dot(d, c);
	float h = b * b - (dot(c, c) - rv * rv);
	if (h <= 0.0) discard;
	float half_c = sqrt(h);
	// Samples crowd round the ray's closest approach to the nucleus (t = b), so the small inner
	// shell is never stepped over: t = b + half_c * u^3.
	// 24 samples, 12 for neighbours (u^3 keeps them dense at the nucleus); the shell constants are
	// worked out once and the inner shell's exponential is shared by the density and the core tint.
	int N = v_z.y < 0.0 ? 12 : 24;
	float col_d = 0.0; float core = 0.0;
	float a1 = 2.0 * v_z.x; float a2 = 2.0 * v_z.z;
	float k1 = abs(v_z.y) * a1 * a1 * a1 / (8.0 * PI);
	float a2s = a2 * a2; float k2 = v_z.w * a2s * a2s * a2 / (96.0 * PI);
	float step_w = 3.0 * half_c * (2.0 / float(N));
	for (int i = 0; i < N; i++) {
		float u = -1.0 + 2.0 * (float(i) + 0.5) / float(N);
		float t = b + half_c * u * u * u;
		if (t < 0.0) continue;                   // behind the camera
		float w = step_w * u * u;
		float r = length(d * t - c) / upn;
		float inner = k1 * exp(-a1 * r) * w;
		col_d += inner + k2 * r * r * exp(-a2 * r) * w;
		core += inner;
	}
	col_d /= upn; core /= upn;         // electrons per nm^2 along the ray
	float x = col_d / ref_col;
	float a = 0.95 * x * x / (1.0 + x * x);
	// The cloud is where an electron may be found, never still: a drifting grain at the size of the view.
	vec3 g = d * (9.0 / max(-d.z, 0.3)); float w = 0.55 * n3(vec3(g.xy, TIME * 0.35)) + 0.30 * n3(vec3(g.yx * 2.7 + 5.0, TIME * 0.6)) + 0.15 * n3(vec3(g.xy * 7.9, TIME * 1.1));
	x *= 0.62 + 0.78 * w; a = 0.95 * x * x / (1.0 + x * x);
	vec3 col = mix(vec3(0.10, 0.20, 0.95), vec3(0.45, 0.78, 1.15), smoothstep(0.35, 1.5, x)); col = mix(col, vec3(1.25, 1.22, 1.15), smoothstep(1.4, 5.0, x));
	col = mix(col, col * vec3(1.15, 0.92, 0.70), smoothstep(0.4, 0.9, core / max(col_d, 1e-6)));   // inner shell: warmer
	ALBEDO = col;
	ALPHA = a * fade;
}
