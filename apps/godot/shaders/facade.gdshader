shader_type spatial;
// The modelled bays of facade.gd (one MultiMesh per part). COLOR: the building's tint, a = random.
// INSTANCE_CUSTOM: the building's ground centre from the street anchor (m), its height and radius.
uniform int part_kind = 0;           // 0 wall, 1 window frames and doors, 2 glass, 3 stone trim, 4 cornice, 5 metalwork as it is
uniform sampler2D t_albedo : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D t_normal : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D t_brick : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D n_brick : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D t_wbrick : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D n_wbrick : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D t_plaster : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D n_plaster : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D t_names : filter_linear_mipmap_anisotropic;   // the real shops' names (signs.gd), two to a row
uniform float alpha = 1.0;
// The name in slot no (1 up), su across and up it, -0.5..0.5 up.
float name_ink(sampler2D t, float no, vec2 su) { float s = floor(no + 0.5) - 1.0; return texture(t, vec2((mod(s, 2.0) + su.x) * 0.5, (floor(s * 0.5) + 0.5 - su.y) / 32.0)).r; }
uniform float near_low = 0.0;   // the same for ordinary heights: they block the view only from lower down
uniform float near_cut = 0.0;
uniform vec2 focus_r = vec2(0.0);    // the focus, metres from the street anchor
uniform vec2 sight = vec2(1.0, 30.0);
uniform vec2 cam_g = vec2(0.0, 1.0);
uniform float unit_m = 1.0;
varying vec3 mp;                     // the bay's own metres (x -3..0, y 0..3)
varying flat vec4 tint;
varying flat float rnd;
varying float up_m;
varying flat vec3 bay_x;              // the bay's own axes in the world (a MultiMesh's fragments do not know their instance)
varying flat vec3 bay_z;
varying flat float broad;             // how much wider than 3 m the bay is
void vertex() {
	mp = VERTEX; tint = COLOR;
	if (part_kind == 7 && VERTEX.y > 3.36 && (int(UV.x) == 6 || int(UV.x) == 4) && fract(COLOR.r * 29.7) < 0.55) { VERTEX = vec3(-1.5, 3.3, -0.2); mp = VERTEX; }   // sign lamps: some shops have them, most do not
	 bay_x = normalize(MODEL_MATRIX[0].xyz); bay_z = normalize(MODEL_MATRIX[2].xyz); broad = length(MODEL_MATRIX[0].xyz) / length(MODEL_MATRIX[1].xyz);
	rnd = fract(sin(dot(vec2(float(INSTANCE_ID) * 0.618, COLOR.a * 97.0), vec2(12.9898, 78.233))) * 43758.5453);   // never from the bay's place in the world: that changes as the view moves, and every window with it
	// The same sinking as building.gdshader: a building between the camera and the person goes whole.
	float drop = 0.86;
	if (near_cut > 0.0) {
		vec2 r = INSTANCE_CUSTOM.xy - focus_r;
		float t = dot(r, cam_g); float side = length(r - cam_g * t);
		float over = INSTANCE_CUSTOM.z + 4.0 - max(t - max(INSTANCE_CUSTOM.w, 16.0) - sight.y, 0.0) * sight.x;
		float cut = mix(near_low, near_cut, smoothstep(45.0, 70.0, INSTANCE_CUSTOM.z)) * smoothstep(4.0, 9.0, t) * smoothstep(0.0, 6.0, over) * (1.0 - smoothstep(0.8, 1.0, side / (max(18.0, 6.0 + sight.y) + max(INSTANCE_CUSTOM.w, 14.0) + 0.45 * t)));
		drop += cut * cut * 420.0;
	}
	VERTEX.y -= drop * length(MODEL_MATRIX[2].xyz) / length(MODEL_MATRIX[1].xyz);   // a bay is stretched to its storey
}
// Stocked shelves, p in metres along and up the wall: runs of the same packet side by side, each run its own width, height,
// colour and label, with the dark gap above them. px is a pixel's size in metres: past it the packets melt into their mean.
vec3 shelves(vec2 p, float seed, vec3 wallc, float px) {
	float pitch = 0.36; float row = floor(p.y / pitch); float y = p.y - row * pitch;
	vec3 mean_c = mix(wallc, vec3(0.19, 0.16, 0.13), 0.6);
	if (y < 0.03) return mix(vec3(0.24, 0.19, 0.14), mean_c, smoothstep(0.02, 0.08, px));
	float sx = p.x + fract(row * 0.37 + seed * 7.0) * 0.6; float run = floor(sx / 0.62); vec2 k = vec2(run + seed * 91.0, row);
	float a = fract(sin(dot(k, vec2(12.99, 78.23))) * 43758.5); float b = fract(a * 57.3); float c = fract(a * 131.7);
	float n = floor(4.0 + 5.0 * b); float w = 0.62 / n; float cell = fract(sx / w); float one = fract(sin((floor(sx / w) + row * 17.0) * 12.9 + seed * 311.0) * 43758.5);
	float tall = (0.15 + 0.15 * c) * (0.96 + 0.06 * one); float top = y - 0.03;
	vec3 back = wallc * 0.32;
	if (one < 0.07 || top > tall) return mix(back, mean_c, smoothstep(0.02, 0.08, px));   // sold out, or the gap above
	vec3 g = a < 0.18 ? vec3(0.50, 0.47, 0.40) : a < 0.32 ? vec3(0.055, 0.075, 0.14) : a < 0.46 ? vec3(0.30, 0.055, 0.04) : a < 0.58 ? vec3(0.05, 0.12, 0.07) : a < 0.72 ? vec3(0.34, 0.24, 0.14) : a < 0.84 ? vec3(0.42, 0.29, 0.07) : vec3(0.09, 0.085, 0.08);
	float side = abs(cell - 0.5) * 2.0; float v = top / tall;
	if (b > 0.45) g *= 0.45 + 0.65 * sqrt(max(1.0 - side * side, 0.0));   // tins and jars are round, boxes flat
	else g *= 0.92 + 0.12 * one;
	if (v > 0.22 && v < 0.68 && side < (b > 0.45 ? 2.0 : 0.76)) g = mix(g, dot(g, vec3(0.33)) > 0.25 ? vec3(0.16, 0.05, 0.04) : vec3(0.48, 0.45, 0.38), 0.72);
	if (v > 0.40 && v < 0.50 && side < 0.55) g *= 0.45;                   // a line of print
	if (b > 0.45 && v > 0.90) g = vec3(0.30, 0.29, 0.27);                 // the lid
	g *= mix(1.0, 0.25, smoothstep(0.86, 1.0, side)) * (0.72 + 0.28 * smoothstep(0.0, 0.12, v));
	return mix(g, mean_c, smoothstep(0.02, 0.08, px));
}

