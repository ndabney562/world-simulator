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
void vertex() {
	mp = VERTEX; tint = COLOR; bay_x = normalize(MODEL_MATRIX[0].xyz); bay_z = normalize(MODEL_MATRIX[2].xyz);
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
// The other side of the street in the pane: houses with rows of windows under a pale sky, rw the way the reflection goes.
vec3 mirrored(vec3 rw, vec3 dw, float low) {
	float az = atan(rw.x, rw.z) * 5.0; float wa = min(length(dw.xz) / max(length(rw.xz), 0.05) * 5.0, 1.0); float i = floor(az);
	float next = edge(fract(az), 1.0 - 0.5 * wa, wa);   // how much of the pixel is the next house
	float roofs = low + 0.22 * mix(hsh(i), hsh(i + 1.0), next); float hs = mix(hsh(i + 7.3), hsh(i + 8.3), next);
	float win = stripe(az * 5.0, 0.3, 0.7, wa * 5.0) * stripe(rw.y * 14.0, 0.25, 0.8, dw.y * 14.0);
	vec3 opp = mix(vec3(0.22, 0.12, 0.085), vec3(0.30, 0.28, 0.25), smoothstep(0.40, 0.50, hs)) * (0.75 + 0.5 * hs) * mix(1.0, 0.35, win);
	vec3 sky = mix(vec3(0.62, 0.70, 0.78), vec3(0.25, 0.42, 0.66), clamp(rw.y, 0.0, 1.0));
	vec3 c = mix(mix(vec3(0.20, 0.19, 0.18), opp, edge(rw.y, -0.01, 0.03 + dw.y)), sky, edge(rw.y, roofs, 0.03 + dw.y));
	// Street trees over it, and the parked cars along the bottom; both soft, as an old pane shows them.
	float leaf = texture(t_plaster, vec2(az * 0.11, rw.y * 0.55)).g; float crown = 1.0 - smoothstep(0.10, 0.24, length(vec2((fract(az * 0.4) - 0.5) * 0.7, rw.y - 0.26 - 0.06 * hsh(floor(az * 0.4)))));
	c = mix(c, vec3(0.045, 0.065, 0.028), 0.85 * crown * smoothstep(0.52, 0.66, leaf + 0.10 * crown));
	float car = floor(az * 0.9); vec3 paint_ = hsh(car + 3.1) < 0.4 ? vec3(0.05) : hsh(car + 3.1) < 0.75 ? vec3(0.34, 0.35, 0.36) : vec3(0.10, 0.12, 0.17);
	float body = edge(fract(az * 0.9), 0.08, 0.06 + wa) * (1.0 - edge(fract(az * 0.9), 0.92, 0.06 + wa));
	return mix(c, paint_, 0.8 * body * edge(rw.y, -0.14, 0.03 + dw.y) * (1.0 - edge(rw.y, 0.0, 0.05 + dw.y)));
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
		NORMAL_MAP = texture(t_normal, UV).rgb; ROUGHNESS = 0.7; SPECULAR = 0.25; ALBEDO *= recess(NORMAL, VIEW_MATRIX);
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
		vec3 mir = mirrored(rw, fwidth(rw), 0.10);
		float fr = 0.16 + 0.70 * pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 4.0);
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
			: k == 3 ? vec3(0.36, 0.37, 0.37) * (0.93 + 0.14 * wear * 0.5) * (1.0 - 0.45 * step(0.55, fract(mp.y * 9.0)) * step(abs(mp.x), 0.6) * step(mp.y, 1.1)) : mix(wall, vec3(0.30, 0.29, 0.27), 0.5);
		ROUGHNESS = k == 3 ? 0.5 : 0.85;
	} else if (part_kind == 7) {   // shop fronts (facade.gd _shop_mesh). COLOR: r the shop, g which half of its sign
		int k = int(UV.x); float id = tint.r; vec3 q3 = fract(vec3(id * 47.3, id * 91.7, id * 13.1));
		vec3 paint = q3.x < 0.22 ? vec3(0.018, 0.045, 0.035) : q3.x < 0.42 ? vec3(0.10, 0.018, 0.016) : q3.x < 0.6 ? vec3(0.018, 0.032, 0.075) : q3.x < 0.8 ? vec3(0.022) : vec3(0.42, 0.39, 0.32);
		float worn = 0.85 + 0.3 * texture(t_plaster, mp.xy / 1.7).g;
		ROUGHNESS = 0.62; SPECULAR = 0.22;   // old gloss paint: more and the low sun bleaches every sign
		// Shade gathers under the cornice and in the corner by the pavement; feet and rain leave dirt low down.
		float tuck = 1.0 - 0.45 * smoothstep(3.06, 3.20, mp.y) * step(mp.y, 3.21) - 0.40 * smoothstep(2.50, 2.62, mp.y) * step(mp.y, 2.625);
		worn *= tuck * mix(0.62, 1.0, smoothstep(0.0, 0.35, mp.y));
		if (k == 0) ALBEDO = mix(paint * worn, vec3(0.10, 0.09, 0.075), 0.35 * smoothstep(0.30, 0.0, mp.y));
		else if (k == 2) {
			// One sign over the shop's two bays, or a smaller one over a single bay.
			float half_ = tint.g; vec2 su = half_ > 0.9 ? vec2((mp.x + 3.0) / 3.0, (mp.y - 2.95) / 0.27) : vec2((mp.x + (half_ > 0.25 ? 6.0 : 3.0)) / 6.0, (mp.y - 2.95) / 0.44);
			float ink = 0.0;
			if (abs(su.y) < 0.5 && dot(NORMAL, (VIEW_MATRIX * vec4(bay_z, 0.0)).xyz) > 0.7) ink = tint.b > 0.002 ? name_ink(t_names, tint.b * 256.0, su) : texture(t_albedo, vec2(su.x, (floor(q3.y * 16.0) + 0.5 - su.y) / 16.0)).r;
			vec3 face = q3.z < 0.35 ? paint * 1.2 : q3.z < 0.7 ? vec3(0.55, 0.52, 0.45) : paint.brg * 1.4 + 0.02;
			vec3 letters = dot(face, vec3(0.33)) > 0.25 ? vec3(0.05, 0.03, 0.03) : (q3.z < 0.2 ? vec3(0.75, 0.55, 0.22) : vec3(0.85, 0.83, 0.76));
			ALBEDO = mix(face * worn, letters, ink);
		} else if (k == 3) {
			vec3 cloth = q3.y < 0.3 ? vec3(0.03, 0.10, 0.06) : q3.y < 0.55 ? vec3(0.22, 0.03, 0.03) : q3.y < 0.75 ? vec3(0.03, 0.05, 0.14) : vec3(0.05);
			ALBEDO = q3.z < 0.5 ? mix(cloth, vec3(0.62, 0.59, 0.52), step(0.5, fract(mp.x / 0.375))) : cloth; ALBEDO *= worn * 1.1; ROUGHNESS = 0.95;
			BACKLIGHT = ALBEDO * 0.35;
		} else if (k == 4) { ALBEDO = vec3(0.08); ROUGHNESS = 0.35; }
		else if (k == 5) { ALBEDO = mix(vec3(0.20, 0.19, 0.18), paint * 1.6, step(0.5, q3.y)) * worn * (1.0 - 0.45 * step(0.94, max(fract(mp.x / 0.3), fract(mp.y / 0.15 + 0.5 * step(0.5, fract(mp.x / 0.6)) * 0.0)))); ROUGHNESS = 0.4; }
		else if (k == 6) { ALBEDO = paint; }
		else if (k == 7) {   // the tall sign: the name runs up it, lit from inside
			float side = dot(NORMAL, (VIEW_MATRIX * vec4(bay_x, 0.0)).xyz); vec2 su = vec2((mp.y - 3.6) / 2.3, (mp.z - 0.59) / 0.30 * sign(side));
			float ink = abs(side) > 0.7 && abs(su.y) < 0.5 && su.x > 0.0 && su.x < 1.0 ? name_ink(t_names, tint.b * 256.0, su) : 0.0;
			vec3 glow = q3.z < 0.3 ? vec3(0.95, 0.22, 0.12) : q3.z < 0.55 ? vec3(0.95, 0.80, 0.45) : vec3(0.92, 0.92, 0.88);
			ALBEDO = mix(paint * worn, glow, ink); EMISSION = glow * ink * 0.35;
		}
		else {
			// Behind the glass: goods on a low shelf in the window, then a lit room with stocked shelves, by ray.
			vec3 nx = normalize((VIEW_MATRIX * vec4(bay_x, 0.0)).xyz);
			vec3 uy = normalize((VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz); vec3 nz = normalize(cross(nx, uy));
			vec2 slip = -vec2(dot(VIEW, nx), dot(VIEW, uy)) / max(abs(dot(VIEW, nz)), 0.06);
			float px = length(fwidth(mp.xy));
			vec2 p0 = vec2(mp.x + (tint.g > 0.25 && tint.g < 0.9 ? 6.0 : 3.0), mp.y); float wide = tint.g > 0.9 ? 3.0 : 6.0;
			vec2 tm = vec2((slip.x > 0.0 ? wide : 0.0) - p0.x, (slip.y > 0.0 ? 3.0 : 0.05) - p0.y) / (slip + 1e-4 * sign(slip + 1e-6));
			float dep = min(5.0, min(tm.x, tm.y)); vec2 hit = p0 + slip * dep;
			vec3 wallc = mix(vec3(0.44, 0.41, 0.35), vec3(0.34, 0.24, 0.15), q3.y); vec3 room;
			if (dep >= 4.99) {
				room = hit.y < 2.16 ? shelves(hit, id, wallc, px) : wallc;
			} else if (dep == tm.y && slip.y > 0.0) room = vec3(0.45, 0.43, 0.39) + 1.6 * step(abs(fract(hit.x * 0.5) - 0.5), 0.06) * step(0.3, fract(dep));
			else if (dep == tm.y) room = mix(vec3(0.16, 0.10, 0.06), vec3(0.22, 0.21, 0.20), step(0.5, q3.z)) * (0.85 + 0.3 * step(0.5, fract(hit.x)));
			else {   // the side walls are stocked too
				room = hit.y < 2.16 && dep > 0.3 ? shelves(vec2(dep, hit.y), id + 0.31, wallc, px * 2.0) : wallc * 0.8;
			}
			room *= mix(0.9, 0.4, dep / 5.0);
			// What stands in the window is round: bottles, dressed figures, jars and tins, or fruit and flowers, by the sign's trade.
			int shop = int(q3.y * 16.0); int trade = shop == 7 ? 0 : (shop == 9 || shop == 1 || shop == 5 || shop == 14) ? 1 : (shop == 0 || shop == 3 || shop == 2) ? 3 : 2;
			float bench_y = trade == 1 ? 0.12 : 0.50; float dn = length(vec2(slip.x, 1.0));   // plan length of the ray per metre in
			float t_top = (bench_y - p0.y) / min(slip.y, -1e-4);          // where the ray meets the window bench
			if (slip.y < 0.0 && t_top > 0.0 && t_top < 1.05) { room = vec3(0.30, 0.26, 0.21) * (0.75 + 0.25 * step(0.08, fract((p0.x + slip.x * t_top) * 1.4))) * (0.55 + 0.45 * smoothstep(1.05, 0.2, t_top)); dep = t_top; }
			else if (p0.y + slip.y * 0.04 < bench_y) { room = paint * 1.5 + 0.02; dep = 0.04; }
			float gap = trade == 0 ? 0.13 : trade == 1 ? 0.95 : trade == 2 ? 0.21 : 0.17;
			int rows = trade == 1 ? 1 : 3; bool got = false;
			for (int i = 0; i < rows && !got; i++) {
				float dz = trade == 1 ? 0.45 : 0.18 + 0.27 * float(i); if (dz > dep + 0.1) break;
				float base = bench_y + (trade == 1 ? 0.0 : 0.13 * float(i)); float hx = p0.x + slip.x * dz; float c0 = floor(hx / gap);
				for (int j = -2; j <= 2 && !got; j++) {
					float cell = c0 - float(j) * sign(slip.x); float r = fract(sin(cell * 12.9 + id * 311.0 + float(i) * 7.0) * 43758.5);
					float cx = (cell + 0.5 + (fract(r * 7.7) - 0.5) * 0.25) * gap; if (r < 0.14 || cx < 0.12 || cx > wide - 0.12) continue;
					float off = (cx - hx) / dn; float d = dz + (cx - hx) * slip.x / (dn * dn); float y = p0.y + slip.y * d - base; if (d < 0.03) continue;
					float rad; float tall;
					if (trade == 0) { tall = 0.27 + 0.06 * r; rad = mix(0.041, 0.013, smoothstep(tall * 0.58, tall * 0.74, y)); }
					else if (trade == 1) { tall = 1.46; rad = y < 0.10 ? 0.16 : y < 0.62 ? 0.018 : y < 1.38 ? 0.13 + 0.055 * abs(sin((y - 0.98) * 3.6)) : 0.05; }   // a dress form: no head
					else if (trade == 2) { tall = 0.12 + 0.16 * fract(r * 5.3); rad = 0.055 + 0.035 * fract(r * 11.0); if (y > tall - 0.02) rad *= 0.9; }
					else { tall = 0.14; rad = 0.082 * sqrt(max(1.0 - pow((y - 0.07) / 0.075, 2.0), 0.0)); }
					if (y < 0.0 || y > tall || abs(off) > rad) continue;
					float across = off / rad; float lit = 0.35 + 0.65 * sqrt(1.0 - across * across); vec3 g;
					if (trade == 0) { g = r < 0.45 ? vec3(0.022, 0.05, 0.022) : r < 0.7 ? vec3(0.10, 0.045, 0.012) : vec3(0.32, 0.30, 0.20); if (y > tall * 0.18 && y < tall * 0.46) g = mix(vec3(0.62, 0.58, 0.48), vec3(0.30, 0.05, 0.05), step(0.75, fract(r * 9.0))); if (y > tall * 0.88) g = vec3(0.25, 0.04, 0.05); g += 0.35 * smoothstep(0.12, 0.0, abs(across + 0.45)); }
					else if (trade == 1) { g = y < 0.10 ? vec3(0.2) : y > 1.38 ? vec3(0.16, 0.12, 0.085) : y < 0.62 ? 0.06 + 0.3 * vec3(fract(r * 13.0), fract(r * 13.0), fract(r * 17.0)) : mix(vec3(fract(r * 23.0)) * 0.45 + 0.04, 0.05 + 0.4 * fract(vec3(r * 23.0, r * 37.0, r * 51.0)), 0.35); g *= 0.9 + 0.1 * sin(across * 9.0 + y * 6.0); }
					else if (trade == 2) { g = r < 0.35 ? vec3(0.05, 0.08, 0.13) : r < 0.55 ? vec3(0.32, 0.06, 0.045) : r < 0.75 ? vec3(0.06, 0.13, 0.08) : vec3(0.36, 0.26, 0.15); if (abs(y / tall - 0.5) < 0.22) g = mix(g, vec3(0.62, 0.60, 0.54), 0.75); if (y > tall - 0.02) g = vec3(0.45, 0.43, 0.40); }
					else { g = r < 0.4 ? vec3(0.55, 0.10, 0.05) : r < 0.6 ? vec3(0.60, 0.30, 0.03) : r < 0.8 ? vec3(0.28, 0.40, 0.06) : vec3(0.62, 0.48, 0.10); g += 0.12 * smoothstep(0.4, 0.0, length(vec2(across + 0.35, (y - 0.1) / 0.075))); }
					room = g * lit * mix(1.25, 0.75, d); got = true;
				}
			}
			vec3 rw = (INV_VIEW_MATRIX * vec4(reflect(-VIEW, NORMAL), 0.0)).xyz;
			vec3 mir = mirrored(rw, fwidth(rw), 0.16) * vec3(0.6 + 0.4 * edge(rw.y, 0.16, 0.2));
			// By day the street in the glass is brighter than the shop behind it.
			float fr = 0.30 + 0.55 * pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 3.0);
			vec3 inside = room * (0.20 + 0.14 * q3.x);
			// Notices taped inside the pane, a few to a shop, faded; and dust and hand marks where rain never washes.
			vec2 nc = vec2(p0.x / 0.42, (mp.y - 1.0) / 0.5); vec2 ni = floor(nc); float nr = hsh(dot(ni, vec2(12.9, 78.2)) + id * 311.0);
			if (nr < 0.10 && ni.y >= 0.0 && ni.y < 2.0) { vec2 e = abs(fract(nc) - vec2(0.5, 0.5)) - vec2(0.26 + nr, 0.30); float on = 1.0 - edge(max(e.x, e.y), 0.0, px / 0.45);
				vec3 sheet = (nr < 0.05 ? vec3(0.40, 0.385, 0.34) : nr < 0.075 ? vec3(0.30, 0.08, 0.05) : vec3(0.09, 0.16, 0.24)) * (1.0 - 0.45 * stripe(fract(nc.y) * 9.0, 0.2, 0.55, px * 18.0) * step(e.x, -0.05)); inside = mix(inside, sheet * 0.55, on); fr = mix(fr, fr * 0.6, on); }
			float dust = 0.10 * smoothstep(0.9, 0.35, mp.y) + 0.05 * smoothstep(0.55, 0.8, texture(t_plaster, mp.xy * 0.7 + id).g);
			ALBEDO = mix(room * 0.10 * (1.0 - fr), vec3(0.34, 0.31, 0.27), dust); EMISSION = (inside * (1.0 - fr) + mir * fr) * (1.0 - dust); ROUGHNESS = 0.1; SPECULAR = 0.02;
		}
	} else {
		ALBEDO = tx.rgb; NORMAL_MAP = texture(t_normal, UV).rgb; ROUGHNESS = 0.55;
	}
}
