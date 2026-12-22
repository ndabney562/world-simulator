class_name ZoomLevel
extends Node3D
## A slice of the zoom. unit_m: metres per authored unit. Visible for lo < L < hi.
var rig: Node3D
var unit_m := 1.0
var lo := -99.0
var hi := 99.0
var fade := 0.25   # width in L of the fade at each end

## Which travel frame moves this level: "world" (east/north offset), "cell" (local part of the
## skin offset), or "" (it does not slide; skin_level moves its pattern instead).
var frame := ""
## For a "world" level: where its content sits, in local metres from the start point (the street
## level moves to the block the street is built at).
var anchor_m := Vector3.ZERO

func apply(l: float, view_m: float, m_per_unit: float, px_m: float) -> void:
	var on := l > lo and l < hi
	if on != visible: visible = on
	if not on: return
	scale = Vector3.ONE * (unit_m / m_per_unit)
	var a := smoothstep(lo, lo + fade, l) * (1.0 - smoothstep(hi - fade, hi, l))
	update(l, view_m, px_m, a)

func update(_l: float, _view_m: float, _px_m: float, _alpha: float) -> void:
	pass

## Fades a subtree. The Mobile renderer ignores GeometryInstance3D.transparency, so this swaps each
## standard material for an alpha-hash copy (dithered, still in the opaque pass: no sorting) while
## 0 < a < 1, and puts the original back at a = 1. Shader materials with a "fade" uniform dither too.
static func set_tree_alpha(n: Node, a: float) -> void:
	a = clampf(a, 0.0, 1.0)
	if is_equal_approx(float(n.get_meta("tree_alpha", -1.0)), a): return
	n.set_meta("tree_alpha", a)
	_fade(n, a)

static func _fade(n: Node, a: float) -> void:
	if n is MeshInstance3D and (n as MeshInstance3D).mesh != null:
		var mi: MeshInstance3D = n
		mi.visible = a > 0.0 and not mi.has_meta("keep_hidden")   # parts a level hides for now stay hidden
		if not mi.has_meta("fade_orig"):
			var orig := []; var copies := []
			for i in mi.mesh.get_surface_count():
				var o: Material = mi.get_surface_override_material(i)
				orig.append(o)
				var m: Material = o if o != null else mi.mesh.surface_get_material(i)
				if mi.material_override != null: m = null   # handled below as one node-level copy
				if m is BaseMaterial3D:
					var c: BaseMaterial3D = m.duplicate()
					c.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_HASH
					copies.append(c)
				else: copies.append(null)
			mi.set_meta("fade_orig", orig); mi.set_meta("fade_copies", copies)
			var mo: Material = mi.material_override
			mi.set_meta("fade_mo", mo)
			if mo is BaseMaterial3D:
				var mc: BaseMaterial3D = mo.duplicate()
				mc.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_HASH
				mi.set_meta("fade_mo_copy", mc)
		var orig: Array = mi.get_meta("fade_orig"); var copies: Array = mi.get_meta("fade_copies")
		if mi.has_meta("fade_mo_copy"):
			var mo: BaseMaterial3D = mi.get_meta("fade_mo")
			var mc: BaseMaterial3D = mi.get_meta("fade_mo_copy")
			if a >= 0.999: mi.material_override = mo
			else:
				mc.albedo_color.a = a * mo.albedo_color.a
				mi.material_override = mc
		for i in copies.size():
			var c = copies[i]
			if c is BaseMaterial3D:
				if a >= 0.999: mi.set_surface_override_material(i, orig[i])
				else:
					var base: BaseMaterial3D = c
					base.albedo_color.a = a * (orig[i].albedo_color.a if orig[i] is BaseMaterial3D else 1.0)
					mi.set_surface_override_material(i, base)
			else:
				var sm: Material = mi.material_override if mi.material_override != null else mi.get_active_material(i)
				if sm is ShaderMaterial: (sm as ShaderMaterial).set_shader_parameter("fade", a)
	elif n is GeometryInstance3D:
		(n as GeometryInstance3D).visible = a > 0.0 and not n.has_meta("keep_hidden")
	for c in n.get_children(): _fade(c, a)

