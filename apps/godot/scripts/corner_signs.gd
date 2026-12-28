class_name CornerSigns
## The street-name signs at the corners near the person: a post with one blade along each street, carrying the names
## those streets have on the map. All of it is one mesh and one picture, made on a worker thread.

const R := 150.0                        # corners nearer the focus than this have signs (m)
const MOST := 24                        # signposts at most
const BLADE := Vector2(0.92, 0.21)      # a blade's length and height (m)
const CELL := Vector2i(288, 64); const COLS := 4; const ROWS := 8   # names on the picture; the last cell is bare metal
const SHORT := {"street": "St", "avenue": "Av", "place": "Pl", "road": "Rd", "boulevard": "Blvd", "square": "Sq", "lane": "La", "drive": "Dr",
	"east": "E", "west": "W", "north": "N", "south": "S"}

## A name as an American street sign has it: "East 7th Street" is "E 7 St".
static func short(t: String) -> String:
	var out := PackedStringArray()
	var words := t.split(" ", false)
	for i in words.size():
		var w := words[i]; var low := w.to_lower()
		var side := ["east", "west", "north", "south"].has(low)
		if SHORT.has(low) and words.size() > 1 and (i == 0) == side: w = SHORT[low]
		elif low.length() > 2 and low.left(-2).is_valid_int() and ["st", "nd", "rd", "th"].has(low.right(2)): w = low.left(-2)
		out.append(w)
	return " ".join(out)

## Where two differently named streets cross, near c: [[point, along the first, its name, along the second, its name]], nearest first.
static func crossings(lines: Array, c: Vector2) -> Array:
	var parts := []; var out := []
	for l in lines:
		var ln: PackedVector2Array = l[0]
		for i in ln.size() - 1:
			if ln[i].distance_to(ln[i + 1]) > 0.5 and Geometry2D.get_closest_point_to_segment(c, ln[i], ln[i + 1]).distance_to(c) < R: parts.append([ln[i], ln[i + 1], l[1]])
	for i in parts.size():
		for j in range(i + 1, parts.size()):
			var a: Array = parts[i]; var b: Array = parts[j]
			if a[2] == b[2]: continue
			var pr := Geometry2D.get_closest_points_between_segments(a[0], a[1], b[0], b[1]); var at := (pr[0] + pr[1]) * 0.5
			if pr[0].distance_to(pr[1]) > 3.0 or at.distance_to(c) > R: continue
			var da: Vector2 = (a[1] - a[0]).normalized(); var db: Vector2 = (b[1] - b[0]).normalized()
			if absf(da.cross(db)) < 0.35: continue
			var again := false   # both halves of a wide road, or two pieces of one, meet the other street at one corner
			for o in out: again = again or o[0].distance_to(at) < 25.0 and (o[2] == a[2] and o[4] == b[2] or o[2] == b[2] and o[4] == a[2])
			if not again: out.append([at, da, a[2], db, b[2]])
	out.sort_custom(func(x, y): return x[0].distance_squared_to(c) < y[0].distance_squared_to(c))
	return out

