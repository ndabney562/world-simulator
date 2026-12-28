extends SceneTree
## Turns motion.bin (build_godot_motion.py) into motion.res, and gives every crowd mesh the bone weights of the full
## model it was thinned from, plus a texture of its bones' matrices in every row of the clips: <rig>_bones.res,
## <rig>.res and <rig>-far.res. Run: godot --headless --path apps/godot -s "$PWD/scripts/pack_godot_motion.gd" -- [motion.bin]
const DIR := "res://assets/crowd/"
func _initialize() -> void:   # not _init: a skeleton only takes a pose inside the running tree
	var info: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(DIR + "motion.json"))
	if OS.get_cmdline_user_args().size() > 0:   # new clips; without them only the people are packed again
		var img := Image.create_from_data(info["bones"].size() + 1, int(info["rows"]), false, Image.FORMAT_RGBAH, FileAccess.get_file_as_bytes(OS.get_cmdline_user_args()[0]))
		img.convert(Image.FORMAT_RGBAF); print("motion ", img.get_size(), " ", error_string(ResourceSaver.save(img, DIR + "motion.res", ResourceSaver.FLAG_COMPRESS)))
	var Street = load("res://scripts/street_level.gd"); var Mo = load("res://scripts/motion.gd")
	for rig in Street.RIGS: await _pack(rig, Mo, info)
	quit()

func _to_root(n: Node, root: Node) -> Transform3D:
	var t := Transform3D.IDENTITY
	while n != root and n is Node3D: t = (n as Node3D).transform * t; n = n.get_parent()
	return t

