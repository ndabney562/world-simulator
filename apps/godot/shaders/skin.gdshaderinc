// Shared by skin.gdshader (hand scale) and stratum.gdshader (cell scale).
// The back of the hand, from a few centimetres down to single dead skin cells (~40 um flakes).
// Plane in the local YZ plane, normal +X. Surface coordinates in millimetres.
uniform float px_mm = 0.1;      // millimetres per screen pixel at the focus
uniform float alpha = 1.0;
uniform float radius_mm = 30.0; // visible disk, fades into the hand around it
uniform float outbreak = 0.0;   // 0..1: virus specks on the skin
uniform float mm_per_unit = 1.0;
uniform vec2 offset_mm = vec2(0.0);   // how far the player has travelled over the skin
varying vec2 p_mm;
varying vec2 p_disk;   // position on the plane itself, for the visible disk around the focus

void vertex() { p_disk = VERTEX.xz * mm_per_unit; p_mm = p_disk + offset_mm; }   // plane is authored in XZ, then turned so its normal is +X

vec2 hash2(vec2 p) {
	p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
	return fract(sin(p) * 43758.5453);
}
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

// Height in mm (negative = furrow) and colour variation.
float height(vec2 p, out float pore, out float flake_id) {
	float h = 0.0;
	// Primary furrows: a warped polygon net (the real microrelief of the back of the hand), with
	// some edges deep and some faint, so it never reads as a grid.
	vec2 w = vec2(vn(p / 1.7), vn(p / 1.7 + 5.3)) - 0.5;
	vec2 pv = vec2(p.x * 0.8, p.y * 1.15) / 0.85 + w * 0.9;   // stretched along the hand's long axis
	vec2 v1 = voro_fast(pv);
	float deep = smoothstep(0.2, 0.75, vn(pv * 0.6 + v1.y * 3.0));
	float prim = (1.0 - smoothstep(0.0, 0.16, v1.x)) * (0.35 + 0.65 * deep);
	h -= 0.05 * prim * vis(0.12);
	// Secondary fine furrows inside each polygon.
	vec2 v2 = voro_fast(p / 0.3 + w * 2.0 + 17.0);
	h -= 0.012 * (1.0 - smoothstep(0.0, 0.14, v2.x)) * vis(0.035);
	// Soft domes between furrows.
	h += 0.012 * (vn(p / 0.35) - 0.5) * vis(0.08);
	// The vein: a raised soft ridge that swells a little with each heartbeat.
	float vd = vein_d(p);
	h += (0.35 + 0.08 * heartbeat()) * exp(-vd * vd / 3.2) * vis(0.5);
	// Pores and fine hair follicles, ~1 mm apart.
	vec2 pc = p / 1.1 + 7.7;
	pore = 0.0;
	{
		vec2 n = floor(pc); vec2 f = fract(pc); float md = 9.0;
		for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
			vec2 g = vec2(float(i), float(j)); vec2 r = g + hash2(n + g + 5.0) - f; md = min(md, dot(r, r));
		}
		pore = (1.0 - smoothstep(0.0, 0.0035, md)) * vis(0.03) * smoothstep(0.0004, 0.0016, px_mm);
	}
	h -= 0.03 * pore;
	// Dead skin cells (corneocytes): flat plates ~40 um, each at its own height, overlapping like shingles.
	vec2 v4 = voro_fast(p / 0.04 + 11.0);
	flake_id = v4.y;
	h += (v4.y * 0.0012 + 0.0006 * smoothstep(0.0, 0.12, v4.x)) * vis(0.012);
	return h;
}

