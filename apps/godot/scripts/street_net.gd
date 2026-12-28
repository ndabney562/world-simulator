class_name StreetNet
## The real streets round the focus, close up, from the map's roads: how far every spot is from the
## nearest kerb (the ground shader draws asphalt, kerbs and paving from it), painted markings, parked
## cars, street lamps and the people on the pavements. Built on a worker with the rest of the city.
const HALF := 300.0        # metres either side of the anchor
const N := 512             # pixels of the kerb map
const PAD := 10.0          # the kerb map is filled this far outside the road
const DRIVE := ["motorway", "trunk", "primary", "secondary", "tertiary", "minor", "service"]
const PROPS := ["hydrant", "bins", "bags", "cabinet", "bike", "meter", "news", "planter", "board", "guard"]   # the first four are photographed (facade.gd), the rest furniture.gd
const PROPS_R := 80.0      # hydrants, bins and the like stand this near the person: smaller than a few pixels beyond
const WALKED := ["primary", "secondary", "tertiary", "minor"]   # roads with pavements, parking and lamps
const PEOPLE_R := 190.0
const PEOPLE_MAX := 260
const LEG := 72.0          # metres the person in view walks before stopping, where the pavement is clear that far
const BLOCK := 200.0       # longest way a passer-by goes before turning back: a whole block, not a stretch of it
const WALK_BACK := 0.7      # metres beside the way up that walkers come back (crowd.gdshader WALK_R * 2)
const BODY := 0.6           # metres from the middle of the walking person to the outside of a swinging arm
const PASS := Stroll.WIDE + 0.85   # metres from the person's way out, towards the houses, that others pass them
const TURN_CLEAR := 6.0     # nothing bulky this near where they turn round: the camera swings past there
const BULKY := ["planter", "board", "news", "cabinet", "bins", "bags"]
## Metres from the middle of each thing to its edge, across the pavement.
const REACH := {"hydrant": 0.3, "bins": 0.55, "bags": 0.5, "cabinet": 0.45, "bike": 0.5, "meter": 0.3, "news": 0.5, "planter": 0.35, "board": 0.45, "guard": 0.5}
const STAND := {"bike": 1.4}   # people stand clear of a bicycle's whole length, not in the row of them
const OWN_HW := 4.6        # half width of the street the focus person stands beside, where the houses leave no more

## Half the width of the road at q running along u, kerb to kerb, from the gap between the houses: they keep a pavement
## of about 40% of it (at most 5.8 m, as on the avenues of Manhattan), the road has the rest: room for the person in view
## in the middle of it, others passing between them and the shops, and trees, racks and people standing at the kerb.
## y: that pavement's width.
static func own_width(q: Vector2, u: Vector2, grounds: Array) -> Vector2:
	var walls := []
	for g in grounds:
		for bl in g["buildings"]:
			var ring: PackedVector2Array = bl[0][0]
			if ring[0].distance_to(q) > 150.0: continue
			for i in ring.size():
				var a := ring[i]; var b := ring[(i + 1) % ring.size()]
				if Geometry2D.get_closest_point_to_segment(q, a, b).distance_to(q) < 40.0: walls.append([a, b])
	var gaps := []
	for sd in [Vector2(-u.y, u.x), Vector2(u.y, -u.x)]:
		var side := []
		for k in range(-6, 7):
			var o := q + u * 5.0 * k; var near := INF
			for w in walls:
				var x = Geometry2D.segment_intersects_segment(o, o + sd * 24.0, w[0], w[1])
				if x != null: near = minf(near, o.distance_to(x))
			if near < INF: side.append(near)
		if side.size() >= 4: side.sort(); gaps.append(side[side.size() / 4])   # the ones that stand out into the street
	if gaps.is_empty(): return Vector2(OWN_HW, 3.0)
	var gap: float = gaps.min()
	var hw := clampf(gap - clampf(gap * 0.4, 1.5, 5.8), OWN_HW, 10.5)
	return Vector2(hw, gap - hw)

## Half the roadway in metres, kerb to kerb, with a parking lane each side where there is room for one.
static func half_w(cls: String) -> float:
	match cls:
		"motorway", "trunk": return 9.0
		"primary": return 8.5
		"secondary": return 7.5
		"tertiary": return 6.5
		"minor": return 5.5
	return 2.5

## The middle of the driving lane, from the middle of the road.
static func lane(hw: float) -> float: return maxf(1.3, (hw - 2.1) * 0.5)

## The point and direction at s metres along line ln (cum: metres at each of its points).
static func at(ln: PackedVector2Array, cum: PackedFloat32Array, s: float) -> Array:
	var i := clampi(cum.bsearch(s) - 1, 0, ln.size() - 2)
	var d := (ln[i + 1] - ln[i]).normalized()
	return [ln[i] + d * (s - cum[i]), d]

## Half width for a road running along the focus person's walk (24 m either way from c): it leaves them their
## pavement, also where the map draws the same street in several pieces or as two carriageways. 0: no room for it.
static func _beside(ln: PackedVector2Array, hw: float, c: Vector2, u: Vector2) -> float:
	var out := hw
	for k in range(-6, 7):
		var p := c + u * (4.0 * k)
		for i in ln.size() - 1:
			if absf(u.cross((ln[i + 1] - ln[i]).normalized())) > 0.35: continue
			var d := Geometry2D.get_closest_point_to_segment(p, ln[i], ln[i + 1]).distance_to(p)
			if d < hw + 1.3: out = minf(out, d - 1.3)
	return out

