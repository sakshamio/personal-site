#!/usr/bin/env python3
"""Prepares the engraving plates from public-domain photographs.

Every plate on this site starts as an open-access photograph of a real Roman
marble in the Metropolitan Museum of Art. This script cuts the stone out of the
studio backdrop and writes two maps per piece, which src/engrave.js turns into
copperplate linework (in Node for the first paint, in the browser when the
light moves):

  tone    how light the stone is, locally equalised; 0 means "not stone"
  relief  an approximate height: the silhouette inflated like a balloon, plus
          the carving's own shading. Lines ride over it, which is what makes
          them wrap around a cheek instead of ruling across it. It is a drawing
          aid, not a measurement of the sculpture.

File format (gzip): uint16le width, uint16le height, tone bytes, relief bytes.

Run:  python3 -m venv .venv && .venv/bin/pip install numpy pillow opencv-python-headless
      .venv/bin/python tools/plates.py [id ...]      (writes public/art/*.plate)
"""
import gzip, json, struct, sys, urllib.request
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
CACHE, OUT = ROOT / "tools" / ".cache", ROOT / "public" / "art"

# id: (Met object, crop as fractions x0,y0,x1,y1, output height, options)
# The crop drops plinths and mounts; 'dark' plates are shot on black.
PLATES = {
    "augustus":    (247993, (.12, .14, .88, .80), 460, {}),
    "caligula":    (248851, (.12, .12, .90, .885), 460, {}),
    "constantine": (252884, (.12, .08, .88, .95), 460, {"grey": 1}),
    "herodotos":   (245829, (.17, .10, .83, .935), 460, {}),
    "woman":       (248897, (.15, .07, .82, .855), 460, {}),
    "caracalla":   (253592, (.16, .10, .84, .895), 460, {}),
    "antoninus":   (253386, (.12, .09, .88, .885), 460, {}),
    "verus":       (248783, (.18, .11, .92, .885), 460, {}),
    "faustina":    (255868, (.10, .15, .86, .885), 460, {"close": 61}),
    "athlete":     (248579, (.17, .06, .86, .818), 460, {"grey": 1}),
    "capital":     (252548, (.15, .10, .88, .83), 300, {"grey": 1}),
    "column":      (250646, (.20, .04, .76, .95), 620, {"grey": 1}),
    "eros":        (254643, (.07, .07, .98, .93), 340, {"grey": 1}),
    "lions":       (854888, (.05, .13, .95, .85), 300, {"grey": 1}),
    "garlands":    (239584, (.095, .475, .905, .80), 340, {"grey": 1, "full": 1}),
}


def fetch(obj):
    CACHE.mkdir(parents=True, exist_ok=True)
    p = CACHE / f"{obj}.jpg"
    if not p.exists():
        h = {"User-Agent": "Mozilla/5.0"}
        api = f"https://collectionapi.metmuseum.org/public/collection/v1/objects/{obj}"
        meta = json.load(urllib.request.urlopen(urllib.request.Request(api, headers=h), timeout=30))
        if not meta.get("isPublicDomain"):
            raise SystemExit(f"{obj} is not public domain -- refusing to use it")
        url = meta["primaryImage"].replace(" ", "%20")
        p.write_bytes(urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=60).read())
    return cv2.imread(str(p), cv2.IMREAD_COLOR)


