extends SceneTree
## Non-visual contract tests for building_style.gd regional palettes and lat/lon routing.
const BuildingStyleScript := preload("res://scripts/building_style.gd")

var fails := 0

func ok(cond: bool, msg: String) -> void:
	if cond:
		print("  ok   ", msg)
	else:
		print("  FAIL ", msg)
		fails += 1

func _init() -> void:
	var styles: Dictionary = BuildingStyleScript.STYLES
	ok(styles.size() == 9, "STYLES defines 9 regional architectural styles (%d)" % styles.size())
	for k in styles.keys():
		var s: Dictionary = styles[k]
		ok((s["walls"] as Array).size() >= 4, "%s has >= 4 wall palette colors" % k)
		ok(float(s["roof_k"]) >= 0.0 and float(s["roof_k"]) <= 1.0, "%s roof_k within [0, 1]" % k)

	ok(BuildingStyleScript.name_for(40.6, -74.0) == "brick", "Brooklyn routes to brick")
	ok(BuildingStyleScript.name_for(34.0, -118.2) == "stucco_west", "Los Angeles routes to stucco_west")
	ok(BuildingStyleScript.name_for(59.3, 18.0) == "nordic", "Stockholm routes to nordic")
	ok(BuildingStyleScript.name_for(41.9, 12.5) == "mediterranean", "Rome routes to mediterranean")
	ok(BuildingStyleScript.name_for(48.8, 2.3) == "european", "Paris routes to european")
	ok(BuildingStyleScript.name_for(30.0, 31.2) == "desert", "Cairo routes to desert")
	ok(BuildingStyleScript.name_for(35.7, 139.7) == "east_asian", "Tokyo routes to east_asian")
	ok(BuildingStyleScript.name_for(1.3, 103.8) == "tropical", "Singapore routes to tropical")
	ok(BuildingStyleScript.name_for(-33.8, 151.2) == "concrete", "Sydney falls back to concrete")

	print("building_style_contract_tests: ", "PASS" if fails == 0 else "FAIL (%d)" % fails)
	quit(0 if fails == 0 else 1)
