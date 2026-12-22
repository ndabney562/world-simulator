shader_type spatial;
// Moving cars (one MultiMesh). Mesh in metres, forward +X. COLOR.g = 1 on the cabin, COLOR.b = 1 on wheels.
// Windows, lights, grille, door seams, wheel arches and rims are painted by position on the car.
// INSTANCE_CUSTOM (all 0..1, custom data is stored normalised): x phase, y speed / 20 m/s,
// z paint, w length of the drive / 400 m.
// Each car drives its segment and shrinks away at the ends, so a short segment never pops.
uniform float grow = 1.0;
uniform float cabs = 1.0;   // 1: some are yellow cabs (New York)
varying float v_paint;
varying vec3 v_p;   // position and normal on the car, in metres
varying vec3 v_n;
const float WHEEL_X = 1.38;   // zoom_level.gd CAR_WHEEL_X, CAR_WHEEL_R
const float WHEEL_R = 0.33;
void vertex() {
	v_p = VERTEX; v_n = NORMAL;
	float len = INSTANCE_CUSTOM.w * 400.0;
	float u = fract(INSTANCE_CUSTOM.x + TIME * INSTANCE_CUSTOM.y * 20.0 / len);
	float s = smoothstep(0.0, 0.05, u) * smoothstep(1.0, 0.95, u) * grow;
	VERTEX = VERTEX * s + vec3(u * len, 0.0, 0.0);
	v_paint = INSTANCE_CUSTOM.z;
}
void fragment() {
	// Mostly white, grey, black and silver, with the odd colour and yellow cabs.
	vec3 paint = v_paint < 0.25 ? vec3(0.75) : v_paint < 0.45 ? vec3(0.03) : v_paint < 0.6 ? vec3(0.32) :
		v_paint < 0.72 ? mix(vec3(0.13, 0.14, 0.15), vec3(0.72, 0.42, 0.02), cabs) : v_paint < 0.80 ? vec3(0.22, 0.02, 0.02) : v_paint < 0.9 ? vec3(0.03, 0.06, 0.14) : vec3(0.42, 0.40, 0.36);
	vec3 n = normalize(v_n);
	float az = abs(v_p.z);
	float side = smoothstep(0.55, 0.75, abs(n.z));
	float body = (1.0 - COLOR.g) * (1.0 - COLOR.b);
	// Cabin: glass between the belt and the roof, with painted pillars at the corners and mid-door.
	float pillar = max(step(0.80, min(abs(UV.x), abs(UV.y))), side * step(abs(v_p.x + 0.38), 0.045));
	float glass = COLOR.g * step(v_p.y, 1.34) * (1.0 - pillar);
	// Body: wheel arches and sills dark, door seams, grille, plates' bumper line, lights at the corners.
	float wd = length(vec2(abs(v_p.x) - WHEEL_X, v_p.y - WHEEL_R));
	float dark = body * max(side * step(wd, WHEEL_R + 0.07), step(v_p.y, 0.29));
	float seam = side * step(0.34, v_p.y) * max(max(step(abs(v_p.x - 0.72), 0.008), step(abs(v_p.x + 0.38), 0.008)), step(abs(v_p.x + 0.98), 0.008));
	float front = step(2.0, v_p.x); float rear = step(v_p.x, -2.08);
	float grille = body * front * step(az, 0.42) * step(0.40, v_p.y) * step(v_p.y, 0.56);
	float head = body * front * step(0.48, az) * step(0.54, v_p.y) * step(v_p.y, 0.68);
	float tail = body * rear * step(0.46, az) * step(0.62, v_p.y) * step(v_p.y, 0.80);
	// Wheels: a five-spoke alloy rim inside the tyre.
	vec2 w = vec2(abs(v_p.x) - WHEEL_X, v_p.y - WHEEL_R);
	float wr = length(w);
	float spoke = step(0.1, cos(atan(w.y, w.x) * 5.0));
	float rim = COLOR.b * step(0.9, abs(n.z)) * step(wr, 0.22) * max(spoke, max(step(0.19, wr), step(wr, 0.06)));
	vec3 col = mix(paint, vec3(0.02, 0.03, 0.04), glass);
	col = mix(col, vec3(0.012), max(max(dark, grille), body * seam * 0.8));
	col = mix(col, vec3(0.55, 0.57, 0.6), head);
	col = mix(col, vec3(0.45, 0.01, 0.01), tail);
	col = mix(col, vec3(0.015), COLOR.b * (1.0 - rim));
	col = mix(col, vec3(0.5), rim);
	float rough = max(max(dark, grille), COLOR.b * (1.0 - rim));
	ALBEDO = col;
	EMISSION = vec3(0.35, 0.01, 0.01) * tail;
	ROUGHNESS = mix(mix(0.28, 0.05, glass), 0.9, rough);
	METALLIC = mix(mix(0.35, 0.0, max(glass, max(head, tail))), 0.0, rough);
}
