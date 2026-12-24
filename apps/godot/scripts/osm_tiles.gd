class_name OsmTiles
## Real buildings, roads, water and parks anywhere on Earth, from OpenStreetMap through
## OpenFreeMap's vector tiles (OpenMapTiles schema, zoom 14: about 1.6 km a tile at 50 degrees).
## Data © OpenStreetMap contributors (ODbL), tiles © OpenMapTiles, served by OpenFreeMap;
## the credit is in the Credits panel and on screen whenever map data is drawn.
## Tiles are fetched once and kept in user://osm, so a place seen before needs no network; offline
## the city stays the generated one.
const Z := 14
const TILEJSON := "https://tiles.openfreemap.org/planet"
const HEADERS := ["User-Agent: WorldSimulator/0.1 (open-source zoom app, Godot)"]
const CACHE := "user://osm"
const CREDIT := "© OpenStreetMap contributors · © OpenMapTiles · OpenFreeMap"
const LAYERS := ["building", "transportation", "water", "park", "landcover", "landuse", "poi", "transportation_name"]
static var drawn_frame := -10   # the last frame map data was on screen (the HUD shows the credit)
static func drawn() -> bool: return Engine.get_process_frames() - drawn_frame <= 1
## Map classes that have a front on the street -> what stands in the window (facade.gd TRADES).
const SHOPS := {"restaurant": 0, "fast_food": 0, "cafe": 0, "bar": 0, "beer": 0, "ice_cream": 0, "alcohol_shop": 0, "clothing_store": 1, "hairdresser": 1,
	"laundry": 2, "jewelry": 1, "shop": 2, "library": 2, "pharmacy": 2, "bank": 2, "music": 2, "art_gallery": 2, "furniture": 2, "post": 2, "veterinary": 2,
	"theatre": 2, "cinema": 2, "bakery": 3, "grocery": 3, "butcher": 3}
const NAMED := ["primary", "secondary", "tertiary", "minor", "trunk"]   # classes of road whose names are kept
static var CLASSES := NAMED + SHOPS.keys()
const LEVEL_M := 3.2        # storey height when a building only has levels
const DEFAULT_H := 9.0      # a building with no height in the data
const PLACEHOLDER_H := 5.0  # the tiles' stand-in render_height for a building mapped without one

## Tile (x, y) holding (lat, lon) at zoom z.
static func tile_of(lat: float, lon: float, z := Z) -> Vector2i:
	var n := float(1 << z)
	var lr := deg_to_rad(clampf(lat, -85.0, 85.0))
	return Vector2i(floori((lon + 180.0) / 360.0 * n), floori((1.0 - asinh(tan(lr)) / PI) / 2.0 * n))

## (lat, lon) of a point in tile (x, y): fx, fy are 0..1 across it, from its north-west corner.
static func lat_lon_of(t: Vector2i, fx: float, fy: float, z := Z) -> Vector2:
	var n := float(1 << z)
	return Vector2(rad_to_deg(atan(sinh(PI * (1.0 - 2.0 * (t.y + fy) / n)))), (t.x + fx) / n * 360.0 - 180.0)

## The tiles covering a square of half-width r_m metres round (lat, lon).
static func tiles_round(lat: float, lon: float, r_m: float) -> Array[Vector2i]:
	var dla := r_m / 111320.0; var dlo := r_m / (111320.0 * cos(deg_to_rad(lat)))
	var a := tile_of(lat + dla, lon - dlo); var b := tile_of(lat - dla, lon + dlo)
	var out: Array[Vector2i] = []
	for ty in range(a.y, b.y + 1):
		for tx in range(a.x, b.x + 1): out.append(Vector2i(wrapi(tx, 0, 1 << Z), ty))
	return out

static func cache_path(t: Vector2i) -> String:
	return "%s/%d_%d_%d.pbf" % [CACHE, Z, t.x, t.y]


# --- Mapbox Vector Tile (protobuf) decoding -------------------------------------------------------

