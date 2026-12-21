shader_type spatial;
render_mode cull_disabled;
// Street and yard trees (one MultiMesh). COLOR.g: crown (leaf cards, UV over leaf_tex), INSTANCE_CUSTOM.x: random.
uniform sampler2D leaf_tex : source_color, filter_linear_mipmap_anisotropic;
uniform float grow = 1.0;   // 0..1, trees rise in as they become bigger than a pixel
uniform float near_cut = 0.0;   // 0..1 at street scale: trees between the camera and the focus step aside
varying float v_rnd;
void vertex() {
	// A tree standing in the line of sight from the camera to the focus (the world origin) would fill
	// the frame when you walk the street, so at street scale it shrinks away.
	vec2 c = CAMERA_POSITION_WORLD.xz; vec2 q = MODEL_MATRIX[3].xz;
	float t = dot(q, c) / max(dot(c, c), 1e-6);
	float side = length(q - c * t) / max(length(c), 1e-6);
	float block = step(0.12, t) * (1.0 - smoothstep(0.10, 0.22, side));
	VERTEX *= grow * (1.0 - near_cut * block);
	v_rnd = INSTANCE_CUSTOM.x;
}
void fragment() {
	float crown = step(0.5, COLOR.g);
	vec4 lt = texture(leaf_tex, UV);
	if (!FRONT_FACING && crown > 0.5) NORMAL = -NORMAL;   // crown normals point out of the crown on both faces
	// each tree its own shade of green, around the photographed leaf's
	vec3 leaf = lt.rgb * mix(vec3(0.75, 0.85, 0.7), vec3(1.0, 1.05, 0.85), v_rnd);
	ALBEDO = mix(vec3(0.10, 0.075, 0.05), leaf, crown);
	ALPHA = mix(1.0, lt.a, crown);
	ALPHA_SCISSOR_THRESHOLD = 0.5;
	BACKLIGHT = vec3(0.25, 0.32, 0.1) * crown;
	ROUGHNESS = 0.9;
	SPECULAR = 0.2;
}