// Edges as wide as a pixel (w), so nothing drawn in the glass snaps from one side of a pixel to the other as the view moves.
float edge(float x, float at, float w) { return clamp((x - at) / max(w, 1e-5) + 0.5, 0.0, 1.0); }
// A stripe from lo to hi of every unit of x; past a unit a pixel it is its own mean.
float stripe(float x, float lo, float hi, float w) { float f = fract(x); return mix(edge(f, lo, w) - edge(f, hi, w), hi - lo, smoothstep(0.35, 0.9, w)); }
float hsh(float x) { return fract(sin(x) * 437.5); }
#include "shop_rooms.gdshaderinc"
// The other side of the street in the pane, where the reflected ray meets it: cars at the kerb, trees, then houses with shops
// below, rows of windows and a cornice under the sky. rw: the ray in the world; dw: its change over a pixel; at: the point on
// the wall (m along, m up); seed: the pane, each hung a hair out of true and old glass not quite flat.
vec3 mirrored(vec3 rw, vec3 dw, vec2 at, float seed) {
	vec3 r = vec3(dot(rw, bay_x), rw.y, max(dot(rw, bay_z), 0.05));
	r.x += 0.020 * (hsh(seed * 7.1 + 1.0) - 0.5) + 0.004 * sin(at.y * 4.1 + seed * 40.0 + 1.3 * sin(at.x * 2.3)); r.y += 0.030 * (hsh(seed * 3.7 + 2.0) - 0.5) + 0.004 * sin(at.x * 3.7 + seed * 60.0);
	float far_ = 19.0 / r.z; vec2 h = at + r.xy * far_; h.x += hsh(seed + 0.7) * 300.0;
	float w = 0.03 + length(dw) * far_ * (1.0 + abs(r.x) / r.z);
	float i = floor(h.x / 7.5); float hs = hsh(i + 7.3); float top = 13.0 + 6.0 * hsh(i + 1.9);
	vec3 brick = hs < 0.35 ? vec3(0.30, 0.13, 0.085) : hs < 0.6 ? vec3(0.42, 0.37, 0.29) : hs < 0.8 ? vec3(0.21, 0.10, 0.075) : vec3(0.34, 0.31, 0.29);
	float wx = h.x / 2.5; float wy = (h.y - 4.2) / 3.2;
	float frame_ = stripe(wx, 0.24, 0.76, w / 2.5) * stripe(wy, 0.10, 0.80, w / 3.2); float pane = stripe(wx, 0.30, 0.70, w / 2.5) * stripe(wy, 0.15, 0.74, w / 3.2);
	vec3 c = mix(mix(brick, vec3(0.42, 0.39, 0.34), frame_), vec3(0.05, 0.065, 0.08) + 0.10 * hsh(floor(wx) + 3.0 * floor(wy)), pane);
	c = mix(c, vec3(0.40, 0.36, 0.30) * (0.4 + hs), edge(h.y, top - 0.8, w));   // the cornice
	vec3 shop_ = hs < 0.3 ? vec3(0.03, 0.08, 0.06) : hs < 0.5 ? vec3(0.22, 0.03, 0.025) : hs < 0.75 ? vec3(0.05, 0.05, 0.055) : vec3(0.42, 0.38, 0.30);
	vec3 low = mix(shop_, vec3(0.10, 0.10, 0.10), stripe(h.x / 2.5, 0.10, 0.90, w / 2.5) * edge(h.y, 0.6, w) * (1.0 - edge(h.y, 2.7, w)));
	c = mix(low, c, edge(h.y, 3.6, w)); c = mix(vec3(0.27, 0.26, 0.245), c, edge(h.y, 0.0, w));
	vec3 sky = mix(vec3(0.74, 0.80, 0.86), vec3(0.30, 0.47, 0.72), clamp(rw.y * 1.3, 0.0, 1.0));
	c = mix(c, sky, edge(h.y, top, w));
	vec2 tq = at + r.xy * far_ * 0.74 + vec2(hsh(seed + 0.7) * 300.0, 0.0); float ti = floor(tq.x / 9.0);   // a tree each nine metres or so
	vec2 te = vec2((fract(tq.x / 9.0) - 0.5) * 9.0 + 2.0 * (hsh(ti) - 0.5), tq.y - 6.4 - hsh(ti + 4.0));
	float leaf = texture(t_plaster, tq * 0.21).g; float crown = 1.0 - smoothstep(0.55, 1.05, length(te / vec2(3.0, 2.7)));
	c = mix(c, mix(vec3(0.035, 0.055, 0.020), vec3(0.13, 0.18, 0.055), smoothstep(-1.5, 2.2, te.y)), 0.92 * smoothstep(0.50, 0.62, leaf + 0.22 * crown) * step(0.01, crown));
	c = mix(c, vec3(0.07, 0.06, 0.05), (1.0 - edge(abs(te.x), 0.16, w)) * (1.0 - edge(te.y, -1.2, w)) * edge(tq.y, 0.0, w));
	vec2 cq = at + r.xy * far_ * 0.56 + vec2(hsh(seed + 0.7) * 300.0, 0.0); float ci = floor(cq.x / 5.6); float cx = (fract(cq.x / 5.6) - 0.5) * 5.6; float cr = hsh(ci + 3.1);
	vec3 paint_ = cr < 0.35 ? vec3(0.03) : cr < 0.6 ? vec3(0.42, 0.43, 0.44) : cr < 0.8 ? vec3(0.09, 0.12, 0.19) : vec3(0.25, 0.05, 0.04);
	float body = (1.0 - edge(abs(cx), 2.2, w + 0.1)) * edge(cq.y, 0.25, w) * (1.0 - edge(cq.y, 0.92, w)); float roof_ = (1.0 - edge(abs(cx) + max(cq.y - 0.9, 0.0) * 0.9, 1.5, w + 0.1)) * edge(cq.y, 0.90, w) * (1.0 - edge(cq.y, 1.45, w));
	c = mix(c, paint_, body); return mix(c, mix(vec3(0.05, 0.06, 0.07), paint_, edge(cq.y, 1.36, w)), roof_);
}

// The sides of a window's recess see half the sky at most, and dirt keeps there: darker than what faces the street.
float recess(vec3 n, mat4 view) { return mix(1.0, 0.58, smoothstep(0.55, 0.95, abs(dot(n, normalize((view * vec4(bay_x, 0.0)).xyz))))); }

