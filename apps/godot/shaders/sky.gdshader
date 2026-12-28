shader_type sky;
uniform sampler2D stars : source_color, filter_linear;
uniform float day = 0.0;    // 0 space, 1 daylight sky
uniform float micro = 0.0;  // 1 inside the body
uniform float deep = 0.0;   // 1 outside the Milky Way: no sky of its stars
uniform vec3 haze = vec3(0.05, 0.02, 0.03);   // linear, as the fog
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
// Points of light on a cube round the eye: many faint, few bright, each its own warmth.
vec3 star_layer(vec3 d, float n, float few) {
	vec3 a = abs(d); vec2 uv = a.x > a.y && a.x > a.z ? d.yz / a.x + vec2(3.0 * sign(d.x), 0.0) : a.y > a.z ? d.xz / a.y + vec2(0.0, 3.0 * sign(d.y)) : d.xy / a.z + vec2(9.0, 3.0 * sign(d.z));
	uv = uv * n; vec2 i = floor(uv), f = fract(uv); vec3 sum = vec3(0.0); float px = max(length(fwidth(d)) * n, 0.02);
	float r = h21(i + 1.7); if (r > few) return sum;
	vec2 c = 0.25 + 0.5 * vec2(h21(i + 7.1), h21(i + 13.9)); float m = pow(h21(i + 23.3), 7.0); float q = length(f - c) / (px * (0.55 + 0.9 * m));
	return mix(vec3(1.0, 0.76, 0.56), vec3(0.68, 0.80, 1.0), h21(i + 31.1)) * exp(-q * q) * (0.06 + 1.6 * m);
}
void sky() {
	vec3 space = texture(stars, SKY_COORDS).rgb * 0.55;
	if (day < 1.0 && micro < 1.0) space += star_layer(normalize(EYEDIR), 46.0, 0.35) + 0.6 * star_layer(normalize(EYEDIR.zxy + 0.01), 110.0, 0.30);
	space *= 1.0 - deep;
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
	// Inside the body: the haze's own colour (zoom_rig.micro_haze), a little lighter where the light comes from.
	vec3 body = haze * (1.0 + 0.7 * pow(s, 3.0));
	COLOR = mix(mix(space, sky_c, day), body, micro);
}