## Metres from p to the strip of pavement the person in view walks on, out and back: along -u from me for leg metres, from a
## little on the kerb side to Stroll.WIDE on the side of the houses (back).
static func way_off(p: Vector2, me: Vector2, u: Vector2, back: Vector2, leg: float) -> float:
	var q := Vector2(-(p - me).dot(u), (p - me).dot(back))
	return q.distance_to(q.clamp(Vector2(-0.6, -0.2), Vector2(maxf(leg, 0.0), Stroll.WIDE)))

## Whether a thing of this kind can stand at p without the person, or the camera as they turn, going through it.
static func fits(kind: String, p: Vector2, me: Vector2, u: Vector2, back: Vector2, leg: float) -> bool:
	if way_off(p, me, u, back, leg) < BODY + float(REACH[kind]): return false
	if leg <= 0.0 or not BULKY.has(kind): return true
	return minf(p.distance_to(me), p.distance_to(me - u * maxf(leg - 2.6, 0.0) + back * Stroll.WIDE * 0.5)) > TURN_CLEAR

## Everything near anchor c. own: a point on the road the focus person stands beside (INF: none). gy is the height (m) of the ground there.
static func build(c: Vector2, grounds: Array, unit_m: float, gy: float, own: Vector2, hole: Rect2, seed_: int, americas := true, own_hw := OWN_HW) -> Dictionary:
	var rng := RandomNumberGenerator.new(); rng.seed = seed_
	var box := Rect2(c - Vector2(HALF, HALF), Vector2(HALF, HALF) * 2.0)
	# Buildings at 1 m: nothing is put inside one, and a lane between houses is as narrow as it is.
	var bn := int(2.0 * HALF); var solid := PackedByteArray(); solid.resize(bn * bn * 4)
	var houses := 0
	for g in grounds:
		for bl in g["buildings"]:
			if box.has_point(bl[0][0][0]): OsmTiles._fill(solid, bn, 0, box.position, 1.0, bl[0]); houses += 1
		for rr in g["water"]: OsmTiles._fill(solid, bn, 0, box.position, 1.0, rr)
	var clear := func(p: Vector2) -> bool:
		var q := p - box.position
		if q.x < 0.0 or q.y < 0.0 or q.x >= bn or q.y >= bn: return false
		return solid[(int(q.y) * bn + int(q.x)) * 4] == 0 and not hole.has_point(p)
	var own_u := Vector2.RIGHT; var own_d := INF   # which way the focus person's street runs
	if own != Vector2.INF:
		for g in grounds:
			for rd in g["roads"]:
				if not DRIVE.has(rd[1]): continue
				for i in rd[0].size() - 1:
					var d: float = Geometry2D.get_closest_point_to_segment(own, rd[0][i], rd[0][i + 1]).distance_to(own)
					if d < own_d and rd[0][i] != rd[0][i + 1]: own_d = d; own_u = (rd[0][i + 1] - rd[0][i]).normalized()
	if own != Vector2.INF and (own - c).dot(Vector2(-own_u.y, own_u.x)) < 0.0: own_u = -own_u   # as CityLevel.road_c has it
	# Roads near the anchor: [line, metres at each point, half width, class, junctions along it].
	var rds := []; var paths := []
	for g in grounds:
		for rd in g["roads"]:
			var drive: bool = DRIVE.has(rd[1])
			if not drive and rd[1] != "path": continue
			for ln: PackedVector2Array in (rd[2] if rd.size() > 2 else [rd[0]]):
				if ln.size() < 2: continue
				var bb := Rect2(ln[0], Vector2.ZERO)
				for q in ln: bb = bb.expand(q)
				if not box.intersects(bb.grow(10.0)): continue
				if not drive: paths.append(ln); continue
				var cum := PackedFloat32Array([0.0])
				for i in ln.size() - 1: cum.append(cum[i] + ln[i].distance_to(ln[i + 1]))
				if cum[-1] < 1.0: continue
				var hw := half_w(rd[1])
				if own != Vector2.INF and _near(ln, own) < 2.5: hw = own_hw
				elif WALKED.has(rd[1]):   # an old narrow lane: as wide as the houses leave it
					var tight := 0; var tried := 0; var s := 6.0
					while s < cum[-1]:
						var a := at(ln, cum, s); var sd := Vector2(-a[1].y, a[1].x)
						if box.has_point(a[0]):
							tried += 1
							if not clear.call(a[0] + sd * (hw + 1.2)) or not clear.call(a[0] - sd * (hw + 1.2)): tight += 1
						s += 9.0
					if tight * 3 > tried: hw = minf(hw, 3.0)
				if own != Vector2.INF: hw = _beside(ln, hw, c, own_u)
				if hw < 2.0 and rd[1] == "service": continue   # a lane mapped along the pavement itself: they walk there
				hw = maxf(hw, 2.5)
				rds.append([ln, cum, hw, rd[1], []])
	rds.sort_custom(func(a, b): return _near(a[0], c) < _near(b[0], c))   # the counts below run out far off, not here
	_junctions(rds)
	var out := {"near_img": _kerb_map(box.position, rds, paths), "near_rect": Vector4(box.position.x, box.position.y, 2.0 * HALF, 1.0 if not rds.is_empty() else 0.0)}
	out["props"] = {}
	for k in PROPS: out["props"][k] = [] as Array[Transform3D]
	var mv := PackedVector3Array(); var mc := PackedColorArray()
	var lamps: Array[Transform3D] = []; var pxf: Array[Transform3D] = []; var pcd := PackedColorArray(); var walks := []
	var up := func(p: Vector2, y: float) -> Vector3: return Vector3(p.y, gy + y, -p.x) / unit_m
	var white := Color(0.62, 0.62, 0.60); var yellow := Color(0.60, 0.42, 0.05) if americas else white   # the line between two directions
	var quad := func(p: Vector2, d: Vector2, len: float, w: float, col: Color) -> void:
		var a := d * len * 0.5; var b := Vector2(-d.y, d.x) * w * 0.5
		for q in [p - a - b, p + a - b, p + a + b, p - a - b, p + a + b, p - a + b]:
			mv.append(up.call(q, 0.0)); mc.append(col)
	var me := c   # the focus person stands at the anchor
	# Their first walk goes against own_u (stroll.gd): as far as the pavement runs on, clear of houses and crossings.
	# They come back beside it, up to Stroll.WIDE to the right of the way out, by the houses.
	var leg := 0.0; var back_: Vector2 = own_u.orthogonal() if own != Vector2.INF else Vector2.ZERO
	while leg < LEG and own != Vector2.INF:
		var q := me - own_u * (leg + 1.5); var good: bool = clear.call(q) and clear.call(q - back_ * 0.6) and clear.call(q + back_ * 0.6) and clear.call(q + back_ * (Stroll.WIDE + 0.5))
		for rd in rds: good = good and _near(rd[0], q) > rd[2] + 0.6
		if not good: break
		leg += 1.0
	out["leg"] = leg
	var way_end := me - own_u * leg
	var off_way := func(p: Vector2) -> float: return minf(Geometry2D.get_closest_point_to_segment(p, me, way_end).distance_to(p), Geometry2D.get_closest_point_to_segment(p, me + back_ * Stroll.WIDE, way_end + back_ * Stroll.WIDE).distance_to(p))
	var fit := func(kind: String, p: Vector2) -> bool: return me == Vector2.INF or own == Vector2.INF or fits(kind, p, me, own_u, back_, leg)
	var kerb_trees := PackedVector2Array(); var leafy := hash(Vector2i(seed_, 5)) % 100 / 100.0 * 0.35 + 0.45   # some places plant more
	for r in rds:
		var ln: PackedVector2Array = r[0]; var cum: PackedFloat32Array = r[1]; var hw: float = r[2]; var cls: String = r[3]
		if cls == "service": continue
		var total: float = cum[-1]; var jn: Array = r[4]
		var open := func(s: float, m: float) -> bool:   # not inside a junction, or within m of one
			for j in jn: if absf(s - j[0]) < j[1] + m: return false
			return true
		# Lane lines: a double yellow or white line down two-way main roads, dashes on small ones.
		var s := 1.5
		while s < total:
			if open.call(s, 5.5):
				var a := at(ln, cum, s)
				if box.has_point(a[0]) and not hole.has_point(a[0]):
					var sd := Vector2(-a[1].y, a[1].x)
					if cls == "minor":
						if fmod(s, 9.0) < 3.0: quad.call(a[0], a[1], 3.0, 0.12, white)
					elif cls == "motorway" or cls == "trunk" or cls == "primary":
						for k in [-hw * 0.38, hw * 0.38]:
							if fmod(s, 12.0) < 3.0: quad.call(a[0] + sd * k, a[1], 3.0, 0.13, white)
						for k in [-0.12, 0.12]: quad.call(a[0] + sd * k, a[1], 3.05, 0.1, yellow)
					else:
						for k in [-0.12, 0.12]: quad.call(a[0] + sd * k, a[1], 3.05, 0.1, yellow)
			s += 3.0
		if not WALKED.has(cls): continue
		# Crossings: white bars across each arm of a junction, a stop line before them.
		for j in jn:
			if j[2] < 3.6: continue   # an alley joining: no crossing
			for sg in [-1.0, 1.0]:
				var sc: float = j[0] + sg * (j[1] + 2.4)
				if sc < 1.6 or sc > total - 1.6 or not open.call(sc, 1.0): continue
				var a := at(ln, cum, sc); var sd := Vector2(-a[1].y, a[1].x)
				if not box.has_point(a[0]) or hole.grow(2.0).has_point(a[0]): continue
				var x := -hw + 0.7
				while x < hw - 0.3: quad.call(a[0] + sd * x, a[1], 3.0, 0.5, white); x += 1.05
				quad.call(at(ln, cum, clampf(sc + sg * 2.7, 0.0, total))[0] + sd * hw * 0.5 * -sg, sd, hw - 0.5, 0.35, white)
		# Kerbside: parked cars nose to tail with gaps, and lamps.
		for sg in [-1.0, 1.0]:
			if hw >= 4.5:
				s = rng.randf_range(2.0, 7.0)
				var fill := 0.8 if hw < 7.0 else 0.72
				while s < total - 3.0:
					var a := at(ln, cum, s); var d: Vector2 = a[1] * -sg   # facing the way that side drives
					var p: Vector2 = a[0] + Vector2(-a[1].y, a[1].x) * sg * (hw - 1.05)
					if pxf.size() < 900 and rng.randf() < fill and open.call(s, 7.5) and p.distance_to(me) > 11.0 and clear.call(p) and box.has_point(p):
						var fwd := Vector3(d.y, 0.0, -d.x)
						var bs := Basis(fwd, Vector3.UP, fwd.cross(Vector3.UP)).scaled(Vector3.ONE / unit_m)
						pxf.append(Transform3D(bs, up.call(p - d * 2.0, 0.0))); pcd.append(Color(0.5, 0.0, rng.randf(), 4.0 / 400.0))
					s += rng.randf_range(5.5, 6.6)
			s = 9.0 if sg > 0.0 else 23.0
			while s < total:
				var a := at(ln, cum, s); var sd: Vector2 = Vector2(-a[1].y, a[1].x) * sg
				var p: Vector2 = a[0] + sd * (hw + 0.55)
				if lamps.size() < 500 and open.call(s, 2.0) and clear.call(p) and p.distance_to(me) > 14.0 and off_way.call(p) > 0.7:   # none crossing in front of the person as they set off
					var arm := Vector3(-sd.y, 0.0, sd.x)   # over the road
					lamps.append(Transform3D(Basis(arm, Vector3.UP, arm.cross(Vector3.UP)).scaled(Vector3.ONE / unit_m), up.call(p, 0.0)))
				s += 29.0
			# Street trees between the lamps, each in a square of soil, where the houses leave their crowns room.
			s = (9.0 if sg > 0.0 else 23.0) + 9.7 - 29.0
			while s < total:
				if s > 0.0 and rng.randf() < leafy:
					var a := at(ln, cum, s); var sd: Vector2 = Vector2(-a[1].y, a[1].x) * sg
					var p: Vector2 = a[0] + sd * (hw + 0.8)
					if box.has_point(p) and open.call(s, 5.0) and clear.call(p + sd * 1.6) and clear.call(p) and p.distance_to(me) > 7.0 and off_way.call(p) > 0.95:
						kerb_trees.append(p)
						var u: Vector2 = a[1] * 0.65; var w := sd * 0.65
						for q in [p - u - w, p + u - w, p + u + w, p - u - w, p + u + w, p - u + w]: mv.append(up.call(q, 0.156)); mc.append(Color(0.065, 0.048, 0.035))
				s += 9.7 if fposmod(s - (9.0 if sg > 0.0 else 23.0), 29.0) < 15.0 else 19.3
			# On the kerb's edge of the pavement: hydrants, bins with their bags, cabinets.
			s = rng.randf_range(4.0, 14.0)
			while s < total:
				var a := at(ln, cum, s); var sd: Vector2 = Vector2(-a[1].y, a[1].x) * sg
				var pick := rng.randf(); var p: Vector2 = a[0] + sd * (hw + (0.55 if pick < 0.3 else 0.75))
				var kind: String = "hydrant" if pick < 0.3 else ("cabinet" if pick < 0.42 else ("bins" if pick < 0.62 else "bags"))
				if p.distance_to(c) < PROPS_R and open.call(s, 5.0) and clear.call(p) and p.distance_to(me) > 3.5 and fit.call(kind, p) and _apart(p, kerb_trees, 1.3) and absf(fposmod(s - (9.0 if sg > 0.0 else 23.0) + 14.5, 29.0) - 14.5) > 1.2:
					var fwd := Vector3(sd.y, 0.0, -sd.x)
					var bs := Basis(Vector3.UP, rng.randf_range(-0.12, 0.12)) * Basis(Vector3.UP.cross(fwd), Vector3.UP, fwd).scaled(Vector3.ONE / unit_m)
					out["props"][kind].append(Transform3D(bs, up.call(p, 0.153)))
					if kind == "bags" and fit.call(kind, p + a[1] * 0.5): out["props"][kind].append(Transform3D(bs * Basis(Vector3.UP, 2.0), up.call(p + a[1] * 0.5, 0.153)))
				s += rng.randf_range(9.0, 20.0)
			_furnish(out["props"], r, sg, c, unit_m, up, func(p: Vector2, sat: float, m: float) -> bool: return p.distance_to(c) < PROPS_R and open.call(sat, m) and clear.call(p) and p.distance_to(me) > 2.5 and off_way.call(p) > 0.75, clear, kerb_trees, hash(Vector2i(seed_, int(sg) + 7 * int(total))), fit)
			# People: clear straight stretches of pavement to walk along.
			s = 0.0
			while s < total - 6.0:
				if not open.call(s, 1.0): s += 2.0; continue   # start where the junction ends
				var a := at(ln, cum, s + 0.01)
				var run := 4.0
				while run < BLOCK and s + run + 4.0 < total and at(ln, cum, s + run + 4.0)[1].dot(a[1]) > 0.996 and open.call(s + run + 4.0, 1.0): run += 4.0
				if run >= 8.0 and open.call(s, 1.0) and (a[0] as Vector2).distance_to(c) < PEOPLE_R + 30.0: walks.append([a[0], a[1], sg, hw, run])
				s += run
	out["kerb_trees"] = kerb_trees; out["mark_v"] = mv; out["mark_c"] = mc; out["lamps"] = lamps; out["pxf"] = pxf; out["pcd"] = pcd
	# A busy place has more people out: about one for every two houses near, up to PEOPLE_MAX.
	var want := mini(PEOPLE_MAX, 10 + houses * 3 / 2) if not walks.is_empty() else 0
	# Each stretch of pavement has up to two lanes a walker goes up and, turning, comes back beside (crowd.gdshader):
	# all on one lane keep one pace, spaced out, so nobody walks through anybody. Others stand at the kerb.
	var stood := PackedVector2Array(); var wide := PackedFloat32Array(); var berth := PackedFloat32Array()   # what stands on the pavements, and how far each reaches, for a walker and for someone standing: nobody stands in it or walks through it
	for k in out["props"]:
		for t in out["props"][k]: var o: Vector3 = t.origin * unit_m; stood.append(Vector2(-o.z, o.x)); wide.append(REACH[k]); berth.append(STAND.get(k, REACH[k]))
	for t in kerb_trees: stood.append(t); wide.append(0.35); berth.append(0.35)
	var lanes := []; var kerbs := []; var closest := []; var beside := []   # closest: within 32 m of the focus, beside: the pavements in front of the camera
	for w in walks:
		var d: Vector2 = w[1]; var side: Vector2 = Vector2(-d.y, d.x) * w[2]; var p0: Vector2 = w[0] + d; var len: float = w[4] - 2.0
		if p0.distance_to(c) > 90.0 and rng.randf() < 0.3: continue   # a little denser round the focus
		var gap := Geometry2D.get_closest_point_to_segment(c, p0, p0 + d * len).distance_to(c); var here := gap < 32.0
		# Past the person in view people keep to the side of the pavement by the houses, in both directions, a shoulder clear.
		# Only where it is too narrow for that do the lanes stop short of the stretch the person walks.
		var cuts := [[0.0, len]]; var offs := [1.8, 3.25]   # down the middle, clear of the bicycles and the rest along the kerb
		if me != Vector2.INF:
			var m := (me - p0).dot(d); var over := absf((me - p0).dot(side) - w[3])
			if over < 5.0 and m > -9.0 and m < len + 9.0:
				var e: float = (way_end - p0).dot(d); cuts = [[0.0, minf(m, e) - 9.0], [maxf(m, e) + 9.0, len]]
				var mine: float = (me - p0).dot(side) - w[3]
				if mine > 0.0: offs = [mine + PASS, 1.8] + ([mine - WALK_BACK - 1.0] if mine > WALK_BACK + 1.9 else [])
		var used := []
		for off in offs:
			for whole in [[0.0, len]] + (cuts if cuts.size() > 1 else []):
				var run: float = minf(whole[1], len) - maxf(whole[0], 0.0); if run < 5.0: continue
				var a0: Vector2 = p0 + d * maxf(whole[0], 0.0) + side * w[3]; var dir := d
				# The way back lies further from the road: +X of a figure walking along dir is (dir.y, -dir.x).
				if Vector2(d.y, -d.x).dot(side) < 0.0: a0 += d * run; dir = -d
				# Where a stoop, a corner or something on the pavement is in the way, the longest stretch without one,
				# a little to either side if that is longer.
				var ok := true; var best := Vector2.ZERO; var at_off: float = off
				for shift in [0.0, 0.2, -0.2, 0.4]:
					if used.any(func(o): return absf(o - off - shift) < WALK_BACK + 0.5): continue
					var got := _open_run(a0 + side * (off + shift), side * WALK_BACK, dir, run, clear, stood, wide)
					if got.y - got.x > (best.y - best.x) * 1.15 + 0.1: best = got; at_off = off + shift
				run = best.y - best.x; var a: Vector2 = a0 + side * at_off + dir * best.x; var b: Vector2 = a + side * WALK_BACK
				if run < 5.0: continue
				for q in [a, b]:
					for z in [me, way_end, (me + way_end) * 0.5, me + back_ * Stroll.WIDE, way_end + back_ * Stroll.WIDE, (me + way_end) * 0.5 + back_ * Stroll.WIDE]:
						if me != Vector2.INF and Geometry2D.get_closest_point_to_segment(z, q, q + dir * run).distance_to(z) < 0.8: ok = false
				if not ok: continue
				# Beside the person people go clearly slower or clearly faster: at their own pace someone would trail them all the way.
				var pace := rng.randf_range(0.98, 1.42)
				if gap < 9.0: pace += -0.12 if pace < 1.2 else 0.16
				used.append(at_off)
				lanes.append([a, dir, run, pace, 2.0 * (run + PI * WALK_BACK * 0.5), [], here])
				if here: closest.append(lanes[-1])
				if gap < 9.0: beside.append(lanes[-1])
				if whole[1] - whole[0] == len: break   # they go past: no need of the two halves
		kerbs.append([p0, d, side * w[3], len, here])
	var people := []; var tries := 0; var walkers := 0
	# Beside the person's own walk people also stand: talking at the kerb, or before a shop window where nobody passes behind them.
	if me != Vector2.INF and leg > 8.0:
		var s_ := 5.0; var out_ := back_
		var off_lanes := func(p: Vector2) -> float:   # metres to where the nearest passer-by beside them walks
			var b := INF
			for l in beside: for w: Vector2 in [Vector2.ZERO, back_ * WALK_BACK]: b = minf(b, Geometry2D.get_closest_point_to_segment(p, l[0] + w, l[0] + w + l[1] * l[2]).distance_to(p))
			return b
		while s_ < leg + 8.0:
			var on: Vector2 = me - own_u * s_; var shop := rng.randf() < 0.45; var w := 0.0
			while w < 6.0 and (clear.call(on + out_ * (w + 1.05)) if shop else _far_from_roads(rds, on - out_ * w) > 0.55): w += 0.1
			var p: Vector2 = on + out_ * (w - (0.35 if shop else 0.1)) * (1.0 if shop else -1.0); var td: Vector2 = out_.rotated(rng.randf_range(-0.5, 0.5)) if shop else own_u.rotated(rng.randf_range(-0.3, 0.3))
			var q := p + td * 1.25; var two: bool = not shop and rng.randf() < 0.7 and clear.call(q) and _room(q, stood, berth) and off_way.call(q) > 0.95
			var away_from_wall: bool = not shop or (clear.call(p + out_ * 0.9) and clear.call(p + out_ * 0.9 + own_u * 0.5) and clear.call(p + out_ * 0.9 - own_u * 0.5))
			if clear.call(p) and away_from_wall and w < 6.0 and _room(p, stood, berth) and _apart(p, kerb_trees, 1.0) and off_way.call(p) > 0.95 and off_lanes.call(p) > 0.75 and p.distance_to(me) > 3.0:
				people.append([p, td, 0.0, 0.0, rng.randf(), rng.randf()])
				if two: people.append([q, -td, 0.0, 0.0, rng.randf(), rng.randf()])
				s_ += rng.randf_range(4.0, 7.0)
			s_ += 0.8
	while people.size() < want and tries < want * 6 and not kerbs.is_empty():
		tries += 1
		if tries % 6 == 0:   # someone standing at the kerb, looking along the street, often with someone
			var w: Array = kerbs[rng.randi() % kerbs.size()]
			var p: Vector2 = w[0] + w[1] * rng.randf() * w[3] + (w[2] as Vector2) + (w[2] as Vector2).normalized() * 0.4
			var td: Vector2 = (w[1] as Vector2).rotated(rng.randf_range(-0.3, 0.3) + (PI if rng.randf() < 0.5 else 0.0)); var q := p + td * 1.35
			var free: bool = clear.call(p) and clear.call(q) and people.all(func(o): return o[2] > 0.0 or (o[0].distance_to(p) > 1.0 and o[0].distance_to(q) > 1.0))
			free = free and _room(p, stood, berth) and _room(q, stood, berth)
			for tr in kerb_trees: free = free and tr.distance_to(p) > 1.0 and tr.distance_to(q) > 1.0
			if not free or p.distance_to(me) < 3.0 or q.distance_to(me) < 3.0 or off_way.call(p) < 0.9 or off_way.call(q) < 0.9: continue
			people.append([p, td, 0.0, 0.0, rng.randf(), rng.randf()])
			if rng.randf() < 0.6: people.append([q, -td, 0.0, 0.0, rng.randf(), rng.randf()])
			continue
		if lanes.is_empty(): continue
		var l: Array = beside[rng.randi() % beside.size()] if walkers < 18 and not beside.is_empty() else closest[rng.randi() % closest.size()] if walkers < 42 and not closest.is_empty() else lanes[rng.randi() % lanes.size()]
		if not l[6] and rng.randf() * 60.0 > l[2]: continue
		var ph := rng.randf(); var apart := true
		for o in l[5]: apart = apart and absf(wrapf(ph - o, -0.5, 0.5)) * l[4] > (2.4 if walkers % 4 == 0 else 5.5)   # mostly on their own, some close behind another
		if not apart: continue
		l[5].append(ph); walkers += 1
		people.append([l[0], l[1], l[2], l[3], ph, rng.randf()])
	var xf: Array[Transform3D] = []; var cd := PackedColorArray()
	for p in people:
		var f := Vector3(p[1].y, 0.0, -p[1].x)   # the models face +Z
		xf.append(Transform3D(Basis(Vector3.UP.cross(f), Vector3.UP, f).scaled(Vector3.ONE / unit_m), up.call(p[0], 0.0)))
		cd.append(Color(p[4], p[3] / 2.0, p[5], p[2] / 100.0))
	out["people_xf"] = xf; out["people_cd"] = cd
	out["paved"] = smoothstep(150.0, 420.0, houses)   # houses in 600 m: a village has verges, a city paving
	return out

