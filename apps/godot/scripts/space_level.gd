extends ZoomLevel
## Everything above Earth, from the Moon to the cosmic web (L 8 to 26).
## Positions are worked out in metres each frame round a centre that moves as you zoom out: Earth,
## then the Sun (from L 10.6), then the middle of the Milky Way (from L 20.3). Each part is placed
## and scaled for the current view, so one float range covers 18 powers of ten.
## Real data: planet places for the date shown (mean longitudes from J2000 elements, circular
## orbits), the nearest and brightest stars at their catalogue directions and distances, the
## Milky Way's orientation and the Sun's place in it, Andromeda and the Magellanic Clouds. The
## Milky Way's arms, the star field beyond the named stars and the cosmic web are generated.

const AU := 1.496e11
const LY := 9.4607e15
const KLY := 9.4607e18
const MLY := 9.4607e21
const EARTH_R := 6.371e6
const MOON_D := 3.844e8
const SUN_R := 6.957e8
const EPS := deg_to_rad(23.44)          # Earth's axial tilt: equator against ecliptic
const DAYS_J2000 := 9850.5              # 2026-12-21 (the winter solstice), days from J2000
const GC_DIST := 26.0                    # kly from the Sun to the Milky Way's centre

## [name, orbit radius AU, radius m, mean longitude at J2000 deg, deg per day, colour, alt colour, kind]
const PLANETS := [
	["Mercury", 0.387, 2.44e6, 252.25, 4.09233, Color(0.62, 0.58, 0.54), Color(0.45, 0.42, 0.4), 0.0],
	["Venus", 0.723, 6.052e6, 181.98, 1.60213, Color(0.92, 0.84, 0.62), Color(0.85, 0.72, 0.5), 3.0],
	["Earth", 1.0, 6.371e6, 100.46, 0.985609, Color(0.12, 0.25, 0.6), Color(0.3, 0.45, 0.2), 2.0],
	["Mars", 1.524, 3.39e6, 355.45, 0.524033, Color(0.78, 0.4, 0.22), Color(0.55, 0.28, 0.16), 0.0],
	["Jupiter", 5.203, 6.99e7, 34.40, 0.083091, Color(0.86, 0.76, 0.62), Color(0.65, 0.45, 0.3), 1.0],
	["Saturn", 9.537, 5.82e7, 49.94, 0.033460, Color(0.9, 0.82, 0.6), Color(0.78, 0.68, 0.48), 1.0],
	["Uranus", 19.19, 2.54e7, 313.23, 0.011732, Color(0.62, 0.86, 0.9), Color(0.55, 0.8, 0.86), 3.0],
	["Neptune", 30.07, 2.46e7, 304.88, 0.005981, Color(0.3, 0.45, 0.95), Color(0.25, 0.35, 0.8), 3.0],
]

## [name, RA hours, Dec deg, distance ly, colour, size px, labelled]
const STARS := [
	["Proxima Centauri", 14.495, -62.68, 4.24, Color(1.0, 0.55, 0.4), 2.2, false],
	["Alpha Centauri", 14.66, -60.83, 4.37, Color(1.0, 0.95, 0.82), 4.5, true],
	["Barnard's Star", 17.963, 4.69, 5.96, Color(1.0, 0.55, 0.4), 2.2, true],
	["Wolf 359", 10.94, 7.01, 7.86, Color(1.0, 0.5, 0.38), 2.0, false],
	["Lalande 21185", 11.055, 35.97, 8.31, Color(1.0, 0.58, 0.42), 2.2, false],
	["Sirius", 6.752, -16.72, 8.6, Color(0.82, 0.88, 1.0), 6.0, true],
	["Luyten 726-8", 1.65, -17.95, 8.73, Color(1.0, 0.5, 0.38), 2.0, false],
	["Ross 154", 18.83, -23.84, 9.69, Color(1.0, 0.55, 0.4), 2.0, false],
	["Ross 248", 23.70, 44.18, 10.3, Color(1.0, 0.52, 0.4), 2.0, false],
	["Epsilon Eridani", 3.549, -9.46, 10.5, Color(1.0, 0.78, 0.58), 3.0, true],
	["Lacaille 9352", 23.10, -35.85, 10.7, Color(1.0, 0.6, 0.45), 2.2, false],
	["Ross 128", 11.795, 0.80, 11.0, Color(1.0, 0.55, 0.4), 2.0, false],
	["61 Cygni", 21.115, 38.75, 11.4, Color(1.0, 0.75, 0.55), 2.8, false],
	["Procyon", 7.655, 5.22, 11.46, Color(1.0, 0.97, 0.9), 5.0, true],
	["Struve 2398", 18.71, 59.63, 11.5, Color(1.0, 0.55, 0.4), 2.0, false],
	["Groombridge 34", 0.30, 44.02, 11.6, Color(1.0, 0.55, 0.4), 2.0, false],
	["Epsilon Indi", 22.055, -56.79, 11.87, Color(1.0, 0.76, 0.56), 2.8, false],
	["Tau Ceti", 1.734, -15.94, 11.9, Color(1.0, 0.92, 0.78), 3.2, true],
	["GJ 1061", 3.60, -44.51, 12.0, Color(1.0, 0.5, 0.38), 2.0, false],
	["Altair", 19.846, 8.87, 16.7, Color(0.92, 0.94, 1.0), 5.0, true],
	["Vega", 18.616, 38.78, 25.0, Color(0.8, 0.86, 1.0), 6.0, true],
	["Fomalhaut", 22.961, -29.62, 25.1, Color(0.88, 0.92, 1.0), 5.0, false],
	["Pollux", 7.755, 28.03, 33.8, Color(1.0, 0.82, 0.6), 5.0, false],
	["Arcturus", 14.261, 19.18, 36.7, Color(1.0, 0.78, 0.5), 6.5, true],
	["Capella", 5.278, 46.0, 42.9, Color(1.0, 0.92, 0.72), 6.5, false],
	["Aldebaran", 4.599, 16.51, 65.3, Color(1.0, 0.68, 0.42), 6.5, true],
	["Regulus", 10.14, 11.97, 79.3, Color(0.82, 0.88, 1.0), 5.5, false],
	["Polaris", 2.53, 89.26, 433.0, Color(1.0, 0.95, 0.82), 6.5, true],
	["Canopus", 6.4, -52.7, 310.0, Color(1.0, 0.98, 0.92), 8.0, true],
	["Betelgeuse", 5.919, 7.41, 548.0, Color(1.0, 0.55, 0.32), 9.0, true],
	["Antares", 16.49, -26.43, 550.0, Color(1.0, 0.5, 0.3), 8.5, false],
	["Rigel", 5.242, -8.2, 860.0, Color(0.75, 0.82, 1.0), 9.0, true],
	["Deneb", 20.69, 45.28, 2600.0, Color(0.88, 0.92, 1.0), 9.0, false],
]

