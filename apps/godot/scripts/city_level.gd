extends ZoomLevel
## The city plate: painted ground out to the horizon plus buildings, street trees and traffic
## laid out on the same block grid the ground shader paints. Every block is generated from its
## own seed, so the city is the same wherever you come back to it; the meshes cover 1.5 km round
## the street anchor (the block the hand-built street sits on) and are rebuilt on a worker thread
## as the focus travels. Where OpenStreetMap data has been fetched (OsmTiles), the buildings,
## streets, water and parks are the real ones instead, and the street stands on a real street.
const Signals := preload("res://scripts/signals.gd")
const RADIUS_M := 1500.0
const TREE_R := 900.0
const CAR_R := 1000.0
const Traffic := preload("res://scripts/traffic.gd")
const TOWN := 40   # fewer mapped buildings than this is open country: the real ground keeps its shape there
## Above this height (m) a building is a tower: glass, concrete or pale stone in any city, not the local house style.
const TOWER := 42.0
const TOWER_TINTS := [Color(0.20, 0.27, 0.34), Color(0.27, 0.33, 0.38), Color(0.13, 0.18, 0.23), Color(0.24, 0.31, 0.33),
	Color(0.55, 0.54, 0.52), Color(0.63, 0.59, 0.53), Color(0.46, 0.45, 0.44), Color(0.55, 0.47, 0.40)]
const Street := preload("res://scripts/street_level.gd")
const BuildingStyle := preload("res://scripts/building_style.gd")
const B := Terrain.BLOCK   # block pitch in ground metres (east, south)
const STREET_RECT := Rect2(-24.6, -7.4, 44.6, 26.8)  # ground-space hole for the hand-built street, at anchor (0, 0)
const ROAD_RECT := Rect2(-24.6, 2.5, 44.6, 7.0)      # away from home only its road is shown: the hole is the roadway
const ROAD_C := Vector2(-2.4, 5.99)                  # middle of the hand-built road, from the anchor
const REBUILD_FAR := 300.0    # rebuild once the focus is this far from the anchor (above L 3.3)
const REBUILD_NEAR := 120.0   # ... or this far while zooming in between L 3.3 and 3.05, so the street lands where you zoom
var ground: ShaderMaterial
var bmat: ShaderMaterial
var buildings: MeshInstance3D
var trees: MultiMeshInstance3D
var tmat: ShaderMaterial
var cars: MultiMeshInstance3D
var under: MultiMeshInstance3D  # the soft dark under what stands on the pavements
const UNDER := {"planter": Vector2(1.35, 0.85), "bike": Vector2(1.9, 0.75), "bags": Vector2(1.3, 1.2), "bins": Vector2(1.1, 1.1), "cabinet": Vector2(1.3, 0.9), "hydrant": Vector2(0.7, 0.7), "news": Vector2(1.0, 0.9), "board": Vector2(0.9, 0.9), "meter": Vector2(0.5, 0.5)}
var carmat: ShaderMaterial
var tree_mesh: ArrayMesh
var tree_far: ArrayMesh
var trees_far: MultiMeshInstance3D
var kit := {}                   # the modelled wall bays close to the person, by part (facade.gd)
var kit_mesh := {}
var kit_mats := []
var props := {}                 # hydrants, bins and the like, by kind
var cmesh: ArrayMesh
var cmesh_fine: ArrayMesh
var streets: Node3D             # the real streets close up (street_net.gd): markings, lamps, parked cars, people
var marks: MeshInstance3D
var lamps: MultiMeshInstance3D
var lampmat: ShaderMaterial; var signmat: ShaderMaterial
var corners: MeshInstance3D      # street-name signs (corner_signs.gd)
var lights: MeshInstance3D       # traffic lights (signals.gd)
var lightmat: ShaderMaterial
var parked: Array[MultiMeshInstance3D] = []   # near ones finely modelled, then the rest
var walkers: Array[MultiMeshInstance3D] = []  # one per person model, near then far
var markmat: ShaderMaterial
var crowd_mats: Array[ShaderMaterial] = []
var _taken := PackedVector2Array()   # ground points where a thing or someone standing is, along the streets
var slide := Vector3.ZERO       # how far the focus person has walked (metres): the city passes under her
var built_anchor := Vector2.ZERO
var _searched_f := Vector2.INF   # the last focus a rebuild search ran for
var _task := -1
var _result: Dictionary
var _task_anchor := Vector2.ZERO
var built_req := Vector2.ZERO   # where the drawn build was asked for (before its street moved onto a road)
var _mesh_off := Vector3.ZERO
var _stale := false   # the drawn buildings, trees and cars are another place's (a globe jump is rebuilding)   # how far the drawn city is moved while a re-centred field rebuilds it
var builds := 0
# Map data (OpenStreetMap through OsmTiles), fetched round the focus and kept in user://osm.
var osm := {}               # Vector2i tile -> decoded tile ({} for an empty one), for the tiles loaded this run
var osm_bad := {}           # tiles that could not be had (offline, a server error): the generated city stands in
var _osm_off := false       # no map service this run
var _http: HTTPRequest
var _http_tile := Vector2i(-2, -2)   # the tile being fetched: (-1, -1) the TileJSON, (-2, -2) none
var _osm_url := ""
const DEC_MAX := 4             # tiles decoded at the same time
var _dec_jobs: Array = []     # [task, tile, [decoded]] at work now
var _dec_queue: Array = []  # [tile, bytes] waiting to be decoded
var _diving := false        # the zoom is going in
var _last_l := INF
var _grown := 1.0          # 0..1: buildings, trees and cars rise once they are the real place's
var built_houses := 0       # mapped buildings in the drawn city
var built_osm := false      # the drawn city is built from map data
var built_street := true    # the drawn street can be visited (on land, or on a real street)
var _snap_owed := false     # map city built with the street in view: move it onto a real street later
var osm_gen := 0             # counts tiles decoded into osm (a search reruns when it changes)
var _searched_gen := -1
var wants_map: bool = osm_enabled()   # map data is coming for this run (tests feed it by hand)
var _dive_f := Vector2.ZERO    # where that zoom was going
var _dive_since := -1          # when a zoom into the street started waiting for map data
var settle_waiting := false   # the last settle_anchor returned false only because a build is running
var _settling := false        # the running build was started by settle_anchor for a held zoom
var _refresh := false       # the running build is the same-anchor map-data refresh
var _streamed := false      # the running build was started by _stream (it may move the street)
var _osm_rect := Vector4(0.0, 0.0, 1.0, 0.0)
var _wait_since := -1
const DIVE_WAIT_MS := 5000  # a zoom into the street waits this long for the place's map data
const OSM_WAIT_MS := 30000  # shots wait this long for the anchor's map data, then go on with the generated city
## Whether map data is fetched: not in headless runs (tests feed tiles in) or with --no-osm.
static func osm_enabled() -> bool:
	return DisplayServer.get_name() != "headless" and not OS.get_cmdline_user_args().has("--no-osm")

func _ready() -> void:
	unit_m = 10.0; lo = -1.6; hi = 4.75; fade = 0.3; frame = "world"
	var pm := PlaneMesh.new(); pm.size = Vector2(9000, 9000); pm.subdivide_width = 8; pm.subdivide_depth = 8
	ground = ShaderMaterial.new(); ground.shader = load("res://shaders/city_ground.gdshader")
	ground.set_shader_parameter("g_mask", Terrain.mask()); ground.set_shader_parameter("g_tint", Terrain.tint()); ground.set_shader_parameter("g_origin", Terrain.ORIGIN)
	ground.set_shader_parameter("unit_m", unit_m)
	ground.set_shader_parameter("t_asph", load("res://assets/textures/asphalt031_color.jpg"))
	ground.set_shader_parameter("t_walk", load("res://assets/textures/concrete034_color.jpg"))
	# The plate and the buildings are both in the transparent pass (they fade), which sorts by
	# centre distance: the plate must draw first, or it covers the city wherever the buildings'
	# centre is farther from the camera than its own (a globe jump, a pan).
	ground.render_priority = -1
	var gi := MeshInstance3D.new(); gi.mesh = pm; gi.material_override = ground
	gi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	# The focus is a hand ~1 m above the street: the plate sits just under the street's own ground.
	gi.position.y = -1.05 / unit_m
	add_child(gi)
	tree_mesh = _tree_mesh(true); tree_far = _tree_mesh(false); cmesh = car_mesh(); cmesh_fine = car_mesh(true)
	bmat = ShaderMaterial.new(); bmat.shader = load("res://shaders/building.gdshader")
	bmat.set_shader_parameter("unit_m", unit_m)
	for k in [["brick", "bricks097"], ["wbrick", "bricks060"], ["plaster", "plaster001"], ["roof", "concrete034"]]:
		bmat.set_shader_parameter("t_" + k[0], load("res://assets/textures/%s_color.jpg" % k[1]))
		bmat.set_shader_parameter("n_" + k[0], load("res://assets/textures/%s_normalgl.jpg" % k[1]))
	buildings = MeshInstance3D.new(); buildings.material_override = bmat
	add_child(buildings)
	tmat = ShaderMaterial.new(); tmat.shader = load("res://shaders/tree.gdshader")
	tmat.set_shader_parameter("leaf_tex", load("res://assets/kit/leaves.png"))
	tmat.set_shader_parameter("trunk_tex", load("res://assets/kit/tree_small_02_color.jpg")); tmat.set_shader_parameter("branch_tex", load("res://assets/kit/tree_small_02_branch_color.jpg"))
	trees = MultiMeshInstance3D.new(); trees.material_override = tmat
	add_child(trees)
	trees_far = MultiMeshInstance3D.new(); trees_far.material_override = tmat; add_child(trees_far)
	carmat = ShaderMaterial.new(); carmat.shader = load("res://shaders/car.gdshader")
	cars = MultiMeshInstance3D.new(); cars.material_override = carmat
	cars.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(cars)
	_make_streets()
	var start := Vector2(rig.world_e, -rig.world_n) if rig else Vector2.ZERO
	_apply(generate(anchor_for(start, Vector2.ZERO), unit_m))

const TREE_FINE := 60.0    # trees nearer than this have their branches
const TWIN_R := 30.0        # nobody nearer than this is the person in view's double
const FINE_R := 45.0        # cars and people nearer than this are drawn finely
## How far the road lies below the focus (a hand), and the pavement's height above it.
static func road_y(home: bool) -> float: return -1.05 if home else -1.0
const WALK_Y := -0.835

func _make_streets() -> void:
	for k in [["t_road", "road_asphalt_color"], ["n_road", "road_asphalt_normalgl"], ["t_slab", "pavement_slabs_color"], ["t_detail", "ground_detail"]]:
		ground.set_shader_parameter(k[0], load("res://assets/textures/%s.%s" % [k[1], "png" if k[0] == "t_detail" else "jpg"]))
	streets = Node3D.new(); add_child(streets)
	markmat = ShaderMaterial.new(); markmat.shader = load("res://shaders/marking.gdshader"); markmat.set_shader_parameter("unit_m", unit_m)
	marks = MeshInstance3D.new(); marks.material_override = markmat
	marks.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	streets.add_child(marks)
	lamps = MultiMeshInstance3D.new()
	lampmat = ShaderMaterial.new(); lampmat.shader = load("res://shaders/lamp.gdshader")
	lamps.material_override = lampmat; streets.add_child(lamps)
	corners = MeshInstance3D.new(); signmat = ShaderMaterial.new(); signmat.shader = load("res://shaders/signpost.gdshader")
	corners.material_override = signmat; streets.add_child(corners)
	lights = MeshInstance3D.new(); lightmat = ShaderMaterial.new(); lightmat.shader = load("res://shaders/signal.gdshader")
	lights.material_override = lightmat; streets.add_child(lights)
	kit_mesh = Facade.meshes(unit_m, bmat, kit_mats)
	for p in ["tank", "plant", "shed", "shop", "shop_door", "awning", "blade", "stoop"]: kit_mesh[p] = Facade.roof_part(p, unit_m, kit_mats)
	for p in Facade.PARTS:
		for q in [p, p + "-far"]:
			if kit_mesh.has(q): kit[q] = MultiMeshInstance3D.new(); add_child(kit[q])
	for p in StreetNet.PROPS:
		kit_mesh[p] = Furniture.mesh(p) if Furniture.KINDS.has(p) else Facade.prop_mesh(p)
		props[p] = MultiMeshInstance3D.new(); streets.add_child(props[p])
	kit_mesh["skirt"] = Facade.shade_mesh(true); kit["skirt"] = MultiMeshInstance3D.new(); add_child(kit["skirt"])
	under = MultiMeshInstance3D.new(); streets.add_child(under)
	for m in [under, kit["skirt"]]: m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	for i in 2:
		var m := MultiMeshInstance3D.new(); m.material_override = carmat; streets.add_child(m); parked.append(m)
	for far in ["", "-far"]:
		for r in Street.RIGS:
			var m := MultiMeshInstance3D.new()
			m.set_meta("mesh", person_mesh(r, far, crowd_mats)); streets.add_child(m); walkers.append(m)

