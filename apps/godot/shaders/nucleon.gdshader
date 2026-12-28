shader_type spatial;
// A proton or neutron: a glowing ball of gluon field, churning, brightest round its three moving quarks.
// Ones nearer the camera than near_cut drop out so the one at the focus stays in sight; fade dithers.
render_mode unshaded, fog_disabled, shadows_disabled, cull_back;
uniform vec4 col : source_color = vec4(0.85, 0.3, 0.28, 1.0);
uniform float fade = 1.0;
uniform float near_cut = 0.0;
uniform float phase = 0.0;
varying vec3 v_obj; varying vec3 v_eye;
float h3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float n3(vec3 p) {
	vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
		mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
void vertex() { v_obj = VERTEX; v_eye = (inverse(MODELVIEW_MATRIX) * vec4(0.0, 0.0, 0.0, 1.0)).xyz; }
void fragment() {
	if (-VERTEX.z < near_cut) discard;
	if (fade < 0.999 && fract(52.9829189 * fract(dot(FRAGCOORD.xy, vec2(0.06711056, 0.00583715)))) > fade) discard;
	vec3 n = normalize(NORMAL); vec3 rd = normalize(v_obj - v_eye); float t = TIME * 0.9 + phase;
	vec3 q1 = 0.42 * vec3(sin(t), cos(t * 1.3), sin(t * 0.7 + 1.0)), q2 = 0.42 * vec3(cos(t * 0.8), sin(t * 0.9 + 2.0), sin(t * 1.1)), q3 = 0.42 * vec3(sin(t * 0.6 + 4.0), sin(t * 1.2), cos(t * 0.7));
	float len = clamp(-2.0 * dot(v_obj, rd), 0.0, 2.0), dt = len / 9.0, left = 1.0; vec3 sum = vec3(0.0);
	float s = dt * (0.3 + 0.7 * fract(52.9829189 * fract(dot(FRAGCOORD.xy, vec2(0.06711056, 0.00583715)))));
	for (int i = 0; i < 9; i++) {
		vec3 p = v_obj + rd * s; float r = length(p);
		float w = n3(p * 3.4 + vec3(0.0, t * 0.5, phase)) ; float f = 1.0 - abs(2.0 * n3(p * 5.2 + w * 1.6 - vec3(t * 0.4, 0.0, phase)) - 1.0);
		float g = exp(-14.0 * dot(p - q1, p - q1)) + exp(-14.0 * dot(p - q2, p - q2)) + exp(-14.0 * dot(p - q3, p - q3));
		float d = (0.5 + 3.4 * pow(f, 5.0) + 3.0 * g) * smoothstep(1.02, 0.7, r);
		float o = 1.0 - exp(-d * dt * 1.9);
		sum += left * o * (col.rgb * (0.35 + 1.5 * pow(f, 4.0)) + mix(col.rgb, vec3(1.0, 0.92, 0.8), 0.6) * g * 1.7); left *= 1.0 - o; s += dt;
	}
	float lit = 0.55 + 0.45 * dot(n, normalize(vec3(0.4, 0.6, 0.7))); float rim = pow(1.0 - max(dot(n, VIEW), 0.0), 2.2);
	ALBEDO = sum * (0.55 + 0.6 * lit) + col.rgb * left * 0.10 + mix(col.rgb, vec3(1.0), 0.25) * rim * 0.55;
}
