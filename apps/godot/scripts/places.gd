class_name Places
## World place names for the HUD (data/places.txt, from Natural Earth via scripts/build_godot_places.py).
static var _rows: Array = []   # [lat, lon, metro, name, country]

static func _load() -> void:
	if not _rows.is_empty(): return
	var f := FileAccess.open("res://data/places.txt", FileAccess.READ)
	if f == null: return
	while not f.eof_reached():
		var line := f.get_line()
		if line.is_empty() or line.begins_with("#"): continue
		var p := line.split("\t")
		_rows.append([float(p[0]) / 1.0e4, float(p[1]) / 1.0e4, int(p[2]), p[3], p[4]])

## Great-circle distance in km.
static func km(la1: float, lo1: float, la2: float, lo2: float) -> float:
	var a := sin(deg_to_rad(la2 - la1) / 2.0); var b := sin(deg_to_rad(lo2 - lo1) / 2.0)
	var h := a * a + cos(deg_to_rad(la1)) * cos(deg_to_rad(la2)) * b * b
	return 2.0 * 6371.0 * asin(sqrt(clampf(h, 0.0, 1.0)))

## The place a viewer would name for (la, lo): the nearest, with big cities winning ties
## (each tenfold of metro population counts as 25 km nearer). Returns [name, country, km] or [].
static func nearest(la: float, lo: float) -> Array:
	_load()
	var best: Array = []; var best_s := INF
	for r in _rows:
		var d := km(la, lo, r[0], r[1])
		var s := d - 25.0 * log(maxf(float(r[2]), 1000.0)) / log(10.0)
		if s < best_s: best_s = s; best = [r[3], r[4], d]
	return best
