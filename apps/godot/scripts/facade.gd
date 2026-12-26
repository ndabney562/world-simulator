class_name Facade
## Real relief for the mapped buildings close to the person: window bays, doors, string courses and
## cornices from a modelled kit (assets/kit, Poly Haven CC0), set 25 cm out from each mapped wall.
## Further off, and on glass towers, the building shader's painted windows carry on alone.

const R := 130.0            # buildings with a wall this near the anchor are dressed (m)
const FRONT_R := 190.0      # and their street fronts out to here: they run on to the edge of the opening view
const SHADE_Y := 0.166      # metres: just over the pavement
const SIDE_BASE := 0.3      # the stone foot of a shop building's other walls lies this much as deep as a front's, and just behind the brick: standing out, its end covers the shop's corner like a box
const OUT_M := 0.25         # how far the bays stand out from the mapped wall: a window's depth
const MAX_BAYS := 9000    # enough for every house within R in lower Manhattan: a lower cap left big ones near the camera flat
const FINE_R := 26.0        # bays nearer the person than this are drawn finely (m), the rest from the light kit
const PARTS := ["up_large", "up_small", "up_double", "gr_window", "gr_door", "band", "crown", "base", "escape", "stair", "aircon", "tank", "plant", "shed", "shop", "shop_door", "awning", "blade", "stoop", "skirt"]

