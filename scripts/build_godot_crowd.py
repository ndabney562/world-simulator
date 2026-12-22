"""Bakes the crowd for the Godot slice: each rigged person (apps/godot/assets/people/*.glb, Microsoft
Rocketbox, MIT) thinned out and posed by Rocketbox's recorded clips, as a mesh plus a texture of vertex
positions and normals per frame (a vertex animation texture), so one draw call moves many people.

Run: blender -b -P scripts/build_godot_crowd.py -- <folder with the clip .fbx files; man.fbx, the T-pose, one up> [share of faces kept]
Writes apps/godot/assets/crowd/<name>.glb, <name>-far.glb (thinner still) and a .bin for each (half floats, RGBA: FRAMES rows of positions in
metres for the walk, FRAMES for standing, then the same rows of normals). crowd.json holds walk speed and time.
Then: godot --headless --path apps/godot -s "$PWD/scripts/pack_godot_crowd.gd" turns each .bin into a texture.
"""
import json, math, os, struct, sys
import bpy
from mathutils import Matrix, Vector

FRAMES = 24
RIGS = ["female-adult-01", "male-adult-01", "female-adult-03", "male-adult-03", "female-adult-05"]
CLIPS = {"walk": "m_walk_neutral_01", "stand": "m_gestic_listen_angry_01"}
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "apps/godot/assets/people")
OUT = os.path.join(ROOT, "apps/godot/assets/crowd")


def armature():
    return next(o for o in bpy.data.objects if o.type == "ARMATURE")


def world_rest(a):
    return {b.name: (a.matrix_world @ b.matrix_local).to_quaternion() for b in a.data.bones}