## p is [cursor, truncated]: a read past the end stops at the end and marks the tile truncated.
static func _varint(b: PackedByteArray, p: Array) -> int:
	var v := 0; var s := 0
	while true:
		if p[0] >= b.size() or s > 63: p[0] = b.size(); p[1] = true; return 0
		var c := b[p[0]]; p[0] += 1
		v |= (c & 0x7f) << s
		if c < 0x80: return v
		s += 7
	return v

static func _skip(b: PackedByteArray, p: Array, wt: int) -> void:
	match wt:
		0: _varint(b, p)
		1: p[0] += 8
		2: p[0] = _end(b, p)   # never backwards on a bad length
		5: p[0] += 4
		_: p[0] = b.size(); p[1] = true   # groups and unknown wire types: not in vector tiles
	if p[0] > b.size(): p[0] = b.size(); p[1] = true

## The end of a length-delimited field, never past the buffer.
static func _end(b: PackedByteArray, p: Array) -> int:
	var e: int = _varint(b, p) + p[0]
	if e > b.size() or e < p[0]: p[1] = true; return b.size()
	return e

## A submessage read past its own end (a truncated value inside it) marks the tile bad.
static func _inside(p: Array, end: int) -> void:
	if p[0] > end: p[0] = end; p[1] = true

static func _packed(b: PackedByteArray, p: Array) -> PackedInt64Array:
	var end := _end(b, p)
	var out := PackedInt64Array(); var i: int = p[0]
	while i < end:
		var c := b[i]
		if c < 128: out.append(c); i += 1; continue   # one byte, as most are: read in place
		p[0] = i; out.append(_varint(b, p)); i = p[0]
	p[0] = i
	return out

static func _value(b: PackedByteArray, p: Array) -> Variant:
	var end := _end(b, p)
	var v: Variant = null
	while p[0] < end:
		var k := _varint(b, p); var f := k >> 3; var wt := k & 7
		match f:
			1: var e := _end(b, p); v = b.slice(p[0], e).get_string_from_utf8(); p[0] = e
			2: v = b.decode_float(p[0]) if p[0] + 4 <= end else 0.0; p[0] += 4
			3: v = b.decode_double(p[0]) if p[0] + 8 <= end else 0.0; p[0] += 8
			4, 5: v = _varint(b, p)
			6: var z := _varint(b, p); v = (z >> 1) ^ -(z & 1)
			7: v = _varint(b, p) != 0
			_: _skip(b, p, wt)
	_inside(p, end)
	return v

## The tags kept of layers whose features carry far more than is used (a shop's name in seventy languages).
const TAGS := {"poi": ["name", "class"], "transportation_name": ["name", "class"]}
## Geometry commands -> rings / lines in tile units (0..extent).
static func _geom(cmds: PackedInt64Array) -> Array[PackedVector2Array]:
	var out: Array[PackedVector2Array] = []
	var cur := PackedVector2Array(); var x := 0; var y := 0; var i := 0
	while i < cmds.size():
		var c := cmds[i]; i += 1
		var id := c & 7; var cnt := c >> 3
		if id == 7:
			if cur.size() > 0: out.append(cur); cur = PackedVector2Array()
			continue
		for k in cnt:
			if i + 1 >= cmds.size(): i = cmds.size(); break
			var dx := cmds[i]; var dy := cmds[i + 1]; i += 2
			x += (dx >> 1) ^ -(dx & 1); y += (dy >> 1) ^ -(dy & 1)
			if id == 1 and cur.size() > 0: out.append(cur); cur = PackedVector2Array()
			cur.append(Vector2(x, y))
	if cur.size() > 0: out.append(cur)
	return out

