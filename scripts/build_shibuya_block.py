"""Build the georeferenced Shibuya Dogenzaka PBR street block GLB using Blender 5.3."""
import math
import os
import bpy
import numpy as np

OUT_PATH = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "web", "prototype", "assets", "streets", "shibuya-dogenzaka.glb")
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
    rng = np.random.default_rng(1500043)  # Shibuya postal code seed
    N = 512
    yy, xx = np.mgrid[0:N, 0:N]

    # 1. Fine-grain Tokyo Asphalt PBR (darker, cleaner Japanese aggregate + tire polish)
    noise1 = rng.normal(0.0, 0.022, (N, N))
    macro = 0.016 * np.sin(xx * 0.04) * np.cos(yy * 0.06) + 0.010 * np.sin((xx - yy) * 0.09)
    base_a = np.clip(0.092 + noise1 + macro, 0.035, 0.19)
    asph_alb = np.zeros((N, N, 4), dtype=np.float32)
    asph_alb[..., 0] = base_a * 0.96
    asph_alb[..., 1] = base_a * 0.99
    asph_alb[..., 2] = base_a * 1.07
    asph_alb[..., 3] = 1.0

    asph_rgh = np.zeros((N, N, 4), dtype=np.float32)
    rval = np.clip(0.70 + rng.normal(0.0, 0.05, (N, N)) - macro * 1.8, 0.42, 0.92)
    asph_rgh[..., 0] = asph_rgh[..., 1] = asph_rgh[..., 2] = rval
    asph_rgh[..., 3] = 1.0

    # 2. Tokyo Paver-Tile Sidewalk PBR (30cm square interlocking concrete tiles)
    tile_sz = 64
    seam = ((xx % tile_sz) < 2) | ((yy % tile_sz) < 2)
    tile_id = ((yy // tile_sz) * 31 + (xx // tile_sz) * 17) % 11
    tint = (tile_id - 5) * 0.006 + rng.normal(0.0, 0.014, (N, N))
    base_c = np.clip(0.52 + tint - seam * 0.15, 0.25, 0.72)
    tile_alb = np.zeros((N, N, 4), dtype=np.float32)
    tile_alb[..., 0] = base_c * 0.99
    tile_alb[..., 1] = base_c * 1.00
    tile_alb[..., 2] = base_c * 1.02
    tile_alb[..., 3] = 1.0

    tile_rgh = np.zeros((N, N, 4), dtype=np.float32)
    tr = np.clip(0.76 + rng.normal(0.0, 0.035, (N, N)) + seam * 0.12, 0.58, 0.96)
    tile_rgh[..., 0] = tile_rgh[..., 1] = tile_rgh[..., 2] = tr
    tile_rgh[..., 3] = 1.0

    # 3. Japanese Architectural Ceramic Cladding Tile PBR (narrow-lot commercial towers)
    row_h, col_w = 16, 32
    mortar = ((yy % row_h) < 2) | ((xx % col_w) < 2)
    cid = ((yy // row_h) * 43 + (xx // col_w) * 19) % 13
    ctint = (cid - 6) * 0.005 + rng.normal(0.0, 0.010, (N, N))
    cl_alb = np.zeros((N, N, 4), dtype=np.float32)
    cl_alb[..., 0] = np.where(mortar, 0.28, np.clip(0.62 + ctint, 0.45, 0.76))
    cl_alb[..., 1] = np.where(mortar, 0.29, np.clip(0.60 + ctint, 0.44, 0.74))
    cl_alb[..., 2] = np.where(mortar, 0.31, np.clip(0.58 + ctint, 0.42, 0.72))
    cl_alb[..., 3] = 1.0

    return {
        "asph_alb": make_image("shibuya_asph_alb", asph_alb),
        "asph_rgh": make_image("shibuya_asph_rgh", asph_rgh),
        "tile_alb": make_image("shibuya_tile_alb", tile_alb),
        "tile_rgh": make_image("shibuya_tile_rgh", tile_rgh),
        "clad_alb": make_image("shibuya_clad_alb", cl_alb),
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
        "asphalt": make_mat("ShibuyaAsphalt", roughness=0.72, albedo_img=imgs["asph_alb"], rough_img=imgs["asph_rgh"]),
        "sidewalk": make_mat("TokyoPaver", roughness=0.78, albedo_img=imgs["tile_alb"], rough_img=imgs["tile_rgh"]),
        "curb": make_mat("TokyoCurb", base_color=(0.44, 0.45, 0.47, 1.0), roughness=0.68),
        "white_line": make_mat("WhiteMarking", base_color=(0.92, 0.93, 0.95, 1.0), roughness=0.58),
        "tenji_yellow": make_mat("TenjiYellow", base_color=(0.94, 0.74, 0.08, 1.0), roughness=0.62),
        "clad_light": make_mat("CladTile", roughness=0.62, albedo_img=imgs["clad_alb"]),
        "concrete_dark": make_mat("ConcreteDark", base_color=(0.24, 0.26, 0.29, 1.0), roughness=0.76),
        "concrete_warm": make_mat("ConcreteWarm", base_color=(0.56, 0.52, 0.47, 1.0), roughness=0.74),
        "steel": make_mat("SteelFrame", base_color=(0.14, 0.16, 0.19, 1.0), roughness=0.38, metallic=0.80),
        "rail_white": make_mat("GuardrailWhite", base_color=(0.86, 0.88, 0.90, 1.0), roughness=0.35, metallic=0.45),
        "glass": make_mat("CurtainGlass", base_color=(0.06, 0.11, 0.17, 1.0), roughness=0.06, metallic=0.22),
        "shop_glow": make_mat("ShopWarmGlow", base_color=(1.0, 0.92, 0.76, 1.0), roughness=0.2, emissive=(1.0, 0.86, 0.62), emissive_strength=1.4),
        "neon_coral": make_mat("NeonCoral", base_color=(0.95, 0.18, 0.22, 1.0), roughness=0.2, emissive=(1.0, 0.22, 0.24), emissive_strength=2.4),
        "neon_cyan": make_mat("NeonCyan", base_color=(0.12, 0.82, 0.95, 1.0), roughness=0.2, emissive=(0.15, 0.85, 1.0), emissive_strength=2.2),
        "neon_amber": make_mat("NeonAmber", base_color=(0.98, 0.68, 0.10, 1.0), roughness=0.2, emissive=(1.0, 0.72, 0.12), emissive_strength=2.2),
        "neon_magenta": make_mat("NeonMagenta", base_color=(0.92, 0.16, 0.62, 1.0), roughness=0.2, emissive=(0.96, 0.18, 0.68), emissive_strength=2.2),
        "neon_mint": make_mat("NeonMint", base_color=(0.16, 0.86, 0.58, 1.0), roughness=0.2, emissive=(0.18, 0.92, 0.62), emissive_strength=2.0),
        "lamp_led": make_mat("TokyoLED", base_color=(0.96, 0.98, 1.0, 1.0), roughness=0.15, emissive=(0.95, 0.97, 1.0), emissive_strength=2.6),
        "vend_red": make_mat("VendingRed", base_color=(0.76, 0.10, 0.12, 1.0), roughness=0.30, metallic=0.35),
        "vend_blue": make_mat("VendingBlue", base_color=(0.10, 0.34, 0.72, 1.0), roughness=0.30, metallic=0.35),
        "vend_glow": make_mat("VendingDisplay", base_color=(0.92, 0.96, 1.0, 1.0), roughness=0.15, emissive=(0.88, 0.94, 1.0), emissive_strength=1.8),
        "bark": make_mat("Bark", base_color=(0.20, 0.16, 0.12, 1.0), roughness=0.90),
        "foliage": make_mat("GinkgoFoliage", base_color=(0.22, 0.42, 0.14, 1.0), roughness=0.78),
        "car_white": make_mat("KeiWhite", base_color=(0.86, 0.88, 0.90, 1.0), roughness=0.20, metallic=0.55),
        "taxi_black": make_mat("TokyoTaxiBlack", base_color=(0.06, 0.07, 0.09, 1.0), roughness=0.18, metallic=0.75),
        "taxi_sign": make_mat("TaxiSignGlow", base_color=(1.0, 0.82, 0.18, 1.0), roughness=0.2, emissive=(1.0, 0.80, 0.14), emissive_strength=2.0),
        "tire": make_mat("Tire", base_color=(0.05, 0.05, 0.06, 1.0), roughness=0.88),
        "taillight": make_mat("Taillight", base_color=(0.82, 0.06, 0.06, 1.0), roughness=0.2, emissive=(0.9, 0.06, 0.06), emissive_strength=1.0),
        "skirt": make_mat("Skirt", base_color=(0.10, 0.10, 0.11, 1.0), roughness=0.95),
    }

    # 1. Ground Skirt (40.4 m x 24.4 m overlaps clipped tiles cleanly with zero seam gaps)
    add_box("GroundSkirt", (40.4, 24.4, 0.40), (0.0, 0.0, -0.22), mats["skirt"], uv_scale=0.1)

    # 2. Roadway (40.0 m x 8.0 m, Z = 0.0 top surface)
    add_box("Roadway", (40.0, 8.0, 0.06), (0.0, 0.0, -0.03), mats["asphalt"], uv_scale=0.25)
    # Japanese dashed white centerline
    for dx in (-11.0, -5.5, 0.0, 5.5, 11.0):
        add_box(f"CenterDash_{dx}", (3.2, 0.14, 0.012), (dx, 0.0, 0.004), mats["white_line"])
    # Outer white edge lines
    for sgn in (-1, 1):
        add_box(f"EdgeLine_{sgn}", (30.0, 0.12, 0.012), (0.0, sgn * 3.65, 0.004), mats["white_line"])
    # Bold Shibuya Scramble-approach zebra crosswalks at X = -17.5 m and +17.5 m + stop bars
    for cx in (-17.5, 17.5):
        stop_x = cx + (2.4 if cx < 0 else -2.4)
        add_box(f"StopBar_{cx}", (0.40, 3.4, 0.012), (stop_x, -1.8 if cx < 0 else 1.8, 0.004), mats["white_line"])
        for k in range(-3, 4):
            add_box(f"Zebra_{cx}_{k}", (3.0, 0.48, 0.012), (cx, k * 1.02, 0.004), mats["white_line"])

    # 3. Raised Curbs & Paver Sidewalks with Yellow Tactile Braille Strips (Tenji, Z = +0.14 m)
    for side_idx, sgn in enumerate((-1, 1)):
        add_box(f"Curb_{side_idx}", (40.0, 0.22, 0.16), (0.0, sgn * 4.11, 0.06), mats["curb"], uv_scale=0.4)
        add_box(f"Sidewalk_{side_idx}", (40.0, 3.20, 0.16), (0.0, sgn * 5.80, 0.06), mats["sidewalk"], uv_scale=0.35)
        # Continuous iconic Japanese yellow tactile guide strip
        add_box(f"TenjiStrip_{side_idx}", (38.0, 0.34, 0.014), (0.0, sgn * 5.35, 0.142), mats["tenji_yellow"])
        # Tokyo white steel pedestrian guardrail segments along the curb
        for rx in (-10.5, 0.0, 10.5):
            ry = sgn * 4.28
            add_box(f"RailTop_{side_idx}_{rx}", (4.2, 0.06, 0.06), (rx, ry, 0.94), mats["rail_white"])
            add_box(f"RailMid_{side_idx}_{rx}", (4.2, 0.04, 0.04), (rx, ry, 0.58), mats["rail_white"])
            for px in (-2.0, 0.0, 2.0):
                add_cyl(f"RailPost_{side_idx}_{rx}_{px}", 0.032, 0.84, (rx + px, ry, 0.56), (0, 0, 0), mats["rail_white"], segs=8)

    # 4. Narrow-Lot Tokyo Commercial Towers (4 bays per side, varied heights 14–21 m + vertical blade signs)
    neon_cycle = [mats["neon_coral"], mats["neon_cyan"], mats["neon_amber"], mats["neon_magenta"], mats["neon_mint"]]
    bay_specs = [
        (-15.0, 9.8, 16.5, "clad_light", 0),
        (-5.0, 9.8, 20.5, "concrete_dark", 1),
        (5.0, 9.8, 14.8, "concrete_warm", 2),
        (15.0, 9.8, 18.2, "clad_light", 3),
    ]
    for sgn in (-1, 1):
        face_y = sgn * 7.40
        in_dir = -sgn
        for b_idx, (bx, bw, bh, wall_mat_key, n_idx) in enumerate(bay_specs):
            by = sgn * 9.70
            # Main narrow-lot tower mass
            add_box(f"Tower_{sgn}_{b_idx}", (bw - 0.18, 4.6, bh), (bx, by, 0.14 + bh * 0.5), mats[wall_mat_key], uv_scale=0.30)
            # Roof parapet & mechanical penthouse
            add_box(f"Parapet_{sgn}_{b_idx}", (bw - 0.08, 4.72, 0.45), (bx, by, 0.14 + bh + 0.12), mats["steel"])
            add_box(f"Penthouse_{sgn}_{b_idx}", (2.4, 2.0, 1.4), (bx - 1.5, by + sgn * 0.4, 0.14 + bh + 0.7), mats["concrete_dark"])

            # Ground-floor illuminated retail storefront
            add_box(f"ShopFrame_{sgn}_{b_idx}", (bw - 0.9, 0.24, 3.35), (bx, face_y + in_dir * 0.06, 1.82), mats["steel"])
            add_box(f"ShopGlow_{sgn}_{b_idx}", (bw - 1.4, 0.10, 2.65), (bx, face_y + in_dir * 0.14, 1.70), mats["shop_glow"])
            # Horizontal glowing storefront fascia signboard
            sign_mat = neon_cycle[(n_idx + (0 if sgn > 0 else 2)) % len(neon_cycle)]
            add_box(f"FasciaSign_{sgn}_{b_idx}", (bw - 1.2, 0.26, 0.72), (bx, face_y + in_dir * 0.24, 3.85), sign_mat)

            # Iconic vertical projecting Tokyo blade signs (kanban)
            blade_mat = neon_cycle[(n_idx + (1 if sgn > 0 else 3)) % len(neon_cycle)]
            blade_h = min(7.2, bh - 6.0)
            add_box(
                f"BladeSign_{sgn}_{b_idx}",
                (0.24, 1.05, blade_h),
                (bx + 3.4 * sgn, face_y + in_dir * 0.68, 5.2 + blade_h * 0.5),
                blade_mat,
            )
            # Steel brackets holding blade sign
            for bz in (6.2, 5.2 + blade_h - 0.9):
                add_box(f"BladeBrk_{sgn}_{b_idx}_{bz:.1f}", (0.12, 0.55, 0.10), (bx + 3.4 * sgn, face_y + in_dir * 0.25, bz), mats["steel"])

            # Upper-floor glass curtain bays with steel spandrels
            floors = int((bh - 4.4) // 3.1)
            for fl in range(floors):
                wz = 5.6 + fl * 3.1
                add_box(f"Spandrel_{sgn}_{b_idx}_{fl}", (bw - 0.6, 0.16, 0.26), (bx, face_y + in_dir * 0.06, wz - 1.05), mats["steel"])
                add_box(f"CurtainWin_{sgn}_{b_idx}_{fl}", (bw - 1.3, 0.10, 1.75), (bx, face_y + in_dir * 0.04, wz), mats["glass"])

    # 5. Tokyo Street Props: Vending Machines, Modern LED Streetlamps, Compact Ginkgo Trees
    for sgn in (-1, 1):
        in_dir = -sgn
        # Glowing Japanese drink vending machines tucked along storefront walls
        for v_idx, vx in enumerate((-10.4, 9.8)):
            vy = sgn * 6.95
            vmat = mats["vend_red"] if (v_idx + (0 if sgn > 0 else 1)) % 2 == 0 else mats["vend_blue"]
            add_box(f"VendBody_{sgn}_{v_idx}", (1.15, 0.72, 1.85), (vx, vy, 0.14 + 0.925), vmat)
            add_box(f"VendGlow_{sgn}_{v_idx}", (0.96, 0.06, 1.02), (vx, vy + in_dir * 0.37, 0.14 + 1.24), mats["vend_glow"])

        # Sleek silver Tokyo LED streetlamps
        for lx in (-13.5, 0.0, 13.5):
            ly = sgn * 4.42
            add_cyl(f"LampPole_{sgn}_{lx}", 0.065, 5.6, (lx, ly, 2.94), (0, 0, 0), mats["steel"], segs=10)
            add_box(f"LampArm_{sgn}_{lx}", (0.09, 1.45, 0.08), (lx, ly + in_dir * 0.68, 5.72), mats["steel"])
            add_box(f"LampHead_{sgn}_{lx}", (0.24, 0.48, 0.10), (lx, ly + in_dir * 1.32, 5.66), mats["lamp_led"])

        # Compact trimmed street trees in cast-iron grates
        for tx in (-6.5, 6.5):
            ty = sgn * 4.62
            add_box(f"TreeGrate_{sgn}_{tx}", (1.15, 1.05, 0.04), (tx, ty, 0.145), mats["steel"])
            add_cyl(f"Trunk_{sgn}_{tx}", 0.13, 2.6, (tx, ty, 1.44), (0, 0, 0), mats["bark"], segs=8)
            add_sphere(f"CrownA_{sgn}_{tx}", 1.20, (1.0, 1.0, 1.15), (tx, ty, 3.45), mats["foliage"])
            add_sphere(f"CrownB_{sgn}_{tx}", 0.88, (1.0, 1.0, 1.05), (tx + 0.42, ty + in_dir * 0.25, 4.05), mats["foliage"])

    # 6. Tokyo Vehicles: Black Tokyo Crown Taxi (with glowing roof lantern) & Compact White Kei Van
    # Left-hand traffic in Japan!
    car_specs = [
        (-7.2, 2.75, 0.0, "taxi_black", True),
        (7.5, -2.75, math.pi, "car_white", False),
    ]
    for c_idx, (cx, cy, rot_z, car_mat_key, is_taxi) in enumerate(car_specs):
        dir_x = 1.0 if rot_z == 0.0 else -1.0
        length = 4.25 if is_taxi else 3.45
        cab_h = 0.56 if is_taxi else 0.82
        add_box(f"CarBody_{c_idx}", (length, 1.68, 0.68), (cx, cy, 0.52), mats[car_mat_key])
        add_box(f"CarCabin_{c_idx}", (length * 0.56, 1.48, cab_h), (cx - dir_x * 0.12, cy, 0.86 + cab_h * 0.5), mats["glass"])
        add_box(f"CarRoof_{c_idx}", (length * 0.50, 1.42, 0.07), (cx - dir_x * 0.12, cy, 0.86 + cab_h + 0.03), mats[car_mat_key])
        if is_taxi:
            add_box(f"TaxiLantern_{c_idx}", (0.34, 0.22, 0.18), (cx, cy, 0.86 + cab_h + 0.15), mats["taxi_sign"])
        add_box(f"CarTail_{c_idx}", (0.08, 1.44, 0.16), (cx - dir_x * (length * 0.49), cy, 0.62), mats["taillight"])
        for wx in (-length * 0.32, length * 0.32):
            for wy in (-0.80, 0.80):
                add_cyl(f"Wheel_{c_idx}_{wx:.1f}_{wy:.1f}", 0.31, 0.20, (cx + wx, cy + wy, 0.31), (math.pi / 2, 0, 0), mats["tire"], segs=12)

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
