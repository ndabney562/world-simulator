shader_type spatial;
// The cell's membrane seen from just above: a carpet of lipid heads (~0.8 nm apart) with
// rafts and small proteins. Plane mesh in nm, normal +Y. Detail fades out below a pixel.
uniform float fade = 1.0;
uniform float px_nm = 1.0;    // nm per pixel at the focus
varying vec3 v_p;
float h2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec2 h22(vec2 p) { return vec2(h2(p), h2(p + 17.31)); }
// Distance to the nearest lipid head on a jittered grid (cell = 0.8 nm).
float heads(vec2 p, out float id) {
	vec2 g = floor(p); vec2 f = fract(p); float d = 9.0; id = 0.0;
	for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
		vec2 o = vec2(float(i), float(j));
		vec2 c = o + 0.2 + 0.6 * h22(g + o);
		float dd = length(c - f);
		if (dd < d) { d = dd; id = h2(g + o + 3.1); }
	}
	return d;
}
float vnoise(vec2 p) {
	vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
}
void vertex() { v_p = VERTEX; }
void fragment() {
	if (fade < 1.0 && h2(FRAGCOORD.xy) > fade) discard;
	vec2 p = v_p.xz;
	float id;
	float d = heads(p / 0.8, id);
	float sharp = 1.0 - smoothstep(0.3, 1.2, px_nm / 0.8);   // heads resolved
	float bump = mix(0.5, 1.0 - smoothstep(0.0, 0.48, d), sharp);
	float raft = smoothstep(0.55, 0.7, vnoise(p / 60.0));
	vec3 col = mix(vec3(0.62, 0.48, 0.30), vec3(0.74, 0.62, 0.40), raft);
	col = mix(col, col * vec3(1.15, 0.95, 0.9), step(0.85, id) * sharp);   // a few charged heads
	col *= 0.55 + 0.6 * bump;
	ALBEDO = col;
	ROUGHNESS = 0.75;
	// Lipid heads as little domes in the normal.
	vec2 e = vec2(0.05, 0.0); float i2;
	float bx = heads((p + e.xy) / 0.8, i2) - d; float bz = heads((p + e.yx) / 0.8, i2) - d;
	NORMAL = normalize(mix(NORMAL, normalize((VIEW_MATRIX * vec4(MODEL_NORMAL_MATRIX * normalize(vec3(bx, 0.12, bz)), 0.0)).xyz), 0.6 * sharp));
}
