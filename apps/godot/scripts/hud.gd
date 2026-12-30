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
var map_credit: Label
var compare: Label
var vax_btn: Button
var mask_btn: Button
var ladder: Control
var lad_marker: Label
var flash_t := {}
const LAD_TOP := 140.0
const LAD_BOT := 960.0
## Familiar things for the scale readout: size in metres, name.
const THINGS := [
	[9.0e25, "the cosmic web we have mapped"], [4.9e24, "Laniakea, our supercluster"], [9.5e22, "the Local Group"],
	[9.5e20, "the Milky Way"], [1.9e19, "the Milky Way's thickness"], [4.0e16, "the way to the nearest star"],
	[3.0e15, "the Oort cloud"], [9.0e12, "Neptune's orbit"], [3.0e11, "Earth's orbit"], [1.39e9, "the Sun"],
	[7.7e8, "the Moon's orbit"],
	[1.2742e7, "Earth's width"], [4.5e6, "the USA, coast to coast"], [1.9e5, "Long Island"],
	[2.1e4, "Manhattan"], [4.0e3, "Central Park"], [1.8e3, "Brooklyn Bridge"],
	[110.0, "a football field"], [12.0, "a city bus"], [1.7, "a person"], [0.19, "a hand"],
	[0.024, "a quarter coin"], [0.006, "a grain of rice"], [5.0e-4, "a grain of sand"],
	[7.0e-5, "a hair's width"], [3.0e-5, "a skin cell"], [8.0e-6, "a red blood cell"],
	[2.0e-6, "a bacterium"], [1.0e-7, "a virus"], [1.8e-8, "a virus spike"], [5.0e-9, "a cell membrane's thickness"],
	[1.0e-9, "a sugar molecule"], [2.8e-10, "a water molecule"], [1.4e-10, "a carbon atom"], [1.0e-11, "a carbon atom's inner shell"],
	[5.0e-15, "a carbon nucleus"], [1.7e-15, "a proton"], [1.0e-19, "the smallest size probed"],
	[1.6e-35, "the Planck length"],
]
const LAD_NAMES := {26: "10 billion ly", 25: "1 billion ly", 24: "100 million ly", 23: "10 million ly",
	22: "1 million ly", 21: "100,000 ly", 20: "10,000 ly", 19: "1,000 ly", 18: "100 ly", 17: "10 ly", 16: "1 ly",
	15: "0.1 ly", 14: "700 AU", 13: "70 AU", 12: "7 AU", 11: "100M km", 10: "10M km", 9: "1M km", 8: "100,000 km",
	7: "10,000 km", 6: "1,000 km", 5: "100 km", 4: "10 km", 3: "1 km", 2: "100 m",
	1: "10 m", 0: "1 m", -1: "10 cm", -2: "1 cm", -3: "1 mm", -4: "100 µm", -5: "10 µm", -6: "1 µm",
	-7: "100 nm", -8: "10 nm", -9: "1 nm", -10: "100 pm", -11: "10 pm",
	-12: "1 pm", -13: "100 fm", -14: "10 fm", -15: "1 fm", -16: "0.1 fm", -17: "10 am", -18: "1 am"}
var lad_top_note: Label
var lad_bot_note: Label

## Third-party assets bundled in this build (CC BY 4.0 asks for credit where the work is shown).
const CREDITS := "Earth, night, cloud and Milky Way textures: Solar System Scope (solarsystemscope.com/textures), based on NASA data, resized and recoloured.\n\nLicensed CC BY 4.0: creativecommons.org/licenses/by/4.0\n\nPeople, walkers and how they move: Microsoft Rocketbox avatar library, MIT licence (github.com/microsoft/Microsoft-Rocketbox).\n\nBrick, stucco, concrete, asphalt, bark and leaves: ambientCG (ambientcg.com), CC0. Road surface, paving, windows, fire escapes, street furniture and trees: Poly Haven (polyhaven.com), CC0.\n\nStreets, buildings, water and parks: © OpenStreetMap contributors, ODbL (openstreetmap.org/copyright), as vector tiles © OpenMapTiles, served by OpenFreeMap.\n\nSatellite photos: EOxCloudless (cloudless.eox.at) by EOX IT Services GmbH, contains modified Copernicus Sentinel data 2016 & 2017, CC BY 4.0. Aerial photos of the USA: USDA, USGS The National Map: Orthoimagery.\n\nGround heights: Terrain Tiles on AWS (Mapzen, Tilezen Joerd): SRTM, GMTED2010 and 3DEP courtesy of the U.S. Geological Survey; ETOPO1, U.S. NOAA; ArcticDEM (NSF 1043681, 1559691, 1542736); © Environment Agency (UK); © offene Daten Österreichs; © Kartverket; LINZ (New Zealand), Australian, Canadian and Mexican (INEGI) government data; EU-DEM, Copernicus.\n\nTap to close."

