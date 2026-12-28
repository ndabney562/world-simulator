extends SceneTree
## Rounds off the people's models for the close view: every triangle is split in four, the right forearm and hand
## (where the camera dives in) once more, and each new point is moved out onto the curve its neighbours' normals
## describe (Phong tessellation). Skin weights, UVs and materials are carried over. Writes assets/people/<rig>_round.res.
## Run: godot --headless --path apps/godot -s "$PWD/scripts/pack_godot_round.gd"
const DIR := "res://assets/people/"
const CURVE := 0.72
const TINT := {"female-adult-01": Vector3(1.17, 1.16, 1.42), "male-adult-01": Vector3(0.93, 0.9, 0.9), "female-adult-03": Vector3(1.07, 1.08, 1.12), "male-adult-03": Vector3(1.38, 1.6, 1.71), "female-adult-05": Vector3(0.94, 0.99, 1.1)}   # painted hair over loose locks, mean linear colour
var P: PackedVector3Array; var N: PackedVector3Array; var T: PackedFloat32Array; var U: PackedVector2Array; var B: PackedInt32Array; var W: PackedFloat32Array
var per := 4
var weld := {}; var id := PackedInt32Array(); var mean := []   # position -> point, and the point's mean normal

func _initialize() -> void:
	for rig in load("res://scripts/street_level.gd").RIGS: _round(rig)
	quit()

func _point(i: int) -> void:
	var k := Vector3i((P[i] * 20000.0).round())
	if not weld.has(k): weld[k] = mean.size(); mean.append(Vector3.ZERO)
	id.append(weld[k])

func _key(a: int, b: int) -> int: return (mini(id[a], id[b]) << 32) | maxi(id[a], id[b])

func _split(idx: PackedInt32Array, set_: PackedByteArray) -> Array:
	mean.fill(Vector3.ZERO)
	for i in N.size(): mean[id[i]] += N[i]
	for i in mean.size():
		var m: Vector3 = mean[i]; var n := m.length(); mean[i] = m / maxf(n, 1e-6)
	var sides := {}   # how many of the triangles being split share an edge: at the rim of the set new points stay on the straight edge
	for t in set_.size():
		if set_[t]: for e in 3:
			var k := _key(idx[t * 3 + e], idx[t * 3 + (e + 1) % 3]); sides[k] = sides.get(k, 0) + 1
	var made := {}; var out := PackedInt32Array(); var oset := PackedByteArray()
	for t in set_.size():
		var v := [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]]
		if not set_[t]: out.append_array(v); oset.append(0); continue
		var m := []
		for e in 3: m.append(_mid(v[e], v[(e + 1) % 3], sides, made))
		for q in [v[0], m[0], m[2], m[0], v[1], m[1], m[2], m[1], v[2], m[0], m[1], m[2]]: out.append(q)
		for q in 4: oset.append(1)
	return [out, oset]

func _mid(a: int, b: int, sides: Dictionary, made: Dictionary) -> int:
	var k := (mini(a, b) << 32) | maxi(a, b)
	if made.has(k): return made[k]
	var i := P.size(); made[k] = i; var p := (P[a] + P[b]) * 0.5
	var na: Vector3 = mean[id[a]]; var nb: Vector3 = mean[id[b]]
	if sides[_key(a, b)] >= 2 and na.dot(nb) > 0.1 and na.dot(N[a]) > 0.6 and nb.dot(N[b]) > 0.6:
		p = p.lerp((p - na * (p - P[a]).dot(na) + p - nb * (p - P[b]).dot(nb)) * 0.5, CURVE)
	P.append(p); N.append((N[a] + N[b]).normalized()); U.append((U[a] + U[b]) * 0.5)
	if not T.is_empty():
		var ta := Vector3(T[a * 4], T[a * 4 + 1], T[a * 4 + 2]); var tb := Vector3(T[b * 4], T[b * 4 + 1], T[b * 4 + 2]); var tm := (ta + tb).normalized()
		if not tm.is_finite() or tm.length() < 0.5: tm = ta
		for q in [tm.x, tm.y, tm.z, T[a * 4 + 3]]: T.append(q)
	var w := {}
	for v in [a, b]: for j in per: w[B[v * per + j]] = w.get(B[v * per + j], 0.0) + W[v * per + j] * 0.5
	var l := w.keys(); l.sort_custom(func(x, y): return w[x] > w[y]); var tot := 0.0
	for j in mini(per, l.size()): tot += w[l[j]]
	for j in per: B.append(l[j] if j < l.size() else 0); W.append(w[l[j]] / tot if j < l.size() else 0.0)
	# The same position made from another triangle's own copies of these points must be the same point.
	var pk := Vector3i((p * 20000.0).round())
	if not weld.has(pk): weld[pk] = mean.size(); mean.append(Vector3.ZERO)
	id.append(weld[pk])
	return i

