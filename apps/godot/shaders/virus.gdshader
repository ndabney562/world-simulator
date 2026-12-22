shader_type spatial;
render_mode diffuse_burley;
// The many virions of the cell scale: envelope and spikes in one mesh (cell_level._virion_mesh), radius 1 = 55 nm.
// Coloured as the molecular scale's virion (mol_envelope, mol_spike). COLOR: r how open, g head, b domain, a 0 on the envelope.
uniform float fade = 1.0;      // the level fade (dithered)
uniform float outbreak = 0.0;
uniform float vax = 0.0;     // antibodies cover it: the heads dim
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
varying mat3 v_turn;   // this virion's own axes, in view space
void vertex() { v_obj = VERTEX; VERTEX *= outbreak; mat3 m = mat3(VIEW_MATRIX * MODEL_MATRIX); v_turn = m / length(m[0]); }
void fragment() {
	if (fade < 1.0 && fract(52.9829189 * fract(dot(FRAGCOORD.xy, vec2(0.06711056, 0.00583715)))) > fade) discard;
	vec3 sp = mix(vec3(0.46, 0.16, 0.12), mix(vec3(0.70, 0.27, 0.15), vec3(0.62, 0.50, 0.42), vax * 0.5), COLOR.g);
	sp = mix(sp, vec3(0.52, 0.60, 0.56), smoothstep(0.8, 0.95, COLOR.b) * 0.7);
	vec3 env = vec3(0.34, 0.22, 0.17); float open = COLOR.r * COLOR.r;
	if (COLOR.a < 0.5) {   // the same lumpy fatty coat as mol_envelope, in nm
		vec3 q = v_obj * 55.0, up = normalize(v_obj); vec4 a = lumps(q / 5.2); float ka = 1.0 - smoothstep(0.2, 0.8, length(fwidth(q)) / 5.2), prot = step(a.w, 0.6);
		vec3 wa = v_turn * (a.xyz - up * dot(a.xyz, up)); float da = length(wa);
		NORMAL = normalize(NORMAL - wa * 1.5 * ka * prot);
		env = mix(env, mix(vec3(0.42, 0.20, 0.17), vec3(0.30, 0.20, 0.28), fract(a.w * 13.0)), prot * ka); open = mix(0.8, smoothstep(0.75, 0.15, da) * 0.75 + 0.25, ka);
	}
	vec3 col = mix(env, sp, step(0.5, COLOR.a));
	ALBEDO = col * mix(vec3(0.16, 0.10, 0.14), vec3(1.0), open); AO = open; AO_LIGHT_AFFECT = 0.55;
	ROUGHNESS = 0.45; SPECULAR = 0.4;
	EMISSION = col * vec3(0.6, 0.75, 1.0) * pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 3.0) * 0.35;
}