## plan: CityLevel's buildings [rings, height, min height, tint, cuts]. kerb: Callable(ground point) -> metres from the
## nearest kerb. Returns part -> [transforms, tints, customs (building centre from c, its height and radius)].
static func build(plan: Array, c: Vector2, unit_m: float, kerb: Callable, brick: bool, shops := []) -> Dictionary:
	var out := {}
	for p in PARTS: out[p] = [[] as Array[Transform3D], PackedColorArray(), PackedColorArray()]
	var near := []
	for b in plan:
		var bb := Rect2(b[0][0][0], Vector2.ZERO)
		for q in b[0][0]: bb = bb.expand(q)
		if bb.grow(FRONT_R).has_point(c): near.append([b, bb])
	near.sort_custom(func(x, y): return x[1].get_center().distance_squared_to(c) < y[1].get_center().distance_squared_to(c))
	var real := _fronts(near, c, kerb, shops); var names: Array = real["names"]
	var mapped: bool = real["count"] >= MAPPED
	out["names"] = names if mapped else []
	var bays := 0; var trades := []   # shops so far: [where, which sign, which paint]
	for bi in near.size():
		var b: Array = near[bi][0]; var h: float = b[1]; var t: Color = b[3]
		if b[2] > 1.0 or h < 2.6 or t.b - t.r >= 0.03 or bays > MAX_BAYS: continue
		var ring: PackedVector2Array = b[0][0]
		var cen := Vector2.ZERO; var rad := 0.0
		for q in ring: cen += q
		cen /= ring.size()
		for q in ring: rad = maxf(rad, q.distance_to(cen))
		var cu := Color(cen.x - c.x, cen.y - c.y, h, rad)
		var rng := RandomNumberGenerator.new(); rng.seed = hash(t.a)
		var shop := fposmod(t.a * 5.13, 1.0) <= 0.45   # the building shader paints these a shop front further off
		if mapped: shop = real.has(bi)   # where the map has the shops, only they are shops
		var g0 := 3.3 if shop else 3.75
		var low := h < 6.3   # one storey, stretched or squeezed to its height
		if low: shop = false; g0 = h - 0.45
		var up_h := h - g0 - 0.7
		var floors := 0 if low else maxi(1, roundi(up_h / 3.25)); var sy := up_h / (maxi(floors, 1) * 3.0)
		var gy := 0.3 if low else 0.75; var gs := (g0 - gy) / 3.0 if low or shop else 1.0
		var since := 3   # bays since the last door
		var kinds := [["up_large", "up_large"], ["up_double", "up_double"], ["up_large", "up_double"], ["up_small", "up_large"]]
		var pat: Array = kinds[rng.randi() % kinds.size()]
		var fl: PackedByteArray = b[4][0] if b[4].size() > 0 else PackedByteArray()
		for i in ring.size():
			if i < fl.size() and fl[i] == 1: continue
			var a := ring[i]; var e := ring[(i + 1) % ring.size()]; var len := a.distance_to(e)
			if len < 1.4: continue
			var d := (e - a) / len; var o := Vector2(d.y, -d.x); var mid := (a + e) * 0.5
			var away := Geometry2D.get_closest_point_to_segment(c, a, e).distance_to(c); var front: bool = kerb.call(mid + o) < 16.0
			if away > (FRONT_R if front else R): continue
			var party := false
			for ob in near:
				if ob[0] != b and ob[1].grow(1.0).has_point(mid) and ob[0][1] > h - 2.0 and Geometry2D.is_point_in_polygon(mid + o * 0.8, ob[0][0][0]): party = true; break
			if party: continue
			# Where two walls meet, their bays meet too: longer round an outer corner, shorter in an inner one.
			var x0 := _corner((a - ring[i - 1]).normalized(), d); var x1 := _corner(d, (ring[(i + 2) % ring.size()] - e).normalized())
			var inn := d * 0.5 - o * 0.4   # a neighbour's wall carries straight on: nothing to turn round
			for ob in near:
				if ob[0] == b or not ob[1].grow(1.0).has_point(mid) and not ob[1].grow(1.0).has_point(a) and not ob[1].grow(1.0).has_point(e): continue
				if Geometry2D.is_point_in_polygon(a - d * 0.5 - o * 0.4, ob[0][0][0]): x0 = 0.0
				if Geometry2D.is_point_in_polygon(e + inn, ob[0][0][0]): x1 = 0.0
			var full := len + x0 + x1; var n := maxi(1, roundi(full / 3.1)); var w := full / n
			var put := func(part: String, k: float, y: float, ys: float, ws := w / 3.0, push := 0.0, tone = null, zs := 1.0) -> void:
				# The kit's bays run from x = -3 to 0 with +Z facing out; local X runs from the wall's end to its start.
				var g := a + d * (k * w - x0) + o * (OUT_M + push); var col: Color = t if tone == null else tone
				var bs := Basis(Vector3(-d.y, 0.0, d.x) * ws, Vector3.UP * ys, Vector3(-d.x, 0.0, -d.y) * zs) * Basis().scaled(Vector3.ONE / unit_m)
				out[part][0].append(Transform3D(bs, Vector3(g.y, y, -g.x) / unit_m)); out[part][1].append(col); out[part][2].append(cu)
			since += n
			var door := rng.randi() % n if since > 4 else -1   # a door every few bays, however the wall is broken up
			if door >= 0: since = 0
			# Shops take two bays each (the last may have one): a display window and the door, one sign over both.
			var trade := 0.0; var cover := false; var way := 0; var room := 0.0
			var let := _let(real[bi].get(i, []), n, w, x0) if mapped and shop else []   # per bay: [shop, 0 or 1 of its two bays, alone]
			for k in n:
				if not let.is_empty() and front and let[k] != null:
					var who: Array = let[k][0]; var second: int = let[k][1]; var single: bool = let[k][2]
					if second == 0:
						trade = _trade(rng, a + d * (k * w - x0), trades, who[2]); cover = rng.randf() < 0.35; way = rng.randi() % 2
						var sign_no := names.find([who[1], who[2]]) + 1   # 0: too far off to read, any sign does
						way += sign_no * 2
						room = pack_room(room_of(who[1], who[2]), Signs.share(who[1])) if sign_no > 0 else pack_room(ROOM_OF_SIGN[sign_of(trade)], SIGN_SHARE[sign_of(trade)])
						if sign_no > 0 and rng.randf() < 0.5: put.call("blade", k + (0.5 if single else 1.0), 0.0, 1.0, 1.0, 0.0, Color(trade, 0.0, sign_no / 256.0, room))
					var tone := Color(trade, 1.0 if single else (0.5 if second == 0 else 0.0), (way / 2) / 256.0, room)
					put.call("shop_door" if single or second == way % 2 else "shop", k, 0.0, 1.0, w / 3.0, 0.0, tone)
					if cover: put.call("awning", k, 0.0, 1.0, w / 3.0, 0.0, tone)
				elif shop and front and not mapped:
					if k % 2 == 0: trade = _trade(rng, a + d * (k * w - x0), trades); cover = rng.randf() < 0.45; way = rng.randi() % 2
					var alone := k % 2 == 0 and k == n - 1
					room = pack_room(ROOM_OF_SIGN[sign_of(trade)], SIGN_SHARE[sign_of(trade)])
					var tone := Color(trade, 1.0 if alone else (0.5 if k % 2 == 0 else 0.0), 0.0, room)   # g: which half of the sign
					put.call("shop_door" if alone or k % 2 == way else "shop", k, 0.0, 1.0, w / 3.0, 0.0, tone)
					if cover: put.call("awning", k, 0.0, 1.0, w / 3.0, 0.0, tone)
				else:
					put.call("base", k, 0.0, gy / 0.75, w / 3.0, -0.1 if shop else 0.0, null, SIDE_BASE if shop else 1.0)
					if front and k == door: put.call("stoop", k, 0.0, gy / 0.75)
					put.call("gr_door" if front and k == door else ("gr_window" if front else "up_small"), k, gy, gs)
				if front: put.call("skirt", k, 0.0, 1.0)
				if not low: put.call("band", k, g0 - (0.0 if shop else 0.25), 0.7)
				for f in floors: put.call(pat[k % 2] if front else "up_small", k, g0 + f * 3.0 * sy, sy)
				put.call("crown", k, h - (0.51 if low else 0.79), 0.75 if low else 1.16)   # over the top of the bay: the far kit's crown starts 7 cm up, and the painted wall shone through
				bays += floors + 1
				if floors > 0 and (not front and rng.randf() < 0.25 or front and not brick and h < 24.0 and rng.randf() < 0.3): put.call("aircon", k + 0.5, g0 + (rng.randi() % floors) * 3.0 * sy + 0.1, 1.0, 1.0, 0.19)
			if brick and front and floors >= 4 and n >= 3 and rng.randf() < 0.55:
				var ek := clampf(0.5 + rng.randi() % n, 0.8, n - 0.8)
				for f in floors:
					put.call("escape", ek, g0 + f * 3.0 * sy + 0.1, 1.0, 1.0)
					if f < floors - 1: put.call("stair", ek, g0 + f * 3.0 * sy + 0.1, sy, 1.0)
		_roof(out, ring, c, h, t, cu, rng, unit_m, brick)
	return out

