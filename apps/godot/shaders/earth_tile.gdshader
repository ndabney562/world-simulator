shader_type spatial;
render_mode cull_disabled, skip_vertex_transform;
#include "ground.gdshaderinc"
// Real ground (earth_level.gd): a satellite photo on surveyed heights. Finer than the photo's
// pixels, photographed rock, grass and soil carry on the detail.
uniform sampler2D photo : source_color, filter_linear_mipmap_anisotropic, repeat_disable;
uniform sampler2D slope : hint_normal, filter_linear_mipmap, repeat_disable;   // r east, g north, b up
uniform sampler2D before : source_color, filter_linear_mipmap_anisotropic, repeat_disable; // the coarser tile this one replaces
uniform vec4 before_uv = vec4(0.0, 0.0, 1.0, 0.0);  // its offset and scale; w: 1 when there is one
uniform float before_aerial = 0.0;                  // 1: the coarser tile is an aerial photo too
uniform sampler2D base : source_color, filter_linear_mipmap, repeat_disable;   // satellite photo under an aerial one
uniform vec4 base_uv = vec4(0.0);                   // its offset and scale; w: 1 for an aerial tile
uniform float shown = 1.0;                          // 0..1 since it first appeared: it takes over from the coarser tile
uniform vec3 tile = vec3(0.0);                      // x, y, tiles along the equator
uniform sampler2D detail : filter_linear_mipmap_anisotropic, repeat_enable;    // r rock, g grass, b soil
uniform sampler2D night_tex : source_color, filter_linear_mipmap;
global uniform float earth_alpha;      // cross-fade with the globe
global uniform float earth_unit;       // metres per render unit
global uniform vec4 earth_focus;       // xy: focus ground point, z: L, w: pixel size (m)
global uniform vec4 earth_flat;        // xy: town centre, z: its ground height, w: 0..1 levelled for the mapped town
global uniform vec4 earth_sick;        // x: outbreak, y: protection, zw: where it started
varying vec3 gp;       // ground point relative to the focus (m): x east, y south, z up
varying vec2 eq;       // globe texture coordinates
varying float hm;

void vertex() {
	vec3 w = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz * earth_unit;
	vec2 g = vec2(-w.z, w.x) + earth_focus.xy;
	float k = earth_flat.w * (1.0 - smoothstep(1700.0, 3200.0, distance(g, earth_flat.xy)));
	w.y -= (UV2.x - earth_flat.z) * k;
	if (earth_focus.z < 5.0) w.y -= 4.0 * (1.0 - earth_alpha) * earth_flat.w;   // out of the way of the streets fading in over it
	gp = vec3(-w.z, w.x, w.y); hm = UV2.x;
	VERTEX = (VIEW_MATRIX * vec4(w / earth_unit, 1.0)).xyz;   // view space for lighting (skip_vertex_transform)
	vec2 m = (tile.xy + UV) / tile.z;
	eq = vec2(m.x, 0.5 - atan(sinh(PI * (1.0 - 2.0 * m.y))) / PI);
}

// The fine part of an aerial photo: how each spot differs from its surroundings (about 30 m).
float fine(sampler2D s, vec2 uv, float lod) {
	const vec3 L = vec3(0.3, 0.59, 0.11);
	return clamp((dot(texture(s, uv).rgb, L) + 0.02) / (dot(textureLod(s, uv, lod).rgb, L) + 0.02), 0.35, 2.2);
}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

