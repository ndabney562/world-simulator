shader_type spatial;
render_mode cull_disabled;
// Traffic lights, all in one mesh (signals.gd). COLOR.a: what a face is: plain, a lamp (10 + 4 * half of the cycle + lens from
// the top) or a walk box (30 + half); UV runs -1..1 over a lamp or box. UV2: where its pole stands. The sums are traffic.gd
// light() and walk(), on the clock the cars drive by (car.gdshader), so nobody sets off on red. A pole between the camera
// and the person dissolves, as the lamp posts do (lamp.gdshader), and keeps its shadow.
uniform float near_cut = 0.0;
uniform vec2 cam_xz = vec2(0.0, 1.0);
varying float v_gone;
varying flat int v_kind;
varying flat float v_t;
const float CYCLE = 28.0; const float GREEN = 10.0; const float AMBER = 3.0; const float WALK = 6.0; const float CLEAR = 12.0;
void vertex() {
	vec2 q = (MODEL_MATRIX * vec4(UV2.x, 0.0, UV2.y, 1.0)).xz; float t = dot(q, cam_xz) / max(dot(cam_xz, cam_xz), 1e-6);
	float side = length(q - cam_xz * t) / max(length(cam_xz), 1e-6);
	v_gone = IN_SHADOW_PASS ? 0.0 : near_cut * smoothstep(0.05, 0.25, t) * (1.0 - smoothstep(0.14, 0.26, side));
	v_gone = smoothstep(0.0, 0.75, v_gone);
	VERTEX *= step(v_gone, 0.99);
	v_kind = int(COLOR.a * 255.0 + 0.5);
	int half_ = v_kind >= 30 ? v_kind - 30 : v_kind >= 10 ? (v_kind - 10) / 4 : 0;
	v_t = mod(TIME - float(half_) * CYCLE * 0.5, CYCLE);
}
float seg(vec2 p, vec2 a, vec2 b, float r) { vec2 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0)) - r; }
void fragment() {
	if (v_gone > 0.01 && fract(52.9829189 * fract(dot(floor(FRAGCOORD.xy), vec2(0.06711056, 0.00583715)))) < v_gone) discard;
	vec3 col = COLOR.rgb; vec3 glow = vec3(0.0); float rough = 0.5; float metal = 0.0;
	if (v_kind >= 30) {
		float fw = max(fwidth(UV.y), 0.01); vec2 p = UV; bool go = v_t < WALK; bool blink = v_t < CLEAR;
		float man = min(length(p - vec2(0.04, 0.66)) - 0.13, seg(p, vec2(0.02, 0.36), vec2(-0.02, -0.08), 0.13));
		man = min(man, min(seg(p, vec2(0.0, -0.1), vec2(0.24, -0.72), 0.075), seg(p, vec2(-0.02, -0.1), vec2(-0.28, -0.70), 0.075)));
		man = min(man, min(seg(p, vec2(0.04, 0.40), vec2(0.32, 0.02), 0.055), seg(p, vec2(0.0, 0.40), vec2(-0.28, 0.08), 0.055)));
		float hand = seg(p, vec2(0.0, -0.20), vec2(0.0, -0.42), 0.27);
		for (int i = 0; i < 4; i++) { float x = -0.24 + 0.16 * float(i); hand = min(hand, seg(p, vec2(x, -0.1), vec2(x * 1.25, i == 0 ? 0.40 : i == 3 ? 0.50 : 0.64), 0.062)); }
		hand = min(hand, seg(p, vec2(0.20, -0.35), vec2(0.50, 0.08), 0.07));
		float on = smoothstep(fw, -fw, go ? man : hand); float lit = go || !blink || fract(v_t) < 0.5 ? 1.0 : 0.0;
		// The picture is made of small lamps, seen close to.
		vec2 dotp = fract(p * 13.0) - 0.5; on *= mix(smoothstep(0.55, 0.30, length(dotp)), 0.72, smoothstep(0.02, 0.06, fw));
		col = vec3(0.012); rough = 0.25; glow = (go ? vec3(1.9, 1.95, 2.0) : vec3(2.4, 0.62, 0.06)) * on * lit;
	} else if (v_kind >= 10) {
		int lens = (v_kind - 10) % 4; float r = length(UV); float fw = max(fwidth(r), 0.01); float disc = smoothstep(1.0, 1.0 - 2.0 * fw, r);
		vec3 hue = lens == 0 ? vec3(1.0, 0.035, 0.018) : lens == 1 ? vec3(1.0, 0.42, 0.02) : vec3(0.03, 0.92, 0.42);
		bool lit = lens == 2 ? v_t < GREEN : lens == 1 ? v_t >= GREEN && v_t < GREEN + AMBER : v_t >= GREEN + AMBER;
		// A moulded lens: fine ribs, brightest in the middle, dark coloured glass when it is off.
		float rib = 0.86 + 0.14 * cos(UV.x * 42.0) * cos(UV.y * 42.0) * smoothstep(0.08, 0.02, fw);
		col = mix(col, hue * 0.055, disc); rough = mix(0.6, 0.18, disc);
		glow = lit ? (hue * mix(3.4, 1.7, r * r) + vec3(0.35) * smoothstep(0.55, 0.0, r)) * rib * disc : hue * 0.012 * disc;
	} else {
		metal = COLOR.b > 0.25 ? 0.55 : 0.0; rough = metal > 0.1 ? 0.48 : 0.42;
	}
	if (!FRONT_FACING) NORMAL = -NORMAL;
	ALBEDO = col; EMISSION = glow; ROUGHNESS = rough; METALLIC = metal;
}