## An outline without its small jogs (Douglas-Peucker, 45 cm), so a wall is one straight run of bays.
static func straighten(ring: PackedVector2Array) -> PackedVector2Array:
	if ring.size() < 6: return ring
	var far := 0
	for i in ring.size(): if ring[i].distance_squared_to(ring[0]) > ring[far].distance_squared_to(ring[0]): far = i
	var out := PackedVector2Array()
	for part in [[0, far], [far, ring.size()]]:
		var keep := {part[0]: true}; var todo := [part]
		while not todo.is_empty():
			var s: Array = todo.pop_back(); var a := ring[s[0]]; var b := ring[s[1] % ring.size()]; var worst := 0.45; var at := -1
			for i in range(s[0] + 1, s[1]):
				var dd := Geometry2D.get_closest_point_to_segment(ring[i], a, b).distance_to(ring[i])
				if dd > worst: worst = dd; at = i
			if at >= 0: keep[at] = true; todo.append([s[0], at]); todo.append([at, s[1]])
		var ks := keep.keys(); ks.sort()
		for k in ks: out.append(ring[k])
	return out if out.size() >= 3 else ring

## What stands on a flat roof: the stair head, ventilation plant and, on taller brick blocks, a wooden water tank.
static func _roof(out: Dictionary, ring: PackedVector2Array, c: Vector2, h: float, t: Color, cu: Color, rng: RandomNumberGenerator, unit_m: float, brick: bool) -> void:
	var bb := Rect2(ring[0], Vector2.ZERO); var far := 0
	for i in ring.size():
		bb = bb.expand(ring[i])
		if ring[i].distance_to(ring[(i + 1) % ring.size()]) > ring[far].distance_to(ring[(far + 1) % ring.size()]): far = i
	var d := (ring[(far + 1) % ring.size()] - ring[far]).normalized(); var o := Vector2(d.y, -d.x)
	var put := []
	for k in clampi(int(bb.get_area() / rng.randf_range(95.0, 260.0)), 1, 7): put.append("plant")   # one roof is crowded, the next nearly bare
	put.append("shed")
	if brick and h > 17.0 and rng.randf() < 0.6: put.append("tank")
	var taken := []
	for part in put:
		var r := 2.6 if part != "plant" else 1.3
		for tries in 8:
			var p := bb.position + Vector2(rng.randf(), rng.randf()) * bb.size
			var ok := Geometry2D.is_point_in_polygon(p, ring)
			for k in 8: ok = ok and Geometry2D.is_point_in_polygon(p + Vector2.from_angle(k * TAU / 8.0) * r, ring)
			for q in taken: ok = ok and p.distance_to(q[0]) > r + q[1]
			if not ok: continue
			taken.append([p, r])
			var s := rng.randf_range(0.8, 1.25)
			# No two units alike: each its own length, height and depth, set along the roof or across it.
			var own := Vector3.ONE * s; var turn_ := 0.0
			if part == "plant": own = Vector3(lerpf(0.5, 1.6, fposmod(s * 37.0, 1.0)), lerpf(0.4, 1.7, pow(fposmod(s * 71.0, 1.0), 1.5)), lerpf(0.55, 1.4, fposmod(s * 113.0, 1.0))); turn_ = PI * 0.5 * floorf(fposmod(s * 53.0, 1.0) * 4.0)
			var bs := Basis(Vector3(-d.y, 0.0, d.x), Vector3.UP, Vector3(-d.x, 0.0, -d.y)) * Basis(Vector3.UP, turn_) * Basis().scaled(own / unit_m)
			out[part][0].append(Transform3D(bs, Vector3(p.y, h, -p.x) / unit_m)); out[part][1].append(t); out[part][2].append(cu)
			break

