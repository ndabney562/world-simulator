class_name Terrain
## One land / park / town field shared by the shaders (as a texture) and by building
## placement (as arrays), so geometry and ground paint always agree.
## Ground space: x metres east, y metres south of the focus. The field is a 100 km square
## centred on (lat, lon); travel moves the centre and rebuilds it (`build`, on a worker thread,
## then `use` on the main thread). Noise and block seeds are keyed by (ox, oy), the centre's metres
## east and south of home, so a field rebuilt a few blocks along continues the old one.
const EXTENT := 100000.0
const N := 512
const ORIGIN := Vector2(24.3, 5.99)  # a road crossing; the street model's road lies on y = 5.99, its east end at x = 19.8
const LAT := 40.633                  # home: Bay Ridge, Brooklyn, where the street was modelled
const LON := -74.030
const BLOCK := Vector2(260.0, 84.0)  # city block (city_level.B, ground.gdshaderinc G_BLOCK)
const HOME_R := 45000.0           # Bay Ridge's own shaping (the Narrows, the street) fades out past here
static var lat := LAT
static var lon := LON
static var ox := 0.0                # centre: metres east of home (see `offset_of` for a globe jump)
static var oy := 0.0                # centre: metres south of home
static var grid_off := Vector2i.ZERO  # centre in city blocks from home: keeps block seeds continuous
static var _tex: ImageTexture
static var _tint: ImageTexture      # the Earth's day colour over the field, for countryside
const TN := 64
static var _land := PackedFloat32Array()
static var _park := PackedFloat32Array()
static var _urban := PackedFloat32Array()
static var _earth: Image
static var _night: Image
static var _coast: Dictionary       # data/land.json: Natural Earth 1:10m coastlines in 1-degree tiles
static var _full_land: Dictionary   # Vector2i(lat, lon) of all-land tiles
static var generation := 0          # counts `use` calls, so levels can tell the field changed

static func _n(seed_: int, freq: float, oct: int) -> FastNoiseLite:
	var n := FastNoiseLite.new(); n.seed = seed_; n.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	n.frequency = freq; n.fractal_octaves = oct
	return n

## Metres east and south of home for a centre reached by a globe jump (plain equirectangular).
static func offset_of(la: float, lo: float) -> Vector2:
	return Vector2(wrapf(lo - LON, -180.0, 180.0) * 111320.0 * cos(deg_to_rad(LAT)), (LAT - la) * 111320.0)

## Loads the Earth images once, on the main thread; workers only read their pixels.
static func load_images() -> void:
	if _earth: return
	_earth = load("res://assets/earth/earth-day.jpg").get_image()
	if _earth.is_compressed(): _earth.decompress()
	_night = load("res://assets/earth/earth-night.jpg").get_image()
	if _night.is_compressed(): _night.decompress()
	var res := load("res://data/land.json") as JSON
	_coast = res.data["tiles"]; _coast_q = float(res.data["q"])
	for t in res.data["full"]: _full_land[Vector2i(int(t[0]), int(t[1]))] = true

static var _coast_q := 2048.0

