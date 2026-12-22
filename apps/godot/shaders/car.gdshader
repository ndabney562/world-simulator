shader_type spatial;
// Moving cars (one MultiMesh). Mesh in metres, forward +X. UV.x is what a face is made of (scripts/build_godot_car.py).
// Shut lines, lamp bulbs, plate letters and tyre ribs are drawn by position on the car.
// INSTANCE_CUSTOM (all 0..1, custom data is stored normalised): x phase, y speed / 20 m/s,
// z paint, w length of the drive / 400 m.
// Each car drives its segment and shrinks away at the ends, so a short segment never pops.
uniform float grow = 1.0;
uniform float cabs = 1.0;   // 1: some are yellow cabs (New York)
varying float v_paint;
varying vec3 v_p;   // position and normal on the car, in metres
varying vec3 v_n;
varying float v_id;
varying float v_far;
const float WHEEL_X = 1.38;   // zoom_level.gd CAR_WHEEL_X, CAR_WHEEL_R
const float WHEEL_R = 0.33;
void vertex() {
	v_p = VERTEX; v_n = NORMAL; v_id = UV.x; v_far = UV.y;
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
	int id = int(v_id * 10.0);   // 0 paint, 1 glass, 2 tyre, 4 black trim, 5 headlamp, 6 tail lamp, 7 plate
	float side = smoothstep(0.55, 0.75, abs(normalize(v_n).z));
	float rough = 0.3; float metal = 0.25; vec3 col = paint; vec3 glow = vec3(0.0); float coat = 0.0;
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
		// The light version carries its lamps in the paint.
		float dirt = smoothstep(0.55, 0.22, v_p.y) * (0.35 + 0.4 * fract(v_paint * 37.0));
		col = mix(paint, vec3(0.10, 0.09, 0.08), dirt * 0.6);
		col = mix(col, vec3(0.008), seam * 0.85);
		rough = mix(0.38, 0.8, dirt); coat = (1.0 - dirt) * (1.0 - seam);
		col = mix(col, vec3(0.5), handle);
		float lamp = step(0.42, abs(v_p.z)) * step(0.60, v_p.y) * step(v_p.y, 0.90) * step(0.5, v_far);
		col = mix(col, vec3(0.55), lamp * step(2.1, v_p.x)); col = mix(col, vec3(0.30, 0.008, 0.008), lamp * step(v_p.x, -2.15));
	} else if (id == 1) {
		// Dark tinted glass: the seats and wheel show faintly as darker shapes, brighter towards the sky.
		float seat = smoothstep(0.02, 0.0, abs(v_p.x + 0.15) - 0.12) + smoothstep(0.02, 0.0, abs(v_p.x + 1.05) - 0.10);
		col = mix(vec3(0.030, 0.036, 0.038), vec3(0.010), side * clamp(seat, 0.0, 1.0) * step(v_p.y, 1.24)); rough = 0.04; metal = 0.0;
	} else if (id == 2) {
		float wr = length(vec2(abs(v_p.x) - WHEEL_X, v_p.y - WHEEL_R));
		float face = step(0.9, abs(normalize(v_n).z)); float sp = abs(fract(atan(v_p.y - WHEEL_R, abs(v_p.x) - WHEEL_X) / TAU * 5.0) - 0.5) * wr * 1.26;
		float rim = face * step(wr, 0.232) * max(max(step(0.205, wr), step(wr, 0.055)), smoothstep(0.032, 0.026, abs(sp - 0.018)));
		col = vec3(0.018) * (1.0 + 0.8 * step(0.5, fract(wr * 45.0)) * step(0.25, wr)); rough = 0.92; metal = 0.0;
		col = mix(mix(col, vec3(0.006), face * step(wr, 0.232)), vec3(0.46, 0.47, 0.49) * (0.75 + 0.25 * smoothstep(0.02, 0.2, wr)), rim); rough = mix(rough, 0.35, rim); metal = 0.6 * rim;
	} else if (id == 4) { col = vec3(0.012); rough = 0.75; metal = 0.0; }
	else if (id == 5) {
		float bulb = smoothstep(0.045, 0.03, min(length(vec2(abs(v_p.z) - 0.53, v_p.y - 0.665)), length(vec2(abs(v_p.z) - 0.65, v_p.y - 0.665))));
		col = mix(vec3(0.20, 0.21, 0.22), vec3(0.85), bulb); rough = 0.08; metal = 0.2; glow = vec3(0.25, 0.24, 0.21) * bulb;
	} else if (id == 6) { col = mix(vec3(0.30, 0.008, 0.008), vec3(0.6, 0.55, 0.5), step(abs(v_p.y - 0.815), 0.012)); rough = 0.12; metal = 0.0; glow = vec3(0.12, 0.003, 0.003); }
	else if (id == 7) {
		vec2 q = vec2(v_p.z, v_p.y - (v_p.x > 0.0 ? 0.44 : 0.70));
		float ink = step(abs(q.y), 0.026) * step(abs(q.x), 0.15) * step(0.35, fract(q.x * 21.0)) * step(0.25, fract(sin(floor(q.x * 63.0) * 12.9 + floor(q.y * 60.0) * 4.1 + v_paint * 91.0) * 437.5));
		col = mix(vec3(0.62, 0.62, 0.58), vec3(0.03, 0.04, 0.10), ink); rough = 0.5; metal = 0.0;
	}
	ALBEDO = col; EMISSION = glow; ROUGHNESS = rough; METALLIC = metal; SPECULAR = 0.5;
	CLEARCOAT = coat; CLEARCOAT_ROUGHNESS = 0.06;
}