## A person's mesh with their own photographed skin and clothes, moved by recorded clips on the GPU
## (crowd.gdshader). mats collects the materials.
static func person_mesh(r: String, far: String, mats: Array[ShaderMaterial]) -> Mesh:
	var mesh: ArrayMesh = load("res://assets/crowd/%s%s.res" % [r, far]).duplicate()
	var anim: Texture2D = load("res://assets/crowd/%s_bones.res" % r)
	var table: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://assets/crowd/%s_clips.json" % r))
	var sets: Dictionary = Motion.set_of(r); var rows := func(ks: Array) -> PackedVector3Array:
		return PackedVector3Array(ks.map(func(k): return Vector3(table[k]["row"], table[k]["frames"], 1.0 if (k as String).contains("cell_phone") else table[k]["stride"])))
	var means: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://assets/crowd/parts.json"))
	for i in mesh.get_surface_count():
		var part := mesh.surface_get_name(i).get_slice("_", 1)   # body, head or opacity
		var m := ShaderMaterial.new(); m.shader = load("res://shaders/crowd.gdshader")
		m.set_shader_parameter("anim", anim); m.set_shader_parameter("fine", far == "")
		m.set_shader_parameter("walks", rows.call(sets["walk"])); m.set_shader_parameter("stands", rows.call(sets["stand"] + [sets["cough"]]))
		m.set_shader_parameter("head_y", table["head_y"])
		m.set_shader_parameter("body", load("res://assets/people/%s_%s_color.%s" % [r, part, "png" if part == "opacity" else "jpg"]))
		m.set_shader_parameter("dress", 1.0 if part == "body" else 0.0)
		m.set_shader_parameter("parts", load("res://assets/crowd/%s_parts.png" % r))
		m.set_shader_parameter("mean_top", means[r]["top"]); m.set_shader_parameter("mean_low", means[r]["low"])
		m.set_shader_parameter("cut", 1.0 if part == "opacity" else 0.0)
		mesh.surface_set_material(i, m); mats.append(m)
	return mesh

## The close-up streets of a finished build.
func _apply_streets(r: Dictionary) -> void:
	var has := r.has("near_img")
	streets.set_meta("on", has)
	var nr: Vector4 = r["near_rect"] if has else Vector4(0.0, 0.0, 1.0, 0.0)
	ground.set_shader_parameter("near_rect", nr)
	var home := Terrain.at_home(r["anchor"])
	(get_child(0) as Node3D).position.y = road_y(home) / unit_m
	ground.set_shader_parameter("kerb", WALK_Y - road_y(home))
	marks.mesh = null; corners.mesh = null; lights.mesh = null
	var ls: Dictionary = r.get("signals", {})
	if not ls.is_empty():
		var la := []; la.resize(Mesh.ARRAY_MAX); la[Mesh.ARRAY_VERTEX] = ls["v"]; la[Mesh.ARRAY_NORMAL] = ls["n"]; la[Mesh.ARRAY_TEX_UV] = ls["uv"]; la[Mesh.ARRAY_TEX_UV2] = ls["foot"]; la[Mesh.ARRAY_COLOR] = ls["col"]
		var lm := ArrayMesh.new(); lm.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, la); lights.mesh = lm
	var cs: Dictionary = r.get("corners", {})
	if not cs.is_empty():
		var ca := []; ca.resize(Mesh.ARRAY_MAX); ca[Mesh.ARRAY_VERTEX] = cs["v"]; ca[Mesh.ARRAY_NORMAL] = cs["n"]; ca[Mesh.ARRAY_TEX_UV] = cs["uv"]; ca[Mesh.ARRAY_TEX_UV2] = cs["foot"]
		var cm := ArrayMesh.new(); cm.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, ca); corners.mesh = cm
		signmat.set_shader_parameter("names", ImageTexture.create_from_image(cs["img"]))
	var fc: Dictionary = r.get("facade", {})
	var by := Terrain.to_local(_way_mid(r)) / unit_m; var more := float(r.get("leg", 0.0)) * 0.25   # the middle of the person's walk
	for q in kit:
		var p := String(q).trim_suffix("-far"); var all: Array = fc.get(p, [[] as Array[Transform3D], PackedColorArray(), PackedColorArray()])
		var f := [[] as Array[Transform3D], PackedColorArray(), PackedColorArray()]
		for i in all[0].size():
			var o: Vector3 = all[0][i].origin; var fine: bool = not kit.has(p + "-far") or Vector2(o.x - by.x, o.z - by.z).length() * unit_m < Facade.FINE_R + more
			if fine == (q == p): for k in 3: f[k].append(all[k][i])
		var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.use_custom_data = true; mm.use_colors = true
		mm.mesh = kit_mesh[q]; mm.instance_count = f[0].size()
		for i in f[0].size(): mm.set_instance_transform(i, f[0][i]); mm.set_instance_color(i, f[1][i]); mm.set_instance_custom_data(i, f[2][i])
		kit[q].multimesh = mm
	if r.has("sign_img"):
		var tn := ImageTexture.create_from_image(r["sign_img"])
		for m in kit_mats: if m.get_shader_parameter("part_kind") == 7: m.set_shader_parameter("t_names", tn)
	if not has: return
	_taken = taken_by(r)
	for p in StreetNet.PROPS: props[p].multimesh = _multimesh(kit_mesh[p], r["props"][p], func(i): return Furniture.planter_look(i) if p == "planter" or p == "bike" else Color())
	var dark: Array[Transform3D] = []
	for p in UNDER:
		for t: Transform3D in r["props"][p]: dark.append(Transform3D(t.basis * Basis().scaled(Vector3(UNDER[p].x, 1.0, UNDER[p].y)), t.origin - t.basis.y * 0.153))
	for i in r["people_xf"].size():
		if r["people_cd"][i].g == 0.0: dark.append(r["people_xf"][i] * Transform3D(Basis().scaled(Vector3(0.75, 1.0, 0.65)), Vector3.ZERO))
	under.multimesh = _multimesh(Facade.shade_mesh(false), dark, func(_i): return Color())
	_near = [r["near_img"], r["near_rect"]]
	ground.set_shader_parameter("near_map", ImageTexture.create_from_image(r["near_img"]))
	carmat.set_shader_parameter("cabs", r["cabs"])
	ground.set_shader_parameter("paved", r["paved"]); ground.set_shader_parameter("slabs", r["slabs"])
	if (r["mark_v"] as PackedVector3Array).size() > 0:
		var arr := []; arr.resize(Mesh.ARRAY_MAX); arr[Mesh.ARRAY_VERTEX] = r["mark_v"]; arr[Mesh.ARRAY_COLOR] = r["mark_c"]
		var up := PackedVector3Array(); up.resize(r["mark_v"].size()); up.fill(Vector3.UP); arr[Mesh.ARRAY_NORMAL] = up
		var m := ArrayMesh.new(); m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr); marks.mesh = m
	lamps.multimesh = _multimesh(StreetNet.lamp_mesh(), r["lamps"], func(_i): return Color())
	var at := Terrain.to_local(_way_mid(r)) / unit_m
	_split([cmesh_fine, cmesh], parked, r["pxf"], r["pcd"], at, 1)
	var meshes := walkers.map(func(w): return w.get_meta("mesh"))
	_split(meshes, walkers, r["people_xf"], r["people_cd"], at, Street.RIGS.size(), int(Street.focus_pick(r["anchor"]).substr(1)))

## Deals instances out to kinds x (near, far) batches: the finer model where it can be seen to be finer.
## The middle of the stretch the person in view walks from r's anchor (stroll.gd: against the road's direction first).
static func _way_mid(r: Dictionary) -> Vector2: return r["anchor"] - (r.get("road_dir", Vector2.ZERO) as Vector2) * float(r.get("leg", 0.0)) * 0.5

func _split(meshes: Array, nodes: Array[MultiMeshInstance3D], xf: Array[Transform3D], cd: PackedColorArray, at: Vector3, kinds: int, not_near := -1) -> void:
	var tx := []; var tc := []
	for i in nodes.size(): tx.append([] as Array[Transform3D]); tc.append(PackedColorArray())
	for i in xf.size():
		var o := xf[i].origin; var run := xf[i].basis.z.normalized() * cd[i].a * 100.0 / unit_m if kinds > 1 else Vector3.ZERO
		var d := Geometry3D.get_closest_point_to_segment(at, o, o + run).distance_to(at) * unit_m
		var who := i % kinds
		if who == not_near and d < TWIN_R: who = (who + 1 + (i / kinds) % (kinds - 1)) % kinds   # no double of the person in view beside them
		var b := who + (0 if d < FINE_R else kinds)
		tx[b].append(xf[i]); tc[b].append(cd[i])
	for i in nodes.size():
		var c: PackedColorArray = tc[i]
		nodes[i].multimesh = _multimesh(meshes[i], tx[i], func(k): return c[k])
		nodes[i].custom_aabb = AABB(at - Vector3(400, 20, 400) / unit_m, Vector3(800, 60, 800) / unit_m)   # the shader moves them

const TOWN_MIN := 0.45     # town density above which a block is built up (ground.gdshaderinc TOWN_MIN)
## Whether the block at grid index (ci, cj) is town (buildings) or countryside (fields), by the same
## rule the ground shader paints with.
static func town_block(ci: int, cj: int) -> bool:
	return Terrain.urban(Terrain.ORIGIN + (Vector2(ci, cj) + Vector2(0.5, 0.5)) * B) > TOWN_MIN

const SEARCH_RINGS := 48   # blocks searched round a focus: 4 km north-south, 12 km east-west
## The block the street sits on for a focus at ground point f: the nearest block corner on land
## (and not in a park), so the person always stands on a real street. Keeps `keep` if none is near.
static func anchor_for(f: Vector2, keep: Vector2) -> Vector2:
	var n := nearest_street(f)
	return keep if n == Vector2.INF else n

## Search windows (grid centres) that found no street (open water). A search with the same centre
## looks at the same blocks, so its answer is reused; a moved window searches again.
static var _misses := {}
static var _misses_gen := -1   # the field the misses were found in (Terrain.generation)

## The nearest block corner with a street on land, in metres, or Vector2.INF if none lies within
## SEARCH_RINGS blocks. A miss is remembered, so repeated asks near open water cost nothing.
static func nearest_street(f: Vector2) -> Vector2:
	var ci := roundi(f.x / B.x); var cj := roundi(f.y / B.y)
	if _misses_gen != Terrain.generation: _misses.clear(); _misses_gen = Terrain.generation
	if _misses.has(Vector2i(ci, cj)): return Vector2.INF
	var best := Vector2.INF; var best_d := INF
	for r in SEARCH_RINGS:
		# Blocks are longer east-west, so keep going until no ring can be closer in metres.
		var near := maxf(float(r) - 0.5, 0.0) * B.y
		if near * near > best_d: break
		for c in _ring(r):
			var g := Vector2(ci + c.x, cj + c.y) * B
			if not street_ok(g): continue
			var d := g.distance_squared_to(f)
			if d < best_d: best_d = d; best = g
	if best == Vector2.INF:
		if _misses.size() >= 256: _misses.clear()
		_misses[Vector2i(ci, cj)] = true
	return best

## The grid offsets on the perimeter of ring r (Chebyshev distance r).
static func _ring(r: int) -> Array[Vector2i]:
	var out: Array[Vector2i] = []
	if r == 0: out.append(Vector2i.ZERO); return out
	for d in range(-r, r + 1):
		out.append(Vector2i(d, -r)); out.append(Vector2i(d, r))
	for d in range(-r + 1, r):
		out.append(Vector2i(-r, d)); out.append(Vector2i(r, d))
	return out

