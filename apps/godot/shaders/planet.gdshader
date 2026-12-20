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

varying vec3 lpos;

void vertex() { lpos = VERTEX; }

vec2 equirect(vec3 e) { return vec2(atan(-e.z, e.x) / TAU + 0.5, 0.5 - asin(clamp(e.y, -1.0, 1.0)) / PI); }

void fragment() {
	vec3 n = normalize(lpos + vec3(0.0, radius, 0.0));
	vec3 e = to_earth * n;
	vec2 uv = equirect(e);
	vec3 day = texture(day_tex, uv).rgb;
	vec3 night = texture(night_tex, uv).rgb;
	float ocean = smoothstep(0.02, 0.10, day.b - max(day.r, day.g) * 0.92);
	// Ground space: x east, y south. Local +X is south, +Z is west.
	vec2 pm = vec2(-lpos.z, lpos.x) * unit_m;
	float lv = log(view_m) / log(10.0);
	// Break up the 10 km texels as they grow on screen: octaves that fade out below a pixel.
	float det = 0.0; float wsum = 0.0; float sc = 90000.0;
	for (int i = 0; i < 7; i++) {
		float w = smoothstep(1.5, 5.0, sc / px_m) * smoothstep(900.0, 60.0, sc / px_m);
		det += w * (g_noise(pm / sc + float(i) * 7.3) - 0.5); wsum += w; sc *= 0.36;
	}
	det = det / max(wsum, 0.6);
	float blur = smoothstep(6.9, 5.9, lv);
	vec3 land_det = day * (1.0 + 1.1 * det) + vec3(0.03, 0.015, -0.01) * det;
	day = mix(day, mix(land_det, day * (1.0 + 0.25 * det), ocean), blur);
	// Local patch around the focus: real coast, blocks and parks.
	float r = length(pm);
	float edge = r * (0.75 + 0.5 * g_fbm(pm / 30000.0));
	float patch = (1.0 - smoothstep(25000.0, 95000.0, edge)) * smoothstep(6.3, 5.3, lv);
	vec4 g = g_ground(pm, px_m);
	day = mix(day, g.rgb, patch);
	ocean = mix(ocean, g.a, patch);

	float ndl = dot(n, normalize(sun_dir));
	float lit = smoothstep(-0.12, 0.25, ndl);
	// Clouds and their shadow.
	vec2 cuv = uv + vec2(cloud_shift, 0.0);
	float cl = texture(cloud_tex, cuv).r;
	float cl_sh = texture(cloud_tex, cuv + vec2(0.004, 0.002)).r;
	float cloud_fade = smoothstep(4.6, 5.6, lv); // clouds thin out as we drop through them
	cl *= cloud_fade; cl_sh *= cloud_fade;
	vec3 v = normalize(-VERTEX); // view space
	vec3 nv = normalize(NORMAL);
	vec3 hv = normalize(normalize((VIEW_MATRIX * vec4(MODEL_NORMAL_MATRIX * normalize(sun_dir), 0.0)).xyz) + v);
	float spec = pow(max(dot(nv, hv), 0.0), 90.0) * ocean * (1.0 - cl) * 0.9;
	vec3 col = day * (0.035 + lit * 1.05) * (1.0 - 0.45 * cl_sh);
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
	ALBEDO = col;
	ALPHA = alpha;
}
