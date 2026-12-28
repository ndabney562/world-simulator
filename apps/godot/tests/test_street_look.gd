extends SceneTree
## What makes the street read as real: every shop has its own kind of room, signs keep their letters' shape, traffic lights
## stand at the crossings and face the drivers they are for, people swing their arms against their legs and stand with their
## hands by their sides, and the person's way keeps off the shopfronts.
const Signals := preload("res://scripts/signals.gd")
var fails := 0
func check(ok: bool, what: String) -> void:
	if not ok: fails += 1; print("FAIL: ", what)

func _initialize() -> void: go()
func go() -> void:
	shops(); signals(); lane(); racks()
	await people()
	print("street_look_tests: ", "PASS" if fails == 0 else "%d FAILED" % fails); quit(1 if fails else 0)

func shops() -> void:
	var R := Facade.Room
	for w in [["Ariari", R.BOUTIQUE], ["Ariani", R.BOUTIQUE], ["Dö Kham", R.TEXTILE], ["Tile Bar", R.TILE], ["TILE BAR", R.TILE], ["Cosmo's Launderama", R.LAUNDRY], ["Cosmo's Laundromat", R.LAUNDRY], ["Abraço", R.CAFE]]:
		for trade in 4: check(Facade.room_of(w[0], trade) == w[1], "%s has its own kind of room, whatever its trade says (%d)" % [w[0], Facade.room_of(w[0], trade)])
	var codes := {}; var intact := true
	for room in R.size():
		for e in range(1, 9):
			var im := Image.create_empty(1, 1, false, Image.FORMAT_RGBAH); im.set_pixel(0, 0, Color(0, 0, 0, Facade.pack_room(room, e / 8.0)))
			var c := int(im.get_pixel(0, 0).a * 128.0); intact = intact and c % 16 == room and c / 16 == e - 1; codes[c] = true
	check(intact and codes.size() == R.size() * 8, "a shop's room and sign width come through a multimesh's colour (%d)" % codes.size())
	var kinds := {}
	for i in 60: kinds[Facade.room_of("No. %d" % i, i % 4)] = true
	check(kinds.size() >= 6, "shops whose names say nothing differ too (%d kinds)" % kinds.size())
	check(Facade.ROOM_OF_SIGN.size() == Facade.SIGN_SHARE.size(), "every painted sign has a room and a width")
	var src := FileAccess.get_file_as_string("res://shaders/shop_rooms.gdshaderinc")
	for k in [["R_BAR", R.BAR], ["R_BOUTIQUE", R.BOUTIQUE], ["R_TEXTILE", R.TEXTILE], ["R_TILE", R.TILE], ["R_LAUNDRY", R.LAUNDRY], ["R_CAFE", R.CAFE], ["R_BOOKS", R.BOOKS]]:
		check(src.contains("const int %s = %d;" % k), "the shader's %s is the script's" % k[0])
	# A sign's width is really measured: a long name is wide, a short one narrow, each about as wide as its picture is.
	var long := Signs.share("Cosmo's Launderama"); var short := Signs.share("Ariari")
	check(long > 0.35 and short > 0.08 and long > short * 2.0, "names take the room their letters need (%.2f, %.2f)" % [long, short])
	var img := Signs.sheet([["Cosmo's Launderama", 0]]); var x0 := 9999; var x1 := 0
	for x in range(0, Signs.SLOT.x, 2):
		for y in range(0, Signs.SLOT.y, 2):
			if img.get_pixel(x, y).r > 0.3: x0 = mini(x0, x); x1 = maxi(x1, x)
	check(absf(float(x1 - x0) / Signs.SLOT.x - long) < 0.05, "the width measured is the width written (%.2f, %.2f)" % [float(x1 - x0) / Signs.SLOT.x, long])

func signals() -> void:
	var ew := PackedVector2Array([Vector2(-100, 0), Vector2(100, 0)]); var ns := PackedVector2Array([Vector2(20, -100), Vector2(20, 100)])
	var lines := [[ew, "East 7th Street", "minor"], [ns, "1st Avenue", "primary"]]; var x := Vector2(20, 0)
	var kerb := func(g: Vector2) -> float: return maxf(0.0, minf(absf(g.y) - 5.0, absf(g.x - 20.0) - 9.0))
	var signs: Dictionary = CornerSigns.build(lines, Vector2.ZERO, 2.0, -0.8, kerb, true)
	var s: Dictionary = Signals.build(lines, Vector2.ZERO, 2.0, -0.8, kerb, Vector2.RIGHT, signs["posts"], true)
	check(s["posts"].size() == 2 and s["heads"].size() == 8, "two poles, each with lights for both streets, seen both ways (%d, %d)" % [s["posts"].size(), s["heads"].size()])
	for p in s["posts"]:
		check(kerb.call(p) > 0.5 and kerb.call(p) < 2.6, "a pole stands on the pavement (%s)" % p)
		for q in signs["posts"]: check(p.distance_to(q) > 5.0, "on a corner of its own")
	for h in s["heads"]:
		var g: Vector2 = h[0]; var f: Vector2 = h[1]
		check(h[2] == (0 if absf(f.x) > 0.7 else 1), "lights that face along a street go with that street's cars")
		check(kerb.call(g) == 0.0, "they hang out over the road (%s)" % g)
	var kinds := {}; var turned := true; var tall := 0.0
	for i in range(0, s["v"].size(), 3):
		var a: Vector3 = s["v"][i]; var b: Vector3 = s["v"][i + 1]; var c: Vector3 = s["v"][i + 2]
		turned = turned and (c - a).cross(b - a).dot(s["n"][i]) > 0.0; kinds[roundi(s["col"][i].a * 255.0)] = true; tall = maxf(tall, a.y)
	check(turned, "every face shows outward"); check(tall * 2.0 > 5.0 and tall * 2.0 < 7.5, "as tall as a real one (%.1f)" % (tall * 2.0))
	for k in [10, 11, 12, 14, 15, 16, 30, 31]: check(kinds.has(k), "red, amber and green for each street, and a walk box for each (%d)" % k)
	var moved: Dictionary = Signals.build(lines, Vector2.ZERO, 2.0, -0.8, kerb, Vector2.RIGHT, signs["posts"], true, func(g: Vector2) -> bool: return g.distance_to(s["posts"][0]) > 0.6)
	for p in moved["posts"]: check(p.distance_to(s["posts"][0]) > 0.6, "a pole keeps off where people walk")
	check(Signals.build([[ew, "Path", "path"], lines[1]], Vector2.ZERO, 2.0, -0.8, kerb, Vector2.RIGHT, PackedVector2Array(), true).is_empty(), "no lights where a footpath meets a street")

