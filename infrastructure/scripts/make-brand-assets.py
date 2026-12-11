"""Draws RentFlow's icons and share image into apps/web/public.

The mark is the tile from `apps/web/src/components/brand.tsx`: an indigo to
violet square with a white R. Run from the repository root, on a machine with
Pillow and the Arial Black and Segoe UI fonts (any Windows machine):

    python infrastructure/scripts/make-brand-assets.py
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT = Path("apps/web/public")
FONTS = Path("C:/Windows/Fonts")
INDIGO_500, INDIGO_600, VIOLET_600 = (99, 102, 241), (79, 70, 229), (124, 58, 237)
SCALE = 4  # Drawn large and reduced, for smooth edges.


def mix(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def gradient(size, stops):
    """A top-left to bottom-right gradient through evenly spaced colours."""
    w, h = size
    line = Image.new("RGB", (256, 1))
    for x in range(256):
        t = x / 255 * (len(stops) - 1)
        i = min(int(t), len(stops) - 2)
        line.putpixel((x, 0), mix(stops[i], stops[i + 1], t - i))
    # Stretch the ramp along the diagonal.
    big = line.resize((w + h, 1), Image.BILINEAR)
    image = Image.new("RGB", size)
    for y in range(h):
        image.paste(big.crop((y, 0, y + w, 1)), (0, y))
    return image


def letter(draw, box, size, font_file="ariblk.ttf", text="R", fill="white"):
    font = ImageFont.truetype(str(FONTS / font_file), size)
    left, top, right, bottom = draw.textbbox((0, 0), text, font=font)
    x = box[0] + (box[2] - box[0] - (right - left)) / 2 - left
    y = box[1] + (box[3] - box[1] - (bottom - top)) / 2 - top
    draw.text((x, y), text, font=font, fill=fill)


def tile(px, radius=0.23, letter_size=0.62):
    """The mark at `px` pixels. `radius` 0 fills the square, for maskable icons."""
    big = px * SCALE
    image = gradient((big, big), [INDIGO_500, INDIGO_600, VIOLET_600]).convert("RGBA")
    letter(ImageDraw.Draw(image), (0, 0, big, big), round(big * letter_size))
    if radius:
        mask = Image.new("L", (big, big), 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, big - 1, big - 1), round(big * radius), fill=255)
        image.putalpha(mask)
    return image.resize((px, px), Image.LANCZOS)


def share_image():
    w, h = 1200, 630
    image = gradient((w, h), [(30, 27, 75), (49, 46, 129), (76, 29, 149)]).convert("RGBA")
    mark = tile(132)
    image.alpha_composite(mark, (88, 120))
    draw = ImageDraw.Draw(image)
    draw.text((250, 138), "RentFlow", font=ImageFont.truetype(str(FONTS / "segoeuib.ttf"), 84), fill="white")
    body = ImageFont.truetype(str(FONTS / "segoeuib.ttf"), 54)
    draw.text((88, 318), "Rental management for every", font=body, fill="white")
    draw.text((88, 388), "kind of rental business", font=body, fill="white")
    small = ImageFont.truetype(str(FONTS / "segoeui.ttf"), 30)
    draw.text(
        (88, 506),
        "Bookings  ·  Inventory  ·  Payments and deposits  ·  Online booking site",
        font=small,
        fill=(199, 210, 254),
    )
    return image.convert("RGB")


def main():
    (OUT / "icons").mkdir(parents=True, exist_ok=True)
    tile(256).save(OUT / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
    for px in (32, 192, 512):
        tile(px).save(OUT / "icons" / f"icon-{px}.png", optimize=True)
    # Apple and maskable icons are cropped by the device, so they fill the square.
    tile(180, radius=0, letter_size=0.56).convert("RGB").save(OUT / "icons" / "apple-icon.png", optimize=True)
    tile(512, radius=0, letter_size=0.44).convert("RGB").save(OUT / "icons" / "icon-maskable-512.png", optimize=True)
    share_image().save(OUT / "og.png", optimize=True)


if __name__ == "__main__":
    main()
