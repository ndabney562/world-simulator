extends ZoomLevel
## Real ground from half a continent down to a few streets: satellite photos on surveyed heights,
## streamed as a quadtree (EarthTiles) so every part of the view has about one photo pixel per
## screen pixel and no more. The coarser tile stays until the finer ones are in, then they
## cross-fade, so the ground sharpens and never jumps. Offline, or until the first tiles are in,
## the painted ground of planet_level and city_level shows instead.
const LO := 2.95          # where a town's own streets take over from the photo
const LO_WILD := 0.9      # ... and where the photo ends while there is no town
const HI := 6.75
const MAX_FETCH := 6
var mobile := OS.has_feature("mobile")
var texel := 1.7 if mobile else 1.15     # screen pixels a photo pixel may cover before a finer tile is used
var cap := 170 if mobile else 260        # tiles kept on the GPU
var workers := 2 if mobile else 3        # low-priority jobs: the town's builds (high priority) always go first
var tiles := {}          # Vector3i(x, y, z) -> loaded tile (see _add)
var bad := {}            # tiles that do not exist or could not be had
var drawn: Array[Vector3i] = []
var cover := 0.0         # 0..1: the real ground covers the view (planet_level and city_level give way)
var h_v := 0.0           # ground height at the focus, eased
var _h_town := 0.0
var town := 0.0          # 0..1: the mapped town round the street stands on levelled ground
var root := Node3D.new()
var _frame := 0
var _want := {}          # tile -> priority, asked for this frame
var _jobs := {}          # tile -> [task id, output]
var _http: Array[HTTPRequest] = []
var _get := {}           # HTTPRequest -> [tile, path]
var _files := {}         # path being fetched -> true
var _fails := 0
var _retry_at := 0       # no downloads before this time (ms)
var _off := false       # the cache cannot be written
var _base := PackedFloat64Array([0.0, 0.0, 0.0])
var _shader: Shader
var _detail: Texture2D
var _night: Texture2D
var _osm_tex: Texture2D
var _osm_rect := Vector4(0, 0, 1, 0)
var _settle := true
var _gaps := false       # part of the view has no tile yet
var _busy := false       # finer tiles are still on the way
var _wait_since := -1
var _planes: Array[Plane] = []
var _cam := Vector3.ZERO
var _rot := Basis()
var _shift := Vector3.ZERO
var _k := 1.0
var _prune := -1
var enabled := enabled_now()

static func enabled_now() -> bool:
	return DisplayServer.get_name() != "headless" and not OS.get_cmdline_user_args().has("--no-earth")

func _ready() -> void:
	unit_m = 1000.0; lo = LO_WILD; hi = HI
	visible = false
	add_child(root)
	_shader = load("res://shaders/earth_tile.gdshader")
	_detail = load("res://assets/textures/ground_detail.png"); _night = load("res://assets/earth/earth-night.jpg")
	DirAccess.make_dir_recursive_absolute(EarthTiles.CACHE)
	if enabled:
		_prune = WorkerThreadPool.add_task(EarthTiles.prune.bind(EarthTiles.CACHE, 6000 if mobile else 16000))
		for i in MAX_FETCH:
			var r := HTTPRequest.new(); r.use_threads = true; r.timeout = 20.0; add_child(r)
			r.request_completed.connect(_on_http.bind(r)); _http.append(r)

func _exit_tree() -> void:
	if _prune >= 0: WorkerThreadPool.wait_for_task_completion(_prune); _prune = -1
	for t in _jobs: WorkerThreadPool.wait_for_task_completion(_jobs[t][0])
	_jobs.clear()

## The map's street image, drawn sharp over the photo (city_level hands it over with each build).
func set_streets(tex: Texture2D, rect: Vector4) -> void:
	_osm_tex = tex; _osm_rect = rect
	for t in tiles: _streets(tiles[t]["mat"])

