// Shared by skin.gdshader (hand scale) and stratum.gdshader (cell scale).
// The back of the hand, from a few centimetres down to single dead skin cells (~40 um flakes).
// Plane in the local YZ plane, normal +X. Surface coordinates in millimetres.
uniform sampler2D grain : filter_linear, repeat_enable;   // skin_level.grain
uniform float px_mm = 0.1;      // millimetres per screen pixel at the focus
uniform float alpha = 1.0;
uniform float radius_mm = 30.0; // visible disk, fades into the hand around it
uniform float outbreak = 0.0;   // 0..1: virus specks on the skin
uniform float mm_per_unit = 1.0;
uniform vec2 offset_mm = vec2(0.0);   // how far the player has travelled over the skin
varying vec2 p_mm;
varying vec2 p_disk;   // position on the plane itself, for the visible disk around the focus

uniform vec3 tone = vec3(0.51, 0.315, 0.235);   // this person's own skin (linear), from their hand's texture (street_level)
#ifdef ON_HAND
uniform sampler2D parts : filter_linear;   // r: where the body's picture is skin, not cloth
varying vec3 w_n;
varying float w_x;
// Drawn over the person's own hand: the skin plane (x = 0 through the focus) projected onto it along its normal.
void vertex() {
	vec3 w = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz * mm_per_unit; w_n = normalize(mat3(MODEL_MATRIX) * NORMAL); w_x = w.x;
	p_disk = vec2(-w.y, w.z); p_mm = p_disk + offset_mm;
}
#else
void vertex() { p_disk = VERTEX.xz * mm_per_unit; p_mm = p_disk + offset_mm; }
#endif
   // plane is authored in XZ, then turned so its normal is +X

vec2 hash2(vec2 p) {
	p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
	return fract(sin(p) * 43758.5453);
}
// Two noises from one look at a small table of random numbers (skin_level.grain): for fine grain and for colour. Its steps
// would show in relief magnified more than a few hundred pixels a lump, where vn is used.
vec2 tn(vec2 p) { vec2 i = floor(p), f = fract(p); return textureLod(grain, (i + f * f * (3.0 - 2.0 * f) + 0.5) / 256.0, 0.0).rg; }
// Voronoi: x = distance to nearest edge, y = random id of the cell.
vec2 voro(vec2 p) {
	vec2 n = floor(p); vec2 f = fract(p);
	vec2 mg; vec2 mr; float md = 8.0;
	for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
		vec2 g = vec2(float(i), float(j)); vec2 o = hash2(n + g);
		vec2 r = g + o - f; float d = dot(r, r);
		if (d < md) { md = d; mr = r; mg = g; }
	}
	md = 8.0;
	for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
		vec2 g = mg + vec2(float(i), float(j)); vec2 o = hash2(n + g);
		vec2 r = g + o - f;
		if (dot(mr - r, mr - r) > 0.00001) md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
	}
	return vec2(md, hash2(n + mg).x);
}
float vis(float feature_mm) { return smoothstep(1.5, 5.0, feature_mm / px_mm); }

float vn(vec2 p) {
	vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
	float a = hash2(i).x; float b = hash2(i + vec2(1, 0)).x; float c = hash2(i + vec2(0, 1)).x; float d = hash2(i + vec2(1, 1)).x;
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
// Layered noise, each layer turned, so no patch shows the grid it is made on.
float fb(vec2 p) {
	const mat2 T = mat2(vec2(0.80, 0.60), vec2(-0.60, 0.80));
	float v = 0.5 * tn(p).x; p = T * p * 2.03 + 11.3; v += 0.27 * tn(p).x; p = T * p * 2.11 + 5.7; v += 0.15 * tn(p).x; p = T * p * 2.05 + 3.1; return v + 0.08 * tn(p).x;
}
// Freckles: soft uneven spots, few and of every size.
float freckles(vec2 p) {
	vec2 q = p / 5.5; q += (vec2(fb(p / 1.1), fb(p / 1.1 + 40.0)) - 0.5) * 0.22; vec2 n = floor(q); float k = 0.0;
	for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
		vec2 c = n + vec2(float(i), float(j)); vec2 o = hash2(c + 71.0); vec2 w = hash2(c + 90.0); if (w.x > 0.42) continue;
		float rad = 0.05 + 0.17 * w.y * w.y; k = max(k, (1.0 - smoothstep(rad * 0.35, rad, length(c + o - q))) * (0.35 + 0.65 * w.x / 0.42));
	}
	return k;
}
// Cheap Voronoi in one 3x3 pass: x = F2 - F1 (0 on a cell edge), y = cell id.
vec2 voro_fast(vec2 p) {
	vec2 n = floor(p); vec2 f = fract(p);
	float d1 = 8.0; float d2 = 8.0; float id = 0.0;
	for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
		vec2 g = vec2(float(i), float(j)); vec2 o = hash2(n + g);
		float d = length(g + o - f);
		if (d < d1) { d2 = d1; d1 = d; id = o.x; } else if (d < d2) { d2 = d; }
	}
	return vec2(d2 - d1, id);
}