## Bands from far to near: lower bound of L, name, caption, with masks on, with the vaccine on ("" = same).
## "{trend}" becomes what the front is doing now (from R).
const BANDS := [
	[22.8, "The cosmic web", "Each dot is a galaxy. They gather in threads and knots round empty voids. Generated, except the Virgo Cluster.", "Masks and vaccines act on people; from here nothing they do can be seen.", "Masks and vaccines act on people; from here nothing they do can be seen."],
	[21.6, "Our Local Group", "The Milky Way, Andromeda and dozens of small galaxies, held together by gravity.", "Masks and vaccines act on people; from here nothing they do can be seen.", "Masks and vaccines act on people; from here nothing they do can be seen."],
	[19.4, "The Milky Way", "About 200 billion stars in a slowly turning spiral. The Sun is out in one arm.", "Masks and vaccines act on people; from here nothing they do can be seen.", "Masks and vaccines act on people; from here nothing they do can be seen."],
	[16.3, "Nearby stars", "The nearest and brightest stars, at their real places and colours.", "Masks and vaccines act on people; from here nothing they do can be seen.", "Masks and vaccines act on people; from here nothing they do can be seen."],
	[14.3, "The Oort cloud", "A shell of icy comets round the Sun, more than a light-year across.", "Masks and vaccines act on people; from here nothing they do can be seen.", "Masks and vaccines act on people; from here nothing they do can be seen."],
	[11.3, "The solar system", "Eight planets circle the Sun, at their places for today. Dots are enlarged so you can see them.", "Masks and vaccines act on people; from here nothing they do can be seen.", "Masks and vaccines act on people; from here nothing they do can be seen."],
	[10.6, "Inner planets", "Mercury, Venus, Earth and Mars circle the Sun. Time runs faster out here.", "Masks and vaccines act on people; from here nothing they do can be seen.", "Masks and vaccines act on people; from here nothing they do can be seen."],
	[9.0, "Earth and Moon", "The Moon circles Earth once a month, 384,000 km away.", "Masks and vaccines act on people; from here nothing they do can be seen.", "Masks and vaccines act on people; from here nothing they do can be seen."],
	[6.4, "Earth", "Red glow: places the virus has reached.", "Masks: fewer new places turn red. {trend}", "Blue: protected places. {trend}"],
	[5.0, "US East Coast", "The outbreak follows the cities, lit at night.", "Masks and distance slow it. {trend}", "Blue: protected places. {trend}"],
	[3.9, "New York City", "Each red patch is a neighbourhood with cases.", "Fewer neighbourhoods catch it. {trend}", "Blue patches: people protected. {trend}"],
	[2.4, "Bay Ridge, Brooklyn", "Red roofs: buildings with someone sick inside. Cars keep moving.", "Fewer red roofs as spread slows.", "Blue roofs: everyone inside protected."],
	[1.0, "One block, 72nd St", "A red outline means that person is infected.", "Masks on, people keep apart, fewer droplets reach others.", "Green outline: vaccinated."],
	[-0.3, "One person", "Infected people cough droplets. Some land on this hand.", "Masks on: they stop most of the droplets. People step apart.", "Green outline: this person is vaccinated."],
	[-1.6, "One hand", "Skin rises and falls with the pulse.", "", ""],
	[-2.6, "Skin", "Fine hairs and creases. A virus is still 100,000 times smaller.", "", ""],
	[-3.5, "Skin surface", "Flat, dead cells, like roof tiles. Viruses slip between them.", "Masks: fewer viruses land here.", ""],
	[-4.6, "Under the skin", "Living cells, each with a dark nucleus. Some are dividing.", "", ""],
	[-5.5, "Living skin cells", "Red cells are infected. Spiked dots are virus particles.", "Masks: fewer viruses reach the cells.", "Fewer red cells: antibodies catch viruses before they get in."],
	[-6.6, "One virus", "Its spikes grab the cell, then it slips inside.", "", "Y-shaped antibodies cover its spikes, so it cannot grab the cell."],
	[-7.4, "Cell membrane", "The cell's fatty skin, two molecules thick. Proteins stand up out of it; a virus grabs one.", "Masks change nothing down here: they stop droplets, a million times bigger.", "Antibodies cover the virus's spikes."],
	[-8.3, "Spike meets receptor", "The cell's receptor protein. In an outbreak a virus spike's tip grips it here.", "Masks change nothing down here: they stop droplets, a million times bigger.", "An antibody covers the spike's tip, so it cannot grip the receptor."],
	[-9.2, "Atoms", "Grey carbon, red oxygen, blue nitrogen, white hydrogen. Water jostles. Yellow dashes: hydrogen bonds.", "Masks change nothing down here: they stop droplets, a million times bigger.", "The antibody (gold carbons) holds the tip: no bonds reach the receptor."],
	[-10.2, "One carbon atom", "Six electrons, drawn as a cloud: brighter where one is more likely to be.", "Vaccines and masks act on whole viruses; nothing they do changes one atom.", "Vaccines and masks act on whole viruses; nothing they do changes one atom."],
	[-11.0, "Inside the atom", "Two inner electrons crowd round the nucleus, still 10,000 times smaller than this view.", "Vaccines and masks act on whole viruses; nothing they do changes one atom.", "Vaccines and masks act on whole viruses; nothing they do changes one atom."],
	[-12.6, "The nucleus", "The bright point is the nucleus: 30,000 times smaller than the atom, yet almost all of its mass.", "Vaccines and masks act on whole viruses; nothing they do reaches inside an atom.", "Vaccines and masks act on whole viruses; nothing they do reaches inside an atom."],
	[-14.45, "A carbon nucleus", "Six protons (red) and six neutrons (blue), held by the strong force and jostling all the time. Their arrangement here is a sketch.", "Vaccines and masks act on whole viruses; nothing they do reaches inside an atom.", "Vaccines and masks act on whole viruses; nothing they do reaches inside an atom."],
	[-15.5, "Inside a proton", "Two up quarks and a down quark, tied by flickering gluon strings. Quark pairs flash in and out.", "Vaccines and masks act on whole viruses; nothing they do reaches inside an atom.", "Vaccines and masks act on whole viruses; nothing they do reaches inside an atom."],
	[-19.4, "One quark", "No size has been measured: down to 10^-19 m a quark still looks like a point.", "Vaccines and masks act on whole viruses; nothing they do reaches inside an atom.", "Vaccines and masks act on whole viruses; nothing they do reaches inside an atom."],
	[-32.6, "Nothing observed here", "No experiment has seen anything at these sizes. This stretch is left empty on purpose.", "Vaccines and masks act on whole viruses; nothing they do reaches inside an atom.", "Vaccines and masks act on whole viruses; nothing they do reaches inside an atom."],
	[-99.0, "Spacetime foam: THEORETICAL", "An idea, not an observation: near the Planck length, space itself may churn. Nothing has tested it.", "Vaccines and masks act on whole viruses; nothing they do reaches inside an atom.", "Vaccines and masks act on whole viruses; nothing they do reaches inside an atom."],
]