## The features of a layer of which only the tags "class" and "name" are kept, and only those of a class in
## CLASSES. `feats` and `vals` are where each one starts. A place of no use is passed over at its class, unread.
static func _few(b: PackedByteArray, p: Array, feats: Array, keys: PackedStringArray, vals: Array) -> Array:
	var out := []; var back: int = p[0]; var ck := keys.find("class"); var nk := keys.find("name"); var read := {}; var size := b.size()
	if ck < 0 or nk < 0: return out
	var good := PackedByteArray(); good.resize(vals.size())   # 0 not looked at, 1 a class of use, 2 not
	for at in feats:
		p[0] = at; var fend := _end(b, p); var ci := -1; var ni := -1; var type := 0; var geom := -1
		while p[0] < fend:
			var fk := _varint(b, p)
			match fk >> 3:
				2:
					var end := _end(b, p); var i: int = p[0]
					while i < end and (ci < 0 or ni < 0):
						var k := b[i]; i += 1
						if k >= 128: p[0] = i - 1; k = _varint(b, p); i = p[0]
						if k == ck or k == nk:
							p[0] = i; var v := _varint(b, p); i = p[0]
							if k == ck: ci = v
							else: ni = v
						else:   # another tag's value: stepped over
							while i < size and b[i] >= 128: i += 1
							i += 1
					p[0] = end
					if ci < 0 or ni < 0 or ci >= vals.size() or ni >= vals.size(): break
					if good[ci] == 0:
						p[0] = vals[ci]; read[ci] = _value(b, p); good[ci] = 1 if CLASSES.has(str(read[ci])) else 2; p[0] = end
					if good[ci] == 2: break
				3: type = _varint(b, p)
				4: geom = p[0]; p[0] = _end(b, p)
				_: _skip(b, p, fk & 7)
		if ci < 0 or ni < 0 or geom < 0 or ci >= vals.size() or ni >= vals.size() or good[ci] != 1: continue
		if not read.has(ni): p[0] = vals[ni]; read[ni] = _value(b, p)
		p[0] = geom
		out.append({"id": -1, "type": type, "tags": {"class": read[ci], "name": read[ni]}, "geom": _geom(_packed(b, p))})
	p[0] = back
	return out

## Decodes the layers in `want` -> {layer: {"extent": e, "features": [{type, tags, geom}]}}.
## A truncated or broken tile gives {"error": "truncated"}.
static func decode(b: PackedByteArray, want: Array = LAYERS) -> Dictionary:
	var out := {}
	var p := [0, false]
	while p[0] < b.size():
		var k := _varint(b, p)
		if k >> 3 != 3 or k & 7 != 2: _skip(b, p, k & 7); continue
		var end := _end(b, p)
		var start: int = p[0]
		# First pass: the name, so unwanted layers are skipped whole.
		var name := ""
		while p[0] < end:
			var lk := _varint(b, p)
			if lk >> 3 == 1:
				var e := _end(b, p); name = b.slice(p[0], e).get_string_from_utf8(); p[0] = e; break
			_skip(b, p, lk & 7)
		if not want.has(name): p[0] = end; continue
		p[0] = start
		var keys: PackedStringArray = []; var vals: Array = []; var few: Array = TAGS.get(name, []); var feats: Array = []; var extent := 4096
		while p[0] < end:
			var lk := _varint(b, p); var f := lk >> 3
			match f:
				2:
					if not few.is_empty(): feats.append(p[0]); p[0] = _end(b, p); continue
					var fend := _end(b, p)
					var ft := {"id": -1, "type": 0, "tags": PackedInt64Array(), "geom": PackedInt64Array()}
					while p[0] < fend:
						var fk := _varint(b, p)
						match fk >> 3:
							1: ft["id"] = _varint(b, p)
							2: ft["tags"] = _packed(b, p)
							3: ft["type"] = _varint(b, p)
							4: ft["geom"] = _packed(b, p)
							_: _skip(b, p, fk & 7)
					_inside(p, fend)
					feats.append(ft)
				3: var e := _end(b, p); keys.append(b.slice(p[0], e).get_string_from_utf8()); p[0] = e
				4:
					if few.is_empty(): vals.append(_value(b, p))
					else: vals.append(p[0]); p[0] = _end(b, p)   # read only if a kept feature uses it
				5: extent = _varint(b, p)
				_: _skip(b, p, lk & 7)
		_inside(p, end)
		if not few.is_empty():
			if extent <= 0: return {"error": "bad extent"}
			out[name] = {"extent": extent, "features": _few(b, p, feats, keys, vals)}
			continue
		var fo: Array = []
		for ft in feats:
			var tags := {}; var tg: PackedInt64Array = ft["tags"]
			for ti in range(0, tg.size() - 1, 2):
				if tg[ti] >= 0 and tg[ti + 1] >= 0 and tg[ti] < keys.size() and tg[ti + 1] < vals.size(): tags[keys[tg[ti]]] = vals[tg[ti + 1]]
			fo.append({"id": ft["id"], "type": ft["type"], "tags": tags, "geom": _geom(ft["geom"])})
		if extent <= 0: return {"error": "bad extent"}
		out[name] = {"extent": extent, "features": fo}
	if p[1] or p[0] > b.size(): return {"error": "truncated"}
	return out

