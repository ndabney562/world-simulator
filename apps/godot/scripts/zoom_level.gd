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
static func add_leaf_cards(st: SurfaceTool, size: Vector3, centre: Vector3, rng: RandomNumberGenerator, n: int, col: Color) -> void:
	var half := size * 0.5
	for k in n:
		var d := Vector3(rng.randf_range(-1, 1), rng.randf_range(-1, 1), rng.randf_range(-1, 1)).normalized()
		var p := centre + d * half * pow(rng.randf(), 0.4) * 0.82
		var s := rng.randf_range(0.36, 0.5) * size.length() * 0.55
		var b := Basis(Vector3.UP, rng.randf() * TAU) * Basis(Vector3.RIGHT, rng.randf_range(-0.6, 0.6))
		for cross in 2:
			var bb := b * Basis(Vector3.UP, cross * PI * 0.5)
			var u := bb.x * s * 0.5; var v := bb.y * s * 0.5
			var q := [p - u - v, p + u - v, p + u + v, p - u + v]
			var uv := [Vector2(0, 1), Vector2(1, 1), Vector2(1, 0), Vector2(0, 0)]
			for t in [0, 1, 2, 0, 2, 3]:
				st.set_color(col); st.set_normal(((q[t] - centre) / half).normalized()); st.set_uv(uv[t]); st.add_vertex(q[t])

## A small car in metres, forward +X, wheels on y = 0. Vertex colour: g glass, b wheels.
static func car_mesh() -> ArrayMesh:
	var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var body := BoxMesh.new(); body.size = Vector3(4.4, 0.75, 1.8)
	var cab := BoxMesh.new(); cab.size = Vector3(2.3, 0.62, 1.62)
	var wheel := CylinderMesh.new(); wheel.top_radius = 0.33; wheel.bottom_radius = 0.33; wheel.height = 0.24
	wheel.radial_segments = 10; wheel.rings = 1
	add_prim(st, body, Transform3D(Basis(), Vector3(0, 0.62, 0)), Color(0, 0, 0))
	add_prim(st, cab, Transform3D(Basis(), Vector3(-0.25, 1.3, 0)), Color(0, 1, 0))
	var wb := Basis(Vector3.RIGHT, PI / 2.0)
	for x in [-1.4, 1.4]:
		for z in [-0.82, 0.82]:
			add_prim(st, wheel, Transform3D(wb, Vector3(x, 0.33, z)), Color(0, 0, 1))
	st.index()
	return st.commit()