static func street_ok(g: Vector2) -> bool:
	var c := g + STREET_RECT.get_center()
	return Terrain.land(c) > 90.0 and Terrain.land(g + STREET_RECT.position) > 45.0 \
		and Terrain.land(g + STREET_RECT.end) > 45.0 and Terrain.park(c) < -0.05 \
		and Terrain.urban(c) > TOWN_MIN   # the modelled street is a town street

static func _block_rng(ci: int, cj: int, salt: int) -> RandomNumberGenerator:
	# Keyed by the block's index from home, so a moved field (Terrain.grid_off) keeps each block's look.
	var rng := RandomNumberGenerator.new(); rng.seed = hash([ci + Terrain.grid_off.x, cj + Terrain.grid_off.y, salt]); return rng

static func _box(v: PackedVector3Array, nrm: PackedVector3Array, uv: PackedVector2Array, uv2: PackedVector2Array, col: PackedColorArray,
		g0: Vector2, g1: Vector2, h: float, c: Color, unit_m: float, st: Dictionary) -> void:
	# Roofs carry their own block's style: colour in COLOR.rgb, its share in UV.x (building shader),
	# so styles meet block by block and nothing changes when the field is rebuilt elsewhere.
	var rc: Color = st["roof"]; var rk: float = st["roof_k"]
	var roof_c := Color(c.r * 0.45 + 0.02, c.g * 0.45 + 0.02, c.b * 0.45 + 0.02).lerp(rc, rk); roof_c.a = c.a
	# Corners in local units (x south, z west), from ground-space metres.
	var x0 := g0.y / unit_m; var x1 := g1.y / unit_m; var z0 := -g1.x / unit_m; var z1 := -g0.x / unit_m
	var hh := h / unit_m
	var quads := [
		[Vector3(x1, 0, z0), Vector3(x1, 0, z1), Vector3(x1, hh, z1), Vector3(x1, hh, z0), Vector3(1, 0, 0), g1.x - g0.x, 0.0],
		[Vector3(x0, 0, z1), Vector3(x0, 0, z0), Vector3(x0, hh, z0), Vector3(x0, hh, z1), Vector3(-1, 0, 0), g1.x - g0.x, 0.0],
		[Vector3(x1, 0, z1), Vector3(x0, 0, z1), Vector3(x0, hh, z1), Vector3(x1, hh, z1), Vector3(0, 0, 1), g1.y - g0.y, 0.0],
		[Vector3(x0, 0, z0), Vector3(x1, 0, z0), Vector3(x1, hh, z0), Vector3(x0, hh, z0), Vector3(0, 0, -1), g1.y - g0.y, 0.0],
		[Vector3(x0, hh, z0), Vector3(x1, hh, z0), Vector3(x1, hh, z1), Vector3(x0, hh, z1), Vector3(0, 1, 0), 1.0, 1.0],
	]
	for q in quads:
		var w: float = q[5]; var r: float = q[6]
		var uvs := [Vector2(0, 0), Vector2(w, 0), Vector2(w, h), Vector2(0, h)] if r == 0.0 else [Vector2(rk, 10), Vector2(rk, 10), Vector2(rk, 10), Vector2(rk, 10)]
		var fc := c if r == 0.0 else roof_c
		for k in [0, 1, 2, 0, 2, 3]:
			v.append(q[k]); nrm.append(q[4]); uv.append(uvs[k]); uv2.append(_uv2(r, (g0 + g1) * 0.5)); col.append(fc)

## UV2 of a building face: the building's ground centre, with roofs lifted 1e7 m in y (the
## building shader takes the roof flag back off, ~1 m precision, plenty for the outbreak front).
static func _uv2(roof: float, centre: Vector2) -> Vector2:
	return Vector2(centre.x, centre.y + 1.0e7 * roof)

const FARM_P := 0.07   # share of countryside blocks with a farmstead
## A farmstead in a countryside block: a house and a barn set back from the road, in the local
## style's colours. Seeded by the block, like the town houses.
static func _farmstead(v: PackedVector3Array, nrm: PackedVector3Array, uv: PackedVector2Array, uv2: PackedVector2Array, col: PackedColorArray,
		ci: int, cj: int, o: Vector2, hole: Rect2, st: Dictionary, unit_m: float) -> void:
	var rng := _block_rng(ci, cj, 73)
	if rng.randf() >= FARM_P: return
	var x := rng.randf_range(20.0, B.x - 70.0); var y := rng.randf_range(16.0, 30.0)
	var house: Color = st["house"]; var barn: Color = st["barn"]
	house = house.lightened(rng.randf_range(0.0, 0.1)); house.a = rng.randf()
	barn = barn.lightened(rng.randf_range(0.0, 0.1)); barn.a = rng.randf()
	var parts := [[o + Vector2(x, y), Vector2(11.0, 9.0), rng.randf_range(6.5, 8.0), house],
		[o + Vector2(x + 22.0, y + rng.randf_range(-4.0, 6.0)), Vector2(rng.randf_range(24.0, 34.0), 14.0), rng.randf_range(8.0, 10.5), barn]]
	for pt in parts:
		var g0: Vector2 = pt[0]; var g1: Vector2 = g0 + (pt[1] as Vector2)
		var m := (g0 + g1) * 0.5
		if Terrain.land(m) < 45.0 or Terrain.park(m) > -0.03: continue
		if hole.grow(4.0).intersects(Rect2(g0, g1 - g0)): continue
		_box(v, nrm, uv, uv2, col, g0, g1, pt[2], pt[3], unit_m, st)

## The building style of the block whose north-west corner is o, from where that block stands.
static func block_style(o: Vector2) -> Dictionary:
	var ll := Terrain.lat_lon(o + B * 0.5)
	return BuildingStyle.STYLES[BuildingStyle.name_for(ll.x, ll.y)]

## Everything the city draws round anchor c, as plain arrays: runs on a worker thread, so it
## touches no nodes. Each block has its own seed (buildings, trees, cars) and so does not depend on
## where the build is centred.
## snap: away from home the street may move onto a real street (not while the street is in view).
static func generate(c: Vector2, unit_m: float, tiles := {}, snap := true) -> Dictionary:
	if not tiles.is_empty():
		var need := osm_need(c)
		if need.all(func(t): return tiles.has(t)): return _generate_osm(c, unit_m, tiles, need, snap)
	var out := {"anchor": c}
	var hole := street_hole(c)
	# Buildings, each block in the local style of where it stands (brick row houses at home).
	out["style"] = BuildingStyle.name_for(Terrain.lat, Terrain.lon)
	var v := PackedVector3Array(); var nrm := PackedVector3Array(); var uv := PackedVector2Array()
	var uv2 := PackedVector2Array(); var col := PackedColorArray()
	var R := RADIUS_M
	for cj in range(floori((c.y - R - Terrain.ORIGIN.y) / B.y), ceili((c.y + R - Terrain.ORIGIN.y) / B.y)):
		for ci in range(floori((c.x - R - Terrain.ORIGIN.x) / B.x), ceili((c.x + R - Terrain.ORIGIN.x) / B.x)):
			var o := Terrain.ORIGIN + Vector2(ci, cj) * B
			if (o + B * 0.5).distance_to(c) > R: continue
			var st: Dictionary = block_style(o)
			var tints: Array = st["walls"]
			var hr: Vector2 = st["h"]; var thr: Vector2 = st["tall_h"]; var tall_p: float = st["tall"]
			if not town_block(ci, cj):
				_farmstead(v, nrm, uv, uv2, col, ci, cj, o, hole, st, unit_m)
				continue
			var rng := _block_rng(ci, cj, 72)
			var tall_block := rng.randf() < tall_p
			for row in 2:
				var x := 9.0
				while x < B.x - 15.0:
					var wdt := 13.0 if not tall_block else rng.randf_range(18.0, 30.0)
					var dep := rng.randf_range(17.0, 21.0) if not tall_block else 22.0
					var y0 := 8.0 if row == 0 else B.y - 8.0 - dep
					var g0 := o + Vector2(x, y0); var g1 := g0 + Vector2(wdt - 0.15, dep)
					x += wdt
					var h := rng.randf_range(hr.x, hr.y) if not tall_block else rng.randf_range(thr.x, thr.y)
					var t: Color = tints[rng.randi() % tints.size()]
					t = t.lightened(rng.randf_range(-0.0, 0.12)); t.a = rng.randf()
					var m := (g0 + g1) * 0.5
					if Terrain.land(m) < 45.0 or Terrain.park(m) > -0.03: continue
					if hole.grow(4.0).intersects(Rect2(g0, g1 - g0)): continue
					_box(v, nrm, uv, uv2, col, g0, g1, h, t, unit_m, st)
	out["bv"] = v; out["bn"] = nrm; out["buv"] = uv; out["buv2"] = uv2; out["bc"] = col
	# Trees: street trees on both kerbs of each block's north street, a few in the back yards.
	var txf: Array[Transform3D] = []; var trnd := PackedFloat32Array()
	R = TREE_R
	for cj in range(floori((c.y - R - Terrain.ORIGIN.y) / B.y), ceili((c.y + R - Terrain.ORIGIN.y) / B.y)):
		for ci in range(floori((c.x - R - Terrain.ORIGIN.x) / B.x), ceili((c.x + R - Terrain.ORIGIN.x) / B.x)):
			var o := Terrain.ORIGIN + Vector2(ci, cj) * B
			var rng := _block_rng(ci, cj, 7)
			var spots: Array[Vector2] = []
			for side in [-6.0, 6.0]:
				var x := rng.randf_range(10.0, 16.0)
				while x < B.x - 10.0:
					if rng.randf() > 0.18: spots.append(o + Vector2(x, side + rng.randf_range(-0.3, 0.3)))
					x += rng.randf_range(7.0, 10.0)
			var kerb := spots.size()
			for k in 7:
				spots.append(o + Vector2(rng.randf_range(12.0, B.x - 12.0), rng.randf_range(32.0, 52.0)))
			var town := town_block(ci, cj)
			for si in spots.size():
				var g := spots[si]
				var s := rng.randf_range(0.75, 1.25); var sy := rng.randf_range(0.9, 1.2)
				var turn := rng.randf() * TAU; var rnd := rng.randf()
				if g.distance_to(c) > R or Terrain.land(g) < 30.0 or hole.grow(2.0).has_point(g): continue
				if not town and si < kerb: continue   # countryside: no kerbs, just trees in the fields
				var bs := Basis(Vector3.UP, turn).scaled(Vector3(s, s * sy, s) / unit_m)
				txf.append(Transform3D(bs, Terrain.to_local(g) / unit_m)); trnd.append(rnd)
	out["txf"] = txf; out["trnd"] = trnd
	# Traffic: cars drive one block at a time along every street and avenue, both directions.
	var cxf: Array[Transform3D] = []; var cd := PackedColorArray()
	R = CAR_R
	for cj in range(floori((c.y - R - Terrain.ORIGIN.y) / B.y), ceili((c.y + R - Terrain.ORIGIN.y) / B.y)):
		for ci in range(floori((c.x - R - Terrain.ORIGIN.x) / B.x), ceili((c.x + R - Terrain.ORIGIN.x) / B.x)):
			var o := Terrain.ORIGIN + Vector2(ci, cj) * B
			var rng := _block_rng(ci, cj, 11)
			var town := town_block(ci, cj)
			# Street along the block's north edge (east-west), then the avenue on its west edge.
			for seg in [[o, Vector2(1, 0), B.x], [o, Vector2(0, 1), B.y]]:
				var a: Vector2 = seg[0]; var d: Vector2 = seg[1]; var len: float = seg[2]
				for dirn in [1.0, -1.0]:
					var n := 2 if len > 100.0 else 1
					for k in n:
						var skip := rng.randf() < 0.3
						var cc := Color(rng.randf(), rng.randf_range(7.0, 12.0) / 20.0, rng.randf(), len / 400.0)
						if skip: continue
						# Countryside: only the country roads (every 4th avenue, every 9th street) carry cars.
						if not town and not (posmod(ci + Terrain.grid_off.x, 4) == 0 if d.y > 0.0 else posmod(cj + Terrain.grid_off.y, 9) == 0): continue
						var side: Vector2 = Vector2(-d.y, d.x) * 1.9 * dirn   # drive on the right
						var start: Vector2 = a + side + (d * len if dirn < 0.0 else Vector2.ZERO)
						var mid: Vector2 = start + d * dirn * len * 0.5
						if mid.distance_to(c) > R or Terrain.land(mid) < 20.0: continue
						if hole.grow(8.0).intersects(Rect2(a - Vector2(5, 5), d * len + Vector2(10, 10))): continue
						# Ground (east, south) -> local (+X south, +Z west); the car's +X points along its travel.
						var gd: Vector2 = d * dirn
						var fwd := Vector3(gd.y, 0.0, -gd.x)
						var bs := Basis(fwd, Vector3.UP, fwd.cross(Vector3.UP)).scaled(Vector3.ONE / unit_m)
						cxf.append(Transform3D(bs, Terrain.to_local(start) / unit_m + Vector3(0, -1.05 / unit_m, 0)))
						cd.append(cc)
	out["cxf"] = cxf; out["cd"] = cd
	return out

