class_name Terrain
## One land / park field shared by the shaders (as a texture) and by building
## placement (as arrays), so geometry and ground paint always agree.
## Ground space: x metres east, y metres south of the focus.
const EXTENT := 100000.0
const N := 512
const ORIGIN := Vector2(24.3, 5.99)  # a road crossing; the street model's road lies on y = 5.99, its east end at x = 19.8
static var _tex: ImageTexture
static var _land := PackedFloat32Array()
static var _park := PackedFloat32Array()

static func _n(seed_: int, freq: float, oct: int) -> FastNoiseLite:
	var n := FastNoiseLite.new(); n.seed = seed_; n.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	n.frequency = freq; n.fractal_octaves = oct
	return n

const LAT := 40.633
const LON := -74.030

## Sea (1) or land (0) from the Earth texture at a ground point, so the local coast agrees
## with the planet seen from orbit.
static func _tex_ocean(img: Image, x: float, y: float) -> float:
	var lat := LAT - y / 111320.0
	var lon := LON + x / (111320.0 * cos(deg_to_rad(LAT)))
	var u := (lon / 360.0 + 0.5) * img.get_width() - 0.5
	var v := (0.5 - lat / 180.0) * img.get_height() - 0.5
	var i := int(floor(u)); var j := int(floor(v)); var fu := u - i; var fv := v - j
	var o := 0.0
	for dj in 2:
		for di in 2:
			var c := img.get_pixel(i + di, j + dj).srgb_to_linear()
			var w := (fu if di == 1 else 1.0 - fu) * (fv if dj == 1 else 1.0 - fv)
			o += w * smoothstep(0.0, 0.12, c.b - maxf(c.r, c.g) * 0.92)
	return o

static func mask() -> ImageTexture:
	if _tex: return _tex
	var earth: Image = load("res://assets/earth/earth-day.jpg").get_image()
	if earth.is_compressed(): earth.decompress()
	var n1 := _n(11, 1.0 / 5000.0, 3); var n2 := _n(12, 1.0 / 40000.0, 2)
	var n3 := _n(13, 1.0 / 30000.0, 3); var n5 := _n(15, 1.0 / 2600.0, 3)
	_land.resize(N * N); _park.resize(N * N)
	var img := Image.create(N, N, false, Image.FORMAT_RGF)
	for j in N:
		var y := (float(j) + 0.5) / N * EXTENT - EXTENT * 0.5
		var coast := -620.0 + 450.0 * n1.get_noise_1d(y) + 3800.0 * n2.get_noise_1d(y) - 0.000012 * y * y
		for i in N:
			var x := (float(i) + 0.5) / N * EXTENT - EXTENT * 0.5
			var r2 := x * x + y * y
			var inlet := 9000.0 * (n3.get_noise_2d(x, y) + 0.58)  # rare inland water
			# The Narrows: a 3-5 km channel west of the focus, open to the lower bay in the south.
			var west := coast - 3800.0 + 900.0 * n1.get_noise_1d(y + 9000.0)
			var channel := maxf(x - coast, west - x) if y > -16000.0 else 1.0e5
			var sea := 18000.0 * (0.5 - _tex_ocean(earth, x, y)) + 1500.0 * n3.get_noise_2d(x * 2.0, y * 2.0)
			var land := minf(minf(channel, inlet), sea) + 2500.0 * exp(-r2 / (1400.0 * 1400.0))
			var park := n5.get_noise_2d(x, y) - 0.42 - 1.2 * exp(-r2 / (700.0 * 700.0))
			_land[j * N + i] = land; _park[j * N + i] = park
			img.set_pixel(i, j, Color(land / 1000.0, park, 0.0))
	_tex = ImageTexture.create_from_image(img)
	return _tex

static func _bil(a: PackedFloat32Array, p: Vector2) -> float:
	var u := clampf((p.x / EXTENT + 0.5) * N - 0.5, 0.0, N - 1.001)
	var v := clampf((p.y / EXTENT + 0.5) * N - 0.5, 0.0, N - 1.001)
	var i := int(u); var j := int(v); var fu := u - i; var fv := v - j
	return lerpf(lerpf(a[j * N + i], a[j * N + i + 1], fu), lerpf(a[(j + 1) * N + i], a[(j + 1) * N + i + 1], fu), fv)

static func land(p: Vector2) -> float: mask(); return _bil(_land, p)
static func park(p: Vector2) -> float: mask(); return _bil(_park, p)
## Ground (east, south) -> local 3D (x south, y up, z west).
static func to_local(g: Vector2, h := 0.0) -> Vector3: return Vector3(g.y, h, -g.x)
