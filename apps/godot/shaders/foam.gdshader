shader_type spatial;
// Spacetime foam, THEORETICAL: two layers of churning cell walls (an animated 3D Voronoi), a
// picture of an idea that no experiment has tested. A camera-facing quad that covers the view.
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, fog_disabled, shadows_disabled;
uniform float fade = 1.0;
uniform float cells = 6.0;
vec3 h3(vec3 p) {
	p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
	return fract(sin(p) * 43758.5453);
}
float walls(vec3 p) {
	vec3 i = floor(p); vec3 f = fract(p);
	float d1 = 8.0; float d2 = 8.0;
	for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
		vec3 g = vec3(float(x), float(y), float(z));
		vec3 o = h3(i + g);
		o = 0.5 + 0.45 * sin(TIME * 1.3 + 6.2831 * o);
		float d = length(g + o - f);
		if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
	}
	return 1.0 - smoothstep(0.0, 0.08, d2 - d1);
}
void vertex() {
	MODELVIEW_MATRIX = VIEW_MATRIX * mat4(INV_VIEW_MATRIX[0], INV_VIEW_MATRIX[1], INV_VIEW_MATRIX[2], MODEL_MATRIX[3]);
	MODELVIEW_MATRIX = MODELVIEW_MATRIX * mat4(vec4(length(MODEL_MATRIX[0].xyz), 0.0, 0.0, 0.0), vec4(0.0, length(MODEL_MATRIX[1].xyz), 0.0, 0.0), vec4(0.0, 0.0, length(MODEL_MATRIX[2].xyz), 0.0), vec4(0.0, 0.0, 0.0, 1.0));
}
void fragment() {
	vec2 uv = (UV - 0.5) * cells;
	float a = walls(vec3(uv, TIME * 0.35));
	float b = walls(vec3(uv * 2.3 + 7.1, TIME * 0.6 + 3.0));
	float edge = 1.0 - smoothstep(0.35, 0.5, length(UV - 0.5));
	vec3 c = vec3(0.5, 0.32, 1.0) * a * 0.55 + vec3(0.3, 0.85, 1.0) * b * 0.3;
	ALBEDO = c * fade * edge;
	ALPHA = 1.0;
}