## Land (1) or sea (0) for each field cell round (la, lo), filled row by row from the coastline
## tiles with the even-odd rule (each tile's rings are closed within its square).
static func _land_mask(la: float, lo: float) -> PackedByteArray:
	var m := PackedByteArray(); m.resize(N * N)
	var mx := 111320.0 * cos(deg_to_rad(la))
	var cell := EXTENT / N
	var rows: Array[PackedFloat32Array] = []; rows.resize(N)
	var lat_s := la - EXTENT * 0.5 / 111320.0; var lat_n := la + EXTENT * 0.5 / 111320.0
	var dlon := EXTENT * 0.5 / mx
	for ty in range(floori(lat_s), floori(lat_n) + 1):
		for tx in range(floori(lo - dlon), floori(lo + dlon) + 1):
			var wx := wrapi(tx + 180, 0, 360) - 180   # the tile's real longitude
			var ox0 := float(tx - lo) * mx           # its west edge, metres east of the centre
			var full := _full_land.has(Vector2i(ty, wx))
			var rings: Array = [] if full else _coast.get("%d,%d" % [ty, wx], [])
			if full: rings = [[0, 0, int(_coast_q), 0, int(_coast_q), int(_coast_q), 0, int(_coast_q)]]
			for r in rings:
				var n := (r as Array).size() / 2
				for k in n:
					var k0 := ((k + n - 1) % n) * 2; var k1 := k * 2
					var ax: float = ox0 + float(r[k0]) / _coast_q * mx; var ay: float = (la - (ty + float(r[k0 + 1]) / _coast_q)) * 111320.0
					var bx: float = ox0 + float(r[k1]) / _coast_q * mx; var by: float = (la - (ty + float(r[k1 + 1]) / _coast_q)) * 111320.0
					if ay == by: continue
					# rows whose centre y is in [min, max): each vertex counted once
					var y0 := minf(ay, by); var y1 := maxf(ay, by)
					var j0 := maxi(0, ceili((y0 + EXTENT * 0.5) / cell - 0.5)); var j1 := mini(N - 1, ceili((y1 + EXTENT * 0.5) / cell - 0.5) - 1)
					for j in range(j0, j1 + 1):
						var yc := (j + 0.5) * cell - EXTENT * 0.5
						rows[j].append(ax + (bx - ax) * (yc - ay) / (by - ay))
	for j in N:
		var c := rows[j]
		if c.is_empty(): continue
		c.sort()
		for p in range(0, c.size() - 1, 2):
			var i0 := maxi(0, ceili((c[p] + EXTENT * 0.5) / cell - 0.5)); var i1 := mini(N - 1, ceili((c[p + 1] + EXTENT * 0.5) / cell - 0.5) - 1)
			for i in range(i0, i1 + 1): m[j * N + i] = 1
	return m

## Signed distance to the coast in metres (land positive): a two-pass chamfer distance transform
## from the cells on either side of the coast. It depends only on the mask near each cell, so it
## carries on unchanged when the field re-centres.
static func _coast_distance(m: PackedByteArray) -> PackedFloat32Array:
	var cell := EXTENT / N
	var d := PackedFloat32Array(); d.resize(N * N)
	const BIG := 1.0e9
	for j in N:
		for i in N:
			var k := j * N + i; var v := m[k]
			var edge := (i > 0 and m[k - 1] != v) or (i < N - 1 and m[k + 1] != v) \
				or (j > 0 and m[k - N] != v) or (j < N - 1 and m[k + N] != v)
			d[k] = 0.5 * cell if edge else BIG
	var c1 := cell; var c2 := cell * 1.41421356
	for j in N:
		for i in N:
			var k := j * N + i; var best := d[k]
			if i > 0: best = minf(best, d[k - 1] + c1)
			if j > 0:
				best = minf(best, d[k - N] + c1)
				if i > 0: best = minf(best, d[k - N - 1] + c2)
				if i < N - 1: best = minf(best, d[k - N + 1] + c2)
			d[k] = best
	for j in range(N - 1, -1, -1):
		for i in range(N - 1, -1, -1):
			var k := j * N + i; var best := d[k]
			if i < N - 1: best = minf(best, d[k + 1] + c1)
			if j < N - 1:
				best = minf(best, d[k + N] + c1)
				if i < N - 1: best = minf(best, d[k + N + 1] + c2)
				if i > 0: best = minf(best, d[k + N - 1] + c2)
			d[k] = best
	for k in N * N:
		var v := minf(d[k], 30000.0)
		d[k] = v if m[k] == 1 else -v
	return d

## Bilinear read of an equirectangular Earth image at a ground point round (la, lo).
## what: 0..2 = linear red, green, blue; 3 = ocean share; 4 = night-light brightness.
static func _sample(img: Image, la: float, lo: float, x: float, y: float, what: int) -> float:
	var plat := la - y / 111320.0
	var plon := wrapf(lo + x / (111320.0 * cos(deg_to_rad(la))), -180.0, 180.0)
	var u := (plon / 360.0 + 0.5) * img.get_width() - 0.5
	var v := (0.5 - plat / 180.0) * img.get_height() - 0.5
	var i := int(floor(u)); var j := int(floor(v)); var fu := u - i; var fv := v - j
	var o := 0.0
	for dj in 2:
		for di in 2:
			var c := img.get_pixel(posmod(i + di, img.get_width()), clampi(j + dj, 0, img.get_height() - 1)).srgb_to_linear()
			var val: float = c[what] if what < 3 else (smoothstep(0.0, 0.12, c.b - maxf(c.r, c.g) * 0.92) if what == 3 else c.r * 0.3 + c.g * 0.6 + c.b * 0.1)
			o += (fu if di == 1 else 1.0 - fu) * (fv if dj == 1 else 1.0 - fv) * val
	return o


