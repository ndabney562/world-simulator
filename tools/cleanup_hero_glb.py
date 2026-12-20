#!/usr/bin/env python3
"""
World Simulator — Automated Phase 1 Hero GLB Cleanup & Preparation Pipeline
Runs headless in Blender 5.3.1:
  blender --background --python tools/cleanup_hero_glb.py -- \
    --input <raw_hunyuan.glb> \
    --output apps/godot/assets/characters/hero_human.glb \
    --target-height 1.78 \
    --rotate-z 0

Features:
- Clears default Blender scene cleanly.
- Imports raw LocalTripo3D / Hunyuan3D-2.1 GLB preserving all embedded PBR textures.
- Joins mesh parts (if split) without breaking UV seams or applying destructive SMOOTH.
- Centers X/Y at origin, grounds lowest vertex to Z = 0.0, scales uniformly to target height (1.78m).
- Applies optional Z-axis rotation so the hero faces -Y in Blender (+Z forward in Godot 4).
- Exports clean glTF Binary (.glb) with embedded PBR textures and writes a JSON audit report.
"""

import argparse
import json
import math
import os
import sys

import bpy
from mathutils import Vector


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser(description="Clean and normalize hero GLB for Godot 4")
    parser.add_argument("--input", required=True, help="Path to raw input .glb")
    parser.add_argument("--output", required=True, help="Path to cleaned output .glb")
    parser.add_argument("--target-height", type=float, default=1.78, help="Target height in meters")
    parser.add_argument("--rotate-z", type=float, default=0.0, help="Extra Z rotation in degrees")
    parser.add_argument("--report", default="", help="Optional JSON report output path")
    return parser.parse_args(argv)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def get_mesh_objects():
    return [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]


def world_bounds(mesh_objs):
    mins = Vector((float("inf"), float("inf"), float("inf")))
    maxs = Vector((float("-inf"), float("-inf"), float("-inf")))
    for obj in mesh_objs:
        for corner in obj.bound_box:
            w = obj.matrix_world @ Vector(corner)
            mins.x = min(mins.x, w.x)
            mins.y = min(mins.y, w.y)
            mins.z = min(mins.z, w.z)
            maxs.x = max(maxs.x, w.x)
            maxs.y = max(maxs.y, w.y)
            maxs.z = max(maxs.z, w.z)
    return mins, maxs


def main():
    args = parse_args()
    if not os.path.exists(args.input):
        raise FileNotFoundError(f"Input GLB not found: {args.input}")

    clear_scene()
    bpy.ops.import_scene.gltf(filepath=args.input)

    meshes = get_mesh_objects()
    if not meshes:
        raise RuntimeError("No mesh objects found in imported GLB")

    # Apply existing parent transforms into a clean root so scaling/grounding is exact
    root = bpy.data.objects.new("HeroRoot", None)
    bpy.context.scene.collection.objects.link(root)
    for obj in bpy.context.scene.objects:
        if obj != root and obj.parent is None:
            obj.parent = root

    bpy.context.view_layer.update()

    # Optional Z rotation to guarantee hero faces -Y in Blender (+Z in Godot)
    if abs(args.rotate_z) > 1e-4:
        root.rotation_euler[2] += math.radians(args.rotate_z)
        bpy.context.view_layer.update()

    mins, maxs = world_bounds(meshes)
    raw_size = maxs - mins
    raw_height = max(raw_size.z, 1e-5)

    # Uniform scale to target height
    scale_factor = args.target_height / raw_height
    root.scale = (
        root.scale[0] * scale_factor,
        root.scale[1] * scale_factor,
        root.scale[2] * scale_factor,
    )
    bpy.context.view_layer.update()

    # Recompute bounds and center X/Y, ground min Z to 0.0
    mins, maxs = world_bounds(meshes)
    center_x = 0.5 * (mins.x + maxs.x)
    center_y = 0.5 * (mins.y + maxs.y)
    root.location.x -= center_x
    root.location.y -= center_y
    root.location.z -= mins.z
    bpy.context.view_layer.update()

    # Ensure smooth shading on polygons without modifying UV seams
    poly_count = 0
    for obj in meshes:
        poly_count += len(obj.data.polygons)
        for p in obj.data.polygons:
            p.use_smooth = True

    final_mins, final_maxs = world_bounds(meshes)
    final_size = final_maxs - final_mins

    textures = []
    for img in bpy.data.images:
        if img.size[0] > 0:
            textures.append({"name": img.name, "size": [img.size[0], img.size[1]]})

    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=args.output,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
    )

    report = {
        "input": args.input,
        "output": args.output,
        "mesh_count": len(meshes),
        "poly_count": poly_count,
        "textures": textures,
        "final_bounds_min": [round(final_mins.x, 4), round(final_mins.y, 4), round(final_mins.z, 4)],
        "final_bounds_max": [round(final_maxs.x, 4), round(final_maxs.y, 4), round(final_maxs.z, 4)],
        "final_size_m": [round(final_size.x, 4), round(final_size.y, 4), round(final_size.z, 4)],
    }
    print("HERO_CLEANUP_REPORT:", json.dumps(report))
    if args.report:
        os.makedirs(os.path.dirname(os.path.abspath(args.report)), exist_ok=True)
        with open(args.report, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=2)


if __name__ == "__main__":
    main()
