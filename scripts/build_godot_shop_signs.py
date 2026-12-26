"""Draws the shop sign lettering of the Godot slice (made-up, generic trades): 16 rows, white on black.

  python3 scripts/build_godot_shop_signs.py apps/godot/assets/kit/shop_signs.png
"""
import sys
from PIL import Image, ImageDraw, ImageFont

W, ROW = 1024, 64
F = "/System/Library/Fonts/"
FONTS = [F + "Supplemental/Futura.ttc", F + "Supplemental/Georgia Bold.ttf", F + "Supplemental/Rockwell.ttc",
         F + "Supplemental/Didot.ttc", F + "Supplemental/Copperplate.ttc", F + "Helvetica.ttc"]
NAMES = ["CORNER DELI", "LAUNDROMAT", "Pizza & Pasta", "FLOWERS", "HARDWARE", "Barber Shop", "COFFEE ROASTERS", "WINE & SPIRITS",
         "BOOKS", "PHARMACY", "Vintage", "TAILOR", "Bakery", "NOODLE BAR", "OPTICIAN", "GROCERY"]
im = Image.new("L", (W, ROW * 16), 0)
d = ImageDraw.Draw(im)
for i, n in enumerate(NAMES):
    size = 50
    while True:
        f = ImageFont.truetype(FONTS[i % len(FONTS)], size)
        x0, y0, x1, y1 = d.textbbox((0, 0), n, font=f)
        if x1 - x0 < W * 0.8 and y1 - y0 < ROW * 0.78: break
        size -= 2
    d.text(((W - x1 - x0) / 2, i * ROW + (ROW - y1 - y0) / 2), n, font=f, fill=255)
im.save(sys.argv[1], optimize=True)
