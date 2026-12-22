"""Models the saloon car of the Godot slice (own work): one skin lofted along the car, wheel arches cut out,
glass, lamps, trim, mirrors, handles and spoked wheels as separate materials.

Run: blender -b --factory-startup -P scripts/build_godot_car.py -- apps/godot/assets/kit
Writes car.glb (close up) and car-far.glb (the thousands in the city view). Metres, forward +X, wheels on 0.
UV.x holds the material: (id + 0.5) / 10: 0 paint, 1 glass, 2 tyre, 3 rim, 4 black trim, 5 headlamp, 6 tail lamp, 7 plate, 8 chrome.
"""
import math, sys
import bpy, bmesh

OUT = sys.argv[sys.argv.index("--") + 1]
WX, WR = 1.38, 0.33     # zoom_level.gd CAR_WHEEL_X, CAR_WHEEL_R
PAINT, GLASS, TYRE, RIM, TRIM, HEAD, TAIL, PLATE, CHROME = range(9)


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
    return p if fine else [p[i] for i in (0, 2, 5, 7, 9, 11, 13)]


FINE_X = [-2.30, -2.27, -2.22, -2.12, -2.0, -1.87, -1.78, -1.7, -1.55, -1.4, -1.25, -1.12, -1.03, -0.93, -0.8, -0.62, -0.45, -0.37, -0.2, 0.0, 0.13, 0.22, 0.33, 0.45, 0.58,
          0.72, 0.84, 0.92, 1.02, 1.2, 1.4, 1.6, 1.8, 1.95, 2.05, 2.13, 2.2, 2.25, 2.30]
FAR_X = [-2.30, -2.12, -1.78, -1.12, -0.35, 0.22, 0.92, 1.6, 2.05, 2.30]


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
            if fine:
                if q in (7, 8) and -1.40 <= xa and xb <= 0.73 and not (-0.46 < xm < -0.36): m = GLASS
                if q >= 10 and ((0.22 <= xa and xb <= 0.93) or (-1.71 <= xa and xb <= -1.11)): m = GLASS
                if q == 6 and -1.42 <= xa and xb <= 0.95: m = TRIM
                if q == 0: m = TRIM
            else:
                if q == 3 and -1.8 < xm < 0.93: m = GLASS
                if q >= 5 and (0.22 <= xa and xb <= 0.93 or -1.79 <= xa and xb <= -1.11): m = GLASS
            f[mid] = m
        f = bm.faces.new((a[0], a[-1], b[-1], b[0])); f[mid] = TRIM
    bm.faces.new(rows[0])[mid] = PAINT; bm.faces.new(list(reversed(rows[-1])))[mid] = PAINT
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("skin")
    for i in range(9): me.materials.append(bpy.data.materials.get(f"m{i}") or bpy.data.materials.new(f"m{i}"))
    for f in bm.faces: f.material_index = f[mid]; f.smooth = True
    bm.to_mesh(me); o = bpy.data.objects.new("skin", me); bpy.context.collection.objects.link(o)
    return o


def solid(kind, mat, at, size, rot=(0, 0, 0), bevel=0.0, **kw):
    if kind == "box": bpy.ops.mesh.primitive_cube_add(size=1, location=at, rotation=rot)
    elif kind == "ball": bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.5, location=at, rotation=rot)
    elif kind == "ring": bpy.ops.mesh.primitive_torus_add(location=at, rotation=rot, **kw)
    else: bpy.ops.mesh.primitive_cylinder_add(radius=0.5, depth=1, location=at, rotation=rot, **kw)
    o = bpy.context.object; o.scale = size; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for i in range(9): o.data.materials.append(bpy.data.materials[f"m{i}"])
    for f in o.data.polygons: f.material_index = mat; f.use_smooth = kind != "box"
    if bevel:
        b = o.modifiers.new("b", "BEVEL"); b.width = bevel; b.segments = 2; bpy.ops.object.modifier_apply(modifier="b")
        for f in o.data.polygons: f.use_smooth = True
    return o


