shader_type spatial;
render_mode cull_disabled;
// Street and yard trees (one MultiMesh). COLOR.g: crown (leaf cards, UV over leaf_tex), INSTANCE_CUSTOM.x: random.
uniform sampler2D leaf_tex : source_color, filter_linear_mipmap_anisotropic;
uniform float grow = 1.0;   // 0..1, trees rise in as they become bigger than a pixel
uniform float near_cut = 0.0;   // 0..1 at street scale: trees between the camera and the focus step aside
uniform float base_k = 0.0;   // world units in a metre: the trees stand on the pavement, a hand's height below the focus
varying float v_rnd;
varying float v_in;   // darker inside and under the crown, where the leaves shade each other
void vertex() {
	v_in = COLOR.g > 0.5 ? mix(0.45, 1.15, smoothstep(0.35, 1.0, length((VERTEX - vec3(0.0, 4.9, 0.0)) / vec3(2.3, 2.0, 2.3)) * 0.6 + 0.4 * smoothstep(3.0, 6.6, VERTEX.y))) : 1.0;
	// A tree standing in the line of sight from the camera to the focus (the world origin) would fill
	// the frame when you walk the street, so at street scale it shrinks away.
	vec2 c = CAMERA_POSITION_WORLD.xz; vec2 q = MODEL_MATRIX[3].xz;
	float t = dot(q, c) / max(dot(c, c), 1e-6);
	float side = length(q - c * t) / max(length(c), 1e-6);
	float block = step(0.12, t) * (1.0 - smoothstep(0.10, 0.22, side));
	VERTEX *= grow * (1.0 - near_cut * block);
	VERTEX.y -= 0.84 / length(MODEL_MATRIX[1].xyz) * base_k;
	v_rnd = INSTANCE_CUSTOM.x;
}
void fragment() {
	float crown = step(0.5, COLOR.g);
	vec4 lt = texture(leaf_tex, UV);
	if (!FRONT_FACING && crown > 0.5) NORMAL = -NORMAL;   // crown normals point out of the crown on both faces
	// each tree its own shade of green, around the photographed leaf's
	vec3 leaf = lt.rgb * mix(vec3(0.34, 0.40, 0.36), vec3(0.58, 0.56, 0.44), v_rnd) * v_in;
	ALBEDO = mix(vec3(0.10, 0.075, 0.05), leaf, crown);
	ALPHA = mix(1.0, lt.a, crown);
	ALPHA_SCISSOR_THRESHOLD = 0.5;
	BACKLIGHT = vec3(0.10, 0.13, 0.04) * crown;
	ROUGHNESS = 0.9;
	SPECULAR = 0.2;
}