// The vein across the back of the hand: distance (mm) from its wavy centre line.
float vein_d(vec2 p) {
	float c = 4.0 + 3.0 * sin(p.x / 23.0) + 1.5 * sin(p.x / 9.0 + 1.3);
	return abs(p.y - c);
}
float heartbeat() {   // ~72 beats a minute: a sharp rise and a slower fall
	float ph = fract(TIME * 1.2);
	return smoothstep(0.0, 0.08, ph) * (1.0 - smoothstep(0.08, 0.45, ph));
}

// The dead outer cells: thin ragged plates ~40 um across lying over one another, no two at one height.
// x: which plate is on top (0..1), y: how far in from its edge, z: shade from the plate lying over it. All in plates.
// slope: which way the edge lies, times how fast it nears.
vec3 plates(vec2 p, out vec2 slope) {
	vec2 q = p / 0.036; q += (tn(q * 1.3) - 0.5) * 0.45 + (tn(q * 6.0 + 4.7) - 0.5) * 0.07 + (tn(q * 23.0 + 2.2) - 0.5) * 0.018;
	vec2 n = floor(q), f = fract(q); float top = -1.0, rim = 0.0; slope = vec2(0.0); vec2 over[9];
	for (int k = 0; k < 9; k++) {
		vec2 g = vec2(float(k % 3 - 1), float(k / 3 - 1)); vec4 r = textureLod(grain, (n + g + 0.5) / 256.0, 0.0);
		vec2 d = f - g - 0.5 - (r.xy - 0.5) * 0.5; float t = r.z * 6.283; vec2 cs = vec2(cos(t), sin(t));
		d = vec2(d.x * cs.x + d.y * cs.y, d.y * cs.x - d.x * cs.y); vec2 a = abs(d) * vec2(1.0, 1.12);
		// A lopsided six-sided plate.
		bool flank = a.x * 0.866 + a.y * 0.5 > a.y; float e = 0.78 + 0.16 * r.x - (flank ? a.x * 0.866 + a.y * 0.5 : a.y);
		over[k] = vec2(e, r.w);
		if (e > 0.0 && r.w > top) {
			top = r.w; rim = e; vec2 u = (flank ? vec2(0.866, 0.56) : vec2(0.0, 1.12)) * sign(d);
			slope = -vec2(u.x * cs.x - u.y * cs.y, u.x * cs.y + u.y * cs.x);
		}
	}
	float sh = 0.0;
	for (int k = 0; k < 9; k++) if (over[k].x <= 0.0 && over[k].y > top) sh = max(sh, exp(over[k].x * mix(26.0, 9.0, fract(over[k].y * 7.3))) * (0.45 + 0.55 * fract(over[k].y * 7.3)));
	return vec3(max(top, 0.0), rim, sh);
}