## The longest stretch [from, to] of a walker's lane from a along dir, run metres at most, whose way up and way back (a + back)
## are both clear of the houses and of everything standing on the pavement (pts, each reaching wide).
static func _open_run(a: Vector2, back: Vector2, dir: Vector2, run: float, clear: Callable, pts: PackedVector2Array, wide: PackedFloat32Array) -> Vector2:
	var shut := []   # [from, to] along the lane that something takes up, a shoulder and the turn at the end included
	for i in pts.size():
		var q := pts[i] - a; var m := q.dot(dir); var r := wide[i] + 0.3
		if m > -r - WALK_BACK and m < run + r + WALK_BACK and minf(absf(q.dot(dir.orthogonal())), absf((q - back).dot(dir.orthogonal()))) < r: shut.append([m - r - WALK_BACK * 0.5, m + r + WALK_BACK * 0.5])
	var k := 0.0; var from := 0.0; var best := Vector2.ZERO
	while k <= run:
		var past := 0.0
		if not (clear.call(a + dir * k) and clear.call(a + back + dir * k)): past = k + 2.0
		for s in shut: if k >= s[0] and k <= s[1]: past = maxf(past, s[1] + 0.05)
		if past > 0.0: from = past
		elif k - from > best.y - best.x: best = Vector2(from, k)
		k += 0.5
	return best

