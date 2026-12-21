shader_type spatial;
// The Moon and planets: a procedural surface lit from the Sun's direction (light_dir, view space set
// per frame), so each shows the right phase.
render_mode unshaded, fog_disabled, shadows_disabled;
uniform vec4 base : source_color = vec4(0.6, 0.6, 0.6, 1.0);
uniform vec4 alt : source_color = vec4(0.4, 0.4, 0.4, 1.0);
uniform float kind = 0.0;       // 0 rocky (craters, maria), 1 banded gas giant, 2 Earth-like, 3 smooth haze
uniform vec3 light_dir = vec3(0.0, 0.0, 1.0);   // world space, toward the Sun
uniform float fade = 1.0;
uniform float self_lit = 0.12;  // a little light on the night side so a far dot never vanishes
varying vec3 v_n;
varying vec3 v_obj;

float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise(vec3 p) {
	vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
		mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float s = 0.0; float a = 0.5; for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }

void vertex() {
	v_n = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	v_obj = VERTEX;
}

void fragment() {
	vec3 p = normalize(v_obj);
	vec3 c;
	if (kind < 0.5) {
		float m = smoothstep(0.45, 0.6, fbm(p * 2.2));
		float cr = smoothstep(0.62, 0.7, fbm(p * 9.0 + 3.0)) * 0.25;
		c = mix(base.rgb, alt.rgb, m) * (1.0 - cr) + cr * 0.35;
	} else if (kind < 1.5) {
		float band = sin(p.y * 22.0 + fbm(p * vec3(2.0, 6.0, 2.0)) * 4.0);
		c = mix(base.rgb, alt.rgb, 0.5 + 0.5 * band);
	} else if (kind < 2.5) {
		float land = smoothstep(0.5, 0.56, fbm(p * 2.5));
		float cloud = smoothstep(0.55, 0.7, fbm(p * 4.0 + 7.0));
		c = mix(mix(base.rgb, alt.rgb, land), vec3(0.95), cloud * 0.8);
	} else {
		c = mix(base.rgb, alt.rgb, 0.5 + 0.5 * sin(p.y * 6.0 + fbm(p * 3.0)));
	}
	float lit = max(dot(normalize(v_n), normalize(light_dir)), 0.0);
	ALBEDO = c * (lit * 1.1 + self_lit) * fade;
	ALPHA = 1.0;
}
