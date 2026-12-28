shader_type spatial;
// The Milky Way's unresolved light on one plane (kly, the galaxy's frame): the yellow old disc, blue arms, pink gas
// clouds and the dust lanes along the arms' inner edges. The bright single stars are points (space_level._build_galaxy).
render_mode unshaded, blend_premul_alpha, depth_draw_never, cull_disabled, fog_disabled, shadows_disabled;
uniform float fade = 1.0; uniform float phase = 0.0; uniform float pitch = 0.2126; uniform float way = 1.0;
varying vec2 v_g;
float h2(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float a = 0.5, v = 0.0; for (int i = 0; i < 5; i++) { v += a * vn(p); p = mat2(vec2(1.6, 1.2), vec2(-1.2, 1.6)) * p + 3.1; a *= 0.5; } return v; }
void vertex() { v_g = VERTEX.xz; }
void fragment() {
	float r = length(v_g); float th = atan(v_g.y * way, v_g.x);
	float d = th - phase + way * log(max(r, 0.5) / 4.0) / pitch;   // 0 on an arm; four arms
	vec2 e = v_g + 3.0 * (vec2(fbm(v_g / 7.0), fbm(v_g / 7.0 + 40.0)) - 0.5);
	float c4 = cos(4.0 * d + 5.2 * (fbm(v_g / 8.0 + 9.0) - 0.5) + 1.6 * (fbm(v_g / 2.6) - 0.5)), lane = cos(4.0 * d + 0.95 + 5.2 * (fbm(v_g / 8.0 + 9.0) - 0.5) + 2.6 * (fbm(v_g / 2.2 + 70.0) - 0.5));
	// Two of the four arms carry most of the light, and every arm thins out and flares up along its way, with spurs off it.
	float main_ = 0.42 + 0.58 * smoothstep(-0.3, 0.6, cos(2.0 * d + 0.4)), patchy = smoothstep(0.22, 0.66, fbm(vec2(th * 2.2 + 5.0, r * 0.16) + 0.35 * fbm(v_g / 6.0)));
	float spur = pow(0.5 + 0.5 * cos(9.0 * th + 7.0 * log(max(r, 0.5)) + 5.0 * fbm(v_g / 6.0 + 3.0)), 6.0) * 0.30;
	float arm = (pow(0.5 + 0.5 * c4, 2.2) * main_ * mix(0.35, 1.15, patchy) + spur * (0.4 + 0.6 * patchy)) * smoothstep(3.0, 9.0, r) * smoothstep(56.0, 30.0, r);
	float cloud = fbm(e / 2.6), fine = fbm(e / 0.7 + 20.0);
	float a27 = 0.471; vec2 b = mat2(vec2(cos(a27), sin(a27)), vec2(-sin(a27), cos(a27))) * v_g;
	float bar = exp(-length(b / vec2(6.5, 2.6)) * 1.5), core = exp(-r / 1.7);
	float disc = exp(-r / 11.0) * smoothstep(60.0, 44.0, r);
	vec3 col = mix(vec3(1.0, 0.80, 0.56), vec3(0.86, 0.84, 0.86), smoothstep(4.0, 22.0, r)) * (0.62 * disc * (0.75 + 0.5 * cloud) + 0.95 * bar + 1.7 * core);
	col += vec3(0.58, 0.70, 1.0) * arm * (0.10 + 0.62 * cloud * cloud) * (0.35 + 1.1 * exp(-r / 26.0));
	col += vec3(1.0, 0.26, 0.42) * arm * smoothstep(0.58, 0.80, 0.62 * vn(e / 0.9) + 0.42 * fbm(e / 0.22)) * smoothstep(0.42, 0.6, fine) * 0.55;
	float dust = pow(0.5 + 0.5 * lane, 5.0) * smoothstep(3.5, 9.0, r) * smoothstep(46.0, 28.0, r) * smoothstep(0.30, 0.62, 0.5 * cloud + 0.6 * fine);
	col *= mix(vec3(1.0), vec3(0.34, 0.20, 0.13), dust * 0.9);
	ALBEDO = col * 0.95 * fade; ALPHA = clamp(dust * 0.55 + 0.2 * (bar + core), 0.0, 1.0) * fade; PREMUL_ALPHA_FACTOR = 1.0;
}
