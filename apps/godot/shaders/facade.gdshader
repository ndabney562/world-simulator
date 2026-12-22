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
uniform float alpha = 1.0;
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
	rnd = fract(sin(dot(MODEL_MATRIX[3].xyz * 7.0 + float(INSTANCE_ID) * 0.37, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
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
		// Rain streaks and soot: under the sills, and a slow change along the wall.
		vec3 grime = tx.rgb / vec3(0.42, 0.18, 0.09);
		ALBEDO = wall * s * mix(vec3(1.0), clamp(grime, 0.6, 1.3), 0.6);
		NORMAL_MAP = n;
		TANGENT = normalize(bay_x); TANGENT = normalize((VIEW_MATRIX * vec4(TANGENT, 0.0)).xyz);
		BINORMAL = normalize((VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
	} else if (part_kind == 1) {
		float l = dot(tx.rgb, vec3(0.333));
		vec3 pale = vec3(0.60, 0.58, 0.53) * clamp(0.75 + l * 6.0, 0.7, 1.15);
		vec3 green = vec3(0.035, 0.07, 0.05) * clamp(0.6 + l * 14.0, 0.6, 1.6);
		float pick = fract(a * 23.0);
		ALBEDO = pick < 0.55 ? pale : pick < 0.78 ? mix(wall, vec3(0.40, 0.36, 0.30), 0.6) * clamp(0.75 + l * 6.0, 0.7, 1.15) : (pick < 0.88 ? green : tx.rgb);
		NORMAL_MAP = texture(t_normal, UV).rgb; ROUGHNESS = 0.5;
	} else if (part_kind == 2) {
		// The room behind the glass: a blind part-way down, curtains to the sides, or dark; seen 20 cm in.
		vec3 nx = normalize((VIEW_MATRIX * vec4(bay_x, 0.0)).xyz);
		vec3 uy = normalize((VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
		vec3 nz = normalize(cross(nx, uy));
		vec2 slip = -vec2(dot(VIEW, nx), dot(VIEW, uy)) / max(abs(dot(VIEW, nz)), 0.15);
		vec2 q = mp.xy + slip * 0.18; vec2 far = mp.xy + slip * 2.2;
		float lit = step(0.93, fract(rnd * 9.1));
		vec3 room = mix(vec3(0.018, 0.02, 0.024), vec3(0.13, 0.085, 0.045), lit) * (0.6 + 0.6 * step(0.3, fract(far.x * 0.7 + rnd)) * step(far.y, 2.2));
		float side = abs(q.x + 1.5);
		if (fract(rnd * 5.9) < 0.55 && side > 0.42 + 0.3 * fract(rnd * 17.0)) room = vec3(0.24, 0.225, 0.20) * (0.72 + 0.28 * sin(q.x * 42.0));
		if (fract(rnd * 3.3) < 0.6 && q.y > mix(0.7, 2.2, fract(rnd * 7.7))) room = vec3(0.30, 0.29, 0.26) * (0.82 + 0.18 * step(0.25, fract(q.y * 18.0)));
		// The street and sky opposite, mirrored in the pane: a skyline of dark blocks under a pale sky.
		vec3 rw = (INV_VIEW_MATRIX * vec4(reflect(-VIEW, NORMAL), 0.0)).xyz;
		float az = atan(rw.x, rw.z) * 5.0; float roofs = 0.10 + 0.22 * fract(sin(floor(az)) * 437.5);
		vec3 mir = mix(vec3(0.07, 0.065, 0.06), mix(vec3(0.62, 0.70, 0.78), vec3(0.25, 0.42, 0.66), clamp(rw.y, 0.0, 1.0)), smoothstep(roofs - 0.02, roofs + 0.02, rw.y));
		float fr = 0.30 + 0.62 * pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 3.0);
		ALBEDO = room * (1.0 - fr); EMISSION = room * lit * 0.4 + mir * fr * 1.05; ROUGHNESS = 0.12; SPECULAR = 0.02;   // its reflection is the one drawn above
	} else if (part_kind == 3) {
		float l = dot(tx.rgb, vec3(0.333));
		ALBEDO = mix(wall, vec3(0.44, 0.41, 0.36), 0.55) * clamp(0.55 + l * 2.6, 0.55, 1.25);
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
		ROUGHNESS = 0.45; SPECULAR = 0.4;
		if (k == 0) ALBEDO = paint * worn;
		else if (k == 2) {
			// One sign over the shop's two bays, or a smaller one over a single bay.
			float half_ = tint.g; vec2 su = half_ > 0.9 ? vec2((mp.x + 3.0) / 3.0, (mp.y - 2.95) / 0.27) : vec2((mp.x + (half_ > 0.25 ? 6.0 : 3.0)) / 6.0, (mp.y - 2.95) / 0.44);
			float ink = 0.0;
			if (abs(su.y) < 0.5 && dot(NORMAL, (VIEW_MATRIX * vec4(bay_z, 0.0)).xyz) > 0.7) ink = texture(t_albedo, vec2(su.x, (floor(q3.y * 16.0) + 0.5 - su.y) / 16.0)).r;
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
		else {
			// Behind the glass: goods on a low shelf in the window, then a lit room with stocked shelves, by ray.
			vec3 nx = normalize((VIEW_MATRIX * vec4(bay_x, 0.0)).xyz);
			vec3 uy = normalize((VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz); vec3 nz = normalize(cross(nx, uy));
			vec2 slip = -vec2(dot(VIEW, nx), dot(VIEW, uy)) / max(abs(dot(VIEW, nz)), 0.06);
			vec2 p0 = vec2(mp.x + (tint.g > 0.25 && tint.g < 0.9 ? 6.0 : 3.0), mp.y); float wide = tint.g > 0.9 ? 3.0 : 6.0;
			vec2 tm = vec2((slip.x > 0.0 ? wide : 0.0) - p0.x, (slip.y > 0.0 ? 3.0 : 0.05) - p0.y) / (slip + 1e-4 * sign(slip + 1e-6));
			float dep = min(5.0, min(tm.x, tm.y)); vec2 hit = p0 + slip * dep;
			vec3 wallc = mix(vec3(0.44, 0.41, 0.35), vec3(0.34, 0.24, 0.15), q3.y); vec3 room;
			if (dep >= 4.99) {
				vec2 g2 = vec2(hit.x * 4.2, hit.y * 2.6); float r = fract(sin(dot(floor(g2) + id * 91.0, vec2(12.99, 78.23))) * 43758.5);
				room = mix(wallc, vec3(0.08) + 0.42 * fract(vec3(r * 13.0, r * 29.0, r * 47.0)) * vec3(1.0, 0.85, 0.7), step(0.2, fract(g2.y)) * step(0.12, fract(g2.x)) * step(hit.y, 2.1) * 0.85);
			} else if (dep == tm.y && slip.y > 0.0) room = vec3(0.45, 0.43, 0.39) + 1.6 * step(abs(fract(hit.x * 0.5) - 0.5), 0.06) * step(0.3, fract(dep));
			else if (dep == tm.y) room = mix(vec3(0.16, 0.10, 0.06), vec3(0.22, 0.21, 0.20), step(0.5, q3.z)) * (0.85 + 0.3 * step(0.5, fract(hit.x)));
			else room = wallc * 0.75;
			room *= mix(0.9, 0.4, dep / 5.0);
			for (int i = 0; i < 2; i++) {   // things standing in the window
				float dz = i == 0 ? 0.35 : 0.85; vec2 s = p0 + slip * dz; if (s.x < 0.1 || s.x > wide - 0.1) continue;
				float cell = floor(s.x / 0.24); float r = fract(sin(cell * 12.9 + id * 311.0 + float(i) * 7.0) * 43758.5);
				float tall = 0.62 + r * (i == 0 ? 0.28 : 0.75); float in_x = abs(fract(s.x / 0.24) - 0.5);
				if (r > 0.25 && s.y < tall && in_x < 0.28 + 0.16 * step(s.y, tall - 0.1)) { room = (vec3(0.10) + 0.5 * fract(vec3(r * 17.0, r * 31.0, r * 53.0))) * vec3(1.0, 0.88, 0.74) * (0.55 + 0.5 * (s.y / tall)) * (1.0 - in_x * 0.8); break; }
			}
			vec3 rw = (INV_VIEW_MATRIX * vec4(reflect(-VIEW, NORMAL), 0.0)).xyz;
			float az = atan(rw.x, rw.z) * 5.0; float roofs = 0.16 + 0.22 * fract(sin(floor(az)) * 437.5);
			vec3 mir = mix(vec3(0.10, 0.09, 0.08) * (0.6 + 0.8 * fract(sin(floor(az * 3.0)) * 91.7)), mix(vec3(0.62, 0.70, 0.78), vec3(0.25, 0.42, 0.66), clamp(rw.y, 0.0, 1.0)), smoothstep(roofs - 0.02, roofs + 0.02, rw.y));
			float fr = 0.07 + 0.6 * pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 3.0);
			ALBEDO = room * 0.25 * (1.0 - fr); EMISSION = room * (0.35 + 0.25 * q3.x) * (1.0 - fr) + mir * fr; ROUGHNESS = 0.1; SPECULAR = 0.02;
		}
	} else {
		ALBEDO = tx.rgb; NORMAL_MAP = texture(t_normal, UV).rgb; ROUGHNESS = 0.55;
	}
}