void fragment() {
	// High up, the globe itself fades out on top of the ground (planet.gdshader): a true blend. Only
	// in open country does the ground give way pixel by pixel; in a town the painted streets fade in over it.
	if (earth_focus.z < 5.0 && earth_flat.w < 0.5 && earth_alpha < 0.999 && ign(FRAGCOORD.xy) >= earth_alpha) discard;
	vec3 col;
	if (base_uv.w > 0.5) {
		col = texture(base, base_uv.xy + UV * base_uv.z).rgb;
		float lod = 1.0 / base_uv.z > 3.0 ? 4.0 : 3.0;
		float a = fine(photo, UV, lod);
		float b = before_aerial > 0.5 ? fine(before, before_uv.xy + UV * before_uv.z, 3.0) : 1.0;
		col *= mix(b, a, shown);
	} else {
		col = texture(photo, UV).rgb;
		if (before_uv.w > 0.5 && shown < 1.0) col = mix(texture(before, before_uv.xy + UV * before_uv.z).rgb, col, shown);
	}
	vec3 s = texture(slope, UV).rgb * 2.0 - 1.0;
	vec2 p = gp.xy + earth_focus.xy;
	float fw = max(earth_focus.w, length(fwidth(gp.xy)) * 0.7);
	// Finer than the photo: rock on steep ground, grass on green, soil elsewhere, at two sizes so the repeat does not show.
	float dk = 1.0 - smoothstep(2.0, 14.0, fw);
	float steep = smoothstep(0.88, 0.62, s.z);
	float green = smoothstep(0.0, 0.03, col.g - max(col.r, col.b) * 0.96);
	float snow = smoothstep(0.35, 0.6, min(col.r, min(col.g, col.b)));
	float water = smoothstep(0.0, 0.02, col.b - col.r) * smoothstep(0.10, 0.04, max(col.r, col.g)) * smoothstep(0.985, 0.998, s.z);
	if (dk > 0.0) {
		vec2 q = p + vec2(hm * 0.31, hm * 0.17);     // cliffs: let height stretch the pattern less
		vec3 a = texture(detail, q / 310.0).rgb; vec3 b = texture(detail, q.yx / 57.0).rgb; vec3 c = texture(detail, q / 11.0).rgb;
		vec3 mn = vec3(0.301, 0.385, 0.556);
		vec3 d = (a / mn - 1.0) * 0.55 + (b / mn - 1.0) * 0.6 * (1.0 - smoothstep(1.0, 6.0, fw)) + (c / mn - 1.0) * 0.6 * (1.0 - smoothstep(0.2, 1.2, fw));
		float v = mix(mix(d.b, d.g, green), d.r, steep);
		col *= 1.0 + clamp(v, -0.6, 0.9) * dk * (1.0 - water) * mix(1.0, 0.25, snow);
		s = normalize(s + vec3(dFdx(v), -dFdy(v), 0.0) * 0.25 * dk * (1.0 - water));
	}
	// The mapped streets, sharp where the photo is not.
	vec2 ou = (p - g_osm_rect.xy) / g_osm_rect.z;
	float ow = g_osm_rect.w * smoothstep(0.0, 0.06, min(min(ou.x, 1.0 - ou.x), min(ou.y, 1.0 - ou.y))) * smoothstep(3.75, 3.35, earth_focus.z);
	if (ow > 0.0) {
		vec4 om = texture(g_osm, ou);
		col = mix(col, vec3(0.045, 0.045, 0.05), om.r * ow * 0.85);
	}
	// The outbreak: red hot spots, patchy at every zoom, over places where people live; between them the ground keeps its own colours.
	if (earth_sick.x > 0.0005) {
		float o = earth_sick.x;
		float reach = 1.0 - smoothstep(0.0, 1.0, length(p - earth_sick.zw) / (300.0 + 200000.0 * o + 7.0e6 * o * o));
		float people = smoothstep(0.05, 0.4, dot(texture(night_tex, eq).rgb, vec3(0.33)));
		float hot = 0.6 * g_fbm(p / (earth_focus.w * 110.0)) + 0.4 * g_fbm(p / (earth_focus.w * 34.0) + 7.0);
		float inf = reach * people * smoothstep(0.60 - 0.22 * o, 0.80 - 0.20 * o, hot) * (1.0 - smoothstep(0.012, 0.03, col.b - col.r)) * smoothstep(2.6, 3.4, earth_focus.z);
		vec3 tone = mix(vec3(1.9, 0.42, 0.34), vec3(0.45, 0.85, 1.9), earth_sick.y);
		col = mix(col, col * tone + mix(vec3(0.05, 0.0, 0.0), vec3(0.0, 0.01, 0.06), earth_sick.y), inf * 0.7);
	}
	// The satellite mosaic is vivid and dark: a little less colour, lifted shadows.
	float wide = smoothstep(4.0, 4.9, earth_focus.z);
	col = mix(vec3(dot(col, vec3(0.3, 0.59, 0.11))), col, mix(0.72, 0.88, wide)) * mix(vec3(0.93, 1.0, 1.08), vec3(1.06, 1.0, 0.98), wide);
	col = col * mix(1.12, 1.55, wide) + mix(0.012, 0.006, wide);
	// Open sea: the photos were taken on different days, so their blues meet in hard steps. From high up the sea
	// takes one colour of its own; only shallows and silt keep the photo's.
	float sea = smoothstep(0.004, 0.022, col.b - col.r) * smoothstep(0.16, 0.07, max(col.r, col.g)) * smoothstep(0.985, 0.998, s.z) * (1.0 - smoothstep(0.5, 4.0, hm)) * smoothstep(3.9, 4.6, earth_focus.z);
	vec3 deep = vec3(0.016, 0.060, 0.115) * (0.88 + 0.24 * g_fbm(p / 42000.0));
	col = mix(col, deep + 0.30 * max(col - vec3(0.03, 0.08, 0.13), vec3(0.0)), sea * 0.94);
	col /= 1.0 + 0.75 * col * col;   // bright snow and sand keep their shape under the sun
	// High up the scene has no sky to fill the shade, only the warm sun: the photo gets its daylight back here.
	float far = smoothstep(4.3, 5.2, earth_focus.z);
	ALBEDO = col * mix(vec3(1.0), vec3(0.80, 0.92, 1.12), far);
	EMISSION = col * vec3(0.30, 0.36, 0.46) * far;
	// East is -Z and north is -X in the local frame.
	NORMAL = normalize((VIEW_MATRIX * vec4(-s.y, s.z, -s.x, 0.0)).xyz);
	ROUGHNESS = mix(0.95, 0.25, water); SPECULAR = mix(0.15, 0.5, water);
}
