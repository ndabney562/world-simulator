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
const float TOWN_MIN = 0.45;            // town density above which a block is built up (city_level.TOWN_MIN)
const float G_EXTENT = 100000.0;       // metres covered by g_mask
uniform sampler2D g_mask : filter_linear, repeat_disable; // r: metres of land (+) or water (-) / 1000, g: park field
uniform sampler2D g_tint : source_color, filter_linear, repeat_disable; // the Earth's day colour (Terrain.tint)
uniform vec2 g_origin = vec2(0.0);     // ground-space position of a road crossing
uniform vec2 g_grid = vec2(0.0);       // the field's centre in blocks from home (mod 4096): keeps block looks fixed when it moves
uniform float g_outbreak = 0.0;        // 0..1: infected blocks spread from where it started
uniform vec2 g_ob = vec2(0.0);
uniform sampler2D g_osm : filter_linear_mipmap, repeat_disable; // the real map round the street (OsmTiles.raster): r road, g green, b water, a covered by map data
uniform vec4 g_osm_rect = vec4(0.0, 0.0, 1.0, 0.0);  // xy: ground point of its north-west corner, z: its size in m, w: 1 when drawn
uniform vec2 g_road = vec2(0.0);       // block offset modulo the country-road periods (4, 9)         // ground point where the outbreak started
uniform float g_protect = 0.0;         // 0..1: share of sick blocks shown protected (blue)

float g_land(vec2 p) {
	return texture(g_mask, p / G_EXTENT + 0.5).r * 1000.0 + 14.0 * (g_fbm(p / 45.0) - 0.5);
}
float g_park(vec2 p, float fw) {
	float w = (fw + 3.0) / 1500.0;
	return smoothstep(-w, w, texture(g_mask, p / G_EXTENT + 0.5).g + 0.004 * (g_fbm(p / 30.0) - 0.5));
}

