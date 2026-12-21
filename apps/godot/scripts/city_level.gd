extends ZoomLevel
## The city plate: painted ground out to the horizon plus buildings, street trees and traffic
## laid out on the same block grid the ground shader paints. Every block is generated from its
## own seed, so the city is the same wherever you come back to it; the meshes cover 1.5 km round
## the street anchor (the block the hand-built street sits on) and are rebuilt on a worker thread
## as the focus travels.
const RADIUS_M := 1500.0
const TREE_R := 900.0
const CAR_R := 1000.0
const BuildingStyle := preload("res://scripts/building_style.gd")
const B := Terrain.BLOCK   # block pitch in ground metres (east, south)
const STREET_RECT := Rect2(-24.6, -7.4, 44.6, 26.8)  # ground-space hole for the hand-built street, at anchor (0, 0)
const REBUILD_FAR := 300.0    # rebuild once the focus is this far from the anchor (above L 3.3)
const REBUILD_NEAR := 120.0   # ... or this far while zooming in between L 3.3 and 3.05, so the street lands where you zoom
var ground: ShaderMaterial
var bmat: ShaderMaterial
var buildings: MeshInstance3D
var trees: MultiMeshInstance3D
var tmat: ShaderMaterial
var cars: MultiMeshInstance3D
var carmat: ShaderMaterial
var tree_mesh: ArrayMesh
var cmesh: ArrayMesh
var built_anchor := Vector2.ZERO
var _searched_f := Vector2.INF   # the last focus a rebuild search ran for
var _task := -1
var _result: Dictionary
var _task_anchor := Vector2.ZERO
var _mesh_off := Vector3.ZERO
var _stale := false   # the drawn buildings, trees and cars are another place's (a globe jump is rebuilding)   # how far the drawn city is moved while a re-centred field rebuilds it
var builds := 0

func _ready() -> void:
	unit_m = 10.0; lo = 0.6; hi = 4.75; fade = 0.3; frame = "world"
	var pm := PlaneMesh.new(); pm.size = Vector2(9000, 9000); pm.subdivide_width = 8; pm.subdivide_depth = 8
	ground = ShaderMaterial.new(); ground.shader = load("res://shaders/city_ground.gdshader")
	ground.set_shader_parameter("g_mask", Terrain.mask()); ground.set_shader_parameter("g_tint", Terrain.tint()); ground.set_shader_parameter("g_origin", Terrain.ORIGIN)
	ground.set_shader_parameter("unit_m", unit_m)
	# The plate and the buildings are both in the transparent pass (they fade), which sorts by
	# centre distance: the plate must draw first, or it covers the city wherever the buildings'
	# centre is farther from the camera than its own (a globe jump, a pan).
	ground.render_priority = -1
	var gi := MeshInstance3D.new(); gi.mesh = pm; gi.material_override = ground
	gi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	# The focus is a hand ~1 m above the street: the plate sits just under the street's own ground.
	gi.position.y = -1.05 / unit_m
	add_child(gi)
	tree_mesh = _tree_mesh(); cmesh = car_mesh()
	bmat = ShaderMaterial.new(); bmat.shader = load("res://shaders/building.gdshader")
	buildings = MeshInstance3D.new(); buildings.material_override = bmat
	add_child(buildings)
	tmat = ShaderMaterial.new(); tmat.shader = load("res://shaders/tree.gdshader")
	trees = MultiMeshInstance3D.new(); trees.material_override = tmat
	add_child(trees)
	carmat = ShaderMaterial.new(); carmat.shader = load("res://shaders/car.gdshader")
	cars = MultiMeshInstance3D.new(); cars.material_override = carmat
	cars.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(cars)
	var start := Vector2(rig.world_e, -rig.world_n) if rig else Vector2.ZERO
	_apply(generate(anchor_for(start, Vector2.ZERO), unit_m))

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
		var uvs := [Vector2(0, 0), Vector2(w, 0), Vector2(w, h), Vector2(0, h)] if r == 0.0 else [Vector2(rk, h), Vector2(rk, h), Vector2(rk, h), Vector2(rk, h)]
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
static func generate(c: Vector2, unit_m: float) -> Dictionary:
	var out := {"anchor": c}
	var hole := Rect2(STREET_RECT.position + c, STREET_RECT.size)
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
	var m := ArrayMesh.new()
	if (r["bv"] as PackedVector3Array).size() > 0: m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	buildings.mesh = m
	trees.multimesh = _multimesh(tree_mesh, r["txf"], func(i): return Color(r["trnd"][i], 0, 0, 0))
	cars.multimesh = _multimesh(cmesh, r["cxf"], func(i): return r["cd"][i])
	built_anchor = r["anchor"]
	_mesh_off = Vector3.ZERO; _stale = false
	for n in [buildings, trees, cars]: n.position = Vector3.ZERO
	if rig: rig.anchor_g = built_anchor; rig.anchor_ok = street_ok(built_anchor)
	builds += 1