## The field round (la, lo): land metres (+ land, - water), park field, town density 0..1.
## Pure, so it runs on a worker thread; `load_images` must have run first.
static func build(la: float, lo: float, ox_: float, oy_: float) -> Dictionary:
	var n1 := _n(11, 1.0 / 5000.0, 3); var n2 := _n(12, 1.0 / 40000.0, 2)
	var n3 := _n(13, 1.0 / 30000.0, 3); var n5 := _n(15, 1.0 / 2600.0, 3)
	var land_a := PackedFloat32Array(); land_a.resize(N * N)
	var park_a := PackedFloat32Array(); park_a.resize(N * N)
	var urb_a := PackedFloat32Array(); urb_a.resize(N * N)
	var coast_d := _coast_distance(_land_mask(la, lo))
	var img := Image.create(N, N, false, Image.FORMAT_RGBF)
	for j in N:
		var y := (float(j) + 0.5) / N * EXTENT - EXTENT * 0.5
		var Y := y + oy_   # metres south of home: noise is keyed to home, so it continues across rebuilds
		var coast := -620.0 + 450.0 * n1.get_noise_1d(Y) + 3800.0 * n2.get_noise_1d(Y) - 0.000012 * Y * Y
		var west := coast - 3800.0 + 900.0 * n1.get_noise_1d(Y + 9000.0)
		for i in N:
			var x := (float(i) + 0.5) / N * EXTENT - EXTENT * 0.5
			var X := x + ox_
			var r2 := X * X + Y * Y
			var hw := 1.0 - smoothstep(HOME_R, HOME_R * 1.6, maxf(absf(X), absf(Y)))   # 1 round home
			var inlet := 9000.0 * (n3.get_noise_2d(X, Y) + 0.58)  # rare inland water
			# Natural Earth coastlines, with a few hundred metres of fractal detail below their scale.
			var sea := coast_d[j * N + i] + 280.0 * n1.get_noise_2d(X * 1.7, Y * 1.7)
			var land := minf(inlet, sea)
			if hw > 0.0:
				# The Narrows: a 3-5 km channel west of home, open to the lower bay in the south,
				# and the modelled street on land at home.
				var channel := maxf(X - coast, west - X) if Y > -16000.0 else 1.0e5
				land = lerpf(land, minf(land, channel) + 2500.0 * exp(-r2 / (1400.0 * 1400.0)), hw)
			var park := n5.get_noise_2d(X, Y) - 0.42 - 1.2 * exp(-r2 / (700.0 * 700.0))
			# Towns where the Earth is lit at night; the home city is dense throughout.
			var urb := maxf(hw, smoothstep(0.03, 0.35, _sample(_night, la, lo, x, y, 4)))
			land_a[j * N + i] = land; park_a[j * N + i] = park; urb_a[j * N + i] = urb
			img.set_pixel(i, j, Color(land / 1000.0, park, urb))
	var tint := Image.create(TN, TN, false, Image.FORMAT_RGB8)
	for j in TN:
		for i in TN:
			var x := (float(i) + 0.5) / TN * EXTENT - EXTENT * 0.5; var y := (float(j) + 0.5) / TN * EXTENT - EXTENT * 0.5
			tint.set_pixel(i, j, Color(_sample(_earth, la, lo, x, y, 0), _sample(_earth, la, lo, x, y, 1), _sample(_earth, la, lo, x, y, 2)).linear_to_srgb())
	return {"tint": tint, "lat": la, "lon": lo, "ox": ox_, "oy": oy_, "land": land_a, "park": park_a, "urban": urb_a, "img": img}

## Makes a built field current: the arrays for placement and the shared texture for the shaders
## (updated in place, so every material holding it sees the new field).
static func use(d: Dictionary) -> void:
	lat = d["lat"]; lon = d["lon"]; ox = d["ox"]; oy = d["oy"]
	grid_off = Vector2i(roundi(ox / BLOCK.x), roundi(oy / BLOCK.y))
	_land = d["land"]; _park = d["park"]; _urban = d["urban"]
	if _tex: _tex.update(d["img"]); _tint.update(d["tint"])
	else: _tex = ImageTexture.create_from_image(d["img"]); _tint = ImageTexture.create_from_image(d["tint"])
	generation += 1

