shader_type spatial;
// The virion's fatty envelope (a lipid bilayer) with membrane proteins as small bumps. Mesh units nm.
uniform float fade = 1.0;
varying vec3 v_obj;
float h3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
float vnoise(vec3 p) {
	vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
		mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
void vertex() {
	v_obj = VERTEX;
	VERTEX += NORMAL * (vnoise(VERTEX * 0.35) - 0.5) * 1.2;
}
void fragment() {
	if (fade < 1.0 && fract(sin(dot(FRAGCOORD.xy, vec2(12.9898, 78.233))) * 43758.5453) > fade) discard;
	float heads = vnoise(v_obj * 1.6);                   // lipid head groups, ~0.6 nm apart
	float prot = smoothstep(0.78, 0.86, vnoise(v_obj * 0.28 + 7.0));   // membrane proteins
	vec3 col = mix(vec3(0.62, 0.50, 0.34), vec3(0.80, 0.68, 0.48), heads);
	col = mix(col, vec3(0.55, 0.28, 0.22), prot);
	ALBEDO = col;
	ROUGHNESS = 0.7;
	float fres = pow(1.0 - abs(dot(normalize(NORMAL), normalize(VIEW))), 2.5);
	EMISSION = vec3(0.9, 0.6, 0.4) * fres * 0.18;
}