## Whether someone can stand at p: an arm's length clear of how far each thing reaches (a bicycle's half length is more than its reach across).
static func _room(p: Vector2, pts: PackedVector2Array, wide: PackedFloat32Array) -> bool:
	for i in pts.size(): if p.distance_to(pts[i]) < wide[i] + 0.8: return false
	return true

## True when p is at least r from every one of pts.
static func _apart(p: Vector2, pts: PackedVector2Array, r: float) -> bool:
	for q in pts: if p.distance_to(q) < r: return false
	return true

## Metres from p to the nearest kerb of roads rds.
static func _far_from_roads(rds: Array, p: Vector2) -> float:
	var b := INF
	for r in rds: b = minf(b, _near(r[0], p) - r[2])
	return b

static func _near(ln: PackedVector2Array, p: Vector2) -> float:
	var b := INF
	for i in ln.size() - 1: b = minf(b, Geometry2D.get_closest_point_to_segment(p, ln[i], ln[i + 1]).distance_to(p))
	return b

## Where roads meet: each road gets [metres along it, half the crossing road's width along it, that road's half width].
## The smaller things along one side of road r: racks, meters and news boxes at the kerb, rails round its trees, planters and
## boards against the houses. free(p, metres along, clear of a junction by) says whether p can be stood on, fit(kind, p) whether that thing leaves the person in view their way.
static func _furnish(props: Dictionary, r: Array, sg: float, c: Vector2, unit_m: float, up: Callable, free: Callable, clear: Callable, trees: PackedVector2Array, seed_: int, fit := func(_k: String, _p: Vector2) -> bool: return true) -> void:
	var rng := RandomNumberGenerator.new(); rng.seed = seed_
	var taken := PackedVector2Array(trees); var ln: PackedVector2Array = r[0]; var cum: PackedFloat32Array = r[1]; var hw: float = r[2]
	for k in ["hydrant", "bins", "bags", "cabinet"]:
		for t in props[k]: var o: Vector3 = t.origin * unit_m; taken.append(Vector2(-o.z, o.x))
	var put := func(kind: String, p: Vector2, sd: Vector2, turn := 0.0) -> void:
		var fwd := Vector3(sd.y, 0.0, -sd.x)
		props[kind].append(Transform3D(Basis(Vector3.UP, turn) * Basis(Vector3.UP.cross(fwd), Vector3.UP, fwd).scaled(Vector3.ONE / unit_m), up.call(p, 0.153)))
	for t in trees:
		if t.distance_to(c) > PROPS_R or _near(ln, t) > hw + 1.4 or not fit.call("guard", t): continue
		for i in ln.size() - 1:
			if Geometry2D.get_closest_point_to_segment(t, ln[i], ln[i + 1]).distance_to(t) > hw + 1.4: continue
			var d := (ln[i + 1] - ln[i]).normalized(); var sd := Vector2(-d.y, d.x) * sg
			if (t - ln[i]).dot(sd) > 0.0 and rng.randf() < 0.7: put.call("guard", t, sd)
			break
	var s := rng.randf_range(3.0, 9.0)
	while s < cum[-1]:
		var a := at(ln, cum, s); var sd: Vector2 = Vector2(-a[1].y, a[1].x) * sg; var pick := rng.randf()
		var kind: String = "bike" if pick < 0.55 else ("meter" if pick < 0.8 else "news"); var p: Vector2 = a[0] + sd * (hw + (0.65 if kind == "bike" else 0.55))
		if free.call(p, s, 3.0) and fit.call(kind, p) and _apart(p, taken, 1.9):
			taken.append(p); put.call(kind, p, sd, rng.randf_range(-0.05, 0.05))
			var p2: Vector2 = p + a[1] * 1.95   # racks come in pairs
			if kind == "bike" and rng.randf() < 0.6 and free.call(p2, s + 1.95, 3.0) and fit.call(kind, p2) and _apart(p2, taken, 1.6): taken.append(p2); put.call(kind, p2, sd, rng.randf_range(-0.05, 0.05) + PI)
		s += rng.randf_range(4.5, 10.0)
	s = rng.randf_range(2.0, 7.0)
	while s < cum[-1]:   # against the houses: out from the kerb until there is no more pavement
		var a := at(ln, cum, s); var sd: Vector2 = Vector2(-a[1].y, a[1].x) * sg; var w := 1.5
		while w < 7.0 and clear.call(a[0] + sd * (hw + w)): w += 0.25
		var kind := "planter" if rng.randf() < 0.65 else "board"; var p: Vector2 = a[0] + sd * (hw + w - (0.75 if kind == "planter" else 1.35))
		if w > 2.9 and w < 7.0 and free.call(p, s, 0.5) and fit.call(kind, p) and _apart(p, taken, 1.4): taken.append(p); put.call(kind, p, sd, 0.0 if kind == "planter" else PI * 0.5 + rng.randf_range(-0.2, 0.2))
		s += rng.randf_range(5.0, 11.0)

