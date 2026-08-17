#!/usr/bin/env python3
"""Carves the ASCII busts from public-domain photographs.

The busts on this site are not drawn by hand -- hand-drawn block art at 12px
reads as a cartoon. They are converted from open-access photographs of actual
Roman marble portraits in the Metropolitan Museum of Art, all public domain.

Two things make the difference between a portrait and a smudge:

1. Cell aspect. A monospace cell is 0.6 as wide as it is tall, and render.js
   stretches the <pre> vertically by 1.34, so one column covers 0.6/1.34 = 0.448
   of what one row covers. Sampling on a square grid squashes the face.
2. Background removal. Met backdrops are pale grey and so is marble, so a plain
   luminance threshold erases the sitter. A flood fill from the borders finds
   the actual background instead, leaving a clean silhouette.

Run: python3 tools/carve.py  (writes src/ascii.js)
"""

import json
import sys
import urllib.request
from collections import deque
from pathlib import Path

from PIL import Image, ImageOps, ImageFilter

CELL = 0.6 / 1.34          # column width as a fraction of row height
RAMP = " ░▒▓█"             # light -> dark

# 64-level luminance alphabet for the browser-side relighting data. One char
# per cell, "." for anything outside the sitter.
B64 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz+/"
COLS = 58
ROWS = 34          # every bust the same height on the plinth

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "tools" / ".cache"

# Chosen for legibility at 58 columns: strong frontal light, clear silhouette,
# recognisable subjects. All Met open-access, public domain.
SUBJECTS = [
    ("augustus", 247993, "AVGVSTVS", "marble portrait of the emperor, ca. 14-37 CE"),
    ("caligula", 248851, "GAIVS", "known as Caligula, 37-41 CE"),
    ("constantine", 252884, "CONSTANTINVS", "portrait head, ca. 325-370 CE"),
    ("herodotos", 245829, "HERODOTVS", "the historian, 2nd century CE"),
    ("woman", 248897, "MATRONA", "portrait bust of a woman, ca. 100-120 CE"),
    ("caracalla", 253592, "CARACALLA", "portrait of the emperor, 212-217 CE"),
]


def fetch(obj_id):
    CACHE.mkdir(parents=True, exist_ok=True)
    img_path = CACHE / f"{obj_id}.jpg"
    if not img_path.exists():
        meta = json.load(urllib.request.urlopen(
            f"https://collectionapi.metmuseum.org/public/collection/v1/objects/{obj_id}", timeout=30))
        url = meta.get("primaryImage") or meta.get("primaryImageSmall")
        if not meta.get("isPublicDomain"):
            raise SystemExit(f"{obj_id} is not public domain -- refusing to use it")
        urllib.request.urlretrieve(url, img_path)
    return Image.open(img_path).convert("L")


