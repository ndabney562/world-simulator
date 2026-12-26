shader_type spatial;
render_mode cull_disabled, alpha_to_coverage;   // leaf edges take part of a pixel: no sparkle as the view moves
// Street and yard trees (one MultiMesh). COLOR.g: crown (leaf cards, UV over leaf_tex), INSTANCE_CUSTOM.x: random.
uniform sampler2D leaf_tex : source_color, filter_linear_mipmap_anisotropic;
uniform sampler2D trunk_tex : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D branch_tex : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform float grow = 1.0;   // 0..1, trees rise in as they become bigger than a pixel
uniform float near_cut = 0.0;   // 0..1 at street scale: trees between the camera and the focus step aside
uniform float base_k = 0.0;   // world units in a metre: the trees stand on the pavement, a hand's height below the focus
uniform vec2 cam_xz = vec2(0.0, 1.0);   // the camera (CAMERA_POSITION_WORLD is the sun's in the shadow passes, which cut the shadows off in a line)
varying float v_rnd;
varying float v_gone;   // 0 whole .. 1 dissolved, for a tree in the camera's way
varying float v_in;   // darker inside and under the crown, where the leaves shade each other
void vertex() {
	v_in = COLOR.g > 0.5 ? mix(0.45, 1.15, smoothstep(0.35, 1.0, length((VERTEX - vec3(0.0, 4.9, 0.0)) / vec3(2.3, 2.0, 2.3)) * 0.6 + 0.4 * smoothstep(3.0, 6.6, VERTEX.y))) : 1.0;
	// A tree standing in the line of sight from the camera to the focus (the world origin) would fill
	// the frame when you walk the street, so at street scale it shrinks away.
	vec2 c = cam_xz; vec2 q = MODEL_MATRIX[3].xz;
	float t = dot(q, c) / max(dot(c, c), 1e-6);
	float side = length(q - c * t) / max(length(c), 1e-6);
	float block = smoothstep(0.05, 0.32, t) * (1.0 - smoothstep(0.10, 0.26, side));
	v_gone = IN_SHADOW_PASS ? 0.0 : near_cut * block;   // it dissolves, and its shade stays on the pavement
	// The crown thins out spray by spray, as if you looked past it; only the stem has to dissolve.
	if (COLOR.g > 0.5) { VERTEX *= step(v_gone, COLOR.b * 0.98 + 0.01); v_gone = 0.0; } else v_gone = smoothstep(0.30, 0.55, v_gone);
	VERTEX *= grow * step(v_gone, 0.99);
	VERTEX.y -= 0.84 / length(MODEL_MATRIX[1].xyz) * base_k;
	v_rnd = INSTANCE_CUSTOM.x;
}
void fragment() {
	if (v_gone > 0.01 && fract(52.9829189 * fract(dot(floor(FRAGCOORD.xy), vec2(0.06711056, 0.00583715)))) < v_gone) discard;
	float crown = step(0.5, COLOR.g);
	vec4 lt = texture(leaf_tex, UV);
	if (!FRONT_FACING && crown > 0.5) NORMAL = -NORMAL;   // crown normals point out of the crown on both faces
	// each tree its own shade of green, around the photographed leaf's
	vec3 leaf = lt.rgb * mix(vec3(1.0, 1.15, 0.9), vec3(1.7, 1.5, 0.9), v_rnd) * v_in;
	ALBEDO = mix(COLOR.r > 0.5 ? texture(trunk_tex, UV).rgb : texture(branch_tex, UV).rgb, leaf, crown);
	vec2 cell = fract(UV * 2.0) - 0.5;
	lt.a *= step(length(cell), 0.49);   // each card is round: no straight cuts at its edge
	ALPHA = mix(1.0, lt.a, crown);
	ALPHA_SCISSOR_THRESHOLD = 0.4; ALPHA_ANTIALIASING_EDGE = 0.4; ALPHA_TEXTURE_COORDINATE = UV * vec2(textureSize(leaf_tex, 0));
	BACKLIGHT = vec3(0.10, 0.13, 0.04) * crown;
	ROUGHNESS = 0.9;
	SPECULAR = 0.2;
}
