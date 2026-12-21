shader_type spatial;
// A lit shop seen through its window: warm interior, shelves, a soft sky reflection.
varying vec3 v_obj;
void vertex() { v_obj = VERTEX; }
float h(float x) { return fract(sin(x * 91.7) * 43758.5453); }
uniform float fade = 1.0;   // < 1 while the street fades: dithered, stays in the opaque pass
void fragment() {
	if (fade < 0.999 && fade < fract(52.9829189 * fract(dot(FRAGCOORD.xy, vec2(0.06711056, 0.00583715))))) discard;
	float y = v_obj.y + 1.3;           // ~0 at the sill, ~2.6 at the top
	float x = v_obj.x;
	vec3 inside = mix(vec3(0.55, 0.36, 0.20), vec3(0.20, 0.13, 0.09), smoothstep(0.2, 2.4, y));
	float shelf = step(0.85, fract(y / 0.45)) * step(0.3, y) * step(y, 2.0);
	float goods = step(0.35, h(floor(x / 0.18) + floor(y / 0.45) * 17.0)) * step(0.3, y) * step(y, 2.0) * (1.0 - shelf);
	vec3 gcol = vec3(h(floor(x / 0.18) * 3.1), h(floor(x / 0.18) * 5.3 + 1.0), h(floor(x / 0.18) * 7.7 + 2.0));
	inside = mix(inside, gcol * 0.35 + 0.08, goods * 0.6);
	inside *= 1.0 - shelf * 0.6;
	float refl = 0.12 + 0.25 * smoothstep(0.0, 1.0, fract((x + y * 0.6) / 3.0)) * step(0.5, fract((x + y * 0.6) / 3.0));
	ALBEDO = vec3(0.02);
	EMISSION = inside * 0.9;
	SPECULAR = 0.6; ROUGHNESS = 0.05; METALLIC = 0.0;
	EMISSION += vec3(0.5, 0.6, 0.7) * refl * 0.25;
}
