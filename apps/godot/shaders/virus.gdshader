shader_type spatial;
// Virus particle: envelope with club-shaped spikes. COLOR.g = 1 on spikes.
uniform float fade = 1.0;      // the level fade (dithered)
uniform float outbreak = 0.0;
uniform float vax = 0.0;     // antibodies cover it: the spikes dim
varying vec3 v_obj;
float h3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
void vertex() { v_obj = VERTEX; VERTEX *= outbreak; }
void fragment() {
	if (fade < 1.0 && fract(sin(dot(FRAGCOORD.xy, vec2(12.9898, 78.233))) * 43758.5453) > fade) discard;
	float spike = COLOR.g;
	vec3 env = vec3(0.55, 0.12, 0.08) * (0.8 + 0.4 * h3(floor(v_obj * 40.0)));
	vec3 sp = vec3(0.95, 0.45, 0.15);
	vec3 col = mix(env, mix(sp, vec3(0.45, 0.35, 0.3), vax * 0.7), spike);
	float fres = pow(1.0 - abs(dot(normalize(NORMAL), normalize(VIEW))), 2.0);
	ALBEDO = col;
	EMISSION = col * 0.25 + vec3(1.0, 0.5, 0.3) * fres * 0.4;
	ROUGHNESS = 0.45;
}
