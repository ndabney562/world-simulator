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
static var _lakes: Dictionary       # the lake layer: land is inside the coast outlines and not in a lake
## The projection anchor (lat, lon, metres east, metres south of home) of the field a globe jump
## built. Re-centres keep it, so a coast point and a ground point keep their places in every field
## of one stay; only the next globe jump starts a new anchor.
static var proj := Vector4(LAT, LON, 0.0, 0.0)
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
	_coast = res.data["tiles"]; _coast_q = float(res.data["q"]); _lakes = res.data.get("lakes", {})
	for t in res.data["full"]: _full_land[Vector2i(int(t[0]), int(t[1]))] = true

static var _coast_q := 2048.0

## Fills one layer's outlines into a mask (1 inside) by even-odd scanlines through the cell centres,
## and files every shore segment (not the tile-square edges the clipping added) in `segs`, a bucket
## grid of SEG_B cells, for exact distances near the shore. an: the projection anchor; c: the field
## centre in metres east and south of the anchor's centre.
const SEG_B := 8
static func _fill(m: PackedByteArray, tiles: Dictionary, full: Dictionary, an: Vector4, c: Vector2, segs: Dictionary) -> void:
	var mx := 111320.0 * cos(deg_to_rad(an.x))
	var cell := EXTENT / N; var h := EXTENT * 0.5; var q := int(_coast_q)
	var rows: Array[PackedFloat32Array] = []; rows.resize(N)
	var lat_n := an.x - (c.y - h) / 111320.0; var lat_s := an.x - (c.y + h) / 111320.0
	var lo_w := an.y + (c.x - h) / mx; var lo_e := an.y + (c.x + h) / mx   # unwrapped
	for ty in range(floori(lat_s), floori(lat_n) + 1):
		for tx in range(floori(lo_w), floori(lo_e) + 1):
			var wx := wrapi(tx + 180, 0, 360) - 180   # the tile's real longitude
			var ox0 := (float(tx) - an.y) * mx - c.x   # its west edge, metres east of the field centre
			var oy0 := (an.x - float(ty)) * 111320.0 - c.y   # its south edge, metres south of the centre
			var rings: Array = []
			if full.has(Vector2i(ty, wx)): rings = [[0, 0, q, 0, q, q, 0, q]]
			else: rings = tiles.get("%d,%d" % [ty, wx], [])
			for r in rings:
				var n := (r as Array).size() / 2
				for k in n:
					var k0 := ((k + n - 1) % n) * 2; var k1 := k * 2
					var qax: int = r[k0]; var qay: int = r[k0 + 1]; var qbx: int = r[k1]; var qby: int = r[k1 + 1]
					var ax: float = ox0 + float(qax) / _coast_q * mx; var ay: float = oy0 - float(qay) / _coast_q * 111320.0
					var bx: float = ox0 + float(qbx) / _coast_q * mx; var by: float = oy0 - float(qby) / _coast_q * 111320.0
					var on_square := (qax == qbx and (qax == 0 or qax == q)) or (qay == qby and (qay == 0 or qay == q))
					if not on_square: _add_seg(segs, ax, ay, bx, by, h, cell)
					else:
						# A tile-edge segment is a clipping seam where the tile across it is covered too;
						# the intervals where coverage changes across the edge are real shore and are kept.
						for pc in _edge_pieces(tiles, full, ty, wx, qax, qay, qbx, qby, q):
							var p0: Vector2 = pc[0]; var p1: Vector2 = pc[1]
							_add_seg(segs, ox0 + p0.x / _coast_q * mx, oy0 - p0.y / _coast_q * 111320.0,
								ox0 + p1.x / _coast_q * mx, oy0 - p1.y / _coast_q * 111320.0, h, cell)
					if ay == by: continue
					# rows whose centre y is in [min, max): each vertex counted once
					var y0 := minf(ay, by); var y1 := maxf(ay, by)
					var j0 := maxi(0, ceili((y0 + h) / cell - 0.5)); var j1 := mini(N - 1, ceili((y1 + h) / cell - 0.5) - 1)
					for j in range(j0, j1 + 1):
						var yc := (j + 0.5) * cell - h
						rows[j].append(ax + (bx - ax) * (yc - ay) / (by - ay))
	for j in N:
		var cs := rows[j]
		if cs.is_empty(): continue
		cs.sort()
		for p in range(0, cs.size() - 1, 2):
			var i0 := maxi(0, ceili((cs[p] + h) / cell - 0.5)); var i1 := mini(N - 1, ceili((cs[p + 1] + h) / cell - 0.5) - 1)
			for i in range(i0, i1 + 1): m[j * N + i] = 1

