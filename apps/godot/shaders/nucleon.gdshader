shader_type spatial;
// A proton or neutron: a soft lit ball with three faint moving lumps (its quarks). Ones nearer the
// camera than near_cut drop out so the one at the focus stays in sight; fade dithers.
render_mode unshaded, fog_disabled, shadows_disabled, cull_back;
uniform vec4 col : source_color = vec4(0.85, 0.3, 0.28, 1.0);
uniform float fade = 1.0;
uniform float near_cut = 0.0;
uniform float phase = 0.0;
varying vec3 v_obj;
void vertex() { v_obj = VERTEX; }
void fragment() {
	if (-VERTEX.z < near_cut) discard;
	if (fade < 0.999 && fract(sin(dot(FRAGCOORD.xy, vec2(12.9898, 78.233))) * 43758.5453) > fade) discard;
	vec3 n = normalize(NORMAL);
	float lit = max(dot(n, normalize(vec3(0.4, 0.6, 0.7))), 0.0);
	float rim = pow(1.0 - max(n.z, 0.0), 2.5);
	vec3 p = normalize(v_obj);
	float t = TIME * 0.9 + phase;
	float lumps = exp(-7.0 * distance(p, normalize(vec3(sin(t), cos(t * 1.3), 0.5))))
		+ exp(-7.0 * distance(p, normalize(vec3(cos(t * 0.8), 0.4, sin(t * 1.1)))))
		+ exp(-7.0 * distance(p, normalize(vec3(0.3, sin(t * 1.2), cos(t * 0.7)))));
	ALBEDO = col.rgb * (0.3 + 0.8 * lit) + col.rgb * rim * 0.5 + vec3(lumps * 0.12);
}
