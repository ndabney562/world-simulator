shader_type spatial;
// Electron clouds: the density of an atom's electrons, integrated along each view ray through a
// sphere round the atom. Slater orbitals: 1s, and the n = 2 (or n = 3) valence shell.
// INSTANCE_CUSTOM = (zeta of the inner shell /nm, electrons in it, valence zeta /nm, valence electrons).
render_mode unshaded, cull_front, depth_draw_never, fog_disabled;   // fog would use the far back face
uniform float fade = 1.0;
uniform float r_nm = 0.35;    // sphere radius, nm (mesh radius 1)
uniform float ref_col = 160.0; // electrons/nm^2 that read as half bright (set from the view size)
varying vec4 v_z;
varying vec3 v_c;     // sphere centre, view space (MODEL_MATRIX leaves out the instance transform)
varying float v_rv;   // sphere radius, view units
void vertex() {
	v_z = INSTANCE_CUSTOM;
	v_c = (MODELVIEW_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
	v_rv = length(MODELVIEW_MATRIX[0].xyz);
}
float rho(float r) {
	float z1 = v_z.x; float z2 = v_z.z;
	float a1 = 2.0 * z1; float a2 = 2.0 * z2;
	float inner = v_z.y * a1 * a1 * a1 / (8.0 * PI) * exp(-a1 * r);
	float val = v_z.w * pow(a2, 5.0) / (96.0 * PI) * r * r * exp(-a2 * r);
	return inner + val;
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
	const int N = 48;
	float col_d = 0.0; float core = 0.0;
	float a1 = 2.0 * v_z.x;
	for (int i = 0; i < N; i++) {
		float u = -1.0 + 2.0 * (float(i) + 0.5) / float(N);
		float t = b + half_c * u * u * u;
		if (t < 0.0) continue;                   // behind the camera
		float w = 3.0 * half_c * u * u * (2.0 / float(N));
		float r = length(d * t - c) / upn;
		col_d += rho(r) * w;
		core += v_z.y * a1 * a1 * a1 / (8.0 * PI) * exp(-a1 * r) * w;
	}
	col_d /= upn; core /= upn;         // electrons per nm^2 along the ray
	float x = col_d / ref_col;
	float a = 0.95 * x * x / (1.0 + x * x);
	vec3 col = mix(vec3(0.22, 0.34, 1.0), vec3(0.95, 0.97, 1.0), smoothstep(0.6, 3.0, x));
	col = mix(col, col * vec3(1.05, 0.95, 0.8), smoothstep(0.4, 0.9, core / max(col_d, 1e-6)));   // inner shell: warmer
	ALBEDO = col;
	ALPHA = a * fade;
}