// fw = footprint of one pixel in metres. Returns albedo; water mask in alpha. surf: how much of the
// point is roadway (x) and sidewalk (y), for surface detail up close.
vec4 g_ground_m(vec2 p, float fw, out vec2 surf) {
	float land = smoothstep(-fw - 4.0, fw + 4.0, g_land(p));
	// Water: deep channel to shallow shore.
	float shore = smoothstep(-900.0, 0.0, g_land(p));
	vec3 water = mix(vec3(0.006, 0.030, 0.062), vec3(0.016, 0.062, 0.080), shore * shore);
	water += 0.006 * (g_fbm(p / 60.0) - 0.5) * (1.0 - smoothstep(2.0, 40.0, fw));
	// Urban fabric.
	vec2 pg = p - g_origin;
	vec2 cell = floor(pg / G_BLOCK); vec2 q = pg - cell * G_BLOCK;
	vec2 gcell = cell + g_grid;            // block index from home: what block looks are keyed to
	vec2 pf = pg + g_grid * G_BLOCK;       // metres from home's road grid, for field patterns
	vec2 dr = min(q, G_BLOCK - q);
	float road = 1.0 - smoothstep(G_ROAD * 0.5 - fw, G_ROAD * 0.5 + fw, min(dr.x, dr.y));
	float tone = g_hash(gcell);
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
	vec3 park = vec3(0.040, 0.056, 0.022) * (0.8 + 0.5 * g_fbm(p / 35.0));
	// Infected blocks: a growing, patchy share of blocks near the focus get a red roof tint.
	float reach = 1.0 - smoothstep(0.0, 1.0, length(p - g_ob) / (300.0 + 200000.0 * g_outbreak + 7.0e6 * g_outbreak * g_outbreak));
	float sick = step(g_hash(gcell + 3.7), 0.4 * reach) * step(0.0005, g_outbreak) * (1.0 - road);
	// Far away the blocks are sub-pixel: paint their average instead of letting them vanish.
	float sick_avg = 0.4 * reach * 0.8 * step(0.0005, g_outbreak);
	sick = mix(sick, sick_avg, smoothstep(30.0, 400.0, fw));
	float prot = step(g_hash(gcell + 9.1), g_protect * 0.8);
	urban = mix(urban, mix(vec3(0.42, 0.035, 0.02), vec3(0.06, 0.22, 0.62), prot), sick * 0.6);
	// Countryside where the Earth is dark at night (g_mask.b = town density).
	// One rule shared with city_level.town_block: town if the density at the block centre > 0.45.
	float urb_c = texture(g_mask, (g_origin + (cell + 0.5) * G_BLOCK) / G_EXTENT + 0.5).b;
	float urb = texture(g_mask, p / G_EXTENT + 0.5).b;
	float town = mix(step(TOWN_MIN, urb_c), smoothstep(TOWN_MIN - 0.15, TOWN_MIN + 0.15, urb), smoothstep(30.0, 400.0, fw));
	vec2 fc = floor(pf / vec2(310.0, 190.0) + 0.35 * vec2(g_noise(pf / 900.0), g_noise(pf / 700.0 + 3.1)));
	float fh = g_hash(fc + 11.0);
	vec3 tint = texture(g_tint, p / G_EXTENT + 0.5).rgb;                         // the land's colour from space
	vec3 field = tint * mix(vec3(0.5, 0.68, 0.45), vec3(0.78, 0.66, 0.5), fh);    // crops to stubble
	field = mix(field, tint * vec3(0.3, 0.42, 0.26), step(0.82, fh));             // woodlots
	field *= 0.85 + 0.3 * g_noise(p / 12.0) * (1.0 - smoothstep(2.0, 20.0, fw));  // furrows and texture
	vec2 fq = fract(pf / vec2(310.0, 190.0) + 0.35 * vec2(g_noise(pf / 900.0), g_noise(pf / 700.0 + 3.1)));
	float hedge = 1.0 - smoothstep(0.0, 0.012 + fw / 300.0, min(min(fq.x, 1.0 - fq.x) * 1.6, min(fq.y, 1.0 - fq.y)));
	field = mix(field, vec3(0.025, 0.04, 0.015), hedge * 0.7 * (1.0 - smoothstep(20.0, 120.0, fw)));
	// Country roads every few blocks keep the grid connected through the fields.
	vec2 rq = mod(pg + g_road * G_BLOCK, G_BLOCK * vec2(4.0, 9.0)); vec2 rd = min(rq, G_BLOCK * vec2(4.0, 9.0) - rq);
	float croad = 1.0 - smoothstep(G_ROAD * 0.35 - fw, G_ROAD * 0.35 + fw, min(rd.x, rd.y));
	field = mix(field, vec3(0.05, 0.048, 0.045), croad);
	urban = mix(field, urban, town);
	float pk = g_park(p, fw);
	vec3 ground = mix(urban, park, pk);
	surf = vec2(mix(croad, road, town), walk * (1.0 - road) * town) * (1.0 - pk);
	// The real place: its streets, parks and water replace the block grid, fading out at the edge.
	vec2 ou = (p - g_osm_rect.xy) / g_osm_rect.z;
	float ow = g_osm_rect.w * smoothstep(0.0, 0.06, min(min(ou.x, 1.0 - ou.x), min(ou.y, 1.0 - ou.y)));
	if (ow > 0.0) {
		vec4 om4 = texture(g_osm, ou); vec3 om = om4.rgb;
		vec3 lot = vec3(0.12, 0.112, 0.10) * (0.85 + 0.3 * g_fbm(p / 40.0));    // yards, courts and pavements
		lot = mix(lot, park * 1.25 + vec3(0.012, 0.008, 0.004), smoothstep(0.30, 0.46, g_fbm(p / 23.0 + 9.0)) * 0.85 * (1.0 - smoothstep(6.0, 30.0, fw)));   // yards and lawns between the houses
		vec3 real = mix(lot, park, om.g);
		real = mix(real, asphalt * 1.6, om.r);
		real = mix(real, urban_far, smoothstep(40.0, 160.0, fw) * 0.5);
		// The outbreak and protection show on the real place too (on lots and parks, not streets).
		float osick = mix(step(g_hash(gcell + 3.7), 0.4 * reach) * step(0.0005, g_outbreak), sick_avg, smoothstep(30.0, 400.0, fw));
		real = mix(real, mix(vec3(0.42, 0.035, 0.02), vec3(0.06, 0.22, 0.62), prot), osick * 0.25 * (1.0 - om.r));
		ground = mix(ground, real, ow * om4.a);   // an empty tile keeps the generated ground
		surf = mix(surf, vec2(om.r, 0.0), ow * om4.a);
		land = mix(land, land * (1.0 - om4.a) + max(om4.a - om.b, 0.0), ow);   // covered part from the map (a - water), the rest keeps the coast
	}
	surf *= land;
	return vec4(mix(water, ground, land), 1.0 - land);
}
vec4 g_ground(vec2 p, float fw) { vec2 s; return g_ground_m(p, fw, s); }