func _streets(m: ShaderMaterial) -> void:
	if _osm_tex: m.set_shader_parameter("g_osm", _osm_tex)
	m.set_shader_parameter("g_osm_rect", _osm_rect)

## The ground height (m) at a place, from the finest loaded tile, on the surface as drawn.
func height_at(la: float, lo_: float) -> float:
	var z := EarthTiles.Z_US
	while z >= 2:
		var t2 := OsmTiles.tile_of(la, lo_, z); var t := Vector3i(t2.x, t2.y, z)
		if tiles.has(t):
			var n := float(1 << z); var g := EarthTiles.GRID; var w := g + 1
			var fx := ((lo_ + 180.0) / 360.0 * n - t.x) * g
			var fy := ((1.0 - asinh(tan(deg_to_rad(la))) / PI) / 2.0 * n - t.y) * g
			var i := clampi(int(fx), 0, g - 1); var j := clampi(int(fy), 0, g - 1)
			var hs: PackedFloat32Array = tiles[t]["heights"]
			var u := clampf(fx - i, 0.0, 1.0); var v := clampf(fy - j, 0.0, 1.0)
			return lerpf(lerpf(hs[j * w + i], hs[j * w + i + 1], u), lerpf(hs[(j + 1) * w + i], hs[(j + 1) * w + i + 1], u), v)
		z -= 1
	return 0.0

## Shots wait until the view is as sharp as it gets.
func shot_wait() -> bool:
	if not enabled or _off or _fails > 12 or rig.L >= HI or rig.L <= LO_WILD: _wait_since = -1; return false
	if not _busy and not _gaps and cover >= 1.0: _wait_since = -1; return false
	if _wait_since < 0: _wait_since = Time.get_ticks_msec()
	if Time.get_ticks_msec() - _wait_since < 25000: return true
	print("SLOW ground at L %.2f: gaps %s busy %s cover %.2f, tiles %d drawn %d want %d jobs %d fetching %d bad %d fails %d off %s" % [rig.L, _gaps, _busy, cover, tiles.size(), drawn.size(), _want.size(), _jobs.size(), _get.size(), bad.size(), _fails, _off])
	return false