var t := 0.0
var d_off := 0.0          # simulated days added to the date while zoomed out (planets move)
var content: Node3D       # everything, turned so the ecliptic and then the galaxy lie flat
var ecl_basis := Basis()  # ecliptic coordinates to the scene frame (sunlight comes from rig.SUN)
var gal_basis := Basis()  # galaxy local (X: centre to Sun, Y: north galactic pole) to the scene frame
var q_ecl := Quaternion() # turns the ecliptic north up
var q_gal := Quaternion() # turns the galactic north up
var spin_sign := 1.0

var moon: MeshInstance3D; var moon_mat: ShaderMaterial
var moon_orbit: MeshInstance3D
var sun_body: MeshInstance3D; var sun_mat: ShaderMaterial
var sun_glow: MeshInstance3D; var glow_mat: ShaderMaterial
var planet_nodes: Array[MeshInstance3D] = []
var planet_mats: Array[ShaderMaterial] = []
var orbits: Array[MeshInstance3D] = []
var line_mat: ShaderMaterial
var ring: MeshInstance3D; var ring_mat: ShaderMaterial
var belts: MeshInstance3D; var belt_mat: ShaderMaterial
var oort: MeshInstance3D; var oort_mat: ShaderMaterial
var stars: MeshInstance3D; var star_mat: ShaderMaterial
var field: MeshInstance3D; var field_mat: ShaderMaterial
var galaxy: MeshInstance3D; var gal_mat: ShaderMaterial
var disc: MeshInstance3D; var disc_mat: ShaderMaterial   # the glow between the stars
var local_grp: MeshInstance3D; var lg_mat: ShaderMaterial
var web: MeshInstance3D; var web_mat: ShaderMaterial
var web_out: MeshInstance3D; var web_out_mat: ShaderMaterial
var _web_task := -1; var _web_result := {}
var lg_yaw := 0.0         # camera yaw kept from when the view passed into the Local Group
var labels: Array = []     # [Label3D, kind, index]
var andromeda_ly := Vector3.ZERO
var lmc_ly := Vector3.ZERO
var smc_ly := Vector3.ZERO
var virgo_mly := Vector3.ZERO
var star_ly: PackedVector3Array = []

func _ready() -> void:
	unit_m = 1.0; lo = 8.0; hi = 99.0; fade = 0.3; frame = ""
	_frames()
	content = Node3D.new(); add_child(content)
	line_mat = _mat("res://shaders/space_line.gdshader")
	_build_solar()
	_build_stars()
	_build_galaxy()

func _mat(path: String) -> ShaderMaterial:
	var m := ShaderMaterial.new(); m.shader = load(path); return m

## Unit vector for right ascension (hours) and declination (degrees), in ecliptic coordinates.
static func eq_to_ecl(ra_h: float, dec_d: float) -> Vector3:
	var a := deg_to_rad(ra_h * 15.0); var d := deg_to_rad(dec_d)
	var e := Vector3(cos(d) * cos(a), cos(d) * sin(a), sin(d))
	return Vector3(e.x, e.y * cos(EPS) + e.z * sin(EPS), -e.y * sin(EPS) + e.z * cos(EPS))

## A planet's place round the Sun in ecliptic coordinates (AU) on day d from J2000.
static func helio(i: int, d: float) -> Vector3:
	var p: Array = PLANETS[i]
	var lon := deg_to_rad(fposmod(p[3] + p[4] * d, 360.0))
	return Vector3(cos(lon), sin(lon), 0.0) * p[1]

func _frames() -> void:
	# The ecliptic: the Sun on the date shown sits along rig.SUN (the light the globe is lit by), and
	# ecliptic north is the direction nearest local up at right angles to it.
	var s_ecl := -helio(2, DAYS_J2000).normalized()
	var sn: Vector3 = (rig.SUN as Vector3).normalized()
	var n := (Vector3.UP - sn * Vector3.UP.dot(sn)).normalized()
	var from := Basis(s_ecl, Vector3(0, 0, 1).cross(s_ecl), Vector3(0, 0, 1))
	var to := Basis(sn, n.cross(sn), n)
	ecl_basis = to * from.inverse()
	# The galaxy: the centre toward Sagittarius, north galactic pole in Coma Berenices.
	var gc := ecl_basis * eq_to_ecl(17.761, -28.936)
	var ngp := ecl_basis * eq_to_ecl(12.857, 27.128)
	ngp = (ngp - gc * ngp.dot(gc)).normalized()
	var x := -gc
	gal_basis = Basis(x, ngp, x.cross(ngp))
	# The Sun moves toward Cygnus as the galaxy turns.
	var cyg := gal_basis.inverse() * (ecl_basis * eq_to_ecl(21.2, 48.3))
	spin_sign = 1.0 if cyg.z > 0.0 else -1.0
	q_ecl = Quaternion(n, Vector3.UP)
	q_gal = Quaternion(ngp, Vector3.UP)

# ---------- building ----------

func _sphere(r: float, segs: int) -> SphereMesh:
	var s := SphereMesh.new(); s.radius = r; s.height = 2.0 * r; s.radial_segments = segs; s.rings = segs / 2
	return s