def wheel(x, s, fine):
    flat = (math.pi / 2, 0, 0); y = s * 0.79; r = []
    if not fine: return [solid("cyl", TYRE, (x, y, WR), (2 * WR, 2 * WR, 0.22), flat, vertices=10)]
    t = solid("cyl", TYRE, (x, y, WR), (2 * WR, 2 * WR, 0.215), flat, vertices=32)
    b = t.modifiers.new("b", "BEVEL"); b.width = 0.03; b.segments = 2; b.limit_method = "ANGLE"
    bpy.context.view_layer.objects.active = t; bpy.ops.object.modifier_apply(modifier="b"); r.append(t)
    f = s * 0.1125                                                # the outer face
    r.append(solid("cyl", TRIM, (x, y + f * 0.97, WR), (0.44, 0.44, 0.012), flat, vertices=28))
    r.append(solid("ring", RIM, (x, y + f, WR), (1, 1, 1), flat, major_radius=0.222, minor_radius=0.013, major_segments=28, minor_segments=5))
    for i in range(10):
        a = (i // 2) * math.tau / 5 + (0.16 if i % 2 else -0.16)
        r.append(solid("box", RIM, (x + math.sin(a) * 0.125, y + f * 1.04, WR + math.cos(a) * 0.125), (0.026, 0.02, 0.20), (0, a, 0)))
    r.append(solid("cyl", RIM, (x, y + f * 1.06, WR), (0.13, 0.13, 0.024), flat, vertices=14))
    return r


def build(fine, name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body = skin(fine); parts = [body]
    if fine:
        for x in (-WX, WX):
            c = solid("cyl", TRIM, (x, 0, WR), (0.80, 0.80, 2.4), (math.pi / 2, 0, 0), vertices=36)
            inner = solid("box", TRIM, (x, 0, WR), (1.0, 1.16, 1.0))
            cut = c.modifiers.new("c", "BOOLEAN"); cut.object = inner; cut.operation = "DIFFERENCE"
            bpy.context.view_layer.objects.active = c; bpy.ops.object.modifier_apply(modifier="c"); bpy.data.objects.remove(inner)
            m = body.modifiers.new("w", "BOOLEAN"); m.object = c; m.operation = "DIFFERENCE"; m.solver = "EXACT"
            bpy.context.view_layer.objects.active = body; bpy.ops.object.modifier_apply(modifier="w"); bpy.data.objects.remove(c)
        for s in (-1, 1):
            parts.append(solid("box", HEAD, (2.135, s * 0.60, 0.665), (0.20, 0.30, 0.085), (0, 0.18, -s * 0.52), 0.02))
            parts.append(solid("box", TAIL, (-2.215, s * 0.60, 0.845), (0.13, 0.32, 0.11), (0, 0, s * 0.42), 0.02))
            parts.append(solid("box", PAINT, (0.66, s * 0.985, 1.02), (0.13, 0.17, 0.12), (0, 0, s * 0.12), 0.035))
            parts.append(solid("box", TRIM, (0.68, s * 0.89, 0.97), (0.06, 0.10, 0.03)))
            for x in (-0.24, -1.16): parts.append(solid("box", CHROME, (x, s * 0.912, 0.835), (0.17, 0.025, 0.026), (0, 0, 0), 0.008))
            parts.append(solid("box", TRIM, (2.17, s * 0.55, 0.345), (0.12, 0.22, 0.07), (0, 0, -s * 0.45), 0.015))
        parts.append(solid("box", TRIM, (2.325, 0, 0.575), (0.05, 0.74, 0.105), (0, 0.12, 0), 0.015))
        parts.append(solid("box", TRIM, (2.33, 0, 0.375), (0.05, 0.86, 0.11), (0, 0, 0), 0.015))
        for z in (0.55, 0.595): parts.append(solid("box", CHROME, (2.352, 0, z), (0.012, 0.70, 0.010)))
        parts.append(solid("box", PLATE, (2.362, 0, 0.44), (0.012, 0.42, 0.10)))
        parts.append(solid("box", PLATE, (-2.352, 0, 0.70), (0.012, 0.42, 0.11)))
        parts.append(solid("box", TRIM, (-2.31, 0, 0.37), (0.06, 0.95, 0.12), (0, 0, 0), 0.015))
    else:
        for s in (-1, 1):
            parts.append(solid("box", HEAD, (2.20, s * 0.52, 0.66), (0.14, 0.26, 0.09))); parts.append(solid("box", TAIL, (-2.24, s * 0.56, 0.84), (0.12, 0.28, 0.10)))
    for x in (-WX, WX):
        for s in (-1, 1): parts += wheel(x, s, fine)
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
        for li in p.loop_indices: uv.data[li].uv = ((p.material_index + 0.5) / 10, 0.5)
    me.materials.clear()
    for p in me.polygons: p.material_index = 0
    me.calc_loop_triangles(); print("CAR", name, len(me.loop_triangles), "tris", [round(d, 2) for d in body.dimensions])
    bpy.ops.export_scene.gltf(filepath=f"{OUT}/{name}.glb", use_selection=True, export_materials="NONE", export_tangents=False, export_animations=False)


build(True, "car"); build(False, "car-far")
