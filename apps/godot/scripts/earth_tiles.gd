class_name EarthTiles
## Real ground anywhere on Earth: satellite photos and surveyed heights as web-mercator tiles.
## Photos: EOxCloudless 2016 (CC BY 4.0, about 10 m a pixel, whole world); in most of the USA the
## last two zooms are USGS The National Map aerial photos (public domain, about 2 m a pixel): they add
## detail only, over the satellite photo's colours, so neighbouring flights never show as patches.
## Heights: Terrain Tiles on AWS (terrarium encoding). Files are kept in user://earth, so a place
## seen before needs no network. Everything here is pure, so it runs on worker threads.
const CACHE := "user://earth"
const PHOTO := "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/%d/%d/%d.jpg"      # z, y, x
const PHOTO_US := "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/%d/%d/%d"
const HEIGHT := "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/%d/%d/%d.png"             # z, x, y
const CREDIT := "EOxCloudless (Copernicus 2016-17) · USGS · Terrain Tiles"
const Z_WORLD := 14          # the finest worldwide photo
const Z_US := 16             # the finest aerial photo in the USA
const Z_HEIGHT := 14         # finer tiles use a piece of their z14 height tile
const R_KM := 111.320 * 180.0 / PI   # the radius Terrain's metres per degree stand for
const GRID := 32             # quads along a tile's side
const PX := 256

## Dry land and lakes below sea level: south, north, west, east, and the lowest height (m) drawn there.
## Everywhere else a height below zero is the sea bed, and the sea's surface is drawn instead.
const BELOW_SEA := [[35.6, 37.1, -117.4, -116.3, -90.0], [32.4, 33.9, -116.4, -115.2, -75.0], [30.4, 33.2, 35.2, 35.8, -435.0],
	[36.4, 47.6, 46.6, 55.0, -30.0], [42.2, 43.3, 87.5, 90.5, -155.0], [11.5, 14.8, 40.0, 41.8, -156.0], [28.6, 30.4, 25.8, 29.2, -134.0]]

## The lowest height drawn at a place (m).
static func floor_m(lat: float, lon: float) -> float:
	for b in BELOW_SEA:
		if lat > b[0] and lat < b[1] and lon > b[2] and lon < b[3]: return b[4]
	return 0.0

static func zoom_max(lat: float, lon: float) -> int:
	return Z_US if lat > 24.5 and lat < 49.0 and lon > -124.8 and lon < -66.9 else Z_WORLD

static func parent(t: Vector3i) -> Vector3i: return Vector3i(t.x >> 1, t.y >> 1, t.z - 1)
static func children(t: Vector3i) -> Array[Vector3i]:
	return [Vector3i(t.x * 2, t.y * 2, t.z + 1), Vector3i(t.x * 2 + 1, t.y * 2, t.z + 1), Vector3i(t.x * 2, t.y * 2 + 1, t.z + 1), Vector3i(t.x * 2 + 1, t.y * 2 + 1, t.z + 1)]

static func height_tile(t: Vector3i) -> Vector3i:
	var k := maxi(t.z - Z_HEIGHT, 0)
	return Vector3i(t.x >> k, t.y >> k, t.z - k)

static func photo_url(t: Vector3i) -> String: return (PHOTO_US if t.z > Z_WORLD else PHOTO) % [t.z, t.y, t.x]
static func height_url(t: Vector3i) -> String: return HEIGHT % [t.z, t.x, t.y]
static func photo_path(t: Vector3i) -> String: return "%s/p%d_%d_%d.jpg" % [CACHE, t.z, t.x, t.y]
static func height_path(t: Vector3i) -> String: return "%s/h%d_%d_%d.png" % [CACHE, t.z, t.x, t.y]

## Earth-fixed position in km (Terrain.earth_dir's axes) as three 64-bit floats.
static func ecef(lat: float, lon: float, h_m: float) -> PackedFloat64Array:
	var a := deg_to_rad(lat); var b := deg_to_rad(lon); var r := R_KM + h_m / 1000.0
	return PackedFloat64Array([r * cos(a) * cos(b), r * sin(a), -r * cos(a) * sin(b)])

## Tile width on the ground in metres, at its middle.
static func width_m(t: Vector3i) -> float:
	return TAU * R_KM * 1000.0 / float(1 << t.z) * cos(deg_to_rad(OsmTiles.lat_lon_of(Vector2i(t.x, t.y), 0.5, 0.5, t.z).x))

## Keeps the newest `keep` downloads of the cache (about 25 KB each); older ones go, and are fetched again when seen.
static func prune(dir: String, keep: int) -> int:
	var fs := DirAccess.get_files_at(dir)
	if fs.size() <= keep: return 0
	var l := []
	for f in fs: l.append([FileAccess.get_modified_time(dir + "/" + f), f])
	l.sort_custom(func(a, b): return a[0] < b[0])
	for i in fs.size() - keep: DirAccess.remove_absolute(ProjectSettings.globalize_path(dir + "/" + String(l[i][1])))
	return fs.size() - keep