func _ready() -> void:
	var root := Control.new(); root.set_anchors_preset(Control.PRESET_FULL_RECT)
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(root)
	if OS.has_feature("ios"):   # keep the HUD clear of the Dynamic Island and the home bar
		var safe := DisplayServer.get_display_safe_area()
		var win := DisplayServer.window_get_size()
		var k := get_viewport().get_visible_rect().size.y / float(win.y)
		root.offset_top = safe.position.y * k
		root.offset_bottom = -maxf(0.0, win.y - safe.end.y) * k
	title = _label(root, 34, Vector2(28, 54))
	scale_lbl = _label(root, 22, Vector2(30, 98))
	compare = _label(root, 19, Vector2(30, 128)); compare.modulate = Color(1, 1, 1, 0.85)
	_build_ladder(root)
	caption = _label(root, 22, Vector2(28, 0))
	caption.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	caption.anchor_top = 1.0; caption.anchor_bottom = 1.0; caption.anchor_right = 1.0
	caption.offset_left = 28; caption.offset_right = -28; caption.offset_top = -250; caption.offset_bottom = -146
	caption.vertical_alignment = VERTICAL_ALIGNMENT_BOTTOM
	caption.grow_vertical = Control.GROW_DIRECTION_BEGIN   # a long caption grows up, clear of the status line

	button = Button.new(); button.text = "Start outbreak"
	button.anchor_left = 0.5; button.anchor_right = 0.5; button.anchor_top = 1.0; button.anchor_bottom = 1.0
	button.offset_left = -150; button.offset_right = 150; button.offset_top = -94; button.offset_bottom = -26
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
	status.offset_top = -134; status.offset_bottom = -92
	status.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	status.visible = false
	vax_btn = _toggle(root, "Vaccinate", -1, Color(0.10, 0.45, 0.85))
	mask_btn = _toggle(root, "Masks + distance", 1, Color(0.10, 0.62, 0.45))
	vax_btn.toggled.connect(func(on): rig.set_vaccine(on))
	mask_btn.toggled.connect(func(on): rig.set_masks(on))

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
	# Map data asks for its credit wherever it is shown.
	map_credit = _label(root, 13, Vector2(0, 0))
	map_credit.offset_left = 28; map_credit.offset_top = 156   # under the title lines, clear of the scale
	map_credit.text = OsmTiles.CREDIT; map_credit.modulate = Color(1, 1, 1, 0.7); map_credit.visible = false

