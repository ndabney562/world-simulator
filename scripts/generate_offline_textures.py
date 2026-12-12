#!/usr/bin/env python3
"""Deterministic $0 offline texture generator for World.Simulator.

Generates compact, web-optimized PNG textures into
apps/unity/Assets/Resources/WorldSimTextures/ along with Unity .meta files
so WebGL, macOS, and iOS builds load rich planetary and facade textures
without runtime API calls or external asset bundles.
"""

from __future__ import annotations

import math
import struct
import uuid
import zlib
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
OUT_DIR = REPO / "apps" / "unity" / "Assets" / "Resources" / "WorldSimTextures"

SPECS: dict[str, tuple[int, int]] = {
    "earth_2k": (2048, 1024),
    "mars_1k": (1024, 512),
    "moon_1k": (1024, 512),
    "venus_1k": (1024, 512),
    "jupiter_1k": (1024, 512),
    "saturn_1k": (1024, 512),
    "neptune_1k": (1024, 512),
    "facade_brownstone_2k": (1024, 1024),
    "facade_commercial_2k": (1024, 1024),
}

CONTINENTS = (
    (48.0, -104.0, 22.0, 34.0, 0.20),
    (36.0, -95.0, 16.0, 24.0, 0.25),
    (22.0, -102.0, 10.0, 9.0, 0.55),
    (62.0, -118.0, 12.0, 28.0, 0.10),
    (73.0, -42.0, 11.0, 18.0, 0.90),
    (-6.0, -60.0, 16.0, 18.0, 0.00),
    (-24.0, -60.0, 16.0, 12.0, 0.30),
    (-42.0, -68.0, 12.0, 6.0, 0.35),
    (50.0, 12.0, 12.0, 22.0, 0.25),
    (55.0, 40.0, 12.0, 26.0, 0.20),
    (62.0, 16.0, 9.0, 12.0, 0.15),
    (20.0, 12.0, 14.0, 24.0, 0.75),
    (4.0, 22.0, 15.0, 18.0, 0.05),
    (-18.0, 24.0, 14.0, 12.0, 0.45),
    (56.0, 88.0, 16.0, 48.0, 0.20),
    (36.0, 104.0, 18.0, 26.0, 0.35),
    (28.0, 46.0, 11.0, 16.0, 0.80),
    (20.0, 78.0, 13.0, 10.0, 0.15),
    (12.0, 105.0, 10.0, 10.0, 0.00),
    (36.0, 139.0, 6.0, 4.0, 0.20),
    (-25.0, 134.0, 12.0, 19.0, 0.70),
    (-82.0, 0.0, 12.0, 180.0, 0.95),
)


def _clamp8(v: float) -> int:
    iv = int(v + 0.5)
    return 0 if iv < 0 else (255 if iv > 255 else iv)