func _circle(n: int) -> ArrayMesh:
	var v := PackedVector3Array()
	for i in n + 1:
		var a := TAU * i / n
		v.append(Vector3(cos(a), sin(a), 0.0))
	var arr := []; arr.resize(Mesh.ARRAY_MAX); arr[Mesh.ARRAY_VERTEX] = v
	var m := ArrayMesh.new(); m.add_surface_from_arrays(Mesh.PRIMITIVE_LINE_STRIP, arr)
	return m

func _points(pos: PackedVector3Array, col: PackedColorArray, uv: PackedVector2Array) -> ArrayMesh:
	var arr := []; arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = pos; arr[Mesh.ARRAY_COLOR] = col; arr[Mesh.ARRAY_TEX_UV] = uv
	var m := ArrayMesh.new(); m.add_surface_from_arrays(Mesh.PRIMITIVE_POINTS, arr)
	return m

func _mi(mesh: Mesh, mat: Material) -> MeshInstance3D:
	var mi := MeshInstance3D.new(); mi.mesh = mesh; mi.material_override = mat
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mi.extra_cull_margin = 16000.0
	content.add_child(mi)
	return mi

func _label(text: String, kind: String, i: int, col := Color(1, 1, 1)) -> void:
	var l := Label3D.new(); l.text = text
	l.billboard = BaseMaterial3D.BILLBOARD_ENABLED; l.fixed_size = true; l.no_depth_test = true
	l.pixel_size = 0.0011; l.font_size = 19; l.outline_size = 7
	l.modulate = col; l.outline_modulate = Color(0, 0, 0, 0.8)
	l.offset = Vector2(0, 18); l.render_priority = 10; l.outline_render_priority = 9
	content.add_child(l)
	labels.append([l, kind, i])

func _build_solar() -> void:
	moon_mat = _mat("res://shaders/space_body.gdshader")
	moon_mat.set_shader_parameter("base", Color(0.62, 0.61, 0.58)); moon_mat.set_shader_parameter("alt", Color(0.33, 0.33, 0.34))
	moon = _mi(_sphere(1.0, 48), moon_mat)
	moon_orbit = _mi(_circle(160), line_mat)
	_label("Moon", "moon", 0)
	sun_mat = _mat("res://shaders/space_sun.gdshader")
	sun_body = _mi(_sphere(1.0, 48), sun_mat)
	glow_mat = _mat("res://shaders/space_glow.gdshader")
	var q := QuadMesh.new(); q.size = Vector2(2, 2)
	sun_glow = _mi(q, glow_mat)
	_label("Sun", "sun", 0, Color(1.0, 0.9, 0.6))
	for i in PLANETS.size():
		var p: Array = PLANETS[i]
		var m := _mat("res://shaders/space_body.gdshader")
		m.set_shader_parameter("base", p[5]); m.set_shader_parameter("alt", p[6]); m.set_shader_parameter("kind", p[7])
		planet_mats.append(m)
		planet_nodes.append(_mi(_sphere(1.0, 32), m))
		orbits.append(_mi(_circle(256), line_mat))
		_label(p[0], "planet", i, Color(0.8, 0.88, 1.0))
	# Saturn's rings: a flat annulus of points.
	var rng := RandomNumberGenerator.new(); rng.seed = 11
	var pos := PackedVector3Array(); var col := PackedColorArray(); var uv := PackedVector2Array()
	for k in 2500:
		var r := rng.randf_range(1.24, 2.27)
		if r > 1.95 and r < 2.03: continue   # the Cassini division
		var a := rng.randf() * TAU
		pos.append(Vector3(cos(a) * r, 0.0, sin(a) * r)); col.append(Color(0.9, 0.84, 0.7, 0.5)); uv.append(Vector2(1.5, rng.randf()))
	ring_mat = _mat("res://shaders/space_points.gdshader")
	ring = _mi(_points(pos, col, uv), ring_mat)
	# The asteroid belt (2.1 to 3.3 AU) and the Kuiper belt (30 to 50 AU), in AU, ecliptic coordinates.
	pos = PackedVector3Array(); col = PackedColorArray(); uv = PackedVector2Array()
	for k in 4000:
		var r := rng.randf_range(2.1, 3.3); var a := rng.randf() * TAU
		pos.append(Vector3(cos(a) * r, sin(a) * r, rng.randfn(0.0, 0.08))); col.append(Color(0.75, 0.68, 0.6, 0.55)); uv.append(Vector2(1.6, rng.randf()))
	for k in 5000:
		var r := rng.randf_range(30.0, 50.0); var a := rng.randf() * TAU
		pos.append(Vector3(cos(a) * r, sin(a) * r, rng.randfn(0.0, 3.5))); col.append(Color(0.62, 0.72, 0.9, 0.5)); uv.append(Vector2(1.6, rng.randf()))
	belt_mat = _mat("res://shaders/space_points.gdshader")
	belts = _mi(_points(pos, col, uv), belt_mat)
	# The Oort cloud: icy bodies from 2,000 to 100,000 AU, thickest within 20,000 AU.
	pos = PackedVector3Array(); col = PackedColorArray(); uv = PackedVector2Array()
	for k in 9000:
		var r := pow(10.0, rng.randf_range(3.3, 5.0))
		var d := Vector3(rng.randfn(), rng.randfn(), rng.randfn()).normalized()
		if r < 20000.0: d.z *= 0.45   # the inner cloud is flattened toward the ecliptic
		pos.append(d.normalized() * r); col.append(Color(0.6, 0.75, 1.0, 0.35)); uv.append(Vector2(1.5, rng.randf()))
	oort_mat = _mat("res://shaders/space_points.gdshader")
	oort = _mi(_points(pos, col, uv), oort_mat)

