# ADR 0054 — Real ground from open satellite photos and heights

- Status: Accepted
- Date: 2026-12-21

## Context

Noah rated the Godot slice 4/10 twice and asked for real places anywhere on Earth. The generated
ground was flat at Everest and the Grand Canyon, painted farm fields on the Sahara, and swapped to a
different city while the camera held (issue #320). He saw a side-by-side of generated and real ground
on 2026-12-21: "Better, I'd still more fine details where possible. Make sure performance is optimized
throughout the build and platforms."

## Decision

- From about 5,600 km down to the street the ground is a quadtree of web-mercator tiles
  (`apps/godot/scripts/earth_level.gd`, `earth_tiles.gd`): photos from EOxCloudless 2016 (CC BY 4.0),
  USGS aerial photos in the USA below 10 m a pixel, heights from Terrain Tiles on AWS. No key, no cost.
- An aerial photo adds only its fine detail; the colour stays the satellite photo's, so flights and
  sources never show as patches. Below the photo's detail, CC0 rock, grass and soil carry on.
- Only what is mapped stands on it. The generated city, fields and coast show only without tiles
  (offline, `--no-earth`).
- Ground is levelled only under a mapped town of 40 or more buildings, since its streets are built on a plane.
- Budgets: one photo pixel for about 1.15 screen pixels (1.7 on a phone), 260 tiles in memory (170),
  16,000 files on disk (6,000, about 150 MB), 4 uploads a frame (2). Towns build before tiles decode.

## Consequences

- Credits are shown on screen whenever the photos are, and in the Credits panel.
- 2018 and later EOxCloudless years are non-commercial: do not switch to them.
- Some places (south of Tokyo) have cloud left in the 2016 photo.
- Hills under mapped towns are flat until streets can follow slopes.
- Google's photo-scanned cities remain a separate test (ADR 0001 terms); this ground does not depend on it.