static func _multimesh(mesh: Mesh, xf: Array[Transform3D], custom: Callable) -> MultiMesh:
	var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.use_custom_data = true
	mm.mesh = mesh; mm.instance_count = xf.size()
	for i in xf.size():
		mm.set_instance_transform(i, xf[i]); mm.set_instance_custom_data(i, custom.call(i))
	return mm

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
	rig.anchor_ok = street_ok(built_anchor)
	# Until the rebuild lands the drawn city still sits at old-field coordinates (old = new + shift).
	var s: Vector2 = rig.terrain_shift
	_mesh_off += Vector3(-s.y, 0.0, s.x) / unit_m
	for n in [buildings, trees, cars]: n.position = _mesh_off
	# After a globe jump the drawn city belongs to another place: hide it until the new one lands.
	_stale = s == Vector2.ZERO
	# The street search and the build run on a worker, off the frame that swapped the field.
	var f := Vector2(rig.world_e, -rig.world_n); var keep := built_anchor; var um := unit_m
	_task = WorkerThreadPool.add_task(func(): var c := anchor_for(f, keep); _task_anchor = c; _result = generate(c, um))

func rebuild_now() -> void:
	_finish_task()
	_apply(generate(anchor_for(Vector2(rig.world_e, -rig.world_n), built_anchor), unit_m))

## Makes sure the street anchor serves a focus at ground point f before the reach clamp closes in
## on it (zoom_rig._settle_anchor): finishes a pending rebuild, then builds at once round f if the
## anchor is still out of reach. Only a fast zoom from far away gets here; it costs one ~0.1 s build.
## Returns false only when there is no street near f (open water): the rig then holds the zoom
## above the street scales instead of pulling the focus back to the old anchor. When a street is
## found, the rig's reach clamp brings the focus onto it.
func settle_anchor(f: Vector2, reach: float) -> bool:
	_finish_task()
	if f.distance_to(built_anchor) <= reach and street_ok(built_anchor): return true
	var c := nearest_street(f)
	if c == Vector2.INF: return false
	if c != built_anchor: _apply(generate(c, unit_m))
	return true

## Waits for a running rebuild and applies it.
func _finish_task() -> void:
	if _task < 0: return
	WorkerThreadPool.wait_for_task_completion(_task); _task = -1
	_apply(_result)

func _exit_tree() -> void:
	if _task >= 0: WorkerThreadPool.wait_for_task_completion(_task); _task = -1

