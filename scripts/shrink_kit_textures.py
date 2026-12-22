"""Phone-sized textures for the street kit (see build_godot_street_kit.py): <material>_color.jpg and _normal.jpg.

  python3 scripts/shrink_kit_textures.py <src> apps/godot/assets/kit
"""
import glob
import sys
from PIL import Image

SRC, OUT = sys.argv[1:]
# asset, texture's name in the download, material name in the kit, size
SETS = [("modular_urban_apartments_facade", f"modular_urban_apartments_facade_{p}", p, 1024) for p in ("objects", "plaster", "trim_01", "trim_02")]
SETS += [("modular_fire_escape", f"modular_fire_escape_0{i}", f"modular_fire_escape_0{i}", 512) for i in (1, 2)]
SETS += [("exterior_aircon_unit", "exterior_aircon_unit_01", "exterior_aircon_unit_01", 512)]
SETS += [(a, t, t, 512) for a, t in (("fire_hydrant", "fire_hydrant"), ("metal_trash_can", "metal_trash_can"), ("metal_trash_can", "metal_trash_can_rust"),
                                    ("utility_box_01", "utility_box_01"), ("trashbag", "trashbag"),
                                    ("tree_small_02", "tree_small_02"), ("tree_small_02", "tree_small_02_branch"))]
for asset, tex, name, size in SETS:
    for kind, end in (("diff", "color"), ("nor_gl", "normal")):
        found = glob.glob(f"{SRC}/{asset}/textures/{tex}_{kind}_*k.*")
        if len(found) != 1: print("missing", tex, kind, found); continue
        Image.open(found[0]).convert("RGB").resize((size, size), Image.LANCZOS).save(f"{OUT}/{name}_{end}.jpg", quality=88)
