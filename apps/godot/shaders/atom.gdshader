shader_type spatial;
// Space-filling atoms (one MultiMesh, unit sphere scaled to each atom's radius), as balls of electron cloud:
// perfectly round whatever the mesh, soft and deep-coloured inside, a faint slow shimmer on the surface.
// Instance colour: element (CPK colours). INSTANCE_CUSTOM.x: random phase, .y: how much it jiggles (0 = still).
render_mode diffuse_burley;
uniform float fade = 1.0;     // each ball grows out of its middle as this rises, and sinks back into it
uniform float heat = 1.0;     // thermal jiggle, as a share of the radius
uniform float near_cut = 0.0; // atoms nearer the camera than this (view units) are left out
varying flat vec3 v_c; varying flat float v_r; varying flat float v_id; varying vec3 v_p;
float h3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float n3(vec3 p) {
	vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
		mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
void vertex() {
	float r = INSTANCE_CUSTOM.x * 50.0;
	vec3 j = vec3(sin(TIME * 7.3 + r), sin(TIME * 6.1 + r * 1.7), sin(TIME * 8.7 + r * 2.3))
		+ 0.6 * vec3(sin(TIME * 13.1 + r * 3.1), sin(TIME * 11.7 + r * 0.7), sin(TIME * 12.3 + r * 1.3));
	j *= 0.05 * heat * INSTANCE_CUSTOM.y;
	float k = sqrt(clamp(fade, 0.0, 1.0));
	v_c = (MODELVIEW_MATRIX * vec4(j, 1.0)).xyz; v_r = length(MODELVIEW_MATRIX[0].xyz) * k; v_id = r;
	VERTEX = VERTEX * k * 1.12 + j;   // the coarse mesh wraps the true ball
	if (-(MODELVIEW_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).z < near_cut) { VERTEX = vec3(0.0); }
	v_p = (MODELVIEW_MATRIX * vec4(VERTEX, 1.0)).xyz;
}
void fragment() {
	vec3 d = normalize(v_p); float b = dot(d, v_c), q = b * b - dot(v_c, v_c) + v_r * v_r;
	if (q <= 0.0) discard;
	vec3 p = d * (b - sqrt(q)); vec3 n = (p - v_c) / v_r;
	vec4 clip = PROJECTION_MATRIX * vec4(p, 1.0); DEPTH = clip.z / clip.w;
	float face = clamp(-dot(n, d), 0.0, 1.0);
	vec3 o = (INV_VIEW_MATRIX * vec4(n, 0.0)).xyz;
	float px = v_r / max(length(dFdx(v_p)), 1e-6);   // pixels across half the ball
	float near = smoothstep(18.0, 90.0, px); float cl = 0.5;
	if (near > 0.0) cl = mix(0.5, 0.6 * n3(o * 3.1 + v_id + vec3(0.0, TIME * 0.22, 0.0)) + 0.4 * n3(o * 8.3 - v_id + vec3(TIME * 0.35, 0.0, 0.0)), near);
	vec3 c = COLOR.rgb; vec3 deep = c * c * 0.85;
	ALBEDO = mix(mix(deep, c, 0.5 + 0.6 * (cl - 0.5)), c * 0.6 + 0.25, pow(1.0 - face, 3.0) * 0.6);
	NORMAL = n; LIGHT_VERTEX = p;
	ROUGHNESS = 0.42; SPECULAR = 0.35;
	// Light scattered through it: the lit side bleeds round, the rim glows.
	float up = 0.5 + 0.5 * o.y;
	AO = 0.35 + 0.65 * up; AO_LIGHT_AFFECT = 0.25;
	EMISSION = c * (0.05 + 0.10 * up) + mix(c, vec3(0.65, 0.8, 1.0), 0.45) * pow(1.0 - face, 2.6) * (0.10 + 0.30 * up) * (0.6 + 0.8 * cl);
}
