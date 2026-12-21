// Shared by skin.gdshader (hand scale) and stratum.gdshader (cell scale).
// The back of the hand, from a few centimetres down to single dead skin cells (~40 um flakes).
// Plane in the local YZ plane, normal +X. Surface coordinates in millimetres.
uniform float px_mm = 0.1;      // millimetres per screen pixel at the focus
uniform float alpha = 1.0;
uniform float radius_mm = 30.0; // visible disk, fades into the hand around it
uniform float outbreak = 0.0;   // 0..1: virus specks on the skin
uniform float mm_per_unit = 1.0;
varying vec2 p_mm;

void vertex() { p_mm = VERTEX.xz * mm_per_unit; }   // plane is authored in XZ, then turned so its normal is +X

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
// One family of soft, slightly wavy parallel creases: 1 in a crease, 0 between.
float creases(vec2 p, vec2 d, float spacing, float width, float seed) {
	vec2 nrm = vec2(-d.y, d.x);
	float along = dot(p, d) / (spacing * 6.0);
	float s = dot(p, nrm) / spacing + 0.6 * (vn(vec2(along, seed)) - 0.5) + 0.3 * (vn(p / (spacing * 2.0) + seed) - 0.5);
	float dist = abs(fract(s) - 0.5) * spacing;
	float strength = smoothstep(0.25, 0.6, vn(vec2(floor(s) * 3.7 + seed, along * 0.5)));  // creases fade in and out
	return (1.0 - smoothstep(0.0, width, dist)) * strength;
}

// Height in mm (negative = furrow) and colour variation.
float height(vec2 p, out float pore, out float flake_id) {
	float h = 0.0;
	// Primary lines: three crease families cross into the rhomboid net of the back of the hand.
	float c1 = creases(p, normalize(vec2(1.0, 0.15)), 0.9, 0.11, 1.0);
	float c2 = creases(p, normalize(vec2(0.55, 1.0)), 1.1, 0.10, 5.0);
	float c3 = creases(p, normalize(vec2(-0.6, 1.0)), 1.3, 0.09, 9.0);
	float prim = max(c1, max(c2, c3));
	h -= 0.045 * prim * vis(0.12);
	// Secondary fine creases.
	float c4 = max(creases(p, normalize(vec2(1.0, 0.7)), 0.28, 0.035, 13.0), creases(p, normalize(vec2(-1.0, 0.5)), 0.33, 0.035, 17.0));
	h -= 0.012 * c4 * vis(0.035);
	// Soft domes between creases.
	h += 0.010 * (vn(p / 0.35) - 0.5) * vis(0.08);
	// Pores and fine hair follicles, ~1 mm apart, sitting in crease crossings more often than not.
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
	// Dead skin cells (corneocytes): flat plates ~40 um, each at its own height, so their edges
	// show as fine steps; overlapping like shingles.
	vec2 v4 = voro(p / 0.04 + 11.0);
	flake_id = v4.y;
	float plate = v4.y * 0.0012 + 0.0006 * smoothstep(0.0, 0.08, v4.x);
	h += plate * vis(0.012);
	return h;
}

void fragment() {
	float pore; float fid;
	float h0 = height(p_mm, pore, fid);
	// Height gradient from screen-space derivatives: one height() per pixel instead of three.
	vec2 dpx = dFdx(p_mm); vec2 dpy = dFdy(p_mm);
	float dhx = dFdx(h0); float dhy = dFdy(h0);
	float det = dpx.x * dpy.y - dpx.y * dpy.x;
	vec2 grad = abs(det) > 1e-14 ? vec2(dpy.y * dhx - dpx.y * dhy, -dpy.x * dhx + dpx.x * dhy) / det : vec2(0.0);
	vec3 nrm_t = normalize(vec3(-grad.x, 1.0, -grad.y));   // tangent space: plane normal is +Y
	NORMAL = normalize((VIEW_MATRIX * MODEL_MATRIX * vec4(nrm_t.x, nrm_t.y, nrm_t.z, 0.0)).xyz);
	if (!FRONT_FACING) NORMAL = -NORMAL;
	vec3 skin = vec3(0.58, 0.36, 0.28);
	skin *= 1.0 + 0.10 * (fid - 0.5) * vis(0.012);
	skin = mix(skin, vec3(0.47, 0.25, 0.20), smoothstep(0.0, -0.04, h0) * 0.5);
	skin = mix(skin, vec3(0.20, 0.10, 0.08), pore * 0.8);
	// Virus specks after the outbreak: tiny, exaggerated so they read at this scale.
	vec2 vs = p_mm / 0.25;
	vec2 vn = floor(vs); vec2 vr = hash2(vn + 31.0);
	float speck = (1.0 - smoothstep(0.02, 0.06, length(fract(vs) - vr))) * step(vr.x, 0.18) * outbreak * vis(0.02);
	skin = mix(skin, vec3(0.9, 0.12, 0.06), speck);
	EMISSION = vec3(0.9, 0.1, 0.03) * speck * 0.6;
	ALBEDO = skin;
	ROUGHNESS = 0.55;
	SPECULAR = 0.35;
	BACKLIGHT = vec3(0.35, 0.10, 0.06);
	float r = length(p_mm);
	ALPHA = alpha * (1.0 - smoothstep(radius_mm * 0.55, radius_mm, r));
}
