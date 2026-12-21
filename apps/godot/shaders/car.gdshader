shader_type spatial;
// Moving cars (one MultiMesh). Mesh in metres, forward +X. COLOR.g = 1 on glass, COLOR.b = 1 on wheels.
// INSTANCE_CUSTOM (all 0..1, custom data is stored normalised): x phase, y speed / 20 m/s,
// z paint, w length of the drive / 400 m.
// Each car drives its segment and shrinks away at the ends, so a short segment never pops.
uniform float grow = 1.0;
varying float v_paint;
void vertex() {
	float len = INSTANCE_CUSTOM.w * 400.0;
	float u = fract(INSTANCE_CUSTOM.x + TIME * INSTANCE_CUSTOM.y * 20.0 / len);
	float s = smoothstep(0.0, 0.05, u) * smoothstep(1.0, 0.95, u) * grow;
	VERTEX = VERTEX * s + vec3(u * len, 0.0, 0.0);
	v_paint = INSTANCE_CUSTOM.z;
}
void fragment() {
	// Mostly white, grey, black and silver, with the odd colour and yellow cabs.
	vec3 paint = v_paint < 0.25 ? vec3(0.75) : v_paint < 0.45 ? vec3(0.03) : v_paint < 0.6 ? vec3(0.32) :
		v_paint < 0.72 ? vec3(0.75, 0.55, 0.05) : v_paint < 0.82 ? vec3(0.35, 0.03, 0.03) : vec3(0.05, 0.12, 0.3);
	vec3 col = mix(paint, vec3(0.02, 0.03, 0.04), COLOR.g);
	col = mix(col, vec3(0.015), COLOR.b);
	ALBEDO = col;
	ROUGHNESS = mix(mix(0.3, 0.05, COLOR.g), 0.9, COLOR.b);
	METALLIC = 0.4 * (1.0 - COLOR.b);
}
