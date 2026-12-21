class_name Scales
## The whole ladder of scales, from the cosmic web to the Planck length.
## L = log10 of the view height in metres. `built` marks the scales this build can show; the zoom
## is clamped to the built range so nothing unfinished reaches the screen. The README table
## ("Every scale: the plan") says what each row will hold.

const PLANCK_L := -34.79   # log10(1.616e-35 m)
const TOP_L := 26.0        # about the width of the observable universe's large-scale web

## [lo, hi, name, built]
const LADDER := [
	[23.0, 26.0, "Cosmic web", true],
	[19.0, 23.0, "Galaxy", true],
	[14.0, 19.0, "Stellar neighbourhood", true],
	[9.0, 14.0, "Solar system", true],
	[6.4, 9.0, "Planet", true],
	[3.9, 6.4, "Region", true],
	[2.4, 3.9, "City", true],
	[-0.3, 2.4, "Street", true],
	[-2.6, -0.3, "Body", true],
	[-4.6, -2.6, "Skin", true],
	[-6.5, -4.6, "Cell", true],
	[-8.5, -6.5, "Molecular", true],
	[-11.0, -8.5, "Atomic", true],
	[-14.5, -11.0, "Nucleus", true],
	[-18.0, -14.5, "Proton", true],
	[PLANCK_L, -18.0, "Below 10^-18 m", true],
]

## The built range: from the cosmic web (26.0) down to the Planck length. Below 10^-19 m nothing
## has been observed and the view is left empty; the foam at the bottom is marked THEORETICAL.
const BUILT_MAX := 26.0
const BUILT_MIN := PLANCK_L

static func band_at(l: float) -> Array:
	for b in LADDER:
		if l >= b[0]: return b
	return LADDER[-1]

## Powers of ten above and below the built range that are still to be built.
static func unbuilt_above() -> int: return int(round(TOP_L - ceil(BUILT_MAX)))
static func unbuilt_below() -> int: return int(round(floor(BUILT_MIN) - floor(PLANCK_L)))

const PC := 3.0857e16
const LY := 9.4607e15
const AU := 1.496e11
## Length in readable units, from gigaparsecs down to the Planck length.
static func length_text(m: float) -> String:
	if m >= 1.0e9 * PC: return "%s Gpc" % num(m / (1.0e9 * PC))
	if m >= 1.0e6 * PC: return "%s Mpc" % num(m / (1.0e6 * PC))
	if m >= 1.0e3 * PC: return "%s kpc" % num(m / (1.0e3 * PC))
	if m >= 0.1 * LY: return "%s light-years" % num(m / LY)
	if m >= 0.1 * AU: return "%s AU" % num(m / AU)
	if m >= 1.0e9: return "%s million km" % num(m / 1.0e9)
	if m >= 1000.0: return "%s km" % num(m / 1000.0)
	if m >= 1.0: return "%s m" % num(m)
	if m < 2.0e-35: return "%s Planck lengths" % num(m / 1.616e-35)
	var prefixes := [[1.0e-3, "mm"], [1.0e-6, "µm"], [1.0e-9, "nm"], [1.0e-12, "pm"], [1.0e-15, "fm"],
		[1.0e-18, "am"], [1.0e-21, "zm"], [1.0e-24, "ym"], [1.0e-27, "rm"], [1.0e-30, "qm"]]
	for p in prefixes:
		if m >= p[0]: return "%s %s" % [num(m / p[0]), p[1]]
	var e := int(floor(log(m) / log(10.0)))
	return "%s × 10^%d m" % [num(m / pow(10.0, e)), e]

## Two significant figures for big numbers, one decimal below 10.
static func num(v: float) -> String:
	if v >= 100.0:
		var p := pow(10.0, floor(log(v) / log(10.0)) - 1)
		return _thousands(int(round(v / p) * p))
	if v >= 10.0: return "%d" % int(round(v))
	return "%.1f" % v

static func _thousands(n: int) -> String:
	var s := str(n); var out := ""
	while s.length() > 3:
		out = "," + s.substr(s.length() - 3) + out; s = s.substr(0, s.length() - 3)
	return s + out
