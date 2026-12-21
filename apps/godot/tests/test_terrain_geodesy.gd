extends SceneTree

const TerrainMod := preload("res://scripts/terrain.gd")

func _init() -> void:
	# Zero and short-range haversine precision (scalar doubles keep metres)
	var d0: float = TerrainMod.arc_m(40.7128, -74.0060, 40.7128, -74.0060)
	assert(absf(d0) < 0.01, "zero arc_m failed: %f" % d0)

	var d_short: float = TerrainMod.arc_m(40.7128, -74.0060, 40.7173, -74.0060)
	assert(d_short > 480.0 and d_short < 520.0, "500m short haversine out of range: %f" % d_short)

	var d_nyc_paris: float = TerrainMod.arc_m(40.7128, -74.0060, 48.8566, 2.3522)
	assert(d_nyc_paris > 5700000.0 and d_nyc_paris < 6000000.0, "NYC-Paris arc_m out of range: %f" % d_nyc_paris)

	# Unit earth_dir vector length check
	var v: Vector3 = TerrainMod.earth_dir(40.7128, -74.0060)
	assert(absf(v.length() - 1.0) < 0.0001, "earth_dir not unit length")

	# ground_of <-> lat_lon round-trip and far_ground_of 150km/600km regimes
	var prev_lat: float = TerrainMod.lat
	var prev_lon: float = TerrainMod.lon
	TerrainMod.lat = 40.7128
	TerrainMod.lon = -74.0060
	var g_local: Vector2 = TerrainMod.ground_of(40.8128, -73.9060)
	var ll_back: Vector2 = TerrainMod.lat_lon(g_local)
	assert(absf(ll_back.x - 40.8128) < 0.001 and absf(ll_back.y - (-73.9060)) < 0.001, "ground_of/lat_lon round-trip failed")

	var fg_local: Vector2 = TerrainMod.far_ground_of(40.8128, -73.9060)
	assert(fg_local.distance_to(g_local) < 0.01, "far_ground_of should match ground_of within 150km")

	var fg_paris: Vector2 = TerrainMod.far_ground_of(48.8566, 2.3522)
	assert(absf(fg_paris.length() - d_nyc_paris) < 100.0, "far_ground_of past 600km should match arc_m length")
	TerrainMod.lat = prev_lat
	TerrainMod.lon = prev_lon

	print("geodesy_tests: PASS")
	quit(0)