## A pill toggle at the bottom: side -1 left, +1 right. Lit when on.
func _toggle(root: Control, text: String, side: int, col: Color) -> Button:
	var b := Button.new(); b.text = text; b.toggle_mode = true
	b.anchor_left = 0.5; b.anchor_right = 0.5; b.anchor_top = 1.0; b.anchor_bottom = 1.0
	b.offset_top = -84; b.offset_bottom = -30
	if side < 0: b.offset_left = -278; b.offset_right = -10
	else: b.offset_left = 10; b.offset_right = 278
	b.add_theme_font_size_override("font_size", 22)
	for st in ["normal", "hover", "focus"]:
		var sb := StyleBoxFlat.new(); sb.bg_color = Color(0.08, 0.09, 0.11, 0.72)
		sb.border_color = col; sb.set_border_width_all(3); sb.set_corner_radius_all(27)
		b.add_theme_stylebox_override(st, sb)
	for st in ["pressed", "hover_pressed"]:
		var sb := StyleBoxFlat.new(); sb.bg_color = col; sb.set_corner_radius_all(27)
		sb.border_color = Color.WHITE; sb.set_border_width_all(3)
		b.add_theme_stylebox_override(st, sb)
	b.add_theme_color_override("font_color", Color.WHITE)
	b.add_theme_color_override("font_pressed_color", Color.WHITE)
	b.visible = false
	root.add_child(b)
	return b