func _build_stars() -> void:
	# Named stars, ly round the Sun, ecliptic coordinates.
	var pos := PackedVector3Array(); var col := PackedColorArray(); var uv := PackedVector2Array()
	for i in STARS.size():
		var s: Array = STARS[i]
		var p := eq_to_ecl(s[1], s[2]) * float(s[3])
		star_ly.append(p)
		pos.append(p); col.append(Color(s[4].r, s[4].g, s[4].b, 1.0)); uv.append(Vector2(s[5], randf()))
	var order := range(STARS.size())
	order.sort_custom(func(a, b): return STARS[a][5] > STARS[b][5])
	for i in order:
		if STARS[i][6]: _label(STARS[i][0], "star", i, Color(1.0, 0.95, 0.85))
	star_mat = _mat("res://shaders/space_points.gdshader")
	stars = _mi(_points(pos, col, uv), star_mat)
	# The field of fainter stars out to 1,500 ly: generated, thinning away from the galactic plane.
	var rng := RandomNumberGenerator.new(); rng.seed = 23
	var gal_in_ecl := ecl_basis.inverse() * gal_basis   # galaxy local to ecliptic
	pos = PackedVector3Array(); col = PackedColorArray(); uv = PackedVector2Array()
	for k in 14000:
		var r := 1500.0 * pow(rng.randf(), 0.6)
		var d := Vector3(rng.randfn(), rng.randfn() * 0.35, rng.randfn()).normalized()
		if r < 12.0: continue   # the named stars fill the nearest space
		var u := rng.randf()
		var c := Color(1.0, 0.55, 0.4) if u < 0.6 else (Color(1.0, 0.78, 0.56) if u < 0.82 else (Color(1.0, 0.95, 0.85) if u < 0.94 else Color(0.78, 0.85, 1.0)))
		c.a = rng.randf_range(0.35, 0.9) * pow(1.0 - r / 1500.0, 1.3)   # no edge: it thins into the disc
		pos.append(gal_in_ecl * (d * r)); col.append(c); uv.append(Vector2(rng.randf_range(1.2, 2.4), rng.randf()))
	field_mat = _mat("res://shaders/space_points.gdshader")
	field = _mi(_points(pos, col, uv), field_mat)

func _build_galaxy() -> void:
	# The Milky Way in kly, galaxy local frame: X from the centre toward the Sun (the Sun at x = 26),
	# Y the north galactic pole. Four trailing logarithmic arms (12 degree pitch), a central bar
	# (27 degrees from the Sun line), an old disc, star-forming knots on the arms.
	var rng := RandomNumberGenerator.new(); rng.seed = 31
	var pos := PackedVector3Array(); var col := PackedColorArray(); var uv := PackedVector2Array()
	var k_pitch := tan(deg_to_rad(12.0))
	var phase := -log(GC_DIST / 4.0) / k_pitch + 0.35   # an arm passes just beside the Sun (the Orion spur)
	for k in 9000:   # bar and bulge
		var v := Vector3(rng.randfn() * 4.2, rng.randfn() * 1.1, rng.randfn() * 1.4)
		v = v.rotated(Vector3.UP, deg_to_rad(27.0))
		pos.append(v); col.append(Color(1.0, 0.8, 0.55, 0.55)); uv.append(Vector2(2.2, rng.randf()))
	for k in 22000:  # old disc
		var r := -10.0 * log(1.0 - rng.randf() * 0.99) + 2.0
		if r > 55.0: continue
		var a := rng.randf() * TAU
		pos.append(Vector3(cos(a) * r, rng.randfn() * 0.35, sin(a) * r)); col.append(Color(1.0, 0.88, 0.72, 0.20)); uv.append(Vector2(1.8, rng.randf()))
	for k in 34000:  # arms
		var arm := rng.randi() % 4 if rng.randf() < 0.45 else 2 * (rng.randi() % 2)   # two arms carry most of it (galaxy_disc.gdshader)
		var r := rng.randf_range(4.0, 50.0)
		var a := phase - spin_sign * log(r / 4.0) / k_pitch + arm * PI / 2.0
		a += rng.randfn() * 0.06
		var off := Vector3(rng.randfn(), rng.randfn() * 0.12, rng.randfn()) * (0.6 + r * 0.02)
		var knot := rng.randf() < 0.05
		var c := Color(1.0, 0.45, 0.6, 0.9) if knot else Color(0.7, 0.8, 1.0, 0.30)
		pos.append(Vector3(cos(a) * r, 0.0, sin(a) * r * spin_sign) + off); col.append(c); uv.append(Vector2(2.6 if knot else 2.0, rng.randf()))
	gal_mat = _mat("res://shaders/space_points.gdshader")
	galaxy = _mi(_points(pos, col, uv), gal_mat)
	var plane := PlaneMesh.new(); plane.size = Vector2(124, 124)
	disc_mat = _mat("res://shaders/galaxy_disc.gdshader"); disc = _mi(plane, disc_mat)
	disc_mat.set_shader_parameter("phase", phase); disc_mat.set_shader_parameter("pitch", k_pitch); disc_mat.set_shader_parameter("way", spin_sign)
	_label("Milky Way", "galaxy", 0, Color(0.9, 0.92, 1.0))
	_label("Sun", "sun_far", 0, Color(1.0, 0.85, 0.4))
	# The Local Group, in kly round the Milky Way's centre: Andromeda (2.5 Mly), the Triangulum
	# galaxy (2.7 Mly), the Large and Small Magellanic Clouds (160 and 200 kly) at their directions.
	var to_local := gal_basis.inverse() * ecl_basis
	var sun_g := Vector3(GC_DIST, 0, 0)
	andromeda_ly = to_local * (eq_to_ecl(0.712, 41.27) * 2500.0) + sun_g
	var m33 := to_local * (eq_to_ecl(1.564, 30.66) * 2730.0) + sun_g
	lmc_ly = to_local * (eq_to_ecl(5.39, -69.76) * 160.0) + sun_g
	smc_ly = to_local * (eq_to_ecl(0.877, -72.83) * 200.0) + sun_g
	pos = PackedVector3Array(); col = PackedColorArray(); uv = PackedVector2Array()
	var a_n := (to_local * eq_to_ecl(0.712 + 2.0, 41.27 + 30.0)).cross(Vector3(0.3, 1, 0.2)).normalized()
	var a_b := Basis(a_n.cross(Vector3.UP).normalized(), a_n, a_n.cross(a_n.cross(Vector3.UP)).normalized())
	for k in 9000:   # Andromeda: a disc twice the Milky Way's width, tipped toward us
		var r := -16.0 * log(1.0 - rng.randf() * 0.98)
		var a := rng.randf() * TAU
		var v := a_b * Vector3(cos(a) * r, rng.randfn() * 0.6, sin(a) * r)
		pos.append(andromeda_ly + v); col.append(Color(1.0, 0.9, 0.78, 0.5) if r < 12.0 else Color(0.75, 0.82, 1.0, 0.4)); uv.append(Vector2(2.0, rng.randf()))
	for k in 2500:
		var v := Vector3(rng.randfn() * 9.0, rng.randfn() * 2.0, rng.randfn() * 6.0)
		pos.append(m33 + v); col.append(Color(0.75, 0.85, 1.0, 0.45)); uv.append(Vector2(1.8, rng.randf()))
	for k in 3000:
		var big := k < 2000
		var v := Vector3(rng.randfn() * (5.0 if big else 3.0), rng.randfn() * 1.5, rng.randfn() * (3.0 if big else 2.0))
		pos.append((lmc_ly if big else smc_ly) + v); col.append(Color(0.85, 0.88, 1.0, 0.5)); uv.append(Vector2(1.8, rng.randf()))
	for k in 60:     # dwarf galaxies scattered through the group
		var v := Vector3(rng.randfn(), rng.randfn(), rng.randfn()) * 900.0
		for j in 30:
			pos.append(v + Vector3(rng.randfn(), rng.randfn(), rng.randfn()) * 2.5); col.append(Color(1.0, 0.9, 0.8, 0.35)); uv.append(Vector2(1.5, rng.randf()))
	lg_mat = _mat("res://shaders/space_points.gdshader")
	local_grp = _mi(_points(pos, col, uv), lg_mat)
	_label("Andromeda", "andromeda", 0, Color(0.9, 0.92, 1.0))
	_label("Magellanic Clouds", "lmc", 0, Color(0.9, 0.92, 1.0))

