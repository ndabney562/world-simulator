"""Maps which parts of each walker's body texture are skin (r), trousers (g) and top (b), so clothes can be dyed alone.

  python3 scripts/build_godot_crowd_masks.py apps/godot/assets/people apps/godot/assets/crowd
Writes <model>_parts.png (256 px) and prints/saves each garment's mean brightness (linear) in parts.json.
"""
import json, sys
from PIL import Image, ImageFilter

SRC, OUT = sys.argv[1:]
both = lambda *rs: [r for x0, y0, x1, y1 in rs for r in ((x0, y0, x1, y1), (400 - x1, y0, 400 - x0, y1))]
# Boxes on a 400 x 400 picture of the texture: where skin may be (then told by its colour), trousers, and what keeps its own colour (shoes, the shirt under a jacket).
M = {
    "female-adult-01": dict(skin=both((0, 0, 85, 108), (8, 108, 92, 196)) + [(188, 178, 214, 218)], low=both((0, 220, 125, 400)), shoe=both((45, 0, 131, 112))),
    "female-adult-03": dict(skin=both((0, 0, 118, 120)) + [(0, 104, 400, 212)], low=both((0, 226, 121, 400)), shoe=both((65, 0, 118, 80))),
    "female-adult-05": dict(skin=both((0, 0, 122, 120)), low=both((0, 218, 122, 400)), shoe=both((65, 0, 118, 80)) + [(115, 308, 285, 380)], under=lambda r, g, b: b > r * 0.96),
    "male-adult-01": dict(skin=both((0, 100, 124, 184), (0, 240, 122, 400), (90, 340, 155, 400)), low=both((0, 0, 125, 101)), shoe=both((92, 275, 129, 400), (92, 345, 155, 400))),
    "male-adult-03": dict(skin=both((0, 340, 102, 400)), low=both((0, 0, 125, 178)), shoe=both((88, 285, 129, 400), (88, 362, 170, 400), (100, 155, 128, 300)), under=lambda r, g, b: r > g * 1.7),
}
lin = lambda v: ((v / 255 + 0.055) / 1.055) ** 2.4 if v > 10 else v / 3294.6
inside = lambda rs, x, y: any(a <= x < c and b <= y < d for a, b, c, d in rs)
means = {}
for name, m in M.items():
    im = Image.open(f"{SRC}/{name}_body_color.jpg").convert("RGB").resize((256, 256), Image.BOX)
    px = im.load(); out = Image.new("RGB", (256, 256)); q = out.load(); tot = {"low": [0, 0], "top": [0, 0]}
    for j in range(256):
        for i in range(256):
            r, g, b = px[i, j]; x, y = i * 400 / 256, j * 400 / 256
            if inside(m["skin"], x, y) and r > 80 and r > g * 1.12 and g > b * 0.98: q[i, j] = (255, 0, 0); continue
            if "under" in m and 125 < x < 275 and 150 < y < 300 and r + g + b > 40 and m["under"](r, g, b): continue   # the shirt under a jacket
            k = "low" if inside(m["low"], x, y) else None if inside(m["shoe"], x, y) else "top"
            if k is None: continue
            q[i, j] = (0, 255, 0) if k == "low" else (0, 0, 255)
            if r + g + b > 40: tot[k][0] += 0.3 * lin(r) + 0.59 * lin(g) + 0.11 * lin(b); tot[k][1] += 1
    out.filter(ImageFilter.MedianFilter(5)).save(f"{OUT}/{name}_parts.png", optimize=True)
    means[name] = {k: round(a / max(n, 1), 4) for k, (a, n) in tot.items()}
json.dump(means, open(f"{OUT}/parts.json", "w"), indent=1); print(means)
