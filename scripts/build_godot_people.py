"""Turns Microsoft Rocketbox avatars (MIT) into people for the Godot slice.

Run: blender -b -P scripts/build_godot_people.py -- <source folder> [name ...]
The source folder holds one folder per avatar, named as in Rocketbox (Male_Adult_04), with a.fbx and body_color,
body_normal, head_color, head_normal and, where it has one, opacity_color (.tga). Writes, for male-adult-04:
  assets/people/<name>.glb           the whole model, its pictures reduced (1024 px colour, 512 px normal and hair)
  assets/crowd/<name>.glb, -far.glb  the same body thinned for the crowd, still in its T-pose, without pictures
  assets/crowd/<name>_parts.png      which parts of the body picture are skin (r), trousers or skirt (g) and top (b),
                                     told by the bones each patch hangs on, and its garments' brightness in parts.json (a first draft: run build_godot_crowd_masks.py after it for clean edges)
Then, once Godot has imported them: scripts/pack_godot_round.gd and scripts/pack_godot_motion.gd.
"""
import json, os, subprocess, sys
import bpy
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PEOPLE = os.path.join(ROOT, "apps/godot/assets/people")
CROWD = os.path.join(ROOT, "apps/godot/assets/crowd")
KEEP = {"": 0.35, "-far": 0.091}
N = 256
LEG = ("Thigh", "Calf")
FOOT = ("Foot", "Toe")
HAND = ("Hand", "Finger")


def picture(path, size):
    im = bpy.data.images.load(path)
    im.scale(size, size)
    return im


def save(im, path, kind):
    sc = bpy.context.scene.render.image_settings
    sc.file_format = kind
    sc.color_mode = "RGBA" if im.name.startswith("opacity") else "RGB"
    sc.quality = 92
    im.filepath_raw = path
    im.file_format = kind
    if kind != "JPEG":
        im.save()
        return
    # Godot cannot read the JPEGs Blender writes: they are written again plainly.
    im.save(quality=95)
    os.rename(path, path + ".src.jpg")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", path + ".src.jpg", "-map_metadata", "-1",
                    "-pix_fmt", "yuvj444p", "-q:v", "2", path], check=True)


def material(m, src, tmp):
    """The avatar's material with its colour and normal pictures only."""
    part = m.name.split("_")[1]
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bs = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bs.inputs["Roughness"].default_value = 0.7
    bs.inputs["Metallic"].default_value = 0.0
    nt.links.new(bs.outputs["BSDF"], out.inputs["Surface"])
    kinds = [("color", 512, "PNG")] if part == "opacity" else [("color", 1024, "JPEG"), ("normal", 512, "PNG")]
    for what, size, kind in kinds:
        key = part + "_" + what
        im = picture(os.path.join(src, key + ".tga"), size)
        im.name = key
        path = os.path.join(tmp, key + (".jpg" if kind == "JPEG" else ".png"))
        save(im, path, kind)
        bpy.data.images.remove(im)
        im = bpy.data.images.load(path)
        im.name = key
        tx = nt.nodes.new("ShaderNodeTexImage")
        tx.image = im
        if what == "color":
            nt.links.new(tx.outputs["Color"], bs.inputs["Base Color"])
            if part == "opacity":
                nt.links.new(tx.outputs["Alpha"], bs.inputs["Alpha"])
        else:
            im.colorspace_settings.name = "Non-Color"
            nm = nt.nodes.new("ShaderNodeNormalMap")
            nt.links.new(tx.outputs["Color"], nm.inputs["Color"])
            nt.links.new(nm.outputs["Normal"], bs.inputs["Normal"])


def region(name):
    if any(k in name for k in HAND): return 1
    if any(k in name for k in FOOT): return 2
    if any(k in name for k in LEG): return 3
    if "Pelvis" in name: return 4
    return 5


