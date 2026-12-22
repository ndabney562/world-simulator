## Local building styles: what a town's houses look like where the field is. One style per field
## (fields are 100 km across), picked from the field centre's latitude and longitude by broad
## building traditions. Walls are linear colours; roof is the roof colour and how much of it
## replaces the darkened wall colour on the roof (0: a flat roof of the wall's own material).

const STYLES := {
	"brick": {   # North-east America: brick and brownstone row houses (the street model's own)
		"walls": [Color(0.30, 0.09, 0.05), Color(0.34, 0.21, 0.16), Color(0.42, 0.29, 0.18), Color(0.55, 0.50, 0.42), Color(0.22, 0.08, 0.05), Color(0.36, 0.13, 0.07)],
		"h": Vector2(8.5, 12.5), "tall": 0.12, "tall_h": Vector2(16.0, 38.0),
		"roof": Color(0.17, 0.165, 0.16), "roof_k": 0.85, "barn": Color(0.30, 0.05, 0.03), "house": Color(0.62, 0.60, 0.55)},
	"stucco_west": {   # Western North America: low stucco, flat and tiled roofs
		"walls": [Color(0.45, 0.40, 0.32), Color(0.50, 0.48, 0.42), Color(0.40, 0.32, 0.24), Color(0.48, 0.43, 0.36)],
		"h": Vector2(4.5, 8.0), "tall": 0.06, "tall_h": Vector2(14.0, 30.0),
		"roof": Color(0.29, 0.10, 0.05), "roof_k": 0.5, "barn": Color(0.22, 0.04, 0.02), "house": Color(0.48, 0.45, 0.40)},
	"mediterranean": {   # Whitewash, ochre and cream walls under terracotta tiles
		"walls": [Color(0.64, 0.61, 0.54), Color(0.57, 0.43, 0.25), Color(0.61, 0.51, 0.36), Color(0.51, 0.28, 0.16), Color(0.66, 0.64, 0.61)],
		"h": Vector2(9.0, 17.0), "tall": 0.05, "tall_h": Vector2(18.0, 30.0),
		"roof": Color(0.37, 0.12, 0.06), "roof_k": 0.85, "barn": Color(0.45, 0.37, 0.28), "house": Color(0.62, 0.57, 0.49)},
	"european": {   # Western and central Europe: cream and grey stone blocks under slate and zinc
		"walls": [Color(0.45, 0.42, 0.35), Color(0.39, 0.38, 0.35), Color(0.49, 0.46, 0.39), Color(0.34, 0.30, 0.24), Color(0.42, 0.34, 0.27)],
		"h": Vector2(14.0, 21.0), "tall": 0.04, "tall_h": Vector2(24.0, 40.0),
		"roof": Color(0.11, 0.12, 0.14), "roof_k": 0.8, "barn": Color(0.27, 0.24, 0.20), "house": Color(0.48, 0.45, 0.39)},
	"nordic": {   # Painted wooden houses: falu red, ochre, white
		"walls": [Color(0.34, 0.05, 0.03), Color(0.61, 0.44, 0.17), Color(0.68, 0.68, 0.65), Color(0.51, 0.53, 0.49), Color(0.39, 0.26, 0.14)],
		"h": Vector2(6.0, 10.0), "tall": 0.03, "tall_h": Vector2(14.0, 24.0),
		"roof": Color(0.09, 0.09, 0.09), "roof_k": 0.7, "barn": Color(0.34, 0.05, 0.03), "house": Color(0.68, 0.68, 0.65)},
	"east_asian": {   # Concrete and tile-clad blocks, many towers
		"walls": [Color(0.43, 0.43, 0.42), Color(0.36, 0.36, 0.35), Color(0.47, 0.45, 0.40), Color(0.30, 0.31, 0.32), Color(0.50, 0.50, 0.50)],
		"h": Vector2(9.0, 18.0), "tall": 0.35, "tall_h": Vector2(30.0, 80.0),
		"roof": Color(0.19, 0.19, 0.20), "roof_k": 0.6, "barn": Color(0.29, 0.29, 0.27), "house": Color(0.43, 0.43, 0.42)},
	"desert": {   # North Africa, Arabia, Iran: sand-coloured walls and flat roofs
		"walls": [Color(0.52, 0.43, 0.32), Color(0.57, 0.51, 0.41), Color(0.46, 0.38, 0.27), Color(0.60, 0.57, 0.51)],
		"h": Vector2(6.0, 13.0), "tall": 0.05, "tall_h": Vector2(20.0, 45.0),
		"roof": Color(0.54, 0.46, 0.36), "roof_k": 0.7, "barn": Color(0.46, 0.39, 0.29), "house": Color(0.55, 0.49, 0.39)},
	"tropical": {   # Low plastered houses in bright colours, corrugated and tiled roofs
		"walls": [Color(0.64, 0.41, 0.43), Color(0.30, 0.54, 0.51), Color(0.67, 0.59, 0.30), Color(0.67, 0.67, 0.64), Color(0.38, 0.46, 0.62)],
		"h": Vector2(4.0, 8.5), "tall": 0.06, "tall_h": Vector2(16.0, 40.0),
		"roof": Color(0.36, 0.36, 0.34), "roof_k": 0.6, "barn": Color(0.41, 0.33, 0.23), "house": Color(0.64, 0.61, 0.51)},
	"concrete": {   # Everywhere else: plaster and concrete mid-rise
		"walls": [Color(0.42, 0.41, 0.38), Color(0.36, 0.35, 0.34), Color(0.48, 0.45, 0.39), Color(0.39, 0.34, 0.28)],
		"h": Vector2(9.0, 18.0), "tall": 0.10, "tall_h": Vector2(20.0, 50.0),
		"roof": Color(0.18, 0.18, 0.18), "roof_k": 0.5, "barn": Color(0.28, 0.24, 0.18), "house": Color(0.46, 0.43, 0.39)},
}

static func name_for(la: float, lo: float) -> String:
	if la > -23.5 and la < 23.5 and not (lo > -20.0 and lo < 60.0 and la > 15.0): return "tropical"
	if la >= 25.0 and la < 52.0 and lo > -100.0 and lo < -52.0: return "brick"
	if la >= 25.0 and la < 60.0 and lo >= -130.0 and lo <= -100.0: return "stucco_west"
	if la >= 57.0 and la < 72.0 and lo > -25.0 and lo < 45.0: return "nordic"
	if la >= 34.0 and la < 46.0 and lo >= -10.0 and lo < 37.0: return "mediterranean"
	if la >= 46.0 and la < 57.0 and lo >= -11.0 and lo < 32.0: return "european"
	if la >= 15.0 and la < 37.0 and lo >= -18.0 and lo < 63.0: return "desert"
	if la >= 18.0 and la < 50.0 and lo >= 100.0 and lo < 146.0: return "east_asian"
	return "concrete"

static func for_lat_lon(la: float, lo: float) -> Dictionary:
	return STYLES[name_for(la, lo)]
