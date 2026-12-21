shader_type spatial;
// Street and yard trees (one MultiMesh). COLOR: vertex tint (trunk / crown), INSTANCE_CUSTOM.x: random.
uniform float grow = 1.0;   // 0..1, trees rise in as they become bigger than a pixel
uniform float near_cut = 0.0;   // 0..1 at street scale: trees between the camera and the focus step aside
varying float v_rnd;
varying vec3 v_obj;
void vertex() {
	// A tree standing in the line of sight from the camera to the focus (the world origin) would fill
	// the frame when you walk the street, so at street scale it shrinks away.
	vec2 c = CAMERA_POSITION_WORLD.xz; vec2 q = MODEL_MATRIX[3].xz;
	float t = dot(q, c) / max(dot(c, c), 1e-6);
	float side = length(q - c * t) / max(length(c), 1e-6);
	float block = step(0.12, t) * (1.0 - smoothstep(0.10, 0.22, side));
	VERTEX *= grow * (1.0 - near_cut * block);
	v_rnd = INSTANCE_CUSTOM.x;
	v_obj = VERTEX;
}
float h3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
void fragment() {
	float crown = step(0.5, COLOR.g);
	vec3 leaf = mix(vec3(0.045, 0.10, 0.030), vec3(0.11, 0.17, 0.045), v_rnd);
	leaf *= 0.75 + 0.5 * h3(floor(v_obj * 2.2) + v_rnd * 13.0);
	ALBEDO = mix(vec3(0.10, 0.075, 0.05), leaf, crown);
	ROUGHNESS = 0.9;
	SPECULAR = 0.2;
}