## Swaps in a finished build (main thread).
func _apply(r: Dictionary) -> void:
	_searched_f = Vector2.INF   # the anchor moved: the next stream search starts afresh
	var arr := []; arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = r["bv"]; arr[Mesh.ARRAY_NORMAL] = r["bn"]; arr[Mesh.ARRAY_TEX_UV] = r["buv"]
	arr[Mesh.ARRAY_TEX_UV2] = r["buv2"]; arr[Mesh.ARRAY_COLOR] = r["bc"]
	var bh: PackedVector2Array = r.get("bh", PackedVector2Array())
	if bh.is_empty(): bh.resize(r["bv"].size()); bh.fill(Vector2(20.0, 12.0))   # the generated town: about the height of its rows
	arr[Mesh.ARRAY_CUSTOM0] = bh.to_byte_array().to_float32_array()
	var m := ArrayMesh.new()
	if (r["bv"] as PackedVector3Array).size() > 0: m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr, [], {}, Mesh.ARRAY_CUSTOM_RG_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT)
	buildings.mesh = m
	var tn := [[] as Array[Transform3D], [] as Array[Transform3D]]; var tr := [[], []]; var ta := Terrain.to_local(r["anchor"]) / unit_m
	for i in (r["txf"] as Array).size():
		var k := 0 if r["txf"][i].origin.distance_to(ta) * unit_m < TREE_FINE else 1
		tn[k].append(r["txf"][i]); tr[k].append(r["trnd"][i])
	trees.multimesh = _multimesh(tree_mesh, tn[0], func(i): return Color(tr[0][i], 0, 0, 0))
	trees_far.multimesh = _multimesh(tree_far, tn[1], func(i): return Color(tr[1][i], 0, 0, 0))
	cars.multimesh = _multimesh(cmesh, r["cxf"], func(i): return r["cd"][i])
	built_anchor = r["anchor"]; built_req = r.get("req", built_anchor)
	_mesh_off = Vector3.ZERO; _stale = false
	_apply_streets(r); _place()
	built_osm = r.get("osm", false)
	built_houses = _count_houses(r["buv2"]) if built_osm else 0
	built_street = r.get("street", street_ok(built_anchor))
	_snap_owed = r.get("snap_owed", false)
	_osm_rect = r.get("osm_rect", Vector4(0.0, 0.0, 1.0, 0.0))
	var st: Texture2D = ImageTexture.create_from_image(r["osm_img"]) if r.has("osm_img") else null
	if st: ground.set_shader_parameter("g_osm", st)
	ground.set_shader_parameter("g_osm_rect", _osm_rect)
	if rig and rig.earth: rig.earth.set_streets(st, _osm_rect)
	if rig: rig.anchor_g = built_anchor; rig.anchor_ok = built_street; rig.walk_lim = r.get("walk_lim", Vector2(INF, INF)); rig.road_dir = r.get("road_dir", Vector2(1, 0)); rig.leg = float(r.get("leg", 0.0))
	roofs = r.get("tops", PackedFloat32Array()); roofs_at = r["anchor"]
	builds += 1

var _near := []   # the kerb map and its place, for asking what is at a spot

## Where the props and the people who stand still are, as ground points, from what a build made.
func taken_by(r: Dictionary) -> PackedVector2Array:
	var out := PackedVector2Array(); var add := func(t: Transform3D) -> void: out.append(Vector2(-t.origin.z, t.origin.x) * unit_m)
	for k in r["props"]: for t in r["props"][k]: add.call(t)
	for i in r["people_xf"].size(): if r["people_cd"][i].g == 0.0: add.call(r["people_xf"][i])
	return out

## Whether ground point g is clear of what stands on the pavement (things and people) by r metres.
func room_at(g: Vector2, r: float) -> bool: return StreetNet._apart(g, _taken, r)

## Metres from the nearest kerb at ground point g (negative in a roadway), INF where no street is mapped close by.
func kerb_at(g: Vector2) -> float:
	if _near.is_empty() or not streets.get_meta("on", false): return INF
	var im: Image = _near[0]; var r: Vector4 = _near[1]
	var q := (g - Vector2(r.x, r.y)) / r.z * im.get_width()
	if q.x < 0.0 or q.y < 0.0 or q.x >= im.get_width() or q.y >= im.get_height(): return INF
	return im.get_pixel(int(q.x), int(q.y)).r

## Puts the drawn city where it belongs: moved with a re-centred field, and sliding under the focus person's walk.
func _place() -> void:
	var o := _mesh_off + slide / unit_m
	for n in [buildings, trees, trees_far, cars, streets] + kit.values(): n.position = o
	var g: Node3D = get_child(0)
	g.position.x = slide.x / unit_m; g.position.z = slide.z / unit_m

static func _multimesh(mesh: Mesh, xf: Array[Transform3D], custom: Callable) -> MultiMesh:
	var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.use_custom_data = true
	mm.mesh = mesh; mm.instance_count = xf.size()
	for i in xf.size():
		mm.set_instance_transform(i, xf[i]); mm.set_instance_custom_data(i, custom.call(i))
	return mm

## How many separate buildings a build drew (every vertex carries its building's ground centre), up to TOWN.
static func _count_houses(uv2: PackedVector2Array) -> int:
	var seen := {}
	for i in range(0, uv2.size(), 3):
		seen[Vector2(uv2[i].x, fposmod(uv2[i].y + 5.0e6, 1.0e7))] = true
		if seen.size() >= TOWN: break
	return seen.size()

## Builds round the focus at once (start-up flags that place the focus away from the start).
## The terrain field moved (zoom_rig._use_terrain): forget searches made on the old field, give
## the ground its block offset, and build round the focus at once.
## A build is running (the rig holds terrain swaps for it; the shot runner waits for it).
func busy() -> bool:
	return _task >= 0

## Collects a finished build, whether or not the city is in view (zoom_rig calls it every frame).
func poll() -> void:
	if _task >= 0 and WorkerThreadPool.is_task_completed(_task): _finish_task()

## Called with the old field still in place: a running build must not read the field mid-swap.
func before_terrain_swap() -> void:
	_finish_task()

func terrain_moved() -> void:
	_finish_task()
	_misses.clear(); _searched_f = Vector2.INF
	ground.set_shader_parameter("g_grid", Terrain.grid_off_mod()); ground.set_shader_parameter("g_road", Terrain.road_off())
	built_anchor = rig.anchor_g   # already moved with the field
	var s: Vector2 = rig.terrain_shift
	if s == Vector2.ZERO: built_street = street_ok(built_anchor); _snap_owed = false   # a globe jump: another place
	rig.anchor_ok = built_street
	# Until the rebuild lands the drawn city still sits at old-field coordinates (old = new + shift).
	_mesh_off += Vector3(-s.y, 0.0, s.x) / unit_m
	_place()
	# After a globe jump the drawn city belongs to another place: hide it until the new one lands.
	_stale = s == Vector2.ZERO
	_osm_rect.x -= s.x; _osm_rect.y -= s.y
	if _stale: _osm_rect.w = 0.0
	var nr: Vector4 = ground.get_shader_parameter("near_rect")
	ground.set_shader_parameter("near_rect", Vector4(nr.x - s.x, nr.y - s.y, nr.z, 0.0 if _stale else nr.w))
	ground.set_shader_parameter("g_osm_rect", _osm_rect)
	if rig.earth: rig.earth.set_streets(null, _osm_rect)
	# The street search and the build run on a worker, off the frame that swapped the field.
	var f := Vector2(rig.world_e, -rig.world_n); var keep := built_anchor; var um := unit_m; var tl := osm.duplicate()
	_task = WorkerThreadPool.add_task(func(): var c := anchor_for(f, keep); _task_anchor = c; _result = generate(c, um, tl), true)

func rebuild_now() -> void:
	_finish_task()
	_apply(generate(anchor_for(Vector2(rig.world_e, -rig.world_n), built_anchor), unit_m, osm.duplicate()))

## Makes sure the street anchor serves a focus at ground point f before the reach clamp closes in
## on it (zoom_rig._settle_anchor): finishes a pending rebuild, then builds at once round f if the
## anchor is still out of reach. Only a fast zoom from far away gets here; it costs one ~0.1 s build.
## Returns false only when there is no street near f (open water): the rig then holds the zoom
## above the street scales instead of pulling the focus back to the old anchor. When a street is
## found, the rig's reach clamp brings the focus onto it.
func settle_anchor(f: Vector2, reach: float) -> bool:
	settle_waiting = false
	if _task >= 0:
		if not WorkerThreadPool.is_task_completed(_task): settle_waiting = true; return false   # hold the zoom until it lands
		_finish_task()
	# Coming down onto a street drawn without map data that is due here: wait for the data (a
	# little while, DIVE_WAIT_MS), so the street is put on a real road rather than a made-up one.
	# A street the player is already on is never moved.
	var can_wait: bool = wants_map and not _osm_off and not Terrain.at_home(f) and not (rig != null and rig.L < 3.05)
	var map_due: bool = can_wait and not built_osm   # the street in reach was drawn without map data
	# A mapped street may lie SNAP_R from where it was asked for: the view slides over to it, however
	# fast the zoom, rather than starting another build round the spot it is passing.
	var near_r := maxf(reach, SNAP_R + 50.0) if built_osm else reach
	if f.distance_to(built_anchor) <= near_r and built_street and not map_due: return true
	if can_wait and not _tiles_in(focus_q(f)):   # before any refusal: the map may hold a road the town lacks
		if _dive_since < 0 or focus_q(f) != focus_q(_dive_f): _dive_since = Time.get_ticks_msec(); _dive_f = f   # a new spot: wait for its map
		if _dive_waiting(): settle_waiting = true; return false
	else: _dive_since = -1
	var c := _search_centre(f, nearest_street(f))
	if c == Vector2.INF: return false
	# A street drawn without map data whose tiles are now all in is rebuilt from the map.
	var remap: bool = map_due and osm_need(c).all(func(t): return osm.has(t))
	if not remap:
		if map_due and f.distance_to(built_anchor) <= reach and built_street and c == built_req: return true
		if c == built_anchor or c == built_req: return built_street   # the map may have found no street here
	if osm_need(c).all(func(t): return osm.has(t)):
		# A build from map data takes long enough to stall the zoom: it runs on the worker and the
		# zoom holds above the street until it lands.
		_task_anchor = c; _streamed = false; _refresh = false; _settling = true; settle_waiting = true
		var um := unit_m; var tl := osm.duplicate()
		_task = WorkerThreadPool.add_task(func(): _result = generate(_task_anchor, um, tl), true)
		return false
	_apply(generate(c, unit_m, osm.duplicate()))
	return built_street

## Focus f on a 100 m grid: where a build at the focus is asked for (and its tiles loaded).
static func focus_q(f: Vector2) -> Vector2: return (f / 100.0).round() * 100.0

## A build is running: a settle that returned false is waiting, not refused.
func pending() -> bool: return (_task >= 0 and not WorkerThreadPool.is_task_completed(_task)) or _dive_waiting()

## Waiting for a dive's map tiles: until they are in (or known missing), at most DIVE_WAIT_MS.
func _dive_waiting() -> bool:
	return _dive_since >= 0 and Time.get_ticks_msec() - _dive_since < DIVE_WAIT_MS and not _tiles_in(focus_q(_dive_f))

## Every tile a build at c needs is decoded or known missing.
func _tiles_in(c: Vector2) -> bool: return osm_need(c).all(func(t): return osm.has(t) or osm_bad.has(t))

## Where a build round focus f should be asked for: the generated town search's answer c, or,
## when the map data round f is in and c is far from it, f itself (on a 100 m grid, so a still
## view asks for the same place), where the map's own roads give the street.
func _search_centre(f: Vector2, c: Vector2) -> Vector2:
	if c != Vector2.INF and c.distance_to(f) <= REBUILD_NEAR: return c
	var fq := focus_q(f)
	if osm_need(fq).all(func(t): return osm.has(t)): return fq
	return c

