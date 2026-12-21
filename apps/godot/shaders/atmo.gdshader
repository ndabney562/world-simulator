shader_type spatial;
render_mode unshaded, cull_front, blend_add, depth_draw_never;
uniform vec3 sun_dir = vec3(0.4, 0.6, 0.5);
uniform float radius = 6.371;
uniform float alpha = 1.0;
varying vec3 lpos;
void vertex() { lpos = VERTEX; }
void fragment() {
	vec3 n = normalize(lpos);   // the sphere mesh is centred, so its local position is the normal
	float ndl = dot(n, normalize(sun_dir));
	vec3 v = normalize(-VERTEX);
	float f = pow(max(dot(-normalize(NORMAL), v), 0.0), 3.5);
	float edge = smoothstep(0.0, 0.25, f) * f;
	vec3 air = mix(vec3(1.0, 0.4, 0.15), vec3(0.25, 0.5, 1.0), smoothstep(-0.05, 0.3, ndl));
	ALBEDO = air * edge * smoothstep(-0.25, 0.2, ndl) * 1.6 * alpha;
}
