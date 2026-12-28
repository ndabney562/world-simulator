shader_type spatial;
render_mode diffuse_burley;
// The cell's membrane seen from just above: a carpet of lipid heads (~0.8 nm apart) that ripples in the heat, with
// thicker rafts and proteins sunk in it. Plane mesh in nm, normal +Y. Detail fades out below a pixel.
uniform float fade = 1.0;
uniform float px_nm = 1.0;    // nm per pixel at the focus
varying vec3 v_p;
float h2(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 h22(vec2 p) { return vec2(h2(p), h2(p + 17.31)); }
// The nearest lump of a jittered grid: the way to it (xy), how far it is (z), its number (w).
vec4 heads(vec2 p, float drift) {
	vec2 g = floor(p), f = fract(p); vec4 b = vec4(0.0, 0.0, 9.0, 0.0);
	for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
		vec2 o = vec2(float(i), float(j)); vec2 r = h22(g + o);
		vec2 d = o + r * 0.86 + 0.07 + 0.10 * sin(TIME * drift * (0.7 + r) + r * 40.0) - f; float l = length(d);
		if (l < b.z) b = vec4(d, l, h2(g + o + 3.1));
	}
	return b;
}
float vn(vec2 p) {
	vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
}
float swell(vec2 p) { return vn(p / 46.0 + TIME * 0.05) * 9.0 + vn(p / 17.0 - TIME * 0.08) * 2.6 + vn(p / 6.0) * 0.7; }
void vertex() { v_p = VERTEX; }
void fragment() {
	if (fade < 1.0 && fract(52.9829189 * fract(dot(FRAGCOORD.xy, vec2(0.06711056, 0.00583715)))) > fade) discard;
	vec2 p = v_p.xz; float px = max(px_nm * 0.5, length(fwidth(p)) * 0.6);
	float sharp = 1.0 - smoothstep(0.25, 0.9, px / 0.8), mid = 1.0 - smoothstep(0.3, 1.1, px / 5.0), wide = 1.0 - smoothstep(0.3, 1.2, px / 17.0);
	vec2 e = vec2(max(px, 0.4), 0.0); float s0 = swell(p);
	vec2 g = vec2(swell(p + e.xy) - s0, swell(p + e.yx) - s0) / e.x * wide;
	float raft = smoothstep(0.50, 0.66, vn(p / 60.0) + 0.25 * (vn(p / 13.0) - 0.5));
	vec3 col = mix(vec3(0.27, 0.165, 0.155), vec3(0.37, 0.245, 0.205), raft) * (0.72 + 0.05 * s0);
	float open = 0.55 + 0.045 * s0;
	// Proteins sunk in the sheet, their tops just above it.
	if (mid > 0.0) {
		vec4 q = heads(p / 9.0, 0.05);
		if (q.w < 0.42) {
			float rad = 0.16 + 0.42 * q.w; float in_k = 1.0 - smoothstep(rad * 0.9, rad, q.z); float dome = clamp(1.0 - q.z / rad, 0.0, 1.0);
			vec2 lump = vec2(vn(p * 1.1 + 7.0), vn(p * 1.1 + 31.0)) - 0.5;
			g = mix(g, -q.xy / max(rad, 0.01) * 0.9 + lump * 1.8, in_k * mid);
			col = mix(col, mix(vec3(0.20, 0.27, 0.34), vec3(0.36, 0.24, 0.30), fract(q.w * 17.0)) * (0.55 + 0.7 * dome), in_k * mid);
			open *= mix(1.0, smoothstep(rad, rad * 1.5, q.z) * 0.6 + 0.4, (1.0 - in_k) * mid);
		}
	}
	if (sharp > 0.0) {
		vec4 q = heads(p / 0.72 + vec2(vn(p / 3.1), vn(p / 3.1 + 9.0)) * 1.6, 0.9);
		g += -q.xy * 2.1 * sharp;
		float d = smoothstep(0.75, 0.12, q.z);
		col = mix(col, col * mix(vec3(0.82, 0.88, 1.12), vec3(1.22, 1.02, 0.86), q.w) * (0.35 + 0.95 * d), sharp);
		col = mix(col, vec3(0.46, 0.17, 0.13) * (0.4 + d), step(0.90, q.w) * sharp * 0.8);   // the charged phosphate heads
		open *= mix(1.0, 0.35 + 0.65 * d, sharp);
	}
	ALBEDO = col; AO = clamp(open, 0.1, 1.0); AO_LIGHT_AFFECT = 0.5;
	ROUGHNESS = 0.46; SPECULAR = 0.4;
	NORMAL = normalize((VIEW_MATRIX * vec4(MODEL_NORMAL_MATRIX * normalize(vec3(-g.x, 1.0, -g.y)), 0.0)).xyz);
}
