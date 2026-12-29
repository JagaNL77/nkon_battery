"""Refits the five NKON icons to the cluster's battery gauge and packs them for the app.

Reads  10.png 30.png 60.png 90.png 100.png (202 x 54, next to this script)
Writes fitted/<layout>-<level>.png, and art.js + icon.png in the app folder.
Run:   python make_battery_art.py          (needs Pillow)

In the source icons a bar is white when empty and black when filled (made for a white page).
On the black cluster that reads backwards, so filled bars become white and empty ones dark grey.
Any other colour (the green top bar at 100 %) is kept.
"""
import base64, os, zlib
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.join(HERE, '..', 'apps', 'nkon_battery')
LEVELS = [10, 30, 60, 90, 100]
SS = 8                                  # supersampling
FILLED, EMPTY = (255, 255, 255), (62, 68, 76)

# The area drawn, in cluster pixels (1920 x 720), and the black backing that hides BMW's gauge: measured from a
# photo of a plug-in hybrid's cluster. The slanted side runs 4 px off the power dial's rim; the range starts at y 664.
X0, Y0, X1, Y1 = 1684, 414, 1920, 660
BACKING = [(1822, 418), (1918, 418), (1918, 658), (1692, 658), (1692, 622), (1708, 600), (1725, 580), (1739, 560),
           (1753, 540), (1766, 520), (1779, 500), (1791, 480), (1801, 460), (1813, 434)]

# glyph -> its columns in the source; the third one is the battery
GLYPHS = {'N1': (0, 44), 'K': (54, 94), 'O': (100, 148), 'N2': (157, 202)}
BARS = [(111.5, y, 136.5, y + 6.5) for y in (16, 26, 36)]
BAR_CENTRES = [(124, 19), (124, 29), (124, 39)]
# layout -> scale, then each glyph's left edge and the source's top edge, in cluster pixels
LAYOUTS = {
    'stacked': (1.2, {'N1': (1788, 497), 'K': (1855, 497), 'O': (1786, 571), 'N2': (1854, 571)}),
    'battery': (2.6, {'O': (1786, 504)}),
    'line': (0.9, {g: (1729 + c[0] * 0.9, 598) for g, c in GLYPHS.items()}),
}


def bar_colours(im):
    out = []
    for xy in BAR_CENTRES:
        r, g, b, a = im.getpixel(xy)
        if a < 128 or min(r, g, b) > 200: out.append(EMPTY)
        elif max(r, g, b) < 60: out.append(FILLED)
        else: out.append((r, g, b))
    return out


def blue_mask(im):
    """Alpha of the logo itself, without the bars."""
    m = Image.new('L', im.size)
    m.putdata([a if b > 150 and r < 110 and g > 100 else 0 for r, g, b, a in im.getdata()])
    return m


def compose(im, layout):
    k, places = LAYOUTS[layout]
    W, H = (X1 - X0) * SS, (Y1 - Y0) * SS
    out = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(out)
    d.polygon([((x - X0) * SS, (y - Y0) * SS) for x, y in BACKING], fill=(0, 0, 0, 255))
    mask, blue = blue_mask(im), im.getpixel((124, 5))[:3]
    for g, (px, py) in places.items():
        c0, c1 = GLYPHS[g]
        part = mask.crop((c0, 0, c1, 54))
        pad = Image.new('L', (part.width + 4, 58)); pad.paste(part, (2, 2))
        s = k * SS
        # enlarged smoothly, then cut at half: crisp edges instead of a blurry enlargement
        big = pad.resize((round(pad.width * s), round(58 * s)), Image.BICUBIC)
        big = big.filter(ImageFilter.GaussianBlur(s * 0.8)).point(lambda v: 255 if v >= 128 else 0)
        ox, oy = round((px - X0) * SS - 2 * s), round((py - Y0) * SS - 2 * s)
        out.paste(Image.new('RGBA', big.size, blue + (255,)), (ox, oy), big)
        if g == 'O':
            for (x0, y0, x1, y1), col in zip(BARS, bar_colours(im)):
                box = [ox + (x0 - c0 + 2) * s, oy + (y0 + 2) * s, ox + (x1 - c0 + 2) * s, oy + (y1 + 2) * s]
                d.rounded_rectangle(box, radius=(y1 - y0) * s / 2, fill=tuple(col) + (255,))
    return out.resize((X1 - X0, Y1 - Y0), Image.BOX)


def main():
    os.makedirs(os.path.join(HERE, 'fitted'), exist_ok=True)
    art = {}
    for layout in LAYOUTS:
        for level in LEVELS:
            im = Image.open(os.path.join(HERE, '%d.png' % level)).convert('RGBA')
            if im.size != (202, 54): raise SystemExit('%d.png is %dx%d, expected 202x54' % ((level,) + im.size))
            pic = compose(im, layout)
            pic.save(os.path.join(HERE, 'fitted', '%s-%d.png' % (layout, level)))
            art[(layout, level)] = base64.b64encode(zlib.compress(pic.tobytes(), 9)).decode()
    with open(os.path.join(APP, 'art.js'), 'w', newline='\n') as f:
        f.write("'use strict';\n/* Made by Icons/make_battery_art.py: do not edit. RGBA, deflated, base64. */\n")
        f.write('module.exports = {\n    x: %d, y: %d, w: %d, h: %d,\n    levels: %s,\n    art: {\n' % (X0, Y0, X1 - X0, Y1 - Y0, LEVELS))
        for layout in LAYOUTS:
            f.write("        '%s': {\n" % layout)
            for level in LEVELS: f.write("            %d: '%s',\n" % (level, art[(layout, level)]))
            f.write('        },\n')
        f.write('    },\n};\n')
    # the app's tile icon: the battery at 90 %, 140 x 140
    big = Image.open(os.path.join(HERE, 'fitted', 'battery-90.png')).crop((1786 - X0, 504 - Y0, 1910 - X0, 646 - Y0))
    icon = Image.new('RGBA', (140, 140), (0, 0, 0, 0))
    r = big.convert('RGBA'); r.putdata([(p[0], p[1], p[2], max(p[:3])) if max(p[:3]) < 255 else p for p in r.getdata()])
    r.thumbnail((112, 124), Image.LANCZOS)
    icon.paste(r, ((140 - r.width) // 2, (140 - r.height) // 2), r)
    icon.save(os.path.join(APP, 'icon.png'))


main()
