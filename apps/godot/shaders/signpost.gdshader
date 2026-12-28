shader_type spatial;
// Street-name signs, all in one mesh (corner_signs.gd); UV2: where a sign's own post stands. One standing between the camera and the person dissolves, as the trees do (tree.gdshader), and keeps its shadow.
uniform sampler2D names : source_color, filter_linear_mipmap_anisotropic;
uniform float near_cut = 0.0;
uniform vec2 cam_xz = vec2(0.0, 1.0);
varying float v_gone;
void vertex() {
	vec2 q = (MODEL_MATRIX * vec4(UV2.x, 0.0, UV2.y, 1.0)).xz; float t = dot(q, cam_xz) / max(dot(cam_xz, cam_xz), 1e-6);
	float side = length(q - cam_xz * t) / max(length(cam_xz), 1e-6);
	v_gone = IN_SHADOW_PASS ? 0.0 : near_cut * smoothstep(0.05, 0.25, t) * (1.0 - smoothstep(0.14, 0.26, side));
	v_gone = smoothstep(0.0, 0.75, v_gone);   // gone for good well before the middle: a few dots left would draw its outline
	VERTEX *= step(v_gone, 0.99);
}
void fragment() {
	if (v_gone > 0.01 && fract(52.9829189 * fract(dot(floor(FRAGCOORD.xy), vec2(0.06711056, 0.00583715)))) < v_gone) discard;
	ALBEDO = texture(names, UV).rgb; ROUGHNESS = 0.5;
}
