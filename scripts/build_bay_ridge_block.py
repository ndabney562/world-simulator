"""Build the georeferenced Bay Ridge 72nd St PBR street block GLB using Blender 5.3."""
import math
import os
import bpy
import numpy as np

OUT_PATH = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "web", "prototype", "assets", "streets", "bay-ridge-72nd.glb")
)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_image(name, arr_rgba):
    h, w, _ = arr_rgba.shape
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=True)
    img.pixels.foreach_set(arr_rgba.astype(np.float32).ravel())
    img.pack()
    return img


def generate_pbr_textures():
    rng = np.random.default_rng(72072)
    N = 512

    # 1. Asphalt PBR (albedo + roughness)
    noise1 = rng.normal(0.0, 0.032, (N, N, 1))
    yy, xx = np.mgrid[0:N, 0:N]
    macro = 0.022 * np.sin(xx * 0.05) * np.cos(yy * 0.07) + 0.015 * np.sin((xx + yy) * 0.11)
    base_a = np.clip(0.115 + noise1[..., 0] + macro, 0.04, 0.24)
    asph_alb = np.zeros((N, N, 4), dtype=np.float32)
    asph_alb[..., 0] = base_a * 0.98
    asph_alb[..., 1] = base_a * 1.00
    asph_alb[..., 2] = base_a * 1.05
    asph_alb[..., 3] = 1.0

    asph_rgh = np.zeros((N, N, 4), dtype=np.float32)
    rval = np.clip(0.78 + rng.normal(0.0, 0.06, (N, N)) - macro * 1.6, 0.52, 0.96)
    asph_rgh[..., 0] = asph_rgh[..., 1] = asph_rgh[..., 2] = rval
    asph_rgh[..., 3] = 1.0

    # 2. Scored Concrete Sidewalk PBR (albedo + roughness)
    conc_noise = rng.normal(0.0, 0.024, (N, N))
    slab_seam = ((xx % 128) < 3) | ((yy % 128) < 3)
    base_c = np.clip(0.47 + conc_noise - slab_seam * 0.16, 0.22, 0.68)
    conc_alb = np.zeros((N, N, 4), dtype=np.float32)
    conc_alb[..., 0] = base_c * 1.01
    conc_alb[..., 1] = base_c * 1.00
    conc_alb[..., 2] = base_c * 0.97
    conc_alb[..., 3] = 1.0

    conc_rgh = np.zeros((N, N, 4), dtype=np.float32)
    cr = np.clip(0.84 + rng.normal(0.0, 0.04, (N, N)) + slab_seam * 0.08, 0.68, 0.98)
    conc_rgh[..., 0] = conc_rgh[..., 1] = conc_rgh[..., 2] = cr
    conc_rgh[..., 3] = 1.0

    # 3. Brick Masonry PBR (albedo + roughness)
    row_h, col_w = 16, 48
    row_idx = yy // row_h
    x_off = (row_idx % 2) * (col_w // 2)
    mortar = ((yy % row_h) < 2) | (((xx + x_off) % col_w) < 2)
    brick_id = (row_idx * 131 + ((xx + x_off) // col_w) * 17) % 19
    tint = (brick_id - 9) * 0.008 + rng.normal(0.0, 0.018, (N, N))
    br_alb = np.zeros((N, N, 4), dtype=np.float32)
    br_alb[..., 0] = np.where(mortar, 0.56, np.clip(0.39 + tint, 0.22, 0.55))
    br_alb[..., 1] = np.where(mortar, 0.54, np.clip(0.15 + tint * 0.55, 0.08, 0.26))
    br_alb[..., 2] = np.where(mortar, 0.50, np.clip(0.12 + tint * 0.45, 0.06, 0.22))
    br_alb[..., 3] = 1.0

    return {
        "asph_alb": make_image("asph_alb", asph_alb),
        "asph_rgh": make_image("asph_rgh", asph_rgh),
        "conc_alb": make_image("conc_alb", conc_alb),
        "conc_rgh": make_image("conc_rgh", conc_rgh),
        "br_alb": make_image("br_alb", br_alb),
    }


def make_mat(name, base_color=(0.5, 0.5, 0.5, 1.0), roughness=0.7, metallic=0.0,
             albedo_img=None, rough_img=None, emissive=None, emissive_strength=1.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emissive is not None:
        bsdf.inputs["Emission Color"].default_value = (*emissive, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emissive_strength
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    if albedo_img is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = albedo_img
        tex.image.colorspace_settings.name = "sRGB"
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    else:
        bsdf.inputs["Base Color"].default_value = base_color

    if rough_img is not None:
        rtex = nt.nodes.new("ShaderNodeTexImage")
        rtex.image = rough_img
        rtex.image.colorspace_settings.name = "Non-Color"
        nt.links.new(rtex.outputs["Color"], bsdf.inputs["Roughness"])

    return mat


def add_box(name, size_xyz, loc_xyz, mat, uv_scale=1.0):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc_xyz)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size_xyz
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if mat is not None:
        obj.data.materials.append(mat)
    # Box-project UVs cleanly for PBR tiling
    mesh = obj.data
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    for poly in mesh.polygons:
        n = poly.normal
        ax = max((abs(n.x), 0), (abs(n.y), 1), (abs(n.z), 2))[1]
        for li in poly.loop_indices:
            v = mesh.vertices[mesh.loops[li].vertex_index].co
            if ax == 2:
                uv_layer[li].uv = (v.x * uv_scale, v.y * uv_scale)
            elif ax == 1:
                uv_layer[li].uv = (v.x * uv_scale, v.z * uv_scale)
            else:
                uv_layer[li].uv = (v.y * uv_scale, v.z * uv_scale)
    return obj


def add_cyl(name, radius, depth, loc_xyz, rot_xyz, mat, segs=12):
    bpy.ops.mesh.primitive_cylinder_add(vertices=segs, radius=radius, depth=depth, location=loc_xyz, rotation=rot_xyz)
    obj = bpy.context.active_object
    obj.name = name
    if mat is not None:
        obj.data.materials.append(mat)
    return obj


def add_sphere(name, radius, scale_xyz, loc_xyz, mat, segs=10, rings=8):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=radius, location=loc_xyz)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale_xyz
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if mat is not None:
        obj.data.materials.append(mat)
    return obj


def build():
    reset_scene()
    imgs = generate_pbr_textures()

    mats = {
        "asphalt": make_mat("Asphalt", roughness=0.82, albedo_img=imgs["asph_alb"], rough_img=imgs["asph_rgh"]),
        "sidewalk": make_mat("Sidewalk", roughness=0.85, albedo_img=imgs["conc_alb"], rough_img=imgs["conc_rgh"]),
        "curb": make_mat("GraniteCurb", base_color=(0.36, 0.36, 0.38, 1.0), roughness=0.72),
        "yellow_line": make_mat("YellowLine", base_color=(0.86, 0.62, 0.08, 1.0), roughness=0.65),
        "white_line": make_mat("WhiteLine", base_color=(0.88, 0.89, 0.91, 1.0), roughness=0.62),
        "ada_yellow": make_mat("ADAYellow", base_color=(0.88, 0.68, 0.12, 1.0), roughness=0.70),
        "brick": make_mat("Brick", roughness=0.82, albedo_img=imgs["br_alb"]),
        "brownstone": make_mat("Brownstone", base_color=(0.34, 0.21, 0.16, 1.0), roughness=0.84),
        "limestone": make_mat("Limestone", base_color=(0.64, 0.60, 0.53, 1.0), roughness=0.78),
        "store_dark": make_mat("StoreDark", base_color=(0.10, 0.12, 0.15, 1.0), roughness=0.55, metallic=0.25),
        "glass": make_mat("Glass", base_color=(0.06, 0.10, 0.14, 1.0), roughness=0.08, metallic=0.15),
        "awning_burgundy": make_mat("AwningBurgundy", base_color=(0.38, 0.06, 0.09, 1.0), roughness=0.82),
        "awning_green": make_mat("AwningGreen", base_color=(0.07, 0.25, 0.14, 1.0), roughness=0.82),
        "awning_navy": make_mat("AwningNavy", base_color=(0.08, 0.14, 0.28, 1.0), roughness=0.82),
        "iron": make_mat("CastIron", base_color=(0.09, 0.10, 0.11, 1.0), roughness=0.45, metallic=0.82),
        "lamp_glow": make_mat("LampGlow", base_color=(1.0, 0.90, 0.72, 1.0), roughness=0.2, emissive=(1.0, 0.86, 0.60), emissive_strength=2.2),
        "bark": make_mat("Bark", base_color=(0.18, 0.13, 0.09, 1.0), roughness=0.92),
        "foliage": make_mat("Foliage", base_color=(0.12, 0.27, 0.10, 1.0), roughness=0.82),
        "soil": make_mat("Soil", base_color=(0.12, 0.09, 0.07, 1.0), roughness=0.95),
        "hydrant": make_mat("HydrantRed", base_color=(0.68, 0.08, 0.08, 1.0), roughness=0.38, metallic=0.3),
        "wood": make_mat("BenchWood", base_color=(0.38, 0.22, 0.11, 1.0), roughness=0.78),
        "car_navy": make_mat("CarNavy", base_color=(0.09, 0.16, 0.29, 1.0), roughness=0.22, metallic=0.75),
        "car_silver": make_mat("CarSilver", base_color=(0.58, 0.60, 0.64, 1.0), roughness=0.24, metallic=0.82),
        "tire": make_mat("Tire", base_color=(0.05, 0.05, 0.06, 1.0), roughness=0.88),
        "taillight": make_mat("Taillight", base_color=(0.75, 0.05, 0.05, 1.0), roughness=0.2, emissive=(0.8, 0.05, 0.05), emissive_strength=0.8),
        "skirt": make_mat("Skirt", base_color=(0.12, 0.12, 0.13, 1.0), roughness=0.95),
    }

    # 1. Ground Skirt (prevents any floating-edge gap at block perimeter)
    add_box("GroundSkirt", (44.4, 26.4, 0.40), (0.0, 0.0, -0.22), mats["skirt"], uv_scale=0.1)

    # 2. Roadway (Z = 0.0 at top surface)
    add_box("Roadway", (44.0, 8.4, 0.06), (0.0, 0.0, -0.03), mats["asphalt"], uv_scale=0.22)
    # Double-yellow centerlines
    add_box("CenterlineN", (36.0, 0.10, 0.012), (0.0, 0.12, 0.004), mats["yellow_line"])
    add_box("CenterlineS", (36.0, 0.10, 0.012), (0.0, -0.12, 0.004), mats["yellow_line"])
    # Crosswalks at X = +/-19.5 m
    for cx in (-19.5, 19.5):
        for k in range(-3, 4):
            add_box(f"Crosswalk_{cx}_{k}", (2.4, 0.45, 0.012), (cx, k * 1.05, 0.004), mats["white_line"])
    # Storm drain grates at curbs
    for gx in (-15.0, 15.0):
        for gy in (-3.95, 3.95):
            add_box(f"Grate_{gx}_{gy}", (0.85, 0.42, 0.016), (gx, gy, 0.004), mats["iron"])

    # 3. Raised Granite Curbs & Scored Concrete Sidewalks (Z = +0.16 m)
    for side_idx, sgn in enumerate((-1, 1)):
        add_box(f"Curb_{side_idx}", (44.0, 0.24, 0.18), (0.0, sgn * 4.32, 0.07), mats["curb"], uv_scale=0.4)
        add_box(f"Sidewalk_{side_idx}", (44.0, 3.40, 0.18), (0.0, sgn * 6.10, 0.07), mats["sidewalk"], uv_scale=0.28)
        for cx in (-19.5, 19.5):
            add_box(f"ADA_{side_idx}_{cx}", (1.6, 0.65, 0.02), (cx, sgn * 4.65, 0.162), mats["ada_yellow"])

    # 4. Brooklyn Mixed-Use Storefront / Brownstone Facades (4 bays per side)
    awning_mats = [mats["awning_burgundy"], mats["awning_green"], mats["awning_navy"], mats["awning_burgundy"]]
    bay_specs = [
        (-16.5, 10.9, 11.4, "brick"),
        (-5.5, 10.9, 13.2, "brownstone"),
        (5.5, 10.9, 12.0, "brick"),
        (16.5, 10.9, 10.8, "brownstone"),
    ]
    for sgn in (-1, 1):
        face_y = sgn * 7.80
        in_dir = -sgn  # points toward street center
        for b_idx, (bx, bw, bh, wall_mat_key) in enumerate(bay_specs):
            by = sgn * 10.40
            # Main building mass
            add_box(f"Bldg_{sgn}_{b_idx}", (bw - 0.12, 5.2, bh), (bx, by, 0.16 + bh * 0.5), mats[wall_mat_key], uv_scale=0.25)
            # Limestone roof cornice & ground belt course
            add_box(f"Cornice_{sgn}_{b_idx}", (bw + 0.05, 5.45, 0.38), (bx, by - sgn * 0.12, 0.16 + bh - 0.12), mats["limestone"])
            add_box(f"Belt_{sgn}_{b_idx}", (bw + 0.02, 5.32, 0.24), (bx, by - sgn * 0.06, 3.85), mats["limestone"])
            # Rooftop HVAC unit
            add_box(f"HVAC_{sgn}_{b_idx}", (1.8, 1.4, 0.85), (bx + 1.2, by, 0.16 + bh + 0.42), mats["iron"])

            # Ground-floor storefront bay
            add_box(f"StoreFrame_{sgn}_{b_idx}", (bw - 1.4, 0.24, 3.25), (bx, face_y + in_dir * 0.05, 1.80), mats["store_dark"])
            add_box(f"StoreGlass_{sgn}_{b_idx}", (bw - 1.9, 0.10, 2.55), (bx, face_y + in_dir * 0.14, 1.68), mats["glass"])
            # Striped cloth awning
            add_box(f"Awning_{sgn}_{b_idx}", (bw - 1.5, 1.15, 0.32), (bx, face_y + in_dir * 0.58, 3.38), awning_mats[b_idx])
            # Stone stoop step
            add_box(f"Stoop_{sgn}_{b_idx}", (2.2, 0.75, 0.16), (bx + 3.2, face_y + in_dir * 0.35, 0.24), mats["limestone"])

            # Upper-floor recessed windows (2 or 3 stories above ground floor)
            floors = 3 if bh > 12.5 else 2
            for fl in range(floors):
                wz = 5.25 + fl * 2.95
                for wx_off in (-3.3, -1.1, 1.1, 3.3):
                    add_box(f"WinSill_{sgn}_{b_idx}_{fl}_{wx_off}", (1.28, 0.22, 0.14), (bx + wx_off, face_y + in_dir * 0.08, wz - 0.82), mats["limestone"])
                    add_box(f"WinPane_{sgn}_{b_idx}_{fl}_{wx_off}", (1.10, 0.10, 1.55), (bx + wx_off, face_y + in_dir * 0.03, wz), mats["glass"])

    # 5. Street Furniture: NYC Streetlamps, Leafy Trees, Hydrant, Trash Bins, Benches
    for sgn in (-1, 1):
        for lx in (-12.5, 12.5):
            ly = sgn * 4.70
            add_cyl(f"LampPole_{sgn}_{lx}", 0.075, 5.2, (lx, ly, 2.76), (0, 0, 0), mats["iron"], segs=10)
            add_box(f"LampArm_{sgn}_{lx}", (0.10, 1.35, 0.10), (lx, ly - sgn * 0.62, 5.32), mats["iron"])
            add_box(f"LampHead_{sgn}_{lx}", (0.28, 0.42, 0.16), (lx, ly - sgn * 1.22, 5.24), mats["lamp_glow"])

        for tx in (-6.0, 6.0):
            ty = sgn * 4.85
            add_box(f"TreePit_{sgn}_{tx}", (1.35, 1.15, 0.06), (tx, ty, 0.155), mats["soil"])
            add_cyl(f"Trunk_{sgn}_{tx}", 0.16, 2.8, (tx, ty, 1.55), (0, 0, 0), mats["bark"], segs=8)
            add_sphere(f"CrownA_{sgn}_{tx}", 1.45, (1.1, 1.1, 0.95), (tx, ty, 3.65), mats["foliage"])
            add_sphere(f"CrownB_{sgn}_{tx}", 1.10, (1.0, 1.0, 0.9), (tx + 0.55, ty - sgn * 0.35, 4.15), mats["foliage"])
            add_sphere(f"CrownC_{sgn}_{tx}", 1.05, (1.0, 1.0, 0.9), (tx - 0.50, ty + sgn * 0.25, 3.95), mats["foliage"])

        # Bench & Trash Bin
        add_box(f"BenchSeat_{sgn}", (1.8, 0.52, 0.08), (0.0, sgn * 7.15, 0.58), mats["wood"])
        add_box(f"BenchBack_{sgn}", (1.8, 0.08, 0.45), (0.0, sgn * 7.38, 0.85), mats["wood"])
        add_cyl(f"TrashBin_{sgn}", 0.26, 0.88, (14.2, sgn * 4.75, 0.60), (0, 0, 0), mats["iron"], segs=12)

    # Classic Red Fire Hydrant
    add_cyl("HydrantBody", 0.14, 0.72, (-14.2, -4.68, 0.52), (0, 0, 0), mats["hydrant"], segs=12)
    add_sphere("HydrantCap", 0.15, (1, 1, 0.7), (-14.2, -4.68, 0.88), mats["hydrant"], segs=10, rings=6)

    # 6. Parked Sedans along the curb (Y = +/-3.05 m)
    car_specs = [
        (-8.5, -3.05, 0.0, "car_navy"),
        (8.8, 3.05, math.pi, "car_silver"),
    ]
    for c_idx, (cx, cy, rot_z, car_mat_key) in enumerate(car_specs):
        dir_x = 1.0 if rot_z == 0.0 else -1.0
        add_box(f"CarBody_{c_idx}", (4.35, 1.82, 0.72), (cx, cy, 0.56), mats[car_mat_key])
        add_box(f"CarCabin_{c_idx}", (2.25, 1.56, 0.58), (cx - dir_x * 0.20, cy, 1.18), mats["glass"])
        add_box(f"CarRoof_{c_idx}", (1.95, 1.48, 0.08), (cx - dir_x * 0.22, cy, 1.48), mats[car_mat_key])
        add_box(f"CarTail_{c_idx}", (0.08, 1.55, 0.16), (cx - dir_x * 2.16, cy, 0.68), mats["taillight"])
        for wx in (-1.35, 1.35):
            for wy in (-0.86, 0.86):
                add_cyl(f"Wheel_{c_idx}_{wx}_{wy}", 0.34, 0.22, (cx + wx, cy + wy, 0.34), (math.pi / 2, 0, 0), mats["tire"], segs=14)

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT_PATH,
        export_format="GLB",
        export_draco_mesh_compression_enable=True,
        export_image_format="WEBP",
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    size_bytes = os.path.getsize(OUT_PATH)
    print(f"Exported {OUT_PATH}: {size_bytes / 1024:.1f} KiB ({size_bytes} bytes)")


if __name__ == "__main__":
    build()
