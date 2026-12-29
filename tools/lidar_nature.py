#!/usr/bin/env python3
"""Trees from the Environment Agency's 1 m laser scan (Open Government Licence) -> public/data/canopy.json

    python tools/lidar_nature.py FOLDER [preview.png]

FOLDER holds GeoTIFFs named fz_E_N.tif (first return) and dtm_E_N.tif (bare ground), one per 1 km square; E, N = south-west corner in metres.
canopy.json: sq [[x0, z0, trees]...] (north-west corner of each square, game metres) and data = base64 of a zlib stream holding every tree:
x then z (uint16, dm from the corner), height (uint8, .2 m), crown radius (uint8, dm), and after those 125 x 125 bits per square (8 m cells, rows from the
north, 1954 bytes) that say where trees were left out. Hedges are the work of scan_hedges.py, which has to run first.
Deep in the woods, more than DEEP metres from any road, trees are left out: the game fills those by itself."""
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

DEEP = 90
F = load('scan25'); blds = [np.array(b['p'], float).reshape(-1, 2) / 10 for b in load('buildings') + load('bldlidar')['extra'] + F['extra']] + [np.array(p, float).reshape(-1, 2) / 10 for p in F['p'].values()]
woods = [np.array(a['p'], float).reshape(-1, 2) / 10 for a in load('land')['areas'] if a['k'] == 'wood']
roads = [(np.array(e['p'], float).reshape(-1, 2) / 10, e['w'], e['c']) for e in load('roads')['edges']]
J = load('hedges'); q = zlib.decompress(base64.b64decode(J['data'])); n, N = J['n'], J['pts']; kind, cnt = np.frombuffer(q, 'u1', n), np.frombuffer(q, 'u1', n, n).astype(int); c0 = np.frombuffer(q, '<i4', 2 * n, 2 * n).reshape(-1, 2); dx, dz = (np.frombuffer(q, '<i2', N - n, 10 * n + k * 2 * (N - n)) for k in (0, 1)); hedges = []
at = np.r_[0, np.cumsum(cnt - 1)]
for i in range(n):
    if kind[i] == 0: hedges.append(np.stack([np.cumsum(np.r_[c0[i, k], d[at[i]:at[i + 1]]]) for k, d in enumerate((dx, dz))], 1) / 10)


def raster(x0, z0, draw):
    """Mask of one padded square; draw(d, to_pixels)."""
    im = Image.new('1', (S, S)); draw(ImageDraw.Draw(im), lambda p: [tuple(q) for q in (p - [x0 - PAD, z0 - PAD])]); return np.array(im)


sq, X, Z, H, R, shots, masks = [], [], [], [], [], [], []
box = lambda ps: np.array([[p[:, 0].min(), p[:, 1].min(), p[:, 0].max(), p[:, 1].max()] for p in ps]); BOX = {id(l): box([p[0] if isinstance(p, tuple) else p for p in l]) for l in (blds, roads, hedges, woods)}
def about(l, x0, z0, m=130): b = BOX[id(l)]; return [l[i] for i in np.nonzero((b[:, 2] > x0 - m) & (b[:, 0] < x0 + 1000 + m) & (b[:, 3] > z0 - m) & (b[:, 1] < z0 + 1000 + m))[0] if len(l[i][0] if isinstance(l[i], tuple) else l[i]) > 1]
for (e, n), own in chm.items():
    x0, z0 = e - OX, OZ - n - 1000; c = np.zeros((S, S), np.float32)
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            q = chm.get((e + i * 1000, n + j * 1000))
            if q is None: continue
            u, v = PAD + i * 1000, PAD - j * 1000; a, b = max(u, 0), max(v, 0); w, h = min(u + 1000, S), min(v + 1000, S)
            if w > a and h > b: c[b:h, a:w] = q[b - v:h - v, a - u:w - u]
    B = nd.binary_dilation(raster(x0, z0, lambda d, t: [d.polygon(t(p), fill=1) for p in about(blds, x0, z0) if len(p) > 2]), iterations=2)
    road = raster(x0, z0, lambda d, t: [d.line(t(p), fill=1, width=max(2, round(w))) for p, w, _ in about(roads, x0, z0)])
    big = Image.new('1', (1300, 1300)); d = ImageDraw.Draw(big); [d.line([tuple(q) for q in (p - [x0 - 150, z0 - 150])], fill=1, width=2) for p, w, _ in about(roads, x0, z0)]; k = 150 - PAD; far = nd.distance_transform_edt(~np.array(big))[k:k + S, k:k + S] > DEEP
    deep = far & nd.binary_erosion(raster(x0, z0, lambda d, t: [d.polygon(t(p), fill=1) for p in about(woods, x0, z0) if len(p) > 2]), iterations=14); cells = deep[PAD + 4:PAD + 1000:8, PAD + 4:PAD + 1000:8]; masks.append(np.packbits(cells.ravel(), bitorder='little').tobytes())
    g = np.where(B, 0, c); g = nd.grey_opening(g, size=(2, 2))                       # drops wires, poles, lamp posts
    # roofs of buildings the map lacks are smooth, foliage never is
    rough = nd.uniform_filter(np.abs(nd.laplace(g)), 5); smooth_roof = nd.binary_opening((g > 2) & (rough < .55), iterations=2); g[nd.binary_dilation(smooth_roof, iterations=2)] = 0
    # --- trees
    s = nd.gaussian_filter(g, 1.1); line = nd.binary_dilation(raster(x0, z0, lambda d, t: [d.line(t(p), fill=1, width=3) for p in about(hedges, x0, z0)]) | road, iterations=5)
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
        if not (0 <= x < 1000 and 0 <= z < 1000) or cells[a - PAD >> 3, b - PAD >> 3]: continue
        r = (area[i + 2] / np.pi) ** .5
        if r < .9: continue
        X.append(round(x * 10)); Z.append(round(z * 10)); H.append(min(255, round(h * 5))); R.append(min(255, round(min(r, .55 * h) * 10))); cnt += 1
    sq.append([x0, z0, cnt]); print(e, n, 'game', x0, z0, 'trees', cnt, flush=True)
    if preview: shots.append((x0, z0, g[PAD:-PAD, PAD:-PAD], [(X[k] / 10, Z[k] / 10, R[k] / 10) for k in range(len(X) - cnt, len(X))], road[PAD:-PAD, PAD:-PAD], B[PAD:-PAD, PAD:-PAD]))

raw = np.array(X, '<u2').tobytes() + np.array(Z, '<u2').tobytes() + np.array(H, np.uint8).tobytes() + np.array(R, np.uint8).tobytes() + b''.join(masks)
out = os.path.join(HERE, 'canopy.json'); json.dump({'src': 'Environment Agency LIDAR Composite 1 m, OGL v3', 'deep': DEEP, 'sq': sq, 'data': base64.b64encode(zlib.compress(raw, 9)).decode()}, open(out, 'w'), separators=(',', ':'))
print(len(X), 'trees,', os.path.getsize(out) // 1024, 'KB')
if preview:
    import math
    ims = []
    for x0, z0, g, t, road, B in shots:
        a = np.zeros((1000, 1000, 3), np.uint8); a[..., 1] = np.clip(g * 10, 0, 255); a[..., 0] = np.where(road, 150, 0); a[..., 2] = np.where(B, 160, 0); im = Image.fromarray(a).resize((2000, 2000), 0); d = ImageDraw.Draw(im)
        for x, z, r in t: d.ellipse([(x - r) * 2, (z - r) * 2, (x + r) * 2, (z + r) * 2], outline=(255, 255, 0))
        im.save(preview.replace('.png', f'_{x0}_{z0}.png'))