## Rooftop pieces built from plain shapes, in metres; COLOR is not used by them, UV.x picks the material in facade.gdshader.
static func _roof_mesh(part: String) -> ArrayMesh:
	var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var add := func(m: Mesh, at: Vector3, kind: float) -> void:
		var a := m.surface_get_arrays(0)
		for i in a[Mesh.ARRAY_INDEX]:
			st.set_normal(a[Mesh.ARRAY_NORMAL][i]); st.set_uv(Vector2(kind, 0.0)); st.add_vertex(a[Mesh.ARRAY_VERTEX][i] + at)
	var box := func(size: Vector3, at: Vector3, kind: float) -> void:
		var m := BoxMesh.new(); m.size = size; add.call(m, at, kind)
	var cyl := func(r0: float, r1: float, tall: float, at: Vector3, kind: float) -> void:
		var m := CylinderMesh.new(); m.top_radius = r1; m.bottom_radius = r0; m.height = tall; m.radial_segments = 16; m.rings = 0; add.call(m, at, kind)
	match part:
		"tank":
			for q in [Vector3(1, 0, 1), Vector3(-1, 0, 1), Vector3(1, 0, -1), Vector3(-1, 0, -1)]: box.call(Vector3(0.14, 3.0, 0.14), q * 1.1 + Vector3.UP * 1.5, 1.5)
			for y in [1.0, 2.9]:
				for k in [-1.1, 1.1]: box.call(Vector3(2.3, 0.1, 0.1), Vector3(0, y, k), 1.5); box.call(Vector3(0.1, 0.1, 2.3), Vector3(k, y, 0), 1.5)
			cyl.call(1.55, 1.45, 3.0, Vector3.UP * 4.5, 0.5); cyl.call(1.65, 0.05, 1.1, Vector3.UP * 6.55, 2.5)
			for y in [3.4, 4.1, 4.8, 5.5]: cyl.call(1.57, 1.57, 0.05, Vector3.UP * y, 1.5)
		"plant":
			box.call(Vector3(1.5, 1.0, 1.0), Vector3.UP * 0.7, 3.5); box.call(Vector3(1.6, 0.2, 1.1), Vector3.UP * 0.1, 1.5)
			cyl.call(0.36, 0.36, 0.12, Vector3(-0.36, 1.26, 0), 1.5); cyl.call(0.36, 0.36, 0.12, Vector3(0.38, 1.26, 0), 1.5)
			cyl.call(0.13, 0.13, 1.1, Vector3(1.15, 0.55, 0.2), 3.5); cyl.call(0.2, 0.2, 0.16, Vector3(1.15, 1.18, 0.2), 3.5)
		"shed":
			box.call(Vector3(3.2, 2.7, 2.4), Vector3.UP * 1.35, 4.5); box.call(Vector3(3.4, 0.14, 2.6), Vector3.UP * 2.75, 1.5)
			box.call(Vector3(0.95, 2.05, 0.08), Vector3(0.5, 1.05, 1.2), 1.5)
		"stoop":   # stone steps up to a front door, an iron rail on either side (x -3..0 as the bays, 0.75 high)
			for k in 4:
				var y := 0.76 - 0.19 * k; var z := 0.55 + 0.29 * k
				box.call(Vector3(1.72, y - 0.04, z + 0.2), Vector3(-1.5, (y - 0.04) * 0.5, (z - 0.2) * 0.5), 5.5)
				box.call(Vector3(1.78, 0.04, 0.34 if k > 0 else 0.78), Vector3(-1.5, y - 0.02, z + 0.025 - (0.17 if k > 0 else 0.39)), 5.5)
			for x in [-2.31, -0.69]:
				var run := [Vector3(x, 1.62, 0.16), Vector3(x, 1.62, 0.50), Vector3(x, 1.05, 1.37), Vector3(x, 0.97, 1.46)]
				for low_ in [0.0, 0.72]:
					for i in 3:
						var a: Vector3 = run[i] - Vector3.UP * low_; var b: Vector3 = run[i + 1] - Vector3.UP * low_; var m := CylinderMesh.new()
						m.top_radius = 0.024 if low_ == 0.0 else 0.014; m.bottom_radius = m.top_radius; m.height = a.distance_to(b) + 0.02; m.radial_segments = 8; m.rings = 0
						var way := (b - a).normalized(); var turn := Basis(Vector3.RIGHT, way, Vector3.RIGHT.cross(way)); var A := m.surface_get_arrays(0)
						for q in A[Mesh.ARRAY_INDEX]: st.set_normal(turn * A[Mesh.ARRAY_NORMAL][q]); st.set_uv(Vector2(1.5, 0.0)); st.add_vertex(turn * A[Mesh.ARRAY_VERTEX][q] + (a + b) * 0.5)
				for k in 11:   # uprights: a post at each end, thin bars between
					var z := 0.18 + 0.119 * k; var top := 1.62 if z < 0.5 else lerpf(1.62, 1.05, (z - 0.5) / 0.87); var post := k == 0 or k == 10
					var foot := 0.0 if post else top - 0.73; var r := 0.022 if post else 0.008
					box.call(Vector3(r * 2.0, top - foot, r * 2.0), Vector3(x, (top + foot) * 0.5, z), 1.5)
	st.index()
	return st.commit()

## A shop unlike its neighbours: another sign than any within SIGN_R, another paint than the shop next door.
## Steps of 1/256, which the instance colour holds exactly; the sums are facade.gdshader's own.
const SIGN_R := 45.0
const MAPPED := 5   # with this many real shops about, no others are made up
## want: what must stand in the window (OsmTiles.SHOPS), or -1 for anything.
static func _trade(rng: RandomNumberGenerator, at: Vector2, trades: Array, want := -1) -> float:
	var best := 0.0; var least := INF; var from := rng.randi() % 256
	for i in (24 if want < 0 else 256):
		var id := (rng.randi() % 256) / 256.0 if want < 0 else ((from + i * 37) % 256) / 256.0; var worth := 0.0
		if want >= 0 and window_of(id) != want: continue
		for o in trades:
			var far: float = at.distance_to(o[0])
			if want < 0 and far < SIGN_R and o[1] == sign_of(id): worth += 10.0   # a real shop has its own name up
			if far < 9.0 and o[2] == paint_of(id): worth += 1.0
		if worth < least: least = worth; best = id
		if worth == 0.0: break
	trades.append([at, sign_of(best), paint_of(best)])
	return best
static func sign_of(id: float) -> int: return int(fposmod(id * 91.7, 1.0) * 16.0)
## What stands in the window behind sign s: 0 bottles, 1 dressed figures, 2 jars and tins, 3 fruit (facade.gdshader's own).
static func window_of(id: float) -> int:
	var s := sign_of(id)
	return 0 if s == 7 else 1 if [9, 1, 5, 14].has(s) else 3 if [0, 3, 2].has(s) else 2

## The room behind a shop's glass (shop_rooms.gdshaderinc draws them), by what its name says it is, else by its trade on the map.
enum Room {GENERAL, BAR, BOUTIQUE, TEXTILE, TILE, LAUNDRY, CAFE, GROCERY, DINING, SALON, BOOKS}
const ROOM_WORDS := [[Room.TILE, ["tile", "ceramic", "mosaic"]], [Room.LAUNDRY, ["laund", "washat", "wash &", "cleaners"]], [Room.TEXTILE, ["kham", "textile", "fabric", "rug", "linen", "pottery", "home goods"]],
	[Room.BOUTIQUE, ["ariari", "ariani", "boutique", "vintage", "tokio", "clothing", "apparel", "dress", "tailor", "thrift", "couture"]], [Room.SALON, ["nail", "spa", "salon", "barber", "hair", "tattoo", "beauty", "brow"]],
	[Room.GROCERY, ["deli", "grocer", "organic", "market", "convenience", "bodega", "fruit", "flower"]], [Room.BOOKS, ["book", "gallery", "studio", "records", "comic", "library"]],
	[Room.CAFE, ["coffee", "cafe", "café", "bakery", "bread", "espresso", "tea", "donut", "bagel", "patisserie", "abraço", "ice cream"]],
	[Room.DINING, ["pizza", "taco", "taqueria", "burger", "burrito", "ramen", "noodle", "omakase", "sushi", "cucina", "cocina", "restaurant", "kitchen", "grill", "mala", "diner"]],
	[Room.BAR, ["bar", "beer", "wine", "whisk", "cellar", "lounge", "tavern", "pub", "saloon", "cocktail", "lions", "grafton"]]]
