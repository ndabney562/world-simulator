// Hair as it is outdoors: even black hair is a very dark brown that lets some daylight through, lighter strand beside darker.
vec3 hair_base(vec3 c, float strand) { return (c + vec3(0.020, 0.0125, 0.0080)) * mix(0.55, 1.55, clamp(strand * 0.5, 0.0, 1.0)); }
// Light on hair runs along the strands, which fall down over the head (after Kajiya and Kay): a fine pale glint and a
// wider, dimmer one. strand: how bright this strand is beside those round it, so each catches the light at its own place.
float hair_streak(vec3 t, vec3 h, float p) { float d = dot(t, h); return pow(sqrt(max(1.0 - d * d, 0.0)), p); }
// The glint is light off the outside of the strand, white; the wide one has been through it and has the hair's colour (c).
// Rougher locks (rough 1) spread and dim it, smoother ones (0) sharpen it.
vec3 hair_lobes(vec3 n, vec3 h, vec3 up, float strand, float rough, vec3 c) {
	strand = min(strand, 1.7);   // a pale fleck in the photograph is not a grey lock
	vec3 t = normalize(up - n * dot(up, n) + vec3(0.0, 1e-4, 0.0)); float s = (strand - 1.0) * 0.16;
	float glint = hair_streak(normalize(t + n * (0.05 + s)), h, mix(190.0, 55.0, rough)) * mix(0.085, 0.032, rough) * strand * strand;
	float wide = hair_streak(normalize(t + n * (s - 0.12)), h, mix(26.0, 12.0, rough)) * strand;
	return vec3(glint) + (c * 0.9 + vec3(0.010, 0.007, 0.005)) * wide;
}
// How rough this lock is: whole locks differ from one another (uv: where on the hair), and so do strands inside them.
float hair_rough(vec2 uv, float strand) {
	float a = sin(uv.x * 61.0 + 2.0 * sin(uv.y * 9.0)) * 0.5 + 0.5; float b = sin(uv.x * 173.0 + uv.y * 23.0) * 0.5 + 0.5;
	return clamp(0.15 + 0.45 * a + 0.20 * b + 0.25 * (1.0 - strand), 0.0, 1.0);
}
vec3 hair_glint(vec3 n, vec3 l, vec3 v, vec3 up, float strand, float rough, vec3 c) {
	return hair_lobes(n, normalize(l + v), up, strand, rough, c) * clamp(dot(n, l) * 2.5 + 0.2, 0.0, 1.0);
}
// The same off the open sky overhead, so hair keeps its band of sheen on the shady side of the street.
vec3 hair_sky(vec3 n, vec3 v, vec3 up, float strand, float rough, vec3 c) {
	return hair_lobes(n, normalize(up + v), up, strand, rough, c) * vec3(0.62, 0.78, 1.0) * clamp(dot(n, up) * 0.8 + 0.45, 0.0, 1.0);
}
