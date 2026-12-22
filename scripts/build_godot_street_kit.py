"""Builds the Godot slice's street kit from Poly Haven models (CC0): facade bays, street furniture and a tree.

Download the glTF files from polyhaven.com into <src>/<asset>/ (facade 2k, the rest 1k), then:
  blender -b --factory-startup -P scripts/build_godot_street_kit.py -- <src> apps/godot/assets/kit [facade|props|escape|tree|light]
Textures: python3 scripts/shrink_kit_textures.py <src> apps/godot/assets/kit
Afterwards: godot --headless --path apps/godot --import
"""
import math, os, random, sys
import bmesh, bpy
from mathutils import Matrix, Vector

SRC, OUT, WHAT = sys.argv[sys.argv.index("--") + 1:]
os.makedirs(OUT, exist_ok=True)


def load(name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=f"{SRC}/{name}/{name}.gltf")
    return {o.name: o for o in bpy.data.objects if o.type == "MESH"}


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def flat(o):
    """The kit's walls are finely gridded planes: the same shape needs a few triangles."""
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(1), verts=bm.verts, edges=bm.edges, delimit={"MATERIAL"})
    bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free()


def decimate(o, want):
    n = tris(o)
    if n <= want: return
    m = o.modifiers.new("d", "DECIMATE"); m.ratio = want / n
    bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier="d")


def joined(parts, name, move=None):
    """Copies of parts, each about its own origin (or moved by move), as one object."""
    cs = []
    for p in parts:
        c = p.copy(); c.data = p.data.copy(); bpy.context.collection.objects.link(c)
        c.parent = None; c.matrix_world = Matrix() if move is None else Matrix.Translation(move) @ p.matrix_world; cs.append(c)
    bpy.ops.object.select_all(action="DESELECT")
    for c in cs: c.select_set(True)
    bpy.context.view_layer.objects.active = cs[0]
    if len(cs) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    o.name = o.data.name = name
    return o


def export(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=f"{OUT}/{name}.glb", use_selection=True, export_image_format="NONE",
                              export_tangents=False, export_animations=False)
    for o in objs: print("KIT", name, o.name, tris(o), "tris", [round(d, 2) for d in o.dimensions], [m.name for m in o.data.materials])


def facade():
    o = load("modular_urban_apartments_facade")
    get = lambda *ns: [next(v for k, v in o.items() if k == n) for n in ns]
    for k, v in o.items():
        if k.startswith("wall_"): flat(v)
    kit = {
        "up_large": ["wall_window_centered_large_02", "window_centered_large_02"],
        "up_small": ["wall_window_centered_small_02", "window_centered_small_02"],
        "up_double": ["wall_window_centered_double_02", "window_centered_double_02"],
        "gr_window": ["wall_window_centered_large_01", "window_centered_large_01"],
        "gr_door": ["wall_door_centered_small_01", "door_centered_small_01"],
        "band": ["dado_standard_standard_01"], "crown": ["crown_standard_standard_01"], "base": ["base_standard_01"],
    }
    out = [joined(get(*ps), n) for n, ps in kit.items()]
    # The bays stand 25 cm out from the mapped wall: a cap over the top and a soffit under the bottom close that gap.
    for n, z, y0 in [("crown", 0.75, -0.30), ("band", 0.0, -0.04)]:
        ob = next(x for x in out if x.name == n); bm = bmesh.new(); bm.from_mesh(ob.data)
        vs = [bm.verts.new(c) for c in [(-3, y0, z), (0, y0, z), (0, 0.32, z), (-3, 0.32, z)]]
        f = bm.faces.new(vs if z > 0.0 else vs[::-1]); uv = bm.loops.layers.uv.active
        for l, q in zip(f.loops, [(0.1, 0.45), (0.6, 0.45), (0.6, 0.5), (0.1, 0.5)]): l[uv].uv = q
        bm.normal_update(); bm.to_mesh(ob.data); bm.free()
    export(out, "facade")


def props():
    done = []
    for asset, pick, name, want in [
        ("fire_hydrant", lambda n: "aged" not in n, "hydrant", 2600), ("metal_trash_can", None, "bins", 3000),
        ("utility_box_01", None, "cabinet", 1500), ("exterior_aircon_unit", lambda n: "rusted" not in n, "aircon", 900),
        ("trashbag", None, "bags", 1200)]:
        o = load(asset); ps = [v for k, v in o.items() if pick is None or pick(k)]
        j = joined(ps, name, Vector())
        lo = Vector([min(v.co[i] for v in j.data.vertices) for i in range(3)]); hi = Vector([max(v.co[i] for v in j.data.vertices) for i in range(3)])
        for v in j.data.vertices: v.co -= Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
        decimate(j, want); export([j], name)


def escape():
    """One storey of fire escape: a landing with its railing, and the 3 m stair up to the next. Wall side at y = 0."""
    o = load("modular_fire_escape"); part = lambda n: o["modular_fire_escape_" + n]
    for name, ps, want in (("escape", ("platform_middle", "railing_middle"), 1500), ("stair", ("stairs",), 1800)):
        cs = []
        for n in ps:
            j = joined([part(n)], n, Vector()); z0 = min(v.co.z for v in j.data.vertices)
            y1 = max(v.co.y for v in j.data.vertices); k = 3.0 / 4.01 if n == "stairs" else 1.0
            for v in j.data.vertices: v.co = (v.co.x, v.co.y - y1, (v.co.z - z0) * k - (0.7 if n == "platform_middle" else 0.0))
            cs.append(j)
        j = joined(cs, name); decimate(j, want); export([j], name)


