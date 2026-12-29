#!/usr/bin/env python3
"""Every hedge, garden fence and garden wall the Environment Agency's laser scans can see -> public/data/hedges.json   (needs numpy scipy scikit-image shapely tifffile)

usage: python -I tools/scan_hedges.py FINE_DIR WIDE_DIR [--part town|TILE] [--png OUT.png x,z,width]

FINE_DIR   the 25 cm surface of 2008 that scan_outlines.py uses (the town)
WIDE_DIR   1 m GeoTIFFs of the whole map, any folder depth, one folder per kind: fz (first return surface), dtm (bare ground)
Run after scan_outlines.py: houses are cut out with their measured shapes.

Lines are the middle of anything long, thin and .5-6 m high that is no building and stands on no road. Output {n, data}: base64 of a zlib stream with, for all n lines,
kind (uint8: 0 hedge, 1 garden fence, 2 wall, 3 field gate), points (uint8), first x z (int32, dm), then all steps x z (int16, dm), then heights and widths of all points (uint8, dm).
"""
import base64, glob, json, logging, math, os, sys, time, zlib
import numpy as np, tifffile
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from skimage.morphology import skeletonize, disk
from shapely import STRtree, points
from shapely.geometry import LineString, Point, Polygon
logging.disable(logging.CRITICAL)
DATA = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + '/public/data/'
FINE, WIDE = sys.argv[1:3]; opt = lambda k, n=1: sys.argv[sys.argv.index(k) + 1:][:n] if k in sys.argv else None
OE, ON, T0 = 344065.0, 109670.0, time.time(); load = lambda n: json.load(open(DATA + n + '.json')); say = lambda *a: print(f'{time.time() - T0:.0f} s:', *a, flush=True)
HALF = load('meta')['half']

# ---- what is in the way: houses and roads ------------------------------------------------------------------------------
B, L, S = load('buildings'), load('bldlidar'), load('scan25'); gone = set(L['drop']) | set(S['drop'])
arr = lambda p: np.array(p, float).reshape(-1, 2) / 10
HOUSES = [arr(S['p'].get(str(i), b['p'])) for i, b in enumerate(B + L['extra']) if i not in gone] + [arr(e['p']) for e in S['extra']]
for i, b in enumerate(B):                                             # the old outline too where nothing was measured
    if i not in gone and str(i) in S['b'] and str(i) not in S['p']: HOUSES.append(arr(b['p']))
ROADS = [(arr(e['p']), e['w'], e['c'], e.get('n', '')) for e in load('roads')['edges']]
KERB = STRtree([LineString(p).buffer(w / 2 + 1.9) for p, w, c, _ in ROADS if c in ('residential', 'primary', 'secondary', 'tertiary', 'trunk', 'unclassified') and len(p) > 1])
WOODS = [arr(a['p']) for a in load('land')['areas'] if a['k'] in ('wood', 'scrub')]
WALLS = [LineString(arr(l['p'])) for l in load('land')['lines'] if l['k'] == 'wall' and len(l['p']) > 3]


def tifs(folder):
    for f in glob.glob(folder + '/**/*.tif', recursive=True):
        with tifffile.TiffFile(f) as t:
            p = t.pages[0]
            if 33922 in p.tags: o = p.tags[33922].value; yield f, o[3], o[4], p.tags[33550].value[0], p.shape
            else: e, n = map(int, os.path.basename(f)[:-4].split('_')[1:]); yield f, e, n + p.shape[0], 1., p.shape      # kind_E_N.tif, south-west corner
IDX = {}
def mosaic(folder, X0, Y0, X1, Y1, R):
    G = np.full((round((Y1 - Y0) / R), round((X1 - X0) / R)), np.nan, 'f4')
    if folder not in IDX: IDX[folder] = list(tifs(folder))
    for f, e, n, r_, sh in IDX[folder]:
        if abs(r_ - R) > 1e-6: continue
        c, r = round((e - X0) / R), round((Y1 - n) / R); r0, r1, c0, c1 = max(0, r), min(G.shape[0], r + sh[0]), max(0, c), min(G.shape[1], c + sh[1])
        if r1 <= r0 or c1 <= c0: continue
        a = tifffile.imread(f).astype('f4')[r0 - r:r1 - r, c0 - c:c1 - c]; m = (a > -50) & (a < 900); G[r0:r1, c0:c1][m] = a[m]
    return G