const ROOM_OF_SIGN := [Room.GROCERY, Room.LAUNDRY, Room.DINING, Room.GROCERY, Room.GENERAL, Room.SALON, Room.CAFE, Room.BAR, Room.BOOKS, Room.GENERAL, Room.BOUTIQUE, Room.TEXTILE, Room.CAFE, Room.DINING, Room.GENERAL, Room.GROCERY]
const SIGN_SHARE := [0.32, 0.39, 0.31, 0.26, 0.28, 0.27, 0.44, 0.43, 0.17, 0.29, 0.19, 0.17, 0.13, 0.36, 0.25, 0.25]   # how much of its row each word on shop_signs.png takes up
static func room_of(name: String, trade: int) -> int:
	var low := name.to_lower()
	for w in ROOM_WORDS:
		for k: String in w[1]:
			var i := low.find(k)   # a word begins there: "bar" is not in "Barbara", nor "tea" in "steak"
			if i >= 0 and (i == 0 or not low[i - 1].is_valid_identifier()) and (k.length() > 3 or i + k.length() == low.length() or not low[i + k.length()].is_valid_identifier() or low[i + k.length()] == "s"): return w[0]
	var h := absi(hash(name))
	return [[Room.DINING, Room.BAR, Room.DINING, Room.CAFE], [Room.BOUTIQUE, Room.SALON], [Room.GENERAL, Room.BOOKS], [Room.GROCERY, Room.CAFE]][trade][h % [4, 2, 2, 2][trade]]
## Both in one number for the instance's colour, in steps of 1/256: the room, and how much of its slot the name fills, in eighths.
static func pack_room(room: int, share: float) -> float: return (room + 16.0 * (clampi(ceili(share * 8.0), 1, 8) - 1) + 0.5) / 128.0

## Which wall each real shop [place, name, trade] opens onto: building index -> {wall index -> [[metres along it, shop]]}.
## The wall is the nearest one on a street, of the house the map puts the shop in, or failing that of any house close by.
static func _fronts(near: Array, c: Vector2, kerb: Callable, shops: Array) -> Dictionary:
	var out := {"count": 0, "names": []}   # names: [name, trade] of the nearest ones, as many as a sheet holds; a shop's number is its place there
	shops = shops.duplicate(); shops.sort_custom(func(x, y): return (x[0] as Vector2).distance_squared_to(c) < (y[0] as Vector2).distance_squared_to(c))
	for s in shops:
		var p: Vector2 = s[0]
		if p.distance_to(c) > FRONT_R: continue
		var best := INF; var at := []
		for bi in near.size():
			var b: Array = near[bi][0]
			if b[2] > 1.0 or b[1] < 6.3 or not (near[bi][1] as Rect2).grow(9.0).has_point(p): continue
			var ring: PackedVector2Array = b[0][0]; var inside := Geometry2D.is_point_in_polygon(p, ring)
			for i in ring.size():
				var a := ring[i]; var e := ring[(i + 1) % ring.size()]; var len := a.distance_to(e)
				if len < 3.0: continue
				var d := (e - a) / len; var q := Geometry2D.get_closest_point_to_segment(p, a, e); var far := q.distance_to(p) + (0.0 if inside else 6.0)
				if far >= best or not inside and far > 15.0 or kerb.call((a + e) * 0.5 + Vector2(d.y, -d.x)) >= 16.0: continue
				best = far; at = [bi, i, q.distance_to(a)]
		if at.is_empty(): continue
		if not out.has(at[0]): out[at[0]] = {}
		if not out[at[0]].has(at[1]): out[at[0]][at[1]] = []
		out[at[0]][at[1]].append([at[2], s]); out["count"] += 1
		if out["names"].size() < Signs.SLOTS: out["names"].append([s[1], s[2]])
	return out

## Deals a wall's n bays out to its shops, two bays each where there is room, one where there is not: per bay
## [shop, which of its bays, alone] or null. They keep their order along the wall and stand as near their mapped place as they can.
static func _let(on: Array, n: int, w: float, x0: float) -> Array:
	var out := []; out.resize(n)
	if on.is_empty(): return out
	on = on.duplicate(); on.sort_custom(func(x, y): return x[0] < y[0])
	while on.size() > n: on.remove_at(on.size() / 2)
	var wide := 2 if on.size() * 2 <= n else 1; var k := 0
	for j in on.size():
		var left := (on.size() - 1 - j) * wide   # bays the ones after it need
		k = clampi(roundi((on[j][0] + x0) / w - wide * 0.5), k, n - left - wide)
		for m in wide: out[k + m] = [on[j][1], m, wide == 1]
		k += wide
	return out

static func paint_of(id: float) -> int:
	var x := fposmod(id * 47.3, 1.0)
	return 0 if x < 0.22 else 1 if x < 0.42 else 2 if x < 0.6 else 3 if x < 0.8 else 4