## Signed area of a ring in tile units (y down): positive for the outer rings of polygons.
static func ring_area(r: PackedVector2Array) -> float:
	var a := 0.0
	for i in r.size():
		var p := r[i]; var q := r[(i + 1) % r.size()]
		a += p.x * q.y - q.x * p.y
	return a * 0.5

## A building's height and base in metres from its tags.
static func building_h(tags: Dictionary) -> Vector2:
	var h: float = float(tags.get("render_height", 0.0))
	var mn: float = float(tags.get("render_min_height", 0.0))
	if h <= 0.0: h = DEFAULT_H
	return Vector2(h, mn)

## Polygon rings -> polygons: each outer ring (positive area) with the holes that follow it.
static func polygons(rings: Array) -> Array:
	var out := []
	for r in rings:
		if r.size() < 3: continue
		if ring_area(r) > 0.0: out.append([r])
		elif not out.is_empty(): out[-1].append(r)
	return out

## A building (outline then holes, tile units) cut to the tile's own square 0..ext: tiles carry
## copies of their neighbours' buildings in a buffer round the edge, so each tile keeps only its own
## side and a building across the seam is built in two halves that meet there. Returns
## [[rings, cuts]]: cuts[i][k] is 1 where ring i's edge k lies on the cut (it gets no wall).
static func clip_to_tile(pg: Array, ext: float) -> Array:
	var outer: PackedVector2Array = pg[0]
	var bb := Rect2(outer[0], Vector2.ZERO)
	for q in outer: bb = bb.expand(q)
	var sq := Rect2(0.0, 0.0, ext, ext)
	if sq.encloses(bb): return [[pg, []]]
	if not sq.intersects(bb): return []
	var sqp := PackedVector2Array([Vector2(0, 0), Vector2(ext, 0), Vector2(ext, ext), Vector2(0, ext)])
	var cw := Geometry2D.is_polygon_clockwise(outer)
	# The filled area: the outline cut to the square, then each courtyard cut out of it (a courtyard
	# over the cut becomes a notch; one inside stays a hole).
	var fills: Array[PackedVector2Array] = []
	var holes: Array[PackedVector2Array] = []
	for pc in Geometry2D.intersect_polygons(outer, sqp):
		if Geometry2D.is_polygon_clockwise(pc) == cw: fills.append(pc)
		else: holes.append(pc)
	for hi in range(1, pg.size()):
		var nf: Array[PackedVector2Array] = []
		for f in fills:
			for r in Geometry2D.clip_polygons(f, pg[hi]):
				if Geometry2D.is_polygon_clockwise(r) == cw: nf.append(r)
				else: holes.append(r)
		fills = nf
	var out := []
	for f in fills:
		var rings := [f]
		for h in holes: if Geometry2D.is_point_in_polygon(h[0], f): rings.append(h)
		var cuts := []
		for r in rings:
			var fl := PackedByteArray(); fl.resize(r.size())
			for k in r.size():
				var a: Vector2 = r[k]; var b: Vector2 = r[(k + 1) % r.size()]
				for e in [0.0, ext]:
					if (absf(a.x - e) < 1e-3 and absf(b.x - e) < 1e-3) or (absf(a.y - e) < 1e-3 and absf(b.y - e) < 1e-3): fl[k] = 1
			cuts.append(fl)
		out.append([rings, cuts])
	return out