def parts(mesh, tmp, name):
    """The body picture's patches by the bones they hang on; colour settles bare skin and where the top ends."""
    groups = {g.index: region(g.name) for g in mesh.vertex_groups}
    of = []
    for v in mesh.data.vertices:
        w = {}
        for g in v.groups: w[groups[g.group]] = w.get(groups[g.group], 0.0) + g.weight
        of.append(max(w, key=w.get) if w else 5)
    kind = np.zeros((N, N), np.uint8)
    uv = mesh.data.uv_layers[0].data
    body = next(i for i, m in enumerate(mesh.data.materials) if m.name.split("_")[1] == "body")
    mesh.data.calc_loop_triangles()
    for t in mesh.data.loop_triangles:
        if t.material_index != body: continue
        p = np.array([uv[l].uv[:] for l in t.loops]) * N
        ks = [of[v] for v in t.vertices]
        k = max(set(ks), key=ks.count)
        x0, y0 = np.floor(p.min(0) - 1).astype(int); x1, y1 = np.ceil(p.max(0) + 1).astype(int)
        a, b, c = p
        det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if abs(det) < 1e-9: continue
        for y in range(max(y0, 0), min(y1, N)):
            for x in range(max(x0, 0), min(x1, N)):
                q = (x + 0.5, y + 0.5)
                u = ((q[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (q[1] - a[1])) / det
                w = ((b[0] - a[0]) * (q[1] - a[1]) - (q[0] - a[0]) * (b[1] - a[1])) / det
                if u > -0.08 and w > -0.08 and u + w < 1.08: kind[y, x] = k
    im = picture(os.path.join(tmp, "body_color.jpg"), N)
    px = np.array(im.pixels[:], np.float32).reshape(N, N, 4)[:, :, :3]     # sRGB values, bottom row first, as the UVs
    lum = px.sum(2) + 1e-4
    chroma = px / lum[:, :, None]
    hand = np.median(px[kind == 1], 0)
    hc, hl = hand / hand.sum(), hand.sum()
    bare = (np.abs(chroma - hc).max(2) < 0.045) & (lum > hl * 0.5) & (lum < hl * 1.7)
    leg = np.median(px[(kind == 3) & ~bare], 0) if ((kind == 3) & ~bare).sum() > 50 else np.median(px[kind == 4], 0)
    top = np.median(px[(kind == 5) & ~bare], 0)
    nearer = np.abs(px - leg).sum(2) < np.abs(px - top).sum(2)
    low = (kind == 3) | ((kind == 4) & nearer)
    up = (kind == 5) | ((kind == 4) & ~nearer)
    skin = (kind == 1) | (bare & np.isin(kind, (3, 5)))
    # A lone speck is noise: each point goes with most of its eight neighbours.
    lab = np.where(skin, 1, np.where(low, 2, np.where(up, 3, 0)))
    votes = np.stack([sum(np.roll(np.roll(lab == k, i, 0), j, 1).astype(int) for i in (-1, 0, 1) for j in (-1, 0, 1)) for k in range(4)])
    votes[0][lab != 0] = 0
    lab = np.where(lab == 0, 0, votes.argmax(0))
    out = np.zeros((N, N, 4), np.float32); out[:, :, 3] = 1.0
    for k in (1, 2, 3): out[:, :, k - 1] = lab == k
    o = bpy.data.images.new(name + "_parts", N, N)
    o.pixels = out.ravel()
    o.filepath_raw = os.path.join(CROWD, name + "_parts.png"); o.file_format = "PNG"; o.save()
    lin = np.where(px > 0.04045, ((px + 0.055) / 1.055) ** 2.4, px / 12.92) @ np.array([0.3, 0.59, 0.11])
    mean = {k: round(float(lin[lab == i].mean()), 4) if (lab == i).any() else 0.2 for k, i in (("low", 2), ("top", 3))}
    print("PARTS", name, mean, "skin", int((lab == 1).sum()), "hand", hand.round(2))
    return mean


def export(path, skins):
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_skins=skins, export_animations=False, export_yup=True,
                              export_image_format="AUTO")


def build(src, name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=os.path.join(src, "a.fbx"))
    a = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    mesh = max((o for o in bpy.data.objects if o.type == "MESH"), key=lambda o: len(o.data.vertices))
    if a.animation_data: a.animation_data_clear()
    tmp = os.path.join(src, "small"); os.makedirs(tmp, exist_ok=True)
    for m in mesh.data.materials: material(m, src, tmp)
    while len(mesh.data.uv_layers) > 1: mesh.data.uv_layers.remove(mesh.data.uv_layers[-1])
    while mesh.data.color_attributes: mesh.data.color_attributes.remove(mesh.data.color_attributes[0])
    bpy.ops.object.select_all(action="DESELECT"); a.select_set(True); mesh.select_set(True)
    export(os.path.join(PEOPLE, name + ".glb"), True)
    mean = parts(mesh, tmp, name)
    for m in mesh.data.materials:
        for nd in [x for x in m.node_tree.nodes if x.type == "TEX_IMAGE"]: m.node_tree.nodes.remove(nd)
    for far, keep in KEEP.items():
        o = mesh.copy(); o.data = mesh.data.copy(); bpy.context.collection.objects.link(o)
        o.modifiers.clear(); o.parent = None
        dec = o.modifiers.new("thin", "DECIMATE"); dec.ratio = keep
        bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier="thin"); o.vertex_groups.clear()
        export(os.path.join(CROWD, name + far + ".glb"), False)
        print("BUILT", name + far, "faces", len(o.data.polygons), "of", len(mesh.data.polygons))
        bpy.data.objects.remove(o)
    return mean


def main():
    args = sys.argv[sys.argv.index("--") + 1:]
    path = os.path.join(CROWD, "parts.json")
    for d in args[1:] or sorted(os.listdir(args[0])):
        name = d.lower().replace("_", "-")
        mean = build(os.path.join(args[0], d), name)
        with open(path) as f: means = json.load(f)
        means[name] = mean
        with open(path, "w") as f: json.dump(means, f, indent=1)


main()