## The cosmic web's points, worked out on a worker thread (web_data) and turned into meshes on the
## main thread (_finish_web), so the first zoom past L 21 never stalls.
static func web_data(gal_b: Basis, ecl_b: Basis) -> Dictionary:
	# The cosmic web, in Mly round the Milky Way: cluster knots joined to their nearest neighbours by
	# filaments of galaxies, with empty voids between. Generated (seeded); the Virgo Cluster sits at
	# its real direction and distance (54 Mly), with the Milky Way on a filament leading to it.
	var rng := RandomNumberGenerator.new(); rng.seed = 47
	var to_local := gal_b.inverse() * ecl_b
	var virgo: Vector3 = to_local * (eq_to_ecl(12.45, 12.72) * 54.0)
	var nodes: Array[Vector3] = [Vector3.ZERO, virgo]
	var mass: Array[float] = [0.3, 3.0]
	while nodes.size() < 320:
		var p := Vector3(rng.randfn(), rng.randfn(), rng.randfn()).normalized() * 1400.0 * pow(rng.randf(), 1.0 / 3.0)
		var ok := true
		for q in nodes:
			if q.distance_to(p) < 70.0: ok = false; break
		if ok: nodes.append(p); mass.append(pow(rng.randf(), 3.0) * 3.0 + 0.2)
	var segs := {}
	for i in nodes.size():
		var near := []
		for j in nodes.size():
			if j != i: near.append([nodes[i].distance_to(nodes[j]), j])
		near.sort_custom(func(a, b): return a[0] < b[0])
		for k in 3:
			var j: int = near[k][1]
			segs[Vector2i(mini(i, j), maxi(i, j))] = true
	var pos := PackedVector3Array(); var col := PackedColorArray(); var uv := PackedVector2Array()
	for s in segs:
		var a: Vector3 = nodes[s.x]; var b: Vector3 = nodes[s.y]
		var n := int(a.distance_to(b) / 3.0)
		for k in n:
			var u := rng.randf()
			var p := a.lerp(b, u) + Vector3(rng.randfn(), rng.randfn(), rng.randfn()) * 5.0
			pos.append(p); col.append(_gal_col(rng, 0.45)); uv.append(Vector2(1.6, rng.randf()))
	for i in nodes.size():
		for k in int(40.0 * mass[i]):
			var p := nodes[i] + Vector3(rng.randfn(), rng.randfn(), rng.randfn()) * (4.0 + 3.0 * mass[i])
			pos.append(p); col.append(_gal_col(rng, 0.6)); uv.append(Vector2(2.0, rng.randf()))
	var inner := [pos, col, uv]
	pos = PackedVector3Array(); col = PackedColorArray(); uv = PackedVector2Array()
	# Beyond 1.4 billion ly the same web continues to the edge of the view at the top of the zoom:
	# knots on a jittered 800 Mly grid, each tied to a few of its grid neighbours.
	var cell := 800.0; var reach := 6400.0
	var grid := {}
	var nmax := int(reach / cell)
	for x in range(-nmax, nmax + 1):
		for y in range(-nmax, nmax + 1):
			for z in range(-nmax, nmax + 1):
				var p := Vector3(x, y, z) * cell + Vector3(rng.randfn(), rng.randfn(), rng.randfn()) * cell * 0.25
				if p.length() > reach or p.length() < 1400.0: continue
				grid[Vector3i(x, y, z)] = p
	var steps := [Vector3i(1, 0, 0), Vector3i(0, 1, 0), Vector3i(0, 0, 1), Vector3i(1, 1, 0), Vector3i(0, 1, 1), Vector3i(1, 0, 1)]
	for g in grid:
		var a: Vector3 = grid[g]
		for k in 8:
			pos.append(a + Vector3(rng.randfn(), rng.randfn(), rng.randfn()) * 14.0); col.append(_gal_col(rng, 0.6)); uv.append(Vector2(1.8, rng.randf()))
		for st in steps:
			if rng.randf() > 0.45 or not grid.has(g + st): continue
			var b: Vector3 = grid[g + st]
			for k in int(a.distance_to(b) / 32.0):
				var p := a.lerp(b, rng.randf()) + Vector3(rng.randfn(), rng.randfn(), rng.randfn()) * 18.0
				pos.append(p); col.append(_gal_col(rng, 0.45)); uv.append(Vector2(1.5, rng.randf()))
	return {"virgo": virgo, "inner": inner, "outer": [pos, col, uv]}

