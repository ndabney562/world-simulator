shader_type spatial;
render_mode depth_prepass_alpha;   // ALPHA puts it in the transparent pass; keep correct depth
uniform float px_m = 1.0;
uniform float alpha = 1.0;
uniform float outbreak = 0.0;
uniform float protect = 0.0;
uniform vec2 ob_g = vec2(0.0);   // ground point where the outbreak started
uniform float near_cut = 0.0;        // 0..1 at street scale: buildings between the camera and the focus are left out
uniform vec2 focus_g = vec2(0.0);    // the focus, ground metres (x east, y south)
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
	if (near_cut > 0.0) {
		vec2 r = vec2(UV2.x, UV2.y - step(5.0e6, UV2.y) * 1.0e7) - focus_g;
		float t = dot(r, cam_g);
		float side = length(r - cam_g * t);
		VERTEX.y *= 1.0 - near_cut * smoothstep(4.0, 9.0, t) * (1.0 - smoothstep(0.8, 1.0, side / (34.0 + 0.45 * t)));
	}
}
// UV: metres along the wall, metres up. UV2: the building's ground centre, y + 1e7 on roofs. COLOR: wall tint, a = random.
void fragment() {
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
	vec3 glass = mix(vec3(0.03, 0.05, 0.08), vec3(0.20, 0.30, 0.42), rnd * rnd);
	// The wall's surface: red brick on reddish styles, else white brick or stucco by building.
	float redness = wall.r - wall.b;
	int kind = roof > 0.5 ? 0 : (redness > 0.12 ? 1 : (fract(COLOR.a * 3.91) < 0.4 ? 2 : 3));
	float sc = kind == 3 ? 2.5 : 1.5;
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
	// Street-level detail when you walk past: stone sills and lintels, a dark base course, and on the
	// ground floor either a shop front (glass, mullions, a coloured awning) or a front door.
	float close = (1.0 - smoothstep(0.03, 0.15, px_m)) * (1.0 - roof);
	float upper = 1.0 - ground_floor;
	float trim = step(0.18, w.x) * step(w.x, 0.82) * (step(0.23, w.y) * step(w.y, 0.28) + step(0.80, w.y) * step(w.y, 0.85));
	col = mix(col, vec3(0.62, 0.60, 0.55), trim * upper * close);
	float shop = step(fract(COLOR.a * 5.13), 0.45) * ground_floor * close;
	float bay = fract(UV.x / 4.0);
	float shop_glass = step(0.45, UV.y) * step(UV.y, 2.55) * step(0.05, bay) * step(bay, 0.95);
	vec3 awning = vec3(0.35, 0.05, 0.04) + 0.25 * vec3(fract(COLOR.a * 17.0), fract(COLOR.a * 29.0), fract(COLOR.a * 41.0));
	float awn = step(2.6, UV.y) * step(UV.y, 3.15);
	float lit = fract(sin(floor(UV.x / 4.0) * 7.13 + COLOR.a * 53.0) * 4375.5);
	vec3 window_display = mix(vec3(0.10, 0.11, 0.12), vec3(0.55, 0.48, 0.36), lit * 0.6);
	col = mix(col, mix(vec3(0.08, 0.08, 0.09), window_display, shop_glass), shop * (shop_glass + step(UV.y, 2.6) * (1.0 - shop_glass) * 0.85));
	col = mix(col, awning, shop * awn);
	float house = ground_floor * close * (1.0 - shop / max(close, 1e-4));
	float dx = fract(UV.x / 6.5);
	float door = step(0.43, dx) * step(dx, 0.57) * step(UV.y, 2.25);
	col = mix(col, vec3(0.16, 0.09, 0.05), door * house);
	col = mix(col, wall * 0.55, step(UV.y, 0.35) * house * (1.0 - door));
	pane *= 1.0 - (shop + door * house) * close;
	// Painted-on parts (stone trim, shop fronts and awnings, doors) are smooth: no brick relief on them.
	float flat_part = clamp(trim * upper * close + shop * (step(UV.y, 2.6) + awn) + door * house, 0.0, 1.0);
	// Roof faces carry their block's roof colour in COLOR.rgb and its share in UV.x (city_level._box).
	col = mix(col, wall * mix(1.0, 0.85 + 0.3 * fract(COLOR.a * 13.7), UV.x), roof);
	// Outbreak: the same patchy, growing set of sick buildings as the ground shader paints.
	float reach = 1.0 - smoothstep(0.0, 1.0, length(centre - ob_g) / (300.0 + 200000.0 * outbreak + 7.0e6 * outbreak * outbreak));
	float sick = step(fract(COLOR.a * 7.31), 0.4 * reach) * step(0.0005, outbreak);
	float prot = step(fract(COLOR.a * 3.17), protect * 0.8);
	col = mix(col, mix(vec3(0.50, 0.08, 0.05), vec3(0.12, 0.24, 0.45), prot), sick * roof * 0.5);
	EMISSION = mix(vec3(0.8, 0.12, 0.04), vec3(0.15, 0.35, 0.8), prot) * sick * (roof * 0.12 + pane * 0.6);
	// Ground contact: walls darken toward the pavement (no SSAO on the mobile renderer).
	float contact = mix(0.62, 1.0, smoothstep(0.0, 2.2, UV.y)) * (1.0 - roof) + roof;
	ALBEDO = col * contact;
	NORMAL_MAP = nm;
	NORMAL_MAP_DEPTH = (1.0 - smoothstep(0.05, 0.6, px_m)) * (1.0 - pane) * (1.0 - flat_part);
	ROUGHNESS = mix(0.9, 0.08, pane);
	METALLIC = pane * 0.5;
	ALPHA = alpha;
}