## Waits for a running rebuild and applies it.
func _finish_task() -> void:
	if _task < 0: return
	WorkerThreadPool.wait_for_task_completion(_task); _task = -1
	var streamed := _streamed; var settling := _settling; _refresh = false; _streamed = false; _settling = false
	# A streamed build that would move the drawn street, landing after the player zoomed onto it:
	# drop it. Zooming back out searches again (a map-data refresh is redone in place next frame).
	var moves: bool = _result.get("anchor", built_anchor) != built_anchor
	var on_street: bool = rig != null and rig.L < 3.05 and built_street \
		and Vector2(rig.world_e_t, -rig.world_n_t).distance_to(built_anchor) <= rig.world_reach(rig.L_target) + 1.0
	# A settle build is for a zoom still held above the street; once the player has gone on (into
	# the drawn street, or back out), it is no longer wanted.
	var unwanted: bool = settling and rig != null and rig._resume_L == INF
	var held: bool = settling and rig != null and rig._resume_L < INF   # a dive is waiting for this very build
	if moves and rig and not held and ((rig.L < 3.05 and (streamed or on_street)) or unwanted):
		_result = {}; _searched_f = Vector2.INF; return
	_apply(_result)

func _exit_tree() -> void:
	if _task >= 0: WorkerThreadPool.wait_for_task_completion(_task); _task = -1
	for j in _dec_jobs: WorkerThreadPool.wait_for_task_completion(j[0])
	_dec_jobs.clear()

## Starts a rebuild round a new anchor when the focus has travelled away from the current one.
func _stream(l: float) -> void:
	if _task >= 0:
		if WorkerThreadPool.is_task_completed(_task): _finish_task()
		return
	if rig.terrain_building(): return   # a field swap is coming; it waits for city builds to finish
	# The map data for the drawn city has come in: rebuild it from the real place, same anchor.
	# Below L 3.05 the street is in view, so it stays where it is (no snap).
	if (not built_osm or (_snap_owed and l >= 3.05)) and not _stale and l <= (6.0 if _diving else 4.6) and osm_need(built_anchor).all(func(t): return osm.has(t)):
		_task_anchor = built_anchor; _searched_f = Vector2.INF; _refresh = true; _streamed = true
		var um0 := unit_m; var tl0 := osm.duplicate(); var sn := l >= 3.05
		_task = WorkerThreadPool.add_task(func(): _result = generate(_task_anchor, um0, tl0, sn), true)
		return
	if l > (5.9 if _diving else 4.3) or l < 3.05: return   # on the way in, the town is ready before it can be seen; buildings are not drawn above 4.2; below 3.05 the street is in view
	var f := Vector2(rig.world_e, -rig.world_n)
	var far := f.distance_to(built_anchor)
	if far < (REBUILD_FAR if l > 3.3 else REBUILD_NEAR): return
	if f.distance_to(_searched_f) < 100.0 and osm_gen == _searched_gen: return   # searched here already, nothing new since
	_searched_f = f; _searched_gen = osm_gen
	var c := _search_centre(f, anchor_for(f, built_anchor))
	if c == built_anchor or c == built_req: return   # the drawn build already answers this request
	_task_anchor = c; _streamed = true
	var um := unit_m; var tl := osm.duplicate()
	_task = WorkerThreadPool.add_task(func(): _result = generate(_task_anchor, um, tl), true)

## One street tree, 7 m tall: the wood of a modelled tree (fine) or a plain trunk, and cards of its
## photographed leaves where its leaves grow. COLOR.g marks the crown, COLOR.r the trunk's own bark.
func _tree_mesh(fine := true) -> ArrayMesh:
	const K := 1.55
	var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	if fine:
		var root: Node = load("res://assets/kit/tree.glb").instantiate()
		var wood: Mesh = Street._first_mesh(root).mesh
		for s in wood.get_surface_count():
			var a := wood.surface_get_arrays(s); var bark := Color(1.0 if wood.surface_get_material(s).resource_name.ends_with("trunk") else 0.0, 0, 0)
			for i in a[Mesh.ARRAY_INDEX]:
				st.set_color(bark); st.set_normal(a[Mesh.ARRAY_NORMAL][i]); st.set_uv(a[Mesh.ARRAY_TEX_UV][i]); st.add_vertex(a[Mesh.ARRAY_VERTEX][i] * K)
		root.free()
	else:
		st.set_uv(Vector2.ZERO)
		var trunk := CylinderMesh.new(); trunk.top_radius = 0.07; trunk.bottom_radius = 0.13; trunk.height = 3.8; trunk.radial_segments = 5; trunk.rings = 0
		add_prim(st, trunk, Transform3D(Basis(), Vector3(0, 1.9, 0)), Color(1, 0, 0))
	var places: Array = JSON.parse_string(FileAccess.get_file_as_string("res://assets/kit/tree_places.json"))
	var rng := RandomNumberGenerator.new(); rng.seed = 72
	var mid := Vector3.ZERO
	for q in places: mid += Vector3(q[0], q[1], q[2]) * K / places.size()
	for i in places.size():
		if not fine and i % 3 > 0: continue
		var p := Vector3(places[i][0], places[i][1], places[i][2]) * K
		var n := (p - mid + Vector3(0, 0.6, 0)).normalized(); var size := rng.randf_range(0.7, 0.95) * (1.0 if fine else 1.45)
		var cell := Vector2(rng.randi() % 2, rng.randi() % 2) * 0.5; var yaw := rng.randf() * TAU
		for k in 2:
			var bs := Basis(Vector3.UP, yaw + k * PI * 0.5) * Basis(Vector3.RIGHT, rng.randf_range(-0.6, 0.6))
			for c in [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]:
				st.set_color(Color(0, 1, fposmod(i * 0.618 + k * 0.37, 1.0))); st.set_normal(n)   # blue: when this spray goes as the tree makes way
				st.set_uv(cell + Vector2(c[0] * 0.25 + 0.25, 0.25 - c[1] * 0.25))
				st.add_vertex(p + bs * Vector3(c[0], c[1], 0) * size)
	st.index()
	return st.commit()

func update(l: float, _view_m: float, px_m: float, a: float) -> void:
	if absf(l - _last_l) > 1.0e-4: _diving = l < _last_l
	_last_l = l
	_osm_pump(l)
	_stream(l)
	if rig and rig._resume_L == INF and rig.L_target > 3.0: _dive_since = -1   # the dive was given up: a new one waits afresh
	if built_osm and visible and not _stale: OsmTiles.drawn_frame = Engine.get_process_frames()
	ground.set_shader_parameter("px_m", px_m); ground.set_shader_parameter("g_outbreak", rig.outbreak)
	# Real ground (earth_level) replaces the painted plate down to the streets, and only what is
	# really there stands on it: the generated city never shows first and then swaps for the mapped one.
	var real: float = rig.earth_covers(l) if rig else 0.0
	var pa := smoothstep(hi, hi - 0.35, l) * (1.0 - real * lerpf(1.0, smoothstep(3.05, 3.4, l), _grown))
	ground.set_shader_parameter("alpha", pa); get_child(0).visible = pa > 0.0
	_grown = move_toward(_grown, 1.0 if real < 0.5 or built_houses >= TOWN else 0.0, get_process_delta_time() * 1.6)
	bmat.set_shader_parameter("px_m", px_m); bmat.set_shader_parameter("outbreak", rig.outbreak)
	var ob := Terrain.far_ground_of(rig.ob_lat, rig.ob_lon)
	ground.set_shader_parameter("g_ob", ob); bmat.set_shader_parameter("ob_g", ob)
	var pr: float = maxf(rig.vax_k, rig.mask_k * 0.6)
	bmat.set_shader_parameter("protect", pr); ground.set_shader_parameter("g_protect", pr)
	var ba := smoothstep(4.2, 3.7, l) if _grown > 0.0 else 0.0
	buildings.scale.y = maxf(smoothstep(0.0, 1.0, _grown), 0.001)   # they rise out of the ground
	buildings.visible = ba > 0.0 and not _stale
	bmat.set_shader_parameter("alpha", ba)
	var tg := smoothstep(3.5, 3.0, l) * _grown
	trees.visible = tg > 0.0 and not _stale; trees_far.visible = trees.visible
	var fa := smoothstep(2.65, 2.5, l) * _grown
	for p in kit: kit[p].visible = fa > 0.0 and buildings.visible
	var foc := Vector2(rig.world_e, -rig.world_n) - built_anchor if rig else Vector2.ZERO
	for m in kit_mats:
		m.set_shader_parameter("alpha", fa); m.set_shader_parameter("focus_r", foc)
		for k in ["near_cut", "near_low", "sight", "cam_g"]: m.set_shader_parameter(k, bmat.get_shader_parameter(k))
	tmat.set_shader_parameter("grow", tg)
	tmat.set_shader_parameter("near_cut", smoothstep(2.0, 1.6, l))
	for m in [lampmat, signmat, lightmat]: m.set_shader_parameter("near_cut", smoothstep(2.0, 1.6, l))
	if rig and rig.cam and rig.cam.is_inside_tree():
		for m in [tmat, lampmat, signmat, lightmat]: m.set_shader_parameter("cam_xz", Vector2(rig.cam.global_position.x, rig.cam.global_position.z))
	# Buildings between the camera and a walker on the street are left out (not while a re-centred
	# field is being rebuilt round a moved mesh: the focus would be in the wrong frame).
	bmat.set_shader_parameter("near_cut", smoothstep(2.95, 2.7, l) * (1.0 - rig.open_view() * rig.street_k(l)) if rig and _mesh_off == Vector3.ZERO else 0.0)
	bmat.set_shader_parameter("near_low", smoothstep(2.05, 1.8, l) * (1.0 - rig.open_view()) if rig and _mesh_off == Vector3.ZERO else 0.0)
	if rig and l < 3.0 and _mesh_off == Vector3.ZERO:
		var yw: float = rig.view_yaw()
		bmat.set_shader_parameter("sight", Vector2(tan(deg_to_rad(rig.pitch_for(l))), minf(0.3 * pow(10.0, l), 14.0)))
		bmat.set_shader_parameter("focus_g", Vector2(rig.world_e, -rig.world_n))
		bmat.set_shader_parameter("cam_g", Vector2(-sin(yw), cos(yw)))
	var cg := smoothstep(3.3, 2.8, l) * _grown
	cars.visible = cg > 0.0 and not _stale
	carmat.set_shader_parameter("grow", cg)
	slide = (rig.stroll_off if rig else Vector3.ZERO) * smoothstep(3.0, 2.4, l)
	_place()
	tmat.set_shader_parameter("base_k", trees.global_transform.basis.get_scale().y / unit_m if trees.is_inside_tree() else 0.0)
	var sg := smoothstep(3.1, 2.75, l) * _grown
	streets.visible = sg > 0.0 and not _stale and streets.get_meta("on", false)
	markmat.set_shader_parameter("alpha", sg)
	for w in walkers.size(): walkers[w].visible = l < (2.6 if w < Street.RIGS.size() else 2.5)
	if rig and rig.cam and rig.cam.is_inside_tree():   # whoever passes right in front of the camera fades out of the way
		for m in crowd_mats: m.set_shader_parameter("eye", rig.cam.global_position); m.set_shader_parameter("eye_d", rig.cam.global_position.length())
	for m in crowd_mats:
		m.set_shader_parameter("grow", smoothstep(2.5, 2.2, l)); m.set_shader_parameter("outbreak", rig.outbreak_local); m.set_shader_parameter("protect", pr)
		m.set_shader_parameter("masks", rig.mask_k); m.set_shader_parameter("vaxed", rig.vax_k * 0.3)
	for p in kit: kit[p].cast_shadow = buildings.cast_shadow if not p.ends_with("-far") else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF   # further off the walls' own shadow is enough
	trees.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if l < 2.4 else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	buildings.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if l < 3.75 else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF

# --- Real places: OpenStreetMap ------------------------------------------------------------------

## The ground-space hole left for the hand-built street round anchor c: the whole block at home
## (its own row houses and shops stand there), only the roadway anywhere else.
static func street_hole(c: Vector2) -> Rect2:
	var r := STREET_RECT if Terrain.at_home(c) else ROAD_RECT
	return Rect2(r.position + c, r.size)