## Still frames (--shots) wait for this: the cosmic web is the subject at these scales.
func shot_wait() -> bool:
	return visible and rig != null and rig.L >= 21.0 and web == null

func _start_web() -> void:
	if _web_task >= 0 or web != null: return
	var gb := gal_basis; var eb := ecl_basis
	_web_task = WorkerThreadPool.add_task(func(): _web_result = web_data(gb, eb))

## Turns the worker's points into meshes once it has finished; never waits for it, so a direct
## start at the top of the zoom (or a fast zoom out) keeps rendering while the web is worked out.
const TURN_MAX := 1.5 * PI   # the most the near-Earth alignment turns, either way
var _turn_wraps := 0.0   # whole turns taken off the near-Earth alignment (see update)

func _finish_web() -> bool:
	_start_web()
	if not WorkerThreadPool.is_task_completed(_web_task): return false
	WorkerThreadPool.wait_for_task_completion(_web_task); _web_task = -1
	var d := _web_result; _web_result = {}
	virgo_mly = d["virgo"]
	web_mat = _mat("res://shaders/space_points.gdshader")
	web = _mi(_points(d["inner"][0], d["inner"][1], d["inner"][2]), web_mat)
	web_out_mat = _mat("res://shaders/space_points.gdshader")
	web_out = _mi(_points(d["outer"][0], d["outer"][1], d["outer"][2]), web_out_mat)
	_label("Virgo Cluster", "virgo", 0, Color(0.9, 0.92, 1.0))
	_label("Milky Way", "mw_far", 0, Color(1.0, 0.85, 0.4))
	return true

func _exit_tree() -> void:
	if _web_task >= 0: WorkerThreadPool.wait_for_task_completion(_web_task); _web_task = -1

func _notification(what: int) -> void:
	# Leaving space downward (back to Earth): the date returns to today, so the Moon's phase and the
	# globe's sunlight agree again. (update() stops below L 8, so its own easing cannot finish.)
	if what == NOTIFICATION_VISIBILITY_CHANGED and not visible and rig and rig.L < 9.0:
		d_off = 0.0; _turn_wraps = 0.0   # the date and its alignment go back to today together


func _rect(lab: Label3D) -> Rect2:
	var cam := get_viewport().get_camera_3d()
	var sp := cam.unproject_position(content.global_transform * lab.position)
	var s := get_viewport().get_visible_rect().size.y / 1278.0
	var w := lab.text.length() * 11.0 * s + 12.0; var h := 34.0 * s
	return Rect2(sp.x - w * 0.5, sp.y - 18.0 * s - h, w, h)

func _crowded(lab: Label3D, placed: Array[Rect2]) -> bool:
	var cam := get_viewport().get_camera_3d()
	if cam == null: return false
	if cam.is_position_behind(content.global_transform * lab.position): return true
	var r := _rect(lab)
	for o in placed:
		if o.intersects(r): return true
	return false

static func _gal_col(rng: RandomNumberGenerator, a: float) -> Color:
	var u := rng.randf()
	var c := Color(1.0, 0.85, 0.65) if u < 0.5 else (Color(0.8, 0.86, 1.0) if u < 0.85 else Color(1.0, 0.7, 0.55))
	c.a = a * rng.randf_range(0.6, 1.0)
	return c

# ---------- each frame ----------

func apply(l: float, view_m: float, m_per_unit: float, px_m: float) -> void:
	unit_m = m_per_unit   # so the base sets scale 1: parts are placed in render units below
	super.apply(l, view_m, m_per_unit, px_m)

## Simulated days per second at this L: still at Earth, quicker as the orbits grow.
static func day_rate(l: float) -> float:
	if l < 8.6: return 0.0
	return minf(1.2 * pow(10.0, 0.9 * (l - 9.0)), 60.0)

## The view's centre, in metres round Earth's centre (scene frame): Earth, then the Sun, then the
## middle of the Milky Way.
func centre_m(l: float, sun_m: Vector3) -> Vector3:
	var s1 := smoothstep(10.2, 11.0, l); var s2 := smoothstep(20.3, 21.6, l); var s3 := smoothstep(21.9, 22.7, l)
	var gc := sun_m - gal_basis.x * GC_DIST * KLY
	var mid := gc + gal_basis * (andromeda_ly * 0.5 * KLY)   # halfway to Andromeda: the Local Group fits
	return Vector3.ZERO.lerp(sun_m, s1).lerp(gc, s2).lerp(mid, s3)

## How the content is turned at L: as found at Earth, ecliptic north up across the solar system,
## galactic north up across the Milky Way.
func turn_at(l: float) -> Quaternion:
	var q := Quaternion().slerp(q_ecl, smoothstep(9.8, 11.0, l))
	return q.slerp(q_gal, smoothstep(19.6, 21.0, l))

static func band(l: float, a: float, b: float, c: float, d: float) -> float:
	return smoothstep(a, b, l) * (1.0 - smoothstep(c, d, l))

