extends SceneTree
## Turns the .bin files of build_godot_crowd.py into half-float textures (assets/crowd/<name>_anim.res).
func _init() -> void:
	var dir := "res://assets/crowd/"
	var info: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(dir + "crowd.json"))
	for k in info["verts"]:
		var raw := FileAccess.get_file_as_bytes(dir + k + ".bin")
		var img := Image.create_from_data(int(info["verts"][k]), int(info["frames"]) * 4, false, Image.FORMAT_RGBAH, raw)
		var err := ResourceSaver.save(ImageTexture.create_from_image(img), dir + k + "_anim.res", ResourceSaver.FLAG_COMPRESS)
		print("PACKED ", k, " ", img.get_size(), " ", error_string(err))
	quit()
