extends SceneTree
## The volume texture the cells' insides are drawn from (shaders/cell.gdshader): seamless, 64 cubed.
## r soft clouds, g thin folded sheets, b round lumps, a fine grain. Run (needs a window): godot --path apps/godot -s "$PWD/scripts/pack_godot_cell_noise.gd"
func _init() -> void:
	var ch := []
	for k in 4:
		var n := FastNoiseLite.new(); n.seed = 11 + k
		n.noise_type = FastNoiseLite.TYPE_CELLULAR if k == 2 else FastNoiseLite.TYPE_SIMPLEX_SMOOTH
		n.frequency = [0.035, 0.045, 0.11, 0.16][k]; n.fractal_type = [FastNoiseLite.FRACTAL_FBM, FastNoiseLite.FRACTAL_RIDGED, FastNoiseLite.FRACTAL_NONE, FastNoiseLite.FRACTAL_FBM][k]
		n.fractal_octaves = [3, 2, 1, 2][k]; n.cellular_return_type = FastNoiseLite.RETURN_DISTANCE
		ch.append(n.get_seamless_image_3d(64, 64, 64, k == 2))
	var out: Array[Image] = []
	for z in 64:
		var d := PackedByteArray(); d.resize(64 * 64 * 4); var src := []
		for k in 4: src.append((ch[k][z] as Image).get_data())
		for i in 64 * 64: for k in 4: d[i * 4 + k] = src[k][i]
		out.append(Image.create_from_data(64, 64, false, Image.FORMAT_RGBA8, d))
	var t := ImageTexture3D.new(); t.create(Image.FORMAT_RGBA8, 64, 64, 64, false, out)
	print("cell noise ", error_string(ResourceSaver.save(t, "res://assets/molecules/cell_noise.res", ResourceSaver.FLAG_COMPRESS))); quit()