func update(l: float, view_m: float, px_m: float, _a: float) -> void:
	var dt := minf(get_process_delta_time(), 1.0 / 60.0)   # a slow frame must not fling the Moon along its orbit
	t += dt
	var mpu: float = view_m / rig.VIEW_UNITS
	var px_u := px_m / mpu   # render units per pixel
	d_off += day_rate(l) * dt
	# Inside the blend the whole turns are fixed (below), so the date may run on at most three
	# quarters of an orbit past them: a long pause there keeps the correction bounded, and zooming
	# on toward Earth never sweeps the Moon round.
	if l < 10.8: d_off = minf(d_off, (TURN_MAX - _turn_wraps * TAU) / deg_to_rad(PLANETS[2][4]))
	var day := DAYS_J2000 + d_off
	var earth_h := helio(2, day) * AU
	# Near Earth the solar system is turned round Earth so the Sun sits where the globe's light comes
	# from, whatever date the orbits have run to: Moon and globe share one Sun without the date
	# rewinding (which would spin the Moon round its orbit). A rigid turn, so phases are unchanged.
	var e_lon := func(d: float) -> float: return deg_to_rad(PLANETS[2][3] + PLANETS[2][4] * d)
	# The shortest turn (at most about half a revolution), so a long stay out never spins it round on
	# the way back. Whole turns are counted once, before the blend starts, so the turn stays
	# continuous while the date runs on inside the blend.
	var raw: float = e_lon.call(DAYS_J2000) - e_lon.call(day)
	if l >= 10.8: _turn_wraps = roundf(raw / TAU)
	var turn: float = (raw - _turn_wraps * TAU) * (1.0 - smoothstep(9.8, 10.8, l))
	var eb := ecl_basis * Basis(Vector3(0, 0, 1), turn)
	var sun_m := eb * (-earth_h)
	var c := centre_m(l, sun_m)
	var q := turn_at(l)
	if l < 21.4: lg_yaw = rig.yaw
	var al := smoothstep(21.4, 22.2, l)
	if al > 0.0:
		var v: Vector3 = q * (gal_basis * andromeda_ly)
		var toward := Vector3(cos(lg_yaw), 0.0, sin(lg_yaw))   # horizontal, toward the camera: up the screen
		var ang := atan2(v.x, v.z) - atan2(toward.x, toward.z)
		q = Quaternion(Vector3.UP, -ang * al) * q
	content.basis = Basis(q)
	var px_scale: float = get_viewport().get_visible_rect().size.y / 1278.0 * 2.0 if get_viewport() else 2.0
	for m in [ring_mat, belt_mat, oort_mat, star_mat, field_mat, gal_mat, lg_mat, web_mat, web_out_mat]:
		if m: m.set_shader_parameter("px_scale", px_scale)
	var to_sun_light := func(p_m: Vector3) -> Vector3: return content.basis * (sun_m - p_m).normalized()

	# Moon: at its mean ecliptic longitude for the date (52 degrees on 2026-12-21, a waxing gibbous),
	# once round Earth in 27.3 days.
	var mk := band(l, 8.4, 8.8, 10.8, 11.3)
	var ma := deg_to_rad(fposmod(218.316 + 13.176396 * day, 360.0))
	var moon_m := eb * (Vector3(cos(ma), sin(ma), 0.0) * MOON_D)
	moon.visible = mk > 0.0
	moon.position = (moon_m - c) / mpu
	moon.scale = Vector3.ONE * maxf(1.737e6 / mpu, 2.5 * px_u)
	moon_mat.set_shader_parameter("light_dir", to_sun_light.call(moon_m)); moon_mat.set_shader_parameter("fade", mk)
	moon_orbit.visible = band(l, 8.3, 8.7, 10.3, 10.8) > 0.0
	moon_orbit.position = -c / mpu
	moon_orbit.basis = eb * Basis.from_scale(Vector3.ONE * MOON_D / mpu)

	# Sun: true size with a glow, a bright point when far away.
	var sk := band(l, 8.6, 9.2, 19.0, 19.8)
	sun_body.visible = sk > 0.0 and SUN_R / mpu > 0.4 * px_u
	sun_body.position = (sun_m - c) / mpu; sun_body.scale = Vector3.ONE * SUN_R / mpu
	sun_mat.set_shader_parameter("fade", sk)
	sun_glow.visible = sk > 0.0
	sun_glow.position = sun_body.position
	sun_glow.scale = Vector3.ONE * maxf(SUN_R * 9.0 / mpu, 26.0 * px_u)
	glow_mat.set_shader_parameter("fade", sk)

	# Planets and their orbits.
	var pk := band(l, 9.4, 10.0, 14.6, 15.2)
	line_mat.set_shader_parameter("fade", 0.55 * band(l, 8.3, 8.7, 14.4, 15.0))
	for i in PLANETS.size():
		var p: Array = PLANETS[i]
		var pm := eb * (helio(i, day) * AU - earth_h)
		var n := planet_nodes[i]
		var small: bool = float(p[1]) < 2.0 and l > 13.0   # inner planets merge into the Sun's glow
		n.visible = pk > 0.0 and not small and (i != 2 or l > 9.6)
		n.position = (pm - c) / mpu
		n.scale = Vector3.ONE * maxf(float(p[2]) / mpu, 2.2 * px_u)
		planet_mats[i].set_shader_parameter("light_dir", to_sun_light.call(pm)); planet_mats[i].set_shader_parameter("fade", pk)
		var o := orbits[i]
		o.visible = pk > 0.0 and not small and l > 9.4
		o.position = (sun_m - c) / mpu
		o.basis = eb * Basis.from_scale(Vector3.ONE * float(p[1]) * AU / mpu)
		if i == 5:
			ring.visible = n.visible
			ring.position = n.position
			ring.basis = eb * Basis(Vector3.RIGHT, deg_to_rad(64.0)) * Basis.from_scale(n.scale)
			# Still a ring round the enlarged dot when Saturn is drawn at its minimum size.
			ring_mat.set_shader_parameter("fade", pk * lerpf(0.7, 1.0, smoothstep(3.0 * px_u, 9.0 * px_u, n.scale.x)))
	# Belts and the Oort cloud, round the Sun in AU.
	var bk := band(l, 11.2, 11.8, 15.0, 15.6)
	belts.visible = bk > 0.0
	belts.position = (sun_m - c) / mpu
	belts.basis = eb * Basis(Vector3(0, 0, 1), d_off * 0.0011) * Basis.from_scale(Vector3.ONE * AU / mpu)
	belt_mat.set_shader_parameter("fade", bk); belt_mat.set_shader_parameter("gain", 1.0 - 0.6 * smoothstep(12.5, 14.5, l))
	var ok := band(l, 14.0, 14.7, 17.2, 17.9)
	oort.visible = ok > 0.0
	oort.position = belts.position
	oort.basis = eb * Basis.from_scale(Vector3.ONE * AU / mpu)
	oort_mat.set_shader_parameter("fade", ok); oort_mat.set_shader_parameter("gain", 1.0 - 0.5 * smoothstep(16.0, 17.5, l))

	# Stars round the Sun, ly.
	var stk := band(l, 15.4, 16.2, 19.6, 20.4)
	stars.visible = stk > 0.0
	stars.position = (sun_m - c) / mpu
	stars.basis = ecl_basis * Basis.from_scale(Vector3.ONE * LY / mpu)
	star_mat.set_shader_parameter("fade", stk); star_mat.set_shader_parameter("twinkle", 1.0)
	var fk := band(l, 16.6, 17.4, 20.2, 21.0)
	field.visible = fk > 0.0
	field.position = stars.position; field.basis = stars.basis
	field_mat.set_shader_parameter("fade", fk); field_mat.set_shader_parameter("twinkle", 1.0)
	field_mat.set_shader_parameter("gain", 1.0 - 0.6 * smoothstep(19.0, 20.5, l))

	# The Milky Way and the Local Group, kly round the galactic centre; slowly turning.
	var gk := band(l, 18.6, 19.6, 23.8, 24.6)
	var gc_m := sun_m - gal_basis.x * GC_DIST * KLY
	galaxy.visible = gk > 0.0
	galaxy.position = (gc_m - c) / mpu
	var spin := Basis(Vector3.UP, -spin_sign * t * 0.01)
	galaxy.basis = gal_basis * spin * Basis.from_scale(Vector3.ONE * KLY / mpu)
	gal_mat.set_shader_parameter("fade", gk)
	var dk := gk * smoothstep(19.6, 20.6, l); disc.visible = dk > 0.0; disc.transform = galaxy.transform; disc_mat.set_shader_parameter("fade", dk)
	gal_mat.set_shader_parameter("gain", clampf(pow(10.0, -0.75 * (l - 20.6)), 0.08, 1.0))
	var lk := band(l, 20.8, 21.8, 24.6, 25.3)
	local_grp.visible = lk > 0.0
	local_grp.position = galaxy.position
	local_grp.basis = gal_basis * Basis.from_scale(Vector3.ONE * KLY / mpu)
	lg_mat.set_shader_parameter("fade", lk)
	lg_mat.set_shader_parameter("gain", clampf(pow(10.0, -0.6 * (l - 22.3)), 0.15, 1.0))
	# The cosmic web, Mly round the Milky Way: built the first time the view nears it.
	if web == null:
		if l > 16.0: _start_web()   # built in the background well before it shows
		if l < 21.0 or not _finish_web():
			_place_labels(l, sun_m, c, mpu, px_m, pk, stk)
			return
	var wk := smoothstep(22.6, 23.6, l)
	web.visible = wk > 0.0
	web.position = galaxy.position
	web.basis = gal_basis * Basis.from_scale(Vector3.ONE * MLY / mpu)
	web_mat.set_shader_parameter("fade", wk); web_mat.set_shader_parameter("drift", 0.8)
	web_mat.set_shader_parameter("gain", clampf(pow(10.0, -1.0 * (l - 24.3)), 0.025, 1.0))   # ten times denser than the outer web
	var wo := smoothstep(24.2, 25.0, l)
	web_out.visible = wo > 0.0
	web_out.position = web.position; web_out.basis = web.basis
	web_out_mat.set_shader_parameter("fade", wo); web_out_mat.set_shader_parameter("drift", 0.8)
	web_out_mat.set_shader_parameter("gain", clampf(pow(10.0, -0.7 * (l - 25.0)), 0.3, 1.0))

	_place_labels(l, sun_m, c, mpu, px_m, pk, stk)