## Files shore segment a-b (metres from the field centre) in every SEG_B bucket its box touches.
static func _add_seg(segs: Dictionary, ax: float, ay: float, bx: float, by: float, h: float, cell: float) -> void:
	var bi0 := floori((minf(ax, bx) + h) / (cell * SEG_B)); var bi1 := floori((maxf(ax, bx) + h) / (cell * SEG_B))
	var bj0 := floori((minf(ay, by) + h) / (cell * SEG_B)); var bj1 := floori((maxf(ay, by) + h) / (cell * SEG_B))
	if bi1 < -1 or bi0 > N / SEG_B or bj1 < -1 or bj0 > N / SEG_B: return
	for bj in range(maxi(bj0, -1), mini(bj1, N / SEG_B) + 1):
		for bi in range(maxi(bi0, -1), mini(bi1, N / SEG_B) + 1):
			var key := Vector2i(bi, bj)
			if not segs.has(key): segs[key] = PackedFloat32Array()
			var arr: PackedFloat32Array = segs[key]
			arr.append(ax); arr.append(ay); arr.append(bx); arr.append(by)
			segs[key] = arr

## The pieces of tile-edge segment (qa, qb) of tile (ty, wx) where coverage differs across the
## edge, as [start, end] in this tile's quantised coordinates. Coverage can only change at ring
## vertices on the shared line, of either tile, so the segment is split at those and each piece's
## midpoint tested on both sides (even-odd, as the mask is filled: overlapping clip edges cancel).
static func _edge_pieces(tiles: Dictionary, full: Dictionary, ty: int, wx: int, qax: int, qay: int, qbx: int, qby: int, q: int) -> Array:
	var vert := qax == qbx   # along a meridian (west or east edge): pieces run in y
	var a := float(qay if vert else qax); var b := float(qby if vert else qbx)
	var line := qax if vert else qay   # this tile's coordinate of the shared line
	var nty := ty; var nwx := wx
	if vert: nwx = wx - 1 if qax == 0 else wx + 1
	else: nty = ty - 1 if qay == 0 else ty + 1
	nwx = wrapi(nwx + 180, 0, 360) - 180
	var other := q - line   # the neighbour's coordinate of the same line
	var cuts := [a, b]
	for side in [[ty, wx, line], [nty, nwx, other]]:
		for r in tiles.get("%d,%d" % [side[0], side[1]], []):
			for k in range(0, (r as Array).size(), 2):
				var on: int = r[k] if vert else r[k + 1]
				var t := float(r[k + 1] if vert else r[k])
				if on == side[2] and t > minf(a, b) and t < maxf(a, b): cuts.append(t)
	cuts.sort()
	var inset := 0.25
	var out := []
	for c in cuts.size() - 1:
		var t0: float = cuts[c]; var t1: float = cuts[c + 1]
		if t1 - t0 <= 0.0: continue
		var tm := (t0 + t1) * 0.5
		var own_p := Vector2(line + (inset if line == 0 else -inset), tm) if vert else Vector2(tm, line + (inset if line == 0 else -inset))
		var nb_p := Vector2(other + (inset if other == 0 else -inset), tm) if vert else Vector2(tm, other + (inset if other == 0 else -inset))
		if _covered(tiles, full, ty, wx, own_p) == _covered(tiles, full, nty, nwx, nb_p): continue
		var p0 := Vector2(qax, t0) if vert else Vector2(t0, qay)
		var p1 := Vector2(qax, t1) if vert else Vector2(t1, qay)
		out.append([p0, p1])
	return out

