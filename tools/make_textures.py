"""Rasm teksturalarini o'yin uchun tayyorlaydi: choksiz takrorlanish, bir xil yorqinlik, relyef (normal) xaritasi.
Ishlatish: python3 tools/make_textures.py MANBA_PAPKA   (concrete, brick, asphalt, paving, grass, leaves, shops .png)
"""
import os, sys
import numpy as np
from PIL import Image, ImageFilter

SRC, OUT = sys.argv[1], os.path.join(os.path.dirname(__file__), '..', 'assets', 'textures')
os.makedirs(OUT, exist_ok=True)
load = lambda n, mode='RGB': Image.open(os.path.join(SRC, n + '.png')).convert(mode)
arr = lambda im: np.asarray(im, np.float32) / 255
img = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
blur = lambda a, r: arr(img(np.tile(a, (3, 3) + (1,) * (a.ndim - 2))).filter(ImageFilter.GaussianBlur(r)))[a.shape[0]:2 * a.shape[0], a.shape[1]:2 * a.shape[1]]

def period(line, lo, hi):
    """Takrorlanuvchi naqsh (g'isht, plitka) qadami: avtokorrelyatsiya cho'qqisi."""
    v = line - np.convolve(line, np.ones(hi) / hi, 'same')
    ac = [float((v[:-k] * v[k:]).mean()) for k in range(lo, hi)]
    return lo + int(np.argmax(ac))

def tile(a, m):
    """Chetlarini qarama-qarshi tomon bilan aralashtiradi: chok ko'rinmaydi."""
    for ax in (0, 1):
        n = a.shape[ax] - m
        t = np.linspace(0, 1, m).reshape((-1, 1, 1) if ax == 0 else (1, -1, 1))
        head, tail = np.take(a, range(m), ax), np.take(a, range(n, n + m), ax)
        a = np.concatenate([tail * (1 - t) + head * t, np.take(a, range(m, n), ax)], ax)
    return a

def normal(h, k):
    gx, gy = (np.roll(h, 1, 1) - np.roll(h, -1, 1)) * k, (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k
    n = np.stack([gx, gy, np.ones_like(h)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True) * 0.5 + 0.5

def make(name, size, gray, mean, crop=None, k=3.0, height=None, soft=0):
    a = arr(load(name))
    if crop:
        lum = a.mean(-1)
        py, px = period(lum.mean(1), *crop['y']), period(lum[crop['row'](lum) if 'row' in crop else slice(None)].mean(0), *crop['x'])
        ny, nx = a.shape[0] // py, a.shape[1] // px
        if crop.get('even'): ny -= ny % 2
        margin = 24
        ny, nx = [n if n * p + margin <= s else n - (2 if crop.get('even') and q == 0 else 1) for q, (n, p, s) in enumerate([(ny, py, a.shape[0]), (nx, px, a.shape[1])])]
        print(name, 'qadam', py, px, 'soni', ny, nx)
        a = tile(a[:ny * py + margin, :nx * px + margin], margin)
    else:
        a = tile(a, 260)
    im = img(a).resize((size, size), Image.LANCZOS)
    a = arr(im)
    low = blur(a, size / 9)
    a = a - low * 0.75 + low.mean((0, 1)) * 0.75  # katta dog'lar takrorlanib ko'zga tashlanmasin
    if soft: # yirik qora dog'lar yumshatiladi
        spot = np.minimum(0, blur(a, size / 90) - a.mean((0, 1)) + 0.02)
        a = a - spot * soft
    g = a.mean(-1, keepdims=True)
    a = g * gray + a * (1 - gray)
    a = a * (mean / a.mean((0, 1)).mean())
    img(a).save(os.path.join(OUT, name + '.webp'), quality=80, method=6)
    h = blur(height(arr(im)) if height else g[..., 0], 0.7)
    img(normal(h, k)).save(os.path.join(OUT, name + '_n.webp'), quality=84, method=6)

make('concrete', 512, 1, 0.86, k=5)
make('asphalt', 512, 1, 0.8, k=2.2, soft=0.85)
make('grass', 512, 0.35, 0.72, k=1.6)
make('paving', 512, 1, 0.84, crop=dict(y=(300, 380), x=(300, 380)), k=3)
# g'isht: qorishma sovuqroq rangda — balandlik rang to'yinganligidan olinadi
make('brick', 512, 0.45, 0.82, crop=dict(y=(115, 140), x=(300, 380), even=True, row=lambda l: slice(30, 100)), k=3,
     height=lambda a: np.clip((a[..., 0] - a[..., 2]) * 3.0, 0, 1))

# barglar: pushti fon -> shaffoflik
a = arr(load('leaves'))
key = np.clip((np.minimum(a[..., 0], a[..., 2]) - a[..., 1]) * 3.2, 0, 1)
al = 1 - key
ys, xs = np.where(al > 0.6)
y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
rgb = a.copy()
spill = np.clip(np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1], 0, 1)
rgb[..., 0] -= spill; rgb[..., 2] -= spill
rgb = np.where(al[..., None] > 0.5, rgb, np.array([0.16, 0.26, 0.09]))
out = img(np.concatenate([rgb, al[..., None]], -1)).crop((x0, y0, x1, y1)).resize((512, 512), Image.LANCZOS)
out.save(os.path.join(OUT, 'leaves.webp'), quality=82, method=6)

s = load('shops')
w, h = s.size
s.crop((0, int(h * 0.29), w, int(h * 0.965))).resize((1024, 256), Image.LANCZOS).save(os.path.join(OUT, 'shops.webp'), quality=84, method=6)