## A shop front bay (x -3..0, y 0..3.3, z out from the wall), UV.x: 0 joinery, 1 glass, 2 sign, 3 cloth, 4 metal, 5 stone, 6 lamp.
static func _shop_mesh(part: String) -> ArrayMesh:
	var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var box := func(x0: float, y0: float, z0: float, x1: float, y1: float, z1: float, kind: float) -> void:
		var m := BoxMesh.new(); m.size = Vector3(x1 - x0, y1 - y0, z1 - z0); var at := Vector3(x0 + x1, y0 + y1, z0 + z1) * 0.5
		var a := m.surface_get_arrays(0)
		for i in a[Mesh.ARRAY_INDEX]:
			st.set_normal(a[Mesh.ARRAY_NORMAL][i]); st.set_uv(Vector2(kind + 0.5, 0.0)); st.add_vertex(a[Mesh.ARRAY_VERTEX][i] + at)
	# A joiner's piece: as box, its edges planed off, so each catches the light.
	var plank := func(x0: float, y0: float, z0: float, x1: float, y1: float, z1: float, kind: float, bev := 0.012) -> void:
		var h := Vector3(x1 - x0, y1 - y0, z1 - z0) * 0.5; var mid := Vector3(x0 + x1, y0 + y1, z0 + z1) * 0.5; var g := h - Vector3.ONE * bev
		var face := func(p: Array, nn: Vector3) -> void:
			for t in range(1, p.size() - 1):
				var tri := [p[0], p[t], p[t + 1]]
				if (tri[1] - tri[0]).cross(tri[2] - tri[0]).dot(nn) > 0.0: tri = [p[0], p[t + 1], p[t]]
				for v in tri: st.set_normal(nn); st.set_uv(Vector2(kind + 0.5, 0.0)); st.add_vertex(mid + v)
		for a in 3:
			var b := (a + 1) % 3; var c := (a + 2) % 3
			for s in [-1.0, 1.0]:
				var p := []; var q := []
				for k in [[-1.0, -1.0], [1.0, -1.0], [1.0, 1.0], [-1.0, 1.0]]:
					var v := Vector3.ZERO; v[a] = h[a] * s; v[b] = g[b] * k[0]; v[c] = g[c] * k[1]; p.append(v)
				var n := Vector3.ZERO; n[a] = s; face.call(p, n)
				for s2 in [-1.0, 1.0]:   # the edge between this face and b's
					q = []
					for k in [[h, g, -1.0], [g, h, -1.0], [g, h, 1.0], [h, g, 1.0]]:
						var v := Vector3.ZERO; v[a] = k[0][a] * s; v[b] = k[1][b] * s2; v[c] = g[c] * k[2]; q.append(v)
					var m := Vector3.ZERO; m[a] = s; m[b] = s2; face.call(q, m.normalized())
	var turned := func(m: PrimitiveMesh, tr: Transform3D, kind: float) -> void:
		var a := m.get_mesh_arrays()
		for i in a[Mesh.ARRAY_INDEX]: st.set_normal((tr.basis * a[Mesh.ARRAY_NORMAL][i]).normalized()); st.set_uv(Vector2(kind + 0.5, 0.0)); st.add_vertex(tr * a[Mesh.ARRAY_VERTEX][i])
	if part == "awning":
		var quad := func(a: Vector3, b: Vector3, c: Vector3, d: Vector3) -> void:   # both faces: cloth is seen from below too
			for f in [[a, b, c, a, c, d], [a, c, b, a, d, c]]:
				var nn: Vector3 = -(f[1] - f[0]).cross(f[2] - f[0]).normalized()
				for v in f: st.set_normal(nn); st.set_uv(Vector2(3.5, 0.0)); st.add_vertex(v)
		quad.call(Vector3(-3, 2.72, 0.1), Vector3(0, 2.72, 0.1), Vector3(0, 2.3, 1.2), Vector3(-3, 2.3, 1.2))
		quad.call(Vector3(-3, 2.3, 1.2), Vector3(0, 2.3, 1.2), Vector3(0, 2.08, 1.2), Vector3(-3, 2.08, 1.2))
		box.call(-3.0, 2.28, 1.17, 0.0, 2.31, 1.2, 4)
		for x in [-2.9, -0.12]: box.call(x, 2.26, 0.0, x + 0.03, 2.29, 1.18, 4)
		st.index(); return st.commit()
	if part == "blade":   # a tall sign standing out from the wall over the door, read from both sides
		box.call(-0.09, 3.55, 0.32, 0.09, 5.95, 0.86, 7)
		for y in [3.7, 5.75]: box.call(-0.02, y, -0.1, 0.02, y + 0.04, 0.34, 4)
		st.index(); return st.commit()
	for x in [-3.0, -0.13]: plank.call(x, 0.0, -0.25, x + 0.13, 2.66, 0.06, 0); plank.call(x - 0.015, 0.0, -0.25, x + 0.145, 0.28, 0.08, 0); plank.call(x + 0.025, 0.40, 0.0, x + 0.105, 2.36, 0.074, 0); plank.call(x - 0.004, 2.44, -0.25, x + 0.134, 2.50, 0.085, 0); plank.call(x - 0.01, 2.5, -0.25, x + 0.14, 2.66, 0.12, 0)
	var glaze := func(x0: float, x1: float) -> void:
		box.call(x0, 0.0, -0.25, x1, 0.5, -0.02, 5); plank.call(x0, 0.5, -0.25, x1, 0.56, 0.04, 0, 0.016)
		box.call(x0, 0.56, -0.25, x1, 2.62, -0.12, 1)
		plank.call(x0, 2.06, -0.13, x1, 2.11, -0.05, 0)
		for y in [0.56, 2.58]: plank.call(x0, y, -0.13, x1, y + 0.04, -0.085, 0, 0.01)   # the beads that hold the pane
		for x in [x0, x1 - 0.035]: plank.call(x, 0.56, -0.13, x + 0.035, 2.62, -0.085, 0, 0.01)
	if part == "shop":
		glaze.call(-2.87, -0.13)
		plank.call(-1.525, 0.56, -0.13, -1.475, 2.62, -0.05, 0)
	else:
		glaze.call(-2.87, -2.05); glaze.call(-0.95, -0.13)
		box.call(-2.05, 0.0, -0.25, -0.95, 0.06, 0.05, 5)
		for x in [-2.05, -1.01]: plank.call(x, 0.0, -0.25, x + 0.06, 2.62, -0.04, 0)
		plank.call(-1.99, 2.14, -0.25, -1.01, 2.2, -0.08, 0); box.call(-1.99, 0.06, -0.25, -1.01, 2.62, -0.2, 1)
		for x in [-1.99, -1.1]: plank.call(x, 0.06, -0.21, x + 0.09, 2.14, -0.15, 0)
		plank.call(-1.9, 0.06, -0.21, -1.1, 0.3, -0.15, 0); plank.call(-1.9, 2.04, -0.21, -1.1, 2.14, -0.15, 0)
		turned.call(_rod(0.013, 0.5), Transform3D(Basis(), Vector3(-1.145, 1.1, -0.095)), 4)
		for y in [0.9, 1.3]: turned.call(_rod(0.009, 0.06), Transform3D(Basis(Vector3.RIGHT, PI * 0.5), Vector3(-1.145, y, -0.12)), 4)
	plank.call(-3.0, 2.62, -0.25, 0.0, 2.7, 0.1, 0, 0.02); box.call(-3.0, 2.7, -0.25, 0.0, 3.2, 0.06, 2)
	plank.call(-3.0, 2.69, 0.0, 0.0, 2.725, 0.082, 0, 0.01); plank.call(-3.0, 3.175, 0.0, 0.0, 3.21, 0.095, 0, 0.012)
	plank.call(-3.0, 3.2, -0.25, 0.0, 3.25, 0.135, 0, 0.02); plank.call(-3.0, 3.24, -0.25, 0.0, 3.285, 0.18, 0, 0.02); plank.call(-3.0, 3.28, -0.25, 0.0, 3.33, 0.23, 0, 0.014)
	for x in [-2.25, -0.75]:   # sign lamps: a bent arm from the wall, a tin shade turned to the sign
		turned.call(_rod(0.045, 0.02, 10), Transform3D(Basis(Vector3.RIGHT, PI * 0.5), Vector3(x, 3.42, 0.01)), 4)
		var bend := [Vector3(x, 3.42, 0.0), Vector3(x, 3.46, 0.12), Vector3(x, 3.60, 0.24), Vector3(x, 3.67, 0.36), Vector3(x, 3.64, 0.46), Vector3(x, 3.55, 0.50)]
		for i in bend.size() - 1:
			var way: Vector3 = (bend[i + 1] - bend[i]).normalized()
			turned.call(_rod(0.011, bend[i].distance_to(bend[i + 1]) + 0.01), Transform3D(Basis(Vector3.RIGHT, way, Vector3.RIGHT.cross(way)), (bend[i] + bend[i + 1]) * 0.5), 4)
		var tip := Basis(Vector3.RIGHT, 0.45); var cup := _rod(0.115, 0.075, 14); cup.top_radius = 0.045; var neck := _rod(0.045, 0.05, 14); neck.top_radius = 0.02
		turned.call(neck, Transform3D(tip, Vector3(x, 3.55, 0.50) - tip.y * 0.02), 6); turned.call(cup, Transform3D(tip, Vector3(x, 3.55, 0.50) - tip.y * 0.082), 6)
	st.index(); return st.commit()