static func _junctions(rds: Array) -> void:
	var boxes := []
	for r in rds:
		var bb := Rect2(r[0][0], Vector2.ZERO)
		for q in r[0]: bb = bb.expand(q)
		boxes.append(bb.grow(1.5))
	for i in rds.size():
		for j in range(i + 1, rds.size()):
			if not boxes[i].intersects(boxes[j]): continue
			var a: PackedVector2Array = rds[i][0]; var b: PackedVector2Array = rds[j][0]
			for ai in a.size() - 1:
				var abox := Rect2(a[ai], Vector2.ZERO).expand(a[ai + 1]).grow(1.0)
				if not abox.intersects(boxes[j]): continue
				for bi in b.size() - 1:
					if not abox.intersects(Rect2(b[bi], Vector2.ZERO).expand(b[bi + 1]).grow(1.0)): continue
					var pr := Geometry2D.get_closest_points_between_segments(a[ai], a[ai + 1], b[bi], b[bi + 1])
					if pr[0].distance_to(pr[1]) > 1.0: continue
					var da := (a[ai + 1] - a[ai]).normalized(); var db := (b[bi + 1] - b[bi]).normalized()
					var sn := absf(da.cross(db))
					if sn < 0.25: continue   # one road carrying on as another
					_add_junction(rds[i], rds[i][1][ai] + a[ai].distance_to(pr[0]), rds[j][2], sn)
					_add_junction(rds[j], rds[j][1][bi] + b[bi].distance_to(pr[1]), rds[i][2], sn)

