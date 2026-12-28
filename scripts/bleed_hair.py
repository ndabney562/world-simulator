"""Spreads the colour of the people's hair and lash cards out under their transparent parts, so that filtering and
mipmaps never mix in the black behind them. Alpha is untouched. Run: python3 scripts/bleed_hair.py apps/godot/assets/people/*_opacity_color.png"""
import sys
from PIL import Image


def bleed(path):
    im = Image.open(path).convert("RGBA"); w, h = im.size; px = im.tobytes()
    lum = [px[i] + px[i + 1] + px[i + 2] for i in range(0, len(px), 4)]
    floor = sorted(v for v, a in zip(lum, px[3::4]) if a > 110)[sum(a > 110 for a in px[3::4]) // 2] * 0.3   # far darker than this hair: a hole in the picture
    lv = [(w, h, [(px[i], px[i + 1], px[i + 2], 1.0) if px[i + 3] > 110 and lum[i // 4] >= floor else (0, 0, 0, 0.0) for i in range(0, len(px), 4)])]
    while lv[-1][0] > 1 and lv[-1][1] > 1:      # each level the mean of the coloured pixels below it
        W, H, a = lv[-1]; b = []
        for y in range(0, H, 2):
            for x in range(0, W, 2):
                q = [a[y * W + x], a[y * W + x + 1], a[y * W + W + x], a[y * W + W + x + 1]]; n = sum(p[3] for p in q)
                b.append((sum(p[0] * p[3] for p in q) / n, sum(p[1] * p[3] for p in q) / n, sum(p[2] * p[3] for p in q) / n, 1.0) if n else (0, 0, 0, 0.0))
        lv.append((W // 2, H // 2, b))
    for k in range(len(lv) - 2, -1, -1):        # and back down: a pixel without colour takes the one above it
        W, H, a = lv[k]; W2, _, up = lv[k + 1]
        for i, p in enumerate(a):
            if not p[3]:
                a[i] = up[(i // W // 2) * W2 + i % W // 2]
    out = bytearray()
    for i, p in enumerate(lv[0][2]):
        out += bytes((round(p[0]), round(p[1]), round(p[2]), px[i * 4 + 3]))
    Image.frombytes("RGBA", (w, h), bytes(out)).save(path, optimize=True)


for f in sys.argv[1:]:
    bleed(f); print("bled", f)
