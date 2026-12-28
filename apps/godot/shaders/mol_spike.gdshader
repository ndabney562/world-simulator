shader_type spatial;
render_mode diffuse_burley;
// Proteins: the virion's spikes (one MultiMesh), the focus spike, the cell's receptor, what else stands on the
// membrane, and antibodies. Meshes: scripts/build_godot_proteins.py, in nm, foot at y = 0, tip at y = TIP.
// COLOR: r how open the spot is, g 1 on the head, b a number per domain (1: sugar chains). INSTANCE_CUSTOM.x: random.
// Molecules have no colour at this scale: the tints only tell the parts apart.
uniform float flex = 1.2;     // nm the tip sways
uniform float fade = 1.0;     // dithered fade
uniform float vax = 0.0;      // antibodies about: heads dim a little
uniform vec3 stalk_col = vec3(0.78, 0.42, 0.20);
uniform vec3 head_col = vec3(0.95, 0.55, 0.22);
uniform float TIP = 18.1;     // protein length along +Y (nm)
varying vec4 v_c; varying vec3 v_p; varying float v_r;
float h3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
// Nearest atom: the way to it (xyz) and its number (w).
vec4 atoms(vec3 p) {
	vec3 g = floor(p), f = fract(p); vec4 b = vec4(0.0); float bd = 9.0;
	for (int k = 0; k < 8; k++) {   // the eight nearest boxes are enough for a gently jittered grid
		vec3 o = vec3(float(k & 1), float((k >> 1) & 1), float((k >> 2) & 1)); o = mix(-o, o, step(0.5, f));
		vec3 c = g + o; vec3 r = o + 0.25 + 0.5 * vec3(h3(c), h3(c + 19.7), h3(c + 47.3)) - f; float d = dot(r, r);
		if (d < bd) { bd = d; b = vec4(r, h3(c + 5.1)); }
	}
	return b;
}
void vertex() {
	float h = clamp(VERTEX.y / TIP, 0.0, 1.3); float r = INSTANCE_CUSTOM.x;
	v_p = VERTEX; v_c = COLOR; v_r = r;
	VERTEX.x += flex * sin(TIME * 0.9 + r * 20.0) * h * h;
	VERTEX.z += flex * cos(TIME * 0.7 + r * 13.0) * h * h;
}
void fragment() {
	if (fade < 1.0 && fract(52.9829189 * fract(dot(FRAGCOORD.xy, vec2(0.06711056, 0.00583715)))) > fade) discard;
	vec3 head = mix(head_col, vec3(0.62, 0.50, 0.42), vax * 0.5);
	vec3 c = mix(stalk_col, head, v_c.g);
	c *= mix(vec3(0.80, 0.86, 1.05), vec3(1.16, 1.04, 0.86), fract(v_c.b * 3.7 + v_r * 0.4));   // domain by domain
	float sugar = smoothstep(0.8, 0.95, v_c.b); c = mix(c, vec3(0.52, 0.60, 0.56), sugar * 0.7);
	// Single atoms, once a pixel is finer than they are.
	float px = length(fwidth(v_p)) / 0.34; float near = 1.0 - smoothstep(0.25, 0.8, px); vec3 n = NORMAL; float open = v_c.r;
	if (near > 0.0) {
		vec4 a = atoms(v_p / 0.34); vec3 w = (VIEW_MATRIX * MODEL_MATRIX * vec4(a.xyz, 0.0)).xyz;
		n = normalize(n - normalize(w + 1e-4) * smoothstep(0.05, 0.6, length(a.xyz)) * 0.75 * near);
		open *= 1.0 - 0.45 * near * smoothstep(0.35, 0.75, length(a.xyz));
		c = mix(c, a.w < 0.16 ? vec3(0.62, 0.16, 0.13) : a.w < 0.3 ? vec3(0.18, 0.26, 0.62) : c, near * 0.55);
	}
	float v = clamp(dot(n, VIEW), 0.0, 1.0); float deep = open * open;
	ALBEDO = c * mix(vec3(0.16, 0.10, 0.14), vec3(1.0), deep);
	AO = deep; AO_LIGHT_AFFECT = 0.55;
	NORMAL = n; ROUGHNESS = 0.42; SPECULAR = 0.45 * deep;
	EMISSION = c * vec3(0.55, 0.75, 1.0) * pow(1.0 - v, 3.0) * 0.35 * deep;
}