func update(l: float, view_m: float, px_m: float, _a: float) -> void:
	if not enabled: visible = false; return
	_frame += 1
	var dt := get_process_delta_time()
	var ll: Vector2 = rig.view_lat_lon()
	# 64-bit place of the focus (Vector2 is 32-bit: metres at this size).
	var la: float = rig.focus_lat; var lon: float = rig.focus_lon
	if rig.terrain_ready():
		la = Terrain.proj.x - (-rig.world_n + Terrain.oy - Terrain.proj.w) / 111320.0
		lon = Terrain.proj.y + (rig.world_e + Terrain.ox - Terrain.proj.z) / (111320.0 * cos(deg_to_rad(Terrain.proj.x)))
	# Level the ground where the mapped town stands: its buildings and streets are built on a plane.
	var city = rig.city
	var has_town: bool = city != null and city.built_osm and city.built_houses >= city.TOWN and not city._stale
	var an: Vector2 = city.built_anchor if city else Vector2.ZERO
	town = move_toward(town, (1.0 if has_town else 0.0) * smoothstep(4.3, 3.9, l), dt * 1.5)
	var al := Terrain.lat_lon(an)
	var h_town := height_at(al.x, al.y); _h_town = h_town
	var fl := town * (1.0 - smoothstep(1700.0, 3200.0, an.distance_to(Vector2(rig.world_e, -rig.world_n))))
	var h_to := lerpf(height_at(la, lon), h_town, fl)
	h_v = h_to if _settle else lerpf(h_v, h_to, 1.0 - exp(-dt * 6.0))
	var v := EarthTiles.ecef(la, lon, h_v)
	if absf(v[0] - _base[0]) + absf(v[1] - _base[1]) + absf(v[2] - _base[2]) > 60.0:
		_base = v
		for t in tiles: tiles[t]["node"].position = _rel(tiles[t]["mid"])
	# Earth axes -> local axes (x south, y up, z west); east-west follows the field's flat map, so
	# the photo lies under the mapped streets.
	var ew := cos(deg_to_rad(Terrain.proj.x)) / cos(deg_to_rad(la)) if rig.terrain_ready() and l < 4.8 else 1.0
	_rot = Basis.from_scale(Vector3(1.0, 1.0, ew)) * Terrain.to_earth_basis(la, lon).transposed()
	_shift = _rot * Vector3(_base[0] - v[0], _base[1] - v[1], _base[2] - v[2])
	root.transform = Transform3D(_rot, _shift)
	var mpu: float = view_m / rig.VIEW_UNITS; var km: float = mpu / 1000.0
	var cam: Camera3D = rig.cam
	_cam = cam.global_position * km
	_planes.clear()
	for p in cam.get_frustum(): _planes.append(Plane(p.normal, p.d * km))
	_k = float(get_window().size.y) / (2.0 * tan(deg_to_rad(rig.FOV * 0.5)))
	_want.clear(); drawn.clear(); _gaps = false; _busy = false
	for y in 4:
		for x in 4: _visit(Vector3i(x, y, 2))
	# The ground the zoom is heading for is fetched ahead of it.
	if rig.L_target < HI:
		var zt := clampi(int(log(TAU * EarthTiles.R_KM * 1000.0 / (pow(10.0, maxf(rig.L_target, LO)) * 0.6)) / log(2.0)), 3, EarthTiles.zoom_max(la, lon))
		for z in range(3, zt + 1):
			var t2 := OsmTiles.tile_of(la, lon, z); _ask(Vector3i(t2.x, t2.y, z), 40.0 - z)
	# While zooming in, the whole view about a second from now is fetched at its full sharpness,
	# ahead of the coarser steps between.
	if rig.L_target < l - 0.05 and l < HI + 0.6:
		var ahead := pow(10.0, maxf(maxf(rig.L_target, l - 0.55), LO))
		var za := clampi(int(ceil(log(TAU * EarthTiles.R_KM * 1000.0 * cos(deg_to_rad(la)) / (ahead * 0.23 * texel / 1.15)) / log(2.0))), 3, EarthTiles.zoom_max(la, lon))
		for z in [za, za - 2]:
			if z < 3: continue
			var t3 := OsmTiles.tile_of(la, lon, z)
			for dy in range(-3, 3):
				for dx in range(-1, 2):
					var q := Vector3i(posmod(t3.x + dx, 1 << z), t3.y + dy, z)
					if q.y >= 0 and q.y < 1 << z: _ask(q, 400.0 / (1.0 + absi(dx) + absi(dy)))
	# Every scale round the focus stays ready, so zooming out is as sharp as zooming in. The nearest
	# scales come first, and only once the view itself has what it needs.
	if not _busy and not _gaps:
		var zv := int(log(TAU * EarthTiles.R_KM * 1000.0 / view_m) / log(2.0))
		for z in range(maxi(3, zv - 4), mini(zv + 2, EarthTiles.zoom_max(la, lon) + 1)):
			var t2 := OsmTiles.tile_of(la, lon, z)
			for dy in range(-1, 2):
				for dx in range(-1, 2):
					var q := Vector3i(posmod(t2.x + dx, 1 << z), t2.y + dy, z)
					if q.y >= 0 and q.y < 1 << z: _ask(q, 0.01 / (1.0 + absi(z - zv)))
	_pump()
	# Show what was picked.
	for t in tiles:
		var d: Dictionary = tiles[t]
		if d["on"] and d["seen"] != _frame: d["node"].visible = false; d["on"] = false
	for t in drawn:
		var d: Dictionary = tiles[t]
		if not d["on"]: d["node"].visible = true; d["on"] = true
		if d["shown"] < 1.0:
			d["shown"] = 1.0 if _settle else minf(1.0, d["shown"] + dt * 2.5)
			d["mat"].set_shader_parameter("shown", d["shown"])
	var ok := not _gaps and not drawn.is_empty()
	cover = 1.0 if ok and _settle else move_toward(cover, 1.0 if ok else 0.0, dt * 2.5)
	_settle = false
	var end := lerpf(LO_WILD, LO, city._grown if city else 0.0)
	var a := cover * smoothstep(HI, HI - 0.45, l) * smoothstep(end, end + 0.3, l)
	root.visible = a > 0.0
	RenderingServer.global_shader_parameter_set("earth_alpha", a)
	RenderingServer.global_shader_parameter_set("earth_unit", mpu)
	RenderingServer.global_shader_parameter_set("earth_focus", Vector4(rig.world_e, -rig.world_n, l, px_m))
	RenderingServer.global_shader_parameter_set("earth_flat", Vector4(an.x, an.y, h_town, town))
	var ob := Terrain.far_ground_of(rig.ob_lat, rig.ob_lon)
	RenderingServer.global_shader_parameter_set("earth_sick", Vector4(rig.outbreak, maxf(rig.vax_k, rig.mask_k * 0.6), ob.x, ob.y))
	if ll != Vector2.INF and a > 0.0: _evict()

