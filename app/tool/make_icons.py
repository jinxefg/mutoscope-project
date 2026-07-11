#!/usr/bin/env python3
"""Mutoscope app icons — retro-marquee palette (build 3).

Deep teal ink, marquee gold, cream. The mark echoes the in-app FlipCards
empty-state: a wheel of flip cards mid-crank, front card carrying the play
wedge. Regenerate with: python3 tool/make_icons.py  (writes public/icons/).
"""
from PIL import Image, ImageDraw
import math, os

BG = (15, 30, 32, 255)        # #0F1E20 deep teal ink
SURF = (29, 58, 62, 255)      # #1D3A3E card face
GOLD = (233, 185, 73, 255)    # #E9B949 marquee gold
GOLD_DIM = (233, 185, 73, 120)
CREAM = (246, 237, 217, 255)

S = 1024  # draw large, downsample

def rounded(draw, box, r, **kw):
    draw.rounded_rectangle(box, radius=r, **kw)

def draw_mark(scale=1.0, offset=(0, 0)):
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx, cy = S / 2 + offset[0], S / 2 + offset[1]
    R = 400 * scale

    # crank wheel rings
    d.ellipse([cx - R, cy - R, cx + R, cy + R], outline=GOLD_DIM, width=int(14 * scale))
    r2 = R * 0.87
    d.ellipse([cx - r2, cy - r2, cx + r2, cy + r2], outline=GOLD, width=int(8 * scale))

    # three fanned flip cards
    cw, ch = 300 * scale, 430 * scale
    for rot, dx, alpha in ((-18, -170 * scale, 110), (0, -60 * scale, 180), (16, 70 * scale, 255)):
        card = Image.new("RGBA", (int(cw) + 80, int(ch) + 80), (0, 0, 0, 0))
        cd = ImageDraw.Draw(card)
        face = tuple(list(SURF[:3]) + [alpha])
        edge = tuple(list(GOLD[:3]) + [alpha])
        rounded(cd, [40, 40, 40 + cw, 40 + ch], 36 * scale, fill=face,
                outline=edge, width=int(12 * scale))
        # inner screen
        pad = 60 * scale
        rounded(cd, [40 + pad, 40 + pad, 40 + cw - pad, 40 + ch * 0.62],
                20 * scale, outline=tuple(list(GOLD[:3]) + [alpha // 2]), width=int(7 * scale))
        card = card.rotate(-rot, resample=Image.BICUBIC, expand=True)
        px = int(cx + dx - card.width / 2 + 60 * scale)
        py = int(cy - card.height / 2 + 20 * scale)
        img.alpha_composite(card, (px, py))
        if rot == 16:  # play wedge on the front card
            wcx, wcy = cx + dx + 55 * scale, cy - 30 * scale
            w = 95 * scale
            pts = [(wcx - w * 0.45, wcy - w * 0.8), (wcx + w * 0.85, wcy), (wcx - w * 0.45, wcy + w * 0.8)]
            d = ImageDraw.Draw(img)
            d.polygon(pts, fill=GOLD)
    return img

def build(size, maskable=False, solid=True, out="icon.png"):
    img = Image.new("RGBA", (S, S), BG if solid else (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if solid and not maskable:
        rounded(d, [0, 0, S - 1, S - 1], 200, fill=BG)
    mark = draw_mark(scale=0.62 if maskable else 0.78, offset=(0, 10))
    img.alpha_composite(mark)
    img = img.resize((size, size), Image.LANCZOS)
    img.save(out)
    print(out, size)

here = os.path.dirname(os.path.abspath(__file__))
icons = os.path.join(here, "..", "public", "icons")
build(512, out=os.path.join(icons, "icon-512.png"))
build(192, out=os.path.join(icons, "icon-192.png"))
build(512, maskable=True, out=os.path.join(icons, "icon-512-maskable.png"))
build(180, out=os.path.join(icons, "apple-touch-icon.png"))
