shader_type spatial;
render_mode diffuse_burley;
// The virion's fatty envelope (a lipid bilayer) packed with membrane proteins. Mesh units nm.
uniform float fade = 1.0;
varying vec3 v_obj;
float h3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
vec4 lumps(vec3 p) {
	vec3 g = floor(p), f = fract(p); vec4 b = vec4(0.0); float bd = 9.0;
	for (int k = 0; k < 8; k++) {
		vec3 o = vec3(float(k & 1), float((k >> 1) & 1), float((k >> 2) & 1)); o = mix(-o, o, step(0.5, f));
		vec3 c = g + o; vec3 r = o + 0.22 + 0.56 * vec3(h3(c), h3(c + 19.7), h3(c + 47.3)) - f; float d = dot(r, r);
		if (d < bd) { bd = d; b = vec4(r, h3(c + 5.1)); }
	}
	return b;
}
void vertex() { v_obj = VERTEX; }
void fragment() {
	if (fade < 1.0 && fract(52.9829189 * fract(dot(FRAGCOORD.xy, vec2(0.06711056, 0.00583715)))) > fade) discard;
	vec3 up = normalize(v_obj); float px = length(fwidth(v_obj)); vec3 n = NORMAL;
	vec4 a = lumps(v_obj / 5.2), b = lumps(v_obj / 1.0);
	float ka = 1.0 - smoothstep(0.2, 0.8, px / 5.2), kb = 1.0 - smoothstep(0.2, 0.7, px);
	float unit = 1.0 / length(MODEL_MATRIX[0].xyz);   // the relief is in nm whatever the zoom
	vec3 wa = unit * (VIEW_MATRIX * MODEL_MATRIX * vec4(a.xyz - up * dot(a.xyz, up), 0.0)).xyz, wb = unit * (VIEW_MATRIX * MODEL_MATRIX * vec4(b.xyz - up * dot(b.xyz, up), 0.0)).xyz;
	float da = length(wa), db = length(wb); float prot = step(a.w, 0.6);
	n = normalize(n - wa * 1.5 * ka * prot - wb * 0.9 * kb);
	vec3 col = mix(vec3(0.34, 0.22, 0.17), mix(vec3(0.42, 0.20, 0.17), vec3(0.30, 0.20, 0.28), fract(a.w * 13.0)), prot * ka);
	col *= mix(1.0, 0.75 + 0.5 * b.w, kb);
	float open = mix(0.8, smoothstep(0.75, 0.15, da) * 0.75 + 0.25, ka) * mix(1.0, smoothstep(0.8, 0.2, db) * 0.5 + 0.5, kb);
	ALBEDO = col * (0.35 + 0.65 * open); AO = open; AO_LIGHT_AFFECT = 0.5;
	NORMAL = n; ROUGHNESS = 0.5; SPECULAR = 0.4;
	EMISSION = col * vec3(0.6, 0.75, 1.0) * pow(1.0 - clamp(dot(n, VIEW), 0.0, 1.0), 3.0) * 0.35;
}
