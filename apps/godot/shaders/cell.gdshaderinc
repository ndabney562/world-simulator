// A living skin cell, drawn opaque but shaded as if translucent: the view ray is walked through the
// cell's inside to its nucleus, so no transparency sorting is needed.
// INSTANCE_CUSTOM: x random, y infection 0..1, z = 1 for a cell that is dividing, w = 1 for the
// target cell the virus docks on.
uniform float fade = 1.0;      // the level fade (dithered)
uniform float outbreak = 0.0;
uniform float protect = 0.0;     // vaccine: most cells stay uninfected
uniform float px_u = 0.01;       // cell units (10 um) per pixel at the focus
uniform vec3 focus_c;            // world centre of the focus cell (cell_level.focus_cell)
uniform float focus_r = 1.0;     // world radius round it that lattice cells give way in
uniform float focus_k = 0.0;     // 0 at the target cell, 1 once you travel away from it
uniform vec3 dive = vec3(1.0, 0.0, 0.0);   // from the focus cell's middle to the spot the camera dives to
uniform sampler3D noise : filter_linear, repeat_enable;   // scripts/pack_godot_cell_noise.gd
varying vec3 v_obj;
varying vec3 v_cam_obj;
varying flat vec3 v_ld;   // the way to the light, in the cell's own frame
varying float v_rnd;
varying float v_inf;
varying float v_div;

float h3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
float h31(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float n3(vec3 p) {
	vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
		mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
}

float swells(vec3 d, float tt, float r) { return 0.10 * (n3(d * 2.2 + r * 17.0 + tt) - 0.5) + 0.03 * (n3(d * 7.0 + r * 5.0 - tt * 2.0) - 0.5); }

void vertex() {
	v_ld = normalize(transpose(mat3(MODEL_MATRIX)) * vec3(0.45, 0.75, -0.55));
	v_rnd = INSTANCE_CUSTOM.x;
	v_inf = INSTANCE_CUSTOM.y * outbreak * step(protect * 0.75, fract(v_rnd * 7.31));
	// Lumpy, slightly squashed cell body that slowly churns and drifts.
	vec3 d = normalize(VERTEX);
	float tt = TIME * 0.12;
	float lump = swells(d, tt, INSTANCE_CUSTOM.x);
	// The cell in focus holds still, with its wall right at the focus, as the view closes in: a drift is hundreds of views wide there.
	float hold = step(0.5, INSTANCE_CUSTOM.w) * smoothstep(0.012, 0.003, px_u);
	if (hold > 0.0) lump -= swells(dive, tt, INSTANCE_CUSTOM.x) * hold;
	vec3 v = d * (1.0 + lump);
	// Division: the cell stretches, pinches in the middle into two, then (offscreen in time) resets.
	v_div = 0.0;
	if (INSTANCE_CUSTOM.z > 0.5) {
		float ph = fract(TIME / 9.0 + v_rnd);
		v_div = smoothstep(0.05, 0.75, ph) * (1.0 - smoothstep(0.92, 1.0, ph)) * (1.0 - hold);
		v.x *= 1.0 + 0.7 * v_div;
		v.yz *= 1.0 - 0.6 * v_div * exp(-v.x * v.x * 6.0);
	}
	v += 0.04 * (1.0 - hold) * vec3(sin(TIME * 0.31 + v_rnd * 20.0), cos(TIME * 0.23 + v_rnd * 13.0), sin(TIME * 0.27 + v_rnd * 7.0));
	// Line of sight: cells between the focus (the world origin) and the camera shrink away, so the
	// view reaches the cells at the focus wherever travel has taken it. Cells at or behind the
	// focus keep their size.
	if (INSTANCE_CUSTOM.w < 0.5) {
		vec3 c = MODEL_MATRIX[3].xyz;
		vec3 dw = normalize(CAMERA_POSITION_WORLD);
		float rad = length(MODEL_MATRIX[0].xyz);
		float t = dot(c, dw);
		float off = length(c - dw * max(t, 0.0));
		v *= mix(1.0, smoothstep(1.35 * rad, 1.9 * rad, off), smoothstep(0.2 * rad, 0.9 * rad, t));
		v *= mix(1.0, smoothstep(0.7 * focus_r, focus_r, length(c - focus_c)), focus_k);
	}
	VERTEX = v;
	v_obj = VERTEX;
	v_cam_obj = (inverse(MODEL_MATRIX) * vec4(CAMERA_POSITION_WORLD, 1.0)).xyz;
}

vec4 vol(vec3 p) { return textureLod(noise, p, 0.0); }
// Value noise and its slope (x, yzw): the relief has to stay smooth however far it is magnified.
vec4 nd(vec3 p) {
	vec3 i = floor(p), f = fract(p); vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0), du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
	float a = h31(i), b = h31(i + vec3(1, 0, 0)), c = h31(i + vec3(0, 1, 0)), d = h31(i + vec3(1, 1, 0)), e = h31(i + vec3(0, 0, 1)), g = h31(i + vec3(1, 0, 1)), h = h31(i + vec3(0, 1, 1)), k = h31(i + vec3(1, 1, 1));
	float k1 = b - a, k2 = c - a, k3 = e - a, k4 = a - b - c + d, k5 = a - c - e + h, k6 = a - b - e + g, k7 = -a + b + c - d + e - g - h + k;
	return vec4(a + k1 * u.x + k2 * u.y + k3 * u.z + k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x + k7 * u.x * u.y * u.z,
		du * vec3(k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z, k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x, k3 + k6 * u.x + k5 * u.y + k7 * u.x * u.y));
}
const mat3 TURN = mat3(vec3(0.36, 0.48, -0.80), vec3(-0.80, 0.60, 0.0), vec3(0.48, 0.64, 0.60));
// Round knobs on a loose grid, some places empty: x how high, yzw the slope.
vec4 knobs(vec3 p, float few) {
	vec3 g = floor(p), f = fract(p); vec4 r = vec4(0.0);
	for (int k = 0; k < 8; k++) {
		vec3 o = vec3(float(k & 1), float((k >> 1) & 1), float((k >> 2) & 1)); o = mix(-o, o, step(0.5, f)); vec3 c = g + o; float id = h31(c + 5.1);
		if (id < few) continue;
		vec3 d = f - (o + 0.28 + 0.44 * vec3(h31(c), h31(c + 19.7), h31(c + 47.3))); float rad = 0.30 + 0.34 * fract(id * 31.7);
		float q = 1.0 - dot(d, d) / (rad * rad);
		if (q > 0.0 && q * q * rad * 2.0 > r.x) r = vec4(q * q * rad * 2.0, -8.0 * q * d / rad);
	}
	return r;
}
// How the membrane lies: x how high (0..1), yzw its slope. Soft folds, then knobs and ever finer ones as they come in sight.
vec4 relief(vec3 p, float q) {
	vec4 n = nd(p * 3.1); vec4 m = nd(TURN * p * 7.7 + 4.0);
	vec4 r = vec4(0.30 * n.x + 0.16 * m.x, 0.22 * n.yzw + 0.12 * (m.yzw * TURN)); float f = 13.0; mat3 t = TURN;
	for (int i = 0; i < 7; i++) {
		float px = q * f;    // a pixel, in knobs
		float k = smoothstep(0.16, 0.05, px) * mix(0.0, 1.0, smoothstep(0.0011, 0.006, px));
		if (k > 0.0) { vec4 b = knobs(t * p * f, 0.35 + 0.3 * n.x); r += k * vec4(0.42 * b.x, 0.30 * (b.yzw * t)); }
		f *= 3.7; t = TURN * t;
	}
	return r;
}

