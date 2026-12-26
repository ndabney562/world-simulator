// What is to be seen behind a shop's glass, by what it sells (facade.gd room_of). Every room is a box met by the ray through
// the glass: a back wall and side walls of its own (room_wall), one layer of furniture standing free in the middle
// (room_mid, a = how much it covers) and what is set out in the window. p is in metres, along and up; px is a pixel's size
// there: a detail smaller than that melts into its mean, so nothing sparkles as the view moves.
const int R_GENERAL = 0; const int R_BAR = 1; const int R_BOUTIQUE = 2; const int R_TEXTILE = 3; const int R_TILE = 4; const int R_LAUNDRY = 5;
const int R_CAFE = 6; const int R_GROCERY = 7; const int R_DINING = 8; const int R_SALON = 9; const int R_BOOKS = 10;

float melt(float size, float px) { return smoothstep(0.22, 0.8, px / size); }
float band(float x, float lo, float hi, float px) { return edge(x, lo, px) - edge(x, hi, px); }

vec3 cloth_of(float r) {
	int i = int(fract(r) * 8.0);
	return i == 0 ? vec3(0.55, 0.50, 0.42) : i == 1 ? vec3(0.035, 0.034, 0.038) : i == 2 ? vec3(0.38, 0.12, 0.055) : i == 3 ? vec3(0.045, 0.065, 0.16)
		: i == 4 ? vec3(0.20, 0.25, 0.16) : i == 5 ? vec3(0.52, 0.31, 0.27) : i == 6 ? vec3(0.42, 0.27, 0.13) : vec3(0.12, 0.19, 0.30);
}
// Clothes on hangers under a rail: shoulders, a hem at its own height for every run of one garment, folds down each.
vec4 garments(vec2 p, float rail, float seed, float px) {
	float t = rail - p.y; float c = floor(p.x / 0.085); float f = fract(p.x / 0.085) - 0.5; float run = floor(c / 6.0);
	float r = hsh(c * 3.7 + seed * 91.0); float len = 0.58 + 0.50 * hsh(run * 5.1 + seed * 17.0) + 0.05 * r; float m = melt(0.085, px);
	float slim = mix(1.0 - edge(abs(f) * 0.085, 0.004 + 0.040 * smoothstep(-0.01, 0.09, t), px), 0.9, m);
	float on = band(t, 0.015, len, px) * slim * mix(step(0.09, r), 0.91, m);
	vec3 g = cloth_of(hsh(run * 2.3 + seed * 7.0) + 0.11 * step(0.7, r)) * mix(0.50 + 0.50 * cos(f * 4.6) + 0.10 * sin(f * 31.0 + t * 5.0), 0.82, m) * (1.08 - 0.30 * t / len);
	float bar = band(t, -0.016, 0.010, px);
	return vec4(mix(g, vec3(0.55, 0.54, 0.52), bar), max(on, bar));
}
// A panel of glazed tiles, every one its own laying pattern and glaze: brick bond, chequers, handmade squares, upright strips.
vec3 tiles(vec2 p, float seed, float px) {
	float st = hsh(seed * 13.7 + 0.4); float cr = hsh(seed * 5.3 + 2.1);
	vec2 sz = st < 0.30 ? vec2(0.150, 0.075) : st < 0.52 ? vec2(0.120) : st < 0.80 ? vec2(0.100) : vec2(0.050, 0.200);
	vec2 q = p / sz; if (st < 0.30) q.x += 0.5 * mod(floor(q.y), 2.0);
	vec2 c = floor(q); vec2 f = fract(q); float r = hsh(dot(c, vec2(12.9, 7.23)) + seed * 31.0);
	vec3 glaze = cr < 0.16 ? vec3(0.035, 0.17, 0.12) : cr < 0.32 ? vec3(0.03, 0.09, 0.30) : cr < 0.48 ? vec3(0.46, 0.17, 0.075) : cr < 0.64 ? vec3(0.62, 0.60, 0.55) : cr < 0.80 ? vec3(0.52, 0.34, 0.09) : vec3(0.40, 0.50, 0.50);
	vec3 other = cr < 0.5 ? vec3(0.62, 0.59, 0.52) : vec3(0.05, 0.055, 0.065);
	vec3 g = glaze; if (st >= 0.30 && st < 0.52) g = mod(c.x + c.y, 2.0) < 0.5 ? glaze : other;
	vec3 mean_c = st >= 0.30 && st < 0.52 ? mix(glaze, other, 0.5) : glaze;
	g *= 0.72 + (st < 0.80 && st >= 0.52 ? 0.62 : 0.34) * r;                         // no two fired alike
	g += 0.16 * smoothstep(0.55, 0.0, length(f - vec2(0.30, 0.78))) * (0.4 + r);      // the lamp above, in the glaze
	vec2 e = min(f, 1.0 - f) * sz; g = mix(vec3(0.46, 0.44, 0.40), g, edge(min(e.x, e.y), 0.0035, px + 0.0015));
	return mix(g, mean_c * 0.92 + 0.02, melt(min(sz.x, sz.y), px));
}
// The front of a washer or drier, 0.70 wide and 0.95 high: brushed steel, a chromed ring round dark glass, the panel above.
vec3 washer(vec2 p, float seed, float px) {
	vec2 q = vec2(fract(p.x / 0.70) * 0.70 - 0.35, p.y); float n = floor(p.x / 0.70); float r = hsh(n * 7.7 + seed * 41.0 + floor(p.y / 0.95 + 0.01) * 3.1); q.y = mod(q.y, 0.95);
	vec3 steel = vec3(0.47, 0.49, 0.51) * (0.80 + 0.26 * q.y + 0.10 * sin(q.x * 9.0 + 1.0));
	vec2 o = q - vec2(0.0, 0.42); float d = length(o);
	vec3 g = mix(steel, vec3(0.74, 0.77, 0.80) * (0.55 + 0.55 * smoothstep(-0.25, 0.25, o.y - o.x * 0.5)), band(d, 0.195, 0.255, px));
	vec3 drum = mix(vec3(0.035, 0.042, 0.05), cloth_of(r * 3.0) * 0.55, step(o.y + 0.05 * sin(o.x * 17.0 + r * 20.0), -0.03 - 0.1 * r) * step(0.35, r));
	drum += vec3(0.30, 0.34, 0.38) * smoothstep(0.05, 0.0, abs(length(o - vec2(0.03, -0.03)) - 0.165)) * smoothstep(0.0, 0.12, o.y);   // the strip lights in the door
	g = mix(drum, g, edge(d, 0.195, px));
	float pan = band(q.y, 0.77, 0.90, px); g = mix(g, vec3(0.10, 0.12, 0.145), pan * (1.0 - edge(abs(q.x), 0.30, px)));
	g = mix(g, r < 0.6 ? vec3(0.95, 0.35, 0.10) : vec3(0.20, 0.85, 0.35), pan * band(q.x, 0.13, 0.22, px) * band(q.y, 0.815, 0.855, px));
	g = mix(g, vec3(0.55), pan * (1.0 - edge(length(q - vec2(-0.20, 0.835)), 0.030, px)));
	float gap = min(0.35 - abs(q.x), min(q.y, 0.95 - q.y)); g *= mix(0.22, 1.0, edge(gap, 0.008, px + 0.004));
	return mix(g, vec3(0.36, 0.375, 0.39), melt(0.35, px));
}
// Spines on shelves from the floor up.
vec3 spines(vec2 p, float seed, float px) {
	float row = floor(p.y / 0.33); float y = fract(p.y / 0.33) * 0.33; float run = floor(p.x / 0.40 + hsh(row + seed) * 3.0); float w = 0.026 + 0.020 * hsh(run * 3.3 + row + seed);
	float c = floor(p.x / w); float f = fract(p.x / w); float r = hsh(c * 1.31 + row * 17.0 + seed * 51.0); float tall = 0.19 + 0.09 * r;
	vec3 g = r < 0.2 ? vec3(0.42, 0.38, 0.30) : r < 0.36 ? vec3(0.27, 0.06, 0.045) : r < 0.52 ? vec3(0.05, 0.10, 0.18) : r < 0.66 ? vec3(0.08, 0.15, 0.09) : r < 0.80 ? vec3(0.42, 0.24, 0.06) : vec3(0.05);
	g *= 0.55 + 0.55 * sin(f * 3.14); g = mix(g, vec3(0.50, 0.42, 0.24), band(y, tall * 0.62, tall * 0.80, px) * 0.6);
	g = mix(g, vec3(0.05, 0.032, 0.02), edge(y, tall + 0.03, px)); g = mix(g, vec3(0.17, 0.10, 0.055), 1.0 - edge(y, 0.030, px));
	return mix(g, vec3(0.145, 0.095, 0.065), melt(0.045, px));
}
// Bottles before a lit panel, 2D: body, shoulder, neck, label.
vec3 back_bar(vec2 p, float seed, float px) {
	float row = floor(p.y / 0.40); float y = fract(p.y / 0.40) * 0.40; float c = floor(p.x / 0.095); float f = (fract(p.x / 0.095) - 0.5) * 0.095; float r = hsh(c * 5.7 + row * 13.0 + seed * 77.0);
	vec3 lit = mix(vec3(0.95, 0.52, 0.17), vec3(0.45, 0.20, 0.06), y / 0.40); float tall = 0.25 + 0.07 * r;
	float rad = mix(0.036, 0.012, smoothstep(tall * 0.55, tall * 0.74, y)); float on = (1.0 - edge(abs(f), rad, px)) * (1.0 - edge(y, tall, px)) * step(0.10, r);
	vec3 g = r < 0.35 ? vec3(0.03, 0.09, 0.03) : r < 0.6 ? vec3(0.42, 0.16, 0.03) : r < 0.8 ? vec3(0.55, 0.52, 0.45) : vec3(0.14, 0.03, 0.025);
	g += lit * 0.35 * (1.0 - abs(f) / rad); if (y > tall * 0.16 && y < tall * 0.42) g = mix(vec3(0.62, 0.57, 0.45), vec3(0.06, 0.05, 0.05), step(0.7, fract(r * 9.0)));
	g = mix(lit, g, on); g = mix(vec3(0.10, 0.055, 0.03), g, edge(y, 0.022, px));
	return mix(g, vec3(0.44, 0.24, 0.09), melt(0.08, px));
}
vec3 room_wall(int kind, vec2 p, float seed, vec3 wallc, float px) {
	float plain = 0.94 + 0.06 * sin(p.x * 1.7 + seed * 9.0);
	if (kind == R_BAR) {
		vec3 wood = vec3(0.075, 0.038, 0.020) * (0.7 + 0.5 * stripe(p.x / 0.9, 0.05, 0.95, px / 0.9));
		return p.y > 0.95 && p.y < 2.15 ? back_bar(vec2(p.x, p.y - 0.95), seed, px) : wood;
	}
	if (kind == R_BOUTIQUE) {
		vec3 w = mix(vec3(0.60, 0.56, 0.50), vec3(0.52, 0.40, 0.35), step(0.5, hsh(seed * 3.0))) * plain; vec4 g = garments(p, 1.72, seed + 0.2, px);
		vec3 c = mix(w * mix(0.62, 1.0, smoothstep(0.2, 1.9, p.y)), g.rgb, g.a * band(fract(p.x / 2.4) * 2.4, 0.1, 1.9, px));
		c = mix(c, mix(vec3(0.60, 0.62, 0.63), vec3(0.26, 0.25, 0.24), smoothstep(2.0, 0.3, p.y)), band(fract(p.x / 2.4) * 2.4, 1.97, 2.36, px) * band(p.y, 0.25, 1.95, px));   // a tall mirror between the rails
		float bag = hsh(floor(p.x / 0.38) + seed * 19.0); float bx = abs(fract(p.x / 0.38) - 0.5) * 0.38;
		c = mix(c, cloth_of(bag * 5.0), step(0.25, bag) * (1.0 - edge(bx, 0.10 + 0.03 * bag, px)) * band(p.y, 2.02, 2.17 + 0.08 * bag, px)); return mix(c, vec3(0.30, 0.19, 0.10), band(p.y, 1.98, 2.02, px));
	}
	if (kind == R_TEXTILE) {
		if (p.y < 0.10 || p.y > 2.30) return vec3(0.36, 0.22, 0.12) * plain;
		float bay = fract(p.x / 1.7); vec3 shelf = vec3(0.17, 0.095, 0.045);
		if (bay < 0.62) {   // bolts of cloth, seen from their ends
			vec2 q = p / 0.155; q.x += 0.5 * mod(floor(q.y), 2.0); vec2 c = floor(q); float r = hsh(dot(c, vec2(3.3, 17.1)) + seed * 23.0); float d = length(fract(q) - 0.5) * 0.155;
			vec3 dye = r < 0.16 ? vec3(0.52, 0.09, 0.05) : r < 0.32 ? vec3(0.60, 0.30, 0.05) : r < 0.46 ? vec3(0.05, 0.10, 0.27) : r < 0.60 ? vec3(0.55, 0.47, 0.35) : r < 0.74 ? vec3(0.06, 0.20, 0.17) : r < 0.88 ? vec3(0.34, 0.07, 0.16) : vec3(0.42, 0.22, 0.10);
			vec3 g = dye * (0.72 + 0.28 * cos(d * 520.0)); g = mix(vec3(0.24, 0.17, 0.10), g, edge(d, 0.014, px)); g = mix(g, vec3(0.035, 0.02, 0.012), edge(d, 0.070, px));
			return mix(g, mix(dye, vec3(0.28, 0.15, 0.08), 0.6) * 0.7, melt(0.12, px));
		}
		float row = floor(p.y / 0.44); float y = fract(p.y / 0.44) * 0.44 - 0.03; float c = floor(p.x / 0.27); float f = abs(fract(p.x / 0.27) - 0.5) * 0.27; float r = hsh(c * 9.1 + row * 5.0 + seed * 29.0); float tall = 0.16 + 0.17 * r;
		float rad = y < 0.0 ? 0.0 : 0.030 + (0.045 + 0.030 * fract(r * 7.0)) * sin(clamp(y / tall, 0.0, 1.0) * 2.7 + 0.25); vec3 pot = r < 0.3 ? vec3(0.62, 0.58, 0.50) : r < 0.55 ? vec3(0.10, 0.22, 0.26) : r < 0.8 ? vec3(0.44, 0.19, 0.09) : vec3(0.08, 0.07, 0.065);
		vec3 g = mix(shelf * 1.7, pot * (0.45 + 0.75 * (1.0 - f / max(rad, 0.01))), (1.0 - edge(f, rad, px)) * (1.0 - edge(y, tall, px))); return mix(shelf * 0.6, g, edge(y, 0.0, px)) * (0.75 + 0.8 * y);
	}
	if (kind == R_TILE) {   // boards of tiles, each under a lamp of its own
		float bx = fract(p.x / 1.22) * 1.22; float n = floor(p.x / 1.22); vec3 dark = vec3(0.085, 0.085, 0.09);
		float on = band(bx, 0.07, 1.15, px) * band(p.y, 0.32, 2.30, px); vec3 g = tiles(vec2(bx, p.y), seed + n * 0.37 + 0.11, px);
		g *= 0.72 + 0.95 * exp(-2.2 * length(vec2((bx - 0.61) * 1.2, (2.35 - p.y) * 0.75))); return mix(dark, g * 1.15, on) + vec3(0.9, 0.62, 0.30) * band(p.y, 2.32, 2.36, px) * band(bx, 0.35, 0.87, px);
	}
	if (kind == R_LAUNDRY) {
		if (p.y < 0.08) return vec3(0.07); if (p.y < 1.98) return washer(vec2(p.x, p.y - 0.08), seed, px);
		vec3 w = vec3(0.66, 0.70, 0.71); w = mix(w, vec3(0.06, 0.22, 0.42), band(p.y, 2.10, 2.22, px)); float nb = floor(p.x / 0.70);
		return mix(w, vec3(0.05, 0.05, 0.06), band(p.y, 2.34, 2.52, px) * (1.0 - edge(abs(fract(p.x / 0.70) - 0.5) * 0.70, 0.08, px)) * step(0.4, hsh(nb + seed)));
	}
	if (kind == R_CAFE) {
		vec3 t = vec3(0.60, 0.58, 0.53) * (0.93 + 0.07 * hsh(floor(p.x / 0.15) + 7.0 * floor(p.y / 0.075)));
		t = mix(t, t * 0.72, (1.0 - stripe(p.y / 0.075, 0.06, 0.94, px / 0.075)) * (1.0 - melt(0.075, px)));
		float bx = fract(p.x / 1.05) * 1.05; float brd = band(bx, 0.08, 0.97, px) * band(p.y, 1.62, 2.42, px); float ln = stripe(p.y / 0.085, 0.30, 0.62, px / 0.085); float w0 = 0.36 + 0.42 * hsh(floor(p.y / 0.085) + floor(p.x / 1.05) * 9.0 + seed);
		vec3 board = mix(vec3(0.035, 0.036, 0.034), vec3(0.50, 0.49, 0.44), 0.8 * ln * band(bx, 0.16, 0.16 + w0, px) * step(p.y, 2.28)); t = mix(t, board, brd);
		float sh = band(p.y, 1.30, 1.34, px); float cup = (1.0 - edge(abs(fract(p.x / 0.13) - 0.5) * 0.13, 0.042, px)) * band(p.y, 1.34, 1.43 + 0.04 * hsh(floor(p.x / 0.13) + seed), px);
		t = mix(t, vec3(0.30, 0.18, 0.09), sh); return mix(t, mix(vec3(0.70, 0.68, 0.62), vec3(0.10, 0.20, 0.22), step(0.7, hsh(floor(p.x / 0.13) * 3.0 + seed))), cup);
	}
	if (kind == R_DINING) {
		vec3 w = hsh(seed * 5.0) < 0.5 ? vec3(0.26, 0.085, 0.055) : vec3(0.10, 0.155, 0.13); w *= plain; float bx = fract(p.x / 1.3) * 1.3; float r = hsh(floor(p.x / 1.3) + seed * 7.0);
		float hw = 0.22 + 0.14 * r; float in_ = 1.0 - edge(max(abs(bx - 0.65) - hw, abs(p.y - 1.72) - 0.26), 0.0, px); float fr_ = 1.0 - edge(max(abs(bx - 0.65) - hw, abs(p.y - 1.72) - 0.26), 0.035, px);
		vec3 pic = mix(vec3(0.50, 0.42, 0.30), cloth_of(r * 7.0), smoothstep(-0.2, 0.2, sin(p.x * 9.0 + r * 9.0) * 0.12 + p.y - 1.72)); w = mix(w, mix(vec3(0.35, 0.22, 0.07), pic, in_), fr_);
		w += vec3(0.42, 0.22, 0.07) * exp(-7.0 * length(vec2(fract(p.x / 1.3 + 0.5) - 0.5, (p.y - 1.95) * 0.7)));   // a wall lamp between them
		vec3 dado = vec3(0.115, 0.058, 0.028) * (0.62 + 0.55 * stripe(p.x / 0.42, 0.08, 0.92, px / 0.42)); return mix(mix(dado, vec3(0.20, 0.11, 0.055), band(p.y, 1.02, 1.09, px)), w, edge(p.y, 1.09, px));
	}
	if (kind == R_SALON) {
		vec3 w = vec3(0.60, 0.555, 0.53) * plain; float bx = abs(fract(p.x / 1.15) - 0.5) * 1.15; float m = 1.0 - edge(max(bx - 0.34, abs(p.y - 1.48) - 0.52), 0.0, px);
		vec3 gl = mix(vec3(0.20, 0.215, 0.225), vec3(0.62, 0.67, 0.70), smoothstep(0.9, 2.1, p.y + 0.35 * sin(p.x * 2.1))); w = mix(w, gl, m);
		vec2 bq = vec2(bx - 0.40, (fract(p.y / 0.21) - 0.5) * 0.21); w += vec3(1.1, 0.95, 0.70) * (1.0 - edge(length(bq), 0.030, px + 0.01)) * band(p.y, 0.98, 2.02, px);   // bulbs up either side
		w = mix(w, vec3(0.10, 0.09, 0.09), band(p.y, 0.80, 0.86, px)); float r = hsh(floor(p.x / 0.09) + seed * 3.0);
		return mix(w, cloth_of(r * 5.0), step(0.45, r) * band(p.y, 0.86, 0.95 + 0.09 * r, px) * (1.0 - edge(abs(fract(p.x / 0.09) - 0.5) * 0.09, 0.028, px)));
	}
	if (kind == R_BOOKS) return p.y < 2.31 ? spines(p, seed, px) : vec3(0.40, 0.35, 0.28);
	if (kind == R_GROCERY && fract(p.x / 3.3 + hsh(seed)) < 0.42) {   // cold cabinets: lit bottles and cans behind glass doors
		if (p.y > 2.10) return vec3(0.52, 0.55, 0.57); float bx = fract(p.x / 0.69) * 0.69; vec2 q = vec2(p.x / 0.075, p.y / 0.30); float r = hsh(floor(q.x / 3.0) + 11.0 * floor(q.y) + seed); vec3 can = r < 0.25 ? vec3(0.62, 0.06, 0.05) : r < 0.45 ? vec3(0.07, 0.30, 0.62) : r < 0.6 ? vec3(0.12, 0.42, 0.12) : r < 0.8 ? vec3(0.72, 0.70, 0.65) : vec3(0.70, 0.42, 0.05);
		vec3 g = mix(vec3(0.42, 0.50, 0.54), can * (0.6 + 0.6 * sin(fract(q.x) * 3.14)), step(fract(q.y), 0.72)); g = mix(g, vec3(0.40, 0.36, 0.33), melt(0.075, px)); return mix(vec3(0.07, 0.075, 0.08), g * 1.15, band(bx, 0.035, 0.655, px) * edge(p.y, 0.18, px));
	}
	return p.y < 2.16 ? shelves(p, seed, wallc, px) : wallc;
}
// How far in the free-standing layer is, and what it shows.
float mid_at(int kind) { return kind == R_BAR ? 2.1 : kind == R_CAFE ? 1.9 : kind == R_BOUTIQUE ? 1.75 : kind == R_LAUNDRY ? 1.45 : kind == R_TILE ? 1.8 : kind == R_GROCERY ? 2.0 : 1.55; }
vec4 room_mid(int kind, vec2 p, float seed, float px) {
	if (p.y > 1.75) return vec4(0.0);
	if (kind == R_BOUTIQUE) {   // a rail on wheels, and a table of folded things
		float bx = fract(p.x / 3.1 + hsh(seed * 9.0)) * 3.1; vec4 g = garments(p, 1.46, seed + 0.6, px); g.a *= band(bx, 0.2, 1.45, px); float leg_ = (1.0 - edge(min(abs(bx - 0.2), abs(bx - 1.45)), 0.014, px)) * (1.0 - edge(p.y, 1.47, px)); g = mix(g, vec4(0.50, 0.49, 0.47, 1.0), leg_);
		float r = hsh(floor(bx / 0.31) + seed * 5.0); vec4 pile = vec4(cloth_of(r * 3.0 + floor(p.y / 0.045) * 0.37) * (0.7 + 0.4 * fract(p.y / 0.045)), band(bx, 1.95, 2.85, px) * band(p.y, 0.79, 0.86 + 0.18 * r, px) * band(fract(bx / 0.31), 0.10, 0.90, px / 0.31));
		vec4 top = vec4(0.34, 0.22, 0.12, band(bx, 1.88, 2.92, px) * max(band(p.y, 0.74, 0.79, px), (1.0 - edge(min(abs(bx - 1.95), abs(bx - 2.85)), 0.025, px)) * (1.0 - edge(p.y, 0.76, px)))); g = mix(g, vec4(pile.rgb, 1.0), pile.a); return mix(g, vec4(top.rgb, 1.0), top.a);
	}
	if (kind == R_BAR) {   // the counter with its stools before it, taps on it
		vec3 c = vec3(0.115, 0.055, 0.026) * (0.55 + 0.6 * stripe(p.x / 0.55, 0.06, 0.94, px / 0.55)); c = mix(c, vec3(0.42, 0.24, 0.10), band(p.y, 1.02, 1.09, px)); c = mix(c, vec3(0.52, 0.36, 0.13), band(p.y, 0.20, 0.235, px));
		float bx = abs(fract(p.x / 0.72) - 0.5) * 0.72; float st = max(band(p.y, 0.70, 0.77, px) * (1.0 - edge(bx, 0.17, px)), (1.0 - edge(bx, 0.022 + 0.12 * smoothstep(0.10, 0.0, p.y), px)) * (1.0 - edge(p.y, 0.72, px))); c = mix(c, p.y > 0.69 ? vec3(0.20, 0.035, 0.025) : vec3(0.36, 0.35, 0.33), st);
		float tx = abs(fract(p.x / 1.9 + 0.3) - 0.5) * 1.9; float tap = band(p.y, 1.09, 1.42, px) * (1.0 - edge(tx, 0.028, px)) + band(p.y, 1.36, 1.42, px) * (1.0 - edge(tx, 0.16, px)); return vec4(mix(c, vec3(0.62, 0.48, 0.24), step(1.09, p.y)), max(1.0 - edge(p.y, 1.09, px), min(tap, 1.0)));
	}
	if (kind == R_CAFE) {   // the counter: a lit case of pastry in it, the coffee machine on it
		float bx = fract(p.x / 3.4 + hsh(seed * 4.0)) * 3.4; vec3 c = vec3(0.33, 0.20, 0.10) * (0.72 + 0.34 * stripe(p.x / 0.11, 0.06, 0.94, px / 0.11)); c = mix(c, vec3(0.62, 0.60, 0.56), band(p.y, 0.98, 1.03, px)); float a = 1.0 - edge(p.y, 1.03, px);
		float in_ = band(bx, 0.15, 1.95, px); vec2 q = vec2(p.x / 0.15, (p.y - 0.62) / 0.235); float r = hsh(floor(q.x) + 5.0 * floor(q.y) + seed * 3.0); float bun = 1.0 - edge(length(vec2((fract(q.x) - 0.5) * 0.15, max((fract(q.y) * 0.235 - 0.02), 0.0) * 1.25)), 0.058 + 0.01 * r, px);
		vec3 cake = r < 0.4 ? vec3(0.52, 0.27, 0.08) : r < 0.6 ? vec3(0.66, 0.56, 0.42) : r < 0.8 ? vec3(0.20, 0.085, 0.04) : vec3(0.60, 0.20, 0.20); vec3 cs = mix(vec3(0.90, 0.72, 0.45), cake * (0.8 + 0.5 * fract(q.y)), bun * (1.0 - melt(0.15, px))); cs = mix(cs, vec3(0.60, 0.58, 0.52), 1.0 - edge(fract(q.y) * 0.235, 0.014, px));
		float on = in_ * band(p.y, 0.62, 1.33, px); c = mix(c, cs, on); a = max(a, on); float mach = band(bx, 2.35, 3.05, px) * band(p.y, 1.03, 1.45, px); c = mix(c, mix(vec3(0.62, 0.63, 0.64), vec3(0.09), band(p.y, 1.08, 1.24, px)) * (0.75 + 0.35 * sin(bx * 8.0)), mach); return vec4(c, max(a, mach));
	}
	if (kind == R_LAUNDRY) {   // the folding table, a basket or two on it
		float bx = fract(p.x / 2.6 + hsh(seed * 6.0)) * 2.6; float a = band(bx, 0.3, 1.9, px) * max(band(p.y, 0.80, 0.86, px), (1.0 - edge(min(abs(bx - 0.36), abs(bx - 1.84)), 0.022, px)) * (1.0 - edge(p.y, 0.82, px))); vec3 c = vec3(0.68, 0.70, 0.71);
		float b = band(bx, 0.62, 1.08, px) * band(p.y, 0.86, 1.08, px); c = mix(c, vec3(0.08, 0.28, 0.55) * (0.6 + 0.6 * stripe(bx / 0.05, 0.2, 0.8, px / 0.05)), b); float w = (1.0 - edge(length(vec2((bx - 0.85) * 0.55, p.y - 1.06)), 0.115, px)) * edge(p.y, 1.08, px); c = mix(c, vec3(0.72, 0.68, 0.62) * (0.75 + 0.25 * sin(bx * 40.0)), w); return vec4(c, max(a, max(b, w)));
	}
	if (kind == R_TILE) {   // low tiled plinths with samples in racks
		float bx = fract(p.x / 1.9 + hsh(seed * 8.0)) * 1.9; float a = band(bx, 0.25, 1.35, px) * (1.0 - edge(p.y, 0.86, px)); vec3 c = tiles(p, seed + 0.77, px) * 0.75; c = mix(c, vec3(0.50, 0.47, 0.42), band(p.y, 0.81, 0.86, px));
		float n = floor(bx / 0.10); float s = band(bx, 0.35, 1.25, px) * band(p.y, 0.86, 1.02 + 0.07 * hsh(n + seed), px) * band(fract(bx / 0.10), 0.12, 0.88, px / 0.10); return vec4(mix(c, cloth_of(hsh(n * 3.0 + seed)) + 0.05, s), max(a, s));
	}
	if (kind == R_DINING) {   // laid tables between chairs
		float bx = fract(p.x / 1.75 + hsh(seed * 2.0)) * 1.75; float t = abs(bx - 0.87); float cl = (1.0 - edge(t, 0.40 + 0.02 * sin(bx * 40.0), px)) * band(p.y, 0.42, 0.75, px); vec3 c = vec3(0.66, 0.63, 0.57) * (0.72 + 0.28 * sin(bx * 40.0 + 1.0)); c = mix(c, vec3(0.72, 0.70, 0.65), band(p.y, 0.72, 0.75, px));
		float leg_ = (1.0 - edge(t, 0.03, px)) * (1.0 - edge(p.y, 0.45, px)); float ch = band(t, 0.50, 0.80, px) * max(band(p.y, 0.44, 0.49, px), band(p.y, 0.62, 0.96, px) * stripe((t - 0.5) / 0.10, 0.25, 0.80, px / 0.10)); ch = max(ch, (1.0 - edge(min(abs(t - 0.52), abs(t - 0.78)), 0.016, px)) * (1.0 - edge(p.y, 0.96, px)));
		float g = (1.0 - edge(abs(t - 0.20), 0.030, px)) * band(p.y, 0.84, 0.93, px) + (1.0 - edge(abs(t - 0.20), 0.005, px)) * band(p.y, 0.75, 0.84, px); float cd = 1.0 - edge(length(vec2(t, (p.y - 0.80) * 0.8)), 0.030, px);
		vec4 o = vec4(vec3(0.075, 0.040, 0.022), max(ch, leg_)); o = mix(o, vec4(c, 1.0), cl); o = mix(o, vec4(0.75, 0.74, 0.70, 1.0), 0.55 * min(g, 1.0)); return mix(o, vec4(1.6, 0.95, 0.40, 1.0), cd);
	}
	if (kind == R_SALON) {   // chairs on their chromed posts
		float t = abs(fract(p.x / 1.15) - 0.5) * 1.15; float s = max((1.0 - edge(t, 0.26, px)) * band(p.y, 0.46, 0.60, px), (1.0 - edge(t, 0.21, px)) * band(p.y, 0.60, 1.02, px)); float leg_ = max((1.0 - edge(t, 0.035, px)) * (1.0 - edge(p.y, 0.46, px)), (1.0 - edge(t, 0.24, px)) * (1.0 - edge(p.y, 0.04, px)));
		return vec4(mix(vec3(0.55, 0.55, 0.56), vec3(0.055, 0.045, 0.048) * (1.3 - 0.8 * t / 0.26), s), max(s, leg_));
	}
	if (kind == R_TEXTILE || kind == R_BOOKS) {   // a table piled with folded cloth, or with books
		float bx = fract(p.x / 2.3 + hsh(seed * 6.0)) * 2.3; float n = floor(bx / 0.29); float r = hsh(n + seed * 21.0); float th = kind == R_BOOKS ? 0.032 : 0.050; float top = 0.82 + 0.10 + 0.26 * r; float s = band(bx, 0.32, 1.76, px) * band(p.y, 0.82, top, px) * band(fract(bx / 0.29), 0.08, 0.92, px / 0.29); float lay = floor(p.y / th);
		vec3 c = cloth_of(hsh(lay * 3.1 + n * 7.0 + seed)) * (0.60 + 0.55 * fract(p.y / th)); c = mix(c, vec3(0.24, 0.19, 0.13), melt(th, px)); float t = band(bx, 0.22, 1.86, px) * max(band(p.y, 0.76, 0.82, px), (1.0 - edge(min(abs(bx - 0.29), abs(bx - 1.79)), 0.032, px)) * (1.0 - edge(p.y, 0.80, px))); return vec4(mix(vec3(0.27, 0.155, 0.075), c, s), max(s, t));
	}
	float bx = fract(p.x / 3.0 + hsh(seed * 5.0)) * 3.0;   // an aisle of shelves, head high at most
	return vec4(shelves(p, seed + 0.5, vec3(0.30, 0.29, 0.27), px) * (kind == R_GROCERY ? 1.25 : 1.0), band(bx, 0.35, 1.95, px) * (1.0 - edge(p.y, 1.44, px)));
}
// How bright and how warm it is inside.
vec3 room_light(int kind) {
	return kind == R_LAUNDRY ? vec3(0.86, 0.97, 1.04) : kind == R_TILE ? vec3(1.00, 0.88, 0.70) : kind == R_BOUTIQUE ? vec3(0.92, 0.84, 0.74) : kind == R_TEXTILE ? vec3(0.96, 0.76, 0.52) : kind == R_CAFE ? vec3(0.90, 0.79, 0.62)
		: kind == R_GROCERY ? vec3(0.78, 0.79, 0.76) : kind == R_SALON ? vec3(0.84, 0.80, 0.77) : kind == R_BAR ? vec3(0.68, 0.52, 0.36) : kind == R_DINING ? vec3(0.76, 0.60, 0.42) : kind == R_BOOKS ? vec3(1.02, 0.88, 0.70) : vec3(0.70, 0.62, 0.50);
}
