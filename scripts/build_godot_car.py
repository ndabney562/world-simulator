"""Models the saloon car of the Godot slice (own work): one skin lofted along the car, wheel arches cut out,
glass, lamps, trim and mirrors as separate materials (rims, handles and shut lines: car.gdshader).

Run: blender -b --factory-startup -P scripts/build_godot_car.py -- apps/godot/assets/kit
Writes car.glb (close up) and car-far.glb (the thousands in the city view). Metres, forward +X, wheels on 0.
UV.x holds the material: (id + 0.5) / 10: 0 paint, 1 glass, 2 tyre, 4 black trim, 5 headlamp, 6 tail lamp, 7 plate.
"""
import math, sys
import bpy, bmesh

OUT = sys.argv[sys.argv.index("--") + 1]
WX, WR = 1.38, 0.33     # zoom_level.gd CAR_WHEEL_X, CAR_WHEEL_R
PAINT, GLASS, TYRE, _, TRIM, HEAD, TAIL, PLATE = range(8)


def curve(keys):
    """Smooth monotone interpolation through (x, y) keys."""
    def f(x):
        if x <= keys[0][0]: return keys[0][1]
        for (a, p), (b, q) in zip(keys, keys[1:]):
            if x <= b:
                t = (x - a) / (b - a)
                return p + (q - p) * t
        return keys[-1][1]
    return f


low = curve([(-2.30, 0.42), (-2.22, 0.30), (-1.9, 0.22), (1.9, 0.20), (2.2, 0.24), (2.30, 0.34)])
belt = curve([(-2.30, 0.78), (-2.24, 0.92), (-2.05, 0.99), (-1.0, 0.985), (0.2, 0.95), (0.95, 0.915), (1.6, 0.85), (2.05, 0.76), (2.22, 0.68), (2.30, 0.58)])
top = curve([(-2.30, 0.80), (-2.24, 0.96), (-2.1, 1.045), (-1.78, 1.07), (-1.45, 1.22), (-1.12, 1.355), (-0.8, 1.42), (-0.35, 1.45), (0.0, 1.435),
             (0.22, 1.39), (0.55, 1.225), (0.92, 1.025), (1.02, 0.99), (1.6, 0.915), (2.05, 0.81), (2.22, 0.72), (2.30, 0.60)])
wide = curve([(-2.30, 0.60), (-2.24, 0.74), (-2.1, 0.83), (-1.7, 0.885), (-0.8, 0.91), (0.6, 0.91), (1.5, 0.89), (1.95, 0.83), (2.15, 0.73), (2.24, 0.62), (2.30, 0.48)])


def section(x, fine):
    """Points from the underside's edge up to the roof's middle: (y, z)."""
    l, b, t, w = low(x), belt(x), top(x), wide(x)
    g = max(0.0, min(1.0, (t - b - 0.07) / 0.40))         # 0 on bonnet and boot, 1 on the roof
    k = b + (t - b) * 0.10; e = t - 0.05 * g - 0.012
    hw = w * 0.93 * (1 - g) + 0.60 * g                    # half width at the roof's edge
    sh = w * 0.945
    body = [(w * 0.90, l), (w * 0.985, l + 0.07), (w, l + (b - l) * 0.42), (w * 0.985, l + (b - l) * 0.70), (w * 0.992, b - 0.055), (w * 0.972, b - 0.015), (sh, b)]
    side = [(sh - 0.012, k), (sh * 0.4 + hw * 0.6, k + (e - k) * 0.62), (hw + 0.008, e - 0.03 * g)]
    roof = [(hw - 0.04, e + 0.028 * g + 0.004), (hw * 0.62, t - 0.008), (hw * 0.3, t - 0.002), (0.0, t)]
    p = body + side + roof
    return [p[i] for i in ((0, 1, 3, 5, 6, 7, 9, 10, 11, 13) if fine else (0, 3, 6, 9, 13))]


FINE_X = [-2.30, -2.24, -2.08, -1.78, -1.45, -1.12, -0.46, -0.36, 0.0, 0.22, 0.55, 0.92, 1.02, 1.6, 1.95, 2.15, 2.25, 2.30]
FAR_X = [-2.30, -2.1, -1.78, -1.12, 0.22, 0.92, 2.05, 2.30]


def skin(fine):
    xs = FINE_X if fine else FAR_X
    bm = bmesh.new(); rows = []
    for x in xs:
        p = section(x, fine)
        # nose and tail are rounded in plan: the middle stands further out than the corners
        bow = lambda y: x + (0.0 if abs(x) < 1.9 else math.copysign(0.07 * (abs(x) - 1.9) / 0.4 * (1 - (y / 0.9) ** 2), x))
        rows.append([bm.verts.new((bow(y), -y, z)) for y, z in p] + [bm.verts.new((bow(y), y, z)) for y, z in reversed(p[:-1])])
    n = len(rows[0]); half = n // 2; mid = bm.faces.layers.int.new("mat")
    body_n = 7 if fine else 3
    for i, (a, b) in enumerate(zip(rows, rows[1:])):
        xa, xb = xs[i], xs[i + 1]; xm = (xa + xb) / 2
        for k in range(n - 1):
            f = bm.faces.new((a[k], b[k], b[k + 1], a[k + 1])); q = k if k < half else n - 2 - k; m = PAINT
            screen = (0.22 <= xa and xb <= 0.93) or (-1.79 <= xa and xb <= -1.11)
            if fine:
                if q in (5, 6) and -1.46 <= xa and xb <= 0.56 and not (-0.47 < xm < -0.35): m = GLASS
                if q >= 7 and screen: m = GLASS
                if q == 0: m = TRIM
            elif (q == 2 and -1.8 < xm < 0.93) or (q >= 3 and screen): m = GLASS
            f[mid] = m
        f = bm.faces.new((a[0], a[-1], b[-1], b[0])); f[mid] = TRIM
    bm.faces.new(rows[0])[mid] = PAINT; bm.faces.new(list(reversed(rows[-1])))[mid] = PAINT
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("skin")
    for i in range(8): me.materials.append(bpy.data.materials.get(f"m{i}") or bpy.data.materials.new(f"m{i}"))
    for f in bm.faces: f.material_index = f[mid]; f.smooth = True
    bm.to_mesh(me); o = bpy.data.objects.new("skin", me); bpy.context.collection.objects.link(o)
    return o