static func _add_junction(r: Array, s: float, hw: float, sn: float) -> void:
	for j in r[4]:
		if absf(j[0] - s) < 4.0: j[1] = maxf(j[1], hw / sn); j[2] = maxf(j[2], hw); return
	r[4].append([s, hw / sn, hw])

## Half-float RGBA: r metres outside the nearest kerb (negative on the road, PAD where none is near), gb the
## nearest road's direction, a the same for footpaths.
static func _kerb_map(o: Vector2, rds: Array, paths: Array) -> Image:
	var f := PackedFloat32Array(); f.resize(N * N * 4)
	for i in range(0, f.size(), 4): f[i] = PAD; f[i + 1] = 1.0; f[i + 3] = PAD
	var s := 2.0 * HALF / N
	for r in rds: _stroke(f, o, s, r[0], r[2], 0)
	for p in paths: _stroke(f, o, s, p, 1.3, 3)
	var img := Image.create_from_data(N, N, false, Image.FORMAT_RGBAF, f.to_byte_array())
	img.convert(Image.FORMAT_RGBAH)
	return img

static func _stroke(f: PackedFloat32Array, o: Vector2, s: float, ln: PackedVector2Array, hw: float, ch: int) -> void:
	var w := hw + PAD
	for i in ln.size() - 1:
		var a := ln[i] - o; var b := ln[i + 1] - o; var ab := b - a
		var len := ab.length()
		if len < 0.01: continue
		var d := ab / len
		var j0 := maxi(0, floori((minf(a.y, b.y) - w) / s)); var j1 := mini(N - 1, ceili((maxf(a.y, b.y) + w) / s))
		for j in range(j0, j1 + 1):
			var y := (j + 0.5) * s
			# Only the pixels of this row within w of the segment's line.
			var x0 := minf(a.x, b.x) - w; var x1 := maxf(a.x, b.x) + w
			if absf(d.y) > 0.05:
				var xm := a.x + (y - a.y) * d.x / d.y; var xw := w / absf(d.y)
				x0 = maxf(x0, xm - xw); x1 = minf(x1, xm + xw)
			var at_ := (j * N + maxi(0, floori(x0 / s))) * 4
			for k in range(maxi(0, floori(x0 / s)), mini(N - 1, ceili(x1 / s)) + 1):
				var rx := (k + 0.5) * s - a.x; var ry := y - a.y
				var t := clampf(rx * d.x + ry * d.y, 0.0, len)
				var ex := rx - d.x * t; var ey := ry - d.y * t
				var e := sqrt(ex * ex + ey * ey) - hw
				if e < f[at_ + ch]:
					f[at_ + ch] = e
					if ch == 0: f[at_ + 1] = d.x; f[at_ + 2] = d.y
				at_ += 4

