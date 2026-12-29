#!/usr/bin/env python3
"""True shape of every building in Crewkerne from the Environment Agency's 25 cm laser scan of November 2008: outline, angle, eaves, ridge, steps along terraces, chimneys.

usage: python -I tools/scan_outlines.py FINE_DIR LIDAR_DIR [--only id,id..] [--overlay OUT.png x,z,width]      -> public/data/scan25.json   (needs numpy scipy shapely tifffile)

The rest of the map has only the 1 m scan. Same method, square by square (heart = the buildings to do; box = heart and a margin), then put together:
       python -I tools/scan_outlines.py - LIDAR_DIR --metre X0 Y0 X1 Y1 --heart X0 Y0 X1 Y1 --part OUT.json
       python -I tools/scan_outlines.py - - --merge OUT1.json OUT2.json ...     adds to scan25.json what the fine scan could not give; "u" lists the ids whose chimneys nobody has seen

FINE_DIR   GeoTIFFs of lidar_tiles_dsm/2008/0.25 for ST4005 ST4010 ST4505 ST4510, any folder depth (environment.data.gov.uk/survey, Open Government Licence)
LIDAR_DIR  the 1 m squares lidar_buildings.py uses: dtm_E_N.tif (bare ground) and fz_E_N.tif (2017 surface, to notice what was built or pulled down since)
Run after lidar_buildings.py: ids run through buildings.json and then bldlidar.json's "extra".

Output {p: {id: new outline in decimetres}, b: {id: [x,z,turn,W,D,eaves,ridge,kind,axis, ...]}, ch: {id: [x,z,top,along,across,turn, ...]}, extra: [{st,k,p,b,ch}], drop: [ids]}. Centimetres and hundredths of a degree; heights above bare ground
at the part's centre (at the chimney for top). kind and axis as in lidar_buildings.py, side 0 being the one W long on the +z side before turning.
"""
import collections, glob, json, logging, math, multiprocessing, os, sys, time
import numpy as np, tifffile
from scipy import ndimage as nd
from shapely import STRtree, contains_xy, distance, points
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union
logging.disable(logging.CRITICAL)
DATA = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + '/public/data/'
FINE, LID = sys.argv[1:3]; opt = lambda k, n=1: sys.argv[sys.argv.index(k) + 1:][:n] if k in sys.argv else None
E0, N0, T0 = 344065.0, 109670.0, time.time()
if '--merge' in sys.argv:
    J = json.load(open(DATA + 'scan25.json')); old = set(J.get('u', [])); J['extra'] = [e for e in J['extra'] if not e.get('u')]; [J[k].pop(str(i), None) for i in old for k in ('p', 'b')]; J['u'] = []; town = lambda p: 343004 < p[0] / 10 + E0 < 345996 and 108504 < N0 - p[1] / 10 < 110996; drop = set(J['drop'])
    P = {i: Polygon(np.array(p, float).reshape(-1, 2) / 10).buffer(0) for i, p in J['p'].items()}
    for f in sys.argv[sys.argv.index('--merge') + 1:]:
        q = json.load(open(f)); new = {i: p for i, p in q['p'].items() if i not in J['p']}
        for i, p in new.items(): J['p'][i] = p; J['b'][i] = q['b'][i]; J['u'].append(int(i))
        for e in q['extra']:
            if not town(e['p']): J['extra'].append({**{k: v for k, v in e.items() if k != 'ch'}, 'ch': [], 'u': 1})
        drop |= {i for i in q['drop'] if str(i) not in J['p']}
    J['drop'] = sorted(drop); json.dump(J, open(DATA + 'scan25.json', 'w'), separators=(',', ':'), ensure_ascii=False); print('fine', len(P), '1 m', len(J['u']), 'pieces', len(J['extra']), '|', os.path.getsize(DATA + 'scan25.json') // 1024, 'KB'); sys.exit()
METRE = opt('--metre', 4); PART = opt('--part')
X0, Y0, X1, Y1 = map(int, METRE) if METRE else (343000, 108500, 346000, 111000); R = .25      # the town; the fine scan stops at easting 343000

# ---- the two scans on one 25 cm grid ------------------------------------------------------------------------------------
H = np.full((int((Y1 - Y0) / R), int((X1 - X0) / R)), np.nan, 'f4')
for f in glob.glob(FINE + '/**/*.tif', recursive=True) if not METRE else []:
    with tifffile.TiffFile(f) as t:
        p = t.pages[0]; o = p.tags[33922].value; n = p.shape
        if abs(p.tags[33550].value[0] - R) > 1e-6: continue
    c, r = round((o[3] - X0) / R), round((Y1 - o[4]) / R); r0, r1, c0, c1 = max(0, r), min(H.shape[0], r + n[0]), max(0, c), min(H.shape[1], c + n[1])
    if r1 <= r0 or c1 <= c0: continue
    a = tifffile.imread(f).astype('f4')[r0 - r:r1 - r, c0 - c:c1 - c]; m = (a > -50) & (a < 500); H[r0:r1, c0:c1][m] = a[m]
def metre(pre):
    G = np.full((Y1 - Y0, X1 - X0), np.nan, 'f4')
    for f in glob.glob(f'{LID}/{pre}_3*_1*.tif'):
        e, n = map(int, os.path.basename(f)[:-4].split('_')[1:]); r, c = Y1 - n - 1000, e - X0
        r0, r1, c0, c1 = max(0, r), min(Y1 - Y0, r + 1000), max(0, c), min(X1 - X0, c + 1000)
        if r1 > r0 and c1 > c0: G[r0:r1, c0:c1] = tifffile.imread(f).astype('f4')[r0 - r:r1 - r, c0 - c:c1 - c]
    return G
G, F1 = metre('dtm'), metre('fz')
if METRE:                                                                  # 1 m scan: roofs are spread from their own cells only, so walls stay upright
    L1 = metre('lz'); h1 = np.nan_to_num(np.fmin(F1, L1) - G); h1[(h1 > 45) | (h1 < 0)] = 0; leafy = nd.uniform_filter(np.nan_to_num(F1 - L1).clip(0, 6), 3) > .8
    roof = (h1 > 1.8) & ~leafy; roof = nd.binary_opening(roof, np.ones((2, 2))) & roof; up = lambda a: nd.zoom(a.astype('f4'), 4, order=1, grid_mode=True, mode='nearest'); w = up(roof); H = np.where(w > .5, up(np.where(roof, h1, 0)) / np.maximum(w, .01), 0); NEW = np.repeat(np.repeat(h1, 4, 0), 4, 1); M = w > .5; off = 0.; del w, L1
if not METRE: off = H[2::4, 2::4] - G; off = float(np.nanmedian(off[np.abs(F1 - G) < .12]))            # the two surveys sit a few cm apart
if not METRE:
    G4 = nd.zoom(np.nan_to_num(G, nan=100), 4, order=1, grid_mode=True, mode='nearest'); H = H - G4 - off; NEW = np.repeat(np.repeat(np.nan_to_num(F1 - G), 4, 0), 4, 1); H[~np.isfinite(H) | (H > 45) | (H < -4)] = 0
print(f'{time.time() - T0:.0f} s: scan read, surveys differ by {off:.2f} m')
# roof = high and locally smooth (trees are rough); ridges and chimneys are closed up again
if not METRE:
    hi, ro = H > 1.7, None
    mn, mx = nd.uniform_filter(H, 3), nd.uniform_filter(H * H, 3); yy = np.arange(-1, 2)
    gx, gy = nd.correlate1d(nd.uniform_filter1d(H, 3, 0), yy / 2., 1), nd.correlate1d(nd.uniform_filter1d(H, 3, 1), yy / 2., 0)
    res = np.sqrt(np.maximum(0, mx - mn * mn - (gx * gx + gy * gy) * 2 / 3)); smooth = hi & (res < .16) & (np.hypot(gx, gy) < .55); del mn, mx, gx, gy
    M = nd.binary_closing(nd.binary_opening(smooth, np.ones((3, 3))), np.ones((5, 5))) & hi
    M &= nd.uniform_filter(smooth.astype('f4'), 9) > .45
    M |= nd.binary_dilation(M) & hi                                            # the outer cell of every roof edge
print(f'{time.time() - T0:.0f} s: roof cells {M.sum() * R * R / 1e4:.1f} ha')

col = lambda x: (np.asarray(x) + E0 - X0) / R - .5
row = lambda z: (Y1 - N0 + np.asarray(z)) / R - .5
def grid(x0, z0, x1, z1):
    c0, c1, r0, r1 = (int(max(0, math.floor(v))) for v in (col(x0), col(x1) + 2, row(z0), row(z1) + 2)); return slice(r0, r1), slice(c0, c1), *np.meshgrid((np.arange(c0, c1) + .5) * R + X0 - E0, (np.arange(r0, r1) + .5) * R - (Y1 - N0))

# ---- who owns which roof -------------------------------------------------------------------------------------------------
B, L = json.load(open(DATA + 'buildings.json')), json.load(open(DATA + 'bldlidar.json')); ALL, gone = B + L['extra'], set(L['drop'])
P = [Polygon(np.array(b['p'], float).reshape(-1, 2) / 10).buffer(0) for b in ALL]
HEART = [float(v) for v in opt('--heart', 4)] if opt('--heart') else None          # only buildings whose middle lies here (easting, northing), so squares can overlap
inn = lambda g: g.bounds and (not HEART or HEART[0] <= g.centroid.x + E0 < HEART[2] and HEART[1] <= N0 - g.centroid.y < HEART[3]) and X0 - E0 + 4 < g.bounds[0] and g.bounds[2] < X1 - E0 - 4 and N0 - Y1 + 4 < g.bounds[1] and g.bounds[3] < N0 - Y0 - 4
use = [i for i, g in enumerate(P) if i not in gone and not g.is_empty and inn(g)]; tree = STRtree([P[i] for i in use]); drop = []
for i in use:                                                             # the map has some houses twice: same rule as the game, the bigger one stays
    for k in tree.query(P[i]):
        j = use[k]
        if j != i and P[i].intersection(P[j]).area > .55 * P[i].area and (P[j].area > P[i].area * 1.02 or P[j].area >= P[i].area * .98 and j < i): drop.append(i); break
dead = set(drop); use = [i for i in use if i not in dead]; tree = STRtree([P[i] for i in use]); pos = {i: k for k, i in enumerate(use)}
def shift(i):
    """How far the outline sits from its roof: best of a small search, None if unclear."""
    g = P[i]; x0, z0, x1, z1 = g.bounds; ys, xs, X, Z = grid(x0 - 3.5, z0 - 3.5, x1 + 3.5, z1 + 3.5); m = M[ys, xs].astype('f4'); a = contains_xy(g, X, Z).astype('f4'); s = a.sum()
    if s < 100: return None
    best = max(((float((m * nd.shift(a, (dz, dx), order=0)).sum()) / s - .008 * math.hypot(dx, dz), dx, dz) for dx in range(-10, 11, 2) for dz in range(-10, 11, 2)))
    return (best[1] * R, best[2] * R, best[0]) if best[0] > .8 and best[0] - (m * a).sum() / s > .04 else (0, 0, best[0]) if best[0] > .8 else None
with multiprocessing.get_context('fork').Pool(4) as pool: sh = dict(zip(use, pool.map(shift, use, 30)))
from shapely import affinity
cen = {i: P[i].centroid for i in use}; Q = {}
for i in use:                                                              # unclear ones move with their neighbours
    s = sh[i]
    if s is None:
        n = [sh[use[k]] for k in tree.query(cen[i].buffer(45)) if sh[use[k]]]; s = (float(np.median([a[0] for a in n])), float(np.median([a[1] for a in n])), 0) if len(n) > 2 else (0, 0, 0)
    Q[i] = affinity.translate(P[i], s[0], s[1])
OWN = np.full(M.shape, -1, 'i4'); lab, n = nd.label(M); tree = STRtree([Q[i] for i in use])
for l, sl in enumerate(nd.find_objects(lab), 1):
    m = lab[sl] == l
    if m.sum() < 60: continue
    zz, xx = np.nonzero(m); x, z = (xx + sl[1].start + .5) * R + X0 - E0, (zz + sl[0].start + .5) * R - (Y1 - N0)
    near = [int(k) for k in tree.query(Polygon([(x.min() - 1, z.min() - 1), (x.max() + 1, z.min() - 1), (x.max() + 1, z.max() + 1), (x.min() - 1, z.max() + 1)]))]
    if not near: continue
    pt = points(x, z); dd = np.stack([distance(Q[use[k]], pt) for k in near]); k = dd.argmin(0); d = dd[k, np.arange(len(x))]; own = np.array([use[q] for q in near])[k]
    if len(np.unique(own[d == 0])) == 1 and len(x) * R * R < 1.6 * Q[own[d == 0][0]].area + 30: d = np.where(d < 7, 0, d)      # stands alone: all of it is this building
    own[d > 2.2] = -1; OWN[zz + sl[1 - 1].start, xx + sl[1].start] = own
print(f'{time.time() - T0:.0f} s: outlines {len(use)}, twice in the map {len(drop)}', flush=True)

# ---- fit rectangles with roofs ---------------------------------------------------------------------------------------------
def line(f, h):
    w = np.ones(len(h))
    for _ in range(4):
        n = w.sum(); ma, mb = (w * f).sum() / n, (w * h).sum() / n; s = (w * (f - ma) ** 2).sum(); k = (w * (f - ma) * (h - mb)).sum() / s if s > 1e-6 else 0; c = mb - k * ma; res = np.abs(h - c - k * f); w = 1 / (1 + (res / .2) ** 2)
    return c, k, np.minimum(res, 1).mean()
def shapes(u, v, W, D):
    t0, t1 = 1 - np.abs(2 * v / D - 1), 1 - np.abs(2 * u / W - 1)
    out = [(t0, 1, 0, D / 2, 0), (t1, 1, 1, W / 2, 0), (np.minimum(1, 2 * np.minimum(np.minimum(u, W - u), np.minimum(v, D - v)) / min(W, D)), 2, 0 if W >= D else 1, min(W, D) / 2, .02)]
    if D > 9.5: out.append((1 - np.abs(4 * np.abs(v / D - .5) - 1), 4, 0, D / 4, .04))
    if W > 9.5: out.append((1 - np.abs(4 * np.abs(u / W - .5) - 1), 4, 1, W / 4, .04))
    return out
LEAN = lambda u, v, W, D: ((v / D, 2, D), (1 - v / D, 0, D), (u / W, 1, W), (1 - u / W, 3, W))
def fit(u, v, W, D, h):
    c = np.median(h); out = [(np.minimum(np.abs(h - c), 1).mean() + .03, c, c, 0, 0, 0)]
    for f, kind, ax, half, pen in shapes(u, v, W, D):
        a, k, s = line(f, h)
        if .16 < k / half < 2.3 and a > 1: out.append((s + pen, a, a + k, kind, ax, 0))
    for f, ax, run in LEAN(u, v, W, D):
        a, k, s = line(f, h)
        if .1 < k / run < 1.3 and a > 1: out.append((s + .04, a, a + k, 3, ax, 0))
    for ax, x, L in ((0, v, D), (1, u, W)):                                  # ridge off the middle: the box will be moved to sit evenly under it
        for d in (-1.1, -.75, -.4, .4, .75, 1.1):
            if abs(d) > L * .2: continue
            a, k, s = line(1 - np.abs(2 * (x - d) / L - 1), h)
            if .16 < k / (L / 2) < 2.3 and a > 1: out.append((s + .015 + .02 * abs(d), a, a + k, 1, ax, d))
    return min(out)
def model(u, v, W, D, t):
    e, r, kind, ax = t[1:5]
    if kind == 0: return np.full(u.shape, e)
    f = [q[0] for q in LEAN(u, v, W, D) if q[1] == ax][0] if kind == 3 else [q[0] for q in shapes(u, v, max(W, 9.6) if kind == 4 else W, max(D, 9.6) if kind == 4 else D) if q[1] == kind and (kind == 2 or q[2] == ax)][0]
    return e + (r - e) * f
RNG = np.random.default_rng(5)
def tight(a, L, k=.5):
    """First and last 25 cm column that is properly full."""
    n = np.histogram(a, max(1, round(L / R)), (0, L))[0]; full = np.percentile(n, 75) * k; k = np.nonzero(n >= max(2, full))[0]; return (0, L) if not len(k) else (k[0] * R, (k[-1] + 1) * R)
def score(u, v, h, W, D):
    if W < .6 or D < .6 or len(h) < 6: return None
    if len(h) > 420: q = RNG.choice(len(h), 420, False); t = fit(u[q], v[q], W, D, h[q])
    else: t = fit(u, v, W, D, h)
    fill = min(1, len(h) * R * R / (W * D)); return t[0] * fill + (1 - fill) * .75, t
def join(A, C, ax):
    """Two lean-tos back to back are one gable."""
    if len(A) != 1 or len(C) != 1: return A + C
    p, q = A[0], C[0]; f, g = p[4], q[4]
    if f[3] != 3 or g[3] != 3 or (f[4], g[4]) != ((2, 0) if ax else (1, 3)) or abs(f[2] - g[2]) > .7: return A + C
    x0, y0, x1, y1 = min(p[0], q[0]), min(p[1], q[1]), max(p[0] + p[2], q[0] + q[2]), max(p[1] + p[3], q[1] + q[3])
    if (x1 - x0) * (y1 - y0) > 1.3 * (p[2] * p[3] + q[2] * q[3]): return A + C
    return [(x0, y0, x1 - x0, y1 - y0, ((f[0] + g[0]) / 2, (f[1] + g[1]) / 2, (f[2] + g[2]) / 2, 1, 0 if ax else 1, 0), (p[5] + q[5]) / 2, (p[6] + q[6]) / 2)]
def parts(u, v, h, x0, y0, W, D, depth=0, k=.2):
    a, b = tight(u, W, k); c, d = tight(v, D, k); m = (u >= a) & (u <= b) & (v >= c) & (v <= d); u, v, h, x0, y0, W, D = u[m] - a, v[m] - c, h[m], x0 + a, y0 + c, b - a, d - c
    if len(h) < 24 or min(W, D) < 1.1: return []
    s = score(u, v, h, W, D); A = W * D
    if depth < 7 and s[0] > .06 and max(W, D) > 3.6:
        def cost(ax, c):
            w, L = (u, W) if ax == 0 else (v, D); m = w < c
            if min(m.sum(), (~m).sum()) < 14: return 1e9
            t = 0
            for q in (m, ~m):
                uu, vv = u[q], v[q]; a, b = uu.min() - .125, uu.max() + .125; e, f = vv.min() - .125, vv.max() + .125; z = score(uu - a, vv - e, h[q], b - a, f - e); t += z[0] * (b - a) * (f - e) if z else .3 * len(uu) * R * R
            return t / A
        cand = min((cost(ax, c), ax, c) for ax, L in ((0, W), (1, D)) for c in np.arange(1.75, L - 1.7, max(.5, L / 28))) 
        if cand[0] < 1e8:
            cand = min([cand] + [(cost(cand[1], c), cand[1], c) for c in np.arange(cand[2] - .5, cand[2] + .51, .25) if 1.6 < c < (D if cand[1] else W) - 1.6])
            if (s[0] - cand[0]) * A > 1.3 and cand[0] < s[0] * (.9 if s[0] > .2 else .84):
                _, ax, c = cand; m = (v if ax else u) < c
                return join(parts(u[m], v[m], h[m], x0, y0, W if ax else c, c if ax else D, depth + 1), parts(u[~m] - (0 if ax else c), v[~m] - (c if ax else 0), h[~m], x0 + (0 if ax else c), y0 + (c if ax else 0), W if ax else W - c, D - c if ax else D, depth + 1), ax)
    if k < .5: return parts(u, v, h, x0, y0, W, D, 9, .5)
    fill = len(h) * R * R / A
    d, t = s[1][5], s[1]; x0, y0 = x0 + (d if t[4] else 0), y0 + (0 if t[4] else d)
    return [(x0, y0, W, D, t, s[0], fill)] if fill > .5 and A > 4 and min(W, D) > 1.4 else []

def heading(h, m, poly):
    """Direction the roof runs in, 0..90 degrees: every slope points across or along it."""
    gy, gx = np.gradient(nd.uniform_filter(h, 3), R); s = np.hypot(gx, gy); k = nd.binary_erosion(m, np.ones((3, 3))) & (s > .25) & (s < 1.9); q = np.array(poly.minimum_rotated_rectangle.exterior.coords); e = max(((q[1] - q[0]), (q[2] - q[1])), key=lambda v: np.hypot(*v)); base = math.degrees(math.atan2(e[1], e[0])) % 90
    if k.sum() < 60: return base, 0
    a = np.degrees(np.arctan2(gy[k], gx[k])) % 90; n = nd.gaussian_filter1d(np.histogram(a, 180, (0, 90))[0].astype(float), 2, mode='wrap'); p = (n.argmax() + .5) / 2; d = (a - p + 45) % 90 - 45; q = np.abs(d) < 6
    return (p + float(np.median(d[q]))) % 90, q.mean()

def work(i, cells=None):
    g = Q[i]; x0, z0, x1, z1 = g.bounds; ys, xs, X, Z = grid(x0 - 3, z0 - 3, x1 + 3, z1 + 3); mine = OWN[ys, xs] == i; h = H[ys, xs]
    if mine.sum() * R * R < max(5, .15 * g.area): return 'nothing there'
    now = NEW[ys, xs][mine]
    tall = h[mine] > 2.2
    if tall.sum() < 60 or (now[tall] < 1.2).mean() > .3 or np.median(np.abs(now - h[mine])[tall]) > 1: return 'gone'        # pulled down or rebuilt since 2008
    other = M[ys, xs] & ~mine; rest = contains_xy(g.buffer(-.8), X, Z) & ~mine & (NEW[ys, xs] > 2.4) & (h < 1.2)
    if rest.sum() * R * R > max(14, .22 * g.area): return 'grown'                                       # built on since
    th, sure = heading(np.where(mine, h, 0), mine, g)
    if METRE:                                                              # at 1 m map and scan are equally sure of the angle: take the middle when they agree
        q = np.array(g.exterior.coords if g.geom_type == 'Polygon' else g.convex_hull.exterior.coords); e = np.diff(q, axis=0); a = math.degrees(np.angle((np.hypot(*e.T) * np.exp(4j * np.arctan2(e[:, 1], e[:, 0]))).sum())) / 4; d = (a - th + 45) % 90 - 45
        if abs(d) < 6: th = (th + d / 2) % 90
    groups = [(mine, th)]
    if sure < .45 and mine.sum() * R * R > 90:                                                        # curved or bent: cut where the direction changes
        gy, gx = np.gradient(nd.uniform_filter(h, 5), R); a = np.degrees(np.arctan2(gy, gx)) % 90; ph = np.exp(1j * np.radians(a * 4)) * mine; k = nd.gaussian_filter(ph.real, 6) + 1j * nd.gaussian_filter(ph.imag, 6); loc = np.degrees(np.angle(k)) / 4 % 90; left = mine.copy(); gr = []
        for _ in range(5):
            if left.sum() < 120: break
            p = heading(np.where(left, h, 0), left, g)[0]; q = nd.binary_opening(left & (np.abs((loc - p + 45) % 90 - 45) < 11), np.ones((5, 5)))
            if q.sum() < 90: break
            gr.append((q, p)); left &= ~q
        if gr:
            if left.any():                                                                            # leftovers join the nearest group
                d = np.stack([nd.distance_transform_edt(~q) for q, _ in gr]).argmin(0); gr = [(q | (left & (d == k)), p) for k, (q, p) in enumerate(gr)]
            groups = gr
    out, stacks, mod = [], [], np.zeros(h.shape, 'f4'); cx, cz = g.centroid.x, g.centroid.y; full = nd.binary_dilation(mine | other, np.ones((3, 3)))
    for m, th in groups:
        t = math.radians(th); ca, sa = math.cos(t), math.sin(t); U, V = (X - cx) * ca + (Z - cz) * sa, -(X - cx) * sa + (Z - cz) * ca; u, v = U[m], V[m]; a, b = u.min() - .125, v.max() + .125
        for px, py, W, D, f, s, fill in parts(u - a, b - v, h[m], 0, 0, u.max() - a + .125, b - v.min() + .125):
            uu, vv = U - a - px, b - V - py; k = (uu > 0) & (uu < W) & (vv > 0) & (vv < D); mod[k] = np.maximum(mod[k], model(uu[k], vv[k], W, D, f))
            e, r, kind, ax = f[1:5]; q = [0, 0, 0, 0]                                                    # roofs hang over their walls: pull free edges in by 25 cm, not those against a neighbour
            for j, (du, dv) in enumerate(((W / 2, -.55), (W + .55, D / 2), (W / 2, D + .55), (-.55, D / 2))):
                w = np.linspace(-.42, .42, 9); pu, pv = du + w * W * (dv < 0 or dv > D), dv + w * D * (du < 0 or du > W); lx, lz = a + px + pu, b - py - pv; ci, ri = np.clip(np.round(col(cx + lx * ca - lz * sa)).astype(int) - xs.start, 0, h.shape[1] - 1), np.clip(np.round(row(cz + lx * sa + lz * ca)).astype(int) - ys.start, 0, h.shape[0] - 1); q[j] = 0 if full[ri, ci].mean() > .5 else .22
            if min(W - q[1] - q[3], D - q[0] - q[2]) > 1.2:
                if kind == 1: e += (r - e) * (q[0] + q[2] if ax == 0 else q[1] + q[3]) / (D if ax == 0 else W)
                px, py, W, D = px + q[3], py + q[0], W - q[1] - q[3], D - q[0] - q[2]
            lx, lz = a + px + W / 2, b - py - D / 2; out.append([cx + lx * ca - lz * sa, cz + lx * sa + lz * ca, th, W, D, e, max(e, r), kind, ax, s])
    if not out: return 'no shape'
    roofed = nd.maximum_filter(mod, 5)
    lb, n = (None, 0) if METRE else nd.label((h - mod > .42) & (h - roofed > .2) & (mod > 0) & nd.binary_erosion(mine, np.ones((3, 3))), np.ones((3, 3)))   # what sticks out of the fitted roof
    for l, sl in enumerate(nd.find_objects(lb) if n else [], 1):
        c = lb[sl] == l; k = c.sum(); hh = h[sl][c]; top = np.percentile(hh, 85); up = top - np.median(roofed[sl][c])
        if not (3 <= k <= 56 and .35 < up < 3.2): continue
        zz, xx = np.nonzero(c); x, z = X[sl][c], Z[sl][c]; mx, mz = x.mean(), z.mean(); p = min(out, key=lambda p: math.hypot(p[0] - mx, p[1] - mz) - min(p[3], p[4]) / 2); t = math.radians(p[2]); a, b = (x - mx) * math.cos(t) + (z - mz) * math.sin(t), -(x - mx) * math.sin(t) + (z - mz) * math.cos(t); la, lb_ = np.ptp(a) + .2, np.ptp(b) + .2
        if max(la, lb_) < 3.4 and min(la, lb_) < 1.6 and k * R * R > .3 * la * lb_: stacks.append([mx, mz, top, la, lb_, p[2]])
    k = mine & (mod > 0); err = np.abs(h - mod)[nd.binary_erosion(k, np.ones((3, 3)))]
    return out, stacks, float((err < (.4 if METRE else .3)).mean()) if len(err) else 0, float(np.where(k, h, 0).sum() / max(1, np.where(mine & (h > 2.2), h, 0).sum()))

only = [int(v) for v in opt('--only')[0].split(',')] if opt('--only') else None
todo = [i for i in use if ALL[i]['k'] != 'church' and (not only or i in only)]
with multiprocessing.get_context('fork').Pool(4) as pool: got = dict(zip(todo, pool.imap(work, todo, 10)))
ok = {i: r for i, r in got.items() if not isinstance(r, str) and r[2] > .4 and r[3] > .68}; print(f'{time.time() - T0:.0f} s: measured {len(ok)} of {len(todo)}; rest', collections.Counter(r if isinstance(r, str) else 'unclear' for i, r in got.items() if i not in ok))
area = np.array([sum(p[3] * p[4] for p in r[0]) for r in ok.values()]); a, b = np.array([r[2] for r in ok.values()]), np.array([r[3] for r in ok.values()])
print(f'roof within 30 cm of the scan: {100 * (a * area).sum() / area.sum():.0f}% of the area; outline overlap {100 * (b * area).sum() / area.sum():.0f}%; chimneys {sum(len(r[1]) for r in ok.values())}; roofs', collections.Counter(p[7] for r in ok.values() for p in r[0]))

# ---- pieces that stand apart become buildings of their own --------------------------------------------------------------------
def rect(p, grow=0):
    t = math.radians(p[2]); ca, sa = math.cos(t), math.sin(t); return Polygon([(p[0] + x * ca - y * sa, p[1] + x * sa + y * ca) for x, y in [(s * (p[3] / 2 + grow), q * (p[4] / 2 + grow)) for s, q in ((-1, 1), (1, 1), (1, -1), (-1, -1))]])
num = lambda P: [round(v) for p in P for v in (p[0] * 100, p[1] * 100, p[2] * 100, p[3] * 100, p[4] * 100, max(1.7, p[5]) * 100, p[6] * 100, p[7], p[8])]
stk = lambda C: [round(v * 100) for c in C for v in c]
roads = STRtree([LineString(np.array(e['p'], float).reshape(-1, 2) / 10).buffer(e['w'] / 2 + .4) for e in json.load(open(DATA + 'roads.json'))['edges'] if e['c'] not in ('footway', 'path', 'track')])
def outline(mine):
    g = unary_union([rect(p, .2) for p in mine]).buffer(-.2, join_style='mitre'); g = max(getattr(g, 'geoms', [g]), key=lambda q: q.area); return [round(v * 10) for q in list(Polygon(g.exterior).simplify(.12).exterior.coords)[:-1] for v in q]
out, chs, ways, extra = {}, {}, {}, []
for i, (ps, st, *_) in ok.items():
    big = max(p[3] * p[4] for p in ps); ps = [p for p in ps if p[3] * p[4] == big or p[3] * p[4] > 6 and min(p[3], p[4]) > 1.7 and not (p[9] > .45 and p[3] * p[4] < 14)]      # no slivers, no bushes
    u = unary_union([rect(p, .3) for p in ps]); comp = sorted(getattr(u, 'geoms', [u]), key=lambda g: -g.area)
    for k, g in enumerate(comp):
        mine = [p for p in ps if g.distance(rect(p).centroid) < .01]; c = [s for s in st if g.distance(points(s[0], s[1])) < .5]
        if not mine: continue
        if k == 0: out[i] = num(mine); chs[i] = stk(c); ways[i] = outline(mine)
        elif g.area > 11 and max(min(p[3], p[4]) for p in mine) > 2.2 and min(p[9] for p in mine) < .3 and not roads.query(g, predicate='intersects').size and max(p[6] for p in mine) < 12: extra.append(dict(st=ALL[i]['st'], k='garage' if max(p[6] for p in mine) < 4.2 and g.area < 60 else ALL[i]['k'] if ALL[i]['k'] != 'garage' else 'house', p=outline(mine), b=num(mine), ch=stk(c)))
if not only:
    json.dump(dict(p=ways, b=out, ch={k: v for k, v in chs.items() if v}, extra=extra, drop=drop), open(PART[0] if PART else DATA + 'scan25.json', 'w'), separators=(',', ':'), ensure_ascii=False); print('separate pieces', len(extra), '|', os.path.getsize(PART[0] if PART else DATA + 'scan25.json') // 1024, 'KB')
if opt('--overlay'):
    from PIL import Image, ImageDraw
    name, v = opt('--overlay', 2); x, z, w = map(float, v.split(',')); ys, xs, X, Z = grid(x - w / 2, z - w / 2, x + w / 2, z + w / 2); a = H[ys, xs]; gy, gx = np.gradient(a, R); s = np.clip((-gx * -.55 + gy * .55 + .63) / np.sqrt(gx ** 2 + gy ** 2 + 1), 0, 1); N = 1500; im = Image.fromarray((s * 255).astype('u1')).resize((N, N)).convert('RGB'); d = ImageDraw.Draw(im); T = lambda c: [((p[0] - x + w / 2) * N / w, (p[1] - z + w / 2) * N / w) for p in c]
    for i in use: d.polygon(T(P[i].exterior.coords), outline=(255, 80, 60))
    for i, r in got.items():
        for p in r[0] if not isinstance(r, str) else []: d.polygon(T(rect(p).exterior.coords), outline=(60, 255, 90) if i in ok else (255, 230, 0), width=2); d.text(T([(p[0], p[1])])[0], f'{p[5]:.1f} {p[6]:.1f} k{p[7]}', fill=(120, 220, 255))
        for c in r[1] if not isinstance(r, str) else []: q = T([(c[0], c[1])])[0]; d.ellipse([q[0] - 5, q[1] - 5, q[0] + 5, q[1] + 5], outline=(255, 0, 255), width=2)
    im.save(name)