def read_clip(path, bind):
    """Per frame: each bone's turn from the T-pose (bind), in world axes, and the pelvis' place."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=path)
    a = armature()
    act = next(x for x in bpy.data.actions if x.name.startswith("Bip01|"))
    f0, f1 = (int(v) for v in act.frame_range)
    rows = []
    for f in range(f0, f1 + 1):
        bpy.context.scene.frame_set(f)
        w = a.matrix_world
        turn = {p.name: (w @ p.matrix).to_quaternion() @ bind[p.name].inverted() for p in a.pose.bones if p.name in bind}
        rows.append((turn, (w @ a.pose.bones["Bip01 Pelvis"].matrix).translation.copy()))
    return rows, bpy.context.scene.render.fps


def cycle(rows, fps):
    """The frame after which the walk repeats: the pose nearest to the first, 0.7 to 1.6 s on."""
    keys = ["Bip01 L Thigh", "Bip01 R Thigh", "Bip01 L Calf", "Bip01 R Calf", "Bip01 L UpperArm", "Bip01 R UpperArm"]
    best = None
    for n in range(int(0.7 * fps), min(len(rows) - 1, int(1.6 * fps)) + 1):
        d = sum(1 - abs(rows[0][0][k].dot(rows[n][0][k])) for k in keys)
        if best is None or d < best[0]:
            best = (d, n)
    return best[1]


def bake(name, clips, keep, out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, name + ".glb"))
    a = armature()
    mesh = max((o for o in bpy.data.objects if o.type == "MESH" and o.find_armature()), key=lambda o: len(o.data.vertices))
    for o in list(bpy.data.objects):
        if o.type == "MESH" and o != mesh:
            bpy.data.objects.remove(o)
    if a.animation_data:
        a.animation_data_clear()
    bpy.context.view_layer.objects.active = mesh
    dec = mesh.modifiers.new("thin", "DECIMATE"); dec.ratio = keep
    while mesh.modifiers[0] != dec:
        bpy.ops.object.modifier_move_up(modifier="thin")
    bpy.ops.object.modifier_apply(modifier="thin")
    w = a.matrix_world
    rest = world_rest(a)
    bones = list(a.data.bones)          # parents come first
    for p in a.pose.bones:
        p.rotation_mode = "QUATERNION"
    n = len(mesh.data.vertices)
    rows_p, rows_n = [], []
    for key in ("walk", "stand"):
        for turn, _root in clips[key]:
            at = {}
            for b in bones:
                loc = rest[b.parent.name].inverted() @ rest[b.name] if b.parent else rest[b.name]
                base = (at[b.parent.name] @ loc) if b.parent else loc
                at[b.name] = turn[b.name] @ rest[b.name] if b.name in turn else base
                a.pose.bones[b.name].rotation_quaternion = base.inverted() @ at[b.name]
            bpy.context.view_layer.update()
            ev = mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
            me = ev.to_mesh(); mw = ev.matrix_world; mr = mw.to_quaternion()
            co = [mw @ v.co for v in me.vertices]; nr = [mr @ v.normal for v in me.vertices]
            low = min(c.z for c in co)      # the lower foot stands on the ground in every frame
            rows_p.append([(c.x, c.z - low, -c.y) for c in co]); rows_n.append([(v.x, v.z, -v.y) for v in nr])
            ev.to_mesh_clear()
    with open(os.path.join(OUT, out + ".bin"), "wb") as f:
        for row in rows_p + rows_n:
            f.write(b"".join(struct.pack("<4e", x, y, z, 1.0) for x, y, z in row))
    # Every vertex carries its column in a second UV, which survives the exporter's splits.
    while len(mesh.data.uv_layers) > 1: mesh.data.uv_layers.remove(mesh.data.uv_layers[-1])   # one avatar brings a spare that would take the slot
    uv = mesh.data.uv_layers.new(name="column")
    for lp in mesh.data.loops:
        uv.data[lp.index].uv = ((lp.vertex_index + 0.5) / n, 0.0)
    mesh.modifiers.clear(); mesh.vertex_groups.clear(); mesh.parent = None
    for m in mesh.data.materials:   # textures are the people's own, set in Godot
        if m.use_nodes:
            for nd in [x for x in m.node_tree.nodes if x.type == "TEX_IMAGE"]:
                m.node_tree.nodes.remove(nd)
    bpy.ops.object.select_all(action="DESELECT"); mesh.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, out + ".glb"), use_selection=True, export_skins=False,
                              export_animations=False, export_yup=True)
    hs = [p[1] for p in rows_p[0]]
    print("BAKED", name, "verts", n, "faces", len(mesh.data.polygons), "height %.2f" % max(hs), [m.name for m in mesh.data.materials])
    return n


def main():
    args = sys.argv[sys.argv.index("--") + 1:]
    keep = float(args[1]) if len(args) > 1 else 0.35
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=os.path.join(args[0], "..", "man.fbx"))
    bind = world_rest(armature())
    clips, info = {}, {"frames": FRAMES, "verts": {}}
    for key, fn in CLIPS.items():
        rows, fps = read_clip(os.path.join(args[0], fn + ".fbx"), bind)
        n = cycle(rows, fps) if key == "walk" else min(len(rows) - 1, int(6 * fps))
        d = rows[n][1] - rows[0][1]
        info[key] = {"seconds": n / fps, "metres": math.hypot(d.x, d.y)}
        print("CLIP", key, "frames", len(rows), "fps", fps, "loop", n, "moves", tuple(round(v, 2) for v in d))
        pick = []
        for i in range(FRAMES):
            j = i * n / FRAMES if key == "walk" else (1 - abs(2 * i / FRAMES - 1)) * n   # standing plays there and back
            pick.append(rows[int(round(j))])
        clips[key] = pick
    for r in RIGS:
        info["verts"][r] = bake(r, clips, keep, r)
        info["verts"][r + "-far"] = bake(r, clips, keep * 0.26, r + "-far")   # for people more than a few houses away
    with open(os.path.join(OUT, "crowd.json"), "w") as f:
        json.dump(info, f, indent=1)


main()
