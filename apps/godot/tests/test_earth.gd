extends SceneTree
## Real ground: tile maths, height decoding, seams, the cache limit, and falling back to the painted ground.
var fails := 0
func check(ok: bool, what: String) -> void:
	if not ok: fails += 1; print("FAIL: ", what)

func _photo(c: Color) -> PackedByteArray:
	var i := Image.create(256, 256, false, Image.FORMAT_RGB8); i.fill(c); return i.save_jpg_to_buffer(0.9)

## A terrarium tile whose height is f(x, y) metres.
func _heights(f: Callable) -> PackedByteArray:
	var i := Image.create(256, 256, false, Image.FORMAT_RGB8)
	for y in 256:
		for x in 256:
			var h: float = f.call(x, y) + 32768.0
			i.set_pixel(x, y, Color8(int(h / 256.0), int(h) % 256, int(fposmod(h, 1.0) * 256.0)))
	return i.save_png_to_buffer()

func _initialize() -> void:
	var t := Vector3i(4822, 6165, 14)
	for c in EarthTiles.children(t): check(EarthTiles.parent(c) == t, "a child's parent is the tile")
	check(EarthTiles.height_tile(Vector3i(19291, 24663, 16)) == Vector3i(4822, 6165, 14), "fine tiles take heights from their z14 tile")
	check(EarthTiles.height_tile(t) == t, "coarse tiles have their own heights")
	check(EarthTiles.photo_url(Vector3i(1, 2, 3)).ends_with("/3/2/1.jpg") and EarthTiles.height_url(Vector3i(1, 2, 3)).ends_with("/3/1/2.png"), "photo addresses are z/y/x, height addresses z/x/y")
	check(EarthTiles.zoom_max(40.6, -74.0) == EarthTiles.Z_US and EarthTiles.zoom_max(27.98, 86.92) == EarthTiles.Z_WORLD, "aerial photos only in the USA")
	check(absf(EarthTiles.width_m(t) - 1856.0) < 15.0, "a z14 tile at 40.6 N is about 1.9 km wide (%.0f)" % EarthTiles.width_m(t))
	# Heights come out in metres, the sea bed as the surface, and the mesh carries them.
	var d := EarthTiles.decode(t, _photo(Color(0.3, 0.4, 0.2)), _heights(func(x, _y): return 1000.0 + x))
	check(not d.has("error"), "a good tile decodes")
	check(absf(d["lo"] - 1000.0) < 1.0 and absf(d["hi"] - 1255.0) < 1.0, "heights are in metres (%.1f to %.1f)" % [d["lo"], d["hi"]])
	var v: PackedVector3Array = d["arrays"][Mesh.ARRAY_VERTEX]; var m: PackedFloat64Array = d["mid"]
	var p := v[0]; var r := sqrt((m[0] + p.x) ** 2 + (m[1] + p.y) ** 2 + (m[2] + p.z) ** 2)
	check(absf(r - EarthTiles.R_KM - 1.0) < 0.002, "a corner 1000 m up is 1 km above the sphere (%.4f)" % (r - EarthTiles.R_KM))
	var sea := EarthTiles.decode(t, _photo(Color(0, 0, 0.3)), _heights(func(_x, _y): return -4000.0))
	check(sea["hi"] == 0.0, "the sea bed is drawn as the surface")
	var dv := OsmTiles.tile_of(36.23, -116.77, 14)
	var low := EarthTiles.decode(Vector3i(dv.x, dv.y, 14), _photo(Color(0.6, 0.5, 0.4)), _heights(func(_x, _y): return -80.0))
	check(absf(low["lo"] + 80.0) < 1.0, "Death Valley lies below sea level (%.1f)" % low["lo"])
	# Slope: rising to the east tips the normal west; flat points up.
	var e := (d["normal"] as Image).get_pixel(128, 128); var fl := (sea["normal"] as Image).get_pixel(128, 128)
	check(e.r < 0.49 and fl.b > 0.98 and absf(fl.r - 0.5) < 0.01, "slopes tip the right way (%s, %s)" % [e, fl])
	# Neighbours meet: the shared edge is in the same place in both (within half a metre).
	var hf := func(_x, y): return 500.0 + y
	var a := EarthTiles.decode(t, _photo(Color.WHITE), _heights(hf)); var b := EarthTiles.decode(t + Vector3i(1, 0, 0), _photo(Color.WHITE), _heights(hf))
	var n := EarthTiles.GRID + 1; var worst := 0.0
	for j in n:
		var q: Vector3 = a["arrays"][Mesh.ARRAY_VERTEX][j * n + n - 1]; var w: Vector3 = b["arrays"][Mesh.ARRAY_VERTEX][j * n]
		var ma: PackedFloat64Array = a["mid"]; var mb: PackedFloat64Array = b["mid"]
		worst = maxf(worst, Vector3(ma[0] - mb[0] + q.x - w.x, ma[1] - mb[1] + q.y - w.y, ma[2] - mb[2] + q.z - w.z).length())
	check(worst < 0.0005, "neighbours share their edge (%.5f km)" % worst)
	var pn := Image.create(256, 256, false, Image.FORMAT_RGBA8); pn.fill(Color(0.02, 0.1, 0.25))
	check(not EarthTiles.decode(t, pn.save_png_to_buffer(), _heights(hf)).has("error"), "a sea photo sent as PNG is drawn")
	# Broken files are refused, never drawn.
	check(EarthTiles.decode(t, PackedByteArray(), _heights(hf)).has("error"), "an empty photo is refused")
	# The cache keeps only the newest files.
	var dir := "user://earth_test"; DirAccess.make_dir_recursive_absolute(dir)
	for i in 12: var f := FileAccess.open("%s/f%d.jpg" % [dir, i], FileAccess.WRITE); f.store_8(i); f.close()
	check(EarthTiles.prune(dir, 5) == 7 and DirAccess.get_files_at(dir).size() == 5, "the cache is cut to its limit")
	EarthTiles.prune(dir, 0); DirAccess.remove_absolute(dir)
	# Without tiles (headless, offline) the painted ground stays.
	var lv = load("res://scripts/earth_level.gd").new(); root.add_child(lv)
	check(not lv.enabled and lv.covers(4.0) == 0.0 and not lv.shot_wait(), "no tiles: the painted ground is not replaced")
	lv.tiles[t] = {"heights": d["heights"]}
	var c := OsmTiles.lat_lon_of(Vector2i(t.x, t.y), 0.5, 0.5, t.z)
	check(absf(lv.height_at(c.x, c.y) - 1127.5) < 2.0, "the ground height is read between the grid points (%.1f)" % lv.height_at(c.x, c.y))
	lv.tiles.clear()
	var City = load("res://scripts/city_level.gd"); var uv := PackedVector2Array()
	for i in 5: for k in 30: uv.append(Vector2(i * 20, 7.0 + (1.0e7 if k > 23 else 0.0)))   # walls, then roofs
	check(City._count_houses(uv) == 5, "a building's walls and roof count once (%d)" % City._count_houses(uv))
	check(lv.wait_ms(1) == 500 and lv.wait_ms(100) == 30000, "a lost connection is tried again, at most 30 s later")
	print("earth_tests: ", "PASS" if fails == 0 else "%d FAILED" % fails); quit(1 if fails else 0)