## The photos are on screen (the HUD shows their credit).
func showing() -> bool: return visible and root.visible

## How far the painted ground gives way to the real one at zoom l (0 none, 1 fully covered).
func covers(l: float) -> float:
	return cover * smoothstep(HI, HI - 0.45, l) if visible and enabled else 0.0

func _rel(m: PackedFloat64Array) -> Vector3:
	return Vector3(m[0] - _base[0], m[1] - _base[1], m[2] - _base[2])

## Middle (local km) and radius of a tile, whether or not it is loaded.
func _bound(t: Vector3i) -> Array:
	var d: Variant = tiles.get(t); var p: Variant = tiles.get(EarthTiles.parent(t)) if d == null else null
	var a := 0.0; var b := 9.0
	if d != null: a = d["lo"] * 0.001; b = d["hi"] * 0.001
	elif p != null: a = p["lo"] * 0.001; b = p["hi"] * 0.001
	var m: PackedFloat64Array
	if d != null: m = d["mid"]
	else:
		var c := OsmTiles.lat_lon_of(Vector2i(t.x, t.y), 0.5, 0.5, t.z); m = EarthTiles.ecef(c.x, c.y, 0.0)
	if town > 0.0: a = minf(a, _h_town * 0.001); b = maxf(b, _h_town * 0.001)   # levelled ground lies between the two
	var up := Vector3(m[0], m[1], m[2]).normalized()
	var w := EarthTiles.width_m(t) * 0.001
	return [_rot * (_rel(m) + up * (a + b) * 0.5) + _shift, w * (0.72 if t.z > 4 else 0.95) + (b - a) * 0.5, w, b]

## Picks what to draw under tile t. False when nothing loaded covers it.
func _visit(t: Vector3i) -> bool:
	var bd := _bound(t); var c: Vector3 = bd[0]; var r: float = bd[1]
	for p in _planes:
		if p.distance_to(c) > r: return true
	var dist := _cam.distance_to(c)
	var hc: float = maxf(_cam.y + h_v * 0.001, 0.001)
	if dist - r > sqrt(2.0 * EarthTiles.R_KM * hc + hc * hc) + sqrt(2.0 * EarthTiles.R_KM * bd[3]): return true   # below the horizon
	var px: float = bd[2] * _k / maxf(dist - r * 0.6, 0.0001)
	var here := tiles.has(t)
	if here: tiles[t]["used"] = _frame
	else: _ask(t, px / (1.0 + t.z * 0.2) if t.z > 3 else 1.0e6)
	if px > EarthTiles.PX * texel:
		var ch := EarthTiles.children(t)
		if t.z < _zmax(t) and not ch.any(func(q): return bad.has(q)):
			if not here or ch.all(func(q): return tiles.has(q) or _culled(q)):
				var ok := true
				for q in ch: ok = _visit(q) and ok
				if ok or not here: return ok
			else:
				_busy = true
				for q in ch:
					if tiles.has(q): tiles[q]["used"] = _frame
					elif not _culled(q): _ask(q, px * 0.5)
	if not here:
		_gaps = _gaps or not bad.has(t)
		return false
	tiles[t]["seen"] = _frame; drawn.append(t)
	return true

