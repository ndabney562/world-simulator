<!-- source: gemini-inbox | title: 2026-12-26-godot4-street-exposure-and-npc-pathing | doc_id: 1db3N3oW10NJ9DHlacSsxcUB5AGXP0OJZrg4789k2iN4 | ingested: 2026-12-26T20:58:23-05:00 | type: research -->

TARGET: Apps/World.Simulator-tex
TYPE: research
QUEUE\_ID: GQ-2026-12-26-80
NEXT\_ACTION: desktop-queue
VERDICT: Eliminate direct-sun white blowout, storefront shadow banding, soap-bar vehicles, and stoop snagging by capping cloth albedo under 0.78 sRGB under AgX or high-White ACES, tightening DirectionalLight3D cascade splits and pancake size, authoring clearcoat metallic car materials with Fresnel glass, and baking agent-radius-padded NavigationObstacle3D stoop footprints paired with 2D planar RVO NavigationAgent3D steering.

# Evidence & Sources

- [Godot 4 Environment and Post-Processing Documentation](https://docs.godotengine.org/en/4.4/tutorials/3d/environment_and_post_processing.html) and [Environment Class Reference](https://docs.godotengine.org/en/stable/classes/class_environment.html) — Tonemapper comparison (ACES, Filmic, AgX), tonemap\_exposure, tonemap\_white (recommended 6.0–8.0 for photorealistic sunlit scenes; AgX fixes white at 16.29 on Forward+), and CameraAttributesPractical exposure control.
- [Godot 4 DirectionalLight3D Class Reference](https://docs.godotengine.org/en/stable/classes/class_directionallight3d.html) — SHADOW\_PARALLEL\_4\_SPLITS, directional\_shadow\_blend\_splits, directional\_shadow\_max\_distance, directional\_shadow\_split\_1/2/3, and directional\_shadow\_pancake\_size (high pancake size causes shadow artifacts on large objects near frustum edges).
- [Godot 4 Standard Material 3D Documentation](https://docs.godotengine.org/en/stable/tutorials/3d/standard_material_3d.html) — BaseMaterial3D PBR roughness/metallic separation, transparency modes, and ORM texture packing.
- [Godot 4 Reflection Probes Documentation](https://docs.godotengine.org/en/4.4/tutorials/3d/global_illumination/reflection_probes.html) — Oriented ReflectionProbe placement (box\_projection = true) for realistic street/sky reflections on car clearcoat and tinted windows.
- [Godot 4 NavigationAgent3D Class Reference](https://docs.godotengine.org/en/stable/classes/class_navigationagent3d.html), [NavigationObstacle3D Class Reference](https://docs.godotengine.org/en/stable/classes/class_navigationobstacle3d.html), and [Using NavigationObstacles Guide](https://docs.godotengine.org/en/stable/tutorials/navigation/navigation_using_navigationobstacles.html) — Dual-purpose static obstacle navmesh baking (affect\_navigation\_mesh vs carve\_navigation\_mesh), 2D planar RVO avoidance (use\_3d\_avoidance = false), time\_horizon\_agents, time\_horizon\_obstacles, and velocity\_computed callbacks.

## Actionable Items

1. Clamp all white/cream pedestrian clothing sRGB albedo textures to \#bababa–\#c8c8c8 (max 0.78 per channel), set roughness = 0.82–0.92 and specular = 0.25, and switch Environment tonemapping to TONE\_MAPPER\_AGX (Forward+) or TONE\_MAPPER\_ACES with tonemap\_white = 7.0 and tonemap\_exposure = 0.88.
1. Tighten DirectionalLight3D directional\_shadow\_max\_distance to 90–120 m, reduce directional\_shadow\_pancake\_size from 20.0 to 4.0–8.0, enable directional\_shadow\_blend\_splits = true, and set shadow\_normal\_bias = 1.6–2.2 and shadow\_bias = 0.04–0.06 to eliminate storefront shadow bands.
1. Split vehicle meshes into 4 PBR materials: metallic clearcoat paint (metallic = 0.72–0.85, roughness = 0.24–0.32, clearcoat = 1.0, clearcoat\_roughness = 0.05), dark Fresnel cabin glass over a recessed dark interior shell, matte rubber/trim (roughness = 0.65–0.85), and chrome/lamp accents backed by street ReflectionProbes.
1. Add static NavigationObstacle3D polygons around every stoop with affect\_navigation\_mesh = true and carve\_navigation\_mesh = false (preserving full agent\_radius baking inset), and configure NavigationAgent3D with avoidance\_enabled = true, use\_3d\_avoidance = false, radius = 0.42, time\_horizon\_obstacles = 0.9, time\_horizon\_agents = 1.4, and staggered avoidance\_priority.

## Spec / Deliverable

### 1. Preventing White Clothing ACES Filmic Blowout in Direct Sun

- **PBR Albedo Ceiling:** Clamp white cotton/linen fabrics to sRGB \#bababa–\#c8c8c8 (linear 0.48–0.58) so direct sun plus sky ambient never saturates cloth folds into flat white.
- **Cloth Material Settings:** Set roughness = 0.82–0.92, metallic = 0.0, specular = 0.25–0.32, and keep subtle cloth fold normal/AO maps active.
- **Tonemapping & Exposure:** Use TONE\_MAPPER\_AGX (Forward+, exposure = 0.85–0.95) or TONE\_MAPPER\_ACES with tonemap\_white = 6.0–8.0 and tonemap\_exposure = 0.85–0.92. Keep DirectionalLight3D light\_energy = 1.6–2.2, ambient\_light\_sky\_contribution = 0.75, ambient\_light\_energy = 0.55–0.70, and glow\_hdr\_threshold = 1.4.

### 2. Eliminating Dark Shadow-Band Artifacts Across Storefronts

- **DirectionalLight3D Cascade Tuning:** Set directional\_shadow\_mode = SHADOW\_PARALLEL\_4\_SPLITS, directional\_shadow\_blend\_splits = true, directional\_shadow\_max\_distance = 100.0, directional\_shadow\_split\_1 = 0.08, directional\_shadow\_split\_2 = 0.22, directional\_shadow\_split\_3 = 0.50.
- **Pancake & Bias Fix:** Lower directional\_shadow\_pancake\_size from 20.0 to 5.0 (prevents frustum-edge bands from tall facades), and set shadow\_bias = 0.04–0.06, shadow\_normal\_bias = 1.6–2.2. Set Project Settings directional shadow size to 4096 (or 2048 min) with Soft Medium filter quality.

### 3. Realistic Car Paint & Glass Shaders (No Soap-Bar Look)

- **Dual-Lobe Metallic Clearcoat Paint:** Base albedo darker than target hue, metallic = 0.72–0.85, roughness = 0.24–0.32, clearcoat\_enabled = true, clearcoat = 1.0, clearcoat\_roughness = 0.04–0.07, plus recessed panel-seam normal lines and wheel-well AO.
- **Fresnel Tinted Cabin Glass:** Dark matte interior shell (\#0e1014, roughness = 0.9) behind single-pass transparent glass (roughness = 0.04, tint \#0b1218, Fresnel alpha mix(0.32, 0.88, pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 4.0))).
- **Material Contrast & Reflections:** Matte rubber tires (roughness = 0.85) and bumper trim (roughness = 0.62) anchor glossy clearcoat; add street-block UPDATE\_ONCE ReflectionProbes (box\_projection = true).

### 4. Clean Stoop-Avoidance Steering for Pedestrians

- **Baked Navmesh Clearance:** Place static NavigationObstacle3D polygons around each stoop (+0.15 m margin, height = 2.0) with affect\_navigation\_mesh = true, carve\_navigation\_mesh = false (so NavigationMesh.agent\_radius insets the walkable polygon cleanly), and avoidance\_enabled = true.
- **Planar 2D RVO Steering:** Configure NavigationAgent3D with avoidance\_enabled = true, use\_3d\_avoidance = false, radius = 0.42, height = 1.75, max\_speed = 1.35–1.65, neighbor\_distance = 5.0, max\_neighbors = 8, time\_horizon\_agents = 1.4, time\_horizon\_obstacles = 0.9, staggered avoidance\_priority (0.35–0.65). Call agent.set\_velocity(desired) in \_physics\_process and smoothly lerp to safe\_velocity in velocity\_computed.

### 5. Verification Checklist

- White pedestrian shirts retain visible cloth fold shading in direct noon sun (no flat \#ffffff blowout).
- Storefront facades show zero horizontal or diagonal dark shadow bands during camera pans.
- Vehicles show dual-lobe clearcoat highlights, dark Fresnel-reflective glass over recessed cabins, and matte tire/trim contrast.
- 20+ pedestrians pass stoops in both directions with >= 0.35 m step clearance and zero snagging or head-on oscillation.
