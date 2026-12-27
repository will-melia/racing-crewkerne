#!/usr/bin/env python3
"""Trees and hedge heights from the Environment Agency's 1 m laser scan (Open Government Licence) -> public/data/canopy.json

    python tools/lidar_nature.py FOLDER [preview.png]

FOLDER holds GeoTIFFs named fz_E_N.tif (first return) and dtm_E_N.tif (bare ground), one per 1 km square; E, N = south-west corner in metres.
canopy.json: sq [[x0, z0, trees]...] (north-west corner of each square, game metres) and data = base64 of a zlib stream holding, for all squares,
heights of the greenery on a 2 m grid (500 x 500 half bytes per square, .4 m steps, only beside roads and mapped hedges), then every tree:
x then z (uint16, dm from the corner), height (uint8, .2 m), crown radius (uint8, dm)."""
import base64, glob, json, os, sys, zlib
import logging, numpy as np, tifffile
from PIL import Image, ImageDraw
from scipy import ndimage as nd

logging.getLogger("tifffile").setLevel(logging.CRITICAL)
HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'data')
load = lambda n: json.load(open(os.path.join(HERE, n + '.json')))
src, preview = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None
OX, OZ = load('meta')['origin']; PAD = 24; S = 1000 + 2 * PAD


def read(kind, e, n):
    f = os.path.join(src, f'{kind}_{e}_{n}.tif')
    if not os.path.exists(f) or os.path.getsize(f) < 100000: return None
    a = tifffile.imread(f).astype(np.float32); a[(a < -50) | (a > 900) | ~np.isfinite(a)] = np.nan; return a


chm = {}
for f in sorted(glob.glob(os.path.join(src, 'dtm_*_*.tif'))):
    p = os.path.basename(f)[4:-4].split('_')
    if len(p) != 2 or not all(q.isdigit() for q in p): continue
    e, n = map(int, p); a, b = read('fz', e, n), read('dtm', e, n)
    if a is not None and b is not None: chm[e, n] = np.clip(np.nan_to_num(a - b), 0, 45)
print(len(chm), 'squares')

blds = [np.array(b['p'], float).reshape(-1, 2) / 10 for b in load('buildings')]
roads = [(np.array(e['p'], float).reshape(-1, 2) / 10, e['w'], e['c']) for e in load('roads')['edges']]
hedges = [np.array(l['p'], float).reshape(-1, 2) / 10 for l in load('land')['lines'] if l['k'] in ('hedge', 'treerow', 'fence', 'wall')]


def raster(x0, z0, draw):
    """Mask of one padded square; draw(d, to_pixels)."""
    im = Image.new('1', (S, S)); draw(ImageDraw.Draw(im), lambda p: [tuple(q) for q in (p - [x0 - PAD, z0 - PAD])]); return np.array(im)


def near(p, x0, z0, m=40): return p[:, 0].max() > x0 - m and p[:, 0].min() < x0 + 1000 + m and p[:, 1].max() > z0 - m and p[:, 1].min() < z0 + 1000 + m