## Powers of ten from the cosmic web to an atom, with a marker at the current view height.
func _build_ladder(root: Control) -> void:
	ladder = Control.new(); ladder.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ladder.anchor_left = 1.0; ladder.anchor_right = 1.0
	ladder.offset_left = -118; ladder.offset_right = -8; ladder.offset_top = 0; ladder.offset_bottom = 1000
	root.add_child(ladder)
	var bar := ColorRect.new(); bar.color = Color(1, 1, 1, 0.35)
	bar.position = Vector2(96, LAD_TOP); bar.size = Vector2(3, LAD_BOT - LAD_TOP)
	bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ladder.add_child(bar)
	for k in LAD_NAMES:
		var y := _lad_y(float(k))
		var tick := ColorRect.new(); tick.color = Color(1, 1, 1, 0.6)
		tick.position = Vector2(88, y - 1); tick.size = Vector2(11, 2); tick.mouse_filter = Control.MOUSE_FILTER_IGNORE
		ladder.add_child(tick)
		if k % 2 != 0: continue   # 60 powers of ten share the bar: name every other one
		var l := _label(ladder, 12, Vector2(0, y - 9)); l.text = LAD_NAMES[k]
		l.size = Vector2(84, 20); l.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		l.modulate = Color(1, 1, 1, 0.7)
	for k in range(-20, -35, -4):
		var y := _lad_y(float(k))
		var tk := ColorRect.new(); tk.color = Color(1, 1, 1, 0.3)
		tk.position = Vector2(90, y - 1); tk.size = Vector2(9, 2); tk.mouse_filter = Control.MOUSE_FILTER_IGNORE
		ladder.add_child(tk)
		if k == -32: continue   # too close to the Planck label below it: the tick alone
		var lk := _label(ladder, 12, Vector2(0, y - 9)); lk.text = "10^%d m" % k
		lk.size = Vector2(84, 20); lk.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		lk.modulate = Color(1, 1, 1, 0.5)
	var pl := _label(ladder, 12, Vector2(0, _lad_y(Scales.PLANCK_L) - 9)); pl.text = "Planck"
	pl.size = Vector2(84, 20); pl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT; pl.modulate = Color(1, 1, 1, 0.7)
	# The ladder spans the finished scales; the rest of the range is named, not faked.
	lad_top_note = _label(ladder, 13, Vector2(-6, LAD_TOP - 68))
	lad_top_note.text = "▲ %d more\npowers of ten:\nnot built yet" % Scales.unbuilt_above()
	lad_top_note.visible = Scales.unbuilt_above() > 0
	lad_bot_note = _label(ladder, 13, Vector2(-6, LAD_BOT + 20))
	lad_bot_note.text = "▼ %d more\npowers of ten:\nnot built yet" % Scales.unbuilt_below()
	lad_bot_note.visible = Scales.unbuilt_below() > 0
	for n in [lad_top_note, lad_bot_note]:
		n.size = Vector2(108, 48); n.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		n.modulate = Color(1, 1, 1, 0.55)
	lad_marker = _label(ladder, 22, Vector2(96, 0)); lad_marker.text = "◀"
	lad_marker.add_theme_color_override("font_color", Color(1.0, 0.85, 0.3))

func _lad_y(l: float) -> float:
	return lerpf(LAD_TOP, LAD_BOT, (Scales.BUILT_MAX - clampf(l, Scales.BUILT_MIN, Scales.BUILT_MAX)) / (Scales.BUILT_MAX - Scales.BUILT_MIN))

## Briefly highlights the control the demo is using, so a viewer sees what was tapped.
func flash(act: String) -> void:
	flash_t[act] = 1.0
	if act == "vaccine": vax_btn.set_pressed_no_signal(true)
	elif act == "masks": mask_btn.set_pressed_no_signal(true)

static func compare_text(view_m: float) -> String:
	for t in THINGS:
		if view_m >= t[0] * 0.95:
			var r: float = view_m / t[0]
			var n := "%.1f" % r if r < 9.95 else ("%d" % int(round(r)) if r < 1.0e4 else "10^%d" % int(round(log(r) / log(10.0))))
			if n == "1.0": return "Screen ≈ %s" % t[1]
			return "Screen ≈ %s × %s" % [n, t[1]]
	return "Screen ≈ %s × %s" % ["%.1f" % (view_m / THINGS[-1][0]), THINGS[-1][1]]

func _label(parent: Control, size: int, pos: Vector2) -> Label:
	var l := Label.new(); l.position = pos
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", Color.WHITE)
	l.add_theme_constant_override("outline_size", 8)
	l.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.7))
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	parent.add_child(l)
	return l

## Titles name the modelled place only where the view is on it: the street is "72nd St" only at
## the block it was modelled on, and the city is "Bay Ridge" within 2 km of the start. Away from
## New York (`near` = [name, country, km] of the nearest place) the region titles name that place.
static func place_title(t: String, anchor: Vector2, focus_en: Vector2, near: Array = []) -> String:
	if t.begins_with("One block") and not Terrain.at_home(anchor):
		return ("A street near %s" % near[0]) if not near.is_empty() and near[2] < 25.0 else "One block"
	if not near.is_empty():
		if t == "US East Coast": return "Near %s, %s" % [near[0], near[1]] if near[2] < 300.0 else "Far from any city"
		if t == "New York City": return ("%s area" % near[0]) if near[2] < 25.0 else "Countryside near %s" % near[0]
		if t.begins_with("Bay Ridge"): return "Streets near %s" % near[0]
	if t.begins_with("Bay Ridge") and focus_en.length() > 2000.0:
		return "%s from Bay Ridge" % Scales.length_text(focus_en.length())
	return t