## On a wide New York pavement the person's way out and back leaves room to pass between them and the shops.
func lane() -> void:
	var wall := func(y0: float, y1: float) -> Array: return [[PackedVector2Array([Vector2(-60, y0), Vector2(60, y0), Vector2(60, y1), Vector2(-60, y1)])], 12.0, 0.0]
	var room := StreetNet.own_width(Vector2.ZERO, Vector2.RIGHT, [{"buildings": [wall.call(14.0, 30.0), wall.call(-30.0, -14.0)]}])
	check(room.y > 5.4 and absf(room.x + room.y - 14.0) < 0.2, "a wide street has a wide pavement (%s)" % room)
	var from_kerb: float = 5.99 - StreetNet.OWN_HW + clampf((room.y - 3.6) * 0.3, 0.0, 0.6); var back := room.y - from_kerb - Stroll.WIDE
	check(back > 1.9 and from_kerb > 1.8, "clear of the glass on the way back, and of the kerb on the way out (%.2f, %.2f)" % [back, from_kerb])

## No bicycle rack is like the next: two bicycles, each with parts that turn with its bars.
func racks() -> void:
	var m := Furniture.mesh("bike"); var tags := {}
	for c in m.surface_get_arrays(0)[Mesh.ARRAY_COLOR]: tags[roundi(c.a * 8.0)] = true
	check(tags.size() == 5 and tags.has(8) and tags.has(1) and tags.has(4) and m.surface_get_material(0) is ShaderMaterial, "the rack and each bicycle's frame and front are told apart (%s)" % [tags.keys()])
	var looks := {}
	for i in 12: looks[Furniture.planter_look(i)] = true
	check(looks.size() == 12, "every rack has its own numbers")

func people() -> void:
	var St = load("res://scripts/street_level.gd"); var rig = load("res://scripts/zoom_rig.gd").new()
	var st = St.new(); st.rig = rig; root.add_child(st); await process_frame
	rig.anchor_g = Terrain.ground_of(Terrain.LAT, Terrain.LON); st.update(0.0, 1.0, 1.0, 1.0)
	for k in ["r0", "r1", "r2", "r3"]:
		st.set_focus(k); var sk: Skeleton3D = st.focus_sk; var to: Transform3D = st._to_person(sk)
		var at := func(b: String) -> Vector3: return (to * sk.get_bone_global_pose(sk.find_bone("Bip01 " + b))).origin
		var t0: float = st.walk.parts[2][2] + 1.0; var hand := [[], []]; var foot := [[], []]
		for i in 40:
			st.stroll_t = t0 + i / 20.0; st.animate_focus(1.5, 0.0)
			for s in 2: hand[s].append(at.call(["L Hand", "R Hand"][s]).z); foot[s].append(at.call(["L Toe0", "R Toe0"][s]).z)
		for s in 2:
			var swing: float = hand[s].max() - hand[s].min(); var with := _corr(hand[s], foot[s]); var arms := _corr(hand[0], hand[1])
			check(swing > 0.35 and swing < 0.8 and with < -0.8 and arms < -0.8, "%s: arms swing, against the legs and each other (%.2f m, %.2f, %.2f)" % [k, swing, with, arms])
		if k == "r0" or k == "r1":
			for c in Motion.set_of(St.RIGS[int(k)])["stand"]:
				var far := 0; var n := 0
				if "phone" in c: continue   # a hand at the ear or the screen
				for f in range(0, int(Motion.clip(c)["frames"]), 6):
					st.mo.pose(st.mo.turns(c, f)); n += 1
					far += int(maxf(at.call("L Hand").x - at.call("L UpperArm").x, at.call("R UpperArm").x - at.call("R Hand").x) > 0.24)
				check(far < n * 0.05, "%s: nobody waits with their arms held out (%d of %d)" % [c, far, n])

func _corr(a: Array, b: Array) -> float:
	var ma := 0.0; var mb := 0.0; var ab := 0.0; var aa := 0.0; var bb := 0.0
	for i in a.size(): ma += a[i] / a.size(); mb += b[i] / a.size()
	for i in a.size(): ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2
	return ab / sqrt(aa * bb)