static func _rod(r: float, h: float, sides := 6) -> CylinderMesh:
	var m := CylinderMesh.new(); m.top_radius = r; m.bottom_radius = r; m.height = h; m.radial_segments = sides; m.rings = 0
	return m

## How far a wall's bays run on past a corner between directions d0 and d1 (negative: they stop short).
static func _corner(d0: Vector2, d1: Vector2) -> float:
	var t := tan(minf(absf(d0.angle_to(d1)), 2.0) * 0.5) * OUT_M
	return t if Vector2(d0.y, -d0.x).dot(d1) < 0.0 else -t

## The kit's meshes by part, their surfaces wearing facade.gdshader; mats collects the materials to update each frame.
static func meshes(unit_m: float, bmat: ShaderMaterial, mats: Array) -> Dictionary:
	var out := {}; var made := {}
	for f in ["facade", "escape", "stair", "aircon", "facade-far", "escape-far", "stair-far", "aircon-far"]:
		var root: Node = load("res://assets/kit/%s.glb" % f).instantiate()
		for n: MeshInstance3D in root.find_children("*", "MeshInstance3D", true, false):
			var mesh: Mesh = _capped(n.mesh) if n.name == "base" else n.mesh.duplicate()
			for i in mesh.get_surface_count():
				var src: BaseMaterial3D = mesh.surface_get_material(i); var nm := src.resource_name
				if not made.has(nm):
					var m := ShaderMaterial.new(); m.shader = load("res://shaders/facade.gdshader"); made[nm] = m; mats.append(m)
					var kind := 5
					for k in [["plaster", 0], ["objects", 1], ["glass", 2], ["trim_01", 3], ["trim_02", 4]]: if nm.ends_with(k[0]): kind = k[1]
					m.set_shader_parameter("part_kind", kind); m.set_shader_parameter("unit_m", unit_m)
					
					for k in [["t_albedo", "color"], ["t_normal", "normal"]]: m.set_shader_parameter(k[0], load("res://assets/kit/%s_%s.jpg" % [_tex(nm), k[1]]))
					for t in ["brick", "wbrick", "plaster"]:
						for pre in ["t_", "n_"]: m.set_shader_parameter(pre + t, bmat.get_shader_parameter(pre + t))
				mesh.surface_set_material(i, made[nm])
			out[String(n.name) + ("-far" if f.ends_with("-far") else "")] = mesh
		root.free()
	return out

