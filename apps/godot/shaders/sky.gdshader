shader_type sky;
uniform sampler2D stars : source_color, filter_linear;
uniform float day = 0.0;    // 0 space, 1 daylight sky
uniform float micro = 0.0;  // 1 inside the body
uniform float deep = 0.0;   // 1 outside the Milky Way: no sky of its stars
uniform float atom = 0.0;   // 1 among atoms: dark blue, so electron clouds read
uniform vec3 sun_dir = vec3(0.4, 0.6, 0.5);
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) {
	vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float puff(vec2 p) {
	float a = 0.5; float v = 0.0;
	for (int i = 0; i < 5; i++) { v += a * vn(p); p = mat2(vec2(1.6, 1.2), vec2(-1.2, 1.6)) * p + 3.1; a *= 0.5; }
	return v;
}
void sky() {
	vec3 space = texture(stars, SKY_COORDS).rgb * 0.55 * (1.0 - deep);
	float h = clamp(EYEDIR.y, -1.0, 1.0);
	vec3 zen = vec3(0.16, 0.36, 0.78); vec3 hor = vec3(0.66, 0.78, 0.92);
	vec3 sky_c = mix(hor, zen, pow(max(h, 0.0), 0.45));
	sky_c = mix(sky_c, vec3(0.50, 0.56, 0.62), smoothstep(0.0, -0.25, h));
	// Fair-weather clouds on a flat ceiling, lit from the sun's side, lost in haze at the horizon.
	if (h > 0.01 && day > 0.0) {
		vec2 cp = EYEDIR.xz / (h + 0.08) * 1.15 + 7.3;
		float d0 = puff(cp); float d1 = puff(cp + normalize(sun_dir.xz) * 0.22);
		float cov = smoothstep(0.47, 0.68, d0);
		vec3 cl = mix(vec3(0.60, 0.65, 0.73), vec3(1.08, 1.02, 0.94), clamp(0.55 + (d0 - d1) * 3.2, 0.0, 1.0));
		sky_c = mix(sky_c, cl, cov * 0.9 * smoothstep(0.02, 0.16, h));
	}
	float s = max(dot(normalize(EYEDIR), normalize(sun_dir)), 0.0);
	sky_c += vec3(1.0, 0.9, 0.7) * (pow(s, 600.0) * 6.0 + pow(s, 12.0) * 0.25);
	vec3 body = mix(vec3(0.20, 0.03, 0.05), vec3(0.55, 0.16, 0.18), 0.5 + 0.5 * h);
	body = mix(body, vec3(0.02, 0.03, 0.07) + vec3(0.02, 0.03, 0.06) * (0.5 + 0.5 * h), atom);
	COLOR = mix(mix(space, sky_c, day), body, micro);
}