## The map tiles a build round anchor c needs.
## The tiles a build round c needs: its radius plus the distance its street may move (SNAP_R).
static func osm_need(c: Vector2) -> Array[Vector2i]:
	var r := RADIUS_M + SNAP_R
	var x0 := INF; var x1 := -INF; var y0 := INF; var y1 := -INF
	var llc := Terrain.lat_lon(c); var tc := OsmTiles.tile_of(llc.x, llc.y); var n := 1 << OsmTiles.Z
	for k in 8:   # the padded square's corners and edge midpoints, in the field's own projection
		var ll := Terrain.lat_lon(c + Vector2(r, 0.0).rotated(k * PI / 4.0) * (1.4143 if k % 2 == 1 else 1.0))
		var t := OsmTiles.tile_of(ll.x, ll.y)
		var tx := tc.x + wrapi(t.x - tc.x + n / 2, 0, n) - n / 2   # unwrapped across the 180th meridian
		x0 = minf(x0, tx); x1 = maxf(x1, tx); y0 = minf(y0, t.y); y1 = maxf(y1, t.y)
	var out: Array[Vector2i] = []
	for ty in range(int(y0), int(y1) + 1):
		for tx in range(int(x0), int(x1) + 1): out.append(Vector2i(wrapi(tx, 0, 1 << OsmTiles.Z), ty))
	return out

static var _gcache := {}            # tile -> [Terrain.generation, to_ground result]
static var _gmutex := Mutex.new()
## A tile's features in ground metres, kept until the field moves.
static func _ground_tile(t: Vector2i, d: Dictionary) -> Dictionary:
	_gmutex.lock()
	var hit: Array = _gcache.get(t, [])
	_gmutex.unlock()
	if not hit.is_empty() and hit[0] == Terrain.generation: return hit[1]
	var g := OsmTiles.to_ground(t, d)
	_gmutex.lock()
	if _gcache.size() > 24: _gcache.clear()
	_gcache[t] = [Terrain.generation, g]
	_gmutex.unlock()
	return g

const SNAP_R := 400.0   # the street is put on a real street within this of where it was asked for
## The anchor that puts the hand-built road (east-west) on the nearest real street running within
## about 20 degrees of east-west along a stretch that holds the whole street model; c itself if none is within SNAP_R.
static func _osm_anchor(c: Vector2, grounds: Array) -> Vector2:
	return _osm_snap(c, grounds)[0]

## [anchor, walk limits]: _osm_anchor's anchor, and how far (m) the mapped street runs straight
## west (x) and east (y) of it, which the walk keeps to. Limits are INF when nothing snapped.
## A building's seed from the point it is keyed by: a cut building's key (shared by its pieces,
## rounded to 10 m so the tiles' tiny rounding differences agree), else its first corner.
static func piece_seed(p: Vector2, cut: bool) -> int:
	var ll := Terrain.lat_lon(p)
	var q := 1e4 if cut else 1e5
	return hash(Vector2i(roundi(ll.x * q), roundi(ll.y * q)))

## Whether a mapped height is the tiles' stand-in for a building mapped without one, on a building
## big enough (or cut at a tile seam, so its size is unknown) to take the local height instead. A
## real short height (a 3 m garage) is kept.
static func _stand_in_h(h: float, cut: bool, area: float) -> bool:
	return absf(h - OsmTiles.PLACEHOLDER_H) < 0.01 and (cut or area > 80.0)

## Whether a park's box reaches within the trees' radius of c.
static func park_near(bb: Rect2, c: Vector2) -> bool: return bb.grow(TREE_R).has_point(c)

## Whether _osm_snap found a fitting road (it may be right at the anchor asked for).
static func street_found(sn: Array) -> bool: return sn[1].x < INF

## Whether p lies on one of the lines (within 1 cm).
static func _on_lines(p: Vector2, lines: Array) -> bool:
	for ln: PackedVector2Array in lines:
		for k in ln.size() - 1:
			if Geometry2D.get_closest_point_to_segment(p, ln[k], ln[k + 1]).distance_to(p) < 0.01: return true
	return false

## The parts of a road its tile owns (cut to the tile), where trees and cars go; the whole line
## for a road given without them.
static func _own_lines(rd: Array) -> Array:
	return rd[2] if rd.size() > 2 else [rd[0]]

static func _osm_snap(c: Vector2, grounds: Array) -> Array:
	var want := c + ROAD_C
	# First choice: a spot clear of the side streets, so nobody stands in the middle of a junction.
	var sides := []
	for g in grounds:
		for rd in g["roads"]:
			if not StreetNet.DRIVE.has(rd[1]): continue
			var ln: PackedVector2Array = rd[0]
			for i in ln.size() - 1:
				if Geometry2D.get_closest_point_to_segment(want, ln[i], ln[i + 1]).distance_to(want) < SNAP_R + 25.0:
					sides.append([ln[i], ln[i + 1], (ln[i + 1] - ln[i]).normalized(), StreetNet.half_w(rd[1])])
	var clear := func(q: Vector2, u: Vector2) -> bool:
		var her := q - road_c(u)
		for sd in sides:
			if absf(u.cross(sd[2])) < 0.35: continue
			if Geometry2D.get_closest_point_to_segment(her, sd[0], sd[1]).distance_to(her) < sd[3] + 9.0: return false
		return true
	var best := Vector2.INF; var best_u := Vector2(1, 0); var best_ok := false; var best_d := SNAP_R; var best_ln := PackedVector2Array(); var best_hw := 0.0
	for g in grounds:
		for rd in g["roads"]:
			if not ["minor", "tertiary", "secondary", "primary"].has(rd[1]): continue
			var ln: PackedVector2Array = rd[0]
			for i in ln.size() - 1:
				var a := ln[i]; var b := ln[i + 1]; var ab := b - a
				var len := ab.length()
				if len < 0.5: continue   # short pieces count: _fits checks the whole stretch
				# The nearest point on this piece first, then every 4 m out from it: the street fits
				# wherever the whole stretch round it lies along the road.
				var t0 := clampf((want - a).dot(ab) / (len * len), 0.0, 1.0)
				var u := ab / len
				if u.x < 0.0: u = -u
				# The view opens from the south, so a street running east-west is worth 10 m of detour.
				var tilt := 10.0 * absf(u.y)
				for k in 2 * ceili(len / 4.0) + 1:
					var off := 4.0 * ((k + 1) / 2) * (1.0 if k % 2 == 1 else -1.0)   # 0, +4, -4, +8, -8 ...
					var along := t0 * len + off
					if along < 0.0 or along > len: continue
					var q := a + ab / len * along
					var d := q.distance_to(want) + tilt
					if d >= (SNAP_R if not best_ok else best_d): continue
					var ok: bool = clear.call(q, u)
					if not ok and (best_ok or d >= best_d): continue
					if _fits(ln, q, OsmTiles.road_half_w(rd[1]), u):
						# A bend carries the pavement away from under a straight walk: worth a detour to a straight stretch.
						var bow := 0.0
						for dx in [-14.0, 14.0]:
							var e: Vector2 = q + u * dx; var nr := INF
							for j in ln.size() - 1: nr = minf(nr, Geometry2D.get_closest_point_to_segment(e, ln[j], ln[j + 1]).distance_to(e))
							bow = maxf(bow, nr)
						d += 12.0 * maxf(bow - 0.3, 0.0)
						if best != Vector2.INF and ok == best_ok and d >= best_d: continue
						best_ok = ok; best_d = d; best = q; best_u = u; best_ln = ln; best_hw = OsmTiles.road_half_w(rd[1])
	if best == Vector2.INF: return [c, Vector2(INF, INF), Vector2(1, 0)]
	var lim := Vector2.ZERO
	for side in 2:
		var sg := -1.0 if side == 0 else 1.0
		var dd := 0.0
		while dd < 250.0:
			var e := best + best_u * sg * (dd + 5.0)
			var near := INF
			for i in best_ln.size() - 1: near = minf(near, Geometry2D.get_closest_point_to_segment(e, best_ln[i], best_ln[i + 1]).distance_to(e))
			if near > (0.9 if dd >= 10.0 else best_hw + 2.5): break   # the walk turns back where the street bends away
			dd += 5.0
		lim[side] = dd
	return [best - road_c(best_u), lim, best_u]

## The middle of the road from where the person stands (on its north pavement, or west of it), for a road running along u.
static func road_c(u: Vector2) -> Vector2: return u * ROAD_C.x + Vector2(-u.y, u.x) * ROAD_C.y

## True when 44 m of road (along u, centred on q) lies on the mapped street ln from end to
## end: both ends and the middle within the street's half width (plus 2.5 m) of its centre line.
static func _fits(ln: PackedVector2Array, q: Vector2, hw: float, u := Vector2(1, 0)) -> bool:
	for dx in [ROAD_RECT.position.x - ROAD_C.x + 1.0, 0.0, ROAD_RECT.end.x - ROAD_C.x - 1.0]:
		var e: Vector2 = q + u * dx
		var near := INF
		for i in ln.size() - 1: near = minf(near, Geometry2D.get_closest_point_to_segment(e, ln[i], ln[i + 1]).distance_to(e))
		if near > hw + 2.5: return false   # the model's sidewalks may run over the mapped kerb
	return true

