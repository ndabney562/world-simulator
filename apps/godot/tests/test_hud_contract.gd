extends SceneTree
## Non-visual contract tests for hud.gd scale tables, bands, and attribution credits.
const HudScript := preload("res://scripts/hud.gd")

var fails := 0

func ok(cond: bool, msg: String) -> void:
	if cond:
		print("  ok   ", msg)
	else:
		print("  FAIL ", msg)
		fails += 1

func _init() -> void:
	var things: Array = HudScript.THINGS
	ok(things.size() >= 30, "THINGS has >= 30 scale landmarks (%d)" % things.size())
	var descending := true
	for i in range(things.size() - 1):
		if float(things[i][0]) <= float(things[i + 1][0]):
			descending = false
	ok(descending, "THINGS sizes are strictly descending from cosmic web to Planck length")

	var lad_names: Dictionary = HudScript.LAD_NAMES
	var all_exps := true
	for e in range(-18, 27):
		if not lad_names.has(e):
			all_exps = false
	ok(all_exps, "LAD_NAMES covers every integer exponent from -18 to 26")

	var bands: Array = HudScript.BANDS
	ok(bands.size() >= 10, "BANDS has >= 10 narrative scale bands (%d)" % bands.size())
	var bands_desc := true
	for i in range(bands.size() - 1):
		if float(bands[i][0]) <= float(bands[i + 1][0]):
			bands_desc = false
	ok(bands_desc, "BANDS lower bounds are strictly descending")

	var credits: String = String(HudScript.CREDITS)
	ok("CC BY 4.0" in credits and "Microsoft Rocketbox" in credits, "CREDITS includes required CC BY 4.0 and Rocketbox attributions")

	print("hud_contract_tests: ", "PASS" if fails == 0 else "FAIL (%d)" % fails)
	quit(0 if fails == 0 else 1)