## The point a piece of a cut building is keyed by, in tile units; INF for a whole building. A tile
## corner inside the building is shared by all its pieces round that corner; otherwise the pieces
## either side of one seam share their cut edges, so the lowest cut-edge end matches.
static func cut_key(rings: Array, cuts: Array, ext: float) -> Vector2:
	var best := Vector2.INF
	for i in cuts.size():
		var fl: PackedByteArray = cuts[i]; var r: PackedVector2Array = rings[i]
		for k in fl.size():
			if fl[k] == 0: continue
			for q in [r[k], r[(k + 1) % r.size()]]:
				var corner := (absf(q.x) < 1e-3 or absf(q.x - ext) < 1e-3) and (absf(q.y) < 1e-3 or absf(q.y - ext) < 1e-3)
				if corner: return q
				if best == Vector2.INF or q.y < best.y - 1e-3 or (absf(q.y - best.y) <= 1e-3 and q.x < best.x): best = q
	return best

## Decoded tile -> features in ground metres of the current field (Terrain.ground_of):
## {"buildings": [[rings, h, min_h, cuts, key]], "roads": [[line, class, own pieces]], "water": [rings], "park": [rings]},
## where rings[0] is the outline and the rest are holes (courtyards, islands).
static func to_ground(t: Vector2i, d: Dictionary) -> Dictionary:
	var a := lat_lon_of(t, 0.0, 0.0); var b := lat_lon_of(t, 1.0, 1.0)
	var nw := Terrain.ground_of(a.x, a.y); var se := Terrain.ground_of(b.x, b.y)
	var out := {"buildings": [], "roads": [], "water": [], "park": [], "shops": [], "names": [], "square": PackedVector2Array([nw, Vector2(se.x, nw.y), se, Vector2(nw.x, se.y)]),
		"has_data": d.values().any(func(l): return l is Dictionary and not l.get("features", []).is_empty())}
	var conv := func(r: PackedVector2Array, ext: float) -> PackedVector2Array:
		var o := PackedVector2Array(); o.resize(r.size())
		var k := (se - nw) / ext
		for i in r.size(): o[i] = nw + r[i] * k
		return o
	var polys := func(lay: String, keep: Callable, into: String) -> void:
		if not d.has(lay): return
		var ext: float = d[lay]["extent"]
		for f in d[lay]["features"]:
			if f["type"] != 3 or not keep.call(f["tags"]): continue
			for pg0 in polygons(f["geom"]):
				for part in (clip_to_tile(pg0, ext) if into == "buildings" else [[pg0, []]]):
					var rr := []
					for r in part[0]: rr.append(conv.call(r, ext))
					if into == "buildings":
						# A building cut by tile seams is keyed (look, stand-in height) by a point on the
						# seam every piece shares (map ids group many buildings, so they cannot key it).
						var hm := building_h(f["tags"]); var key := cut_key(part[0], part[1], ext)
						out[into].append([rr, hm.x, hm.y, part[1], key if key == Vector2.INF else conv.call(PackedVector2Array([key]), ext)[0]])
					else: out[into].append(rr)
	polys.call("building", func(tg): return not tg.get("hide_3d", false), "buildings")
	polys.call("water", func(_tg): return true, "water")
	polys.call("park", func(_tg): return true, "park")
	polys.call("landcover", func(tg): return ["grass", "wood"].has(str(tg.get("class", ""))), "park")
	# Real shops [place, name, trade] and named streets [line, name]; one mapped twice counts once.
	if d.has("poi"):
		var ext: float = d["poi"]["extent"]; var seen := {}
		for f in d["poi"]["features"]:
			var nm := str(f["tags"].get("name", "")).strip_edges(); var cls := str(f["tags"].get("class", ""))
			if f["type"] != 1 or nm == "" or not SHOPS.has(cls) or f["geom"].is_empty(): continue
			var q: Vector2 = f["geom"][0][0]
			if q.x < 0.0 or q.y < 0.0 or q.x >= ext or q.y >= ext: continue   # the next tile's
			var at: Vector2 = conv.call(PackedVector2Array([q]), ext)[0]
			if seen.get(nm, Vector2.INF).distance_to(at) < 20.0: continue
			seen[nm] = at; out["shops"].append([at, nm, SHOPS[cls]])
	if d.has("transportation_name"):
		var ext: float = d["transportation_name"]["extent"]
		for f in d["transportation_name"]["features"]:
			var nm := str(f["tags"].get("name", "")); var cls := str(f["tags"].get("class", ""))
			if f["type"] != 2 or nm == "" or not NAMED.has(cls): continue
			for r in f["geom"]: if r.size() > 1: out["names"].append([conv.call(r, ext), nm, cls])
	if d.has("transportation"):
		var ext: float = d["transportation"]["extent"]
		for f in d["transportation"]["features"]:
			if f["type"] != 2 or str(f["tags"].get("brunnel", "")) == "tunnel": continue
			var cls := str(f["tags"].get("class", ""))
			for r in f["geom"]:
				if r.size() < 2: continue
				# The road cut to the tile's own square: only that part gets trees and cars, so a road
				# carried in the next tile's buffer is not planted twice. The whole line is drawn.
				var own := []
				for piece in Geometry2D.intersect_polyline_with_polygon(r, PackedVector2Array([Vector2(0, 0), Vector2(ext, 0), Vector2(ext, ext), Vector2(0, ext)])):
					if piece.size() >= 2: own.append(conv.call(piece, ext))
				out["roads"].append([conv.call(r, ext), cls, own])
	return out

