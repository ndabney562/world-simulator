extends CanvasLayer
## On-screen layer: where you are (level and scale), one line on what you are looking at,
## and the single user action: start the outbreak. After the tap it shows day and cases.
var rig: Node
var title: Label
var scale_lbl: Label
var caption: Label
var button: Button
var status: Label
var credits: Label

## Third-party assets bundled in this build (CC BY 4.0 asks for credit where the work is shown).
const CREDITS := "Earth, night, cloud and Milky Way textures: Solar System Scope (solarsystemscope.com/textures), based on NASA data, resized and recoloured.\n\nPeople: derived from HSRD-100 scans by Digital Reality Lab (humanscanrepository.com), converted and reduced for this app.\n\nBoth licensed CC BY 4.0: creativecommons.org/licenses/by/4.0\n\nTap to close."

## Bands from far to near: lower bound of L, name, caption.
const BANDS := [
	[5.5, "Earth", "Red glow: places the virus has reached. Zoom in on New York."],
	[3.9, "New York", "Each red patch is a town with cases."],
	[2.0, "Brooklyn", "Red roofs: buildings with someone sick inside."],
	[0.6, "Bay Ridge, 72nd St", "A red outline means that person is infected."],
	[-0.6, "One person", "Infected people cough droplets. Some land on her hand."],
	[-2.9, "Her skin", "The virus is still far too small to see. Keep going."],
	[-3.9, "Skin surface", "Flat, dead cells. Viruses must slip past them to living cells."],
	[-5.0, "Living skin cells", "Red cells are infected. Spiked dots are virus particles."],
	[-99.0, "One virus", "Its spikes grab the cell's surface. That is how infection starts."],
]

func _ready() -> void:
	var root := Control.new(); root.set_anchors_preset(Control.PRESET_FULL_RECT)
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(root)
	title = _label(root, 34, Vector2(28, 54))
	scale_lbl = _label(root, 20, Vector2(30, 98)); scale_lbl.modulate = Color(1, 1, 1, 0.8)
	caption = _label(root, 22, Vector2(28, 0))
	caption.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	caption.anchor_top = 1.0; caption.anchor_bottom = 1.0; caption.anchor_right = 1.0
	caption.offset_left = 28; caption.offset_right = -28; caption.offset_top = -250; caption.offset_bottom = -170
	caption.vertical_alignment = VERTICAL_ALIGNMENT_BOTTOM

	button = Button.new(); button.text = "Start outbreak"
	button.anchor_left = 0.5; button.anchor_right = 0.5; button.anchor_top = 1.0; button.anchor_bottom = 1.0
	button.offset_left = -150; button.offset_right = 150; button.offset_top = -150; button.offset_bottom = -82
	button.add_theme_font_size_override("font_size", 26)
	for st in ["normal", "hover", "pressed", "focus"]:
		var sb := StyleBoxFlat.new(); sb.bg_color = Color(0.82, 0.12, 0.10) if st != "pressed" else Color(0.6, 0.08, 0.06)
		sb.set_corner_radius_all(34); sb.shadow_size = 8; sb.shadow_color = Color(0, 0, 0, 0.35)
		button.add_theme_stylebox_override(st, sb)
	button.add_theme_color_override("font_color", Color.WHITE)
	button.pressed.connect(func(): rig.start_outbreak())
	root.add_child(button)
	status = _label(root, 24, Vector2(0, 0))
	status.anchor_left = 0.0; status.anchor_right = 1.0; status.anchor_top = 1.0; status.anchor_bottom = 1.0
	status.offset_top = -140; status.offset_bottom = -90
	status.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	status.visible = false

	var cb := Button.new(); cb.text = "Credits"; cb.flat = true
	cb.anchor_left = 1.0; cb.anchor_right = 1.0
	cb.offset_left = -130; cb.offset_right = -16; cb.offset_top = 52; cb.offset_bottom = 92
	cb.add_theme_font_size_override("font_size", 18)
	cb.add_theme_color_override("font_color", Color(1, 1, 1, 0.75))
	root.add_child(cb)
	credits = _label(root, 20, Vector2(0, 0))
	credits.set_anchors_preset(Control.PRESET_FULL_RECT)
	credits.offset_left = 36; credits.offset_right = -36; credits.offset_top = 160; credits.offset_bottom = -300
	credits.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	credits.text = CREDITS; credits.visible = false
	var bg := StyleBoxFlat.new(); bg.bg_color = Color(0, 0, 0, 0.8); bg.set_corner_radius_all(16); bg.set_content_margin_all(20)
	credits.add_theme_stylebox_override("normal", bg)
	credits.mouse_filter = Control.MOUSE_FILTER_STOP
	credits.gui_input.connect(func(ev): if ev is InputEventMouseButton and ev.pressed: credits.visible = false)
	cb.pressed.connect(func(): credits.visible = not credits.visible)

func _label(parent: Control, size: int, pos: Vector2) -> Label:
	var l := Label.new(); l.position = pos
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", Color.WHITE)
	l.add_theme_constant_override("outline_size", 8)
	l.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.7))
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	parent.add_child(l)
	return l

static func scale_text(view_m: float) -> String:
	if view_m >= 1000.0: return "%s km tall" % _num(view_m / 1000.0)
	if view_m >= 1.0: return "%s m tall" % _num(view_m)
	if view_m >= 1.0e-3: return "%s mm tall" % _num(view_m * 1000.0)
	return "%s µm tall" % _num(view_m * 1.0e6)

static func _num(v: float) -> String:
	if v >= 100.0: return "%d" % int(round(v / pow(10.0, floor(log(v) / log(10.0)) - 1)) * pow(10.0, floor(log(v) / log(10.0)) - 1))
	if v >= 10.0: return "%d" % int(round(v))
	return "%.1f" % v

func update(l: float, view_m: float) -> void:
	for b in BANDS:
		if l >= b[0]:
			title.text = b[1]; caption.text = b[2]; break
	scale_lbl.text = scale_text(view_m)
	if rig.outbreak_on:
		button.visible = false; status.visible = true
		var o: float = rig.outbreak
		var cases := int(pow(10.0, 1.0 + 6.5 * o))
		status.text = "Day %d  ·  %s cases" % [int(1 + o * 59.0), _thousands(cases)]

static func _thousands(n: int) -> String:
	var s := str(n); var out := ""
	while s.length() > 3:
		out = "," + s.substr(s.length() - 3) + out; s = s.substr(0, s.length() - 3)
	return s + out
