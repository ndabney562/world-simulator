shader_type spatial;
// Space-filling atoms (one MultiMesh, unit sphere scaled to each atom's radius). Instance colour:
// element (CPK colours). INSTANCE_CUSTOM.x: random phase, .y: how much it jiggles (0 = still).
uniform float fade = 1.0;
uniform float heat = 1.0;     // thermal jiggle, as a share of the radius
uniform float near_cut = 0.0; // atoms nearer the camera than this (view units) are left out
void vertex() {
	float r = INSTANCE_CUSTOM.x * 50.0;
	vec3 j = vec3(sin(TIME * 7.3 + r), sin(TIME * 6.1 + r * 1.7), sin(TIME * 8.7 + r * 2.3))
		+ 0.6 * vec3(sin(TIME * 13.1 + r * 3.1), sin(TIME * 11.7 + r * 0.7), sin(TIME * 12.3 + r * 1.3));
	VERTEX += j * 0.05 * heat * INSTANCE_CUSTOM.y;
	if (-(MODELVIEW_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).z < near_cut) { VERTEX = vec3(0.0); }
}
void fragment() {
	if (fade < 1.0 && fract(sin(dot(FRAGCOORD.xy, vec2(12.9898, 78.233))) * 43758.5453) > fade) discard;
	ALBEDO = COLOR.rgb;
	ROUGHNESS = 0.32;
	SPECULAR = 0.6;
	float fres = pow(1.0 - abs(dot(normalize(NORMAL), normalize(VIEW))), 3.0);
	EMISSION = COLOR.rgb * 0.08 + vec3(0.7, 0.8, 1.0) * fres * 0.12;
}