## The city round anchor c from map data: real buildings at their heights, the street on a real
## street, trees along streets and in parks, cars on the roads, and the ground image.
static func _generate_osm(c: Vector2, unit_m: float, tiles: Dictionary, need: Array, snap := true) -> Dictionary:
	var grounds := []; grounds.resize(need.size())
	var jobs: Array[Callable] = []
	for i in need.size(): jobs.append(func(): grounds[i] = _ground_tile(need[i], tiles[need[i]]))
	OsmTiles.run_all(jobs)
	# At home the street is the modelled one, in place. Elsewhere it goes onto a real street; with
	# none near (open water, a field), the usual land check decides whether the street can be visited.
	var street := Terrain.at_home(c)
	var req := c
	var walk_lim := Vector2(INF, INF); var u := Vector2(1, 0)
	if not street and snap:
		var sn := _osm_snap(c, grounds)
		street = street_found(sn); c = sn[0]; walk_lim = sn[1]; u = sn[2]
	# A wide street keeps its width: the person stands further from its middle.
	var mid := c + road_c(u); var own_hw := StreetNet.OWN_HW
	if street and not Terrain.at_home(c):
		var room := StreetNet.own_width(mid, u, grounds); own_hw = room.x
		# 1.4 m in from the kerb, or up to 2 m on a wide pavement: her way out and back (Stroll.WIDE) then runs down the middle
		# of it, more than 2 m from the shopfronts, with room for others to pass between.
		c -= Vector2(-u.y, u.x) * (own_hw - StreetNet.OWN_HW + clampf((room.y - 3.6) * 0.3, 0.0, 0.6))
	# With the map in, a street is visited only on a mapped street (or at home); an in-place build
	# (street in view, snap owed) keeps the land check until the move.
	var out := {"anchor": c, "req": req, "osm": true, "street": street or (not snap and street_ok(c)), "snap_owed": not snap and not Terrain.at_home(c), "walk_lim": walk_lim, "road_dir": u, "road_mid": mid}
	var ll := Terrain.lat_lon(c)
	out["style"] = BuildingStyle.name_for(ll.x, ll.y)
	var st: Dictionary = BuildingStyle.STYLES[out["style"]]
	var home := Terrain.at_home(c)
	var hole := street_hole(c)
	# The road the person stands beside is kept clear of buildings.
	var strip := PackedVector2Array(); var rc := mid; var acr := Vector2(-u.y, u.x)
	for k in [[-22.3, -3.5], [22.3, -3.5], [22.3, 3.5], [-22.3, 3.5]]: strip.append(rc + u * k[0] + acr * k[1])
	var strip_bb := Rect2(strip[0], Vector2.ZERO)
	for q in strip: strip_bb = strip_bb.expand(q)
	# The map image and the close-up streets do not need the buildings: they are made alongside.
	var extra := [null, {}]
	var side_ids := [WorkerThreadPool.add_task(func(): extra[0] = OsmTiles.raster(c, RADIUS_M, 1024, grounds), true),
		WorkerThreadPool.add_task(func(): extra[1] = StreetNet.build(c, grounds, unit_m, road_y(home) + 0.012, rc if street and not home else Vector2.INF, hole if home else Rect2(), hash(Vector2i(roundi(ll.x * 1e4), roundi(ll.y * 1e4))), ll.y < -30.0, own_hw), true)]
	var tints: Array = st["walls"]; var hr: Vector2 = st["h"]
	var plan := []   # each building's arguments; the walls and roofs are then made in shares side by side
	# Spots taken by buildings (4 m cells round c), so trees keep off them.
	var cells := int(2.0 * TREE_R / 4.0); var occ := PackedByteArray(); occ.resize(cells * cells)
	var o0 := c - Vector2(TREE_R, TREE_R)
	for g in grounds:
		for bl in g["buildings"]:
			var rings: Array = bl[0]
			var outer: PackedVector2Array = rings[0]
			if outer[0].distance_to(c) > RADIUS_M: continue
			if bl.size() < 4 or bl[3].is_empty():   # pilasters and jogs of a few hands: a straight wall takes the modelled bays
				outer = Facade.straighten(outer); rings = [outer] + rings.slice(1)
			var bb := Rect2(outer[0], Vector2.ZERO)
			for q in outer: bb = bb.expand(q)
			if home and hole.grow(2.0).intersects(bb): continue
			if not home and bb.grow(1.0).has_point(c) and Geometry2D.is_point_in_polygon(c, outer): continue   # never inside a house
			if not home and bb.intersects(strip_bb) and not Geometry2D.intersect_polygons(outer, strip).is_empty(): continue
			var cuts: Array = bl[3] if bl.size() > 3 else []
			var key: Vector2 = bl[4] if bl.size() > 4 else Vector2.INF
			var cut := key != Vector2.INF
			var rng := RandomNumberGenerator.new(); rng.seed = piece_seed(outer[0] if not cut else key, cut)   # pieces of a cut building match
			var h: float = bl[1]; var mn: float = bl[2]
			# No height in the data (the tiles' 5 m stand-in): the local style's, except for sheds.
			if _stand_in_h(h, cut, absf(OsmTiles.ring_area(outer))): h = rng.randf_range(hr.x, hr.y)
			var t: Color = tints[rng.randi() % tints.size()]
			# In old Europe a tall roof is as likely a cathedral: stone, unless it is a skyscraper.
			if h > TOWER: t = TOWER_TINTS[rng.randi_range(4 if h < 110.0 and out["style"] in ["european", "mediterranean", "nordic"] else 0, TOWER_TINTS.size() - 1)]
			t = t.lightened(rng.randf_range(0.0, 0.12)); t.a = rng.randf()
			plan.append([rings, h, mn, t, cuts])
			for cj in range(maxi(0, floori((bb.position.y - o0.y) / 4.0)), mini(cells, ceili((bb.end.y - o0.y) / 4.0))):
				for ci in range(maxi(0, floori((bb.position.x - o0.x) / 4.0)), mini(cells, ceili((bb.end.x - o0.x) / 4.0))):
					occ[cj * cells + ci] = 1
	out["tops"] = _tops(plan, c)
	const SHARES := 6
	var made := []; made.resize(SHARES); jobs.clear()
	for k in SHARES: jobs.append(func(): made[k] = _osm_share(plan, k * plan.size() / SHARES, (k + 1) * plan.size() / SHARES, st, unit_m))
	OsmTiles.run_all(jobs)
	var v := PackedVector3Array(); var nrm := PackedVector3Array(); var uv := PackedVector2Array()
	var uv2 := PackedVector2Array(); var col := PackedColorArray(); var bh := PackedVector2Array()
	for m in made: bh.append_array(m[5]); v.append_array(m[0]); nrm.append_array(m[1]); uv.append_array(m[2]); uv2.append_array(m[3]); col.append_array(m[4])
	out["bh"] = bh
	out["bv"] = v; out["bn"] = nrm; out["buv"] = uv; out["buv2"] = uv2; out["bc"] = col
	var free := func(p: Vector2) -> bool:
		var q := (p - o0) / 4.0
		if q.x < 0.0 or q.y < 0.0 or q.x >= cells or q.y >= cells: return false
		return occ[int(q.y) * cells + int(q.x)] == 0 and not (home and hole.grow(2.0).has_point(p))
	# Trees: along both kerbs of the streets, and scattered in parks.
	var txf: Array[Transform3D] = []; var trnd := PackedFloat32Array()
	var trng := RandomNumberGenerator.new(); trng.seed = hash(Vector2i(roundi(ll.x * 1e3), roundi(ll.y * 1e3)))
	var add_tree := func(p: Vector2) -> void:
		var s := trng.randf_range(0.75, 1.25); var sy := trng.randf_range(0.9, 1.2)
		var bs := Basis(Vector3.UP, trng.randf() * TAU).scaled(Vector3(s, s * sy, s) / unit_m)
		txf.append(Transform3D(bs, Terrain.to_local(p) / unit_m)); trnd.append(trng.randf())
	var near_box := Rect2(c - Vector2.ONE * StreetNet.HALF, Vector2.ONE * 2.0 * StreetNet.HALF)
	for g in grounds:
		for rd in g["roads"]:
			if not ["minor", "tertiary", "secondary"].has(rd[1]): continue
			var off := StreetNet.half_w(rd[1]) + 0.9
			for ln: PackedVector2Array in _own_lines(rd):
				for i in ln.size() - 1:
					var a := ln[i]; var ab := ln[i + 1] - a; var len := ab.length()
					if len < 1.0 or a.distance_to(c) > TREE_R: continue
					var d := ab / len; var side := Vector2(-d.y, d.x) * off
					var x := trng.randf_range(2.0, 9.0)
					while x < len and txf.size() < 9000:
						for sgn in [1.0, -1.0]:
							var p: Vector2 = a + d * x + side * sgn
							if trng.randf() < 0.55 and free.call(p) and not near_box.has_point(p): add_tree.call(p)   # nearer ones: street_net.gd
						x += trng.randf_range(8.0, 12.0)
		for rr in g["park"]:
			var outer: PackedVector2Array = rr[0]
			var bb := Rect2(outer[0], Vector2.ZERO)
			for q in outer: bb = bb.expand(q)
			if not park_near(bb, c): continue   # a big park far from its first corner still counts
			for k in mini(int(bb.get_area() / 300.0), 80):
				var p := bb.position + Vector2(trng.randf(), trng.randf()) * bb.size
				if p.distance_to(c) < TREE_R and Geometry2D.is_point_in_polygon(p, outer) and free.call(p): add_tree.call(p)
	out["txf"] = txf; out["trnd"] = trnd
	# Traffic on the real roads, both ways, stopping at the crossings (traffic.gd).
	var cxf: Array[Transform3D] = []
	var moving := Traffic.plan(grounds, c, CAR_R, u, mid if street else Vector2.INF, own_hw, trng.randi(), func(a: Vector2, b: Vector2) -> bool: return home and hole.grow(8.0).intersects(Rect2(a, Vector2.ZERO).expand(b)))
	for k in moving["at"]:
		var fwd := Vector3(k[1].y, 0.0, -k[1].x)
		cxf.append(Transform3D(Basis(fwd, Vector3.UP, fwd.cross(Vector3.UP)).scaled(Vector3.ONE / unit_m), Terrain.to_local(k[0]) / unit_m + Vector3(0, road_y(home) / unit_m, 0)))
	out["cxf"] = cxf; out["cd"] = moving["cd"]
	for id in side_ids: WorkerThreadPool.wait_for_task_completion(id)
	out.merge(extra[1])
	out["cabs"] = 1.0 if absf(ll.x - 40.75) < 0.2 and absf(ll.y + 73.95) < 0.25 else 0.0   # New York's yellow ones
	for p in out["kerb_trees"]: add_tree.call(p)
	# No tree in a roadway, nor right on top of the person at the focus.
	var nr: Vector4 = out["near_rect"]; var ni: Image = out["near_img"]
	var keep: Array[Transform3D] = []; var krnd := PackedFloat32Array()
	for i in txf.size():
		var o := txf[i].origin * unit_m; var g := Vector2(-o.z, o.x)
		var q := (g - Vector2(nr.x, nr.y)) / nr.z * ni.get_width()
		if not home and g.distance_to(c) < 6.0: continue
		if q.x >= 0.0 and q.y >= 0.0 and q.x < ni.get_width() and q.y < ni.get_width() and ni.get_pixel(int(q.x), int(q.y)).r < 0.45: continue
		keep.append(txf[i]); krnd.append(trnd[i])
	out["txf"] = keep; out["trnd"] = krnd
	out["slabs"] = 0.0 if ll.y < -50.0 and ll.x > 24.0 else 1.0   # North America pours its pavements
	out["osm_img"] = extra[0]
	var kerb := func(g: Vector2) -> float:
		var q := (g - Vector2(nr.x, nr.y)) / nr.z * ni.get_width()
		return ni.get_pixel(int(q.x), int(q.y)).r if q.x >= 0.0 and q.y >= 0.0 and q.x < ni.get_width() and q.y < ni.get_width() else 99.0
	var shops := []
	for g in grounds: shops.append_array(g.get("shops", []))
	out["facade"] = Facade.build(plan, c, unit_m, kerb, out["style"] == "brick", shops) if not home else {}
	if not out["facade"].get("names", []).is_empty(): out["sign_img"] = Signs.sheet(out["facade"]["names"])
	var named := []
	for g in grounds: named.append_array(g.get("names", []))
	out["corners"] = CornerSigns.build(named, c, unit_m, WALK_Y, kerb, ll.y < -30.0) if not home else {}
	var trod := []   # where people walk or stand, and what stands there already: no pole goes on it
	for i in out["people_xf"].size():
		var o: Transform3D = out["people_xf"][i]; var pc: Color = out["people_cd"][i]; var from := Vector2(-o.origin.z, o.origin.x) * unit_m
		if from.distance_to(c) < CornerSigns.R + 70.0:
			var to := from + Vector2(-o.basis.z.z, o.basis.z.x).normalized() * (pc.a * 100.0 if pc.g > 0.0 else 0.0); var by := Vector2(-o.basis.x.z, o.basis.x.x).normalized() * (StreetNet.WALK_BACK if pc.g > 0.0 else 0.0)
			trod.append([from, to, 0.65]); trod.append([from + by, to + by, 0.65])
	for k in out["props"]: for o: Transform3D in out["props"][k]: trod.append([Vector2(-o.origin.z, o.origin.x) * unit_m, Vector2(-o.origin.z, o.origin.x) * unit_m, 1.0])
	var clear := func(g: Vector2) -> bool: return not trod.any(func(o): return Geometry2D.get_closest_point_to_segment(g, o[0], o[1]).distance_to(g) < o[2])
	out["signals"] = Signals.build(named, c, unit_m, WALK_Y, kerb, out["road_dir"], out["corners"].get("posts", PackedVector2Array()), ll.y < -30.0, clear) if not home else {}
	out["osm_rect"] = Vector4(c.x - RADIUS_M, c.y - RADIUS_M, 2.0 * RADIUS_M, 1.0)
	return out

const TOPS := 100; const TOPS_M := 4.0   # the roof map round the focus: cells a side, metres a cell
## Roof heights round c, a cell every TOPS_M metres (for asking where the sun reaches, see sunlit).
static func _tops(plan: Array, c: Vector2) -> PackedFloat32Array:
	var out := PackedFloat32Array(); out.resize(TOPS * TOPS); var o := c - Vector2.ONE * TOPS * TOPS_M / 2.0
	var all := Rect2(o, Vector2.ONE * TOPS * TOPS_M)
	for b in plan:
		var ring: PackedVector2Array = b[0][0]; var bb := Rect2(ring[0], Vector2.ZERO)
		for q in ring: bb = bb.expand(q)
		if b[2] > 6.0 or not all.intersects(bb): continue
		bb = bb.intersection(all)
		for j in range(int((bb.position.y - o.y) / TOPS_M), mini(TOPS, ceili((bb.end.y - o.y) / TOPS_M))):
			for i in range(int((bb.position.x - o.x) / TOPS_M), mini(TOPS, ceili((bb.end.x - o.x) / TOPS_M))):
				if b[1] > out[j * TOPS + i] and Geometry2D.is_point_in_polygon(o + Vector2(i + 0.5, j + 0.5) * TOPS_M, ring): out[j * TOPS + i] = b[1]
	return out

## Whether the sun, standing toward `to` (a ground direction) at `rise` metres up per metre along, reaches g past the roofs.
static func sunlit(roofs: PackedFloat32Array, c: Vector2, g: Vector2, to: Vector2, rise: float) -> bool:
	if roofs.is_empty(): return true
	var o := c - Vector2.ONE * TOPS * TOPS_M / 2.0; var d := TOPS_M
	while true:
		var q := (g + to * d - o) / TOPS_M
		if q.x < 0.0 or q.y < 0.0 or q.x >= TOPS or q.y >= TOPS: return true
		if roofs[int(q.y) * TOPS + int(q.x)] > 1.0 + d * rise: return false
		d += TOPS_M * 0.75
	return true