## The block offset as the shaders take it (mod 4096 keeps 32-bit floats exact).
static func grid_off_mod() -> Vector2:
	return Vector2(posmod(grid_off.x, 4096), posmod(grid_off.y, 4096))

## The block offset modulo the country-road periods (an avenue every 4 blocks, a street every 9),
## so the painted roads and the cars on them (city_level.generate) use the same grid.
static func road_off() -> Vector2:
	return Vector2(posmod(grid_off.x, 4), posmod(grid_off.y, 9))

static func mask() -> ImageTexture:
	if _tex: return _tex
	load_images()
	use(build(lat, lon, ox, oy))
	return _tex

static func tint() -> ImageTexture: mask(); return _tint

static func _bil(a: PackedFloat32Array, p: Vector2) -> float:
	var u := clampf((p.x / EXTENT + 0.5) * N - 0.5, 0.0, N - 1.001)
	var v := clampf((p.y / EXTENT + 0.5) * N - 0.5, 0.0, N - 1.001)
	var i := int(u); var j := int(v); var fu := u - i; var fv := v - j
	return lerpf(lerpf(a[j * N + i], a[j * N + i + 1], fu), lerpf(a[(j + 1) * N + i], a[(j + 1) * N + i + 1], fu), fv)

static func land(p: Vector2) -> float: mask(); return _bil(_land, p)
static func park(p: Vector2) -> float: mask(); return _bil(_park, p)
static func urban(p: Vector2) -> float: mask(); return _bil(_urban, p)
## Local frame -> Earth frame for a focus at (lat, lon) degrees.
## Earth frame: x through lon 0, y north pole, -z through lon 90E. Local +X = south (the camera
## comes in from the south, so north is up on screen), +Y = up, +Z = west.
static func to_earth_basis(lat: float, lon: float) -> Basis:
	var la := deg_to_rad(lat); var lo_ := deg_to_rad(lon)
	var up := Vector3(cos(la) * cos(lo_), sin(la), -cos(la) * sin(lo_))
	var east := Vector3(-sin(lo_), 0.0, -cos(lo_))
	return Basis(east.cross(up), up, -east)

## Ground (east, south) -> local 3D (x south, y up, z west).
static func to_local(g: Vector2, h := 0.0) -> Vector3: return Vector3(g.y, h, -g.x)
## Ground point -> (lat, lon) round the current centre.
## Ground point of (la, lo) in the current field: the inverse of lat_lon.
static func ground_of(la: float, lo: float) -> Vector2:
	return Vector2(wrapf(lo - lon, -180.0, 180.0) * 111320.0 * cos(deg_to_rad(lat)), (lat - la) * 111320.0)

## Unit vector of (la, lo) in Earth coordinates (to_earth_basis maps the local frame into these).
static func earth_dir(la: float, lo: float) -> Vector3:
	var a := deg_to_rad(la); var b := deg_to_rad(lo)
	return Vector3(cos(a) * cos(b), sin(a), -cos(a) * sin(b))

## Great-circle distance in metres between two places (the globe's measure). Haversine in scalar
## doubles, so short distances keep their metres (acos of a dot product rounds them away).
static func arc_m(la1: float, lo1: float, la2: float, lo2: float) -> float:
	var p1 := deg_to_rad(la1); var p2 := deg_to_rad(la2)
	var dp := p2 - p1; var dl := deg_to_rad(wrapf(lo2 - lo1, -180.0, 180.0))
	var h := sin(dp * 0.5) * sin(dp * 0.5) + cos(p1) * cos(p2) * sin(dl * 0.5) * sin(dl * 0.5)
	return 2.0 * 6371000.0 * asin(sqrt(clampf(h, 0.0, 1.0)))

## ground_of for a place that may be far away. Within 150 km it is ground_of itself (the point the
## street measures from); past 600 km it is the same bearing at the great-circle distance from the
## field's centre, so distances on the ground agree with the globe's (the flat projection stretches
## with distance); in between it blends.
static func far_ground_of(la: float, lo: float) -> Vector2:
	var g := ground_of(la, lo)
	var flat := g.length()
	if flat < 150000.0: return g
	return g / flat * lerpf(flat, arc_m(lat, lon, la, lo), smoothstep(150000.0, 600000.0, flat))

static func lat_lon(g: Vector2) -> Vector2:
	return Vector2(lat - g.y / 111320.0, wrapf(lon + g.x / (111320.0 * cos(deg_to_rad(lat))), -180.0, 180.0))
