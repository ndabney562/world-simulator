shader_type spatial;
render_mode unshaded, cull_back;
#include "ground.gdshaderinc"

uniform sampler2D day_tex : source_color, filter_linear_mipmap_anisotropic;
uniform sampler2D night_tex : source_color, filter_linear_mipmap;
uniform sampler2D cloud_tex : source_color, filter_linear_mipmap, repeat_enable;
uniform mat3 to_earth;          // local (focus-up) frame -> Earth frame
uniform vec3 sun_dir = vec3(0.4, 0.6, 0.5); // local frame
uniform float unit_m = 1.0e6;   // metres per model unit
uniform float radius = 6.371;   // model units
uniform float view_m = 1.0e7;   // current view height in metres
uniform float px_m = 1.0e4;     // metres per screen pixel at the focus
uniform float cloud_shift = 0.0;
uniform float alpha = 1.0;
uniform float outbreak = 0.0;   // 0..1: spread of the outbreak from where it started
uniform vec3 ob_dir = vec3(0.0, 1.0, 0.0);   // where it started, in the local frame (focus = +Y)
uniform float g_ready = 1.0;    // 1 when g_mask is built round this focus (it rebuilds after travel)
uniform float protect = 0.0;    // 0..1: interventions on: reached places turn protected blue

varying vec3 lpos;

uniform float over = 0.0;       // 1 while it fades out on top of the real ground

void vertex() {
	lpos = VERTEX;
	// The sphere never overlaps itself on screen, so while it fades it can sit in front of the ground.
	POSITION = PROJECTION_MATRIX * MODELVIEW_MATRIX * vec4(VERTEX, 1.0);
	if (over > 0.5) POSITION.z = POSITION.w * 0.9;
}

vec2 equirect(vec3 e) { return vec2(atan(-e.z, e.x) / TAU + 0.5, 0.5 - asin(clamp(e.y, -1.0, 1.0)) / PI); }

