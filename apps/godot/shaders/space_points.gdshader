shader_type spatial;
// Stars, galaxies and belt rocks as round points, a few pixels across whatever the zoom.
// COLOR.rgb is the colour, COLOR.a the brightness; UV.x the size in pixels, UV.y a twinkle phase.
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, fog_disabled, shadows_disabled;
uniform float fade = 1.0;
uniform float gain = 1.0;       // dims crowded clouds as they shrink on screen
uniform float px_scale = 1.0;   // screen pixels per design pixel
uniform float twinkle = 0.0;
uniform float drift = 0.0;      // slow wander, in local units, for the cosmic web
varying vec4 v_col;

void vertex() {
	if (drift > 0.0) {
		float ph = UV.y * 6.2831;
		VERTEX += drift * vec3(sin(TIME * 0.11 + ph), sin(TIME * 0.07 + ph * 1.7), sin(TIME * 0.09 + ph * 2.3));
	}
	float tw = 1.0 + twinkle * 0.35 * sin(TIME * (2.0 + 3.0 * UV.y) + UV.y * 40.0);
	POINT_SIZE = max(UV.x * px_scale, 1.0);
	v_col = vec4(COLOR.rgb, COLOR.a * gain * fade * tw);
}

void fragment() {
	vec2 q = POINT_COORD * 2.0 - 1.0;
	float r2 = dot(q, q);
	if (r2 > 1.0) discard;
	float a = exp(-3.0 * r2) * v_col.a;
	ALBEDO = v_col.rgb * a;
	ALPHA = 1.0;
}
