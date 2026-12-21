shader_type spatial;
render_mode depth_prepass_alpha;   // ALPHA puts it in the transparent pass; keep correct depth
uniform float px_m = 1.0;
uniform float alpha = 1.0;
uniform float outbreak = 0.0;
uniform float protect = 0.0;
// UV: metres along the wall, metres up. UV2.x: 1 on roofs, UV2.y: metres from the focus. COLOR: wall tint, a = random.
void fragment() {
	vec3 wall = COLOR.rgb;
	float roof = step(0.5, UV2.x);
	vec2 w = vec2(fract(UV.x / 2.6), fract(UV.y / 3.3));
	float pane = step(0.22, w.x) * step(w.x, 0.78) * step(0.28, w.y) * step(w.y, 0.80);
	float ground_floor = step(UV.y, 3.3);
	float detail = 1.0 - smoothstep(0.25, 1.6, px_m);
	pane *= detail * (1.0 - roof);
	float rnd = fract(sin(dot(floor(vec2(UV.x / 2.6, UV.y / 3.3)) + COLOR.a * 91.0, vec2(12.9898, 78.233))) * 43758.5453);
	vec3 glass = mix(vec3(0.03, 0.05, 0.08), vec3(0.20, 0.30, 0.42), rnd * rnd);
	// Brick courses when very close.
	float course = (1.0 - smoothstep(0.02, 0.12, px_m)) * (step(0.9, fract(UV.y / 0.075)) * 0.18);
	vec3 col = wall * (1.0 - course) * mix(1.0, 0.72, ground_floor * (1.0 - roof) * detail * 0.5);
	col = mix(col, glass, pane);
	col = mix(col, wall * 0.45 + vec3(0.02), roof);
	// Outbreak: the same patchy, growing set of sick buildings as the ground shader paints.
	float reach = 1.0 - smoothstep(0.0, 1.0, UV2.y / (300.0 + 200000.0 * outbreak));
	float sick = step(fract(COLOR.a * 7.31), 0.4 * reach) * step(0.0005, outbreak);
	float prot = step(fract(COLOR.a * 3.17), protect * 0.8);
	col = mix(col, mix(vec3(0.50, 0.08, 0.05), vec3(0.12, 0.24, 0.45), prot), sick * roof * 0.5);
	EMISSION = mix(vec3(0.8, 0.12, 0.04), vec3(0.15, 0.35, 0.8), prot) * sick * (roof * 0.12 + pane * 0.6);
	ALBEDO = col;
	ROUGHNESS = mix(0.9, 0.08, pane);
	METALLIC = pane * 0.5;
	ALPHA = alpha;
}
