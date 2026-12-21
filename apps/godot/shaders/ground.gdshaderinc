// Shared ground look for the planet patch and the city plate, so the two match
// where one hands over to the other. p is metres east (x) / south (y) of the focus.
float g_hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float g_noise(vec2 p) {
	vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(g_hash(i), g_hash(i + vec2(1, 0)), f.x), mix(g_hash(i + vec2(0, 1)), g_hash(i + vec2(1, 1)), f.x), f.y);
}
float g_fbm(vec2 p) {
	float a = 0.5; float s = 0.0;
	for (int i = 0; i < 5; i++) { s += a * g_noise(p); p = p * 2.03 + 17.0; a *= 0.5; }
	return s;
}
const vec2 G_BLOCK = vec2(260.0, 84.0); // long side east-west: streets every 84 m, avenues every 260 m
const float G_ROAD = 9.0;
const float G_EXTENT = 100000.0;       // metres covered by g_mask
uniform sampler2D g_mask : filter_linear, repeat_disable; // r: metres of land (+) or water (-) / 1000, g: park field
uniform vec2 g_origin = vec2(0.0);     // ground-space position of a road crossing
uniform float g_outbreak = 0.0;        // 0..1: infected blocks spread from the focus
uniform float g_protect = 0.0;         // 0..1: share of sick blocks shown protected (blue)

float g_land(vec2 p) {
	return texture(g_mask, p / G_EXTENT + 0.5).r * 1000.0 + 14.0 * (g_fbm(p / 45.0) - 0.5);
}
float g_park(vec2 p, float fw) {
	float w = (fw + 3.0) / 1500.0;
	return smoothstep(-w, w, texture(g_mask, p / G_EXTENT + 0.5).g + 0.004 * (g_fbm(p / 30.0) - 0.5));
}

// fw = footprint of one pixel in metres. Returns albedo; water mask in alpha.
vec4 g_ground(vec2 p, float fw) {
	float land = smoothstep(-fw - 4.0, fw + 4.0, g_land(p));
	// Water: deep channel to shallow shore.
	float shore = smoothstep(-900.0, 0.0, g_land(p));
	vec3 water = mix(vec3(0.006, 0.030, 0.062), vec3(0.016, 0.062, 0.080), shore * shore);
	water += 0.006 * (g_fbm(p / 60.0) - 0.5) * (1.0 - smoothstep(2.0, 40.0, fw));
	// Urban fabric.
	vec2 pg = p - g_origin;
	vec2 cell = floor(pg / G_BLOCK); vec2 q = pg - cell * G_BLOCK;
	vec2 dr = min(q, G_BLOCK - q);
	float road = 1.0 - smoothstep(G_ROAD * 0.5 - fw, G_ROAD * 0.5 + fw, min(dr.x, dr.y));
	float tone = g_hash(cell);
	vec3 roofs = mix(vec3(0.075, 0.068, 0.062), vec3(0.17, 0.15, 0.13), tone);
	float lot = step(0.5, fract(q.x / 13.0)) * (1.0 - smoothstep(1.5, 6.0, fw));
	roofs *= 0.9 + 0.2 * lot;
	float yard = smoothstep(0.18, 0.24, 0.5 - abs(q.y / G_BLOCK.y - 0.5)) * (1.0 - smoothstep(3.0, 14.0, fw));
	vec3 block = mix(roofs, vec3(0.035, 0.065, 0.025) * (0.7 + 0.6 * g_noise(p / 3.0)), yard * 0.85);
	// Sidewalk band between road and lots.
	float walk = (1.0 - smoothstep(7.2 - fw, 7.2 + fw, min(dr.x, dr.y))) * (1.0 - smoothstep(2.0, 8.0, fw));
	block = mix(block, vec3(0.20, 0.19, 0.18), walk);
	vec3 asphalt = vec3(0.022, 0.022, 0.025);
	vec3 urban = mix(block, asphalt, road);
	vec3 urban_far = vec3(0.095, 0.090, 0.082) * (0.75 + 0.5 * g_fbm(p / 2500.0));
	urban = mix(urban, urban_far, smoothstep(6.0, 70.0, fw));
	vec3 park = vec3(0.022, 0.055, 0.018) * (0.8 + 0.5 * g_fbm(p / 35.0));
	// Infected blocks: a growing, patchy share of blocks near the focus get a red roof tint.
	float reach = 1.0 - smoothstep(0.0, 1.0, length(p) / (300.0 + 200000.0 * g_outbreak));
	float sick = step(g_hash(cell + 3.7), 0.4 * reach) * step(0.0005, g_outbreak) * (1.0 - road);
	// Far away the blocks are sub-pixel: paint their average instead of letting them vanish.
	float sick_avg = 0.4 * reach * 0.8 * step(0.0005, g_outbreak);
	sick = mix(sick, sick_avg, smoothstep(30.0, 400.0, fw));
	float prot = step(g_hash(cell + 9.1), g_protect * 0.8);
	urban = mix(urban, mix(vec3(0.42, 0.035, 0.02), vec3(0.06, 0.22, 0.62), prot), sick * 0.6);
	vec3 ground = mix(urban, park, g_park(p, fw));
	return vec4(mix(water, ground, land), 1.0 - land);
}
