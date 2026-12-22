shader_type spatial;
render_mode blend_mix, depth_draw_never, cull_disabled;
// Painted road markings, worn by traffic.
uniform float unit_m = 10.0;
uniform float alpha = 1.0;
varying vec2 g;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) {
	vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
void vertex() { g = VERTEX.xz * unit_m; }
void fragment() {
	float wear = 0.62 * vn(g * 1.1) + 0.38 * vn(g * 9.0);
	ALBEDO = COLOR.rgb * (0.8 + 0.3 * wear);
	ALPHA = alpha * mix(0.88, 0.25, smoothstep(0.45, 0.8, wear));
	ROUGHNESS = 0.8;
}