# --- The ground image: roads, green and water round the street, for the ground shader ---------------

## RGB8 image of n x n pixels over the square of half-width `half` round ground point c:
## r = road, g = park or grass, b = water. `grounds` are to_ground results.
static func raster(c: Vector2, half: float, n: int, grounds: Array) -> Image:
	var s := 2.0 * half / n
	var o := c - Vector2(half, half)
	# Drawn in bands side by side, then joined.
	var bands := 4 if n % 4 == 0 else 1
	var h := n / bands
	var part := []; part.resize(bands)
	var jobs: Array[Callable] = []
	for b in bands: jobs.append(func(): part[b] = _band(o + Vector2(0.0, b * h * s), s, n, h, grounds))
	run_all(jobs)
	var px := PackedByteArray()
	for p in part: px.append_array(p)
	var img := Image.create_from_data(n, n, false, Image.FORMAT_RGBA8, px)
	img.generate_mipmaps()
	return img

## Runs independent jobs at the same time, the last one on the calling thread, and waits for all.
static func run_all(jobs: Array[Callable]) -> void:
	var ids := []
	for i in jobs.size() - 1: ids.append(WorkerThreadPool.add_task(jobs[i], true))
	if not jobs.is_empty(): jobs[-1].call()
	for id in ids: WorkerThreadPool.wait_for_task_completion(id)

