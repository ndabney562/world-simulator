shader_type spatial;
render_mode blend_mix, depth_draw_never, cull_disabled;
// Painted road markings, worn by traffic; the dark ones are the beds of soil round the street trees.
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
	// Wear finer than a pixel evens out instead of sparkling as the view moves.
	float px = max(length(dFdx(g)), length(dFdy(g)));
	float wear = 0.62 * mix(vn(g * 1.1), 0.5, smoothstep(0.3, 0.9, px * 1.1)) + 0.38 * mix(vn(g * 9.0), 0.5, smoothstep(0.3, 0.9, px * 9.0));
	ALBEDO = COLOR.rgb * (0.8 + 0.3 * wear);
	ALPHA = alpha * mix(0.88, 0.25, smoothstep(0.45, 0.8, wear));
	ROUGHNESS = 0.8;
	if (max(COLOR.r, COLOR.g) < 0.1) {   // soil: crumbs and clods, bark chips and a few fallen leaves
		float clod = mix(0.5 * vn(g * 24.0) + 0.3 * vn(g * 61.0) + 0.2 * vn(g * 7.0), 0.5, smoothstep(0.2, 0.7, px * 24.0));
		vec3 soil = mix(vec3(0.030, 0.022, 0.016), vec3(0.125, 0.092, 0.064), smoothstep(0.25, 0.75, clod));
		vec2 c = floor(g * 13.0); vec2 q = fract(g * 13.0) - 0.5; float a = h21(c + 3.0) * 6.283;
		q = mat2(vec2(cos(a), sin(a)), vec2(-sin(a), cos(a))) * q;
		float chip = step(0.62, h21(c)) * (1.0 - smoothstep(0.85, 1.0, length(q * vec2(2.4, 5.5))));
		ALBEDO = mix(soil, h21(c + 9.0) < 0.7 ? vec3(0.20, 0.13, 0.075) : vec3(0.13, 0.15, 0.045), chip * 0.85 * (1.0 - smoothstep(0.15, 0.5, px * 13.0)));
		ALPHA = alpha; ROUGHNESS = 1.0;
	}
}