## Labels follow their bodies; each shows in its own band, and gives way to one placed earlier
## (brighter stars come first) rather than printing over it.
func _place_labels(l: float, sun_m: Vector3, c: Vector3, mpu: float, px_m: float, pk: float, stk: float) -> void:
	var placed: Array[Rect2] = []
	for e in labels:
		var lab: Label3D = e[0]; var kind: String = e[1]; var i: int = e[2]
		var k := 0.0; var p := Vector3.ZERO
		match kind:
			"moon": k = band(l, 8.4, 8.8, 10.2, 10.6); p = moon.position
			"sun": k = band(l, 10.6, 11.0, 16.8, 17.3); p = sun_body.position
			"planet":
				var n := planet_nodes[i]
				var a_au: float = PLANETS[i][1]
				# Each planet is named while its orbit is a good size on screen.
				var orbit_px := a_au * AU / px_m
				k = (1.0 if n.visible else 0.0) * smoothstep(60.0, 120.0, orbit_px) * (1.0 - smoothstep(2500.0, 5000.0, orbit_px)) * pk
				p = n.position
			"star":
				var d_px := star_ly[i].length() * LY / px_m
				k = stk * smoothstep(50.0, 110.0, d_px) * (1.0 - smoothstep(1800.0, 3200.0, d_px))
				p = stars.position + stars.basis * star_ly[i]
			"galaxy": k = band(l, 21.2, 21.5, 22.9, 23.3); p = galaxy.position
			"sun_far": k = band(l, 19.8, 20.3, 21.1, 21.5); p = (sun_m - c) / mpu
			"andromeda": k = band(l, 22.1, 22.5, 23.3, 23.6); p = local_grp.position + local_grp.basis * andromeda_ly
			"lmc": k = band(l, 21.3, 21.6, 21.8, 22.0); p = local_grp.position + local_grp.basis * lmc_ly
			"virgo": k = band(l, 23.4, 23.9, 24.8, 25.1); p = web.position + web.basis * virgo_mly
			"mw_far": k = smoothstep(23.4, 23.7, l); p = web.position   # home stays marked to the top of the zoom
		lab.position = p
		lab.visible = k > 0.02 and not _crowded(lab, placed)
		lab.modulate.a = k
		lab.outline_modulate.a = 0.8 * k
		if lab.visible: placed.append(_rect(lab))