def _lerp_rgb(c0: tuple[int, int, int], c1: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    if t <= 0.0:
        return c0
    if t >= 1.0:
        return c1
    return (
        int(c0[0] + (c1[0] - c0[0]) * t),
        int(c0[1] + (c1[1] - c0[1]) * t),
        int(c0[2] + (c1[2] - c0[2]) * t),
    )


def _png_chunk(tag: bytes, data: bytes) -> bytes:
    return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def write_png_rgb(path: Path, width: int, height: int, rgb_rows: list[bytes]) -> None:
    """Write an RGB8 PNG file from a list of height raw RGB scanlines (each 3*width bytes)."""
    raw = bytearray()
    for row in rgb_rows:
        raw.append(0)  # filter type 0 (None)
        raw.extend(row)
    ihdr = struct.pack("!IIBBBBB", width, height, 8, 2, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=6)
    png = b"\x89PNG\r\n\x1a\n" + _png_chunk(b"IHDR", ihdr) + _png_chunk(b"IDAT", idat) + _png_chunk(b"IEND", b"")
    path.write_bytes(png)


def _delta_angle(a: float, b: float) -> float:
    d = (b - a + 180.0) % 360.0 - 180.0
    return d


def _generate_earth(w: int, h: int) -> list[bytes]:
    deep_ocean = (10, 31, 77)
    shallow_ocean = (23, 87, 128)
    forest = (38, 107, 48)
    temperate = (71, 125, 61)
    desert = (186, 156, 102)
    mountain = (143, 138, 128)
    ice = (232, 242, 250)

    lons = [(x / w - 0.5) * 360.0 for x in range(w)]
    sin_lon_013 = [math.sin(lon * 0.13) for lon in lons]
    cos_lon_013 = [math.cos(lon * 0.13) for lon in lons]
    sin_lon_019 = [math.sin(lon * 0.19) for lon in lons]
    cos_lon_019 = [math.cos(lon * 0.19) for lon in lons]
    sin_lon_031 = [math.sin(lon * 0.31) for lon in lons]
    cos_lon_031 = [math.cos(lon * 0.31) for lon in lons]
    sin_lon_079 = [math.sin(lon * 0.79) for lon in lons]
    cos_lon_079 = [math.cos(lon * 0.79) for lon in lons]

    rows: list[bytes] = []
    for y in range(h):
        lat = (0.5 - y / (h - 1)) * 180.0
        abs_lat = abs(lat)
        sl22, cl22 = math.sin(lat * 0.22), math.cos(lat * 0.22)
        sl11, cl11 = math.sin(lat * 0.11), math.cos(lat * 0.11)
        sl47, cl47 = math.sin(lat * 0.47), math.cos(lat * 0.47)
        sl61, cl61 = math.sin(lat * 0.61), math.cos(lat * 0.61)

        # Pre-filter continents whose latitude band overlaps this row.
        active = []
        for c_lat, c_lon, rx, ry, bio in CONTINENTS:
            d_lat = (lat - c_lat) / rx
            d_lat2 = d_lat * d_lat
            if d_lat2 < 1.35:
                active.append((d_lat2, c_lon, ry, bio))

        row = bytearray(w * 3)
        cloud_band = 0.5 + 0.5 * math.sin(lat * 0.17)
        for x in range(w):
            lon = lons[x]
            wobble = (
                (sl22 * cos_lon_013[x] + cl22 * sin_lon_013[x]) * 0.13
                + (cos_lon_019[x] * cl11 + sin_lon_019[x] * sl11) * 0.10
                + (sl47 * cos_lon_031[x] - cl47 * sin_lon_031[x]) * 0.06
                + (cos_lon_079[x] * cl61 - sin_lon_079[x] * sl61) * 0.035
            )
            land = 0.0
            biome = 0.25
            for d_lat2, c_lon, ry, bio in active:
                d_lon = _delta_angle(lon, c_lon) / ry
                d2 = d_lat2 + d_lon * d_lon
                if d2 < 1.35:
                    s = 1.0 - d2 + wobble
                    if s > land:
                        land = s
                        biome = bio

            if abs_lat > 78.0 or (biome > 0.85 and land > 0.1):
                r, g, b = ice
            elif land > 0.15:
                if biome < 0.2:
                    r, g, b = _lerp_rgb(forest, temperate, biome * 5.0)
                elif biome < 0.6:
                    r, g, b = _lerp_rgb(temperate, desert, (biome - 0.2) * 2.5)
                else:
                    r, g, b = desert
                if land > 0.78:
                    r, g, b = _lerp_rgb((r, g, b), mountain, min(1.0, (land - 0.78) * 3.0))
                shade = 0.88 + 0.20 * min(1.0, land)
                r = _clamp8(r * shade)
                g = _clamp8(g * shade)
                b = _clamp8(b * shade)
            else:
                coastal = max(0.0, min(1.0, (land + 0.22) * 2.7))
                r, g, b = _lerp_rgb(deep_ocean, shallow_ocean, coastal)

            # Subtle atmospheric cloud wisps
            wisp = (sin_lon_019[x] * cloud_band + cos_lon_079[x] * 0.35) * 0.5
            if wisp > 0.36:
                a = min(0.35, (wisp - 0.36) * 0.9)
                r, g, b = _lerp_rgb((r, g, b), (242, 246, 252), a)

            idx = x * 3
            row[idx] = r
            row[idx + 1] = g
            row[idx + 2] = b
        rows.append(bytes(row))
    return rows


def _generate_banded_planet(
    w: int,
    h: int,
    c_a: tuple[int, int, int],
    c_b: tuple[int, int, int],
    freq: float,
    swirl: float = 0.0,
    spot: tuple[float, float, float, tuple[int, int, int]] | None = None,
) -> list[bytes]:
    rows: list[bytes] = []
    sin_x = [math.sin(x * 0.025) for x in range(w)]
    for y in range(h):
        ny = y / h
        row = bytearray(w * 3)
        for x in range(w):
            t = 0.5 + 0.5 * math.sin(ny * freq + swirl * sin_x[x])
            r, g, b = _lerp_rgb(c_a, c_b, t)
            if spot is not None:
                sx, sy, sr2, scol = spot
                dx = (x / w) - sx
                dy = ny - sy
                if dx * dx + dy * dy < sr2:
                    r, g, b = _lerp_rgb((r, g, b), scol, 0.55)
            idx = x * 3
            row[idx] = r
            row[idx + 1] = g
            row[idx + 2] = b
        rows.append(bytes(row))
    return rows


def _generate_mars(w: int, h: int) -> list[bytes]:
    rust = (199, 92, 54)
    basalt = (115, 61, 41)
    ice = (235, 230, 224)
    lons = [(x / w - 0.5) * 360.0 for x in range(w)]
    rows: list[bytes] = []
    for y in range(h):
        lat = (0.5 - y / (h - 1)) * 180.0
        row = bytearray(w * 3)
        if abs(lat) > 79.0:
            row[:] = bytes(ice) * w
            rows.append(bytes(row))
            continue
        for x in range(w):
            lon = lons[x]
            t = 0.5 + 0.5 * math.sin(lon * 0.07 + lat * 0.11) * math.cos(lat * 0.15 - lon * 0.05)
            r, g, b = _lerp_rgb(basalt, rust, t)
            idx = x * 3
            row[idx], row[idx + 1], row[idx + 2] = r, g, b
        rows.append(bytes(row))
    return rows


def _generate_moon(w: int, h: int) -> list[bytes]:
    highland = (204, 207, 209)
    maria = (122, 128, 135)
    lons = [(x / w - 0.5) * 360.0 for x in range(w)]
    rows: list[bytes] = []
    for y in range(h):
        lat = (0.5 - y / (h - 1)) * 180.0
        row = bytearray(w * 3)
        for x in range(w):
            lon = lons[x]
            m = 0.5 + 0.5 * math.sin(lon * 0.09 + lat * 0.13) + 0.2 * math.cos(lon * 0.34 - lat * 0.28)
            r, g, b = _lerp_rgb(maria, highland, max(0.0, min(1.0, m)))
            idx = x * 3
            row[idx], row[idx + 1], row[idx + 2] = r, g, b
        rows.append(bytes(row))
    return rows


def _generate_facade(w: int, h: int, commercial: bool) -> list[bytes]:
    """Generate a seamless 1024x1024 architectural facade atlas."""
    rows: list[bytes] = []
    bays = 4
    bay_w = w // bays
    stories = 4
    story_h = h // stories
    for y in range(h):
        sy = y % story_h
        story_idx = y // story_h
        is_cornice = sy < 14 or sy >= story_h - 10
        is_lintel = 44 <= sy < 56
        is_sill = story_h - 32 <= sy < story_h - 22
        is_win_y = 56 <= sy < story_h - 32
        row = bytearray(w * 3)
        for x in range(w):
            bx = x % bay_w
            bay_idx = x // bay_w
            is_win_x = 46 <= bx < bay_w - 46
            is_frame = is_win_y and (46 <= bx < 54 or bay_w - 54 <= bx < bay_w - 46)

            hsh = ((x * 73856093) ^ (y * 19349663)) & 0xFF
            grain = (hsh / 255.0 - 0.5) * 14.0

            if is_cornice or (is_lintel and is_win_x) or (is_sill and is_win_x):
                base = (196, 186, 172) if not commercial else (182, 190, 198)
                r, g, b = (_clamp8(base[0] + grain * 0.5), _clamp8(base[1] + grain * 0.5), _clamp8(base[2] + grain * 0.5))
            elif is_frame:
                r, g, b = (68, 72, 78)
            elif is_win_y and is_win_x:
                lit = ((bay_idx * 7 + story_idx * 13) % 5) in (0, 2)
                if commercial:
                    r, g, b = (165, 205, 224) if lit else (58, 86, 110)
                else:
                    r, g, b = (232, 198, 132) if lit else (46, 56, 72)
                if sy < 72:  # subtle top glass reflection
                    r, g, b = _lerp_rgb((r, g, b), (210, 226, 240), 0.25)
            else:
                # Brick / stone courses
                mortar = (y % 16 == 0) or ((x + (y // 16) * 24) % 48 == 0)
                if commercial:
                    base = (158, 164, 170) if not mortar else (128, 134, 140)
                else:
                    base = (146, 86, 68) if not mortar else (178, 166, 154)
                r = _clamp8(base[0] + grain)
                g = _clamp8(base[1] + grain * 0.8)
                b = _clamp8(base[2] + grain * 0.7)
            idx = x * 3
            row[idx], row[idx + 1], row[idx + 2] = r, g, b
        rows.append(bytes(row))
    return rows


def _folder_meta(name: str) -> str:
    guid = uuid.uuid5(uuid.NAMESPACE_URL, f"worldsim-folder:{name}").hex
    return (
        "fileFormatVersion: 2\n"
        f"guid: {guid}\n"
        "folderAsset: yes\n"
        "DefaultImporter:\n"
        "  externalObjects: {}\n"
        "  userData: \n"
        "  assetBundleName: \n"
        "  assetBundleVariant: \n"
    )


def _texture_meta(name: str, max_size: int = 2048) -> str:
    guid = uuid.uuid5(uuid.NAMESPACE_URL, f"worldsim-texture:{name}").hex
    return (
        "fileFormatVersion: 2\n"
        f"guid: {guid}\n"
        "TextureImporter:\n"
        "  internalIDToNameTable: []\n"
        "  externalObjects: {}\n"
        "  serializedVersion: 13\n"
        "  mipmaps:\n"
        "    mipMapMode: 0\n"
        "    enableMipMap: 1\n"
        "    sRGBTexture: 1\n"
        "    linearTexture: 0\n"
        "    fadeOut: 0\n"
        "    borderMipMap: 0\n"
        "    mipMapsPreserveCoverage: 0\n"
        "    alphaTestReferenceValue: 0.5\n"
        "    mipMapFadeDistanceStart: 1\n"
        "    mipMapFadeDistanceEnd: 3\n"
        "  bumpmap:\n"
        "    convertToNormalMap: 0\n"
        "    externalNormalMap: 0\n"
        "    heightScale: 0.25\n"
        "    normalMapFilter: 0\n"
        "    flipGreenChannel: 0\n"
        "  isReadable: 1\n"
        "  streamingMipmaps: 0\n"
        "  streamingMipmapsPriority: 0\n"
        "  vTOnly: 0\n"
        "  ignoreMipmapLimit: 0\n"
        "  grayScaleToAlpha: 0\n"
        "  generateCubemap: 6\n"
        "  cubemapConvolution: 0\n"
        "  seamlessCubemap: 0\n"
        "  textureFormat: 1\n"
        f"  maxTextureSize: {max_size}\n"
        "  textureSettings:\n"
        "    serializedVersion: 2\n"
        "    filterMode: 1\n"
        "    aniso: 1\n"
        "    mipBias: 0\n"
        "    wrapU: 0\n"
        "    wrapV: 0\n"
        "    wrapW: 0\n"
        "  nPOTScale: 0\n"
        "  lightmap: 0\n"
        "  compressionQuality: 50\n"
        "  spriteMode: 0\n"
        "  spriteExtrude: 1\n"
        "  spriteMeshType: 1\n"
        "  alignment: 0\n"
        "  spritePivot: {x: 0.5, y: 0.5}\n"
        "  spritePixelsToUnits: 100\n"
        "  spriteBorder: {x: 0, y: 0, z: 0, w: 0}\n"
        "  spriteGenerateFallbackPhysicsShape: 1\n"
        "  alphaUsage: 1\n"
        "  alphaIsTransparency: 0\n"
        "  spriteTessellationDetail: -1\n"
        "  textureType: 0\n"
        "  textureShape: 1\n"
        "  singleChannelComponent: 0\n"
        "  flipbookRows: 1\n"
        "  flipbookColumns: 1\n"
        "  ignorePngGamma: 0\n"
        "  applyGammaDisplay: 0\n"
        "  swizzle: 50462976\n"
        "  platformSettings: []\n"
        "  spriteSheet:\n"
        "    serializedVersion: 2\n"
        "    sprites: []\n"
        "    outline: []\n"
        "    customData: []\n"
        "    physicsShape: []\n"
        "    bones: []\n"
        "    spriteID: \n"
        "    internalID: 0\n"
        "    vertices: []\n"
        "    indices: \n"
        "    edges: []\n"
        "    weights: []\n"
        "  spritePackingTag: \n"
        "  pSDRemoveMatte: 0\n"
        "  userData: \n"
        "  assetBundleName: \n"
        "  assetBundleVariant: \n"
    )


def generate_all(out_dir: Path = OUT_DIR) -> dict[str, Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    dir_meta = out_dir.parent / f"{out_dir.name}.meta"
    dir_meta.write_text(_folder_meta(out_dir.name), encoding="utf-8")

    generators = {
        "earth_2k": lambda w, h: _generate_earth(w, h),
        "mars_1k": lambda w, h: _generate_mars(w, h),
        "moon_1k": lambda w, h: _generate_moon(w, h),
        "venus_1k": lambda w, h: _generate_banded_planet(w, h, (199, 161, 97), (240, 219, 163), 24.0, swirl=0.6),
        "jupiter_1k": lambda w, h: _generate_banded_planet(
            w, h, (166, 107, 71), (214, 184, 143), 44.0, swirl=0.3, spot=(0.62, 0.38, 0.0022, (196, 78, 52))
        ),
        "saturn_1k": lambda w, h: _generate_banded_planet(w, h, (194, 166, 114), (235, 214, 168), 32.0, swirl=0.15),
        "neptune_1k": lambda w, h: _generate_banded_planet(
            w, h, (46, 87, 209), (87, 148, 245), 26.0, swirl=0.25, spot=(0.33, 0.41, 0.0025, (20, 42, 118))
        ),
        "facade_brownstone_2k": lambda w, h: _generate_facade(w, h, commercial=False),
        "facade_commercial_2k": lambda w, h: _generate_facade(w, h, commercial=True),
    }

    written: dict[str, Path] = {}
    for name, (w, h) in SPECS.items():
        png_path = out_dir / f"{name}.png"
        write_png_rgb(png_path, w, h, generators[name](w, h))
        (out_dir / f"{name}.png.meta").write_text(_texture_meta(name), encoding="utf-8")
        written[name] = png_path
    return written


def main() -> int:
    written = generate_all()
    total_bytes = sum(p.stat().st_size for p in written.values())
    print(f"Generated {len(written)} offline textures ({total_bytes / 1024:.1f} KB total) in {OUT_DIR}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
