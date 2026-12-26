"""Takes the recorded motions of Microsoft Rocketbox (MIT) for the Godot slice's people: every bone's turn from the
T-pose per frame, in Godot's axes, so any rig on the Bip01 skeleton can play them (scripts/motion.gd).

Run: blender -b -P scripts/build_godot_motion.py -- <T-pose .fbx> <folder of clip .fbx files> <out folder>
Writes motion.json (bones; per clip: first row, frames, metres one loop covers) and motion.bin (half-float RGBA, a row per frame:
column 0 the pelvis' offset from its even course and its height, then a quaternion per bone).
Then: godot --headless --path apps/godot -s "$PWD/scripts/pack_godot_motion.gd"
"""
import glob, json, math, os, struct, sys
import bpy
from mathutils import Quaternion

FPS = 30
KEYS = ["Pelvis", "Spine1", "L Thigh", "R Thigh", "L Calf", "R Calf", "L UpperArm", "R UpperArm", "L Forearm", "R Forearm", "Head"]


def arm():
    return next(o for o in bpy.data.objects if o.type == "ARMATURE")


def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=path)
    return arm()


def frames(path, bind, bones):
    a = load(path); w = a.matrix_world; sc = bpy.context.scene
    act = next(x for x in bpy.data.actions if x.name.startswith("Bip01|"))
    f0, f1 = act.frame_range; rate = sc.render.fps / sc.render.fps_base
    n = int((f1 - f0) / rate * FPS); out = []
    for k in range(n + 1):
        f = f0 + k * rate / FPS; sc.frame_set(int(f), subframe=f - int(f))
        out.append(([(w @ a.pose.bones[b].matrix).to_quaternion() @ bind[b].inverted() for b in bones],
                    (w @ a.pose.bones["Bip01 Pelvis"].matrix).translation.copy()))
    return out


def far(p, q, ids):
    return sum(1 - abs(p[0][i].dot(q[0][i])) for i in ids)


def loop(rows, lo, hi, ids, trim):
    """The stretch (first frame, length) whose end runs most smoothly into its start; lo..hi seconds long."""
    best = None
    def tryout(i, n):
        nonlocal best
        if i < trim or n < int(lo * FPS) or i + n + 1 >= len(rows): return
        d = far(rows[i], rows[i + n], ids) + far(rows[i + 1], rows[i + n + 1], ids)
        if best is None or d < best[0]: best = (d, i, n)
    st = 1 if len(rows) < 150 else 6
    for i in range(trim, max(trim + 1, len(rows) - trim - int(lo * FPS) - 1), 2 * st):
        for n in range(int(lo * FPS), min(int(hi * FPS), len(rows) - trim - i - 2) + 1, st): tryout(i, n)
    if st > 1:   # then every frame round the best of the coarse search
        _d, i0, n0 = best
        for i in range(i0 - 12, i0 + 13, 2):
            for n in range(n0 - 6, n0 + 7): tryout(i, n)
    return best


def stride(rows, ids):
    """A walk is recorded as one whole stride, last frame = first: (how far off the ends are, 0, length)."""
    return min(((far(rows[0], rows[n], ids), 0, n) for n in range(len(rows) - 4, len(rows))), key=lambda x: x[0])


def main():
    tpose, src, out = sys.argv[sys.argv.index("--") + 1:]
    a = load(tpose)
    bones = [b.name for b in a.data.bones if b.name.startswith("Bip01 ") and "Nub" not in b.name and "Footsteps" not in b.name]
    bind = {b: (a.matrix_world @ a.data.bones[b].matrix_local).to_quaternion() for b in bones}
    hip = (a.matrix_world @ a.data.bones["Bip01 Pelvis"].matrix_local).translation.z
    ids = [bones.index("Bip01 " + k) for k in KEYS]; pel = bones.index("Bip01 Pelvis")
    info = {"fps": FPS, "bones": bones, "hip": hip, "clips": {}}; blob = bytearray(); row = 0
    for path in sorted(glob.glob(os.path.join(src, "*.fbx"))):
        name = os.path.basename(path)[:-4]; rows = frames(path, bind, bones)
        walk = "_walk_" in name and not any(k in name for k in ("start", "stop", "turn")); once = any(k in name for k in ("start", "stop", "turn"))
        if once: d, i, n = 0.0, 0, len(rows) - 1
        elif walk:
            d, i, n = stride(rows, ids)
            assert d < 0.05, "%s is not one whole stride: its ends are %.3f apart" % (name, d)
        else: d, i, n = loop(rows, 5.0, 9.0, ids, 2) if len(rows) > 6 * FPS else loop(rows, len(rows) / FPS * 0.7, 9.0, ids, 1)
        mx, my = rows[i + n][1].x - rows[i][1].x, rows[i + n][1].y - rows[i][1].y
        ease = 0 if once else min(6 if walk else 15, i, n // 3)
        for k in range(n):
            q, p = [x.copy() for x in rows[i + k][0]], rows[i + k][1].copy()
            t = k / n
            off = [p.x - rows[i][1].x - mx * t, p.y - rows[i][1].y - my * t, p.z]
            if walk:   # what little the ends differ by is spread over the stride
                q = [x @ Quaternion().slerp(b.inverted() @ (a_ if a_.dot(b) >= 0 else -a_), t) for x, a_, b in zip(q, rows[0][0], rows[n][0])]
                off[2] += (rows[0][1].z - rows[n][1].z) * t
            elif k >= n - ease:   # the last frames run into the ones before the first: no jump where it repeats
                s = (k - (n - ease) + 1) / (ease + 1); s = s * s * (3 - 2 * s); r = rows[i + k - n]
                q = [x.slerp(y if x.dot(y) >= 0 else -y, s) for x, y in zip(q, r[0])]
                o2 = [r[1].x - rows[i][1].x + mx * (1 - t), r[1].y - rows[i][1].y + my * (1 - t), r[1].z]
                off = [x + (y - x) * s for x, y in zip(off, o2)]
            if once: off = [p.x - rows[0][1].x, p.y - rows[0][1].y, p.z]
            blob += struct.pack("<4e", off[0], off[2], -off[1], 1.0)
            for x in q: blob += struct.pack("<4e", x.x, x.z, -x.y, x.w)
        info["clips"][name] = {"row": row, "frames": n, "metres": round(math.hypot(mx, my), 4), "way": [round(mx, 4), round(-my, 4)], "once": once}
        row += n
        print("MOTION %-30s %4d frames of %4d  seam %.4f  %.2f m  %.2f m/s way %.2f %.2f" % (name, n, len(rows), d, math.hypot(mx, my), math.hypot(mx, my) * FPS / n, mx, my))
    info["rows"] = row; os.makedirs(out, exist_ok=True)
    json.dump(info, open(os.path.join(out, "motion.json"), "w"), indent=1); open(os.path.join(out, "motion.bin"), "wb").write(blob)
    print("MOTION rows", row, "bones", len(bones), "MB %.1f" % (len(blob) / 1e6))


main()