void fragment() {
	if (alpha < 0.999 && alpha < fract(52.9829189 * fract(dot(FRAGCOORD.xy, vec2(0.06711056, 0.00583715))))) discard;
	vec3 wall = tint.rgb; float a = tint.a;
	vec4 tx = texture(t_albedo, UV);
	ROUGHNESS = 0.85; SPECULAR = 0.4;
	if (part_kind == 0) {
		int kind = wall.r - wall.b > 0.12 ? 1 : (fract(a * 3.91) < 0.4 ? 2 : 3);
		vec2 uv = vec2(mp.x, -mp.y); vec3 s; vec3 n;
		if (kind == 1) { s = texture(t_brick, uv).rgb / vec3(0.251, 0.166, 0.104); n = texture(n_brick, uv).rgb; }
		else if (kind == 2) { s = texture(t_wbrick, uv).rgb / vec3(0.723, 0.683, 0.656); s = mix(vec3(1.0), s, 0.45); n = texture(n_wbrick, uv).rgb; }
		else { s = texture(t_plaster, uv / 3.0).rgb / vec3(0.679, 0.653, 0.630); n = texture(n_plaster, uv / 3.0).rgb; }
		// Pale brick has pale joints; and once a course is no bigger than a pixel or two the wall is its own mean, not a sparkle.
		float cp = length(fwidth(uv)); float far_ = smoothstep(0.012, 0.05, cp);
		s = mix(vec3(1.0), s, (kind == 1 ? mix(0.95, 0.5, smoothstep(0.30, 0.55, wall.g)) : 1.0) * (1.0 - 0.75 * far_)); n = mix(n, vec3(0.5, 0.5, 1.0), far_);
		// Rain streaks and soot: under the sills, and a slow change along the wall.
		vec3 grime = tx.rgb / vec3(0.42, 0.18, 0.09);
		// City paint is never white: pale walls are duller, warmer, and darker in long streaks where the rain runs.
		float white_ = smoothstep(0.30, 0.55, wall.g); float soot = texture(t_plaster, vec2(mp.x * 0.45 + a * 7.0, mp.y * 0.05)).g;
		wall *= mix(vec3(1.0), vec3(0.80, 0.765, 0.70) * mix(0.74, 1.06, smoothstep(0.45, 0.80, soot)), white_);
		ALBEDO = wall * s * mix(vec3(1.0), clamp(grime, 0.6, 1.3), 0.6);
		NORMAL_MAP = n;
		TANGENT = normalize(bay_x); TANGENT = normalize((VIEW_MATRIX * vec4(TANGENT, 0.0)).xyz);
		BINORMAL = normalize((VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
	} else if (part_kind == 1) {
		float l = dot(tx.rgb, vec3(0.333));
		vec3 pale = vec3(0.42, 0.39, 0.335) * clamp(0.75 + l * 6.0, 0.7, 1.15);
		vec3 green = vec3(0.035, 0.07, 0.05) * clamp(0.6 + l * 14.0, 0.6, 1.6);
		float pick = fract(a * 23.0);
		ALBEDO = pick < 0.55 ? pale : pick < 0.78 ? mix(wall, vec3(0.40, 0.36, 0.30), 0.6) * clamp(0.75 + l * 6.0, 0.7, 1.15) : (pick < 0.88 ? green : tx.rgb);
		NORMAL_MAP = texture(t_normal, UV).rgb; ROUGHNESS = 0.7; SPECULAR = 0.25; ALBEDO *= recess(NORMAL, VIEW_MATRIX); ALBEDO *= mix(1.0, 0.66, smoothstep(0.03, -0.16, mp.z));
		// Old paint: greyer and streaked where rain runs, dirt on the ledges.
		float run_ = texture(t_plaster, vec2(mp.x * 1.3, mp.y * 0.22)).g; ALBEDO *= mix(0.72, 1.08, smoothstep(0.35, 0.8, run_)) * mix(1.0, 0.78, clamp(normalize((INV_VIEW_MATRIX * vec4(NORMAL, 0.0)).xyz).y, 0.0, 1.0));
	} else if (part_kind == 2) {
		// The room behind the glass: a blind part-way down, curtains to the sides, or dark; seen 20 cm in.
		vec3 nx = normalize((VIEW_MATRIX * vec4(bay_x, 0.0)).xyz);
		vec3 uy = normalize((VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
		vec3 nz = normalize(cross(nx, uy));
		vec2 slip = -vec2(dot(VIEW, nx), dot(VIEW, uy)) / max(abs(dot(VIEW, nz)), 0.15);
		vec2 q = mp.xy + slip * 0.18; float px = length(fwidth(mp.xy));
		float lit = step(0.84, fract(rnd * 9.1));
		// A room 3 m wide and 3.4 deep, by ray: daylight falls off into it; a picture, a door or a bookcase on the far wall.
		vec2 rm = vec2((slip.x > 0.0 ? 0.0 : -3.0) - mp.x, (slip.y > 0.0 ? 2.9 : 0.05) - mp.y) / (slip + 1e-4 * sign(slip + 1e-6));
		float dp = min(3.4, min(rm.x, rm.y)); vec2 hp = mp.xy + slip * dp; float kind_r = fract(rnd * 23.7);
		vec3 paper = kind_r < 0.35 ? vec3(0.62, 0.58, 0.50) : kind_r < 0.6 ? vec3(0.42, 0.47, 0.46) : kind_r < 0.8 ? vec3(0.55, 0.40, 0.29) : vec3(0.60, 0.60, 0.58);
		vec3 room;
		if (dp >= 3.39) {
			room = paper; vec2 w2 = vec2(hp.x + 1.5, hp.y); float side_r = fract(rnd * 41.0) - 0.5;
			if (kind_r < 0.4) { vec2 e = abs(w2 - vec2(side_r, 1.65)) - vec2(0.42, 0.30); if (max(e.x, e.y) < 0.0) room = max(e.x, e.y) > -0.04 ? vec3(0.06, 0.04, 0.03) : mix(vec3(0.20, 0.30, 0.38), vec3(0.45, 0.34, 0.20), smoothstep(1.45, 1.75, w2.y + 0.05 * sin(w2.x * 19.0))); }
			else if (kind_r < 0.7) { if (abs(w2.x - side_r) < 0.62 && w2.y < 2.0) { float fine = smoothstep(0.012, 0.035, px); float bk = fract(sin(dot(floor(vec2(w2.x * 26.0, w2.y / 0.33)) + rnd * 57.0, vec2(12.99, 78.23))) * 43758.5); room = fract(w2.y / 0.33) < 0.68 + 0.2 * bk ? 0.06 + 0.32 * fract(vec3(bk * 7.0, bk * 13.0, bk * 29.0)) * vec3(1.0, 0.75, 0.6) : vec3(0.05, 0.035, 0.025); if (fract(w2.y / 0.33) < 0.08) room = vec3(0.16, 0.09, 0.05); room = mix(room, vec3(0.16, 0.12, 0.10), fine); } }
			else if (abs(w2.x - side_r) < 0.42 && w2.y < 2.05) room = vec3(0.50, 0.48, 0.44) * (max(abs(abs(w2.x - side_r) - 0.2) - 0.13, abs(fract(w2.y) - 0.5) - 0.36) < 0.0 ? 0.85 : 1.0);
			if (w2.y < 0.75 && abs(w2.x + side_r) < 0.9) room = mix(vec3(0.20, 0.10, 0.08), vec3(0.12, 0.16, 0.18), step(0.5, fract(rnd * 61.0)));   // a sofa's back
		} else if (dp == rm.y) room = slip.y > 0.0 ? vec3(0.62) : vec3(0.24, 0.15, 0.09) * (0.8 + 0.4 * step(0.5, fract(hp.x * 4.0)));
		else room = paper * 0.7;
		room *= mix(0.42, 0.13, dp / 3.4) + lit * vec3(0.45, 0.32, 0.17);
		float side = abs(q.x + 1.5);
		if (fract(rnd * 5.9) < 0.55) { float cr = fract(rnd * 71.0); vec3 cloth = (cr < 0.5 ? vec3(0.40, 0.385, 0.35) : cr < 0.65 ? vec3(0.22, 0.12, 0.10) : cr < 0.8 ? vec3(0.20, 0.22, 0.23) : vec3(0.27, 0.23, 0.15)) * 0.72 * (0.70 + (0.20 * sin(q.x * 42.0 + 1.6 * sin(q.x * 9.0 + rnd * 30.0)) + 0.10 * sin(q.x * 97.0)) * (1.0 - smoothstep(0.03, 0.08, px)));
			room = mix(room, cloth, edge(side, 0.42 + 0.3 * fract(rnd * 17.0), px)); }
		if (fract(rnd * 3.3) < 0.42) { float br = fract(rnd * 83.0); vec3 slats = (br < 0.45 ? vec3(0.34, 0.33, 0.30) : br < 0.8 ? vec3(0.36, 0.29, 0.18) : vec3(0.17, 0.10, 0.06)) * (0.80 + 0.20 * stripe(q.y * 18.0, 0.25, 1.0, px * 18.0));
			room = mix(room, slats, edge(q.y, mix(0.7, 2.3, fract(rnd * 7.7)), px)); }
		float pot = fract(rnd * 97.0);   // a plant on some sills
		if (pot < 0.28) { vec2 pq = mp.xy + slip * 0.08 - vec2(-1.75 + 0.5 * pot / 0.28, 0.98); float lf = 0.15 + 0.07 * sin(atan(pq.y, pq.x) * 9.0 + rnd * 40.0);
			if (length(pq - vec2(0.0, 0.12)) < lf) room = vec3(0.030, 0.052, 0.018) * (0.5 + 3.0 * max(pq.y, 0.0)) * (0.7 + 0.5 * sin(atan(pq.y, pq.x) * 27.0)); else if (abs(pq.x) < 0.08 && pq.y < 0.0 && pq.y > -0.16) room = vec3(0.15, 0.07, 0.045) * (1.0 - 4.0 * abs(pq.x)); }
		// The street and sky opposite, mirrored in the pane: a skyline of dark blocks under a pale sky.
		vec3 rw = (INV_VIEW_MATRIX * vec4(reflect(-VIEW, NORMAL), 0.0)).xyz;
		float sash = rnd + 0.37 * step(1.62, mp.y);   // the two sashes hang apart
		vec3 mir = mirrored(rw, fwidth(rw), vec2(mp.x, 8.0 + mp.y), sash);
		float fr = 0.14 + 0.80 * pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 2.6);
		ALBEDO = room * (1.0 - fr); EMISSION = room * lit * 0.4 + mir * fr * 1.05; ROUGHNESS = 0.12; SPECULAR = 0.02;   // its reflection is the one drawn above
	} else if (part_kind == 3) {
		float l = dot(tx.rgb, vec3(0.333));
		ALBEDO = mix(wall, vec3(0.40, 0.365, 0.31), 0.55) * clamp(0.55 + l * 2.6, 0.55, 1.25) * recess(NORMAL, VIEW_MATRIX);
		NORMAL_MAP = texture(t_normal, UV).rgb;
	} else if (part_kind == 4) {
		float l = dot(tx.rgb, vec3(0.333)); float pick = fract(a * 11.0);
		vec3 stone = mix(wall, vec3(0.46, 0.43, 0.38), 0.6);
		ALBEDO = pick < 0.4 ? tx.rgb * 1.6 : stone * clamp(0.75 + l * 7.0, 0.7, 1.2);
		NORMAL_MAP = texture(t_normal, UV).rgb;
	} else if (part_kind == 6) {   // rooftop pieces, by UV.x: tank staves, black steel, tarred cap, galvanised sheet, rendered wall
		int k = int(UV.x);
		float grain = fract(sin(dot(floor(vec2(atan(mp.x, mp.z) * 9.0, 0.0)), vec2(12.99, 78.23)) + a) * 43758.5);
		float wear = 0.8 + 0.4 * fract(sin(dot(floor(mp * 3.0), vec3(12.9, 78.2, 37.7)) + rnd) * 43758.5);
		ALBEDO = k == 0 ? vec3(0.17, 0.115, 0.075) * (0.7 + 0.6 * grain) : k == 1 ? vec3(0.045, 0.045, 0.048) : k == 2 ? vec3(0.09, 0.08, 0.075)
			: k == 3 ? (rnd < 0.30 ? vec3(0.20, 0.205, 0.205) : rnd < 0.50 ? vec3(0.21, 0.19, 0.155) : rnd < 0.68 ? vec3(0.085, 0.088, 0.092) : rnd < 0.84 ? vec3(0.11, 0.13, 0.115) : vec3(0.17, 0.10, 0.06)) * (0.93 + 0.14 * wear * 0.5) * (1.0 - 0.45 * step(0.55, fract(mp.y * 9.0)) * step(abs(mp.x), 0.6) * step(mp.y, 1.1)) : mix(wall, vec3(0.30, 0.29, 0.27), 0.5);
		if (k == 3) {   // years in the rain: rust runs down from the seams, soot lies low on the sides and in patches on top
			float blot = texture(t_plaster, vec2(mp.x + mp.z, mp.y * 0.35) * 0.6 + rnd * 7.0).g; float rust = smoothstep(0.55, 0.80, blot) * (rnd < 0.84 ? 0.22 : 0.9);
			ALBEDO = mix(ALBEDO, vec3(0.13, 0.058, 0.028), 0.75 * rust) * mix(0.55, 1.0, smoothstep(0.1, 0.7, mp.y)) * (0.75 + 0.45 * blot);
		}
		ROUGHNESS = k == 3 ? 0.78 : 0.85; SPECULAR = 0.3;
	if (part_kind == 6 && int(UV.x) == 5) {   // front steps (roof_part "stoop"): brownstone, or cast concrete, in blocks
			vec3 stone = rnd < 0.62 ? vec3(0.185, 0.112, 0.076) : vec3(0.235, 0.215, 0.185); vec3 ns = normalize((VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz); float top_ = smoothstep(0.6, 0.8, dot(NORMAL, ns));
			vec2 sp = mix(vec2(mp.x + mp.z * 0.8, mp.y), mp.xz, top_); float px = length(fwidth(sp)); float stepn = floor((mp.y + 0.002) / 0.19 - 0.02);
			float big = texture(t_plaster, sp * 0.33 + rnd * 7.0).g; float mid_ = texture(t_plaster, sp * 1.3 + 0.3).g; float fine = texture(t_plaster, sp * 5.0).g;
			vec3 g = stone * (0.42 + 0.50 * big + 0.42 * mid_ + 0.28 * fine);
			float nose = 0.745 + 0.29 * (0.76 - mp.y) / 0.19 - mp.z;      // metres back from the edge of this tread
			float worn_ = smoothstep(0.75, 0.15, abs(mp.x + 1.5));         // where the feet go
			g *= mix(1.0, mix(1.0, 0.52, smoothstep(0.10, 0.29, nose)) + 0.20 * worn_ * smoothstep(0.24, 0.10, nose), top_);   // dirt in the angle, wear in front of it
			float h = mp.y - stepn * 0.19; float crisp = (1.0 - edge(abs(nose), 0.016, px)) * smoothstep(0.140, 0.152, h);
			g = mix(g, stone * 1.75 + 0.05, 0.62 * crisp * (0.55 + 0.45 * mid_));                                              // the nosing, rubbed pale
			g *= 1.0 - 0.58 * (1.0 - top_) * smoothstep(0.085, 0.148, h) * (1.0 - smoothstep(0.148, 0.153, h));               // the shadow it throws on the riser
			float jx = abs(mp.x + 1.5 + (mod(stepn, 2.0) - 0.5) * 0.62); float joint = 1.0 - edge(jx, 0.0035, px); g *= 1.0 - 0.62 * joint;
			float wet = smoothstep(0.52, 0.74, texture(t_plaster, vec2(sp.x * 0.9 + rnd, sp.y * 0.12)).g) * (1.0 - top_); g *= 1.0 - 0.35 * wet; g = mix(g, vec3(0.075, 0.068, 0.056), 0.55 * smoothstep(0.20, 0.0, mp.y));   // runs, and the street's splash
			float gum = 1.0 - smoothstep(0.012, 0.016, length(fract(sp * 2.7 + rnd) - 0.5) / 2.7 + 0.03 * step(hsh(dot(floor(sp * 2.7 + rnd), vec2(3.1, 7.7))), 0.8)); g *= 1.0 - 0.5 * gum * top_;
			ALBEDO = g; ROUGHNESS = clamp(0.96 - 0.22 * worn_ * top_ - 0.12 * crisp + 0.1 * (fine - 0.6), 0.6, 1.0); SPECULAR = 0.25;
		}
	} else if (part_kind == 7) {   // shop fronts (facade.gd _shop_mesh). COLOR: r the shop, g which half of its sign
		int k = int(UV.x); float id = tint.r; vec3 q3 = fract(vec3(id * 47.3, id * 91.7, id * 13.1));
		vec3 paint = q3.x < 0.22 ? vec3(0.026, 0.062, 0.048) : q3.x < 0.42 ? vec3(0.10, 0.018, 0.016) : q3.x < 0.6 ? vec3(0.028, 0.046, 0.100) : q3.x < 0.8 ? vec3(0.078, 0.080, 0.086) : vec3(0.42, 0.39, 0.32);
		float worn = 0.85 + 0.3 * texture(t_plaster, mp.xy / 1.7).g;
		ROUGHNESS = 0.50 + 0.34 * texture(t_plaster, mp.xy / 0.9 + id * 5.0).g; SPECULAR = 0.24;   // old gloss paint: more and the low sun bleaches every sign
		// Shade gathers under the cornice and in the corner by the pavement; feet and rain leave dirt low down.
		float tuck = 1.0 - 0.45 * smoothstep(3.06, 3.20, mp.y) * step(mp.y, 3.21) - 0.40 * smoothstep(2.50, 2.62, mp.y) * step(mp.y, 2.625);
		worn *= tuck * mix(0.62, 1.0, smoothstep(0.0, 0.35, mp.y));
		// Little sky reaches into the frame: darker towards the glass, on its cheeks and under its head.
		if (k == 0 || k == 5) worn *= mix(1.0, 0.50, smoothstep(0.03, -0.12, mp.z) * step(mp.y, 2.7)) * mix(1.0, recess(NORMAL, VIEW_MATRIX), step(mp.z, 0.04)) * mix(1.0, 0.72, smoothstep(1.7, 2.6, mp.y) * step(mp.z, 0.0) * step(mp.y, 2.7));
		if (k == 0) {
			// Joinery under old gloss, or painted steel: the grain runs along each piece and stands in both its colour and its
			// shine; the planed edges are rubbed bright, brightest where they look up. Shade never takes it all the way to black.
			bool upright = mp.y > 0.60 && mp.y < 2.56; vec2 gv = upright ? vec2(mp.x * 7.0, mp.y * 0.35) : vec2(mp.x * 0.35, mp.y * 7.0);
			float grain = texture(t_plaster, gv + id * 3.0).g; float fine = texture(t_plaster, gv * vec2(3.1, 3.1) + 0.37).g; float wood = q3.y < 0.4 ? 0.35 : 1.0;
			float fade = 1.0 - smoothstep(0.010, 0.030, length(fwidth(mp.xy)));
			vec3 nb = vec3(dot(NORMAL, normalize((VIEW_MATRIX * vec4(bay_x, 0.0)).xyz)), dot(NORMAL, normalize((VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz)), dot(NORMAL, normalize((VIEW_MATRIX * vec4(bay_z, 0.0)).xyz)));
			float bevel = 1.0 - smoothstep(0.80, 0.93, max(abs(nb.x), max(abs(nb.y), abs(nb.z))));
			float chips = smoothstep(0.66, 0.78, fine) * smoothstep(0.55, 0.05, mp.y) * wood;
			ALBEDO = paint * max(worn, 0.62) * (1.0 + (0.75 * (grain - 0.65) + 0.55 * (fine - 0.65)) * wood * fade);
			ALBEDO = mix(ALBEDO, paint * 1.35 + 0.035, bevel * (0.45 + 0.35 * nb.y)); ALBEDO = mix(ALBEDO, vec3(0.26, 0.20, 0.14), 0.6 * chips * fade);
			ALBEDO = mix(ALBEDO, vec3(0.10, 0.09, 0.075), 0.35 * smoothstep(0.30, 0.0, mp.y));
			ROUGHNESS = clamp(mix(0.30, 0.42, wood) + 0.55 * (1.0 - grain) * wood + 0.30 * (fine - 0.6) - 0.10 * bevel, 0.22, 0.85); SPECULAR = 0.38;
		}
		else if (k == 2) {
			// One sign over the shop's two bays, or a smaller one over a single bay.
			// The lettering keeps its own proportions: its slot is 16 : 1, laid over the board (3 or 6 m, as wide as the bays are
			// stretched) so the words fill it, or as high as the board is, whichever comes first.
			float half_ = tint.g; float board = (half_ > 0.9 ? 3.0 : 6.0) * broad; float share = (floor(tint.a * 8.0) + 1.0) / 8.0;
			float slot = min(7.2, 0.86 * board / share); vec2 su = vec2(((mp.x + (half_ > 0.25 && half_ < 0.9 ? 6.0 : 3.0)) * broad - board * 0.5) / slot + 0.5, (mp.y - 2.95) / (slot / 16.0));
			float ink = 0.0; float on_slot = step(abs(su.x - 0.5), 0.498);
			vec2 sq = vec2(clamp(su.x, 0.002, 0.998), clamp(su.y, -0.47, 0.47));   // held inside its row: a jump at the edge would dot a line there
			ink = tint.b > 0.002 ? name_ink(t_names, tint.b * 256.0, sq) : textureGrad(t_albedo, vec2(sq.x, (floor(q3.y * 16.0) + 0.5 - sq.y) / 16.0), dFdx(su) * vec2(1.0, 0.0625), dFdy(su) * vec2(1.0, 0.0625)).r;
			ink *= on_slot * step(abs(su.y), 0.46) * step(0.7, dot(NORMAL, (VIEW_MATRIX * vec4(bay_z, 0.0)).xyz));
			vec3 face = q3.z < 0.35 ? paint * 1.2 : q3.z < 0.7 ? vec3(0.55, 0.52, 0.45) : paint.brg * 1.4 + 0.02;
			vec3 letters = dot(face, vec3(0.33)) > 0.25 ? vec3(0.05, 0.03, 0.03) : (q3.z < 0.2 ? vec3(0.75, 0.55, 0.22) : vec3(0.85, 0.83, 0.76));
			// A moulding round the board, lit along its top edge and dark along its foot; the letters stand off it and shade it.
			float rim = smoothstep(0.195, 0.232, abs(mp.y - 2.95)); vec2 dq = vec2(clamp(su.x - 0.02 / slot, 0.002, 0.998), clamp(su.y + 0.024 * 16.0 / slot, -0.47, 0.47)); float cast_ = tint.b > 0.002 ? name_ink(t_names, tint.b * 256.0, dq) * on_slot : 0.0;
			ALBEDO = mix(face * worn * (1.0 - 0.45 * cast_), face * worn * (mp.y > 2.95 ? 1.45 : 0.45), rim); ALBEDO = mix(ALBEDO, letters, ink); ROUGHNESS = mix(ROUGHNESS, 0.42, ink);
		} else if (k == 3) {
			vec3 cloth = q3.y < 0.3 ? vec3(0.03, 0.10, 0.06) : q3.y < 0.55 ? vec3(0.22, 0.03, 0.03) : q3.y < 0.75 ? vec3(0.03, 0.05, 0.14) : vec3(0.05);
			ALBEDO = q3.z < 0.5 ? mix(cloth, vec3(0.62, 0.59, 0.52), step(0.5, fract(mp.x / 0.375))) : cloth; ALBEDO *= worn * 1.1; ROUGHNESS = 0.95;
			BACKLIGHT = ALBEDO * 0.35;
		} else if (k == 4) { ALBEDO = vec3(0.08); ROUGHNESS = 0.35; }
		else if (k == 5) { ALBEDO = mix(vec3(0.20, 0.19, 0.18), paint * 1.6, step(0.5, q3.y)) * worn * (1.0 - 0.45 * step(0.94, max(fract(mp.x / 0.3), fract(mp.y / 0.15 + 0.5 * step(0.5, fract(mp.x / 0.6)) * 0.0)))); ROUGHNESS = 0.4; }
		else if (k == 6) { ALBEDO = paint.g > 0.2 ? vec3(0.020, 0.040, 0.032) : paint; ROUGHNESS = 0.4; }   // enamel: over a pale front the shades are dark green
		else if (k == 7) {   // the tall sign: the name runs up it, lit from inside
			float side = dot(NORMAL, (VIEW_MATRIX * vec4(bay_x, 0.0)).xyz); float slot = min(4.8, 2.07 * 8.0 / (floor(tint.a * 8.0) + 1.0)); vec2 su = vec2((mp.y - 4.75) / slot + 0.5, (mp.z - 0.59) / (slot / 16.0) * sign(side));
			float ink = abs(side) > 0.7 && abs(su.y) < 0.5 && su.x > 0.0 && su.x < 1.0 ? name_ink(t_names, tint.b * 256.0, su) : 0.0;
			vec3 glow = q3.z < 0.3 ? vec3(0.95, 0.22, 0.12) : q3.z < 0.55 ? vec3(0.95, 0.80, 0.45) : vec3(0.92, 0.92, 0.88);
			ALBEDO = mix(paint * worn, glow, ink); EMISSION = glow * ink * 0.35;
		}
		else {
			// Behind the glass: goods on a low shelf in the window, then a lit room with stocked shelves, by ray.
			vec3 nx = normalize((VIEW_MATRIX * vec4(bay_x, 0.0)).xyz);
			vec3 uy = normalize((VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz); vec3 nz = normalize(cross(nx, uy));
			vec2 slip = -vec2(dot(VIEW, nx), dot(VIEW, uy)) / max(abs(dot(VIEW, nz)), 0.06);
			float px = length(fwidth(mp.xy)); int kind = int(mod(floor(tint.a * 128.0), 16.0));
			vec2 p0 = vec2((mp.x + (tint.g > 0.25 && tint.g < 0.9 ? 6.0 : 3.0)) * broad, mp.y); float wide = (tint.g > 0.9 ? 3.0 : 6.0) * broad;
			vec2 tm = vec2((slip.x > 0.0 ? wide : 0.0) - p0.x, (slip.y > 0.0 ? 3.0 : 0.05) - p0.y) / (slip + 1e-4 * sign(slip + 1e-6));
			float far_wall = kind == R_LAUNDRY ? 2.9 : kind == R_TILE ? 3.1 : kind == R_BOUTIQUE || kind == R_SALON ? 3.7 : kind == R_CAFE ? 3.4 : kind == R_DINING ? 5.2 : 4.4;
			float dep = min(far_wall, min(tm.x, tm.y)); vec2 hit = p0 + slip * dep; float pd = px * (1.0 + 0.35 * dep);   // a pixel is bigger the further in
			vec3 wallc = mix(vec3(0.42, 0.37, 0.30), vec3(0.33, 0.24, 0.16), q3.y); vec3 room; bool cool = kind == R_LAUNDRY || kind == R_GROCERY;
			if (dep >= far_wall - 0.01) room = room_wall(kind, hit, id, wallc, pd);
			else if (dep == tm.y && slip.y > 0.0) {   // the ceiling: tubes in rows in the laundry and the grocery, spots elsewhere
				vec2 cq = vec2(fract(hit.x / 1.5) - 0.5, fract(dep / 1.15) - 0.5) * vec2(1.5, 1.15);
				room = cool ? vec3(0.60, 0.63, 0.64) + vec3(2.3, 2.6, 2.75) * (1.0 - edge(abs(cq.y), 0.055, pd)) * (1.0 - edge(abs(cq.x), 0.62, pd)) : vec3(0.27, 0.225, 0.175) + vec3(2.6, 1.9, 1.15) * (1.0 - edge(length(cq), 0.060, pd));
			} else if (dep == tm.y) {
				float sq_ = mod(floor(hit.x / 0.45) + floor(dep / 0.45), 2.0); vec3 tiled = mix(vec3(0.44, 0.46, 0.46), kind == R_LAUNDRY ? vec3(0.13, 0.20, 0.27) : vec3(0.36, 0.35, 0.33), sq_);
				room = cool || kind == R_CAFE ? mix(tiled, vec3(0.34), melt(0.45, pd)) : mix(vec3(0.19, 0.115, 0.065), vec3(0.27, 0.255, 0.24), step(0.5, q3.z)) * (0.82 + 0.3 * hsh(floor(hit.x / 0.16)));
			} else room = room_wall(kind, vec2(dep + 0.31, hit.y), id + 0.31, wallc, pd * 1.6) * 0.82;   // the side walls are fitted out too
			float md = mid_at(kind);
			if (md < dep) { vec4 m = room_mid(kind, p0 + slip * md, id, px * (1.0 + 0.35 * md)); room = mix(room * mix(1.0, 0.72, step(0.5, m.a)), m.rgb, m.a); if (m.a > 0.5) dep = md; }
			// Daylight by the window, a dip behind it, the room's own light further in: a lit shop is not a cave.
			room *= mix(1.0, 0.62, smoothstep(0.0, 1.4, dep)) * mix(1.0, 0.82, smoothstep(2.0, 5.2, dep)) * mix(0.70, 1.0, smoothstep(0.0, 1.3, hit.y));
			if (!cool) room += vec3(0.16, 0.095, 0.040) * exp(-2.4 * max(3.0 - hit.y, 0.0)) * step(0.3, dep);   // the lamps' glow under the ceiling
			// What stands in the window is round: bottles, dressed figures, jars and tins, or fruit and flowers, by the sign's trade.
			// 0 bottles, 1 mannequins, 2 jars and tins, 3 fruit, 4 vases and bowls, 5 loaves, 6 potted plants; -1 nothing round.
			int trade = kind == R_BAR ? 0 : kind == R_BOUTIQUE ? 1 : kind == R_GROCERY ? 3 : kind == R_TEXTILE ? 4 : kind == R_CAFE ? 5 : kind == R_DINING || kind == R_SALON ? 6 : kind == R_GENERAL ? 2 : -1;
			bool boards = kind == R_TILE || kind == R_BOOKS;   // flat things leaning on stands
			float bench_y = trade == 1 ? 0.12 : kind == R_LAUNDRY ? -1.0 : kind == R_TILE ? 0.30 : 0.50; float dn = length(vec2(slip.x, 1.0));   // plan length of the ray per metre in
			float t_top = (bench_y - p0.y) / min(slip.y, -1e-4);          // where the ray meets the window bench
			if (slip.y < 0.0 && t_top > 0.0 && t_top < 1.05) { room = vec3(0.30, 0.26, 0.21) * (0.75 + 0.25 * step(0.08, fract((p0.x + slip.x * t_top) * 1.4))) * (0.55 + 0.45 * smoothstep(1.05, 0.2, t_top)); dep = t_top; }
			else if (p0.y + slip.y * 0.04 < bench_y) { room = paint * 1.5 + 0.02; dep = 0.04; }
			if (boards && dep > 0.34) {
				vec2 bq = p0 + slip * 0.34; float bw = kind == R_TILE ? 0.66 : 0.36; float bn = floor(bq.x / bw); float br = hsh(bn * 3.3 + id * 57.0); float bh = kind == R_TILE ? 0.52 + 0.30 * br : 0.26 + 0.08 * br;
				float bx = fract(bq.x / bw) * bw; float by = bq.y - bench_y; float on = band(bx, 0.04, bw - 0.05, px) * band(by, 0.0, bh, px) * step(0.12, br);
				vec3 bc = kind == R_TILE ? tiles(vec2(bx, by), br + 0.21, px) : mix(cloth_of(br * 9.0), vec3(0.66, 0.62, 0.54), band(by, bh * 0.58, bh * 0.80, px) * band(bx, 0.08, bw - 0.09, px));
				room = mix(room, bc * (1.12 - 0.25 * by / bh), on);
			}
			float gap = trade == 0 ? 0.13 : trade == 1 ? 1.15 : trade == 2 ? 0.21 : trade == 4 ? 0.30 : trade == 6 ? 0.62 : 0.17;
			int rows = trade < 0 ? 0 : trade == 1 || trade == 6 ? 1 : trade == 4 ? 2 : 3; bool got = false;
			for (int i = 0; i < rows && !got; i++) {
				float dz = trade == 1 ? 0.52 : trade == 6 ? 0.36 : trade == 4 ? 0.24 + 0.36 * float(i) : 0.18 + 0.27 * float(i); if (dz > dep + 0.1) break;
				float base = bench_y + (trade == 1 || trade == 6 ? 0.0 : 0.13 * float(i)); float hx = p0.x + slip.x * dz; float c0 = floor(hx / gap);
				for (int j = -2; j <= 2 && !got; j++) {
					float cell = c0 - float(j) * sign(slip.x); float r = fract(sin(cell * 12.9 + id * 311.0 + float(i) * 7.0) * 43758.5);
					float cx = (cell + 0.5 + (fract(r * 7.7) - 0.5) * 0.25) * gap; if (r < 0.14 || cx < 0.12 || cx > wide - 0.12) continue;
					float off = (cx - hx) / dn; float d = dz + (cx - hx) * slip.x / (dn * dn); float y = p0.y + slip.y * d - base; if (d < 0.03) continue;
					float rad; float tall;
					if (trade == 0) { tall = 0.27 + 0.06 * r; rad = mix(0.041, 0.013, smoothstep(tall * 0.58, tall * 0.74, y)); }
					else if (trade == 1) {   // a mannequin: legs, a coat or dress to its own hem, waist, shoulders, neck, head
						float hem = 0.42 + 0.42 * fract(r * 5.7); tall = 1.80;
						rad = y < 0.03 ? 0.17 : y < hem ? 0.062 : y < 1.06 ? mix(0.13 + 0.09 * fract(r * 9.1), 0.105, (y - hem) / (1.06 - hem)) : y < 1.46 ? mix(0.105, 0.185, smoothstep(1.06, 1.40, y)) : y < 1.52 ? mix(0.185, 0.045, (y - 1.46) / 0.06) : y < 1.58 ? 0.042 : 0.082 * sqrt(max(1.0 - pow((y - 1.69) / 0.115, 2.0), 0.0)); }
					else if (trade == 2) { tall = 0.12 + 0.16 * fract(r * 5.3); rad = 0.055 + 0.035 * fract(r * 11.0); if (y > tall - 0.02) rad *= 0.9; }
					else if (trade == 4) { tall = 0.16 + 0.26 * r; float v = clamp(y / tall, 0.0, 1.0); rad = (0.040 + 0.055 * fract(r * 6.1)) * (0.45 + 0.95 * sin(v * 2.5 + 0.35)); }
					else if (trade == 5) { tall = 0.10; rad = 0.080 * sqrt(max(1.0 - pow(y / 0.10, 2.0), 0.0)); }
					else if (trade == 6) { tall = 0.50 + 0.25 * r; rad = y < 0.17 ? 0.075 + 0.12 * y : (0.13 + 0.05 * sin(y * 37.0 + r * 20.0) + 0.025 * sin((cx - hx) * 90.0 + y * 61.0)) * smoothstep(0.17, 0.30, y) * smoothstep(tall, tall - 0.20, y); }
					else { tall = 0.14; rad = 0.082 * sqrt(max(1.0 - pow((y - 0.07) / 0.075, 2.0), 0.0)); }
					if (y < 0.0 || y > tall || abs(off) > rad) continue;
					float across = off / rad; float lit = 0.35 + 0.65 * sqrt(1.0 - across * across); vec3 g;
					if (trade == 0) { g = r < 0.45 ? vec3(0.022, 0.05, 0.022) : r < 0.7 ? vec3(0.10, 0.045, 0.012) : vec3(0.32, 0.30, 0.20); if (y > tall * 0.18 && y < tall * 0.46) g = mix(vec3(0.62, 0.58, 0.48), vec3(0.30, 0.05, 0.05), step(0.75, fract(r * 9.0))); if (y > tall * 0.88) g = vec3(0.25, 0.04, 0.05); g += 0.35 * smoothstep(0.12, 0.0, abs(across + 0.45)); }
					else if (trade == 1) {
						float hem = 0.42 + 0.42 * fract(r * 5.7); vec3 skin = vec3(0.58, 0.55, 0.50); vec3 coat = cloth_of(r * 7.3); vec3 under = cloth_of(r * 3.1 + 0.4);
						g = y < 0.03 ? vec3(0.34) : y < hem || y > 1.50 ? skin : abs(across) < 0.22 && y > 0.95 ? under : coat;
						if (y > hem && y < 1.50) { g *= 0.80 + 0.26 * sin(across * 8.0 + 5.0 * sin(y * 3.0 + r * 9.0)) * smoothstep(1.35, 0.9, y); g *= mix(1.0, 0.45, 1.0 - smoothstep(0.0, 0.022, abs(y - 1.06))); if (abs(abs(across) - 0.80) < 0.05 && y > 0.80 && y < 1.40) g *= 0.45; } }   // folds, a belt, the sleeves
					else if (trade == 2) { g = r < 0.35 ? vec3(0.05, 0.08, 0.13) : r < 0.55 ? vec3(0.32, 0.06, 0.045) : r < 0.75 ? vec3(0.06, 0.13, 0.08) : vec3(0.36, 0.26, 0.15); if (abs(y / tall - 0.5) < 0.22) g = mix(g, vec3(0.62, 0.60, 0.54), 0.75); if (y > tall - 0.02) g = vec3(0.45, 0.43, 0.40); }
					else if (trade == 4) { g = r < 0.25 ? vec3(0.62, 0.58, 0.50) : r < 0.5 ? vec3(0.07, 0.20, 0.25) : r < 0.75 ? vec3(0.46, 0.19, 0.09) : vec3(0.09, 0.08, 0.075); g = mix(g, g * 0.45 + 0.12, step(0.5, fract(r * 13.0)) * step(0.62, y / tall)); g += 0.30 * smoothstep(0.16, 0.0, abs(across + 0.42)); }
					else if (trade == 5) { g = mix(vec3(0.50, 0.25, 0.08), vec3(0.68, 0.46, 0.22), smoothstep(0.4, 0.9, fract(r * 3.0))) * (0.7 + 0.5 * y / 0.10); g = mix(g, vec3(0.72, 0.56, 0.34), step(0.75, sin(across * 11.0 + y * 30.0))); }
					else if (trade == 6) { g = y < 0.17 ? mix(vec3(0.40, 0.17, 0.085), vec3(0.55, 0.53, 0.49), step(0.5, r)) : vec3(0.055, 0.13, 0.035) * (0.55 + 0.9 * hsh(floor(across * 5.0) + 7.0 * floor(y * 26.0) + r)); }
					else { g = r < 0.4 ? vec3(0.55, 0.10, 0.05) : r < 0.6 ? vec3(0.60, 0.30, 0.03) : r < 0.8 ? vec3(0.28, 0.40, 0.06) : vec3(0.62, 0.48, 0.10); g += 0.12 * smoothstep(0.4, 0.0, length(vec2(across + 0.35, (y - 0.1) / 0.075))); }
					room = g * lit * mix(1.25, 0.75, d); got = true;
				}
			}
			// Lamps hang in a row inside: warm globes on their cords, by ray like the goods.
			vec3 lamp_ = vec3(0.0);
			for (int i = 0; i < 2 && !cool; i++) {
				float dz = 1.1 + 1.5 * float(i); if (dz > dep) break;
				vec2 lq = p0 + slip * dz; float lap = kind == R_TILE ? 0.75 : 1.5; float bulb = kind == R_TILE ? 0.060 : 0.11; float lx = (fract(lq.x / lap) - 0.5) * lap; float e = length(vec2(lx / length(vec2(slip.x, 1.0)), lq.y - 2.28)); float lw = px * 2.0 + 0.01;
				lamp_ += vec3(1.0, 0.72, 0.40) * (0.95 * (1.0 - edge(e, bulb, lw)) * (0.11 / bulb) + 0.10 * exp(-e * 5.0)); if (abs(lx) < 0.012 && lq.y > 2.38) room *= 0.4;
			}
			vec3 rw = (INV_VIEW_MATRIX * vec4(reflect(-VIEW, NORMAL), 0.0)).xyz;
			vec3 mir = mirrored(rw, fwidth(rw), vec2(p0.x, mp.y), id + 0.13 * floor(p0.x / 1.5));
			// Seen straight on the glass shows the shop; the more it is looked along, the more of the street is in it: sky from
			// above, and the low sun's warmth off the houses across. It hangs in sheets, butted edge to edge, and rain has run down it.
			float graze = 1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0); float fr = 0.075 + 0.74 * pow(graze, 2.7);
			mir = mix(vec3(dot(mir, vec3(0.3, 0.59, 0.11))), mir, 0.92) * 0.84; float up_ = clamp(rw.y, -1.0, 1.0);
			mir += graze * graze * (vec3(0.10, 0.155, 0.23) * smoothstep(0.02, 0.45, up_) + vec3(0.20, 0.115, 0.050) * exp(-14.0 * (up_ - 0.10) * (up_ - 0.10)));
			float run_ = texture(t_plaster, vec2(p0.x * 1.9 + id * 5.0, mp.y * 0.045 + id)).g; float streak = smoothstep(0.62, 0.86, run_) * (0.45 + 0.55 * smoothstep(2.6, 0.7, mp.y));
			fr = clamp(fr * (1.0 + 0.22 * (run_ - 0.65)), 0.0, 0.9);
			float sx = abs(fract(mp.x / 1.5) - 0.5) * 1.5; float seam = 1.0 - edge(sx, 0.0028, px); float lip = (1.0 - edge(abs(sx - 0.006), 0.0025, px)) * (1.0 - melt(0.02, px));
			vec3 inside = room * room_light(kind) * (0.86 + 0.20 * q3.x) + lamp_ * (kind == R_TILE ? 1.25 : 0.9);
			// Notices taped inside the pane, a few to a shop, faded; and dust and hand marks where rain never washes.
			vec2 nc = vec2(p0.x / 0.42, (mp.y - 1.0) / 0.5); vec2 ni = floor(nc); float nr = hsh(dot(ni, vec2(12.9, 78.2)) + id * 311.0);
			if (nr < 0.10 && ni.y >= 0.0 && ni.y < 2.0) { vec2 e = abs(fract(nc) - vec2(0.5, 0.5)) - vec2(0.26 + nr, 0.30); float on = 1.0 - edge(max(e.x, e.y), 0.0, px / 0.45);
				vec3 sheet = (nr < 0.05 ? vec3(0.40, 0.385, 0.34) : nr < 0.075 ? vec3(0.30, 0.08, 0.05) : vec3(0.09, 0.16, 0.24)) * (1.0 - 0.45 * stripe(fract(nc.y) * 9.0, 0.2, 0.55, px * 18.0) * step(e.x, -0.05)); inside = mix(inside, sheet * 0.55, on); fr = mix(fr, fr * 0.6, on); }
			float dust = 0.055 * smoothstep(0.9, 0.35, mp.y) + 0.025 * smoothstep(0.55, 0.8, texture(t_plaster, mp.xy * 0.7 + id).g) + 0.045 * streak;
			ALBEDO = mix(room * 0.10 * (1.0 - fr), vec3(0.24, 0.21, 0.175), dust); EMISSION = (inside * (1.0 - fr) + mir * fr) * (1.0 - dust);
			EMISSION = mix(EMISSION, vec3(0.05, 0.075, 0.07), 0.75 * seam) + vec3(0.16, 0.20, 0.19) * lip * (0.4 + graze); ROUGHNESS = 0.08 + 0.25 * streak; SPECULAR = 0.02;
		}
	} else {
		ALBEDO = tx.rgb; NORMAL_MAP = texture(t_normal, UV).rgb; ROUGHNESS = 0.55;
	}
}
