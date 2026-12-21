shader_type spatial;
// A living skin cell, drawn opaque but shaded as if translucent: the view ray is traced
// through an analytic nucleus inside, so no transparency sorting is needed.
// INSTANCE_CUSTOM: x random, y infection 0..1, z = 1 for a cell that is dividing, w = 1 for the
// target cell the virus docks on.
uniform float fade = 1.0;      // the level fade (dithered)
uniform float outbreak = 0.0;
uniform float protect = 0.0;     // vaccine: most cells stay uninfected
uniform float px_u = 0.01;       // cell units (10 um) per pixel at the focus
uniform vec3 focus_c;            // world centre of the focus cell (cell_level.focus_cell)
uniform float focus_r = 1.0;     // world radius round it that lattice cells give way in
uniform float focus_k = 0.0;     // 0 at the target cell, 1 once you travel away from it
varying vec3 v_obj;
varying vec3 v_cam_obj;
varying float v_rnd;
varying float v_inf;
varying float v_div;

float h3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
float n3(vec3 p) {
	vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
		mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
}

void vertex() {
	v_rnd = INSTANCE_CUSTOM.x;
	v_inf = INSTANCE_CUSTOM.y * outbreak * step(protect * 0.75, fract(v_rnd * 7.31));
	// Lumpy, slightly squashed cell body that slowly churns and drifts.
	vec3 d = normalize(VERTEX);
	float tt = TIME * 0.12;
	float lump = 0.10 * (n3(d * 2.2 + v_rnd * 17.0 + tt) - 0.5) + 0.03 * (n3(d * 7.0 + v_rnd * 5.0 - tt * 2.0) - 0.5);
	vec3 v = d * (1.0 + lump);
	// Division: the cell stretches, pinches in the middle into two, then (offscreen in time) resets.
	v_div = 0.0;
	if (INSTANCE_CUSTOM.z > 0.5) {
		float ph = fract(TIME / 9.0 + v_rnd);
		v_div = smoothstep(0.05, 0.75, ph) * (1.0 - smoothstep(0.92, 1.0, ph));
		v.x *= 1.0 + 0.7 * v_div;
		v.yz *= 1.0 - 0.6 * v_div * exp(-v.x * v.x * 6.0);
	}
	v += 0.04 * vec3(sin(TIME * 0.31 + v_rnd * 20.0), cos(TIME * 0.23 + v_rnd * 13.0), sin(TIME * 0.27 + v_rnd * 7.0));
	// Line of sight: cells between the focus (the world origin) and the camera shrink away, so the
	// view reaches the cells at the focus wherever travel has taken it. Cells at or behind the
	// focus keep their size.
	if (INSTANCE_CUSTOM.w < 0.5) {
		vec3 c = MODEL_MATRIX[3].xyz;
		vec3 dw = normalize(CAMERA_POSITION_WORLD);
		float rad = length(MODEL_MATRIX[0].xyz);
		float t = dot(c, dw);
		float off = length(c - dw * max(t, 0.0));
		v *= mix(1.0, smoothstep(1.35 * rad, 1.9 * rad, off), smoothstep(0.2 * rad, 0.9 * rad, t));
		v *= mix(1.0, smoothstep(0.7 * focus_r, focus_r, length(c - focus_c)), focus_k);
	}
	VERTEX = v;
	v_obj = VERTEX;
	v_cam_obj = (inverse(MODEL_MATRIX) * vec4(CAMERA_POSITION_WORLD, 1.0)).xyz;
}

void fragment() {
	if (fade < 1.0 && fract(sin(dot(FRAGCOORD.xy, vec2(12.9898, 78.233))) * 43758.5453) > fade) discard;
	vec3 rd = normalize(v_obj - v_cam_obj);
	// Nucleus: sphere of radius 0.42 slightly off centre.
	vec3 nc = vec3(0.08, -0.05, 0.04) * (v_rnd - 0.5) * 2.0;
	nc.x += sign(v_obj.x) * 0.55 * v_div;   // two nuclei as it splits
	float nr = 0.42;
	vec3 oc = v_obj - nc;
	float b = dot(oc, rd); float c = dot(oc, oc) - nr * nr; float disc = b * b - c;
	float hit = step(0.0, disc) * step(0.0, -b - sqrt(max(disc, 0.0)));
	float depth = hit * sqrt(max(disc, 0.0)) / nr;        // 0 at the nucleus rim, 1 through its middle
	vec3 hp = v_obj + rd * (-b - sqrt(max(disc, 0.0)));
	float nucleolus = smoothstep(0.17, 0.12, length(hp - nc - vec3(0.1, 0.12, 0.0)));
	float chrom = n3(hp * 18.0 + v_rnd * 9.0);
	// Cytoplasm: pale pink with granules; membrane: bright rim.
	vec3 cyto = mix(vec3(0.62, 0.30, 0.36), vec3(0.78, 0.45, 0.48), v_rnd);
	float gran = smoothstep(0.62, 0.8, n3(v_obj * 14.0 + v_rnd * 3.0)) * smoothstep(0.3, 0.05, px_u);
	cyto = mix(cyto, vec3(0.45, 0.18, 0.28), gran * 0.5);
	vec3 nuc = mix(vec3(0.20, 0.10, 0.38), vec3(0.32, 0.18, 0.52), chrom);
	nuc = mix(nuc, vec3(0.10, 0.04, 0.20), nucleolus);
	vec3 col = mix(cyto, nuc, smoothstep(0.0, 0.35, depth) * 0.85);
	// Infected cells flush orange-red from the inside.
	col = mix(col, vec3(0.95, 0.25, 0.10), v_inf * 0.55);
	float fres = pow(1.0 - abs(dot(normalize(NORMAL), normalize(VIEW))), 2.5);
	// Membrane receptors: fine bumps once we are close enough to see them.
	float rec = smoothstep(0.7, 0.85, n3(v_obj * 260.0)) * smoothstep(0.004, 0.001, px_u);
	ALBEDO = col * (0.85 + 0.15 * rec);
	EMISSION = (vec3(1.0, 0.75, 0.78) * fres * 0.35 + col * 0.10) + vec3(1.0, 0.3, 0.1) * v_inf * (0.25 + 0.25 * fres);
	ROUGHNESS = 0.35;
	SPECULAR = 0.5;
	BACKLIGHT = col * 0.6;
}
