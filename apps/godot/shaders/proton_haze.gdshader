shader_type spatial;
// Inside the proton: the gluon field, never at rest. Threads of it churn at two depths, brighter toward the rim.
render_mode unshaded, blend_add, depth_draw_never, cull_front, fog_disabled, shadows_disabled;
uniform vec4 col : source_color = vec4(0.85, 0.3, 0.28, 1.0);
uniform float fade = 1.0;
uniform float zoom = 0.0;     // log10 of how far in: the threads open up as you dive, one octave handing to the next
uniform float calm = 0.0;     // 1: the smooth, drifting electron cloud round a nucleus instead of threads
varying vec3 v_p;
float h3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float n3(vec3 p) {
	vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
		mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float threads(vec3 p, float t) {
	float w = n3(p * 0.7 + t * 0.3); float a = 1.0 - abs(2.0 * n3(p + w * 2.2 + vec3(0.0, 0.0, t)) - 1.0);
	float b = 1.0 - abs(2.0 * n3(p * 2.3 - w * 1.7 - vec3(t * 0.8, 0.0, 0.0)) - 1.0);
	return pow(a, 9.0) + 0.55 * pow(b, 11.0) + 0.22 * w * w;
}
// Where the electron might be found: soft grains that come and go.
float grains(vec2 p, float id) {
	p = mat2(vec2(0.80, 0.60), vec2(-0.60, 0.80)) * p; vec2 n = floor(p), f = fract(p); float v = 0.0;
	for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
		vec3 c = vec3(n + vec2(float(i), float(j)), id); float r = h3(c), a = h3(c + 7.7), b = h3(c + 31.0);
		vec2 d = vec2(float(i), float(j)) + 0.5 + 0.45 * sin(vec2(a, b) * 40.0 + TIME * (0.4 + r)) - f; float w = 0.05 + 0.13 * r * r;
		v += exp(-dot(d, d) / (w * w)) * (0.35 + 0.65 * a) * pow(0.5 + 0.5 * sin(TIME * (0.8 + b) + a * 50.0), 2.0);
	}
	return v * 2.4;
}
void vertex() { v_p = (MODELVIEW_MATRIX * vec4(VERTEX, 1.0)).xyz; }
void fragment() {
	float f = pow(1.0 - abs(dot(normalize(NORMAL), vec3(0.0, 0.0, 1.0))), 1.5);
	vec2 g = v_p.xy / max(-v_p.z, 0.1);
	float far, near; vec3 hot = mix(col.rgb, vec3(1.0, 0.72, 0.42), 0.45 * (1.0 - calm));
	if (zoom == 0.0) {
		far = threads(vec3(g * 15.0, 3.0), TIME * 0.45); near = threads(vec3(g * 7.0 + 9.0, 8.0), TIME * 0.6);
	} else {   // two octaves, each growing with the dive and fading at both ends: endless depth
		far = 0.0; near = 0.0; float o = zoom * 1.6;
		for (int k = 0; k < 2; k++) {
			float u = fract(o + 0.5 * float(k)); float id = floor(o + 0.5 * float(k)) + 0.5 * float(k); float w = sin(u * 3.14159);
			vec3 q = vec3(g * 26.0 * pow(10.0, -u / 1.6) + fract(id * 0.37) * 60.0, 3.0 + id * 5.0);
			far += w * w * (calm > 0.5 ? grains(q.xy * 2.2, id) + 0.6 * grains(q.xy * 4.1 + 7.0, id + 9.0) : threads(q, TIME * 0.3));
		}
	}
	if (calm > 0.5) far = far * (0.9 + 1.6 * exp(-length(g) * 9.0)) + 0.30 + 1.5 * exp(-length(g) * 5.0);   // densest at the nucleus
	ALBEDO = (col.rgb * (0.05 + 0.22 * f * step(zoom, 0.0)) + col.rgb * far * 0.32 + hot * near * 0.34) * fade;
	ALPHA = 1.0;
}