## Adds a primitive's triangles with one vertex colour (SurfaceTool.append_from would copy the
## source's own colours). Call st.index() before commit to share vertices again.
static func add_prim(st: SurfaceTool, m: PrimitiveMesh, xf: Transform3D, col: Color) -> void:
	var a := m.get_mesh_arrays()
	var v: PackedVector3Array = a[Mesh.ARRAY_VERTEX]; var nr: PackedVector3Array = a[Mesh.ARRAY_NORMAL]
	var nb := xf.basis.inverse().transposed()   # correct normals under non-uniform scale
	for i in a[Mesh.ARRAY_INDEX]:
		st.set_color(col); st.set_normal((nb * nr[i]).normalized()); st.add_vertex(xf * v[i])

## Leaf cards for a tree crown: n crossed quads (UV over the whole leaf-cluster image) scattered
## through an ellipsoid of the given size, biased outward so the silhouette is full. Normals point out
## from the crown's centre, so the canopy shades as one soft mass. Call st.set_uv before the first
## vertex of the surface if other parts are added without UVs.
static func add_leaf_cards(st: SurfaceTool, size: Vector3, centre: Vector3, rng: RandomNumberGenerator, n: int, col: Color, k_size := 1.0) -> void:
	var half := size * 0.5
	for k in n:
		var d := Vector3(rng.randf_range(-1, 1), rng.randf_range(-1, 1), rng.randf_range(-1, 1)).normalized()
		var p := centre + d * half * pow(rng.randf(), 0.4) * 0.82
		var s := rng.randf_range(0.36, 0.5) * size.length() * 0.55 * k_size
		var b := Basis(Vector3.UP, rng.randf() * TAU) * Basis(Vector3.RIGHT, rng.randf_range(-0.6, 0.6))
		for cross in 2:
			var bb := b * Basis(Vector3.UP, cross * PI * 0.5)
			var u := bb.x * s * 0.5; var v := bb.y * s * 0.5
			var q := [p - u - v, p + u - v, p + u + v, p - u + v]
			var uv := [Vector2(0, 1), Vector2(1, 1), Vector2(1, 0), Vector2(0, 0)]
			for t in [0, 1, 2, 0, 2, 3]:
				st.set_color(col); st.set_normal(((q[t] - centre) / half).normalized()); st.set_uv(uv[t]); st.add_vertex(q[t])

## Car body stations along x: x, underside y, top y, half width.
const CAR_BODY := [[-2.26, 0.42, 0.76, 0.66], [-2.18, 0.32, 0.92, 0.80], [-1.90, 0.24, 0.98, 0.87], [-1.0, 0.20, 0.98, 0.90],
	[0.0, 0.20, 0.95, 0.91], [0.9, 0.20, 0.93, 0.90], [1.5, 0.22, 0.86, 0.89], [1.98, 0.26, 0.76, 0.85], [2.18, 0.32, 0.68, 0.76], [2.26, 0.40, 0.58, 0.64]]
## Car cabin rings, belt to roof: y, rear x, front x, half width.
const CAR_CABIN := [[0.88, -1.78, 1.12, 0.82], [1.12, -1.42, 0.72, 0.75], [1.36, -1.02, 0.26, 0.64], [1.43, -0.86, 0.08, 0.52]]
const CAR_WHEEL_X := 1.38
const CAR_WHEEL_R := 0.33