func _culled(t: Vector3i) -> bool:
	var bd := _bound(t)
	for p in _planes:
		if p.distance_to(bd[0]) > bd[1]: return true
	return false

func _zmax(t: Vector3i) -> int:
	if t.z < EarthTiles.Z_WORLD: return EarthTiles.Z_WORLD
	var c := OsmTiles.lat_lon_of(Vector2i(t.x, t.y), 0.5, 0.5, t.z)
	return EarthTiles.zoom_max(c.x, c.y)

func _ask(t: Vector3i, pri: float) -> void:
	if tiles.has(t): tiles[t]["used"] = _frame; return
	if bad.has(t) or _jobs.has(t): return
	_want[t] = maxf(_want.get(t, 0.0), pri)

## Hands finished tiles to the GPU, and starts the most wanted decodes and downloads.
func _pump() -> void:
	var up := 2 if mobile else 4   # uploads a frame: more would show as a stutter
	for t in _jobs.keys():
		if up == 0: break
		if not WorkerThreadPool.is_task_completed(_jobs[t][0]): continue
		WorkerThreadPool.wait_for_task_completion(_jobs[t][0])
		var o: Dictionary = _jobs[t][1]; _jobs.erase(t)
		if o.has("error"):
			bad[t] = true
			for p in [EarthTiles.photo_path(t), EarthTiles.height_path(EarthTiles.height_tile(t))]: DirAccess.remove_absolute(ProjectSettings.globalize_path(p))
		else: _add(t, o); up -= 1
	if _want.is_empty(): return
	var order := _want.keys(); order.sort_custom(func(a, b): return _want[a] > _want[b])
	for t: Vector3i in order:
		var free := _get.size() < MAX_FETCH and not _off and Time.get_ticks_msec() >= _retry_at
		if _jobs.size() >= workers and not free: break
		var pp := EarthTiles.photo_path(t); var ht := EarthTiles.height_tile(t); var hp := EarthTiles.height_path(ht)
		var has_p := FileAccess.file_exists(pp) and not _files.has(pp); var has_h := FileAccess.file_exists(hp) and not _files.has(hp)
		if has_p and has_h:
			var pr: Variant = tiles.get(EarthTiles.parent(t))
			if t.z > EarthTiles.Z_WORLD and pr == null: continue   # it is drawn over its ancestor's photo
			if _jobs.size() < workers: _decode(t, pp, hp)
		elif free:
			if not has_p and not _files.has(pp): _fetch(t, pp, EarthTiles.photo_url(t))
			if not has_h and not _files.has(hp): _fetch(t, hp, EarthTiles.height_url(ht))

func _decode(t: Vector3i, pp: String, hp: String) -> void:
	var out := {}
	var id := WorkerThreadPool.add_task(func() -> void:
		out.merge(EarthTiles.decode(t, FileAccess.get_file_as_bytes(pp), FileAccess.get_file_as_bytes(hp))))
	_jobs[t] = [id, out]

