class_name ZoomLevel
extends Node3D
## A slice of the zoom. unit_m: metres per authored unit. Visible for lo < L < hi.
var rig: Node3D
var unit_m := 1.0
var lo := -99.0
var hi := 99.0
var fade := 0.25   # width in L of the fade at each end

func apply(l: float, view_m: float, m_per_unit: float, px_m: float) -> void:
	var on := l > lo and l < hi
	if on != visible: visible = on
	if not on: return
	scale = Vector3.ONE * (unit_m / m_per_unit)
	var a := smoothstep(lo, lo + fade, l) * (1.0 - smoothstep(hi - fade, hi, l))
	update(l, view_m, px_m, a)

func update(_l: float, _view_m: float, _px_m: float, _alpha: float) -> void:
	pass

static func set_tree_alpha(n: Node, a: float) -> void:
	if n is GeometryInstance3D: n.transparency = 1.0 - a
	for c in n.get_children(): set_tree_alpha(c, a)

## Adds a primitive's triangles with one vertex colour (SurfaceTool.append_from would copy the
## source's own colours). Call st.index() before commit to share vertices again.
static func add_prim(st: SurfaceTool, m: PrimitiveMesh, xf: Transform3D, col: Color) -> void:
	var a := m.get_mesh_arrays()
	var v: PackedVector3Array = a[Mesh.ARRAY_VERTEX]; var nr: PackedVector3Array = a[Mesh.ARRAY_NORMAL]
	var nb := xf.basis.inverse().transposed()   # correct normals under non-uniform scale
	for i in a[Mesh.ARRAY_INDEX]:
		st.set_color(col); st.set_normal((nb * nr[i]).normalized()); st.add_vertex(xf * v[i])
