shader_type spatial;
// Street asphalt: grain, patch repairs, wear in the wheel tracks and a double yellow centre line.
// to_model maps world space into street-model space (x along the road, z across, centre z = 0).
uniform mat4 to_model;
// Photographed asphalt (ambientCG Asphalt031, CC0), divided by its linear mean so it keeps the tone.
uniform sampler2D t_asph : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
const float M_ASPH = 0.195;
varying vec3 mp;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) {
	vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
void vertex() { mp = (to_model * MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz; }
uniform float fade = 1.0;   // < 1 while the street fades: dithered, stays in the opaque pass
void fragment() {
	if (fade < 0.999 && fade < fract(52.9829189 * fract(dot(FRAGCOORD.xy, vec2(0.06711056, 0.00583715))))) discard;
	vec2 p = mp.xz;
	float grain = vn(p * 9.0) * 0.6 + vn(p * 1.3) * 0.4;
	vec3 tex = clamp(texture(t_asph, p / 2.5).rgb / M_ASPH, 0.0, 2.5);
	vec3 col = vec3(0.105, 0.105, 0.11) * tex * (0.9 + 0.2 * grain);
	// Darker repair patches and lighter worn wheel tracks.
	float patch = step(0.72, vn(p * vec2(0.35, 0.9) + 4.0));
	col *= mix(1.0, 0.72, patch);
	float az = abs(p.y);
	float track = smoothstep(0.5, 0.0, abs(az - 1.2)) + smoothstep(0.5, 0.0, abs(az - 3.0));
	col *= 1.0 + 0.18 * track * (1.0 - patch);
	// Double yellow centre line, and white edge lines by the parking lanes.
	float line = step(abs(az - 0.11), 0.055);
	col = mix(col, vec3(0.62, 0.45, 0.06) * (0.85 + 0.2 * grain), line * (0.9 - 0.3 * vn(p * 3.0)));
	float edge = step(abs(az - 2.15), 0.05);
	col = mix(col, vec3(0.7) * (0.85 + 0.2 * grain), edge * 0.8);
	ALBEDO = col;
	ROUGHNESS = 0.92 - 0.25 * line;
}
