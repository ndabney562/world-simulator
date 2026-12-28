class_name Signs
## Lettering made on the spot: the names real shops and streets have on the map, in any script the device has type for.
## White on black, drawn glyph by glyph into one picture (no viewport, so it can be done on a worker thread).
const SLOTS := 64                      # names on a sheet, two to a row
const SLOT := Vector2i(1024, 64)
## Type by trade (OsmTiles.SHOPS); the first one the device has is used.
const FACES := [[["Futura", "Avenir Next", "Arial"], 700], [["Didot", "Georgia", "Times New Roman"], 500], [["Helvetica Neue", "Arial"], 800],
	[["Rockwell", "Georgia", "Times New Roman"], 700], [["Gill Sans", "Trebuchet MS", "Arial"], 700], [["Copperplate", "Georgia"], 700], [["American Typewriter", "Courier New"], 700]]

static func _font(names: Array, weight: int) -> SystemFont:
	var f := SystemFont.new(); f.font_names = PackedStringArray(names); f.font_weight = weight
	return f

static func _face(name: String) -> int: return absi(hash(name)) % FACES.size()
static func _cased(name: String) -> String: return name.to_upper() if _face(name) % 2 == 0 and name.length() < 18 else name
## How much of its slot's width a name takes up as sheet() writes it: a board is as wide as its shop, so whoever hangs the
## name on one needs this to keep the letters' proportions and still fill the board.
static func share(name: String) -> float:
	var f := FACES[_face(name)] as Array; var line := TextLine.new()
	var font := _font(f[0], f[1])   # held: the line is only measured when asked, and by then a passing font is gone
	line.add_string(_cased(name), font, int(SLOT.y * 0.72))
	return clampf(line.get_size().x / SLOT.x, 0.05, 0.92)

## names: [text, trade], one to a slot. A name keeps its type wherever it is seen.
static func sheet(names: Array) -> Image:
	var img := Image.create_empty(SLOT.x * 2, SLOT.y * SLOTS / 2, false, Image.FORMAT_RGBA8); img.fill(Color.BLACK)
	var fonts := FACES.map(func(f): return _font(f[0], f[1]))
	for i in mini(names.size(), SLOTS):
		var t := _cased(names[i][0]); var pick := _face(names[i][0])
		write(img, Rect2i(Vector2i(i % 2, i / 2) * SLOT, SLOT), t, fonts[pick])
	img.generate_mipmaps(); img.convert(Image.FORMAT_L8)
	return img

## Writes t in the middle of box, as large as fits.
static func write(img: Image, box: Rect2i, t: String, font: Font) -> void:
	var ts := TextServerManager.get_primary_interface(); var size := int(box.size.y * 0.72); var line := TextLine.new()
	for tries in 6:
		line.clear(); line.add_string(t, font, size)
		var room := box.size.x * 0.92
		if line.get_size().x <= room or size <= 12: break
		size = maxi(12, mini(size - 1, int(size * room / line.get_size().x)))
	var pen := Vector2(box.position.x + (box.size.x - line.get_size().x) * 0.5, box.position.y + (box.size.y - line.get_size().y) * 0.5 + line.get_line_ascent())
	var sheets := {}
	for g in ts.shaped_text_get_glyphs(line.get_rid()):
		var fr: RID = g["font_rid"]; var fs := Vector2i(g["font_size"], 0); var ix: int = g["index"]
		if fr.is_valid():
			for k in g["repeat"]:
				ts.font_render_glyph(fr, fs, ix)
				var page := ts.font_get_glyph_texture_idx(fr, fs, ix)
				if page >= 0:
					var key := [fr, fs, page, ix]
					if not sheets.has(key): sheets[key] = ts.font_get_texture_image(fr, fs, page); sheets[key].convert(Image.FORMAT_RGBA8)
					var src: Image = sheets[key]; var uv := ts.font_get_glyph_uv_rect(fr, fs, ix)
					var to: Vector2 = pen + g["offset"] + ts.font_get_glyph_offset(fr, fs, ix)
					var from := Rect2i(uv); var at := Vector2i(to.round()); var cut := Rect2i(at, from.size).intersection(box)
					if cut.has_area(): img.blend_rect(src, Rect2i(from.position + cut.position - at, cut.size), cut.position)
				pen.x += g["advance"]
		else: pen.x += g["advance"] * g["repeat"]