var roofs := PackedFloat32Array(); var roofs_at := Vector2.ZERO

## The walls and roofs of plan[from..to], as one set of mesh arrays.
static func _osm_share(plan: Array, from: int, to: int, st: Dictionary, unit_m: float) -> Array:
	var v := PackedVector3Array(); var nrm := PackedVector3Array(); var uv := PackedVector2Array()
	var uv2 := PackedVector2Array(); var col := PackedColorArray(); var bh := PackedVector2Array()   # bh: the building's height and radius
	for i in range(from, to):
		var b: Array = plan[i]
		_osm_building(v, nrm, uv, uv2, col, b[0], b[1], b[2], b[3], st, unit_m, b[4])
		var outer: PackedVector2Array = b[0][0]; var cen := Vector2.ZERO; var rad := 0.0
		for q in outer: cen += q
		cen /= outer.size()
		for q in outer: rad = maxf(rad, q.distance_to(cen))
		var one := PackedVector2Array(); one.resize(v.size() - bh.size()); one.fill(Vector2(b[1], rad)); bh.append_array(one)
	return [v, nrm, uv, uv2, col, bh]

## One building from its outline and holes: walls from min_h to h, a flat roof.
static func _osm_building(v: PackedVector3Array, nrm: PackedVector3Array, uv: PackedVector2Array, uv2: PackedVector2Array, col: PackedColorArray,
		rings: Array, h: float, mn: float, t: Color, st: Dictionary, unit_m: float, cuts: Array = []) -> void:
	var outer: PackedVector2Array = rings[0]
	var cen := Vector2.ZERO
	for q in outer: cen += q
	cen /= outer.size()
	var rc: Color = st["roof"]; var rk: float = st["roof_k"]
	var roof_c := Color(t.r * 0.45 + 0.02, t.g * 0.45 + 0.02, t.b * 0.45 + 0.02).lerp(rc, rk); roof_c.a = t.a
	var wall2 := _uv2(0.0, cen); var roof2 := _uv2(1.0, cen)
	var lp := func(g: Vector2, y: float) -> Vector3: return Vector3(g.y, y, -g.x) / unit_m
	for ri in rings.size():
		var r: PackedVector2Array = rings[ri]
		var fl: PackedByteArray = cuts[ri] if ri < cuts.size() else PackedByteArray()
		var run := 0.0
		for i in r.size():
			var a: Vector2 = r[i]; var b: Vector2 = r[(i + 1) % r.size()]
			var len := a.distance_to(b)
			if len < 0.05: continue
			if i < fl.size() and fl[i] == 1: run += len; continue   # a tile cut: the other half carries on here
			var d := (b - a) / len
			var n3 := Vector3(-d.x, 0.0, -d.y)   # outward: ground (d.y, -d.x)
			var q := [lp.call(a, mn), lp.call(b, mn), lp.call(b, h), lp.call(a, h)]
			var u := [Vector2(run, mn), Vector2(run + len, mn), Vector2(run + len, h), Vector2(run, h)]
			for k in [[0, 1, 2], [0, 2, 3]]:
				_tri(v, nrm, uv, uv2, col, [q[k[0]], q[k[1]], q[k[2]]], n3, [u[k[0]], u[k[1]], u[k[2]]], wall2, t)
			run += len
	# Roof: the outline triangulated, holes cut out.
	# UV.y: 10 + which way the longest wall runs, so what stands on the roof lines up with it (building shader).
	var way := 0.0; var most := 0.0
	for i in outer.size():
		var e: Vector2 = outer[(i + 1) % outer.size()] - outer[i]
		if e.length() > most: most = e.length(); way = fposmod(e.angle(), PI)
	var ru := Vector2(rk, 10.0 + way)
	for piece in roof_pieces(rings):
		var idx := Geometry2D.triangulate_polygon(piece)
		for k in range(0, idx.size(), 3):
			_tri(v, nrm, uv, uv2, col, [lp.call(piece[idx[k]], h), lp.call(piece[idx[k + 1]], h), lp.call(piece[idx[k + 2]], h)], Vector3.UP, [ru, ru, ru], roof2, roof_c)

## A roof outline with courtyards as simple polygons: each courtyard is opened to the outside by a
## 2 cm slit east of it, so the pieces triangulate without covering a courtyard or leaving the walls.
static func roof_pieces(rings: Array) -> Array[PackedVector2Array]:
	var pieces: Array[PackedVector2Array] = [rings[0]]
	var cw := Geometry2D.is_polygon_clockwise(rings[0])
	var xmax := -INF
	for p in rings[0]: xmax = maxf(xmax, p.x)
	for hi in range(1, rings.size()):
		var hole: PackedVector2Array = rings[hi]
		var e := hole[0]
		for p in hole: if p.x > e.x: e = p
		var slit := PackedVector2Array([e + Vector2(-0.5, -0.01), Vector2(xmax + 1.0, e.y - 0.01), Vector2(xmax + 1.0, e.y + 0.01), e + Vector2(-0.5, 0.01)])
		var cut := Geometry2D.merge_polygons(hole, slit)
		if cut.is_empty(): continue
		var cutter: PackedVector2Array = cut[0]
		var next: Array[PackedVector2Array] = []
		for pc in pieces:
			for r in Geometry2D.clip_polygons(pc, cutter):
				if Geometry2D.is_polygon_clockwise(r) == cw: next.append(r)   # opposite winding = a hole left over
		pieces = next
	return pieces

## One triangle facing n (front faces wind clockwise as seen from the side n points to).
static func _tri(v: PackedVector3Array, nrm: PackedVector3Array, uv: PackedVector2Array, uv2: PackedVector2Array, col: PackedColorArray,
		p: Array, n: Vector3, u: Array, u2: Vector2, c: Color) -> void:
	var order := [0, 1, 2]
	if (p[1] - p[0]).cross(p[2] - p[0]).dot(n) > 0.0: order = [0, 2, 1]
	for k in order:
		v.append(p[k]); nrm.append(n); uv.append(u[k]); uv2.append(u2); col.append(c)

## Loads map data round the focus: a cached tile is decoded on a worker, a missing one fetched
## (one at a time) and cached. Once every tile a build needs is in, the city is rebuilt from it.
func _osm_pump(l: float) -> void:
	for j in _dec_jobs.duplicate():
		if not WorkerThreadPool.is_task_completed(j[0]): continue
		WorkerThreadPool.wait_for_task_completion(j[0]); _dec_jobs.erase(j)
		var t: Vector2i = j[1]; var got: Dictionary = j[2][0]
		if got.has("error"):   # a broken tile (a cut-off download): fetch it again next run
			osm_bad[t] = true; DirAccess.remove_absolute(ProjectSettings.globalize_path(OsmTiles.cache_path(t)))
		else:
			osm[t] = got; osm_gen += 1
			_osm_evict()
	while not _dec_queue.is_empty() and _dec_jobs.size() < DEC_MAX:
		var nx: Array = _dec_queue.pop_front()
		var body: PackedByteArray = nx[1]; var box := [{}]
		_dec_jobs.append([WorkerThreadPool.add_task(func(): box[0] = OsmTiles.decode(body), true), nx[0], box])
	if _dec_jobs.size() >= DEC_MAX: return
	if l > (6.0 if _diving else 4.6) or not osm_enabled(): return
	var need := osm_need(built_anchor)
	for t in osm_need(focus_q(Vector2(rig.world_e, -rig.world_n))):
		if not need.has(t): need.append(t)
	_osm_queue(need)

## Queues the first cached tile of need for the decoder, or starts downloading the first missing one
## (while a download is in flight, cached tiles further on still go to the decoder).
func _osm_queue(need: Array) -> void:
	for t in need:
		if osm.has(t) or osm_bad.has(t) or t == _http_tile or _dec_queue.any(func(e): return e[0] == t) or _dec_jobs.any(func(e): return e[1] == t): continue
		var path := OsmTiles.cache_path(t)
		if FileAccess.file_exists(path):
			_dec_queue.append([t, FileAccess.get_file_as_bytes(path)]); return
		if _osm_off: continue   # no map service this run: cached tiles only
		if _http_tile == Vector2i(-2, -2): _fetch(t); return
		# a download is in flight: keep looking for cached tiles further on

## Keeps the decoded tiles the drawn city and the focus need, plus at most OSM_SPARE others (the
## disk cache keeps the rest for a revisit). The two windows bound the total (a few dozen tiles even
## far north), so the cap always holds and a build always has its tiles.
const OSM_SPARE := 8
func osm_cap() -> int: return _osm_active().size() + OSM_SPARE
func _osm_active() -> Dictionary:
	var need := {}
	for t in osm_need(built_anchor): need[t] = true
	if rig: for t in osm_need(focus_q(Vector2(rig.world_e, -rig.world_n))): need[t] = true
	return need
func _osm_evict() -> void:
	var need := _osm_active()
	var cap := need.size() + OSM_SPARE
	for t in osm.keys():
		if osm.size() <= cap: break
		if not need.has(t): osm.erase(t)

func _fetch(t: Vector2i) -> void:
	if _http == null:
		_http = HTTPRequest.new(); _http.use_threads = true; _http.timeout = 20.0
		add_child(_http)
		_http.request_completed.connect(_on_http)
	_http_tile = t if _osm_url != "" else Vector2i(-1, -1)
	var url := OsmTiles.TILEJSON if _osm_url == "" else _osm_url.replace("{z}", str(OsmTiles.Z)).replace("{x}", str(t.x)).replace("{y}", str(t.y))
	if _http.request(url, OsmTiles.HEADERS) != OK: _http_tile = Vector2i(-2, -2); _osm_off = true

func _on_http(result: int, code: int, _headers: PackedStringArray, body: PackedByteArray) -> void:
	var t := _http_tile; _http_tile = Vector2i(-2, -2)
	var ok := result == HTTPRequest.RESULT_SUCCESS and (code == 200 or code == 204)
	if t == Vector2i(-1, -1):
		var j: Variant = JSON.parse_string(body.get_string_from_utf8()) if ok else null
		if j is Dictionary and (j.get("tiles", []) as Array).size() > 0: _osm_url = str(j["tiles"][0])
		else: _osm_off = true   # no map service: the generated city this run
		return
	if not ok: osm_bad[t] = true; return
	DirAccess.make_dir_recursive_absolute(OsmTiles.CACHE)
	var f := FileAccess.open(OsmTiles.cache_path(t), FileAccess.WRITE)
	if f: f.store_buffer(body); f.close()
	_dec_queue.append([t, body])

## The real place under the focus is still being loaded or built: a dive waits above the town for it
## (zoom_rig.CITY_HOLD_L), at most ARRIVE_MS for each new place.
const ARRIVE_MS := 9000
var _arrive_f := Vector2.INF
var _arrive_since := 0
func arriving() -> bool:
	if not wants_map or _osm_off or _http_failed(): return false
	var f := Vector2(rig.world_e, -rig.world_n)
	if built_osm and not _stale and minf(f.distance_to(built_anchor), f.distance_to(built_req)) < SNAP_R + 60.0: return false
	if f.distance_to(_arrive_f) > 1000.0: _arrive_f = f; _arrive_since = Time.get_ticks_msec()
	return Time.get_ticks_msec() - _arrive_since < ARRIVE_MS

## A map tile the focus needs could not be fetched: nothing better is coming.
func _http_failed() -> bool: return osm_need(focus_q(Vector2(rig.world_e, -rig.world_n))).any(func(t): return osm_bad.has(t))

## Shots wait (up to OSM_WAIT_MS) for the map data the street's build needs.
func shot_wait() -> bool:
	if visible and _grown > 0.0 and _grown < 1.0: return true   # still rising
	if not visible or built_osm or not osm_enabled() or (rig and rig.L > 4.6): _wait_since = -1; return false
	if osm_need(built_anchor).any(func(t): return osm_bad.has(t) or (_osm_off and not osm.has(t) and not FileAccess.file_exists(OsmTiles.cache_path(t)))): return false
	if _wait_since < 0: _wait_since = Time.get_ticks_msec()
	return Time.get_ticks_msec() - _wait_since < OSM_WAIT_MS
