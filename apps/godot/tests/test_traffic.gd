extends SceneTree
## Cars at crossings (traffic.gd): they stop behind the bar, one street at a time goes, and none is in another.
const Traffic := preload("res://scripts/traffic.gd")
var fails := 0
func check(ok: bool, what: String) -> void:
	if not ok: fails += 1; print("FAIL: ", what)

func _initialize() -> void:
	# An avenue with streets across it 80 m apart, drawn in pieces, one of the streets the person's own.
	var roads := []
	for y in [-160.0, -80.0, 0.0, 80.0, 160.0]: roads.append([PackedVector2Array(), "minor", [PackedVector2Array([Vector2(-200, y), Vector2(-90, y), Vector2(0, y), Vector2(200, y)])]])
	roads.append([PackedVector2Array(), "secondary", [PackedVector2Array([Vector2(0, -300), Vector2(0, -160), Vector2(0, -80), Vector2(0, -30), Vector2(0, 0), Vector2(0, 80), Vector2(0, 160), Vector2(0, 300)])]])
	var none := func(_a: Vector2, _b: Vector2) -> bool: return false
	var hw := StreetNet.half_w("minor"); var av := StreetNet.half_w("secondary")
	var r: Dictionary = Traffic.plan([{"roads": roads}], Vector2.ZERO, 500.0, Vector2.RIGHT, Vector2(-40, 0), hw, 5, none)
	var at: Array = r["at"]; var cd: PackedColorArray = r["cd"]
	check(at.size() == cd.size() and at.size() > 30, "there is traffic (%d)" % at.size())
	var lit := 0; for c in cd: lit += int(Traffic.signalled(c))
	check(lit > at.size() * 0.8, "it keeps to the signals (%d of %d)" % [lit, at.size()])
	var both := 0; var on_zebra := 0; var hit := 0; var seen := 0; var stood := 0; var jump := 0.0; var popped := 0; var on_red := 0; var against := 0; var went := 0; var inside := {}; var before := {}
	for f in int(Traffic.CYCLE * 10.0 * 2.0):
		var t := f * 0.1; var here := []; var now := {}
		for i in at.size():
			var w: Vector2 = Traffic.where(cd[i], t); if w.y < 0.3: continue
			here.append([at[i][0] + at[i][1] * w.x, at[i][1], w.y, i]); now[i] = w
			if before.has(i): var by: float = absf(w.x - before[i].x); if by < 20.0: jump = maxf(jump, by); stood += int(by < 1e-4)
		for y in [-80.0, 0.0, 80.0]:
			var ew := 0; var ns := 0
			for h in here:
				var q: Vector2 = h[0] - Vector2(0, y); var along := absf(h[1].x) > 0.5
				if absf(q.x) < av + 2.35 and absf(q.y) < hw + 2.35 and h[2] > 0.9:   # some of the car is on the crossing
					if along: ew += 1
					else: ns += 1
					var half := 0 if along else 1; var key := Vector2i(h[3], int(y))
					if Traffic.signalled(cd[h[3]]):
						against += int(Traffic.light(1 - half, t) == 2)
						if not inside.has(key) or inside[key] < f - 1: went += 1; on_red += int(Traffic.light(half, t) == 0)
						inside[key] = f
			seen += int(ew + ns > 0); both += int(ew > 0 and ns > 0)
		for i in here.size():
			for j in i:
				var a: Array = here[i]; var b: Array = here[j]
				if absf(a[0].x - b[0].x) + absf(a[0].y - b[0].y) > 5.0: continue
				var ea := Vector2(2.2, 0.9) if absf(a[1].x) > 0.5 else Vector2(0.9, 2.2); var eb := Vector2(2.2, 0.9) if absf(b[1].x) > 0.5 else Vector2(0.9, 2.2); var g: Vector2 = (a[0] - b[0]).abs() - ea - eb
				hit += int(g.x < 0.0 and g.y < 0.0)
		# As the lights change everyone waiting is clear of the zebra.
		if f % int(Traffic.CYCLE * 5.0) == 0:
			for h in here:
				var q: Vector2 = h[0]; if absf(q.x) < 60.0 and absf(q.y) < 60.0 and h[2] > 0.9 and absf(h[1].x) > 0.5 and absf(q.x) < av + 2.35 + 3.0: on_zebra += 1
		before = now
	check(seen > 100 and both == 0, "one street at a time has the crossing (%d of %d moments both)" % [both, seen])
	check(went > 50 and on_red == 0, "every car drives onto a crossing on green or amber (%d of %d on red)" % [on_red, went])
	check(against == 0, "and is off it before the other street's green (%d)" % against)
	var clash := 0; var bad_walk := 0; var shown := {}
	for f in 560:
		var t := f * 0.05; clash += int(Traffic.light(0, t) != 0 and Traffic.light(1, t) != 0)
		for h in 2: shown[Traffic.light(h, t)] = true; bad_walk += int(Traffic.walk(h, t) == 2 and Traffic.light(1 - h, t) != 0)
	check(clash == 0 and bad_walk == 0 and shown.size() == 3, "one street at a time is not red, and nobody is told to walk across moving cars (%d, %d)" % [clash, bad_walk])
	# The shaders that move the cars and light the lamps do the same sums.
	for sh in ["res://shaders/signal.gdshader", "res://shaders/car.gdshader"]:
		var src := FileAccess.get_file_as_string(sh)
		for k in ["CYCLE", "GREEN", "AMBER", "WALK", "CLEAR"] if sh.contains("signal") else ["CYCLE", "LAG", "HEADWAY", "GAP", "PULL", "BRAKE", "RUN_OUT"]:
			var i := src.find("const float %s = " % k); var num := src.substr(i + 15 + k.length(), 8).get_slice(";", 0)
			check(i >= 0 and absf(num.to_float() - float((Traffic as Script).get_script_constant_map()[k])) < 1e-4, "%s has traffic.gd's %s (%s)" % [sh.get_file(), k, num])
	check(on_zebra == 0, "they wait behind the zebra (%d on it)" % on_zebra)
	check(hit == 0, "no car is in another (%d)" % hit)
	check(stood > 200 and jump < 2.0, "they stop, and never jump (%d, %.2f m in a tenth)" % [stood, jump])
	# Where one block's car ends its run the next block has one just like it, waiting, so the change is not seen.
	var ends := 0; var met := 0; var e := Traffic.CYCLE - 0.01
	for i in at.size():
		var code := roundi(cd[i].r * 256.0); if not Traffic.signalled(cd[i]) or code / 32 % 2 == 0: continue
		var t0 := e + (code / 8 % 2) * Traffic.CYCLE * 0.5; var stop: Vector2 = at[i][0] + at[i][1] * Traffic.where(cd[i], t0).x; ends += 1
		for j in at.size():
			if j != i and at[j][1].dot(at[i][1]) > 0.99 and absf(cd[j].b - cd[i].b) < 1e-4 and (at[j][0] + at[j][1] * Traffic.where(cd[j], t0 + 0.02).x).distance_to(stop) < 0.3: met += 1; break
	check(ends > 10 and met == ends, "the next block's car takes over where one stops (%d of %d)" % [met, ends])
	# The numbers live through the half floats a multimesh may keep them in.
	var same := true
	for c in cd:
		var im := Image.create_empty(1, 1, false, Image.FORMAT_RGBAH); im.set_pixel(0, 0, c); var h := im.get_pixel(0, 0)
		if Traffic.signalled(c): same = same and roundi(h.r * 256.0) == roundi(c.r * 256.0) and Traffic.signalled(h)
	check(same, "the packed numbers survive half floats")
	var old: Vector2 = Traffic.where(Color(0.5, 0.45, 0.0, 48.0 / 400.0), 0.0); check(absf(old.x - 24.0) < 0.1 and old.y > 0.99, "a car off the signals drives as before")
	print("traffic_tests: %s" % ("PASS" if fails == 0 else "%d FAILED" % fails)); quit(1 if fails else 0)