void fragment() {
#ifdef CELL_FADE
	if (fract(52.9829189 * fract(dot(FRAGCOORD.xy, vec2(0.06711056, 0.00583715)))) > fade) discard;
#endif
	vec3 rd = normalize(v_obj - v_cam_obj); vec3 seed = vec3(v_rnd * 3.7, v_rnd * 7.9, v_rnd * 1.3);
	vec3 no = normalize(v_obj);
	// The membrane's own relief, lit.
	vec4 rel = relief(v_obj + seed, px_u); vec3 sl = rel.yzw - no * dot(rel.yzw, no);
	vec3 n = normalize(no - sl * mix(0.9, 0.35, smoothstep(0.0009, 0.0035, px_u)));
	vec3 ld = v_ld;
	float face = clamp(-dot(n, rd), 0.0, 1.0);
	// Inside: walk the ray through the cell, gathering what floats there, until the nucleus or the far wall.
	vec3 nc = vec3(0.08, -0.05, 0.04) * (v_rnd - 0.5) * 2.0; nc.x += sign(v_obj.x) * 0.55 * v_div;   // two nuclei as it splits
	const float NR = 0.40;
	float b = dot(v_obj - nc, rd), disc = b * b - dot(v_obj - nc, v_obj - nc) + NR * NR; float tn = disc > 0.0 ? -b - sqrt(disc) : 9.0; if (tn < 0.0) tn = 9.0;
	float len = clamp(-2.0 * dot(v_obj, rd), 0.05, 2.0); float stop = min(len, tn);
	float clear = smoothstep(0.0009, 0.0035, px_u);   // close in, the membrane itself fills the view
	vec3 sum = vec3(0.0); float left = 1.0;
	if (clear > 0.0) {
		int m = px_u > 0.012 ? 5 : 7; float dt = min(stop, 0.95) / float(m);
		float t = dt * (0.35 + 0.65 * fract(52.9829189 * fract(dot(FRAGCOORD.xy, vec2(0.06711056, 0.00583715)))));
		for (int i = 0; i < m && left > 0.05; i++) {
			vec3 p = v_obj + rd * t + seed + 0.012 * sin(TIME * 0.25 + v_obj.yzx * 5.0);
			vec4 a = vol(p * 0.62), c = vol(p.zxy * 1.9 + a.r * 0.10);
			float r = length(v_obj + rd * t - nc);
			float mito = smoothstep(0.80, 0.87, vol(vec3(p.x * 0.5, p.y * 1.25, p.z * 1.25) + a.rrr * 0.30).b) * smoothstep(0.44, 0.52, r);
			float er = smoothstep(0.62, 0.86, c.g) * smoothstep(0.85, 0.45, r);
			float dots = smoothstep(0.86, 0.92, vol(p.yzx * 1.7).b);
			float depth = vol(p * 0.62 + ld * 0.09).r; float lit = clamp(0.62 + (a.r - depth) * 2.4 + 0.45 * dot(normalize(v_obj + rd * t), ld), 0.12, 1.5);
			vec3 col = vec3(0.50, 0.23, 0.20) * 0.8; float d = 0.10 + 0.55 * a.r;
			col = mix(col, vec3(0.62, 0.36, 0.30), er); d += er * 0.9;
			col = mix(col, vec3(0.86, 0.34, 0.10), mito); d += mito * 13.0;
			col = mix(col, vec3(0.92, 0.74, 0.46), dots * 0.8); d += dots * 4.0;
			col = mix(col, vec3(0.95, 0.20, 0.06), v_inf * 0.6);
			float o = 1.0 - exp(-d * dt * 1.9); sum += left * o * col * lit; left *= 1.0 - o; t += dt;
		}
		if (tn < len) {   // the nucleus: a double wall with pores, threads of chromatin, a dark nucleolus
			vec3 hp = v_obj + rd * tn - nc; vec3 nn = hp / NR; vec4 a = vol(hp * 1.7 + seed), c = vol(hp * 5.5 + seed);
			vec3 bn = normalize(nn + (vec3(vol(hp * 3.0 + seed).b, vol(hp * 3.0 + seed + 0.31).b, vol(hp * 3.0 + seed + 0.67).b) - 0.5) * 0.7);
			float l = clamp(dot(bn, ld) * 0.6 + 0.45, 0.06, 1.0); float rim = pow(1.0 - clamp(-dot(nn, rd), 0.0, 1.0), 2.5);
			vec3 col = mix(vec3(0.10, 0.06, 0.30), vec3(0.36, 0.22, 0.62), smoothstep(0.35, 0.75, a.g * 0.6 + c.r * 0.5));
			col = mix(col, vec3(0.05, 0.02, 0.14), smoothstep(0.21, 0.13, length(hp + rd * 0.16 - vec3(0.06, 0.07, 0.0))) * 0.85);
			col *= 1.0 - 0.6 * smoothstep(0.80, 0.90, vol(hp * 4.6 + seed).b);
			col = mix(col, vec3(0.75, 0.16, 0.10), v_inf * 0.4);
			sum += left * (col * l * 1.25 + vec3(0.45, 0.42, 0.95) * rim * 0.35);
		} else sum += left * vec3(0.16, 0.055, 0.06);
	}
	// The membrane over it: clear face on, milky toward the edge, and solid once its own relief is in view.
	vec3 wall = mix(vec3(0.34, 0.14, 0.14), vec3(0.66, 0.42, 0.32), clamp(rel.x * 1.3, 0.0, 1.0)) * (0.40 + 0.85 * min(rel.x, 1.0));
	wall = mix(wall, vec3(0.80, 0.18, 0.08), v_inf * 0.35);
	float dif = clamp(dot(n, ld) * 0.65 + 0.42, 0.05, 1.1); float fr = pow(1.0 - face, 3.0);
	float spec = pow(max(dot(n, normalize(ld - rd)), 0.0), 60.0) * 0.5 + pow(max(dot(n, normalize(ld - rd)), 0.0), 12.0) * 0.08;
	float solid = mix(1.0, 0.10 + 0.55 * fr, clear);
	vec3 col = mix(sum, wall * dif, solid) + vec3(1.0, 0.86, 0.80) * (spec + fr * 0.30);
	// Cells press on each other: the gap between them is dark.
	ALBEDO = col * 0.95 + vec3(1.0, 0.25, 0.08) * v_inf * 0.08;
}