sq, grids, X, Z, H, R, shots = [], [], [], [], [], [], []
for (e, n), own in chm.items():
    x0, z0 = e - OX, OZ - n - 1000; c = np.zeros((S, S), np.float32)
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            q = chm.get((e + i * 1000, n + j * 1000))
            if q is None: continue
            u, v = PAD + i * 1000, PAD - j * 1000; a, b = max(u, 0), max(v, 0); w, h = min(u + 1000, S), min(v + 1000, S)
            if w > a and h > b: c[b:h, a:w] = q[b - v:h - v, a - u:w - u]
    B = nd.binary_dilation(raster(x0, z0, lambda d, t: [d.polygon(t(p), fill=1) for p in blds if near(p, x0, z0)]), iterations=2)
    road = raster(x0, z0, lambda d, t: [d.line(t(p), fill=1, width=max(2, round(w))) for p, w, _ in roads if near(p, x0, z0)])
    g = np.where(B, 0, c); g = nd.grey_opening(g, size=(2, 2))                       # drops wires, poles, lamp posts
    # roofs of buildings the map lacks are smooth, foliage never is
    rough = nd.uniform_filter(np.abs(nd.laplace(g)), 5); smooth_roof = nd.binary_opening((g > 2) & (rough < .55), iterations=2); g[nd.binary_dilation(smooth_roof, iterations=2)] = 0
    # --- trees
    s = nd.gaussian_filter(g, 1.1); line = nd.binary_dilation(raster(x0, z0, lambda d, t: [d.line(t(p), fill=1, width=3) for p in hedges if near(p, x0, z0)]) | road, iterations=5)
    peak = (s == nd.maximum_filter(s, 5)) & (s > np.where(line, 4.6, 3.2)); zs, xs = np.nonzero(peak); o = np.argsort(-s[zs, xs]); zs, xs = zs[o], xs[o]; taken = np.zeros((S, S), bool); keep = []
    for a, b in zip(zs, xs):
        if taken[a, b]: continue
        k = float(np.clip(.4 * s[a, b], 3, 7.5)); r = int(np.ceil(k)); a0, b0 = max(0, a - r), max(0, b - r); yy, xx = np.ogrid[a0:a + r + 1, b0:b + r + 1]; m = (yy - a) ** 2 + (xx - b) ** 2 <= k * k
        t = taken[a0:a + r + 1, b0:b + r + 1]; t |= m[:t.shape[0], :t.shape[1]]; keep.append((a, b))
    mark = np.zeros((S, S), np.int32)
    for i, (a, b) in enumerate(keep): mark[a, b] = i + 2
    mark[s < 1.8] = 1; lab = nd.watershed_ift((np.clip(45 - s, 0, 45) * 5).astype(np.uint8), mark); area = np.bincount(lab.ravel(), minlength=len(keep) + 2); cnt = 0
    for i, (a, b) in enumerate(keep):
        x, z, h = b - PAD + .5, a - PAD + .5, float(g[max(0, a - 1):a + 2, max(0, b - 1):b + 2].max())
        if not (0 <= x < 1000 and 0 <= z < 1000): continue
        r = (area[i + 2] / np.pi) ** .5
        if r < .9: continue
        X.append(round(x * 10)); Z.append(round(z * 10)); H.append(min(255, round(h * 5))); R.append(min(255, round(min(r, .55 * h) * 10))); cnt += 1
    # --- hedge heights beside roads and along mapped hedges
    want = nd.binary_dilation(raster(x0, z0, lambda d, t: [d.line(t(p), fill=1, width=round(w + 12)) for p, w, _ in roads if near(p, x0, z0)] + [d.line(t(p), fill=1, width=7) for p in hedges if near(p, x0, z0)]), iterations=1)
    v = np.where(want & ~road, np.where(B, 0, np.where(smooth_roof, 0, c)), 0)[PAD:-PAD, PAD:-PAD]; v = v.reshape(500, 2, 500, 2).max(axis=(1, 3)); q = np.clip(np.round(v / .4), 0, 15).astype(np.uint8); q[v < .5] = 0
    grids.append((q[:, ::2] | q[:, 1::2] << 4).tobytes()); sq.append([x0, z0, cnt]); print(e, n, 'game', x0, z0, 'trees', cnt, 'hedge cells', int((q > 0).sum()))
    if preview: shots.append((x0, z0, g[PAD:-PAD, PAD:-PAD], [(X[k] / 10, Z[k] / 10, R[k] / 10) for k in range(len(X) - cnt, len(X))], road[PAD:-PAD, PAD:-PAD], B[PAD:-PAD, PAD:-PAD]))

raw = b''.join(grids) + np.array(X, '<u2').tobytes() + np.array(Z, '<u2').tobytes() + np.array(H, np.uint8).tobytes() + np.array(R, np.uint8).tobytes()
out = os.path.join(HERE, 'canopy.json'); json.dump({'src': 'Environment Agency LIDAR Composite 1 m, OGL v3', 'cell': 2, 'step': .4, 'sq': sq, 'data': base64.b64encode(zlib.compress(raw, 9)).decode()}, open(out, 'w'), separators=(',', ':'))
print(len(X), 'trees,', os.path.getsize(out) // 1024, 'KB')
if preview:
    import math
    ims = []
    for x0, z0, g, t, road, B in shots:
        a = np.zeros((1000, 1000, 3), np.uint8); a[..., 1] = np.clip(g * 10, 0, 255); a[..., 0] = np.where(road, 150, 0); a[..., 2] = np.where(B, 160, 0); im = Image.fromarray(a).resize((2000, 2000), 0); d = ImageDraw.Draw(im)
        for x, z, r in t: d.ellipse([(x - r) * 2, (z - r) * 2, (x + r) * 2, (z + r) * 2], outline=(255, 255, 0))
        im.save(preview.replace('.png', f'_{x0}_{z0}.png'))