## Decodes one tile into the arrays and images the main thread uploads. {"error": true} when a file
## is broken.
static func decode(t: Vector3i, photo: PackedByteArray, height: PackedByteArray) -> Dictionary:
	var img := Image.new(); var hi := Image.new()
	if photo.size() < 100 or height.size() < 60: return {"error": true}
	# Open sea comes as a PNG under the same address.
	if (img.load_png_from_buffer(photo) if photo[0] == 0x89 else img.load_jpg_from_buffer(photo)) != OK or hi.load_png_from_buffer(height) != OK: return {"error": true}
	if img.get_width() != PX or img.get_height() != PX or hi.get_width() != PX or hi.get_height() != PX: return {"error": true}
	img.convert(Image.FORMAT_RGB8); hi.convert(Image.FORMAT_RGB8)
	# Heights in metres; the sea bed is drawn as the sea surface. Only the part this tile covers is
	# read (plus a pixel all round, for slopes and seams), and far-out tiles at half detail.
	var k := maxi(t.z - Z_HEIGHT, 0)
	var px := PX
	if t.z <= 12: hi.resize(PX / 2, PX / 2, Image.INTERPOLATE_NEAREST); px = PX / 2
	var cell := px >> k                                          # height pixels across this tile
	var off := Vector2i(t.x & ((1 << k) - 1), t.y & ((1 << k) - 1)) * cell
	var w := cell + 2
	var b := hi.get_data(); var h := PackedFloat32Array(); h.resize(w * w)
	var mid := OsmTiles.lat_lon_of(Vector2i(t.x, t.y), 0.5, 0.5, t.z)
	var low := floor_m(mid.x, mid.y) if t.z >= 9 else 0.0
	var i0 := 1 if off.x == 0 else 0; var i1 := w - 1 if off.x + cell == px else w   # columns inside the picture
	for y in w:
		var o := y * w
		var j := (clampi(off.y + y - 1, 0, px - 1) * px + off.x + i0 - 1) * 3
		for q in range(o + i0, o + i1):
			var e := (b[j] << 8) + b[j + 1]
			if e >= 32768: h[q] = e - 32768 + b[j + 2] * 0.00390625
			elif low < 0.0: h[q] = maxf(e - 32768 + b[j + 2] * 0.00390625, low)
			j += 3
		if i0 == 1: h[o] = h[o + 1]
		if i1 < w: h[o + i1] = h[o + i1 - 1]
	# Slopes, worked out by the engine from the heights.
	var hf := Image.create_from_data(w, w, false, Image.FORMAT_RF, h.to_byte_array())
	hf.bump_map_to_normal_map(float(cell) / width_m(t))
	hf.convert(Image.FORMAT_RGB8)
	hf = hf.get_region(Rect2i(1, 1, cell, cell))
	hf.generate_mipmaps()
	# The mesh, in km from the tile's middle along the Earth's axes.
	var n := GRID + 1
	var hs := PackedFloat32Array(); hs.resize(n * n)
	for j in n:
		for i in n: hs[j * n + i] = _bil(h, w, float(cell) * i / GRID + 0.5, float(cell) * j / GRID + 0.5)
	var c := ecef(mid.x, mid.y, 0.0)
	var cs := PackedFloat64Array(); var sn := PackedFloat64Array()
	for i in n:
		var lo := TAU * ((t.x + float(i) / GRID) / float(1 << t.z)) - PI
		cs.append(cos(lo)); sn.append(sin(lo))
	var v := PackedVector3Array(); var uv := PackedVector2Array(); var uv2 := PackedVector2Array(); var ix := PackedInt32Array()
	v.resize(n * n + 4 * n); uv.resize(v.size()); uv2.resize(v.size())
	var lo_h := INF; var hi_h := -INF
	var skirt := width_m(t) * 0.02 + 30.0
	for j in n:
		var la := atan(sinh(PI * (1.0 - 2.0 * (t.y + float(j) / GRID) / float(1 << t.z))))
		var cl := cos(la); var sl := sin(la)
		for i in n:
			var q := j * n + i; var hh := hs[q]; var r := R_KM + hh * 0.001
			lo_h = minf(lo_h, hh); hi_h = maxf(hi_h, hh)
			v[q] = Vector3(r * cl * cs[i] - c[0], r * sl - c[1], -r * cl * sn[i] - c[2])
			uv[q] = Vector2(i, j) / GRID; uv2[q] = Vector2(hh, 0.0)
			# A skirt round the edge hides the hairline between neighbours of different detail.
			for s in 4:
				if (s == 0 and j == 0) or (s == 1 and j == GRID) or (s == 2 and i == 0) or (s == 3 and i == GRID):
					var e := n * n + s * n + (i if s < 2 else j)
					v[e] = v[q] - Vector3(cl * cs[i], sl, -cl * sn[i]) * skirt * 0.001; uv[e] = uv[q]; uv2[e] = uv2[q]
	for j in GRID:
		for i in GRID:
			var a := j * n + i
			ix.append_array([a, a + 1, a + n, a + 1, a + n + 1, a + n])
	for s in 4:
		for i in GRID:
			var a := n * n + s * n + i
			var o: int = [i, GRID * n + i, i * n, i * n + GRID][s]; var o2: int = o + (1 if s < 2 else n)
			ix.append_array([o, a, o2, o2, a, a + 1])
	img.generate_mipmaps()
	var arr := []; arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = v; arr[Mesh.ARRAY_TEX_UV] = uv; arr[Mesh.ARRAY_TEX_UV2] = uv2; arr[Mesh.ARRAY_INDEX] = ix
	return {"arrays": arr, "photo": img, "normal": hf, "heights": hs, "mid": c, "lo": lo_h, "hi": hi_h}

static func _bil(a: PackedFloat32Array, w: int, x: float, y: float) -> float:
	var i := mini(int(x), w - 2); var j := mini(int(y), w - 2); var fu := x - i; var fv := y - j; var q := j * w + i
	return lerpf(lerpf(a[q], a[q + 1], fu), lerpf(a[q + w], a[q + w + 1], fu), fv)