var _near_at := Vector2.INF
var _near_cache: Array = []
## The nearest named place once the focus is over 2 km from Bay Ridge, else [].
func _near() -> Array:
	var g := Terrain.lat_lon(Vector2(rig.world_e, -rig.world_n))
	if Places.km(g.x, g.y, Terrain.LAT, Terrain.LON) < 2.0: return []
	if g.distance_to(_near_at) > 0.05:   # about 5 km: search again
		_near_at = g; _near_cache = Places.nearest(g.x, g.y)
	return _near_cache

static func scale_text(view_m: float) -> String:
	return "%s tall" % Scales.length_text(view_m)

func update(l: float, view_m: float) -> void:
	var md := OsmTiles.drawn(); var gd: bool = rig.earth != null and rig.earth.showing()
	var ct := (OsmTiles.CREDIT if md else "") + ("\n" if md and gd else "") + (EarthTiles.CREDIT if gd else "")
	if map_credit.text != ct: map_credit.text = ct; map_credit.visible = ct != ""
	for b in BANDS:
		if l >= b[0]:
			title.text = place_title(b[1], rig.anchor_g, Vector2(rig.world_e, rig.world_n), _near())
			# Long titles (the Planck foam's) step down a size so they stay clear of Credits.
			var fs := 34 if title.text.length() <= 24 else (27 if title.text.length() <= 32 else 21)
			if title.get_theme_font_size("font_size") != fs: title.add_theme_font_size_override("font_size", fs)   # unchanged: no theme invalidation
			var parts: Array[String] = []
			if rig.mask_k > 0.3 and b[3] != "": parts.append(b[3])
			if rig.vax_k > 0.3 and b[4] != "" and not parts.has(b[4]): parts.append(b[4])
			var txt: String = b[2] if parts.is_empty() else " ".join(parts)
			# Where an intervention changes nothing, keep what the view shows and add why.
			if parts.size() == 1 and parts[0].contains("nothing they do"): txt = b[2] + " Masks and vaccines change nothing at this scale."
			var r: float = rig.r_now()
			var trend := "It is still spreading, more slowly." if r > 1.05 else ("The red front is shrinking." if r < 0.95 else "The front has stopped.")
			# Say the trend once, at the end.
			txt = txt.replace(" {trend}", "")
			if b[2] != txt and b[3].contains("{trend}"): txt += " " + trend
			caption.text = txt
			break
	scale_lbl.text = "View: " + scale_text(view_m)
	compare.text = compare_text(view_m)
	lad_marker.position.y = _lad_y(l) - 15.0
	if rig.outbreak_on:
		button.visible = false; status.visible = true
		vax_btn.visible = true; mask_btn.visible = true
		vax_btn.set_pressed_no_signal(rig.vaccine); mask_btn.set_pressed_no_signal(rig.masks)
		var o: float = rig.outbreak
		var cases := int(pow(10.0, 1.0 + 6.5 * o))
		var r: float = rig.r_now()
		var trend := "spreading" if r > 1.05 else ("shrinking" if r < 0.95 else "level")
		status.text = "Day %d · %s sick · R %.1f %s" % [int(1 + rig.day), _thousands(cases), r, trend]
		status.add_theme_color_override("font_color", Color(1, 0.55, 0.45) if r > 1.05 else Color(0.55, 1, 0.7))
	var dt := get_process_delta_time()
	for k in flash_t.keys():
		flash_t[k] = maxf(flash_t[k] - dt / 1.2, 0.0)
		var b: Button = vax_btn if k == "vaccine" else (mask_btn if k == "masks" else button)
		var f: float = flash_t[k]
		b.scale = Vector2.ONE * (1.0 + 0.12 * sin(f * PI))
		b.pivot_offset = b.size * 0.5

static func _thousands(n: int) -> String:
	var s := str(n); var out := ""
	while s.length() > 3:
		out = "," + s.substr(s.length() - 3) + out; s = s.substr(0, s.length() - 3)
	return s + out
