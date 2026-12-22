class_name Facade
## Real relief for the mapped buildings close to the person: window bays, doors, string courses and
## cornices from a modelled kit (assets/kit, Poly Haven CC0), set 25 cm out from each mapped wall.
## Further off, and on glass towers, the building shader's painted windows carry on alone.

const R := 130.0            # buildings with a wall this near the anchor are dressed (m)
const OUT_M := 0.25         # how far the bays stand out from the mapped wall: a window's depth
const MAX_BAYS := 5200
const PARTS := ["up_large", "up_small", "up_double", "gr_window", "gr_door", "band", "crown", "base", "escape", "stair", "aircon"]

## plan: CityLevel's buildings [rings, height, min height, tint, cuts]. kerb: Callable(ground point) -> metres from the
## nearest kerb. Returns part -> [transforms, tints, customs (building centre from c, its height and radius)].
static func build(plan: Array, c: Vector2, unit_m: float, kerb: Callable, brick: bool) -> Dictionary:
	var out := {}
	for p in PARTS: out[p] = [[] as Array[Transform3D], PackedColorArray(), PackedColorArray()]
	var near := []
	for b in plan:
		var bb := Rect2(b[0][0][0], Vector2.ZERO)
		for q in b[0][0]: bb = bb.expand(q)
		if bb.grow(R).has_point(c): near.append([b, bb])
	near.sort_custom(func(x, y): return x[1].get_center().distance_squared_to(c) < y[1].get_center().distance_squared_to(c))
	var bays := 0
	for nb in near:
		var b: Array = nb[0]; var h: float = b[1]; var t: Color = b[3]
		if b[2] > 1.0 or h < 5.0 or t.b - t.r >= 0.03 or bays > MAX_BAYS: continue
		var ring: PackedVector2Array = b[0][0]
		var cen := Vector2.ZERO; var rad := 0.0
		for q in ring: cen += q
		cen /= ring.size()
		for q in ring: rad = maxf(rad, q.distance_to(cen))
		var cu := Color(cen.x - c.x, cen.y - c.y, h, rad)
		var rng := RandomNumberGenerator.new(); rng.seed = hash(t.a)
		var shop := fposmod(t.a * 5.13, 1.0) <= 0.45   # the building shader paints these a shop front: kept
		var g0 := 3.3 if shop else 3.75
		var up_h := h - g0 - 0.7
		var floors := maxi(1, roundi(up_h / 3.25)); var sy := up_h / (floors * 3.0)
		if sy < 0.75: continue
		var kinds := [["up_large", "up_large"], ["up_double", "up_double"], ["up_large", "up_double"], ["up_small", "up_large"]]
		var pat: Array = kinds[rng.randi() % kinds.size()]
		var fl: PackedByteArray = b[4][0] if b[4].size() > 0 else PackedByteArray()
		for i in ring.size():
			if i < fl.size() and fl[i] == 1: continue
			var a := ring[i]; var e := ring[(i + 1) % ring.size()]; var len := a.distance_to(e)
			if len < 1.4: continue
			var d := (e - a) / len; var o := Vector2(d.y, -d.x); var mid := (a + e) * 0.5
			if Geometry2D.get_closest_point_to_segment(c, a, e).distance_to(c) > R: continue
			var party := false
			for ob in near:
				if ob[0] != b and ob[1].grow(1.0).has_point(mid) and ob[0][1] > h - 2.0 and Geometry2D.is_point_in_polygon(mid + o * 0.8, ob[0][0][0]): party = true; break
			if party: continue
			var front: bool = kerb.call(mid + o) < 16.0
			# Where two walls meet, their bays meet too: longer round an outer corner, shorter in an inner one.
			var x0 := _corner((a - ring[i - 1]).normalized(), d); var x1 := _corner(d, (ring[(i + 2) % ring.size()] - e).normalized())
			var full := len + x0 + x1; var n := maxi(1, roundi(full / 3.1)); var w := full / n
			var put := func(part: String, k: float, y: float, ys: float, ws := w / 3.0, push := 0.0) -> void:
				# The kit's bays run from x = -3 to 0 with +Z facing out; local X runs from the wall's end to its start.
				var g := a + d * (k * w - x0) + o * (OUT_M + push)
				var bs := Basis(Vector3(-d.y, 0.0, d.x) * ws, Vector3.UP * ys, Vector3(-d.x, 0.0, -d.y)) * Basis().scaled(Vector3.ONE / unit_m)
				out[part][0].append(Transform3D(bs, Vector3(g.y, y, -g.x) / unit_m)); out[part][1].append(t); out[part][2].append(cu)
			var door := rng.randi() % n
			for k in n:
				if not shop:
					put.call("base", k, 0.0, 1.0)
					put.call("gr_door" if front and k == door else ("gr_window" if front else "up_small"), k, 0.75, 1.0)
				put.call("band", k, g0 - (0.0 if shop else 0.25), 0.7)
				for f in floors: put.call(pat[k % 2] if front else "up_small", k, g0 + f * 3.0 * sy, sy)
				put.call("crown", k, h - 0.7, 1.0)
				bays += floors + 1
				if not front and rng.randf() < 0.25: put.call("aircon", k + 0.5, g0 + (rng.randi() % floors) * 3.0 * sy + 0.1, 1.0, 1.0, 0.19)
			if brick and front and floors >= 4 and n >= 3 and rng.randf() < 0.55:
				var ek := clampf(0.5 + rng.randi() % n, 0.8, n - 0.8)
				for f in floors:
					put.call("escape", ek, g0 + f * 3.0 * sy + 0.1, 1.0, 1.0)
					if f < floors - 1: put.call("stair", ek, g0 + f * 3.0 * sy + 0.1, sy, 1.0)
	return out

## How far a wall's bays run on past a corner between directions d0 and d1 (negative: they stop short).
static func _corner(d0: Vector2, d1: Vector2) -> float:
	var t := tan(minf(absf(d0.angle_to(d1)), 2.0) * 0.5) * OUT_M
	return t if Vector2(d0.y, -d0.x).dot(d1) < 0.0 else -t

## The kit's meshes by part, their surfaces wearing facade.gdshader; mats collects the materials to update each frame.
static func meshes(unit_m: float, bmat: ShaderMaterial, mats: Array) -> Dictionary:
	var out := {}; var made := {}
	for f in ["facade", "escape", "stair", "aircon"]:
		var root: Node = load("res://assets/kit/%s.glb" % f).instantiate()
		for n: MeshInstance3D in root.find_children("*", "MeshInstance3D", true, false):
			var mesh: Mesh = n.mesh.duplicate()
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
			out[String(n.name)] = mesh
		root.free()
	return out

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
		m.roughness = 0.3 if f == "bags" else 0.6; mesh.surface_set_material(i, m)
	return mesh