## One band of the map image: n pixels wide, h tall, its corner at o.
static func _band(o: Vector2, s: float, n: int, h: int, grounds: Array) -> PackedByteArray:
	var px := PackedByteArray(); px.resize(n * h * 4)
	for g in grounds:
		if g.get("has_data", true): _fill(px, n, 3, o, s, [g["square"]])   # a: where map data covers (an empty tile leaves the coast as it was)
		for rr in g["water"]: _fill(px, n, 2, o, s, rr)
		for rr in g["park"]: _fill(px, n, 1, o, s, rr)
	for g in grounds:
		for rd in g["roads"]: _stroke(px, n, 0, o, s, rd[0], road_half_w(rd[1]))
	return px

## Fills a polygon (outline + holes, even-odd) into channel ch, by scanline; px is n pixels wide.
static func _fill(px: PackedByteArray, n: int, ch: int, o: Vector2, s: float, rings: Array) -> void:
	var nj := px.size() / (n * 4)
	var y0 := INF; var y1 := -INF
	var pr := []
	for r in rings:
		var q := PackedVector2Array(); q.resize(r.size())
		for i in r.size():
			var v: Vector2 = (r[i] - o) / s; q[i] = v; y0 = minf(y0, v.y); y1 = maxf(y1, v.y)
		pr.append(q)
	var j0 := maxi(0, ceili(y0 - 0.5)); var j1 := mini(nj - 1, ceili(y1 - 0.5) - 1)
	if j1 < j0: return
	var rows := []; rows.resize(j1 - j0 + 1)
	for k in rows.size(): rows[k] = []
	for q in pr:
		for i in q.size():
			var a: Vector2 = q[i]; var b: Vector2 = q[(i + 1) % q.size()]
			if a.y == b.y: continue
			var lo := minf(a.y, b.y); var hi := maxf(a.y, b.y)
			for j in range(maxi(j0, ceili(lo - 0.5)), mini(j1, ceili(hi - 0.5) - 1) + 1):
				rows[j - j0].append(a.x + (j + 0.5 - a.y) / (b.y - a.y) * (b.x - a.x))
	for k in rows.size():
		var xs: Array = rows[k]
		if xs.size() < 2: continue
		xs.sort()
		var base := (j0 + k) * n * 4 + ch
		for m in range(0, xs.size() - 1, 2):
			for i in range(maxi(0, ceili(xs[m] - 0.5)), mini(n - 1, ceili(xs[m + 1] - 0.5) - 1) + 1):
				px[base + i * 4] = 255

## Draws a line hw metres either side of its centre into channel ch, softened over one pixel.
static func _stroke(px: PackedByteArray, n: int, ch: int, o: Vector2, s: float, line: PackedVector2Array, hw: float) -> void:
	var w := hw / s; var nj := px.size() / (n * 4)
	for i in line.size() - 1:
		var a: Vector2 = (line[i] - o) / s; var b: Vector2 = (line[i + 1] - o) / s
		var ab := b - a; var l2 := maxf(ab.length_squared(), 1e-6)
		var i0 := maxi(0, floori(minf(a.x, b.x) - w - 1.0)); var i1 := mini(n - 1, ceili(maxf(a.x, b.x) + w + 1.0))
		var j0 := maxi(0, floori(minf(a.y, b.y) - w - 1.0)); var j1 := mini(nj - 1, ceili(maxf(a.y, b.y) + w + 1.0))
		for j in range(j0, j1 + 1):
			for k in range(i0, i1 + 1):
				var p := Vector2(k + 0.5, j + 0.5)
				var t := clampf((p - a).dot(ab) / l2, 0.0, 1.0)
				var v := int(clampf(w + 0.5 - p.distance_to(a + ab * t), 0.0, 1.0) * 255.0)
				var at := (j * n + k) * 4 + ch
				if v > px[at]: px[at] = v

## Road half-width in metres by OpenMapTiles class.
static func road_half_w(cls: String) -> float:
	match cls:
		"motorway", "trunk": return 9.0
		"primary": return 7.5
		"secondary": return 6.5
		"tertiary": return 5.5
		"minor", "service": return 4.0 if cls == "minor" else 2.5
		"path", "track": return 1.2
		"rail", "transit": return 1.8
	return 3.5
