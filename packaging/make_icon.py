"""Regenerate packaging/icon.ico (the exe and installer icon):  python packaging/make_icon.py

A rounded dark tile with a white "B" (top left) and "F" (bottom right) connected by a teal
flow-chart arrow - the Windows file-icon copy of frontend/public/favicon.svg. Drawn with
Pillow (already a dependency).
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

SIZE = 256
BG = (15, 23, 42, 255)     # #0f172a, the favicon tile
TEAL = (45, 212, 191, 255)  # #2dd4bf, the flow arrow
WHITE = (248, 250, 252, 255)
OUT = Path(__file__).resolve().parent / "icon.ico"


def tile(size: int) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle([0, 0, size - 1, size - 1], radius=size // 5, fill=BG)

    font = None
    for candidate in ("arialbd.ttf", "segoeui.ttf", "arial.ttf"):
        try:
            font = ImageFont.truetype(candidate, int(size * 0.30))
            break
        except OSError:
            continue

    # "B" top left, "F" bottom right
    for letter, y, x, right_align in (("B", size * 0.05, size * 0.10, False), ("F", size * 0.53, size * 0.90, True)):
        if font is None:
            draw.text((x, y), letter, fill=WHITE)
        else:
            box = draw.textbbox((0, 0), letter, font=font)
            left = x - (box[2] - box[0]) if right_align else x
            draw.text((left - box[0], y - box[1]), letter, font=font, fill=WHITE)

    # Flow-chart arrow: out of B's right side, down, right into F, arrowhead at F.
    width = max(2, size // 64)
    x_left = size * 0.44
    y_top = size * 0.25
    y_bottom = size * 0.72
    draw.line(
        [(x_left, y_top), (x_left, y_bottom), (size * 0.53, y_bottom)],
        fill=TEAL, width=width, joint="curve",
    )
    head = size * 0.09
    draw.polygon(
        [(size * 0.64, y_bottom), (size * 0.53, y_bottom - head), (size * 0.53, y_bottom + head)],
        fill=TEAL,
    )
    return img


img = tile(SIZE)
img.save(OUT, format="ICO", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")