def trace(sk):
    """Skeleton picture -> chains of pixels between ends and forks."""
    P = np.pad(sk, 1).astype(bool); nb = [(-1, 0), (0, 1), (1, 0), (0, -1), (-1, -1), (-1, 1), (1, 1), (1, -1)]
    def around(p):
        o = [(p[0] + a, p[1] + b) for a, b in nb[:4] if P[p[0] + a, p[1] + b]]          # a diagonal step only where no straight pair already links the two
        for a, b in nb[4:]:
            if P[p[0] + a, p[1] + b] and not P[p[0] + a, p[1]] and not P[p[0], p[1] + b]: o.append((p[0] + a, p[1] + b))
        return o
    pts = list(zip(*map(np.ndarray.tolist, np.nonzero(P)))); N = {p: around(p) for p in pts}; knots = [p for p in pts if len(N[p]) != 2]; done, out = set(), []
    def walk(a, b):
        c = [a, b]; done.add((a, b))
        while len(N[c[-1]]) == 2 and c[-1] != a: n = N[c[-1]]; q = n[0] if n[0] != c[-2] else n[1]; c.append(q)
        done.add((c[-1], c[-2])); return c
    for k in knots:
        for q in N[k]:
            if (k, q) not in done: out.append(walk(k, q))
    seen = {p for c in out for p in c}
    for p in pts:                                                       # closed rings
        if p not in seen and len(N[p]) == 2: c = walk(p, N[p][0]); seen.update(c); out.append(c)
    return [np.array(c) - 1 for c in out]


def join(lines, reach):
    """Straightest pairs first: ends that meet at a fork or face each other over a short gap become one line."""
    ends = [(i, s) for i in range(len(lines)) for s in (0, 1)]; pos = np.array([lines[i][0 if s == 0 else -1][:2] for i, s in ends])
    def way(i, s):
        l = lines[i]; l = l if s == 0 else l[::-1]; k = min(len(l) - 1, max(1, int(np.searchsorted(np.cumsum(np.hypot(*np.diff(l[:, :2], axis=0).T)), 3.)))); d = l[0, :2] - l[k, :2]; return d / (np.hypot(*d) or 1)
    W = [way(*e) for e in ends]
    from scipy.spatial import cKDTree
    cand = []
    for a, b in cKDTree(pos).query_pairs(reach):
        if ends[a][0] == ends[b][0]: continue
        g = pos[b] - pos[a]; d = np.hypot(*g); c = -W[a] @ W[b]
        if d > .8: c = min(c, W[a] @ g / d, -W[b] @ g / d)
        if c > (.72 if d < .8 else .86): cand.append((1 - c + d * .03, a, b))
    used, link = set(), {}
    for _, a, b in sorted(cand):
        if a in used or b in used: continue
        used |= {a, b}; link[ends[a]] = ends[b]; link[ends[b]] = ends[a]
    out, seen = [], set()
    for rnd in (0, 1):
        for i in range(len(lines)):
            if i in seen or rnd == 0 and (i, 0) in link and (i, 1) in link: continue
            s = 0 if (i, 0) not in link else 1; c = []; cur = (i, s)      # start at the free end
            while cur and cur[0] not in seen: seen.add(cur[0]); l = lines[cur[0]]; c.append(l if cur[1] == 0 else l[::-1]); cur = link.get((cur[0], 1 - cur[1]))
            out.append(np.vstack(c))
    return out


