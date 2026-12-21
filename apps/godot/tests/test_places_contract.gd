extends SceneTree

const PlacesMod := preload("res://scripts/places.gd")

func _init() -> void:
	var d_zero: float = PlacesMod.km(40.7128, -74.0060, 40.7128, -74.0060)
	assert(absf(d_zero) < 0.001, "zero distance failed")

	var d_nyc_paris: float = PlacesMod.km(40.7128, -74.0060, 48.8566, 2.3522)
	assert(d_nyc_paris > 5700.0 and d_nyc_paris < 6000.0, "NYC-Paris km out of range: %f" % d_nyc_paris)

	var nyc: Array = PlacesMod.nearest(40.7128, -74.0060)
	assert(nyc.size() == 3, "nearest NYC payload size")
	assert(String(nyc[0]) != "" and String(nyc[1]) != "", "nearest NYC name/country non-empty")
	assert(float(nyc[2]) < 50.0, "nearest NYC km too far: %f" % float(nyc[2]))

	var paris: Array = PlacesMod.nearest(48.8566, 2.3522)
	assert(paris.size() == 3 and String(paris[0]) != "" and float(paris[2]) < 50.0, "nearest Paris invalid")

	var tokyo: Array = PlacesMod.nearest(35.6762, 139.6503)
	assert(tokyo.size() == 3 and String(tokyo[0]) != "" and float(tokyo[2]) < 50.0, "nearest Tokyo invalid")

	var ocean: Array = PlacesMod.nearest(0.0, -140.0)
	assert(ocean.size() == 3 and float(ocean[2]) > 500.0, "open-ocean nearest distance sanity")

	print("places_tests: PASS")
	quit(0)