func _round(rig: String) -> void:
	var fig: Node3D = load(DIR + rig + ".glb").instantiate(); var sk: Skeleton3D = fig.find_children("*", "Skeleton3D", true, false)[0]
	var mi: MeshInstance3D = fig.find_children("*", "MeshInstance3D", true, false)[0]; var out := ArrayMesh.new(); var line := ""
	var arm := {}
	for b in mi.skin.get_bind_count():
		var nm := String(mi.skin.get_bind_name(b)); if nm == "": nm = sk.get_bone_name(mi.skin.get_bind_bone(b))
		if nm.contains("R Hand") or nm.contains("R Finger") or nm.contains("R Forearm"): arm[b] = true
	for s in mi.mesh.get_surface_count():
		var a := mi.mesh.surface_get_arrays(s); var mat := mi.mesh.surface_get_material(s)
		if not mat.resource_name.ends_with("opacity"):
			P = a[Mesh.ARRAY_VERTEX]; N = a[Mesh.ARRAY_NORMAL]; U = a[Mesh.ARRAY_TEX_UV]; T = a[Mesh.ARRAY_TANGENT] if a[Mesh.ARRAY_TANGENT] != null else PackedFloat32Array()
			B = PackedInt32Array(Array(a[Mesh.ARRAY_BONES])); W = a[Mesh.ARRAY_WEIGHTS]; per = B.size() / P.size(); weld = {}; id = PackedInt32Array(); mean = []
			for i in P.size(): _point(i)
			var idx: PackedInt32Array = a[Mesh.ARRAY_INDEX]; var set_ := PackedByteArray(); set_.resize(idx.size() / 3); set_.fill(1)
			var r := _split(idx, set_)
			for again in 1:
				idx = r[0]; set_ = r[1]
				for t in set_.size():
					set_[t] = 1
					for e in 3:
						var best := 0; var v := idx[t * 3 + e]
						for j in per: if W[v * per + j] > W[v * per + best]: best = j
						if not arm.has(B[v * per + best]): set_[t] = 0
				r = _split(idx, set_)
			a[Mesh.ARRAY_VERTEX] = P; a[Mesh.ARRAY_NORMAL] = N; a[Mesh.ARRAY_TEX_UV] = U; a[Mesh.ARRAY_BONES] = B; a[Mesh.ARRAY_WEIGHTS] = W; a[Mesh.ARRAY_INDEX] = r[0]
			if not T.is_empty(): a[Mesh.ARRAY_TANGENT] = T
		else:
			# Loose locks: lit as part of the round head, not as flat cards.
			var pv: PackedVector3Array = a[Mesh.ARRAY_VERTEX]; var nv: PackedVector3Array = a[Mesh.ARRAY_NORMAL]; var hb := AABB(pv[0], Vector3.ZERO)
			for q in pv: hb = hb.expand(q)
			var c := hb.get_center(); c.y = hb.end.y - 0.12
			for i in pv.size():
				var o := (pv[i] - c).normalized(); nv[i] = (o + nv[i] * (0.25 if nv[i].dot(o) > 0.0 else -0.25)).normalized()
			a[Mesh.ARRAY_NORMAL] = nv; a[Mesh.ARRAY_TANGENT] = null
			var hm := ShaderMaterial.new(); hm.shader = load("res://shaders/hair.gdshader"); hm.resource_name = mat.resource_name
			hm.set_shader_parameter("albedo", mat.albedo_texture); hm.set_shader_parameter("tint", TINT.get(rig, Vector3.ONE)); mat = hm
		for k in [Mesh.ARRAY_COLOR, Mesh.ARRAY_TEX_UV2, Mesh.ARRAY_CUSTOM0, Mesh.ARRAY_CUSTOM1, Mesh.ARRAY_CUSTOM2, Mesh.ARRAY_CUSTOM3]: a[k] = null   # nothing the materials use
		out.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a, [], {}, Mesh.ARRAY_FLAG_USE_8_BONE_WEIGHTS if per == 8 else 0)
		out.surface_set_material(s, mat); out.surface_set_name(s, mat.resource_name); line += " %d->%d" % [mi.mesh.surface_get_array_index_len(s) / 3, out.surface_get_array_index_len(s) / 3]
	print("ROUND ", rig, line, " ", out.get_aabb(), " ", error_string(ResourceSaver.save(out, DIR + rig + "_round.res", ResourceSaver.FLAG_COMPRESS))); fig.free()