def leaf_sheet(parts, cs):
    """Four twigs of the full model, photographed from the side onto cards (colour and alpha)."""
    sc = bpy.context.scene; sc.render.engine = "CYCLES"; sc.cycles.samples = 12; sc.cycles.device = "CPU"
    sc.render.film_transparent = True; sc.view_settings.view_transform = "Standard"
    sc.render.resolution_x = sc.render.resolution_y = 512; sc.render.image_settings.file_format = "PNG"
    sc.world = bpy.data.worlds.new("w"); sc.world.use_nodes = True
    next(n for n in sc.world.node_tree.nodes if n.type == "BACKGROUND").inputs[0].default_value = (1, 1, 1, 1)
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c")); bpy.context.collection.objects.link(cam); sc.camera = cam
    cam.data.type = "ORTHO"; R = 0.5; cam.data.ortho_scale = 2 * R; cam.data.clip_start = 0.01; cam.data.clip_end = 2.0
    mid = sum(cs, Vector()) / len(cs)
    far = sorted(cs, key=lambda c: (c - mid).length)[len(cs) // 2: int(len(cs) * 0.9)]
    parts["trunk"].hide_render = parts["branches"].hide_render = True
    import numpy as np
    sheet = np.zeros((1024, 1024, 4), np.float32); tmp = os.path.join(bpy.app.tempdir, "leaf.png")
    for i in range(4):
        c = random.choice(far); d = (c - mid); d.z *= 0.3; d.normalize()
        cam.location = c + d * 0.6; cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler(); cam.data.clip_end = 1.1
        sc.render.filepath = tmp; bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(tmp, check_existing=False); px = np.array(im.pixels[:], np.float32).reshape(512, 512, 4); bpy.data.images.remove(im)
        # Clear pixels take the leaves' mean colour, so shrunken copies of the sheet get no dark rims.
        px[px[..., 3] < 0.02, :3] = px[px[..., 3] > 0.9][:, :3].mean(0)
        sheet[(i // 2) * 512:(i // 2 + 1) * 512, (i % 2) * 512:(i % 2 + 1) * 512] = px
    im = bpy.data.images.new("leaves", 1024, 1024, alpha=True); im.pixels = sheet.ravel().tolist()
    im.filepath_raw = f"{OUT}/leaves.png"; im.file_format = "PNG"; im.save()


def tree():
    o = load("tree_small_02"); t = next(iter(o.values()))
    bpy.context.view_layer.objects.active = t; t.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.mesh.separate(type="MATERIAL")
    parts = {}
    for p in [p for p in bpy.data.objects if p.type == "MESH"]:
        parts[p.data.materials[0].name.rsplit("_", 1)[1]] = p
    leaves = parts["leaves"]
    random.seed(4)
    cs = [leaves.data.polygons[i].center.copy() for i in range(0, len(leaves.data.polygons), 97)]
    if not os.path.exists(f"{OUT}/leaves.png"): leaf_sheet(parts, cs)   # about 100 s; delete the sheet to remake it
    # Where the leaves are: card places for the light tree, spread evenly through the crown.
    places = []
    for c in random.sample(cs, len(cs)):
        if all((c - q).length > 0.42 for q in places): places.append(c)
        if len(places) >= 150: break
    with open(f"{OUT}/tree_places.json", "w") as f:
        f.write("[" + ",".join(f"[{c.x:.3f},{c.z:.3f},{-c.y:.3f}]" for c in places) + "]")
    bpy.data.objects.remove(leaves)
    decimate(parts["trunk"], 900); decimate(parts["branches"], 4200)
    j = joined([parts["trunk"], parts["branches"]], "wood", Vector())
    export([j], "tree"); print("KIT places", len(places))


def light():
    """Lighter copies of the finished bays: <name>.glb thinned for the walls beside you, <name>-far.glb for the hundreds further off."""
    near = {"up_large": 900, "up_small": 800, "up_double": 1000, "gr_window": 900, "gr_door": 900, "crown": 420, "escape": 900, "stair": 900}
    far = {"up_large": 150, "up_small": 110, "up_double": 190, "gr_window": 170, "gr_door": 150, "crown": 36, "band": 20, "base": 20, "escape": 170, "stair": 130, "aircon": 60}
    for f in ("facade", "escape", "stair", "aircon"):
        for want, tail in ((near, ""), (far, "-far")):
            bpy.ops.wm.read_factory_settings(use_empty=True)
            bpy.ops.import_scene.gltf(filepath=f"{OUT}/{f}.glb")
            objs = [o for o in bpy.data.objects if o.type == "MESH"]
            for o in objs:
                bm = bmesh.new(); bm.from_mesh(o.data)
                bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0005)
                if tail: bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(12), verts=bm.verts, edges=bm.edges, delimit={"MATERIAL", "UV"})
                bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free()
                decimate(o, want.get(o.name.split(".")[0], 10 ** 6))
            if tail or f != "aircon": export(objs, f + tail)


{"facade": facade, "props": props, "escape": escape, "tree": tree, "light": light}[WHAT]()