## Joins closed rings of points into a smooth skin with both ends capped. Rings run so that
## next ring x next point faces outward (Godot's front faces wind clockwise).
static func _loft(rings: Array, col: Color) -> Array:
	var v := PackedVector3Array(); var idx := PackedInt32Array(); var n: int = rings[0].size()
	for r in rings: v.append_array(PackedVector3Array(r))
	for r in rings.size() - 1:
		for k in n:
			var a := r * n + k; var b := r * n + (k + 1) % n
			idx.append_array([a, b, a + n, b, b + n, a + n])
	for e in [0, rings.size() - 1]:
		var c := Vector3.ZERO
		for q in rings[e]: c += q
		var ci := v.size(); v.append(c / n)
		for k in n:
			var a: int = e * n + k; var b: int = e * n + (k + 1) % n
			idx.append_array([ci, b, a] if e == 0 else [ci, a, b])
	var nr := PackedVector3Array(); nr.resize(v.size())
	for t in range(0, idx.size(), 3):
		var f := (v[idx[t + 2]] - v[idx[t]]).cross(v[idx[t + 1]] - v[idx[t]])   # area-weighted
		for q in 3: nr[idx[t + q]] += f
	return [v, nr, idx, col]

## A car in metres, forward +X, wheels on y = 0. Vertex colour: g cabin (glass and roof), b wheels;
## car.gdshader paints windows, lights, seams and rims by position. fine = the street's close-up
## version; the default is the light one for the thousands of cars in the city view.
static func car_mesh(fine := false) -> ArrayMesh:
	var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	# half section of the body: (0 underside .. 1 top, share of the half width)
	var half := [[0.0, 0.80], [0.16, 0.97], [0.45, 1.0], [0.78, 0.97], [0.94, 0.88], [1.0, 0.70]] if fine else [[0.0, 0.85], [0.45, 1.0], [1.0, 0.80]]
	var rings := []
	for i in CAR_BODY.size():
		if not fine and i in [1, 3, 5, 8]: continue
		var b: Array = CAR_BODY[i]; var ring := []
		for h in half: ring.append(Vector3(b[0], lerpf(b[1], b[2], h[0]), b[3] * h[1]))
		for q in range(half.size() - 1, -1, -1): ring.append(Vector3(b[0], lerpf(b[1], b[2], half[q][0]), -b[3] * half[q][1]))
		rings.append(ring)
	var parts := [_loft(rings, Color(0, 0, 0))]
	rings = []
	var n := 32 if fine else 8
	for i in CAR_CABIN.size():
		if not fine and i in [1, 3]: continue
		var c: Array = CAR_CABIN[i]; var ring := []
		for k in n:
			# a rounded rectangle (superellipse) seen from above
			var a := TAU * (k + 0.5) / n; var ca := cos(a); var sa := sin(a)
			ring.append(Vector3((c[1] + c[2]) * 0.5 + (c[2] - c[1]) * 0.5 * signf(ca) * pow(absf(ca), 0.4), c[0], c[3] * signf(sa) * pow(absf(sa), 0.4)))
		rings.append(ring)
	parts.append(_loft(rings, Color(0, 1, 0)))
	for p in parts:
		for i in p[2]:
			# UV on the cabin: where round the rounded rectangle (+-1, +-1 = corners), for its pillars
			var uv := Vector2.ZERO
			if p[3].g > 0.5 and i < rings.size() * n:
				var a: float = TAU * (int(i) % n + 0.5) / n
				uv = Vector2(signf(cos(a)) * pow(absf(cos(a)), 0.4), signf(sin(a)) * pow(absf(sin(a)), 0.4))
			st.set_uv(uv); st.set_color(p[3]); st.set_normal(p[1][i].normalized()); st.add_vertex(p[0][i])
	st.set_uv(Vector2.ZERO)
	var wheel := CylinderMesh.new(); wheel.top_radius = CAR_WHEEL_R; wheel.bottom_radius = CAR_WHEEL_R; wheel.height = 0.24
	wheel.radial_segments = 24 if fine else 6; wheel.rings = 0
	var wb := Basis(Vector3.RIGHT, PI / 2.0)
	for x in [-CAR_WHEEL_X, CAR_WHEEL_X]:
		for z in [-0.82, 0.82]:
			add_prim(st, wheel, Transform3D(wb, Vector3(x, CAR_WHEEL_R, z)), Color(0, 0, 1))
	st.index()
	return st.commit()