// Fine hairs lying on the skin, all combed roughly one way. x: coverage, y: shadow under them.
vec2 hairs(vec2 p) {
	const float C = 3.2;   // mm between follicles
	vec2 q = p / C; vec2 n = floor(q);
	float cov = 0.0; float sh = 0.0;
	float wdt = 0.035;      // hair radius in mm
	for (int j = -1; j <= 1; j++) for (int i = -2; i <= 0; i++) {
		vec2 cell = n + vec2(float(i), float(j));
		vec2 r = hash2(cell + 41.0);
		if (r.y > 0.55) continue;
		vec2 a = (cell + r) * C;
		float ang = 0.25 + 0.5 * (hash2(cell + 7.0).x - 0.5);
		vec2 d = vec2(cos(ang), sin(ang));
		float len = 3.5 + 4.0 * hash2(cell + 3.0).y;
		vec2 ap = p - a;
		float t = clamp(dot(ap, d) / len, 0.0, 1.0);
		vec2 perp = ap - d * t * len;
		perp -= vec2(-d.y, d.x) * 0.5 * t * t * (hash2(cell + 9.0).x - 0.5) * len * 0.3;   // gentle curl
		float rr = wdt * (1.0 - 0.6 * t);
		float aa = max(px_mm * 0.7, 0.002);
		cov = max(cov, 1.0 - smoothstep(rr - aa, rr + aa, length(perp)));
		sh = max(sh, 1.0 - smoothstep(rr, rr * 3.0 + aa, length(perp - vec2(0.03, -0.05))));
	}
	return vec2(cov, sh) * smoothstep(0.0005, 0.004, px_mm) * smoothstep(0.12, 0.05, px_mm);
}

void fragment() {
	float pore; float fid;
	float h0 = height(p_mm, pore, fid);
	// Height gradient by finite differences half a pixel apart in surface space: smooth at every
	// scale (screen-space derivatives step in 2x2 pixel blocks).
	float e = clamp(px_mm * 0.5, 0.00005, 0.05);
	float pd; float fd;
	float hx = height(p_mm + vec2(e, 0.0), pd, fd);
	float hy = height(p_mm + vec2(0.0, e), pd, fd);
	vec2 grad = vec2(hx - h0, hy - h0) / e;
	vec3 nrm_t = normalize(vec3(-grad.x, 1.0, -grad.y));   // tangent space: plane normal is +Y
	NORMAL = normalize((VIEW_MATRIX * MODEL_MATRIX * vec4(nrm_t.x, nrm_t.y, nrm_t.z, 0.0)).xyz);
	if (!FRONT_FACING) NORMAL = -NORMAL;
	float beat = heartbeat();
	vec3 skin = vec3(0.58, 0.36, 0.28) * (1.0 + 0.04 * beat);
	skin *= 1.0 + 0.10 * (fid - 0.5) * vis(0.012);
	skin = mix(skin, vec3(0.47, 0.25, 0.20), smoothstep(0.0, -0.04, h0) * 0.5);
	skin = mix(skin, vec3(0.20, 0.10, 0.08), pore * 0.8);
	float vd = vein_d(p_mm);
	skin = mix(skin, vec3(0.42, 0.36, 0.42), exp(-vd * vd / 2.0) * (0.35 + 0.1 * beat) * vis(0.5));
	vec2 hr = hairs(p_mm);
	skin *= 1.0 - 0.35 * hr.y;
	skin = mix(skin, vec3(0.10, 0.06, 0.04), hr.x);
	// Virus specks after the outbreak: tiny, exaggerated so they read at this scale.
	vec2 vs = p_mm / 0.25;
	vec2 vn2 = floor(vs); vec2 vr = hash2(vn2 + 31.0);
	float speck = (1.0 - smoothstep(0.02, 0.06, length(fract(vs) - vr))) * step(vr.x, 0.18) * outbreak * vis(0.02);
	skin = mix(skin, vec3(0.9, 0.12, 0.06), speck);
	EMISSION = vec3(0.9, 0.1, 0.03) * speck * 0.6;
	ALBEDO = skin;
	ROUGHNESS = mix(0.55, 0.35, hr.x);
	SPECULAR = 0.35;
	BACKLIGHT = vec3(0.35, 0.10, 0.06);
	float r = length(p_disk);
	ALPHA = alpha * (1.0 - smoothstep(radius_mm * 0.55, radius_mm, r));
}
