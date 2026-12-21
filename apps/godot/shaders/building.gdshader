shader_type spatial;
render_mode depth_prepass_alpha;   // ALPHA puts it in the transparent pass; keep correct depth
uniform float px_m = 1.0;
uniform float alpha = 1.0;
uniform float outbreak = 0.0;
uniform float protect = 0.0;
uniform vec2 ob_g = vec2(0.0);   // ground point where the outbreak started
uniform vec3 roof_col = vec3(0.1);   // the local style's roof colour (tiles, slate), linear
uniform float roof_k = 0.0;          // how much of it covers the roof (0: the wall's own darkened material)
// UV: metres along the wall, metres up. UV2: the building's ground centre, y + 1e7 on roofs. COLOR: wall tint, a = random.
void fragment() {
	vec3 wall = COLOR.rgb;
	float roof = step(5.0e6, UV2.y);
	vec2 centre = vec2(UV2.x, UV2.y - roof * 1.0e7);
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
	col = mix(col, mix(wall * 0.45 + vec3(0.02), roof_col * (0.85 + 0.3 * fract(COLOR.a * 13.7)), roof_k), roof);
	// Outbreak: the same patchy, growing set of sick buildings as the ground shader paints.
	float reach = 1.0 - smoothstep(0.0, 1.0, length(centre - ob_g) / (300.0 + 200000.0 * outbreak + 7.0e6 * outbreak * outbreak));
	float sick = step(fract(COLOR.a * 7.31), 0.4 * reach) * step(0.0005, outbreak);
	float prot = step(fract(COLOR.a * 3.17), protect * 0.8);
	col = mix(col, mix(vec3(0.50, 0.08, 0.05), vec3(0.12, 0.24, 0.45), prot), sick * roof * 0.5);
	EMISSION = mix(vec3(0.8, 0.12, 0.04), vec3(0.15, 0.35, 0.8), prot) * sick * (roof * 0.12 + pane * 0.6);
	ALBEDO = col;
	ROUGHNESS = mix(0.9, 0.08, pane);
	METALLIC = pane * 0.5;
	ALPHA = alpha;
}
