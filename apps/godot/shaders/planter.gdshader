shader_type spatial;
render_mode cull_disabled;
// A pavement planter (furniture.gd "planter"), no two in a row alike. INSTANCE_CUSTOM: which pot, how tall it is, how its
// bush is grown, and which plant. The model's greens are the plant, the rest is the pot; its metres are kept.
varying flat vec4 own; varying vec3 at; varying float leaf;
float hsh(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
void vertex() {
	own = INSTANCE_CUSTOM; leaf = step(COLOR.r * 1.3, COLOR.g);
	float pot = mix(0.82, 1.30, own.y); vec3 v = VERTEX;
	if (leaf > 0.5) {
		// Clipped low, let grow into a rounded cone, or loose and leaning; each a little off the middle of its pot.
		float up = v.y - 0.5; float cone = step(0.40, own.w) * step(own.w, 0.68); float loose = step(0.68, own.w);
		up *= mix(mix(0.72, 1.15, own.z), mix(1.7, 2.3, own.z), cone) * mix(1.0, 1.25, loose);
		float h = clamp(up / 0.9, 0.0, 1.0); v.xz *= mix(1.0, mix(0.98, 0.30, h), cone) * mix(0.86, 1.04, own.z);
		v.x += (own.z - 0.5) * 0.10 + loose * h * 0.16 * sin(v.x * 9.0 + own.x * 40.0); v.z += loose * h * 0.07 * sin(v.x * 13.0 + own.y * 40.0);
		up += loose * 0.07 * sin(v.x * 11.0 + own.w * 50.0) * step(0.1, up);
		v.y = 0.5 * pot + up;
	} else v.y *= pot;
	VERTEX = v; at = VERTEX;
	vec3 c = COLOR.rgb;
	if (leaf > 0.5) {
		c *= own.w < 0.22 ? vec3(1.0) : own.w < 0.40 ? vec3(1.55, 1.20, 0.95) : own.w < 0.68 ? vec3(0.72, 0.82, 0.95) : vec3(1.45, 1.30, 1.75);
		// Some are in flower.
		float bloom = step(0.93, hsh(floor(at * 26.0))) * step(fract(own.z * 7.0), 0.4) * step(0.62, at.y / max(pot, 0.1));
		c = mix(c, own.x < 0.5 ? vec3(0.42, 0.06, 0.07) : vec3(0.50, 0.46, 0.40), bloom);
	} else if (VERTEX.y < 0.507 * pot) {
		vec3 tone = own.x < 0.2 ? vec3(0.055, 0.053, 0.051) : own.x < 0.42 ? vec3(0.23, 0.22, 0.20) : own.x < 0.6 ? vec3(0.20, 0.085, 0.05) : own.x < 0.8 ? vec3(0.13, 0.08, 0.045) : vec3(0.035, 0.055, 0.045);
		c = c / vec3(0.055, 0.050, 0.045) * tone;
	}
	COLOR.rgb = c;
}
void fragment() {
	vec3 c = COLOR.rgb;
	if (leaf < 0.5) {
		// Splashed dirt at the foot, runs of water from the rim, boards on the timber ones.
		float run = hsh(vec3(floor((at.x + at.z) * 24.0), 1.0, floor(own.x * 50.0)));
		c *= mix(0.55, 1.0, smoothstep(0.0, 0.22, at.y)) * (0.84 + 0.22 * run);
		if (own.x >= 0.6 && own.x < 0.8) c *= 1.0 - 0.6 * smoothstep(0.90, 0.97, fract(at.y / 0.13));
	}
	ALBEDO = c; ROUGHNESS = mix(0.82, 0.68, leaf); SPECULAR = 0.25;
	if (leaf > 0.5) BACKLIGHT = c * 0.5;
}