## Whether tile (ty, wx) is covered at quantised point p: full, or inside its rings (even-odd).
static func _covered(tiles: Dictionary, full: Dictionary, ty: int, wx: int, p: Vector2) -> bool:
	if full.has(Vector2i(ty, wx)): return true
	var inside := false
	for r in tiles.get("%d,%d" % [ty, wx], []):
		var n := (r as Array).size() / 2
		for k in n:
			var k0 := ((k + n - 1) % n) * 2; var k1 := k * 2
			var ax := float(r[k0]); var ay := float(r[k0 + 1]); var bx := float(r[k1]); var by := float(r[k1 + 1])
			if (ay > p.y) != (by > p.y) and p.x < ax + (bx - ax) * (p.y - ay) / (by - ay): inside = not inside
	return inside

## Signed distance to the shore in metres (land positive) for the field centred ox_, oy_ metres
## from home: land inside the coast outlines and outside every lake. Cells beside the shore take
## their exact distance to the shore segments, so the shore sits where the outlines put it, not
## on the 195 m grid; a two-pass chamfer transform carries it inland and out to sea (capped at
## 30 km). Together with the fixed anchor the shore keeps its ground place when the field re-centres.
static func _coast_field(an: Vector4, ox_: float, oy_: float) -> PackedFloat32Array:
	var c := Vector2(ox_ - an.z, oy_ - an.w)
	var segs := {}
	var m := PackedByteArray(); m.resize(N * N)
	_fill(m, _coast, _full_land, an, c, segs)
	var lake := PackedByteArray(); lake.resize(N * N)
	_fill(lake, _lakes, {}, an, c, segs)
	for k in N * N: m[k] = m[k] & (1 - lake[k])
	var cell := EXTENT / N; var h := EXTENT * 0.5
	var d := PackedFloat32Array(); d.resize(N * N)
	const BIG := 1.0e9
	# The band of exact distances: cells beside the shore and up to BAND cells from them.
	const BAND := 2
	var band := PackedByteArray(); band.resize(N * N)
	for j in N:
		for i in N:
			var k := j * N + i; var v := m[k]
			if (i > 0 and m[k - 1] != v) or (i < N - 1 and m[k + 1] != v) or (j > 0 and m[k - N] != v) or (j < N - 1 and m[k + N] != v):
				for bj in range(maxi(0, j - BAND), mini(N, j + BAND + 1)):
					for bi in range(maxi(0, i - BAND), mini(N, i + BAND + 1)): band[bj * N + bi] = 1
	for j in N:
		for i in N:
			var k := j * N + i
			if band[k] == 0:
				d[k] = BIG; continue
			var px := (i + 0.5) * cell - h; var py := (j + 0.5) * cell - h
			var best := cell * (BAND + 1.5)   # the shore is at most this far from a band cell
			var bi := i / SEG_B; var bj := j / SEG_B
			for dj in range(-1, 2):
				for di in range(-1, 2):
					var arr: PackedFloat32Array = segs.get(Vector2i(bi + di, bj + dj), PackedFloat32Array())
					for s4 in range(0, arr.size(), 4):
						var ax := arr[s4]; var ay := arr[s4 + 1]; var ex := arr[s4 + 2] - ax; var ey := arr[s4 + 3] - ay
						var t := clampf(((px - ax) * ex + (py - ay) * ey) / maxf(ex * ex + ey * ey, 1e-6), 0.0, 1.0)
						best = minf(best, Vector2(px - ax - ex * t, py - ay - ey * t).length())
			d[k] = best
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