def solid(kind, mat, at, size, rot=(0, 0, 0), bevel=0.0, **kw):
    if kind == "box": bpy.ops.mesh.primitive_cube_add(size=1, location=at, rotation=rot)
    elif kind == "ball": bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.5, location=at, rotation=rot)
    elif kind == "ring": bpy.ops.mesh.primitive_torus_add(location=at, rotation=rot, **kw)
    else: bpy.ops.mesh.primitive_cylinder_add(radius=0.5, depth=1, location=at, rotation=rot, **kw)
    o = bpy.context.object; o.scale = size; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for i in range(8): o.data.materials.append(bpy.data.materials[f"m{i}"])
    for f in o.data.polygons: f.material_index = mat; f.use_smooth = kind != "box"
    if bevel:
        b = o.modifiers.new("b", "BEVEL"); b.width = bevel; b.segments = 2; bpy.ops.object.modifier_apply(modifier="b")
        for f in o.data.polygons: f.use_smooth = True
    return o


def wheel(x, s, fine):
    """A tyre without its hidden inner side; the shader draws the alloy rim on its face."""
    o = solid("cyl", TYRE, (x, s * 0.79, WR), (2 * WR, 2 * WR, 0.215), (math.pi / 2, 0, 0), vertices=14 if fine else 6)
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.y * s < -0.9], context="FACES"); bm.to_mesh(o.data); bm.free()
    return [o]


def build(fine, name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body = skin(fine); parts = [body]
    if fine:
        for x in (-WX, WX):
            c = solid("cyl", TRIM, (x, 0, WR), (0.74, 0.74, 2.4), (math.pi / 2, 0, 0), vertices=14)
            inner = solid("box", TRIM, (x, 0, WR), (1.0, 1.16, 1.0))
            cut = c.modifiers.new("c", "BOOLEAN"); cut.object = inner; cut.operation = "DIFFERENCE"
            bpy.context.view_layer.objects.active = c; bpy.ops.object.modifier_apply(modifier="c"); bpy.data.objects.remove(inner)
            m = body.modifiers.new("w", "BOOLEAN"); m.object = c; m.operation = "DIFFERENCE"; m.solver = "EXACT"
            bpy.context.view_layer.objects.active = body; bpy.ops.object.modifier_apply(modifier="w"); bpy.data.objects.remove(c)
        for s in (-1, 1):
            parts.append(solid("box", HEAD, (2.135, s * 0.60, 0.665), (0.20, 0.30, 0.085), (0, 0.18, -s * 0.52)))
            parts.append(solid("box", TAIL, (-2.215, s * 0.60, 0.845), (0.13, 0.32, 0.11), (0, 0, s * 0.42)))
            parts.append(solid("box", PAINT, (0.66, s * 0.925, 1.02), (0.12, 0.12, 0.11)))
        parts.append(solid("box", TRIM, (2.325, 0, 0.575), (0.05, 0.74, 0.105), (0, 0.12, 0)))
        parts.append(solid("box", TRIM, (2.33, 0, 0.375), (0.05, 0.86, 0.11)))
        parts.append(solid("box", PLATE, (2.362, 0, 0.44), (0.012, 0.42, 0.10)))
        parts.append(solid("box", PLATE, (-2.352, 0, 0.70), (0.012, 0.42, 0.11)))
        parts.append(solid("box", TRIM, (-2.31, 0, 0.37), (0.06, 0.95, 0.12)))
    for x in (-WX, WX):
        for s in (-1, 1): parts += wheel(x, s, fine)
    for o in parts[1:]:   # faces of lamps and mirrors turned to the car's middle are never seen
        s = math.copysign(1, sum(v.co.y for v in o.data.vertices)); bm = bmesh.new(); bm.from_mesh(o.data)
        off = abs(sum(v.co.y for v in bm.verts) / len(bm.verts)) > 0.3
        if off: bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.y * s < -0.5], context="FACES"); bm.to_mesh(o.data)
        bm.free()
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts: o.select_set(True)
    bpy.context.view_layer.objects.active = body; bpy.ops.object.join()
    me = body.data
    if fine:
        # smooth only across gentle angles, so edges of glass, lamps and arches stay crisp
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(34))
    for uv in list(me.uv_layers): me.uv_layers.remove(uv)
    uv = me.uv_layers.new(name="id")
    for p in me.polygons:
        for li in p.loop_indices: uv.data[li].uv = ((p.material_index + 0.5) / 10, 1.0 if fine else 0.0)   # the exporter flips v: 0 close up, 1 light version
    me.materials.clear()
    for p in me.polygons: p.material_index = 0
    me.calc_loop_triangles(); print("CAR", name, len(me.loop_triangles), "tris", [round(d, 2) for d in body.dimensions])
    bpy.ops.export_scene.gltf(filepath=f"{OUT}/{name}.glb", use_selection=True, export_materials="NONE", export_tangents=False, export_animations=False)


build(True, "car"); build(False, "car-far")