def cut(img, opt):
    """Stone / not stone. GrabCut seeded by what separates marble from a studio."""
    h, w = img.shape[:2]
    if opt.get("full"):
        return np.full((h, w), 255, np.uint8)
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB).astype(np.float32)
    b = np.concatenate([lab[:6].reshape(-1, 3), lab[:, :6].reshape(-1, 3), lab[:, -6:].reshape(-1, 3)])
    # Backdrops are smooth: fit a plane-ish gradient per row band by heavy blur of the border colours.
    ref = np.median(b, 0)
    d = lab - ref
    dist = np.sqrt((d[..., 0] * (.45 if opt.get("grey") else 1)) ** 2 + (2.6 * d[..., 1]) ** 2 + (2.6 * d[..., 2]) ** 2)
    g = cv2.GaussianBlur(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32), (0, 0), 1.2)
    tex = cv2.GaussianBlur(np.abs(cv2.Laplacian(g, cv2.CV_32F, ksize=3)), (0, 0), 5)
    score = dist + tex * (3 if opt.get("grey") else 1)
    t, _ = cv2.threshold(np.clip(score, 0, 255).astype(np.uint8), 0, 255, cv2.THRESH_OTSU)
    m = np.full((h, w), cv2.GC_PR_BGD, np.uint8)
    m[score > t * .75] = cv2.GC_PR_FGD
    m[cv2.erode((score > t * 1.25).astype(np.uint8), np.ones((9, 9))) > 0] = cv2.GC_FGD
    e = 5
    m[:e], m[:, :e], m[:, -e:] = cv2.GC_BGD, cv2.GC_BGD, cv2.GC_BGD
    cv2.grabCut(img, m, None, np.zeros((1, 65)), np.zeros((1, 65)), 5, cv2.GC_INIT_WITH_MASK)
    k = ((m == 1) | (m == 3)).astype(np.uint8)
    k = cv2.morphologyEx(k, cv2.MORPH_OPEN, np.ones((7, 7)))
    if opt.get("close"):     # folds so dark they read as backdrop
        k = cv2.morphologyEx(cv2.copyMakeBorder(k, 80, 80, 80, 80, cv2.BORDER_CONSTANT), cv2.MORPH_CLOSE,
                             cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (opt["close"],) * 2))[80:-80, 80:-80]
    n, lab_, st, _ = cv2.connectedComponentsWithStats(k)
    k = (lab_ == 1 + np.argmax(st[1:, cv2.CC_STAT_AREA])).astype(np.uint8) * 255
    # Close holes: deep shadow inside the stone is still stone.
    c, _ = cv2.findContours(k, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    return cv2.drawContours(np.zeros_like(k), c, -1, 255, -1)


def plate(name):
    obj, (x0, y0, x1, y1), H, opt = PLATES[name]
    img = fetch(obj)
    h, w = img.shape[:2]
    img = img[int(y0 * h):int(y1 * h), int(x0 * w):int(x1 * w)]
    s = min(1, (2200 if opt.get("full") else 1100) / max(img.shape[:2]))
    img = cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    mask = cut(img, opt)
    ys, xs = np.where(mask > 0)
    img, mask = (a[ys.min():ys.max() + 1, xs.min():xs.max() + 1] for a in (img, mask))
    W = round(img.shape[1] * H / img.shape[0])
    img = cv2.resize(img, (W, H), interpolation=cv2.INTER_AREA)
    mask = cv2.resize(mask, (W, H), interpolation=cv2.INTER_AREA) > 127

    L = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)[..., 0]
    med = int(np.median(L[mask]))
    L = np.where(mask, L, med).astype(np.uint8)
    L = cv2.bilateralFilter(L, 5, 18, 3)
    eq = cv2.createCLAHE(2.2, (6, 6)).apply(L).astype(np.float32)
    f = .55 * eq + .45 * L
    f += .7 * (f - cv2.GaussianBlur(f, (0, 0), 5))      # crisp the chisel work
    lo, hi = np.percentile(f[mask], (1.5, 98.5))
    tone = np.clip((f - lo) / (hi - lo), 0, 1) ** .92

    pad = cv2.copyMakeBorder(mask.astype(np.uint8), 1, 1, 1, 1, cv2.BORDER_CONSTANT)
    dt = cv2.distanceTransform(pad, cv2.DIST_L2, 5)[1:-1, 1:-1]
    r = min(dt.max(), H * .30)
    dome = np.sqrt(np.clip(1 - (1 - np.clip(dt / r, 0, 1)) ** 2, 0, 1))
    if opt.get("full"):
        dome = np.full_like(dome, .5)
    dome = cv2.GaussianBlur(dome, (0, 0), H * .018)
    form = cv2.GaussianBlur(tone.astype(np.float32), (0, 0), H * .011)
    rel = np.clip(.72 * dome + .28 * form, 0, 1)

    tb = np.where(mask, 1 + np.round(tone * 254), 0).astype(np.uint8)
    rb = np.round(rel * 255).astype(np.uint8)
    OUT.mkdir(parents=True, exist_ok=True)
    data = gzip.compress(struct.pack("<HH", W, H) + tb.tobytes() + rb.tobytes(), 9, mtime=0)
    (OUT / f"{name}.plate").write_bytes(data)
    print(f"{name:12s} met:{obj} {W}x{H} {len(data) // 1024} KB, stone {mask.mean():.0%}")
    return tb, rb


if __name__ == "__main__":
    for n in sys.argv[1:] or PLATES:
        plate(n)