// Height in mm (negative = furrow) and colour variation.
float height(vec2 p, float plate, out float pore) {
	float h = 0.0;
	// Primary furrows: a warped polygon net (the real microrelief of the back of the hand), with
	// some edges deep and some faint, so it never reads as a grid.
	vec2 w = vec2(vn(p / 1.7), vn(p / 1.7 + 5.3)) - 0.5;
	vec2 pv = vec2(p.x * 0.8, p.y * 1.15) / 0.85 + w * 0.9;   // stretched along the hand's long axis
	vec2 v1 = voro_fast(pv);
	float deep = smoothstep(0.25, 0.75, vn(pv * 0.6));
	float prim = 1.0 - smoothstep(0.0, 0.34, v1.x); prim = prim * prim * (0.38 + 0.62 * deep);
	h -= 0.05 * prim * vis(0.12);
	// Secondary fine furrows inside each polygon.
	vec2 v2 = px_mm < 0.023 ? voro_fast(p / 0.3 + w * 2.0 + 17.0) : vec2(1.0);
	float sec = 1.0 - smoothstep(0.0, 0.32, v2.x); h -= 0.011 * sec * sec * smoothstep(0.15, 0.7, vn(p / 0.8 + 21.0)) * vis(0.035);
	// Each size of grain only while a pixel can show it.
	if (px_mm < 0.034) h += 0.0035 * (vn(p / 0.07 + 3.0) - 0.5) * vis(0.05);
	if (px_mm < 0.008) h += 0.0009 * (tn(p / 0.016 + 8.0).x - 0.5) * vis(0.012);
	if (px_mm < 0.002) h += 0.00022 * (tn(p / 0.0042).x - 0.5) * vis(0.003);
	// Soft domes between furrows.
	h += 0.012 * (vn(p / 0.35) - 0.5) * vis(0.08);
	// The vein: a raised soft ridge that swells a little with each heartbeat.
	float vd = vein_d(p);
	h += (0.35 + 0.08 * heartbeat()) * exp(-vd * vd / 3.2) * vis(0.5);
	// Pores and fine hair follicles, ~1 mm apart.
	vec2 pc = p / 1.1 + 7.7;
	pore = 0.0;
	if (px_mm < 0.0375 && px_mm > 0.0004) {
		vec2 n = floor(pc); vec2 f = fract(pc); float md = 9.0; float big = 1.0;
		for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
			vec2 g = vec2(float(i), float(j)); vec2 id = hash2(n + g + 5.0); vec2 r = g + id - f; r.x *= 1.0 + 0.7 * id.y; float d = dot(r, r) / (0.25 + 1.5 * id.x * id.x);
			if (d < md) { md = d; big = id.y; }
		}
		pore = (1.0 - smoothstep(0.0, 0.0045, md)) * (0.25 + 0.75 * big) * smoothstep(2.0, 6.0, 0.075 / px_mm) * smoothstep(0.0004, 0.0016, px_mm);
	}
	h -= 0.03 * pore;
	// The dead cells' own wrinkles and grain; plates() has their shape.
	if (px_mm < 0.0018) {
		vec2 w = p / 0.0075 + plate * 40.0; w += (tn(w * 0.4) - 0.5) * 3.0;
		float fold = 1.0 - abs(2.0 * tn(w * vec2(0.55, 1.5)).x - 1.0); h += 0.00042 * fold * fold * vis(0.003);
	}
	if (px_mm < 0.0006) { float gr = tn(p / 0.0011 + 5.0).x; h += 0.00011 * gr * gr * vis(0.0009); }
	if (px_mm < 0.0002) h += 0.00003 * tn(p / 0.00036).x * vis(0.0003);
	return h;
}

// Fine hairs lying on the skin, all combed roughly one way. x: coverage, y: shadow under them.
vec2 hairs(vec2 p) {
	if (px_mm < 0.0005 || px_mm > 0.12) return vec2(0.0);
	const float C = 3.2;   // mm between follicles
	vec2 q = p / C; vec2 n = floor(q);
	float cov = 0.0; float sh = 0.0;
	float wdt = 0.035;      // hair radius in mm
	for (int j = -1; j <= 1; j++) for (int i = -2; i <= 0; i++) {
		vec2 cell = n + vec2(float(i), float(j));
		vec2 r = hash2(cell + 41.0);
		if (r.y > 0.55) continue;
		vec2 a = (cell + r) * C;
		float ang = 0.25 + 1.1 * (hash2(cell + 7.0).x - 0.5);
		vec2 d = vec2(cos(ang), sin(ang));
		float len = 2.2 + 5.0 * hash2(cell + 3.0).y; float fine = 0.35 + 0.65 * hash2(cell + 5.0).x;
		vec2 ap = p - a;
		float t = clamp(dot(ap, d) / len, 0.0, 1.0);
		vec2 perp = ap - d * t * len;
		perp -= vec2(-d.y, d.x) * t * t * (hash2(cell + 9.0).x - 0.5) * len * 0.75;   // each bends its own way
		float rr = wdt * fine * (1.0 - 0.9 * t);
		float aa = max(px_mm * 0.7, 0.002);
		cov = max(cov, (1.0 - smoothstep(rr - aa, rr + aa, length(perp))) * min(1.0, 0.25 + rr / px_mm) * (0.45 + 0.55 * fine));
		sh = max(sh, (1.0 - smoothstep(rr, rr * 3.0 + aa, length(perp - vec2(0.03, -0.05) * (0.4 + 2.5 * t)))) * (1.0 - 0.7 * t));
	}
	return vec2(cov, sh) * smoothstep(0.0005, 0.004, px_mm) * smoothstep(0.12, 0.05, px_mm);
}

