// Hair as it is outdoors: even black hair is a very dark brown that lets some daylight through, lighter strand beside darker.
vec3 hair_base(vec3 c, float strand) { return (c + vec3(0.020, 0.0125, 0.0080)) * mix(0.55, 1.55, clamp(strand * 0.5, 0.0, 1.0)); }
// Light on hair runs along the strands, which fall down over the head (after Kajiya and Kay): a fine pale glint and a
// wider, dimmer one. strand: how bright this strand is beside those round it, so each catches the light at its own place.
float hair_streak(vec3 t, vec3 h, float p) { float d = dot(t, h); return pow(sqrt(max(1.0 - d * d, 0.0)), p); }
float hair_glint(vec3 n, vec3 l, vec3 v, vec3 up, float strand) {
	strand = min(strand, 1.7);   // a pale fleck in the photograph is not a grey lock
	vec3 t = normalize(up - n * dot(up, n) + vec3(0.0, 1e-4, 0.0)); vec3 h = normalize(l + v); float s = (strand - 1.0) * 0.10;
	return (hair_streak(normalize(t + n * (0.05 + s)), h, 160.0) * 0.045 * strand * strand + hair_streak(normalize(t + n * (s - 0.10)), h, 24.0) * 0.022 * strand)
		* clamp(dot(n, l) * 2.5 + 0.2, 0.0, 1.0);
}