## A street lamp: a tapered pole, an arm over the road (+X) and its head, in metres.
static func lamp_mesh() -> ArrayMesh:
	var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var pole := CylinderMesh.new(); pole.bottom_radius = 0.09; pole.top_radius = 0.05; pole.height = 7.6; pole.radial_segments = 8; pole.rings = 0
	var foot := CylinderMesh.new(); foot.bottom_radius = 0.19; foot.top_radius = 0.14; foot.height = 0.6; foot.radial_segments = 8; foot.rings = 0
	var arm := CylinderMesh.new(); arm.bottom_radius = 0.045; arm.top_radius = 0.035; arm.height = 2.1; arm.radial_segments = 6; arm.rings = 0
	var head := BoxMesh.new(); head.size = Vector3(0.62, 0.1, 0.24)
	var grey := Color(0.10, 0.11, 0.11)
	ZoomLevel.add_prim(st, pole, Transform3D(Basis(), Vector3(0, 3.8, 0)), grey)
	ZoomLevel.add_prim(st, foot, Transform3D(Basis(), Vector3(0, 0.3, 0)), grey)
	ZoomLevel.add_prim(st, arm, Transform3D(Basis(Vector3.BACK, -PI / 2.0 + 0.12), Vector3(1.0, 7.65, 0)), grey)
	ZoomLevel.add_prim(st, head, Transform3D(Basis(), Vector3(2.1, 7.76, 0)), Color(0.22, 0.23, 0.23))
	st.index()
	return st.commit()
