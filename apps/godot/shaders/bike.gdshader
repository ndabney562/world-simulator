shader_type spatial;
// A rack with a bicycle leant on either side (furniture.gd "bike"), no two alike. COLOR.a tells whose a part is: 1 the rack,
// else (1 + 2 * which bicycle + 1 if it turns with the bars) / 8; pure magenta is frame paint. INSTANCE_CUSTOM: four numbers of
// this rack's own, from which each bicycle gets its colour, lean, bars and place, and some racks hold only one.
varying flat float painted;
varying float rust;
const vec3 PAINT[10] = {vec3(0.36, 0.045, 0.035), vec3(0.03, 0.10, 0.17), vec3(0.020, 0.021, 0.023), vec3(0.42, 0.42, 0.39), vec3(0.03, 0.13, 0.075), vec3(0.50, 0.27, 0.03), vec3(0.10, 0.30, 0.33), vec3(0.17, 0.175, 0.18), vec3(0.42, 0.13, 0.03), vec3(0.16, 0.035, 0.09)};
float hsh(float x) { return fract(sin(x * 91.7 + 3.1) * 43758.5453); }
vec3 spin(vec3 v, vec3 k, float a) { return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - cos(a)); }
void vertex() {
	painted = 0.0; rust = 0.0;
	int code = int(COLOR.a * 8.0 + 0.5);
	if (code < 8) {
		float which = float((code - 1) / 2); float way = which < 0.5 ? 1.0 : -1.0; vec3 o = vec3(which < 0.5 ? -0.1 : 0.16, 0.0, 0.13 * way);
		float r = INSTANCE_CUSTOM.x * 7.0 + INSTANCE_CUSTOM.z * 3.0 + which * 5.3; vec3 v = VERTEX; vec3 n = NORMAL;
		if ((code - 1) % 2 == 1) {   // the wheel, fork and bars, turned about the head tube
			vec3 axle = o + vec3(0.33 * way, 0.86, 0.0); vec3 k = normalize(vec3(-0.19 * way, 0.52, 0.0)); float a = (hsh(r) - 0.5) * 1.1;
			v = axle + spin(v - axle, k, a); n = spin(n, k, a);
		}
		// Leant in on the rack, one hardly, one well over, about the line its tyres stand on; pushed in more or less far.
		float a = -way * mix(0.02, 0.15, hsh(r + 1.0)); vec3 foot = vec3(0.0, 0.0, o.z + way * 0.05);
		v = foot + spin(v - vec3(0.0, 0.0, o.z), vec3(1.0, 0.0, 0.0), a); n = spin(n, vec3(1.0, 0.0, 0.0), a);
		v.x += (hsh(r + 2.0) - 0.5) * 0.24;
		if (which > 0.5 && INSTANCE_CUSTOM.w < 0.3) v = vec3(0.0);
		VERTEX = v; NORMAL = n; painted = step(0.9, COLOR.r) * step(COLOR.g, 0.1);
		if (painted > 0.5) COLOR.rgb = PAINT[int(hsh(r + 3.0) * 9.99)];
		else COLOR.rgb *= mix(vec3(1.0), vec3(0.80, 0.58, 0.44), step(0.7, hsh(r + 4.0)));   // an old one's rims and spokes have gone brown
		rust = hsh(r + 5.0);
	}
}
void fragment() {
	ALBEDO = COLOR.rgb; ROUGHNESS = mix(0.55, mix(0.22, 0.6, rust), painted); METALLIC = 0.35 * step(0.25, COLOR.b) * (1.0 - painted); CLEARCOAT = painted * (1.0 - rust); CLEARCOAT_ROUGHNESS = 0.1;
}