## Bilinear read of an equirectangular Earth image at ground point (gx, gy): metres east and south
## of the projection anchor an's centre, through the same anchored projection as lat_lon() and the
## shore, so the layers stay registered with the coast after a re-centre.
## what: 0..2 = linear red, green, blue; 3 = ocean share; 4 = night-light brightness.
static func _sample(img: Image, an: Vector4, gx: float, gy: float, what: int) -> float:
	var plat := an.x - gy / 111320.0
	var plon := wrapf(an.y + gx / (111320.0 * cos(deg_to_rad(an.x))), -180.0, 180.0)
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
## Pure, so it runs on a worker thread; `load_images` must have run first. an: the projection
## anchor to keep (a re-centre passes `proj`); left out, the field starts a new one at its centre.
static func build(la: float, lo: float, ox_: float, oy_: float, an := Vector4(INF, 0.0, 0.0, 0.0)) -> Dictionary:
	if is_inf(an.x): an = Vector4(la, lo, ox_, oy_)
	var n1 := _n(11, 1.0 / 5000.0, 3); var n2 := _n(12, 1.0 / 40000.0, 2)
	var n3 := _n(13, 1.0 / 30000.0, 3); var n5 := _n(15, 1.0 / 2600.0, 3)
	var land_a := PackedFloat32Array(); land_a.resize(N * N)
	var park_a := PackedFloat32Array(); park_a.resize(N * N)
	var urb_a := PackedFloat32Array(); urb_a.resize(N * N)
	var coast_d := _coast_field(an, ox_, oy_)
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
			var urb := maxf(hw, smoothstep(0.03, 0.35, _sample(_night, an, X - an.z, Y - an.w, 4)))
			land_a[j * N + i] = land; park_a[j * N + i] = park; urb_a[j * N + i] = urb
			img.set_pixel(i, j, Color(land / 1000.0, park, urb))
	var tint := Image.create(TN, TN, false, Image.FORMAT_RGB8)
	for j in TN:
		for i in TN:
			var gx := (float(i) + 0.5) / TN * EXTENT - EXTENT * 0.5 + ox_ - an.z; var gy := (float(j) + 0.5) / TN * EXTENT - EXTENT * 0.5 + oy_ - an.w
			tint.set_pixel(i, j, Color(_sample(_earth, an, gx, gy, 0), _sample(_earth, an, gx, gy, 1), _sample(_earth, an, gx, gy, 2)).linear_to_srgb())
	return {"tint": tint, "lat": la, "lon": lo, "ox": ox_, "oy": oy_, "land": land_a, "park": park_a, "urban": urb_a, "img": img, "proj": an}

## Makes a built field current: the arrays for placement and the shared texture for the shaders
## (updated in place, so every material holding it sees the new field).
static func use(d: Dictionary) -> void:
	lat = d["lat"]; lon = d["lon"]; ox = d["ox"]; oy = d["oy"]
	proj = d.get("proj", Vector4(lat, lon, ox, oy))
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
## Whether ground point g is the modelled block itself (Bay Ridge, 72nd St): the hand-built
## street shows its own row houses and shops only there.
static func at_home(g: Vector2) -> bool:
	var ll := lat_lon(g)
	return Places.km(ll.x, ll.y, LAT, LON) < 0.03   # blocks are 84 m apart north-south
## Ground point -> (lat, lon) round the current centre.
## Ground point of (la, lo) in the current field: the inverse of lat_lon.
static func ground_of(la: float, lo: float) -> Vector2:
	return Vector2(wrapf(lo - proj.y, -180.0, 180.0) * 111320.0 * cos(deg_to_rad(proj.x)) - (ox - proj.z), (proj.x - la) * 111320.0 - (oy - proj.w))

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
	return Vector2(proj.x - (g.y + oy - proj.w) / 111320.0, wrapf(proj.y + (g.x + ox - proj.z) / (111320.0 * cos(deg_to_rad(proj.x))), -180.0, 180.0))