## Starts a rebuild round a new anchor when the focus has travelled away from the current one.
func _stream(l: float) -> void:
	if _task >= 0:
		if WorkerThreadPool.is_task_completed(_task): _finish_task()
		return
	if l > 4.3 or l < 3.05: return   # buildings are not drawn above 4.2; below 3.05 the street is in view
	if rig.terrain_building(): return   # a field swap is coming; it waits for city builds to finish
	var f := Vector2(rig.world_e, -rig.world_n)
	var far := f.distance_to(built_anchor)
	if far < (REBUILD_FAR if l > 3.3 else REBUILD_NEAR): return
	if f.distance_to(_searched_f) < 100.0: return   # searched here already and found nothing new
	_searched_f = f
	var c := anchor_for(f, built_anchor)
	if c == built_anchor: return
	_task_anchor = c
	var um := unit_m
	_task = WorkerThreadPool.add_task(func(): _result = generate(_task_anchor, um))

## One tree: a trunk and a lumpy crown, in metres (scaled to units per instance).
func _tree_mesh() -> ArrayMesh:
	var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var trunk := CylinderMesh.new(); trunk.top_radius = 0.12; trunk.bottom_radius = 0.16; trunk.height = 3.0; trunk.radial_segments = 6; trunk.rings = 1
	var crown := SphereMesh.new(); crown.radius = 1.0; crown.height = 1.7; crown.radial_segments = 10; crown.rings = 6
	add_prim(st, trunk, Transform3D(Basis(), Vector3(0, 1.5, 0)), Color(0, 0, 0))
	add_prim(st, crown, Transform3D(Basis().scaled(Vector3(2.2, 2.0, 2.2)), Vector3(0, 4.6, 0)), Color(0, 1, 0))
	add_prim(st, crown, Transform3D(Basis().scaled(Vector3(1.5, 1.4, 1.5)), Vector3(0.9, 5.6, 0.5)), Color(0, 1, 0))
	add_prim(st, crown, Transform3D(Basis().scaled(Vector3(1.4, 1.3, 1.4)), Vector3(-0.8, 5.4, -0.6)), Color(0, 1, 0))
	st.index()
	return st.commit()

func update(l: float, _view_m: float, px_m: float, a: float) -> void:
	_stream(l)
	ground.set_shader_parameter("px_m", px_m); ground.set_shader_parameter("g_outbreak", rig.outbreak); ground.set_shader_parameter("alpha", smoothstep(hi, hi - 0.35, l))
	bmat.set_shader_parameter("px_m", px_m); bmat.set_shader_parameter("outbreak", rig.outbreak)
	var ob := Terrain.far_ground_of(rig.ob_lat, rig.ob_lon)
	ground.set_shader_parameter("g_ob", ob); bmat.set_shader_parameter("ob_g", ob)
	var pr: float = maxf(rig.vax_k, rig.mask_k * 0.6)
	bmat.set_shader_parameter("protect", pr); ground.set_shader_parameter("g_protect", pr)
	var ba := smoothstep(4.2, 3.7, l)
	buildings.visible = ba > 0.0 and not _stale
	bmat.set_shader_parameter("alpha", ba)
	var tg := smoothstep(3.5, 3.0, l)
	trees.visible = tg > 0.0 and not _stale
	tmat.set_shader_parameter("grow", tg)
	tmat.set_shader_parameter("near_cut", smoothstep(2.0, 1.6, l))
	# Buildings between the camera and a walker on the street are left out (not while a re-centred
	# field is being rebuilt round a moved mesh: the focus would be in the wrong frame).
	var walk := rig != null and l < 1.8 and _mesh_off == Vector3.ZERO
	bmat.set_shader_parameter("near_cut", 1.0 if walk else 0.0)
	if walk:
		var yw: float = rig.yaw * smoothstep(-0.5, 1.5, l)
		bmat.set_shader_parameter("focus_g", Vector2(rig.world_e, -rig.world_n))
		bmat.set_shader_parameter("cam_g", Vector2(-sin(yw), cos(yw)))
	var cg := smoothstep(3.3, 2.8, l)
	cars.visible = cg > 0.0 and not _stale
	carmat.set_shader_parameter("grow", cg)
	trees.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if l < 2.4 else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	buildings.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if l < 3.0 else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
