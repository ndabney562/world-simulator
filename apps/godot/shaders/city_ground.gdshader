shader_type spatial;
#include "ground.gdshaderinc"
uniform float unit_m = 10.0;
uniform float px_m = 10.0;
uniform float alpha = 1.0;
// Up close, roads wear photographed asphalt and sidewalks concrete (ambientCG Asphalt031 and
// Concrete034, CC0), each divided by its linear mean so the painted tone stays.
uniform sampler2D t_asph : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D t_walk : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
const float M_ASPH = 0.195;
const float M_WALK = 0.482;
// Close up, the real streets (street_net.gd): near_map holds metres outside the nearest kerb (r, negative on
// the road), the road's direction (gb) and metres outside the nearest footpath (a).
uniform sampler2D near_map : filter_linear, repeat_disable;
uniform vec4 near_rect = vec4(0.0, 0.0, 1.0, 0.0);   // xy: north-west corner, z: size (m), w: 1 when there is one
uniform float kerb = 0.165;     // pavement above the road (m)
uniform float paved = 1.0;      // 0..1: how built-up it is (yards and verges, or paving to the walls)
uniform float slabs = 0.0;      // 1: paving slabs, 0: poured concrete squares
uniform sampler2D t_road : source_color, filter_linear_mipmap_anisotropic, repeat_enable;   // Poly Haven asphalt_02, CC0
uniform sampler2D n_road : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D t_detail : filter_linear_mipmap_anisotropic, repeat_enable;   // g: grass
uniform sampler2D t_slab : source_color, filter_linear_mipmap_anisotropic, repeat_enable;   // Poly Haven concrete_pavement, CC0
const vec3 M_ROAD = vec3(0.104, 0.102, 0.091);
const vec3 M_SLAB = vec3(0.214, 0.176, 0.134);
varying vec3 lpos;
varying vec3 toward;    // to the camera, world axes
varying float per_m;    // world units in a metre
void vertex() {
	lpos = VERTEX; per_m = length(MODEL_MATRIX[0].xyz) / unit_m;
	toward = CAMERA_POSITION_WORLD - (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}
void fragment() {
	vec2 pm = vec2(-lpos.z, lpos.x) * unit_m;
	// Footprint grows with distance from the focus (perspective), keeps the grid from shimmering.
	float fw = max(px_m, length(fwidth(pm)) * 0.7);
	vec2 surf;
	vec4 g = g_ground_m(pm, fw, surf);
	// Texels finer than a pixel just average out: skip them. Derivatives are taken outside the branch
	// (textureGrad), so the mip level stays right where the branch turns.
	float near = 1.0 - smoothstep(0.08, 0.6, fw);
	vec2 ua = pm / 2.5; vec2 uw = pm / 2.0;
	vec2 ax = dFdx(ua); vec2 ay = dFdy(ua); vec2 wx = dFdx(uw); vec2 wy = dFdy(uw);
	vec3 det = vec3(1.0);
	if (near > 0.0) {
		vec3 ta = clamp(textureGrad(t_asph, ua, ax, ay).rgb / M_ASPH, 0.0, 2.5);
		vec3 tw = clamp(textureGrad(t_walk, uw, wx, wy).rgb / M_WALK, 0.0, 2.5);
		det = mix(vec3(1.0), ta, surf.x * near);
		det = mix(det, tw, surf.y * near);
	}
	vec3 col = g.rgb * 1.5 * det;
	float rough = mix(0.92, 0.12, g.a);
	vec2 nu = (pm - near_rect.xy) / near_rect.z;
	float nw = near_rect.w * smoothstep(0.0, 0.08, min(min(nu.x, 1.0 - nu.x), min(nu.y, 1.0 - nu.y)));
	if (nw > 0.0) {
		// The plate lies at road level. A ray that first passes over the pavement's edge height outside a
		// kerb lands on the pavement; one that dips under it there sees the kerb's face.
		float up = max(toward.y, 1.0e-6);
		float k = kerb * (1.0 - smoothstep(0.15, 0.5, fw));
		vec2 pu = pm + vec2(-toward.z, toward.x) / up * k;
		vec4 mu = texture(near_map, (pu - near_rect.xy) / near_rect.z);
		float e_road = texture(near_map, nu).r;
		bool on_top = mu.r > 0.0;
		vec2 q = on_top ? pu : pm;
		vec2 d = texelFetch(near_map, ivec2(clamp((q - near_rect.xy) / near_rect.z, 0.0, 0.999) * vec2(textureSize(near_map, 0))), 0).gb;
		vec2 c = q - near_rect.xy - 0.5 * near_rect.z;
		// A street grid is one grid: streets within 4 degrees of the middle one, or square to it, all share its direction,
		// so joints run straight past small bends and meet at the corners.
		vec2 grid = normalize(texelFetch(near_map, textureSize(near_map, 0) / 2, 0).gb + vec2(1.0e-5, 0.0));
		float turn = dot(d, grid); float askew = dot(d, vec2(-grid.y, grid.x));
		bool gridded = min(abs(turn), abs(askew)) < 0.07;
		if (gridded) d = abs(turn) > abs(askew) ? grid * sign(turn) : vec2(-grid.y, grid.x) * sign(askew);
		float along = dot(c, d); float across = dot(c, vec2(-d.y, d.x));
		float big = g_fbm(q / 7.0); float mid = g_noise(q * 1.7);
		vec2 dq = vec2(along, across);
		vec3 c2; float r2 = 0.9;
		// Roadway: scanned asphalt at two sizes, polished wheel tracks, patches, oil down each lane, a dirty gutter.
		vec3 ra = textureGrad(t_road, q / 3.1, dFdx(pm) / 3.1, dFdy(pm) / 3.1).rgb / M_ROAD;
		vec3 rb = textureGrad(t_road, q.yx / 11.7 + 0.37, dFdx(pm.yx) / 11.7, dFdy(pm.yx) / 11.7).rgb / M_ROAD;
		float calm = 1.0 - 0.85 * smoothstep(0.08, 0.40, fw);   // grain and stains average out from above
		vec3 road = vec3(0.088, 0.088, 0.092) * mix(vec3(1.0), mix(ra, rb, 0.45), 0.75 * calm) * (0.78 + 0.44 * big);
		float inlane = abs(e_road + 3.4);
		road *= 1.0 + 0.16 * smoothstep(0.5, 0.0, abs(inlane - 0.75)) - 0.22 * smoothstep(0.45, 0.0, inlane) * mix(0.5, mid, calm);
		// Road works: about one stretch in five was dug up, each hole its own size and place, some filled darker, some worn paler
		// than the road, inside a wandering edge that has crumbled into it. The grid they are dealt from is bent by noise as wide
		// as a block, so no two line up.
		vec2 pw = dq + (vec2(g_noise(q / 19.0), g_noise(q / 23.0 + 40.0)) - 0.5) * vec2(9.0, 2.4) + (vec2(g_noise(q * 2.3), g_noise(q * 2.3 + 17.0)) - 0.5) * 0.16;
		vec2 pc = floor(pw / vec2(11.0, 3.4)); vec2 pq = (fract(pw / vec2(11.0, 3.4)) - 0.5) * vec2(11.0, 3.4);
		vec3 ph = vec3(g_hash(pc), g_hash(pc + 3.0), g_hash(pc + 7.0)); vec2 psz = mix(vec2(0.7, 0.45), vec2(4.2, 1.35), ph.yz * ph.yz);
		vec2 pe = abs(pq - (vec2(ph.z, ph.y) - 0.5) * (vec2(10.4, 3.0) - 2.0 * psz)) - psz; float ps = max(pe.x, pe.y) + 0.10 * (mid - 0.5);
		float feather = 0.05 + 0.16 * g_noise(q * 0.9 + 5.0) + fw; float dug = step(0.80, ph.x);
		float pt = dug * smoothstep(feather, -feather, ps) * (0.55 + 0.45 * big) * (0.72 + 0.28 * g_noise(q * 5.1));
		road *= mix(1.0, ph.y < 0.70 ? mix(0.62, 0.86, ph.z) : 1.16, pt * mix(0.4, 1.0, calm));
		road *= 1.0 - 0.30 * dug * calm * smoothstep(0.035 + fw, 0.0, abs(ps + 0.02)) * smoothstep(0.35, 0.65, g_noise(q * 1.3 + 9.0));   // tar along part of the cut
		vec2 mc = floor(dq / vec2(31.0, 4.0)); vec2 mp = (fract(dq / vec2(31.0, 4.0)) - 0.5) * vec2(31.0, 4.0);
		float cover = step(0.55, g_hash(mc + 9.0)) * (1.0 - smoothstep(0.33, 0.33 + fw, length(mp)));
		road = mix(road, vec3(0.05, 0.046, 0.042) * (0.7 + 0.6 * step(0.5, fract((mp.x + mp.y) * 9.0))), cover);
		road *= mix(0.62, 1.0, smoothstep(0.0, 0.55, -e_road));
		// Pavement: slabs or poured squares laid along the street, a stone kerb, gum and grime; then yards or paving to the walls.
		// On the grid all squares are laid one way; on any other street they are counted out from its own kerb.
		vec2 su = gridded ? vec2(dot(c, grid), dot(c, vec2(-grid.y, grid.x))) : mu.r > 6.0 ? c : vec2(along, mu.r);
		vec3 sl = textureGrad(t_slab, su / 2.4, dFdx(pm) / 2.4, dFdy(pm) / 2.4).rgb / M_SLAB;
		vec3 co = textureGrad(t_walk, su / 2.0, dFdx(pm) / 2.0, dFdy(pm) / 2.0).rgb / M_WALK;
		vec2 jq = abs(fract(su / 1.5) - 0.5) * 1.5;
		float joint = smoothstep(0.735 - fw, 0.745, max(jq.x, jq.y)) * (1.0 - smoothstep(0.03, 0.12, fw));
		vec3 walk = mix(vec3(0.245, 0.235, 0.222) * co * (1.0 - 0.5 * joint), vec3(0.212, 0.203, 0.190) * mix(vec3(1.0), sl, 0.95), slabs);
		walk *= 1.0 + (0.2 * g_hash(floor(su / 1.5)) - 0.1) * (1.0 - smoothstep(0.04, 0.2, fw)) * (1.0 - smoothstep(4.0, 6.0, mu.r));
		vec2 gc = floor(q * 2.3); vec2 gq = fract(q * 2.3) - vec2(0.3) - 0.4 * vec2(g_hash(gc), g_hash(gc + 5.0));
		walk *= 1.0 - 0.5 * step(0.68, g_hash(gc + 1.0)) * (1.0 - smoothstep(0.03, 0.06, length(gq))) * (1.0 - smoothstep(0.02, 0.08, fw));
		// Wear: squares relaid in fresher or older concrete, cracks across some, spills, grime along the joints and the kerb,
		// a steel cellar hatch or a small cover now and then, leaves and scraps gathered at the kerb. All averages out from above.
		float close = (1.0 - smoothstep(0.03, 0.14, fw)) * (1.0 - smoothstep(6.0, 7.0, mu.r));
		vec2 sc = floor(su / 1.5); vec2 sq = fract(su / 1.5); float sr = g_hash(sc + 41.0); float iron = 0.0;
		walk *= mix(vec3(1.0), sr > 0.90 ? vec3(1.22, 1.21, 1.18) : sr < 0.12 ? vec3(0.74, 0.735, 0.74) : vec3(1.0), close);
		walk *= 1.0 - 0.28 * close * (1.0 - smoothstep(0.0, 0.10, min(min(sq.x, 1.0 - sq.x), min(sq.y, 1.0 - sq.y)))) * g_noise(q * 5.0);
		float ck = g_hash(sc + 77.0);
		if (ck > 0.91 && fw < 0.05) {
			float line = sq.y - mix(0.25, 0.75, fract(ck * 57.0)) - (sq.x - 0.5) * (fract(ck * 91.0) - 0.5) - 0.07 * (g_noise(su * 4.0 + 9.0) - 0.5) - 0.035 * (g_noise(su * 23.0) - 0.5);
			walk *= 1.0 - 0.42 * (1.0 - smoothstep(0.001, 0.003 + fw * 0.5, abs(line))) * (1.0 - smoothstep(0.02, 0.05, fw));
		}
		float spill = smoothstep(0.62, 0.74, g_fbm(q * 0.9 + 31.0)); walk *= 1.0 - 0.42 * spill * close;
		// Trodden dark down the middle, and dirt washed against the foot of the houses.
		walk *= 1.0 - close * (0.16 * smoothstep(1.3, 0.2, abs(mu.r - 2.1)) * (0.4 + 0.6 * g_fbm(q * 0.5 + 11.0)) + 0.14 * smoothstep(0.45, 0.75, g_fbm(q * 2.6 + 57.0)));
		walk *= 1.0 - 0.25 * close * (1.0 - smoothstep(0.2, 0.9, mu.r)) * (0.5 + 0.5 * mid);
		vec2 hc = floor(dq / vec2(13.5, 60.0)); float hr = g_hash(hc + 21.0);
		vec2 hq = vec2(dq.x - (hc.x + 0.25 + 0.5 * hr) * 13.5, mu.r - 2.75); vec2 he = vec2(0.75, 0.55) - abs(hq);
		float hatch = step(0.45, hr) * step(0.0, min(he.x, he.y)) * close;
		vec2 cq = vec2(dq.x - (hc.x + 0.8) * 13.5, mu.r - 0.75); float plate = step(max(abs(cq.x), abs(cq.y)), 0.17) * close;
		iron = max(hatch, plate);
		float tread = step(0.72, max(sin((hq.x + hq.y) * 90.0) * step(0.0, sin(hq.x * 45.0)), sin((hq.x - hq.y) * 90.0) * step(sin(hq.x * 45.0), 0.0)));
		vec3 steel = vec3(0.155, 0.15, 0.145) * (0.75 + 0.5 * mid) * (1.0 + 0.35 * tread * (1.0 - smoothstep(0.004, 0.02, fw)));
		steel *= 1.0 - 0.6 * step(abs(hq.x), 0.008 + fw * 0.5) * hatch - 0.5 * hatch * step(min(he.x, he.y), 0.03);
		walk = mix(walk, steel, iron);
		vec2 lc = floor(q * 7.0); vec2 lq = fract(q * 7.0) - 0.3 - 0.4 * vec2(g_hash(lc + 2.0), g_hash(lc + 8.0)); float la = g_hash(lc + 13.0) * 6.283;
		lq = mat2(vec2(cos(la), sin(la)), vec2(-sin(la), cos(la))) * lq; float lr = g_hash(lc + 4.0);
		float leafy = 0.30 * (1.0 - smoothstep(0.1, 1.1, mu.r)) * smoothstep(0.35, 0.6, g_noise(q * 0.6 + 3.0)) + 0.012;
		float leaf = step(1.0 - leafy, lr) * (1.0 - smoothstep(0.8, 1.0, length(lq * vec2(5.0, 9.0)))) * (1.0 - smoothstep(0.015, 0.05, fw)) * close;
		walk = mix(walk, g_hash(lc + 6.0) < 0.85 ? mix(vec3(0.17, 0.10, 0.035), vec3(0.12, 0.13, 0.035), g_hash(lc + 7.0)) : vec3(0.42, 0.42, 0.40), leaf);
		walk *= 0.72 + 0.5 * big;
		vec3 stone = vec3(0.36, 0.35, 0.33) * (0.75 + 0.4 * mid) * (1.0 - 0.6 * step(fract(along / 1.8), 0.012));
		vec3 bl = textureGrad(t_detail, q / 2.3, dFdx(pm) / 2.3, dFdy(pm) / 2.3).rgb;
		vec3 grass = mix(vec3(0.050, 0.070, 0.022), vec3(0.085, 0.088, 0.040), smoothstep(0.35, 0.75, g_fbm(q / 9.0 + 5.0))) * (0.45 + 0.6 * bl.g / 0.385) * (0.8 + 0.4 * mid);
		vec3 lot = mix(grass, walk * 0.82, paved);
		vec2 oq = (q - g_osm_rect.xy) / g_osm_rect.z;
		vec4 om = texture(g_osm, oq);
		// Well back from the street, open ground is lawn and paths, not bare paving, unless the map says it is a paved place.
		float lawn =   /* street_net.PAD = 10 m is as far as the map reckons */  smoothstep(8.6, 9.8, mu.r) * (1.0 - smoothstep(0.1, 0.4, om.r * g_osm_rect.w));
		lot = mix(lot, grass, lawn * 0.92);
		lot = mix(lot, grass, g_osm_rect.w * om.g);
		vec3 top = mix(walk, lot, smoothstep(3.5 - fw, 3.6 + fw, mu.r));
		top = mix(top, walk, (1.0 - smoothstep(-fw, fw, mu.a)) * step(3.5, mu.r));
		top = mix(stone, top, smoothstep(0.17, 0.19 + fw, mu.r));
		if (on_top) {
			c2 = top; r2 = mix(0.88, 0.5, iron * step(mu.r, 3.5));
			// Lit where the pavement really is, so a shadow starts at the foot that casts it.
			LIGHT_VERTEX = VERTEX + VIEW * (k * per_m * length(toward) / up);
		} else if (e_road > 0.0 && k > 0.0) {
			c2 = stone * 0.62;
		} else {
			float far = smoothstep(-fw, fw, e_road);
			c2 = mix(road, top, far * (1.0 - step(0.001, k)));
			r2 = mix(0.86, 0.6, cover);
			vec3 nt = textureGrad(n_road, q / 3.1, dFdx(pm) / 3.1, dFdy(pm) / 3.1).rgb * 2.0 - 1.0;
			NORMAL = normalize(NORMAL + (VIEW_MATRIX * vec4(nt.y, 0.0, -nt.x, 0.0)).xyz * 0.5 * (1.0 - smoothstep(0.02, 0.1, fw)));
		}
		nw *= 1.0 - g.a;
		col = mix(col, c2, nw); rough = mix(rough, r2, nw);
	}
	ALBEDO = col;
	ROUGHNESS = rough;
	SPECULAR = mix(0.3, 0.6, g.a);
	ALPHA = alpha;
}