void fragment() {
	vec3 n = normalize(lpos);   // the sphere mesh is centred, so its local position is the normal
	vec3 e = to_earth * n;
	vec2 uv = equirect(e);
	vec3 day = texture(day_tex, uv).rgb;
	vec3 night = texture(night_tex, uv).rgb;
	float ocean_soft = smoothstep(0.0, 0.12, day.b - max(day.r, day.g) * 0.92);
	// Ground space: x east, y south. Local +X is south, +Z is west.
	vec2 pm = vec2(-lpos.z, lpos.x) * unit_m;
	float lv = log(view_m) / log(10.0);
	float sharp = smoothstep(6.9, 6.0, lv);   // 0 far away, 1 once the 10 km texels would show
	// Crisp, fractal coastline: threshold the blurry ocean mask with noise finer than a texel.
	float cn = g_fbm(pm / 9000.0) - 0.5 + 0.5 * (g_fbm(pm / 1800.0) - 0.5);
	float cw = clamp(px_m / 9000.0, 0.01, 0.25);
	float ocean_c = smoothstep(0.5 - cw, 0.5 + cw, ocean_soft + 0.55 * cn);
	float ocean = mix(ocean_soft, ocean_c, sharp);
	// Land colour without the blue of neighbouring sea texels; sea colour without green.
	vec3 land_col = mix(day, vec3(0.10, 0.12, 0.06) + day.g * vec3(0.4, 0.55, 0.25), ocean_soft);
	vec3 sea_col = mix(vec3(0.015, 0.05, 0.12), day, 1.0 - ocean_soft) * 0.0 + vec3(0.016, 0.055, 0.13) * (0.85 + 0.3 * (1.0 - ocean_soft));
	// Fields, ridges and towns finer than a texel, fading out below a pixel.
	float det = 0.0; float wsum = 0.0; float sc = 60000.0;
	for (int i = 0; i < 6; i++) {
		float w = smoothstep(1.5, 4.0, sc / px_m) * smoothstep(1200.0, 80.0, sc / px_m);
		float nz = g_noise(pm / sc + float(i) * 7.3);
		det += w * (abs(nz - 0.5) * 2.0 - 0.5); wsum += w; sc *= 0.4;
	}
	det = det / max(wsum, 0.6);
	// Towns: grey patches with crisp edges where the Earth is lit at night.
	float lights = smoothstep(0.01, 0.25, dot(night, vec3(0.3, 0.6, 0.1)));
	float tf = 0.62 * g_fbm(pm / 12000.0) + 0.42 * lights;
	float towns = smoothstep(0.66 - cw, 0.66 + cw, tf) * smoothstep(2.0, 12.0, 12000.0 / px_m);
	vec3 land_det = land_col * (1.0 + 0.9 * det);
	land_det = mix(land_det, vec3(0.085, 0.080, 0.075) * (0.8 + 0.4 * g_noise(pm / 900.0)), towns * 0.75);
	vec3 sea_det = sea_col * (1.0 + 0.08 * det);
	day = mix(day, mix(land_det, sea_det, ocean), sharp);
	// Local patch around the focus: coast, blocks and parks; it stays well inside the 100 km mask.
	float r = length(pm);
	float edge = r * (0.8 + 0.4 * g_fbm(pm / 20000.0));
	float patch = (1.0 - smoothstep(18000.0, 42000.0, edge)) * smoothstep(6.4, 5.5, lv) * g_ready;
	if (patch > 0.0) {   // local terrain costs texture reads and noise: only where it shows
		vec4 g = g_ground(pm, px_m);
		day = mix(day, g.rgb, patch);
		ocean = mix(ocean, g.a, patch);
	}

	float ndl = dot(n, normalize(sun_dir));
	float lit = smoothstep(-0.12, 0.25, ndl);
	// Clouds and their shadow.
	vec2 cuv = uv + vec2(cloud_shift, 0.0);
	float cl = texture(cloud_tex, cuv).r;
	float cl_sh = texture(cloud_tex, cuv + vec2(0.004, 0.002)).r;
	// Clouds part over the focus first, then everywhere, so the descent is never a white blur.
	float cloud_fade = smoothstep(5.9, 6.9, lv) * mix(1.0, smoothstep(300000.0, 1400000.0, r), smoothstep(7.4, 6.6, lv));
	cl *= cloud_fade; cl_sh *= cloud_fade;
	vec3 v = normalize(-VERTEX); // view space
	vec3 nv = normalize(NORMAL);
	vec3 hv = normalize(normalize((VIEW_MATRIX * vec4(MODEL_NORMAL_MATRIX * normalize(sun_dir), 0.0)).xyz) + v);
	// Sun on the sea: a small bright core in a wide soft sheen, broken up by wind on the water.
	float gl = max(dot(nv, hv), 0.0); float wind = 0.55 + 0.9 * g_fbm(pm / 260000.0);
	float spec = (pow(gl, 420.0) * 0.30 + pow(gl, 34.0) * 0.085 * wind) * ocean * (1.0 - cl);
	// The map is flat and grey-green: richer land, and a sea that shades from shelf to deep.
	float grey = dot(day, vec3(0.3, 0.59, 0.11)); vec3 rich = max(mix(vec3(grey), day, 0.90), vec3(0.0));
	day = mix(rich * vec3(1.08, 1.02, 0.98), mix(vec3(grey), day, 0.62) * vec3(0.55, 0.86, 1.0), ocean);
	vec3 col = day * (0.035 + lit * 1.15) * (1.0 - 0.45 * cl_sh);
	col += vec3(1.0, 0.92, 0.8) * spec * lit;
	col = mix(col, vec3(0.95, 0.97, 1.0) * (0.05 + lit), cl * 0.92);
	// City lights on the night side.
	col += night * vec3(1.0, 0.82, 0.55) * 1.6 * (1.0 - lit) * (1.0 - cl * 0.7);
	// Air: blue scatter toward the limb, warm at the terminator.
	float rim = pow(1.0 - max(dot(nv, v), 0.0), 2.6);
	vec3 air = mix(vec3(1.0, 0.45, 0.2), vec3(0.28, 0.52, 1.0), smoothstep(0.0, 0.35, ndl));
	col += air * rim * (0.08 + 0.9 * smoothstep(-0.15, 0.3, ndl));
	// Haze near the ground once we are low.
	float haze = smoothstep(5.2, 3.6, lv) * smoothstep(0.0, 9.0, r / view_m);
	col = mix(col, vec3(0.62, 0.72, 0.84), clamp(haze, 0.0, 0.85));
	// Outbreak: spreads out from the focus along populated places (the city-lights map),
	// with a ragged front; glows red on both the day and the night side.
	float ang = acos(clamp(dot(n, ob_dir), -1.0, 1.0));   // radians from where it started
	// The same front as the ground and roofs (zoom_rig.front_m), as an angle; at least 0.004 rad so
	// a fresh outbreak shows from orbit.
	float front = max((300.0 + 200000.0 * outbreak + 7.0e6 * outbreak * outbreak) / 6371000.0, 0.004 * step(0.001, outbreak));
	float reach = 1.0 - smoothstep(front * 0.75, front, ang + 0.06 * (g_fbm(e.xz * 40.0) - 0.5));
	float people = smoothstep(0.03, 0.35, dot(night, vec3(0.33)));
	// Close up, the blurry lights map gives way to the crisp town patches; inside the local
	// patch the ground shader paints the infected blocks itself.
	people = mix(people, towns, sharp) * (1.0 - ocean) * (1.0 - patch);
	float inf = reach * people * step(0.0005, outbreak);
	float pulse = 0.85 + 0.15 * sin(cloud_shift * 6000.0);
	// Protected places: a patchy share of the reached area turns blue, growing with the interventions.
	float pr = smoothstep(-0.04, 0.04, protect * 0.55 - g_fbm(e.xz * 90.0 + 3.0));   // patches turn blue, never purple
	vec3 sick_col = mix(mix(vec3(0.75, 0.05, 0.02), vec3(0.42, 0.035, 0.02), sharp), vec3(0.08, 0.32, 0.85), pr);
	vec3 glow_col = mix(vec3(1.0, 0.12, 0.04), vec3(0.15, 0.45, 1.0), pr);
	col = mix(col, sick_col * mix(1.0, 0.9, sharp), inf * mix(0.55, 0.45, sharp) * mix(1.0, 0.4, pr) * smoothstep(3.6, 4.6, lv));
	col += glow_col * inf * (mix(0.25, 0.02, sharp) + 0.9 * (1.0 - lit)) * mix(pulse, 0.5, pr) * smoothstep(3.6, 4.6, lv);
	ALBEDO = col;
	ALPHA = alpha;
}
