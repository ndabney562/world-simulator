shader_type spatial;
// Moving cars (one MultiMesh). Mesh in metres, forward +X. UV.x is what a face is made of (scripts/build_godot_car.py).
// Shut lines, lamp bulbs, plate letters and tyre ribs are drawn by position on the car.
// INSTANCE_CUSTOM (all 0..1, custom data is stored normalised): x phase, y speed / 20 m/s,
// z paint, w length of the drive / 400 m.
// A car with y over 0.7 keeps to the signals (scripts/traffic.gd, whose where() is this sum): x then packs its place in the
// queue, its half of the cycle and whether its block's ends have stop bars. Any other car drives its segment over and over
// and shrinks away at the ends, so a short segment never pops.
uniform float grow = 1.0;
uniform float cabs = 1.0;   // 1: some are yellow cabs (New York)
varying float v_paint;
varying vec3 v_p;   // position and normal on the car, in metres
varying vec3 v_n;
varying float v_id;
varying float v_far;
varying flat float v_lit;     // 1 driving: lamps on
varying flat float v_brake;   // 1 slowing or waiting
const float CYCLE = 28.0; const float LAG = 0.8; const float HEADWAY = 1.25; const float GAP = 6.4; const float PULL = 2.4; const float BRAKE = 2.8; const float RUN_OUT = 26.0;
const float WHEEL_X = 1.38;   // zoom_level.gd CAR_WHEEL_X, CAR_WHEEL_R
const float WHEEL_R = 0.33;
const int GLYPH[17] = {31599, 11415, 29671, 29647, 23497, 31183, 31215, 29257, 31727, 31695, 11245, 31204, 23533, 4719, 23469, 18727, 29842};   // 0-9 A F H J K L T, 3 x 5
// What a shiny panel mirrors out on a street: the road, the houses along it with their dark windows, and the sky over the roofs.
vec3 street_in(vec3 r, float soft) {
	float az = atan(r.x, r.z) * 3.5; float i = floor(az); float f = smoothstep(0.5 - soft * 2.0 - 0.02, 0.5 + soft * 2.0 + 0.02, fract(az));
	float h0 = fract(sin(i * 12.9898) * 43758.5); float h1 = fract(sin((i + 1.0) * 12.9898) * 43758.5); float h = mix(h0, h1, f);
	vec3 house = mix(vec3(0.17, 0.09, 0.065), vec3(0.24, 0.21, 0.18), h);
	house *= 1.0 - 0.6 * smoothstep(0.0, 0.1 + soft, abs(fract(az * 4.0) - 0.5) - 0.2) * smoothstep(0.0, 0.1 + soft, abs(fract(r.y * 11.0) - 0.5) - 0.15);
	house *= 0.62 + 0.75 * smoothstep(-0.05, 0.55, r.y);   // lighter towards the cornice, where the sky gets in
	house = mix(house, vec3(0.42, 0.38, 0.32), smoothstep(0.03 + soft, 0.0, abs(r.y - 0.25 - 0.30 * h)) * 0.7);   // the cornice itself
	vec3 sky = mix(vec3(0.92, 0.94, 0.95), vec3(0.24, 0.40, 0.64), clamp(r.y * 1.1, 0.0, 1.0));
	vec3 road = mix(vec3(0.115, 0.112, 0.108), vec3(0.045), smoothstep(-0.10, -0.75, r.y));   // the lit road far off, the car's own shade under it
	return mix(mix(road, house, smoothstep(-0.03 - soft, 0.02 + soft, r.y)), sky, smoothstep(-0.02 - soft, 0.02 + soft, r.y - 0.30 - 0.30 * h));
}
float grain(vec3 p) { return fract(sin(dot(floor(p), vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
void vertex() {
	v_p = VERTEX; v_n = NORMAL; v_id = UV.x; v_far = UV.y;
	float len = INSTANCE_CUSTOM.w * 400.0;
	float x; float s; v_brake = 0.0;
	if (INSTANCE_CUSTOM.y > 0.7) {
		int code = int(round(INSTANCE_CUSTOM.x * 256.0)); float slot = float(code % 8);
		float tl = mod(TIME - float((code / 8) % 2) * CYCLE * 0.5, CYCLE) - LAG - slot * HEADWAY;
		float v = min(8.0 + 10.0 * (INSTANCE_CUSTOM.y - 0.75) / 0.2, sqrt(2.0 * len * PULL * BRAKE / (PULL + BRAKE)));
		float ta = v / PULL; float tb = v / BRAKE; float tc = (len - 0.5 * v * (ta + tb)) / v; float left = max(ta + tc + tb - tl, 0.0);
		x = tl <= 0.0 ? 0.0 : tl < ta ? 0.5 * PULL * tl * tl : tl < ta + tc ? 0.5 * v * ta + v * (tl - ta) : len - 0.5 * BRAKE * left * left;
		x -= slot * GAP; s = 1.0; v_brake = step(tl, 0.0) + step(ta + tc, tl);
		if ((code / 16) % 2 == 0) s *= smoothstep(0.0, 5.0, x);
		if ((code / 32) % 2 == 0) s *= 1.0 - smoothstep(len - RUN_OUT - 5.0, len - RUN_OUT, x);
	} else {
		float u = fract(INSTANCE_CUSTOM.x + TIME * INSTANCE_CUSTOM.y * 20.0 / len);
		s = smoothstep(0.0, 0.05, u) * (1.0 - smoothstep(0.95, 1.0, u)); x = u * len;
	}
	// Parked cars (standing still) have their lamps off.
	v_lit = step(0.001, INSTANCE_CUSTOM.y);
	VERTEX = VERTEX * s * grow + vec3(x, 0.0, 0.0);
	v_paint = INSTANCE_CUSTOM.z;
}
void fragment() {
	// Mostly white, grey, black and silver, with the odd colour and yellow cabs.
	vec3 paint = v_paint < 0.20 ? vec3(0.52, 0.52, 0.50) : v_paint < 0.45 ? vec3(0.018, 0.019, 0.021) : v_paint < 0.6 ? vec3(0.15, 0.155, 0.16) :
		v_paint < 0.72 ? mix(vec3(0.13, 0.14, 0.15), vec3(0.72, 0.42, 0.02), cabs) : v_paint < 0.80 ? vec3(0.22, 0.02, 0.02) : v_paint < 0.9 ? vec3(0.022, 0.042, 0.095) : vec3(0.23, 0.215, 0.19);
	bool solid = v_paint < 0.20 || v_paint >= 0.6 && v_paint < 0.72 && cabs > 0.5;   // plain white and cab yellow have no metal in them
	int id = int(v_id * 10.0);   // 0 paint, 1 glass, 2 tyre, 4 black trim, 5 headlamp, 6 tail lamp, 7 plate
	float side = smoothstep(0.55, 0.75, abs(normalize(v_n).z));
	float rough = 0.3; float metal = 0.25; vec3 col = paint; vec3 glow = vec3(0.0); float coat = 0.0; float shade = 1.0; float flake = 0.0;
	// How far into a wheel arch or under the sill a point is: daylight does not reach there.
	float arch = length(vec2(abs(v_p.x) - WHEEL_X, v_p.y - WHEEL_R));
	if (id == 0) {
		// Shut lines: two doors a side, the bonnet, the boot and the filler flap; road dirt low down.
		float w = max(fwidth(v_p.x), 0.004); float wy = max(fwidth(v_p.y), 0.004); float wz = max(fwidth(v_p.z), 0.004);
		float low_ = step(0.30, v_p.y);
		vec3 dx = abs(vec3(v_p.x) - vec3(0.80, -0.41, -1.30 + 0.35 * smoothstep(0.75, 0.35, v_p.y)));
		float seam = side * low_ * step(v_p.y, 1.0) * (1.0 - smoothstep(0.0, w, min(dx.x, min(dx.y, dx.z)) - 0.003));
		float up_ = 1.0 - side;
		float edge = min(abs(abs(v_p.z) - 0.74), 1.0);
		seam = max(seam, up_ * step(1.0, v_p.x) * step(v_p.x, 2.1) * (1.0 - smoothstep(0.0, wz, edge - 0.003)));
		seam = max(seam, up_ * step(v_p.x, -1.80) * (1.0 - smoothstep(0.0, wz, abs(abs(v_p.z) - 0.70) - 0.003)));
		seam = max(seam, up_ * step(v_p.y, 1.12) * step(abs(v_p.z), 0.72) * (1.0 - smoothstep(0.0, w, abs(v_p.x + 1.80) - 0.003)));
		vec2 cap = abs(v_p.xy - vec2(-1.62, 0.80)) - 0.055; float cd = abs(max(cap.x, cap.y));
		seam = max(seam, side * step(0.0, v_p.z) * (1.0 - smoothstep(0.0, wy, cd - 0.002)));
		vec2 hd = abs(vec2(min(abs(v_p.x + 0.24), abs(v_p.x + 1.16)), v_p.y - 0.835)); float handle = side * step(hd.x, 0.085) * step(hd.y, 0.013);
		seam = max(seam, side * step(hd.x, 0.075) * step(abs(v_p.y - 0.812), 0.012) * 0.7);
		// Behind: the boot lid's edge, the bumper's top line, its black lower lip and the red reflectors in it.
		vec3 nn = normalize(v_n); float rear = step(0.5, -nn.x); float az = abs(v_p.z);
		float lid = max(az - 0.60, 0.55 - v_p.y);
		seam = max(seam, rear * step(v_p.y, 1.0) * (1.0 - smoothstep(0.0, max(wz, wy), abs(lid) - 0.003)));
		seam = max(seam, rear * step(0.60, az) * (1.0 - smoothstep(0.0, wy, abs(v_p.y - 0.55) - 0.003)));
		seam = max(seam, step(2.0, abs(v_p.x)) * smoothstep(0.36, 0.34, v_p.y));
		float reflector = rear * step(abs(az - 0.62), 0.07) * step(abs(v_p.y - 0.44), 0.016);
		float badge = rear * step(length(vec2(v_p.z, (v_p.y - 0.855) * 1.5)), 0.042);
		// The light version carries its lamps in the paint.
		float dirt = smoothstep(0.55, 0.22, v_p.y) * (0.35 + 0.4 * fract(v_paint * 37.0));
		col = mix(paint, vec3(0.10, 0.09, 0.08), dirt * 0.6);
		col = mix(col, vec3(0.008), seam * 0.85);
		// Lacquer over metal flakes: each flake lies at its own tilt and flashes on its own; far off they blend into a sheen.
		flake = (solid ? 0.0 : 1.0) * (1.0 - dirt) * (1.0 - seam);
		float near_ = 1.0 - smoothstep(0.0015, 0.006, max(w, wy) * 0.5); float g1 = grain(v_p * 420.0);
		col *= 1.0 + flake * near_ * (0.9 * step(0.93, g1) + 0.24 * (g1 - 0.5));
		metal = solid ? 0.0 : 0.62; rough = mix((solid ? 0.42 : 0.34) + 0.05 * (grain(v_p * 9.0) - 0.5), 0.85, dirt); metal *= 1.0 - dirt; coat = (1.0 - dirt * 0.85) * (1.0 - seam);
		shade = mix(1.0, mix(0.16, 1.0, smoothstep(0.335, 0.475, arch)), side) * mix(0.35, 1.0, smoothstep(0.20, 0.40, v_p.y));
		col = mix(col, vec3(0.5), max(handle, badge)); col = mix(col, vec3(0.35, 0.01, 0.01), reflector);
		float lamp = step(0.42, abs(v_p.z)) * step(0.60, v_p.y) * step(v_p.y, 0.90) * step(0.5, v_far);
		col = mix(col, vec3(0.55), lamp * step(2.1, v_p.x)); col = mix(col, vec3(0.30, 0.008, 0.008), lamp * step(v_p.x, -2.15));
		glow += lamp * v_lit * (vec3(1.5, 1.4, 1.2) * step(2.1, v_p.x) + vec3(0.55, 0.012, 0.008) * (1.0 + 1.6 * v_brake) * step(v_p.x, -2.15)); coat *= 1.0 - lamp;
	} else if (id == 1) {
		// Dark tinted glass: the seats and wheel show faintly as darker shapes, brighter towards the sky.
		float seat = smoothstep(0.02, 0.0, abs(v_p.x + 0.15) - 0.12) + smoothstep(0.02, 0.0, abs(v_p.x + 1.05) - 0.10);
		col = mix(vec3(0.008, 0.011, 0.012), vec3(0.003), side * clamp(seat, 0.0, 1.0) * step(v_p.y, 1.24)); rough = 0.04; metal = 0.0;
		col = mix(col, vec3(0.017, 0.016, 0.016), (1.0 - side) * (1.0 - smoothstep(0.08, 0.14, length(vec2(abs(v_p.z) - 0.36, (v_p.y - 1.13) * 1.9)))));   // headrests
	} else if (id == 2) {
		float wr = length(vec2(abs(v_p.x) - WHEEL_X, v_p.y - WHEEL_R));
		float face = step(0.9, abs(normalize(v_n).z)); float sp = abs(fract(atan(v_p.y - WHEEL_R, abs(v_p.x) - WHEEL_X) / TAU * 5.0) - 0.5) * wr * 1.26;
		float rim = face * step(wr, 0.232) * max(max(step(0.205, wr), step(wr, 0.055)), smoothstep(0.032, 0.026, abs(sp - 0.018)));
		col = vec3(0.018) * (1.0 + 0.8 * step(0.5, fract(wr * 45.0)) * step(0.25, wr)); rough = 0.92; metal = 0.0;
		col = mix(mix(col, vec3(0.006), face * step(wr, 0.232)), vec3(0.46, 0.47, 0.49) * (0.75 + 0.25 * smoothstep(0.02, 0.2, wr)), rim); rough = mix(rough, 0.28, rim); metal = 0.75 * rim;
		shade = mix(0.12, 1.0, smoothstep(0.66, 0.34, v_p.y)) * mix(0.30, 1.0, face);   // the top of the tyre is up in the arch; its tread is hidden
		glow += rim * vec3(0.05, 0.055, 0.06) * smoothstep(0.2, 0.9, normalize(v_n).z * 0.5 + 0.5);
	} else if (id == 4) { col = vec3(0.012); rough = 0.75; metal = 0.0; shade = mix(0.15, 1.0, smoothstep(0.30, 0.50, arch)); }
	else if (id == 5) {
		float bulb = smoothstep(0.045, 0.03, min(length(vec2(abs(v_p.z) - 0.53, v_p.y - 0.665)), length(vec2(abs(v_p.z) - 0.65, v_p.y - 0.665))));
		// Behind clear plastic: a dark housing, two chrome bowls each round a projector, and a strip of daytime light under them.
		float bowl = min(length(vec2(abs(v_p.z) - 0.53, v_p.y - 0.665)), length(vec2(abs(v_p.z) - 0.65, v_p.y - 0.665)));
		float strip = smoothstep(0.010, 0.006, abs(v_p.y - 0.605)) * step(0.46, abs(v_p.z));
		col = mix(vec3(0.045), vec3(0.62, 0.64, 0.66) * (0.55 + 0.45 * sin(bowl * 260.0)), smoothstep(0.062, 0.056, bowl)); col = mix(col, vec3(0.85), max(bulb, strip));
		rough = 0.10; metal = 0.5 * (1.0 - bulb); glow = vec3(0.10) * bulb + v_lit * (vec3(3.4, 3.2, 2.8) * bulb + vec3(1.9, 1.95, 2.0) * strip + vec3(0.45, 0.43, 0.38) * smoothstep(0.085, 0.03, bowl));
	} else if (id == 6) {
		// Red plastic over rows of diodes: a tail strip that stays lit, a brake field that flares, the clear reversing lens.
		float clear_ = step(abs(v_p.y - 0.815), 0.012); vec2 led = abs(fract(vec2(v_p.z * 38.0, v_p.y * 38.0)) - 0.5); float dots = mix(smoothstep(0.42, 0.18, length(led)), 0.45, smoothstep(0.004, 0.014, fwidth(v_p.y) + fwidth(v_p.z)));
		col = mix(vec3(0.20, 0.004, 0.005) * (0.6 + 0.6 * dots), vec3(0.6, 0.55, 0.5), clear_); rough = 0.10; metal = 0.0;
		glow = (1.0 - clear_) * (vec3(0.05, 0.001, 0.001) + v_lit * vec3(1.0, 0.018, 0.012) * (0.30 + 0.5 * dots + v_brake * (0.7 + 2.6 * dots)));
	}
	else if (id == 7) {
		vec2 q = vec2(v_p.z, v_p.y - (v_p.x > 0.0 ? 0.44 : 0.70));
		// Three letters, a gap, four figures; from far off they run together.
		vec2 g = vec2((v_p.x > 0.0 ? -q.x : q.x) / 0.034 + 4.0, 0.5 - q.y / 0.056); int ci = int(floor(g.x)); vec2 cellp = vec2(fract(g.x) * 4.0, g.y * 5.0);
		float ink = 0.0;
		if (ci >= 0 && ci < 8 && ci != 3 && cellp.x < 3.0 && g.y >= 0.0 && g.y < 1.0) {
			float hr = fract(sin(float(ci) * 12.9 + v_paint * 91.0) * 437.5); int gl = GLYPH[ci < 3 ? 10 + int(hr * 6.99) : int(hr * 9.99)];
			ink = float((gl >> (14 - int(cellp.y) * 3 - int(cellp.x))) & 1);
		}
		ink = mix(ink, 0.42 * step(abs(q.y), 0.028) * step(abs(q.x), 0.136), smoothstep(0.004, 0.012, fwidth(q.y)));
		col = mix(vec3(0.62, 0.62, 0.58), vec3(0.03, 0.04, 0.10), ink); rough = 0.5; metal = 0.0;
	}
	// The street mirrored in glass and lacquer. Panes and panels bulge a little, which bends the houses in them.
	if (id == 0 || id == 1 || id == 5 || id == 6) {
		// Tail and nose are rounded from top to bottom too: they catch sky above and road below.
		float ends = smoothstep(0.55, 0.85, abs(normalize(v_n).x)) * (id == 0 ? 1.0 : 0.4);
		NORMAL = normalize(NORMAL + (VIEW_MATRIX * vec4(0.0, clamp((v_p.y - 0.66) * 1.3, -0.45, 0.45) * ends, 0.0, 0.0)).xyz);
		vec3 bent = normalize(NORMAL + (VIEW_MATRIX * MODEL_MATRIX * vec4(0.0, 0.0, v_p.z * 0.22 * (1.0 - side), 0.0)).xyz / length(MODEL_MATRIX[2].xyz));
		vec3 rw = normalize((INV_VIEW_MATRIX * vec4(reflect(-VIEW, bent), 0.0)).xyz);
		float fz = pow(1.0 - clamp(dot(bent, VIEW), 0.0, 1.0), 5.0);
		float k = id == 1 ? 0.10 + 0.80 * fz : id == 0 ? (0.065 + 0.85 * fz) * coat : 0.06 + 0.6 * fz;
		// Two layers: the flakes give back a blurred street in the paint's own colour, the lacquer over them a sharp white one.
		vec3 under = flake > 0.0 ? street_in(rw, 0.30) * col * flake * 1.1 : vec3(0.0);
		glow += (under * (1.0 - k) + street_in(rw, id == 1 ? 0.012 : 0.022) * k) * mix(0.35, 1.0, shade); col *= 1.0 - k;
		if (id == 1) col += vec3(0.010, 0.016, 0.022) * smoothstep(1.18, 1.36, v_p.y) * (1.0 - side);   // the shaded band along the top of the windscreen
	}
	col *= shade; coat *= shade; AO = shade; AO_LIGHT_AFFECT = 0.4;
	ALBEDO = col; EMISSION = glow; ROUGHNESS = rough; METALLIC = metal; SPECULAR = id == 1 ? 0.1 : 0.5;
	CLEARCOAT = coat; CLEARCOAT_ROUGHNESS = 0.03;
}
