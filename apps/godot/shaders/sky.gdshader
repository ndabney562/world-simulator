shader_type sky;
uniform sampler2D stars : source_color, filter_linear;
uniform float day = 0.0;    // 0 space, 1 daylight sky
uniform float micro = 0.0;  // 1 inside the body
uniform float deep = 0.0;   // 1 outside the Milky Way: no sky of its stars
uniform float atom = 0.0;   // 1 among atoms: dark blue, so electron clouds read
uniform vec3 sun_dir = vec3(0.4, 0.6, 0.5);
void sky() {
	vec3 space = texture(stars, SKY_COORDS).rgb * 0.55 * (1.0 - deep);
	float h = clamp(EYEDIR.y, -1.0, 1.0);
	vec3 zen = vec3(0.16, 0.36, 0.78); vec3 hor = vec3(0.66, 0.78, 0.92);
	vec3 sky_c = mix(hor, zen, pow(max(h, 0.0), 0.45));
	sky_c = mix(sky_c, vec3(0.50, 0.56, 0.62), smoothstep(0.0, -0.25, h));
	float s = max(dot(normalize(EYEDIR), normalize(sun_dir)), 0.0);
	sky_c += vec3(1.0, 0.9, 0.7) * (pow(s, 600.0) * 6.0 + pow(s, 12.0) * 0.25);
	vec3 body = mix(vec3(0.20, 0.03, 0.05), vec3(0.55, 0.16, 0.18), 0.5 + 0.5 * h);
	body = mix(body, vec3(0.02, 0.03, 0.07) + vec3(0.02, 0.03, 0.06) * (0.5 + 0.5 * h), atom);
	COLOR = mix(mix(space, sky_c, day), body, micro);
}
