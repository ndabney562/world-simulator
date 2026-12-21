shader_type spatial;
// The Sun's face: churning granulation and dark-edged limb, very bright so the glow picks it up.
render_mode unshaded, fog_disabled, shadows_disabled;
uniform float fade = 1.0;
varying vec3 v_obj;
float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise(vec3 p) {
	vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
		mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
void vertex() { v_obj = VERTEX; }
void fragment() {
	vec3 p = normalize(v_obj);
	float g = noise(p * 18.0 + vec3(0.0, TIME * 0.15, 0.0)) * 0.6 + noise(p * 45.0 - vec3(TIME * 0.2)) * 0.4;
	float limb = pow(max(dot(normalize(NORMAL), vec3(0.0, 0.0, 1.0)), 0.0), 0.45);
	vec3 c = mix(vec3(1.0, 0.45, 0.1), vec3(1.0, 0.92, 0.6), g) * (0.55 + 0.45 * limb);
	ALBEDO = c * 2.2 * fade;
	ALPHA = 1.0;
}