func _add(t: Vector3i, o: Dictionary) -> void:
	if t.z > EarthTiles.Z_WORLD and not tiles.has(EarthTiles.parent(t)): return   # its parent was dropped meanwhile: asked for again if still wanted
	var mesh := ArrayMesh.new(); mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, o["arrays"])
	var m := ShaderMaterial.new(); m.shader = _shader
	var ph := ImageTexture.create_from_image(o["photo"])
	m.set_shader_parameter("photo", ph); m.set_shader_parameter("slope", ImageTexture.create_from_image(o["normal"]))
	m.set_shader_parameter("detail", _detail); m.set_shader_parameter("night_tex", _night)
	m.set_shader_parameter("tile", Vector3(t.x, t.y, float(1 << t.z)))
	var pr: Variant = tiles.get(EarthTiles.parent(t))
	if pr != null:
		m.set_shader_parameter("before", pr["photo"]); m.set_shader_parameter("before_uv", Vector4((t.x & 1) * 0.5, (t.y & 1) * 0.5, 0.5, 1.0))
		m.set_shader_parameter("shown", 0.0)
	# An aerial photo is drawn as detail over the satellite photo of its z14 ancestor.
	var base := ph
	if t.z > EarthTiles.Z_WORLD:
		base = pr["base"]; var k := 1 << (t.z - EarthTiles.Z_WORLD)
		m.set_shader_parameter("base", base); m.set_shader_parameter("base_uv", Vector4((t.x & (k - 1)) / float(k), (t.y & (k - 1)) / float(k), 1.0 / k, 1.0))
		m.set_shader_parameter("before_aerial", 1.0 if t.z > EarthTiles.Z_WORLD + 1 else 0.0)
	_streets(m)
	var mi := MeshInstance3D.new(); mi.mesh = mesh; mi.material_override = m; mi.visible = false
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF; mi.extra_cull_margin = 10.0
	mi.position = _rel(o["mid"]); root.add_child(mi)
	tiles[t] = {"node": mi, "mat": m, "photo": ph, "mid": o["mid"], "heights": o["heights"], "lo": o["lo"], "hi": o["hi"],
		"base": base, "used": _frame, "seen": 0, "on": false, "shown": 0.0 if pr != null else 1.0}

func _evict() -> void:
	if tiles.size() <= cap: return
	var old := tiles.keys().filter(func(t): return tiles[t]["used"] < _frame - 30 and t.z > 4)
	old.sort_custom(func(a, b): return tiles[a]["used"] < tiles[b]["used"])
	for t in old.slice(0, tiles.size() - cap):
		tiles[t]["node"].queue_free(); tiles.erase(t)

## The pause after n failed downloads in a row.
static func wait_ms(n: int) -> int: return mini(250 << mini(n, 7), 30000)

func _fetch(t: Vector3i, path: String, url: String) -> void:
	for r in _http:
		if _get.has(r): continue
		if r.request(url, OsmTiles.HEADERS) == OK: _get[r] = [t, path]; _files[path] = true
		return

func _on_http(result: int, code: int, _h: PackedStringArray, body: PackedByteArray, r: HTTPRequest) -> void:
	var g: Array = _get[r]; _get.erase(r); _files.erase(g[1])
	if result == HTTPRequest.RESULT_SUCCESS and code == 200 and body.size() > 60:
		_fails = 0
		# Written beside its place, then moved in, so closing the app mid-write leaves no half file.
		var f := FileAccess.open(g[1] + ".part", FileAccess.WRITE)
		if f:
			f.store_buffer(body); f.close()
			if DirAccess.rename_absolute(ProjectSettings.globalize_path(g[1] + ".part"), ProjectSettings.globalize_path(g[1])) != OK: _off = true
		else: _off = true
	elif result == HTTPRequest.RESULT_SUCCESS and code < 500 and code != 429: bad[g[0]] = true   # no such tile here: the coarser one stays
	else:
		# No connection: what is on disk, else the painted ground; try again after a pause that grows to 30 s.
		_fails += 1; _retry_at = Time.get_ticks_msec() + wait_ms(_fails)
