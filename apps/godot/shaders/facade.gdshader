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
void vertex() {
	mp = VERTEX; tint = COLOR;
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
		else if (kind == 2) { s = texture(t_wbrick, uv).rgb / vec3(0.723, 0.683, 0.656); n = texture(n_wbrick, uv).rgb; }
		else { s = texture(t_plaster, uv / 3.0).rgb / vec3(0.679, 0.653, 0.630); n = texture(n_plaster, uv / 3.0).rgb; }
		// Rain streaks and soot: under the sills, and a slow change along the wall.
		vec3 grime = tx.rgb / vec3(0.42, 0.18, 0.09);
		ALBEDO = wall * s * mix(vec3(1.0), clamp(grime, 0.6, 1.3), 0.6);
		NORMAL_MAP = n;
		TANGENT = normalize((MODEL_NORMAL_MATRIX * vec3(1.0, 0.0, 0.0))); TANGENT = normalize((VIEW_MATRIX * vec4(TANGENT, 0.0)).xyz);
		BINORMAL = normalize((VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
	} else if (part_kind == 1) {
		float l = dot(tx.rgb, vec3(0.333));
		vec3 pale = vec3(0.60, 0.58, 0.53) * clamp(0.75 + l * 6.0, 0.7, 1.15);
		vec3 green = vec3(0.035, 0.07, 0.05) * clamp(0.6 + l * 14.0, 0.6, 1.6);
		float pick = fract(a * 23.0);
		ALBEDO = pick < 0.5 ? pale : (pick < 0.65 ? green : tx.rgb);
		NORMAL_MAP = texture(t_normal, UV).rgb; ROUGHNESS = 0.5;
	} else if (part_kind == 2) {
		// The room behind the glass: a blind part-way down, curtains to the sides, or dark; seen 20 cm in.
		vec3 nx = normalize((VIEW_MATRIX * vec4(normalize(MODEL_NORMAL_MATRIX * vec3(1.0, 0.0, 0.0)), 0.0)).xyz);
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
		float fr = 0.20 + 0.72 * pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 3.0);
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
	} else {
		ALBEDO = tx.rgb; NORMAL_MAP = texture(t_normal, UV).rgb; ROUGHNESS = 0.55;
	}
}