def find(h, R, x0, z0, lo, minlen, fine):
    """h: height above ground, cell R, its top left corner at x0, z0. Lines as arrays of x, z, height, width."""
    im = Image.new('L', h.shape[::-1]); d = ImageDraw.Draw(im); T = lambda p: [((x - x0) / R - .5, (z - z0) / R - .5) for x, z in p]; X1, Z1 = x0 + h.shape[1] * R, z0 + h.shape[0] * R
    near = lambda p, m=4: p[:, 0].max() > x0 - m and p[:, 0].min() < X1 + m and p[:, 1].max() > z0 - m and p[:, 1].min() < Z1 + m
    for p in HOUSES:
        if len(p) > 2 and near(p): d.polygon(T(p), fill=1)
    house = nd.binary_dilation(np.array(im) > 0, disk(2 if fine else 1)); im = Image.new('L', h.shape[::-1]); d = ImageDraw.Draw(im)
    for p, w, c, n in ROADS:
        if near(p): d.line(T(p), fill=1, width=max(1, round((w - .3) / R)), joint='curve')
    road = np.array(im) > 0; del im, d
    g = np.where(house | road, 0, h); g = nd.median_filter(g, 3) if fine else g
    m = g > lo
    if fine:                                                                # sheds, cars and caravans: flat lids, wider than a wall
        mx, mn = nd.maximum_filter(g, 3), nd.minimum_filter(g, 3); lid = nd.binary_opening((g > 1.2) & (mx - mn < .3), np.ones((5, 5))); m &= ~nd.binary_dilation(lid, disk(3))
        a, b = nd.uniform_filter(h, 3), nd.uniform_filter(h * h, 3); k = np.arange(-1, 2) / 2.; gx, gy = nd.correlate1d(nd.uniform_filter1d(h, 3, 0), k, 1), nd.correlate1d(nd.uniform_filter1d(h, 3, 1), k, 0)      # roofs nobody measured: sloping but smooth
        roof = nd.binary_opening((h > 2) & (np.sqrt(np.maximum(0, b - a * a - (gx * gx + gy * gy) * 2 / 3)) < .13) & (np.hypot(gx, gy) < .6), np.ones((7, 7))); m &= ~nd.binary_dilation(roof, disk(5)); del a, b, gx, gy
        m = nd.binary_closing(m, disk(2)) & ~house & ~road
        m = nd.binary_opening(m, np.ones((2, 2)))
    if not fine:                                                            # inside woods there is nothing to trace, only their edge
        im = Image.new('L', h.shape[::-1]); d = ImageDraw.Draw(im)
        for p in WOODS:
            if len(p) > 2 and near(p): d.polygon(T(p), fill=1)
        m &= ~nd.binary_erosion(np.array(im) > 0, disk(5)) & (nd.uniform_filter((h > lo).astype('f4'), 31) < .42)
    dt = nd.distance_transform_edt(m) * R; wood = 3.1 if fine else 4.2      # wider than this is no hedge but a copse; the rim of trees inside a hedge is let through
    core = dt > wood
    if core.any(): lab, n = nd.label(core); big = nd.sum(core, lab, range(1, n + 1)) * R * R > 30; m &= ~(nd.distance_transform_edt(~np.r_[False, big][lab]) * R < wood + .6)
    lab, n = nd.label(m, np.ones((3, 3))); size = np.bincount(lab.ravel()) * R * R; size[0] = 0; m = (size > minlen * (.4 if fine else 1))[lab]
    sk = skeletonize(m); top = nd.grey_dilation(np.where(m, g, 0), footprint=disk(2 if fine else 1)); ch = trace(sk); say('   chains', len(ch))
    def dress(ch):
        o = []
        for c in ch:
            a = np.empty((len(c), 4)); a[:, 0] = (c[:, 1] + .5) * R + x0; a[:, 1] = (c[:, 0] + .5) * R + z0; a[:, 2] = top[c[:, 0], c[:, 1]]; a[:, 3] = dt[c[:, 0], c[:, 1]] * 2; o.append(a)
        return o
    leng = lambda a: float(np.hypot(*np.diff(a[:, :2], axis=0).T).sum())
    # whiskers: short, one end loose
    from collections import Counter
    for _ in range(2):
        cnt = Counter(tuple(c[k]) for c in ch for k in (0, -1)); keep = []
        for c in ch:
            free = (cnt[tuple(c[0])] == 1) + (cnt[tuple(c[-1])] == 1); w = dt[c[:, 0], c[:, 1]].max() * 2
            if free == 1 and len(c) * R < max(1.6 if fine else 3, w * .9 + .5): continue
            keep.append(c)
        ch = keep
    ls = [a for a in dress(ch) if len(a) > 1]; ls = join(ls, 2.2 if fine else 5.5) if ls else []; out = []
    for a in ls:
        s = np.r_[0, np.cumsum(np.hypot(*np.diff(a[:, :2], axis=0).T))]
        if s[-1] < minlen or s[-1] < 2.2 * np.median(a[:, 3]): continue
        if fine:                                                            # parked cars along a kerb: beads on a string
            q = KERB.query(points(a[:, 0], a[:, 1]), predicate='intersects')[0]
            if len(set(q)) > .6 * len(a) and (s[-1] < 7 or (np.minimum(np.diff(s), 1.5).clip(.5) - .5).sum() > .1 * s[-1]): continue
        st = .5 if fine else 1.; t = np.linspace(0, s[-1], max(3, int(s[-1] / st) + 1)); b = np.stack([np.interp(t, s, a[:, i]) for i in range(4)], 1); k = min(len(b) // 2 * 2 - 1, 5 if fine else 7)
        e0, e1 = b[0, :2].copy(), b[-1, :2].copy()
        for i in range(2): b[:, i] = nd.uniform_filter1d(b[:, i], 3 if fine else 5, mode='nearest')
        b[0, :2], b[-1, :2] = e0, e1; b[:, 2] = nd.uniform_filter1d(nd.percentile_filter(b[:, 2], 40, 9), k); b[:, 3] = nd.uniform_filter1d(nd.percentile_filter(b[:, 3], 40, 9), k); out.append(b)
    return out


HT = STRtree([Polygon(p).buffer(0) for p in HOUSES if len(p) > 2])
def clear(k, b, m, minlen):
    """Cuts away what hugs a house (eaves the outline missed) and drops small wriggly bits (shrubs)."""
    pt = points(b[:, 0], b[:, 1]); i, g = HT.query(pt, predicate='dwithin', distance=m); near = np.zeros(len(b), bool); near[i] = True; i, g = HT.query(pt, predicate='dwithin', distance=m + .6); hug = np.zeros(len(b), bool); hug[i] = True
    if hug.mean() > .55: return []
    lab, n = nd.label(~near); out = []
    for i in range(1, n + 1):
        q = b[lab == i]
        if len(q) < 3: continue
        l = float(np.hypot(*np.diff(q[:, :2], axis=0).T).sum()); c = math.hypot(*(q[-1, :2] - q[0, :2]))
        if l >= minlen and not (l < 9 and c < .8 * l) and not (l < 14 and c < .45 * l): out.append((k, q))
    return out


def thin(b, tol):
    """Fewer points: Douglas-Peucker, and never more than 12 m apart so heights carry."""
    keep = [0, len(b) - 1]; st = [(0, len(b) - 1)]
    while st:
        i, j = st.pop()
        if j - i < 2: continue
        p, q = b[i, :2], b[j, :2]; d = q - p; l = np.hypot(*d) or 1; e = np.abs(d[0] * (b[i:j + 1, 1] - p[1]) - d[1] * (b[i:j + 1, 0] - p[0])) / l; k = int(e.argmax()) + i
        dh = np.abs(b[i:j + 1, 2] - np.linspace(b[i, 2], b[j, 2], j - i + 1)); k2 = int(dh.argmax()) + i
        if e.max() > tol: pass
        elif dh.max() > .55: k = k2
        elif l > 14: k = (i + j) // 2
        else: continue
        k = min(max(k, i + 1), j - 1); keep.append(k); st += [(i, k), (k, j)]
    return b[sorted(set(keep))]


def pack(lines, out):
    k = np.array([l[0] for l in lines], 'u1'); n = np.array([len(l[1]) for l in lines], 'u1'); Q = [np.round(l[1][:, :2] * 10).astype('i4') for l in lines]; first = np.array([q[0] for q in Q], '<i4'); step = np.vstack([np.diff(q, axis=0) for q in Q]).astype('<i2')
    H, W = (np.clip(np.round(np.concatenate([l[1][:, i] for l in lines]) * 10), 1, 255).astype('u1') for i in (2, 3)); raw = k.tobytes() + n.tobytes() + first.tobytes() + step[:, 0].tobytes() + step[:, 1].tobytes() + H.tobytes() + W.tobytes()
    json.dump({'src': 'Environment Agency LIDAR, OGL v3', 'n': len(lines), 'pts': len(H), 'data': base64.b64encode(zlib.compress(raw, 9)).decode()}, open(out, 'w'), separators=(',', ':')); say(len(lines), 'lines', len(H), 'points', os.path.getsize(out) // 1024, 'KB')


def gates(ls):
    """A gap of 2.5-6.5 m between the ends of two proper hedges, away from houses and roads, has a field gate in it."""
    from scipy.spatial import cKDTree
    L = [b for k, b in ls if k == 0]; ok = [np.hypot(*np.diff(b[:, :2], axis=0).T).sum() > 18 for b in L]; E = [(i, s) for i in range(len(L)) if ok[i] for s in (0, 1)]; P = np.array([L[i][0 if s == 0 else -1, :2] for i, s in E]); D = np.array([(L[i][0, :2] - L[i][1, :2]) if s == 0 else (L[i][-1, :2] - L[i][-2, :2]) for i, s in E]); D /= np.hypot(*D.T)[:, None] + 1e-9
    way = STRtree([LineString(p) for p, *_ in ROADS if len(p) > 1]); every = STRtree([LineString(b[:, :2]) for _, b in ls]); used, out = set(), []
    for d, a, b in sorted((float(np.hypot(*(P[a] - P[b]))), a, b) for a, b in cKDTree(P).query_pairs(6.5)):
        if d < 2.5 or a in used or b in used: continue
        g = (P[b] - P[a]) / d; l = LineString([P[a] + g * .4, P[b] - g * .4])
        if D[a] @ g < .5 or D[b] @ g > -.5 or len(way.query(l, predicate='dwithin', distance=2)) or len(HT.query(l, predicate='dwithin', distance=22)) or len(every.query(l, predicate='intersects')): continue
        used |= {a, b}; out.append((3, np.array([[*P[a], 1.2, .3], [*P[b], 1.2, .3]])))
    say('field gates', len(out)); return out


km = lambda ls: round(sum(float(np.hypot(*np.diff(b[:, :2], axis=0).T).sum()) for _, b in ls) / 1000, 1)
def town():
    X0, X1, Y0, Y1 = 343000, 346000, 108500, 111000; H = mosaic(FINE, X0, Y0, X1, Y1, .25); G = mosaic(WIDE + '/dtm', X0, Y0, X1, Y1, 1.); F = mosaic(WIDE + '/fz', X0, Y0, X1, Y1, 1.) - G
    d = H[2::4, 2::4] - G; off = float(np.nanmedian(d[np.abs(F) < .12])); seen = np.isfinite(H[2::4, 2::4]); H = H - nd.zoom(np.nan_to_num(G, nan=100), 4, order=1, grid_mode=True, mode='nearest') - off; H[~np.isfinite(H) | (H > 45) | (H < 0)] = 0; say('town read, offset', round(off, 2))
    x0, z0 = X0 - OE, ON - Y1; ls = find(H, .25, x0, z0, .5, 3., True); F = nd.maximum_filter(np.nan_to_num(F), 3); out = []
    old = [Point(q) for q in np.array([p.mean(0) for p in HOUSES])]
    for b in ls:
        r, c = np.clip((b[:, 1] - z0).astype(int), 0, F.shape[0] - 1), np.clip((b[:, 0] - x0).astype(int), 0, F.shape[1] - 1); now = F[r, c]; h, w = np.median(b[:, 2]), np.median(b[:, 3])
        if np.median(now) < (.3 if h < 1.3 else .55 if w > .8 else .25): continue           # gone by the later survey
        if h > 7: continue
        flat = np.abs(b[:, 2] - nd.uniform_filter1d(b[:, 2], 9)).mean(); k = (2 if w < 1.15 and h < 2.6 and math.hypot(b[:, 0].mean() - 30, b[:, 1].mean() - 20) < 330 else 1 if w < .8 and h < 2.3 and flat < .16 else 0); b = b.copy(); b[:, 2] = np.clip(b[:, 2], .5, 6); out.append((k, b))
    say('town', len(ls), '->', len(out), km(out), 'km', 'thin', km([l for l in out if l[0]]), 'km'); return out, seen, (x0, z0)
def tile(e, n, seen=None):
    m = 24; X0, Y0, X1, Y1 = e - m, n - m, e + 5000 + m, n + 5000 + m; X0, X1 = max(X0, int(OE - HALF) - m), min(X1, int(OE + HALF) + m); Y0, Y1 = max(Y0, int(ON - HALF) - m), min(Y1, int(ON + HALF) + m)
    G, F = mosaic(WIDE + '/dtm', X0, Y0, X1, Y1, 1.), mosaic(WIDE + '/fz', X0, Y0, X1, Y1, 1.); H = np.nan_to_num(F - G); H[(H > 45) | (H < 0)] = 0; ls = find(H, 1., X0 - OE, ON - Y1, .75, 7., False); out = []
    for b in ls:
        a, c = b[len(b) // 2, :2]
        if not (e <= a + OE < e + 5000 and n <= ON - c < n + 5000): continue
        if np.median(b[:, 2]) > 4.5 and np.hypot(*np.diff(b[:, :2], axis=0).T).sum() < 18: continue      # the crown of a tree
        b = b.copy(); b[:, 2] = np.clip(b[:, 2] + .1, .8, 6); b[:, 3] = np.clip(b[:, 3], .8, 5); out.append((0, b))
    say('tile', e, n, len(out), km(out), 'km', 'missing', round(float(np.isnan(F).mean()), 3)); return out


if __name__ == '__main__':
    part = opt('--part'); part = part and part[0]; A, seen, at = town() if part in (None, 'town') else ([], None, None); C = []
    if part != 'town':
        for e in range(335000, 355000, 5000):
            for n in range(100000, 120000, 5000):
                if part and part != f'{e}_{n}': continue
                C += tile(e, n)
    if A and C:                                                             # 25 cm lines win; 1 m lines only where they show something new
        from scipy.spatial import cKDTree
        P = np.vstack([b[:, :2] for _, b in A]); T = cKDTree(P); D = []
        for k, b in C:
            far = T.query(b[:, :2], distance_upper_bound=2.6)[0] > 2.6; r, c = (b[:, 1] - at[1]).astype(int), (b[:, 0] - at[0]).astype(int); inn = (r >= 0) & (c >= 0) & (r < seen.shape[0]) & (c < seen.shape[1]); inn[inn] = seen[r[inn], c[inn]]
            lab, m = nd.label(far)
            for i in range(1, m + 1):
                q = np.nonzero(lab == i)[0]
                if len(q) >= (8 if inn[q].mean() > .5 else 4): D.append((k, b[q]))
        say('1 m lines beside the fine ones', len(C), '->', len(D)); C = D
    if A:                                                                   # short and on its own: a parked car, a bench, a shrub
        T = STRtree([LineString(b[:, :2]) for _, b in A]); long = [np.hypot(*np.diff(b[:, :2], axis=0).T).sum() >= 6.5 for _, b in A]; A = [l for i, l in enumerate(A) if long[i] or any(j != i and long[j] for j in T.query(T.geometries[i], predicate='dwithin', distance=1.3))]
    W = STRtree(WALLS); out = []; A, C = [l for k, b in A for l in clear(k, b, .7, 3)], [l for k, b in C for l in clear(k, b, 1.3, 6)]
    for k, b in A + C:
        p = [Point(q) for q in b[::max(1, len(b) // 6), :2]]
        if sum(any(WALLS[i].distance(q) < 1.6 for i in W.query(q.buffer(1.6))) for q in p) > .6 * len(p): continue
        b = thin(b, .22 if k or b[:, 3].mean() < 1.4 else .4)
        for i in range(0, len(b) - 1, 250): out.append((k, b[i:i + 251]))
    out += gates(out); say('all', km(out), 'km')
    pic = opt('--png', 2)
    if pic:
        x, z, w = map(float, pic[1].split(',')); im = Image.new('RGB', (1000, 1000)); d = ImageDraw.Draw(im); T = lambda p: [((a - x + w / 2) * 1000 / w, (c - z + w / 2) * 1000 / w) for a, c in p]
        for p in HOUSES:
            if np.abs(p.mean(0) - [x, z]).max() < w: d.polygon(T(p), fill=(90, 60, 60))
        for p, r, *_ in ROADS: d.line(T(p), fill=(70, 70, 80), width=int(r * 1000 / w))
        for k, b in out: d.line(T(b[:, :2]), fill=[(80, 255, 90), (255, 200, 40), (200, 200, 255), (255, 60, 60)][k], width=max(1, int(min(b[:, 3].mean(), 3) * 1000 / w)))
        im.save(pic[0])
    pack(out, opt('--out')[0] if opt('--out') else DATA + 'hedges.json')