func _pack(rig: String, Mo, info: Dictionary) -> void:
	var fig: Node3D = load("res://assets/people/%s.glb" % rig).instantiate(); root.add_child(fig); await process_frame
	var sk: Skeleton3D = fig.find_children("*", "Skeleton3D", true, false)[0]
	var mi: MeshInstance3D = fig.find_children("*", "MeshInstance3D", true, false)[0]
	var up := _to_root(sk, fig); var mo = Mo.new(sk, up); var skin := mi.skin
	var bone_of := []; for i in skin.get_bind_count(): bone_of.append(skin.get_bind_bone(i) if skin.get_bind_name(i) == &"" else sk.find_bone(skin.get_bind_name(i)))
	# Full model: where each vertex stands in the T-pose (the figure's space) and its four strongest bones.
	var pts := PackedVector3Array(); var wb := []; var used := {}
	for s in mi.mesh.get_surface_count():
		var a := mi.mesh.surface_get_arrays(s); var per: int = a[Mesh.ARRAY_BONES].size() / a[Mesh.ARRAY_VERTEX].size()
		for v in a[Mesh.ARRAY_VERTEX].size():
			var l := []
			for k in per:
				if a[Mesh.ARRAY_WEIGHTS][v * per + k] > 0.02: l.append([a[Mesh.ARRAY_WEIGHTS][v * per + k], a[Mesh.ARRAY_BONES][v * per + k]])
			l.sort_custom(func(x, y): return x[0] > y[0]); l = l.slice(0, 4)
			var p := Vector3.ZERO; var tot := 0.0
			for e in l: p += (up * sk.get_bone_global_rest(bone_of[e[1]]) * skin.get_bind_pose(e[1]) * (a[Mesh.ARRAY_VERTEX][v] as Vector3)) * e[0]; tot += e[0]
			pts.append(p / tot); wb.append(l)
			for e in l: used[e[1]] = true
	var binds := used.keys(); binds.sort(); var slot := {}
	for i in binds.size(): slot[binds[i]] = i
	var grid := {}
	for i in pts.size():
		var g := Vector3i((pts[i] / 0.04).floor())
		if not grid.has(g): grid[g] = []
		grid[g].append(i)
	# A phone in the right hand, as the texting clip holds it: x across the palm, y along the fingers, z out of the palm.
	mo.pose(mo.turns(("f_" if rig.begins_with("female") else "m_") + "cell_phone_textmessage", 70.0))
	var bp := func(b: String) -> Vector3: return (up * sk.get_bone_global_pose(sk.find_bone("Bip01 R " + b))).origin
	var base: Vector3 = (bp.call("Finger1") + bp.call("Finger2") + bp.call("Finger3") + bp.call("Finger4")) / 4.0
	var tips: Vector3 = (bp.call("Finger12") + bp.call("Finger22") + bp.call("Finger32") + bp.call("Finger42")) / 4.0
	var along: Vector3 = (base - (bp.call("Hand") as Vector3)).normalized(); var palm: Vector3 = (tips - base - along * (tips - base).dot(along)).normalized()
	var hand_b := sk.find_bone("Bip01 R Hand"); var hand_i := bone_of.find(hand_b)
	var hold := up * sk.get_bone_global_rest(hand_b) * (up * sk.get_bone_global_pose(hand_b)).affine_inverse() * Transform3D(Basis(along.cross(palm), along, palm), base + palm * 0.024 + along * 0.012)
	sk.reset_bone_poses()
	for far in ["", "-far"]:
		var n: Node3D = load(DIR + rig + far + ".glb").instantiate(); var src: MeshInstance3D = n.find_children("*", "MeshInstance3D", true, false)[0]
		if n is MeshInstance3D: src = n
		var to := _to_root(src, n) if src != n else Transform3D.IDENTITY; to = up * to; var out := ArrayMesh.new()   # the thinned meshes are in the skeleton's own frame (cm)
		var worst := 0.0
		for s in src.mesh.get_surface_count():
			var a := src.mesh.surface_get_arrays(s); var c0 := PackedFloat32Array(); var c1 := PackedFloat32Array(); var vs := PackedVector3Array(); var ns := PackedVector3Array()
			for v in a[Mesh.ARRAY_VERTEX].size():
				var p: Vector3 = to * (a[Mesh.ARRAY_VERTEX][v] as Vector3); var best := -1; var bd := INF; var g := Vector3i((p / 0.04).floor())
				for rad in [1, 3]:
					for x in range(-rad, rad + 1): for y in range(-rad, rad + 1): for z in range(-rad, rad + 1):
						for i in grid.get(g + Vector3i(x, y, z), []):
							var d := p.distance_squared_to(pts[i])
							if d < bd: bd = d; best = i
					if best >= 0: break
				worst = maxf(worst, sqrt(bd)); var l: Array = wb[best] if best >= 0 else [[1.0, binds[0]]]
				if far != "": l = l.slice(0, 2)
				var tot := 0.0; for e in l: tot += e[0]
				for k in 4: c0.append(float(slot[l[k][1]]) if k < l.size() else 0.0); c1.append(l[k][0] / tot if k < l.size() else 0.0)
				vs.append(p); ns.append((to.basis * (a[Mesh.ARRAY_NORMAL][v] as Vector3)).normalized())
			var uvs: PackedVector2Array = a[Mesh.ARRAY_TEX_UV]; var ix: PackedInt32Array = a[Mesh.ARRAY_INDEX]
			if far == "" and src.mesh.surface_get_material(s).resource_name.contains("body"):   # the phone: UV.x 10 its case, 11 its screen
				var bx := BoxMesh.new(); bx.size = Vector3(0.072, 0.148, 0.009); var ba := bx.get_mesh_arrays(); var at0 := vs.size()
				for v in ba[Mesh.ARRAY_VERTEX].size():
					vs.append(hold * (ba[Mesh.ARRAY_VERTEX][v] as Vector3)); ns.append((hold.basis * (ba[Mesh.ARRAY_NORMAL][v] as Vector3)).normalized())
					uvs.append(Vector2(11.0 if ba[Mesh.ARRAY_NORMAL][v].z > 0.5 else 10.0, 0.5))
					for q in [float(slot[hand_i]), 0.0, 0.0, 0.0]: c0.append(q)
					for q in [1.0, 0.0, 0.0, 0.0]: c1.append(q)
				for q in ba[Mesh.ARRAY_INDEX]: ix.append(at0 + q)
			var arr := []; arr.resize(Mesh.ARRAY_MAX); arr[Mesh.ARRAY_VERTEX] = vs; arr[Mesh.ARRAY_NORMAL] = ns; arr[Mesh.ARRAY_TEX_UV] = uvs; arr[Mesh.ARRAY_INDEX] = ix
			arr[Mesh.ARRAY_CUSTOM0] = c0; arr[Mesh.ARRAY_CUSTOM1] = c1
			out.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr, [], {}, (Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT) | (Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM1_SHIFT))
			out.surface_set_name(s, src.mesh.surface_get_material(s).resource_name)
		n.free(); print(rig, far, " bones ", binds.size(), " farthest match %.3f m " % worst, out.get_aabb(), " ", error_string(ResourceSaver.save(out, DIR + rig + far + ".res", ResourceSaver.FLAG_COMPRESS)))
	# Every row's matrices, T-pose (figure space) to posed; each clip closes with a copy of its first row.
	var sets: Dictionary = Mo.set_of(rig); var clips: Array = sets["walk"] + sets["stand"] + [sets["cough"]]; var table := {"head_y": (up * sk.get_bone_global_rest(sk.find_bone("Bip01 Head")).origin).y}; var rows := 0
	for k in clips: table[k] = {"row": rows, "frames": info["clips"][k]["frames"], "stride": mo.stride(k)}; rows += int(info["clips"][k]["frames"]) + 1
	var w := binds.size() * 3; var data := PackedFloat32Array(); data.resize(w * rows * 4); var o := 0
	var inv := []; for b in binds: inv.append((up * sk.get_bone_global_rest(bone_of[b])).affine_inverse())
	for k in clips:
		for f in int(info["clips"][k]["frames"]) + 1:
			var p: Array = mo.turns(k, f); mo.pose(p); mo.pose(p, mo.feet())
			for i in binds.size():
				var m: Transform3D = up * sk.get_bone_global_pose(bone_of[binds[i]]) * inv[i]
				for r in 3:
					data[o] = m.basis.x[r]; data[o + 1] = m.basis.y[r]; data[o + 2] = m.basis.z[r]; data[o + 3] = m.origin[r]; o += 4
	var tex := Image.create_from_data(w, rows, false, Image.FORMAT_RGBAF, data.to_byte_array()); tex.convert(Image.FORMAT_RGBAH)
	var moved := 0.0; for i in range(0, data.size(), 4): moved = maxf(moved, absf(data[i + 3]))
	assert(moved > 0.3, "the clips move nothing: every row is the T-pose")
	print(rig, " ", tex.get_size(), " ", error_string(ResourceSaver.save(ImageTexture.create_from_image(tex), DIR + rig + "_bones.res", ResourceSaver.FLAG_COMPRESS)))
	var fa := FileAccess.open(DIR + rig + "_clips.json", FileAccess.WRITE); fa.store_string(JSON.stringify(table, " ")); fa.close()
	fig.free()