## kerb: Callable(ground point) -> metres from the nearest kerb, 0 in the road. gy: height of the pavement (m).
## Returns {} or {"v", "n", "uv" (the mesh, model units), "img" (its picture), "posts" (ground points)}.
static func build(lines: Array, c: Vector2, unit_m: float, gy: float, kerb: Callable, americas: bool) -> Dictionary:
	var v := PackedVector3Array(); var n := PackedVector3Array(); var uv := PackedVector2Array(); var foot := PackedVector2Array()
	var names := []; var posts := PackedVector2Array()
	var full := Vector2(CELL * Vector2i(COLS, ROWS)); var bare := Vector2(CELL * Vector2i(COLS - 1, ROWS - 1) + CELL / 2) / full
	var at := func(g: Vector2, y: float) -> Vector3: return Vector3(g.y, gy + y, -g.x) / unit_m
	var quad := func(p: Array, face: Vector3, t: Rect2) -> void:   # p: from the reader's top left, clockwise
		var q := [t.position, Vector2(t.end.x, t.position.y), t.end, Vector2(t.position.x, t.end.y)]
		for i in [0, 1, 2, 0, 2, 3]: v.append(p[i]); n.append(face); uv.append(q[i])
	var metal := Rect2(bare, Vector2.ZERO)
	for x in crossings(lines, c):
		if posts.size() >= MOST: break
		# On two corners across from each other, just inside the kerb.
		var way: Vector2 = (x[1] + x[3]).normalized() if hash(Vector2i(x[0])) % 2 == 0 else (x[1] - x[3]).normalized()
		for side in [1.0, -1.0]:
			var g := Vector2.INF
			for k in range(6, 60):
				var q: Vector2 = x[0] + way * side * k * 0.5; var off: float = kerb.call(q)
				if off > 0.55 and off < 2.5: g = q; break
			if g == Vector2.INF or posts.size() >= MOST: continue
			var near := false
			for o in posts: near = near or o.distance_to(g) < 5.0
			if near: continue
			posts.append(g)
			for i in 6:
				var a0 := Vector2.from_angle(i * TAU / 6.0); var a1 := Vector2.from_angle((i + 1) * TAU / 6.0); var am := (a0 + a1).normalized()
				quad.call([at.call(g + a1 * 0.035, 3.62), at.call(g + a0 * 0.035, 3.62), at.call(g + a0 * 0.035, 0.0), at.call(g + a1 * 0.035, 0.0)], Vector3(am.y, 0.0, -am.x), metal)
			for b in 2:
				var nm: String = short(x[2 + b * 2]) if americas else x[2 + b * 2]
				var slot := names.find(nm)
				if slot < 0:
					if names.size() >= COLS * ROWS - 1: continue
					slot = names.size(); names.append(nm)
				var d: Vector2 = x[1 + b * 2]; var y: float = 3.1 + b * 0.27
				if d.dot(way * side) > 0.0: d = -d   # out over the roadway, towards the crossing
				var cell := Rect2(Vector2(Vector2i(slot % COLS, slot / COLS) * CELL) / full, Vector2(CELL) / full)
				var o := Vector2(-d.y, d.x)
				for f in [1.0, -1.0]:
					var r: Vector2 = d * f   # the reader's right hand
					var from: Vector2 = g + d * (0.04 + (0.0 if f > 0.0 else BLADE.x)) + o * f * 0.012; var to: Vector2 = from + r * BLADE.x
					quad.call([at.call(from, y + BLADE.y), at.call(to, y + BLADE.y), at.call(to, y), at.call(from, y)], Vector3(o.y, 0.0, -o.x) * f, cell)
			while foot.size() < v.size(): foot.append(Vector2(g.y, -g.x) / unit_m)
	if posts.is_empty(): return {}
	return {"v": v, "n": n, "uv": uv, "foot": foot, "posts": posts, "names": names, "img": picture(names, Color(0.0, 0.30, 0.17) if americas else Color(0.05, 0.12, 0.33))}

## The blades' faces: white on the place's colour, inside a thin white border.
static func picture(names: Array, plate: Color) -> Image:
	var img := Image.create_empty(CELL.x * COLS, CELL.y * ROWS, false, Image.FORMAT_RGBA8); img.fill(plate)
	var font := Signs._font(["Helvetica Neue", "Arial"], 600)
	for i in names.size():
		var box := Rect2i(Vector2i(i % COLS, i / COLS) * CELL, CELL)
		img.fill_rect(box.grow(-3), Color(0.9, 0.9, 0.88)); img.fill_rect(box.grow(-5), plate)
		Signs.write(img, box.grow(-6), names[i], font)
	img.fill_rect(Rect2i(CELL * Vector2i(COLS - 1, ROWS - 1), CELL), Color(0.16, 0.17, 0.17))
	img.generate_mipmaps()
	return img