void fragment() {
#ifdef ON_HAND
	vec3 wn = normalize(w_n); float r_h = length(p_disk);
	float cover = alpha * smoothstep(0.35, 0.65, texture(parts, UV).r) * smoothstep(0.10, 0.45, wn.x) * (1.0 - smoothstep(radius_mm * 0.6, radius_mm, r_h)) * (1.0 - smoothstep(28.0, 60.0, abs(w_x)));
	if (cover < 0.004) discard;
#endif
	float pore; vec2 fs = vec2(0.0); vec3 fl = px_mm < 0.008 ? plates(p_mm, fs) : vec3(0.5, 1.0, 0.0); float near = vis(0.012);
	float h0 = height(p_mm, fl.x, pore);
	// Height gradient by finite differences half a pixel apart in surface space: smooth at every
	// scale (screen-space derivatives step in 2x2 pixel blocks).
	float e = clamp(px_mm * 0.7, 0.0003, 0.05);
	float pd;
	float hx = height(p_mm + vec2(e, 0.0), fl.x, pd);
	float hy = height(p_mm + vec2(0.0, e), fl.x, pd);
	vec2 grad = vec2(hx - h0, hy - h0) / e;
	// The plates' rims: a short drop at the very edge, and some curl up.
	if (near > 0.0) {
		float curl = smoothstep(0.35, 0.8, tn(p_mm / 0.09 + 3.0).x), w = max(0.03, px_mm / 0.036);
		grad += fs * near * (0.62 * smoothstep(w, 0.0, fl.y) - 0.5 * curl * exp(-fl.y * 9.0));
	}
	vec3 nrm_t = normalize(vec3(-grad.x, 1.0, -grad.y));   // tangent space: plane normal is +Y
#ifdef ON_HAND
	vec3 wg = vec3(0.0, -grad.x, grad.y);   // the plane's x runs down, its y runs along +Z
	NORMAL = normalize((VIEW_MATRIX * vec4(normalize(wn - (wg - wn * dot(wg, wn))), 0.0)).xyz);
#else
	NORMAL = normalize((VIEW_MATRIX * MODEL_MATRIX * vec4(nrm_t.x, nrm_t.y, nrm_t.z, 0.0)).xyz);
	if (!FRONT_FACING) NORMAL = -NORMAL;
#endif
	float beat = heartbeat();
	// Blood and pigment lie unevenly under it: blotches a few millimetres wide, freckles, redder creases.
	float bl = fb(p_mm / 6.5); float mel = fb(p_mm / 4.1 + 31.0);
	vec3 skin = mix(vec3(0.52, 0.345, 0.255), vec3(0.505, 0.285, 0.215), smoothstep(0.32, 0.68, bl)) * (0.94 + 0.12 * fb(p_mm / 0.8 + 17.0)) * (1.0 + 0.04 * beat);
	skin = mix(skin, vec3(0.40, 0.235, 0.16), smoothstep(0.50, 0.78, mel) * 0.35);
	if (px_mm < 0.2) skin = mix(skin, vec3(0.30, 0.155, 0.095), freckles(p_mm) * 0.55);
	// Each plate its own shade; the rim, a single dry layer, lets less blood show; dark in under the plate above.
	skin *= 1.0 + 0.26 * (fl.x - 0.5) * near;
	skin = mix(skin, vec3(0.70, 0.56, 0.46), (0.42 * exp(-fl.y * 7.0) + 0.16 * smoothstep(0.55, 0.8, tn(p_mm / 0.006 + 60.0).x)) * near);
	skin *= 1.0 - 0.62 * fl.z * near;
	skin *= 1.0 + 0.14 * (tn(p_mm / 0.055).x - 0.5) * vis(0.05);
	skin = mix(skin, vec3(0.42, 0.17, 0.13), smoothstep(0.0, -0.05, h0) * 0.42);
	skin = mix(skin, vec3(0.17, 0.07, 0.055), pore * 0.85);
	float vd = vein_d(p_mm);
	skin = mix(skin, vec3(0.42, 0.36, 0.42), exp(-vd * vd / 2.0) * (0.35 + 0.1 * beat) * vis(0.5));
	skin *= tone / vec3(0.51, 0.315, 0.235);
	vec2 hr = hairs(p_mm);
	skin *= 1.0 - 0.35 * hr.y;
	skin = mix(skin, vec3(0.13, 0.075, 0.045), hr.x);
	// Virus specks after the outbreak: tiny, exaggerated so they read at this scale.
	vec2 vs = p_mm / 0.25;
	vec2 vn2 = floor(vs); vec2 vr = hash2(vn2 + 31.0);
	float speck = (1.0 - smoothstep(0.02, 0.06, length(fract(vs) - vr))) * step(vr.x, 0.18) * outbreak * vis(0.02);
	skin = mix(skin, vec3(0.9, 0.12, 0.06), speck);
	EMISSION = vec3(0.9, 0.1, 0.03) * speck * 0.6;
	ALBEDO = skin;
	// A film of oil: shinier on the raised plates, dull in the creases, patchy.
	float oil = smoothstep(-0.02, 0.012, h0) * (0.45 + 0.55 * tn(p_mm / 1.3 + 50.0).x);
	ROUGHNESS = mix(mix(0.62, 0.36, oil), 0.35, hr.x);
	SPECULAR = mix(0.18, 0.55, oil);
#ifdef ON_HAND
	ALPHA = cover;
#else
	ALPHA = alpha * (1.0 - smoothstep(radius_mm * 0.55, radius_mm, length(p_disk)));
#endif
}
