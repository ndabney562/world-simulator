shader_type spatial;
uniform float px_m = 1.0;
uniform float alpha = 1.0;
uniform float outbreak = 0.0;
uniform float protect = 0.0;
uniform vec2 ob_g = vec2(0.0);   // ground point where the outbreak started
uniform float near_low = 0.0;   // the same for ordinary heights: they block the view only from lower down
uniform float near_cut = 0.0;        // 0..1 at street scale: buildings between the camera and the focus are left out
uniform vec2 focus_g = vec2(0.0);    // the focus, ground metres (x east, y south)
uniform vec2 sight = vec2(1.0, 30.0); // the view line's rise per metre, and how far round the focus stays clear (m)
uniform vec2 cam_g = vec2(0.0, 1.0); // unit ground direction from the focus toward the camera
uniform float unit_m = 1.0;          // metres per local unit (roof texture scale)
// Photographed surfaces (ambientCG, CC0): red brick, white brick, stucco walls; concrete roofs.
// Each is divided by its mean colour, so it adds detail and keeps the block's style colour.
uniform sampler2D t_brick : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D n_brick : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D t_wbrick : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D n_wbrick : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D t_plaster : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D n_plaster : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D t_roof : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D n_roof : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
// Mean colours in linear space (source_color samples come back linear).
const vec3 M_BRICK = vec3(0.251, 0.166, 0.104);
const vec3 M_WBRICK = vec3(0.723, 0.683, 0.656);
const vec3 M_PLASTER = vec3(0.679, 0.653, 0.630);
const vec3 M_ROOF = vec3(0.482);
varying vec3 lp;
global uniform vec4 earth_flat;      // xy: the mapped town's centre, w: 0..1 it stands on the real ground
void vertex() {
	lp = VERTEX;
	VERTEX.y -= 0.86 / unit_m;   // the focus is a hand's height above the pavement they stand on
	if (near_cut > 0.0) {
		vec2 r = vec2(UV2.x, UV2.y - step(5.0e6, UV2.y) * 1.0e7) - focus_g;
		float t = dot(r, cam_g);
		float side = length(r - cam_g * t);
		// Only a building tall enough to stand in the line of sight goes (CUSTOM0: its height and radius).
		float over = CUSTOM0.x + 4.0 - max(t - max(CUSTOM0.y, 16.0) - sight.y, 0.0) * sight.x;
		float cut = mix(near_low, near_cut, smoothstep(45.0, 70.0, CUSTOM0.x)) * smoothstep(4.0, 9.0, t) * smoothstep(0.0, 6.0, over) * (1.0 - smoothstep(0.8, 1.0, side / (max(18.0, 6.0 + sight.y) + max(CUSTOM0.y, 14.0) + 0.45 * t)));
		VERTEX.y -= cut * cut * 420.0 / unit_m;   // it sinks through the pavement whole, never squashed to a slab
	}
}
// UV: metres along the wall, metres up. UV2: the building's ground centre, y + 1e7 on roofs. COLOR: wall tint, a = random.
void fragment() {
	// Fades pixel by pixel and stays in the opaque pass, so a building behind never shows through one in front.
	if (alpha < 0.999 && alpha < fract(52.9829189 * fract(dot(FRAGCOORD.xy, vec2(0.06711056, 0.00583715))))) discard;
	vec3 wall = COLOR.rgb;
	float roof = step(5.0e6, UV2.y);
	vec2 centre = vec2(UV2.x, UV2.y - roof * 1.0e7);
	// Walking the street: a building on the camera's side of the road would fill the frame (the
	// hand-built block fades its near row the same way).
	// Toward the edge of the mapped town the buildings thin out into the photo instead of ending in a ring.
	if (earth_flat.w > 0.0 && COLOR.a * 0.98 + 0.01 < smoothstep(950.0, 1480.0, distance(centre, earth_flat.xy)) * earth_flat.w) discard;
	vec2 w = vec2(fract(UV.x / 2.6), fract(UV.y / 3.3));
	float pane = step(0.22, w.x) * step(w.x, 0.78) * step(0.28, w.y) * step(w.y, 0.80);
	float ground_floor = step(UV.y, 3.3);
	float detail = 1.0 - smoothstep(0.25, 1.6, px_m);
	pane *= detail * (1.0 - roof);
	float rnd = fract(sin(dot(floor(vec2(UV.x / 2.6, UV.y / 3.3)) + COLOR.a * 91.0, vec2(12.9898, 78.233))) * 43758.5453);
	// Glass towers (bluish tint): floor-to-floor panes between thin mullions, and the sky in them.
	float curtain = step(0.03, wall.b - wall.r) * (1.0 - roof);
	float cw = step(0.05, fract(UV.x / 1.5)) * step(0.16, w.y);
	pane = mix(pane, cw * detail, curtain);
	vec3 glass = mix(vec3(0.025, 0.035, 0.045), vec3(0.14, 0.18, 0.22), rnd * rnd);
	// The wall's surface: red brick on reddish styles, else white brick or stucco by building.
	float redness = wall.r - wall.b;
	int kind = roof > 0.5 ? 0 : (redness > 0.12 ? 1 : (fract(COLOR.a * 3.91) < 0.4 ? 2 : 3));
	float sc = kind == 3 ? 3.0 : 1.0;
	// Derivatives of the continuous inputs, taken once outside the branches, then picked: mip choice
	// stays sound where a roof meets a wall or one surface meets another.
	vec2 ruv = lp.xz * unit_m / 4.0; vec2 wuv = vec2(UV.x, -UV.y);
	vec2 rgx = dFdx(ruv); vec2 rgy = dFdy(ruv); vec2 wgx = dFdx(wuv); vec2 wgy = dFdy(wuv);
	vec2 tuv = roof > 0.5 ? ruv : wuv / sc;
	vec2 gx = roof > 0.5 ? rgx : wgx / sc; vec2 gy = roof > 0.5 ? rgy : wgy / sc;
	// Tangent frame from the screen-space derivatives (works for any wall winding, and roofs).
	vec3 dp1 = dFdx(VERTEX); vec3 dp2 = dFdy(VERTEX);
	vec3 dp2p = cross(dp2, NORMAL); vec3 dp1p = cross(NORMAL, dp1);
	vec3 tg = dp2p * gx.x + dp1p * gy.x; vec3 bn = dp2p * gx.y + dp1p * gy.y;
	// The sign keeps the frame right-handed whichever way the renderer's screen y runs.
	float inv = inversesqrt(max(max(dot(tg, tg), dot(bn, bn)), 1e-20)) * (dot(cross(dp1, dp2), NORMAL) < 0.0 ? -1.0 : 1.0);
	TANGENT = tg * inv; BINORMAL = bn * inv;
	vec3 surf; vec3 nm;
	if (kind == 0) {
		surf = textureGrad(t_roof, tuv, gx, gy).rgb / M_ROOF; nm = textureGrad(n_roof, tuv, gx, gy).rgb;
	} else if (kind == 1) {
		surf = textureGrad(t_brick, tuv, gx, gy).rgb / M_BRICK; nm = textureGrad(n_brick, tuv, gx, gy).rgb;
	} else if (kind == 2) {
		surf = textureGrad(t_wbrick, tuv, gx, gy).rgb / M_WBRICK; nm = textureGrad(n_wbrick, tuv, gx, gy).rgb;
	} else {
		surf = textureGrad(t_plaster, tuv, gx, gy).rgb / M_PLASTER; nm = textureGrad(n_plaster, tuv, gx, gy).rgb;
	}
	vec3 col = wall * surf * mix(1.0, 0.72, ground_floor * (1.0 - roof) * detail * 0.5);
	col = mix(col, glass, pane);
	// Too far to draw single windows: floors run together into bands, then into the wall and glass's average, never into bare wall.
	float band_k = step(0.28, w.y) * step(w.y, 0.80); float bands = mix(0.52, band_k, 1.0 - smoothstep(0.7, 1.9, px_m)) * mix(0.56, 1.0, curtain) * mix(1.0, 1.35, curtain);
	vec3 far_glass = mix(vec3(0.045, 0.050, 0.055), mix(vec3(0.055, 0.075, 0.095), vec3(0.13, 0.17, 0.205), fract(COLOR.a * 17.3)), curtain);
	col = mix(col, far_glass, clamp(bands, 0.0, 0.92) * (1.0 - detail) * (1.0 - roof));
	// Street-level detail when you walk past: stone sills and lintels, a dark base course, and on the
	// ground floor either a shop front (glass, mullions, a coloured awning) or a front door.
	float close = (1.0 - smoothstep(0.03, 0.15, px_m)) * (1.0 - roof);
	float upper = 1.0 - ground_floor;
	float trim = step(0.18, w.x) * step(w.x, 0.82) * (step(0.23, w.y) * step(w.y, 0.28) + step(0.80, w.y) * step(w.y, 0.85));
	col = mix(col, vec3(0.62, 0.60, 0.55), trim * close * (1.0 - curtain));
	float shop = step(fract(COLOR.a * 5.13), 0.45) * ground_floor * close;
	float house = ground_floor * close * (1.0 - shop / max(close, 1e-4));
	float dx = fract(UV.x / 6.5);
	float door = step(0.43, dx) * step(dx, 0.57) * step(UV.y, 2.25);
	float awn = step(2.6, UV.y);   // a shop's sign board
	// Painted-on parts (stone trim, shop fronts and signs, doors) are smooth: no brick relief on them.
	float flat_part = clamp(trim * (1.0 - curtain) * close + shop * max(step(UV.y, 2.6), awn) + door * house, 0.0, 1.0);
	float sheen = 0.0;
	if (close > 0.0) {
		// Which way the wall runs (h, along +UV.x) and up, and how the eye looks into it: metres sideways and
		// down for each metre in.
		vec3 up_v = (VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
		vec3 h_v = normalize(cross(up_v, NORMAL)); h_v *= sign(dot(h_v, dp1) * wgx.x + dot(h_v, dp2) * wgy.x);
		float inw = max(dot(VIEW, NORMAL), 0.08);
		vec2 slip = -vec2(dot(VIEW, h_v), dot(VIEW, up_v)) / inw;
		// A window sits 16 cm back in the wall: near its edge the eye meets the reveal instead of the glass.
		vec2 wm = w * vec2(2.6, 3.3) + slip * 0.16 * (1.0 - curtain);
		vec2 lo = vec2(0.22 * 2.6, 0.28 * 3.3); vec2 hi = vec2(0.78 * 2.6, 0.80 * 3.3);
		float seen = step(lo.x, wm.x) * step(wm.x, hi.x) * step(lo.y, wm.y) * step(wm.y, hi.y);
		vec2 in_e = min(wm - lo, hi - wm);
		float frame = max(step(min(in_e.x, in_e.y), 0.07), max(step(abs(wm.x - 0.5 * (lo.x + hi.x)), 0.03), step(abs(wm.y - mix(lo.y, hi.y, 0.62)), 0.025)));
		vec3 frame_c = fract(COLOR.a * 23.0) < 0.6 ? vec3(0.55, 0.54, 0.50) : vec3(0.05, 0.055, 0.05);
		// Behind the glass: a blind part-way down, curtains, or a dark room.
		float blind = step(mix(hi.y, lo.y, fract(rnd * 7.7) * 0.8), wm.y) * step(0.45, fract(rnd * 3.3));
		float drape = step(min(in_e.x, 1.0), 0.32) * step(0.5, fract(rnd * 5.9));
		vec3 room = mix(mix(vec3(0.02, 0.022, 0.025), vec3(0.20, 0.13, 0.06), step(0.9, rnd)), vec3(0.42, 0.40, 0.36) * (0.85 + 0.15 * step(0.5, fract(wm.y * 14.0))), blind);
		room = mix(room, vec3(0.34, 0.31, 0.27) * (0.8 + 0.2 * sin(wm.x * 60.0)), drape * (1.0 - blind));
		vec3 win = mix(room * 0.75, frame_c, frame);
		win = mix(wall * surf * (wm.y > hi.y ? 0.28 : wm.y < lo.y ? 0.9 : 0.5), win, seen);   // the reveal: dark at the head, light on the sill
		float win_k = pane * close * (1.0 - curtain) * (1.0 - clamp((shop + door * house), 0.0, 1.0));
		col = mix(col, win, win_k);
		sheen = win_k * seen * (1.0 - frame);
		// The shop front: a glazed bay every 4 m with a lit room behind it, a sign board and a low stall riser.
		if (shop > 0.0) {
			vec2 sm = vec2(fract(UV.x / 4.0) * 4.0, UV.y); float bid = floor(UV.x / 4.0) + COLOR.a * 57.0;
			vec3 q = fract(sin(vec3(bid * 7.13, bid * 3.77, bid * 11.9)) * 4375.5);
			bool entry = q.x < 0.3 && abs(sm.x - 2.0) < 0.55;
			float base = entry ? 0.05 : 0.5;
			vec2 se = min(sm - vec2(0.18, base), vec2(3.82, 2.55) - sm);
			float gl = step(0.0, min(se.x, se.y));
			float bars = max(1.0 - step(0.06, min(se.x, se.y)), step(abs(abs(sm.x - 2.0) - 0.6), 0.03));
			// Interior mapping: the ray goes on into a box 4 m wide, 3.2 m deep.
			vec2 tw2 = vec2((slip.x > 0.0 ? 4.0 : 0.0) - sm.x, (slip.y > 0.0 ? 3.0 : 0.0) - sm.y) / (slip + vec2(1e-4) * sign(slip + 1e-6));
			float dep = min(3.2, min(tw2.x, tw2.y)); vec2 hit = sm + slip * dep;
			vec3 paint = mix(vec3(0.42, 0.38, 0.32), vec3(0.5, 0.36, 0.22), q.y);
			vec3 inside;
			if (dep >= 3.19) {   // shelves full of goods along the back wall
				vec2 g2 = vec2(hit.x * 3.1, hit.y * 2.4); float r = fract(sin(dot(floor(g2) + bid, vec2(12.99, 78.23))) * 43758.5);
				inside = mix(paint, mix(vec3(0.10 + 0.35 * fract(r * 13.0)), 0.08 + 0.5 * fract(vec3(r * 13.0, r * 29.0, r * 47.0)), 0.35), step(0.22, fract(g2.y)) * step(0.15, fract(g2.x)) * step(hit.y, 2.0) * 0.8);
			} else if (dep == tw2.y && slip.y <= 0.0) inside = mix(vec3(0.20, 0.14, 0.09), vec3(0.30, 0.29, 0.27), step(0.5, q.z));
			else if (dep == tw2.y) inside = vec3(0.75, 0.72, 0.64) + 1.2 * step(abs(fract(hit.x) - 0.5), 0.12);
			else inside = paint * 0.8;
			inside *= mix(1.0, 0.45, dep / 3.2) * mix(0.35, 0.95, q.x);
			vec3 trim_c = q.z < 0.25 ? vec3(0.03, 0.05, 0.045) : q.z < 0.5 ? vec3(0.10, 0.025, 0.02) : q.z < 0.7 ? vec3(0.025, 0.04, 0.09) : q.z < 0.85 ? vec3(0.045) : vec3(0.30, 0.27, 0.21);
			vec3 front = mix(trim_c, inside, gl * (1.0 - bars));
			// The sign: letters as blocks of strokes on the shop's colour.
			float word = step(0.7, sm.x) * step(sm.x, 1.6 + 1.7 * q.y) * step(2.73, UV.y) * step(UV.y, 3.02);
			vec2 lt = vec2(sm.x / 0.2, (UV.y - 2.73) / 0.29); vec2 li = floor(vec2(lt.x, lt.y * 3.0)); vec2 lf = fract(lt);
			float lr = fract(sin(dot(vec2(floor(lt.x), li.y) + bid, vec2(41.3, 17.7))) * 9173.3);
			float stroke = step(0.15, lf.x) * step(lf.x, 0.85) * max(step(lf.x, 0.35), step(0.45, lr) * step(0.35, fract(lt.y * 3.0)));
			if (awn > 0.5) front = mix(trim_c * 1.3, vec3(0.72, 0.68, 0.56), word * stroke);
			front *= 1.0 - 0.6 * step(abs(UV.y - 2.6), 0.025);
			col = mix(col, front, shop);
			sheen = max(sheen, shop * gl * (1.0 - bars) * step(UV.y, 2.6));
			EMISSION = inside * 0.35 * shop * gl * (1.0 - bars) * step(UV.y, 2.6);
		}
		vec3 door_c = fract(COLOR.a * 31.0) < 0.5 ? vec3(0.10, 0.045, 0.025) : vec3(0.03, 0.06, 0.05);
		vec2 dm = vec2((dx - 0.43) / 0.14, UV.y / 2.25);
		float panel = step(0.14, abs(fract(dm.x * 2.0) - 0.5) * 2.0 * 0.5 + 0.0) * step(0.1, fract(dm.y * 3.0));
		col = mix(col, door_c * (0.7 + 0.5 * panel), door * house);
		col = mix(col, wall * 0.55, step(UV.y, 0.35) * house * (1.0 - door));
		flat_part = max(flat_part, win_k);
	}
	pane *= mix(1.0, curtain * upper, close);
	pane = max(pane, sheen);
	// Roof faces carry their block's roof colour in COLOR.rgb and its share in UV.x (city_level._box).
	col = mix(col, wall * mix(1.0, 0.85 + 0.3 * fract(COLOR.a * 13.7), UV.x), roof);
	// No roof colour of its own: black tar, grey felt, silver paint, tan gravel or a white membrane.
	float rk = fract(COLOR.a * 29.3);
	vec3 felt = rk < 0.26 ? vec3(0.055, 0.053, 0.052) : rk < 0.50 ? vec3(0.15, 0.147, 0.143) : rk < 0.70 ? vec3(0.25, 0.253, 0.255) : rk < 0.86 ? vec3(0.23, 0.19, 0.145) : vec3(0.29, 0.282, 0.262);
	col = mix(col, felt * (0.85 + 0.3 * fract(COLOR.a * 13.7)), roof * step(UV.x, 0.001) * 0.92);
	// Flat roofs: strips of felt, patches, and water stains.
	vec2 rp = lp.xz * unit_m; float strip = floor(rp.x / 1.1);
	float rh = fract(sin(dot(vec2(strip, floor(rp.y / 7.0)) + COLOR.a * 37.0, vec2(12.9898, 78.233))) * 43758.5453);
	float ph = fract(sin(dot(floor(rp / vec2(4.3, 3.1)) + COLOR.a * 11.0, vec2(39.3, 11.1))) * 9758.5);
	col *= mix(1.0, (0.96 + 0.07 * rh) * (1.0 - 0.16 * step(0.88, ph)) * (1.0 - 0.13 * step(fract(rp.x / 1.1), 0.04)) * (0.78 + 0.44 * textureLod(t_roof, rp / 23.0 + COLOR.a, 3.0).g / 0.482), roof * (1.0 - smoothstep(0.15, 0.7, px_m)));
	// Tar mopped over old leaks, in ragged patches, and the soot that gathers in the wet.
	float mop = textureLod(t_roof, rp / 9.0 + COLOR.a * 5.0, 1.0).g * 0.5 + textureLod(t_roof, rp.yx / 31.0 + COLOR.a * 3.0, 2.0).g * 0.5; float flat_k = roof * (1.0 - smoothstep(0.4, 1.6, px_m));
	float tar = smoothstep(0.53, 0.56, mop + 0.10 * (ph - 0.5)); col = mix(col, vec3(0.045, 0.043, 0.042), 0.62 * tar * flat_k); col *= 1.0 - 0.30 * flat_k * smoothstep(0.50, 0.40, mop);
	// What stands on it: cooling units, skylights, stair huts and vents, each with its shadow, squared to the walls.
	float up_k = roof * (1.0 - smoothstep(0.6, 1.8, px_m)) * step(UV.x, 0.75);
	if (up_k > 0.0) {
		float wa = UV.y - 10.0; vec2 dd = vec2(cos(wa), sin(wa)); vec2 gm = vec2(-rp.y, rp.x);   // ground metres: east, south
		mat2 to = mat2(vec2(dd.x, -dd.y), vec2(dd.y, dd.x)); vec2 rq = to * gm; vec2 sh = to * vec2(0.55, -0.45);
		const float CELL = 6.5; rq.x += CELL * fract(sin(floor(rq.y / CELL) * 91.7 + COLOR.a * 17.0) * 437.5);   // no row in line with the next
		vec2 ce = floor(rq / CELL), cf = (fract(rq / CELL) - 0.5) * CELL;
		vec4 h = fract(sin(vec4(dot(ce, vec2(127.1, 311.7)), dot(ce, vec2(269.5, 183.3)), dot(ce, vec2(113.5, 271.9)), dot(ce, vec2(71.7, 157.3))) + COLOR.a * 53.0) * 43758.5453);
		vec2 half_s = h.x < 0.13 ? vec2(0.9, 0.6) * mix(0.65, 1.45, h.w) : h.x < 0.22 ? vec2(0.55, 1.1) : h.x < 0.29 ? vec2(1.3, 1.7) : h.x < 0.45 ? vec2(0.22) : vec2(-9.0);
		float tall = h.x < 0.13 ? mix(0.7, 2.0, fract(h.w * 7.3)) : h.x < 0.22 ? 0.4 : h.x < 0.29 ? 3.0 : 0.9; vec2 at = (h.yz - 0.5) * (CELL - 4.4);
		vec2 q = abs(cf - at) - half_s, qs = abs(cf - at - sh * tall * 0.5) - half_s - abs(sh) * tall * 0.35; float aa = px_m * 0.7 + 0.02;
		float body = 1.0 - smoothstep(-aa, aa, max(q.x, q.y)), shade = (1.0 - smoothstep(-aa, aa, max(qs.x, qs.y))) * (1.0 - body);
		float make = fract(h.w * 13.7); vec3 unit_c = make < 0.35 ? vec3(0.21, 0.215, 0.215) : make < 0.6 ? vec3(0.10, 0.103, 0.107) : make < 0.8 ? vec3(0.20, 0.18, 0.145) : vec3(0.16, 0.09, 0.052);   // dull zinc, grey paint, old cream, rust
		vec3 top = h.x < 0.13 ? unit_c * (0.75 + 0.35 * step(0.36, length(cf - at) )) : h.x < 0.22 ? vec3(0.07, 0.10, 0.12) : h.x < 0.29 ? felt * 0.8 + 0.05 : vec3(0.17);
		col *= 1.0 - 0.62 * shade * up_k; col = mix(col, top * (0.8 + 0.4 * h.w), body * up_k);
	}
	// Outbreak: the same patchy, growing set of sick buildings as the ground shader paints.
	float reach = 1.0 - smoothstep(0.0, 1.0, length(centre - ob_g) / (300.0 + 200000.0 * outbreak + 7.0e6 * outbreak * outbreak));
	float sick = step(fract(COLOR.a * 7.31), 0.4 * reach) * step(0.0005, outbreak);
	float prot = step(fract(COLOR.a * 3.17), protect * 0.8);
	col = mix(col, mix(vec3(0.50, 0.08, 0.05), vec3(0.12, 0.24, 0.45), prot), sick * roof * 0.2);
	EMISSION += mix(vec3(0.8, 0.12, 0.04), vec3(0.15, 0.35, 0.8), prot) * sick * (roof * 0.03 + pane * 0.45);
	// Ground contact: walls darken toward the pavement (no SSAO on the mobile renderer).
	float contact = mix(0.62, 1.0, smoothstep(0.0, 2.2, UV.y)) * (1.0 - roof) + roof;
	ALBEDO = col * contact;
	NORMAL_MAP = nm;
	NORMAL_MAP_DEPTH = (1.0 - smoothstep(0.05, 0.6, px_m)) * (1.0 - pane) * (1.0 - flat_part);
	ROUGHNESS = mix(0.9, 0.08, pane);
	METALLIC = pane * mix(0.5, 0.0, clamp(sheen, 0.0, 1.0)); SPECULAR = 0.5 + 0.3 * sheen;
	if (sheen > 0.0) {
		// A pane mirrors the houses opposite, and the sky only above their roofs: the sky's own reflection knows no houses.
		vec3 rw = (INV_VIEW_MATRIX * vec4(reflect(-VIEW, NORMAL), 0.0)).xyz;
		float az = atan(rw.x, rw.z) * 5.0; float tops = 0.14 + 0.22 * fract(sin(floor(az)) * 437.5);
		vec3 mir = mix(vec3(0.09, 0.08, 0.072) * (0.7 + 0.6 * fract(sin(floor(az * 3.0)) * 91.7)), mix(vec3(0.62, 0.70, 0.78), vec3(0.25, 0.42, 0.66), clamp(rw.y, 0.0, 1.0)), smoothstep(tops - 0.02, tops + 0.02, rw.y));
		float fr = (0.10 + 0.6 * pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 3.0)) * sheen;
		ALBEDO *= 1.0 - fr; EMISSION = EMISSION * (1.0 - fr) + mir * fr;
		SPECULAR = mix(SPECULAR, 0.02, sheen); METALLIC *= 1.0 - sheen;
	}
}