## The kit's stone base is a strip open at both ends; closed here, back to the mapped wall, for where a shop starts beside it.
static func _capped(src: Mesh) -> ArrayMesh:
	var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var A: Array = src.surface_get_arrays(0); var V: PackedVector3Array = A[Mesh.ARRAY_VERTEX]; var U: PackedVector2Array = A[Mesh.ARRAY_TEX_UV]; var box := src.get_aabb()
	var uv := func(p: Vector3) -> Vector2:   # the face's own picture at the corner of it nearest p
		var best := 0
		for i in V.size(): if V[i].distance_squared_to(p) < V[best].distance_squared_to(p): best = i
		return U[best]
	var z := box.end.z; var low: Vector2 = uv.call(Vector3(box.end.x, 0.0, z)); var high: Vector2 = uv.call(Vector3(box.end.x, box.end.y - 0.01, z)); var other: Vector2 = uv.call(Vector3(box.position.x, 0.0, z))
	var per := (other - low) / box.size.x   # picture per metre along the wall
	for x in [box.position.x, box.end.x]:
		var out := signf(x - box.get_center().x); var q := []
		for p in [[-OUT_M, 0.0], [z, 0.0], [z, box.end.y], [-OUT_M, box.end.y]]: q.append([Vector3(x, p[1], p[0]), (low if p[1] == 0.0 else high) + per * (z - p[0])])
		for i in ([0, 2, 1, 0, 3, 2] if out < 0.0 else [0, 1, 2, 0, 2, 3]):
			st.set_normal(Vector3(out, 0.0, 0.0)); st.set_tangent(Plane(0.0, 0.0, -out, 1.0)); st.set_uv(q[i][1]); st.add_vertex(q[i][0])
	st.index()   # or the strip's own indices would leave the ends out
	st.append_from(src, 0, Transform3D.IDENTITY); st.set_material(src.surface_get_material(0))
	return st.commit()

## A rooftop or shop front piece's mesh with its material.
static func roof_part(part: String, unit_m: float, mats: Array) -> Mesh:
	var m := ShaderMaterial.new(); m.shader = load("res://shaders/facade.gdshader"); mats.append(m)
	var shop := part.begins_with("shop") or part == "awning" or part == "blade"
	m.set_shader_parameter("part_kind", 7 if shop else 6); m.set_shader_parameter("unit_m", unit_m)
	if shop: m.set_shader_parameter("t_albedo", load("res://assets/kit/shop_signs.png"))
	var mesh := _shop_mesh(part) if shop else _roof_mesh(part); mesh.surface_set_material(0, m)
	return mesh

## The soft dark where something meets the pavement (contact.gdshader): along a wall's bay (x -3..0), or round a thing standing on it.
static func shade_mesh(wall: bool) -> Mesh:
	var pm := PlaneMesh.new(); pm.size = Vector2(3.0, 0.9) if wall else Vector2.ONE; pm.center_offset = Vector3(-1.5, SHADE_Y, 0.45) if wall else Vector3.UP * SHADE_Y
	var m := ShaderMaterial.new(); m.shader = load("res://shaders/contact.gdshader"); m.set_shader_parameter("wall", 1.0 if wall else 0.0); m.set_shader_parameter("dark", 0.5 if wall else 0.74); m.set_shader_parameter("core", 0.25 if wall else 0.45)
	pm.material = m; return pm

## A kit material's texture name: the models carry no images of their own.
static func _tex(material: String) -> String:
	return material.trim_prefix("modular_urban_apartments_facade_").replace("glass", "objects").replace("exterior_aircon_unit_02", "exterior_aircon_unit_01").get_slice(".", 0)

## A piece of street furniture's mesh with its photographed surfaces.
static func prop_mesh(f: String) -> Mesh:
	var root: Node = load("res://assets/kit/%s.glb" % f).instantiate()
	var mesh: Mesh = (root.find_children("*", "MeshInstance3D", true, false)[0] as MeshInstance3D).mesh.duplicate(); root.free()
	for i in mesh.get_surface_count():
		var t := _tex(mesh.surface_get_material(i).resource_name); var m := StandardMaterial3D.new()
		m.albedo_texture = load("res://assets/kit/%s_color.jpg" % t); m.normal_enabled = true; m.normal_texture = load("res://assets/kit/%s_normal.jpg" % t)
		m.roughness = 0.6
		if f == "bags":   # thin black plastic: grey where it is stretched, and every fold catches the sky
			m.albedo_color = Color(1.9, 1.95, 2.05); m.roughness = 0.52; m.metallic_specular = 0.42; m.normal_scale = 0.9
		mesh.surface_set_material(i, m)
	return mesh