def background_mask(img, tol=30):
    """Flood fill from the border to find the backdrop, not merely 'bright'.

    The reference is the median border brightness and stays FIXED. Comparing
    each pixel to its neighbour instead lets the tolerance chain -- every step
    is within tol of the last, so the fill walks a gradient straight through the
    sitter and returns an empty bust.
    """
    w, h = img.size
    px = img.load()
    border = [px[x, 0] for x in range(w)] + [px[x, h - 1] for x in range(w)] + \
             [px[0, y] for y in range(h)] + [px[w - 1, y] for y in range(h)]
    ref = sorted(border)[len(border) // 2]

    bg = [[False] * w for _ in range(h)]
    q = deque()
    for x, y in [(x, 0) for x in range(w)] + [(x, h - 1) for x in range(w)] + \
                [(0, y) for y in range(h)] + [(w - 1, y) for y in range(h)]:
        if not bg[y][x] and abs(px[x, y] - ref) <= tol:
            bg[y][x] = True
            q.append((x, y))
    while q:
        x, y = q.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h and not bg[ny][nx] and abs(px[nx, ny] - ref) <= tol:
                bg[ny][nx] = True
                q.append((nx, ny))
    return bg


def carve(obj_id, cols=COLS):
    img = fetch(obj_id)
    # Work at a manageable size; the flood fill is O(pixels).
    img.thumbnail((420, 420), Image.LANCZOS)
    bg = background_mask(img)

    # Crop to the subject so the bust fills the frame.
    w, h = img.size
    xs = [x for y in range(h) for x in range(w) if not bg[y][x]]
    ys = [y for y in range(h) for x in range(w) if not bg[y][x]]
    if not xs:
        raise SystemExit(f"{obj_id}: background fill consumed the whole image")
    x0, x1, y0, y1 = max(0, min(xs) - 4), min(w, max(xs) + 5), max(0, min(ys) - 4), min(h, max(ys) + 5)

    sub = img.crop((x0, y0, x1, y1))
    mask = Image.new("L", (w, h), 0)
    mp = mask.load()
    for y in range(h):
        for x in range(w):
            if not bg[y][x]:
                mp[x, y] = 255
    sub_mask = mask.crop((x0, y0, x1, y1))

    sub = ImageOps.autocontrast(sub, cutoff=2)
    sub = sub.filter(ImageFilter.SMOOTH)

    # Normalise on HEIGHT, not width. These photographs are cropped very
    # differently -- a head-only fragment against a full bust with shoulders --
    # so a fixed column count produced carvings from 30 to 52 rows, and the tall
    # ones towered over the page. Fixing the rows and solving for columns keeps
    # every bust the same height on the plinth and lets the width vary, which is
    # how a real gallery hangs them.
    sw, sh = sub.size
    rows = ROWS
    cols = max(26, min(70, round(rows / (CELL * sh / sw))))
    small = sub.resize((cols, rows), Image.LANCZOS)
    small_mask = sub_mask.resize((cols, rows), Image.LANCZOS)

    sp, mpx = small.load(), small_mask.load()
    lines = []
    lum = []
    for r in range(rows):
        line = ""
        lrow = ""
        for c in range(cols):
            if mpx[c, r] < 110:          # outside the sitter
                line += " "
                lrow += "."
                continue
            lrow += B64[min(63, int(sp[c, r] / 256 * 64))]
            v = sp[c, r] / 255.0          # 0 dark .. 1 light
            # Dark stone -> dense glyph, but never blank INSIDE the sitter.
            # Letting highlights fall to index 0 punches holes through the
            # brightest parts of the face -- forehead, cheekbone, the bridge of
            # the nose -- and the bust reads as a skull. Reserving the space
            # character for background only keeps the silhouette solid and lets
            # the remaining four glyphs carry the modelling.
            idx = 1 + round((1.0 - v) * (len(RAMP) - 2))
            line += RAMP[idx]
        lines.append(line.rstrip())
        lum.append(lrow)
    # Trim art and luminance IDENTICALLY -- the client indexes one by the other,
    # so a row or column dropped from only one of them shears the relighting.
    while lines and not lines[0].strip():
        lines.pop(0); lum.pop(0)
    while lines and not lines[-1].strip():
        lines.pop(); lum.pop()
    pad = min((len(l) - len(l.lstrip()) for l in lines if l.strip()), default=0)
    return {
        "art": "\n".join(l[pad:] for l in lines),
        "lum": "\n".join(l[pad:].rstrip() for l in lum),
    }


TEMPLATE = '''// The gallery.
//
// These are not drawn by hand. Each bust is converted by tools/carve.py from an
// open-access photograph of an actual Roman marble portrait in the
// Metropolitan Museum of Art -- all public domain, object IDs below. The
// converter corrects for the monospace cell aspect and flood-fills the museum
// backdrop away, which is what keeps them portraits rather than smudges.
//
// Regenerate with: python3 tools/carve.py
// Safe to drop into a <pre>: no backticks, no ${{, no closing tags.

export const BUSTS = [
{busts}
];

// Small marks for the specimen cards.
export const MOTIFS = {motifs};

// Divider drawn between sections. The mutator picks the index.
export const RULES = [
  '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
  '━━━━━━━━━━━━━━━━━━━━━━━━━━━ ❦ ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
  '╳━╳━╳━╳━╳━╳━╳━╳━╳━╳━╳━╳━╳━╳━╳━╳━╳━╳━╳━╳━╳━╳━╳━╳━╳━╳━╳━╳━╳━╳━',
  '▓▒░▓▒░▓▒░▓▒░▓▒░▓▒░▓▒░▓▒░▓▒░▓▒░▓▒░▓▒░▓▒░▓▒░▓▒░▓▒░▓▒░▓▒░▓▒░▓▒░',
  '━━━━━━━━━━━━━━━━━━━━━━━━━━━ ⚚ ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
  '·─·─·─·─·─·─·─·─·─·─·─·─·─·─·─·─·─·─·─·─·─·─·─·─·─·─·─·─·─·─',
];

export const bustById = (id) => BUSTS.find((b) => b.id === id) || BUSTS[0];
'''

MOTIFS = r"""{
  column: String.raw`
   ▄▄███████▄▄
  ███████████
   ▀▀█▀▀▀█▀▀
     █▓▓▓█
     █▓▓▓█
     █▓▓▓█
     █▓▓▓█
     █▓▓▓█
   ▄▄█▓▓▓█▄▄
  ███████████
   ▀▀▀▀▀▀▀▀▀`,
  laurel: String.raw`
      ▄▄▄
    ▄█▓▓▓█▄
   █▓▀   ▀▓█
  █▓░  ▄  ░▓█
  █▓░ █▓█ ░▓█
  █▓░  ▀  ░▓█
   █▓▄   ▄▓█
    ▀█▓▓▓█▀
      ▀▀▀`,
  amphora: String.raw`
    ▄█████▄
    ▀█▓▓▓█▀
  ▄▄▄█▓▓▓█▄▄▄
 █▓▓▓▓▓▓▓▓▓▓▓█
 █▓▓▓▓▓▓▓▓▓▓▓█
  █▓▓▓▓▓▓▓▓▓█
   ▀█▓▓▓▓▓█▀
     █▓▓▓█
    ▄███████▄
    ▀▀▀▀▀▀▀▀▀`,
  torch: String.raw`
     ▄▄▄
   ▄█▓▓▓█▄
  █▓▓███▓▓█
  ▀█▓▓▓▓▓█▀
    █████
    ▀███▀
     █▓█
     █▓█
     █▓█
    ▄███▄
    ▀▀▀▀▀`,
}"""


LUMENS_HEADER = """// Per-cell luminance for every carving: 64 levels, one character per cell,
// "." for anything outside the sitter.
//
// The browser relights the marble from this field -- it takes the gradient as a
// surface normal and re-quantises against a light direction that follows the
// pointer. The static glyphs in ascii.js are only the no-JavaScript fallback.
//
// Generated by tools/carve.py -- do not edit by hand.

export const ALPHABET = '{alphabet}';

export const LUMENS = {{
"""


def main():
    entries = []
    lumens = []
    for ident, obj_id, name, caption in SUBJECTS:
        out = carve(obj_id)
        art, lum = out["art"], out["lum"]
        rows = len(art.split("\n"))
        print(f"  {ident:12s} met:{obj_id}  {rows} rows", file=sys.stderr)
        entries.append(
            "  {\n"
            f"    id: '{ident}',\n"
            f"    name: '{name}',\n"
            f"    caption: '{caption}',\n"
            f"    source: 'The Metropolitan Museum of Art, object {obj_id} (public domain)',\n"
            "    art: String.raw`\n" + art + "`,\n"
            "  },"
        )
        lumens.append("  " + ident + ": String.raw`\n" + lum + "`,")

    (ROOT / "src" / "ascii.js").write_text(
        TEMPLATE.format(busts="\n".join(entries), motifs=MOTIFS))
    (ROOT / "src" / "lumens.js").write_text(
        LUMENS_HEADER.format(alphabet=B64) + "\n".join(lumens) + "\n};\n")
    print(f"wrote src/ascii.js and src/lumens.js", file=sys.stderr)


if __name__ == "__main__":
    main()
