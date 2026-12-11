"""Regenerate packaging/icon.ico (the exe and installer icon):  python packaging/make_icon.py

A rounded dark tile with a white "B" (top left) and "F" (bottom left) connected by a teal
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

    # "B" top left, "F" bottom left
    for letter, y in (("B", size * 0.05), ("F", size * 0.53)):
        if font is None:
            draw.text((size * 0.10, y), letter, fill=WHITE)
        else:
            box = draw.textbbox((0, 0), letter, font=font)
            draw.text((size * 0.10 - box[0], y - box[1]), letter, font=font, fill=WHITE)

    # Flow-chart arrow: out of B's right side, down, back left into F, arrowhead at F.
    width = max(2, size // 64)
    x_right = size * 0.78
    y_top = size * 0.23
    y_bottom = size * 0.69
    draw.line(
        [(size * 0.44, y_top), (x_right, y_top), (x_right, y_bottom), (size * 0.42, y_bottom)],
        fill=TEAL, width=width, joint="curve",
    )
    head = size * 0.09
    draw.polygon(
        [(size * 0.33, y_bottom), (size * 0.45, y_bottom - head), (size * 0.45, y_bottom + head)],
        fill=TEAL,
    )
    return img


img = tile(SIZE)
img.save(OUT, format="ICO", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")