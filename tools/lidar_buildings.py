#!/usr/bin/env python3
"""Real building heights and roof shapes from the Environment Agency's 1 m laser scan, plus buildings the map build left out.

usage: python -I tools/lidar_buildings.py LIDAR_DIR OS_ZIP [report ids...]     -> public/data/bldlidar.json

LIDAR_DIR  fz_E_N.tif (first return), optional lz_E_N.tif (last return, sees through trees), dtm_E_N.tif (bare ground), 1 km squares
OS_ZIP     opmplc_essh_st.zip (OS OpenMap Local). build_map.py drops a whole OS block when a few of its houses are in OpenStreetMap;
           here the rest of such blocks comes back as "extra" buildings.
Needs node: the outlines are cut into the same rectangles the game uses (quads() in src/world/buildings.js).

Output {drop: [ids not to draw], extra: [{p,k,st}], b: {id: [q,a0,a1,b0,b1,eaves,ridge,kind,axis, ...]}}: nine whole numbers per roof part. q = rectangle number, a/b = share of it
in % along its sides 0-1 and 0-3, eaves/ridge in decimetres above the ground, axis 0 = ridge along side 0-1, 1 = along side 0-3.
kind 0 flat, 1 gable, 2 hip, 3 lean-to (axis 0..3: the high side), 4 two gables side by side, 9 heights borrowed from the neighbours, roof unknown.
"""
import collections, io, json, logging, math, multiprocessing, os, subprocess, sys, time, zipfile
import numpy as np
import shapefile, tifffile
from shapely import STRtree, affinity
from shapely.geometry import LineString, Point, Polygon, box, shape
from shapely.ops import split, unary_union
logging.disable(logging.CRITICAL)
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); DATA = HERE + '/public/data/'
LID, ZIP, REPORT = sys.argv[1], sys.argv[2], [int(v) for v in sys.argv[3:]]
E0, N0, T0 = 344065.0, 109670.0, time.time()

# ---- the scan, stitched ------------------------------------------------------------------------------------------------
sq = {}
for f in os.listdir(LID):
    k = f[:-4].split('_')
    if f.endswith('.tif') and len(k) == 3 and os.path.getsize(f'{LID}/{f}') > 1e6:
        sq.setdefault((int(k[1]), int(k[2])), {})[k[0]] = f'{LID}/{f}'
HT = {}
for k, d in sq.items():
    if 'fz' not in d or 'dtm' not in d:
        continue
    a, g = tifffile.imread(d['fz']).astype('f4'), tifffile.imread(d['dtm']).astype('f4')
    if 'lz' in d:
        a = np.minimum(a, tifffile.imread(d['lz']).astype('f4'))
    h = a - g
    h[(h < -5) | (h > 60) | ~np.isfinite(h)] = 0
    HT[(k[0] // 1000, k[1] // 1000)] = np.maximum(h, 0)
print('squares with both surfaces:', len(HT))


def cell(e, n):
    """Height of whole-metre cells (arrays of ints); nan off the scan."""
    out = np.full(e.shape, np.nan, 'f4')
    for ke in np.unique(e // 1000):
        for kn in np.unique(n // 1000):
            a = HT.get((int(ke), int(kn)))
            if a is not None:
                m = (e // 1000 == ke) & (n // 1000 == kn)
                out[m] = a[999 - n[m] % 1000, e[m] % 1000]
    return out


def height(x, z):
    fx, fy = np.asarray(x) + E0 - .5, N0 - np.asarray(z) - .5
    ix, iy = np.floor(fx).astype(int), np.floor(fy).astype(int)
    u, v = fx - ix, fy - iy
    return (cell(ix, iy) * (1 - u) + cell(ix + 1, iy) * u) * (1 - v) + (cell(ix, iy + 1) * (1 - u) + cell(ix + 1, iy + 1) * u) * v


# ---- outlines: what the map has, and what it should have had --------------------------------------------------------------
B = json.load(open(DATA + 'buildings.json'))
poly = lambda b: Polygon(np.array(b['p'], float).reshape(-1, 2) / 10).buffer(0)
whole = [poly(b) for b in B]
tree = STRtree(whole)
drop = []                                                 # merged blocks laid over houses that are also there one by one (this hid the Crooked Swan)
for i, g in enumerate(whole):
    inn = [whole[j] for j in tree.query(g) if j != i and whole[j].area < .85 * g.area and whole[j].intersection(g).area > .5 * whole[j].area]
    if len(inn) > 1 and g.area > 120 and unary_union(inn).intersection(g).area > .2 * g.area:
        drop.append(i)
have = [Polygon() if i in set(drop) else g for i, g in enumerate(whole)]
tree = STRtree(have)
roads = json.load(open(DATA + 'roads.json'))['edges']
lines = [LineString(np.array(e['p'], float).reshape(-1, 2) / 10) for e in roads]
rtree = STRtree(lines)
named = [i for i, e in enumerate(roads) if e.get('n')]
ntree = STRtree([lines[i] for i in named])


def solid(p, depth=0):
    """Cut a block with courtyards into pieces without holes."""
    out = []
    for g in getattr(p, 'geoms', [p]):
        if g.geom_type != 'Polygon' or g.area < 14:
            continue
        if not g.interiors or depth > 6:
            out.append(Polygon(g.exterior))
            continue
        c = Polygon(max(g.interiors, key=lambda r: Polygon(r).area)).centroid
        r = np.array(g.minimum_rotated_rectangle.exterior.coords)
        d = r[1] - r[0] if np.hypot(*(r[1] - r[0])) < np.hypot(*(r[2] - r[1])) else r[2] - r[1]
        d = d / np.hypot(*d) * 500
        for q in split(g, LineString([(c.x - d[0], c.y - d[1]), (c.x + d[0], c.y + d[1])])).geoms:
            out += solid(q, depth + 1)
    return out


extra = []
z, P = zipfile.ZipFile(ZIP), 'OS OpenMap Local (ESRI Shape File) ST/data/ST_Building'
rd = shapefile.Reader(**{k: io.BytesIO(z.read(f'{P}.{k}')) for k in ('shp', 'shx', 'dbf')}, encoding='latin1')
for s in rd.iterShapes(bbox=(E0 - 8200, N0 - 8200, E0 + 8200, N0 + 8200)):
    g = affinity.affine_transform(shape(s.__geo_interface__), [1, 0, 0, -1, -E0, N0]).buffer(0)
    near = [have[i] for i in tree.query(g)]
    cover = unary_union(near).intersection(g).area if near else 0
    c0 = g.centroid
    if cover > .985 * g.area or cover < .02 * g.area and max(abs(c0.x), abs(c0.y)) > 1500:
        continue
    rest = g.difference(unary_union([p.buffer(.25, join_style='mitre') for p in near])) if near else g
    rest = rest.buffer(-1.1, join_style='mitre').buffer(1.1, join_style='mitre')
    for i in rtree.query(rest):
        w = roads[i]['w'] / 2
        if roads[i]['c'] not in ('service', 'track', 'footway', 'path') or lines[i].intersection(rest).length < 4:
            rest = rest.difference(lines[i].buffer(w + .6, cap_style='flat'))
        else:
            rest = rest.difference(lines[i].buffer(w + .3, cap_style='flat'))
    for q in solid(rest):
        q = q.simplify(.3)
        if q.geom_type != 'Polygon' or q.area < 18 or q.buffer(-1.3).is_empty:
            continue
        x0, z0, x1, z1 = q.bounds
        gx, gz = np.meshgrid(np.arange(x0 + .5, x1), np.arange(z0 + .5, z1))
        inn = np.array([q.contains(Point(a, b)) for a, b in zip(gx.ravel(), gz.ravel())])
        h = height(gx.ravel()[inn], gz.ravel()[inn]) if inn.any() else np.array([np.nan])
        if np.isfinite(h).all() and np.median(h) < 1.8:
            continue                                      # nothing stands there any more
        c = q.representative_point()
        i, d = ntree.query_nearest(c, return_distance=True)
        st = roads[named[i[0]]]['n'] if len(i) and d[0] < 110 else ''
        extra.append(dict(p=[int(round(v * 10)) for pt in list(q.exterior.coords)[:-1] for v in pt], k='garage' if q.area < 28 else 'house', st=st))
print('merged blocks dropped:', len(drop), '| buildings put back:', len(extra), 'in town', sum(abs(e['p'][0]) < 15000 and abs(e['p'][1]) < 15000 for e in extra))
ALL = B + extra

# ---- cut into the game's own rectangles ------------------------------------------------------------------------------------
js = "import {quads,tidy,area} from './src/world/buildings.js';let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{process.stdout.write(JSON.stringify(JSON.parse(s).map(p=>{const P=tidy(p.map(v=>v/10));return P.length<3?[]:quads(P).sort((a,c)=>area(c)-area(a)).map(q=>q.flat().map(v=>Math.round(v*100)/100))})))})"
r = subprocess.run(['node', '--input-type=module', '-e', js], cwd=HERE, input=json.dumps([b['p'] for b in ALL]), capture_output=True, text=True)
if r.returncode:
    sys.exit(r.stderr[-2000:])
QU = json.loads(r.stdout)


# ---- fit a roof to every rectangle -------------------------------------------------------------------------------------------
def line(f, h):
    w = np.ones(len(h))
    for _ in range(3):                                        # least squares, points far off the plane (chimneys, trees) count less each time
        n = w.sum()
        ma, mb = (w * f).sum() / n, (w * h).sum() / n
        s = (w * (f - ma) ** 2).sum()
        k = (w * (f - ma) * (h - mb)).sum() / s if s > 1e-6 else 0
        c = mb - k * ma
        res = np.abs(h - c - k * f)
        w = 1 / (1 + (res / .35) ** 2)
    return c, k, np.minimum(res, 1.6).mean()


def fit(u, v, W, D, h):
    """u, v metres along the two sides. -> (score, eaves, ridge, kind, axis)"""
    c = np.median(h)
    out = [(np.minimum(np.abs(h - c), 1.6).mean() + .06, c, c, 0, 0)]
    t0, t1 = 1 - np.abs(2 * v / D - 1), 1 - np.abs(2 * u / W - 1)
    tries = [(t0, 1, 0, D / 2, 0), (t1, 1, 1, W / 2, 0), (np.minimum(1, 2 * np.minimum(np.minimum(u, W - u), np.minimum(v, D - v)) / min(W, D)), 2, 0 if W >= D else 1, min(W, D) / 2, .05)]
    if D > 9.5:
        tries.append((1 - np.abs(4 * np.abs(v / D - .5) - 1), 4, 0, D / 4, .09))
    if W > 9.5:
        tries.append((1 - np.abs(4 * np.abs(u / W - .5) - 1), 4, 1, W / 4, .09))
    for f, kind, ax, half, pen in tries:
        a, k, s = line(f, h)
        if .18 < k / half < 2.1 and a > 1.2:
            out.append((s + pen, a, a + k, kind, ax))
    for f, ax, run in ((v / D, 2, D), (1 - v / D, 0, D), (u / W, 1, W), (1 - u / W, 3, W)):   # side 0 is v = 0, side 1 is u = W
        a, k, s = line(f, h)
        if .12 < k / run < 1.2 and a > 1.2 and run < 9:
            out.append((s + .1, a, a + k, 3, ax))
    return min(out)


def parts(u, v, W, D, h, depth=0):
    """[(u0,u1,v0,v1,fit)] in metres; splits where the roof really changes height."""
    best = fit(u, v, W, D, h)
    if depth < 4 and best[0] > .3 and len(h) > 24:
        cand = None
        for ax, L, w in ((0, W, u), (1, D, v)):
            for s in np.arange(3, L - 2.9, max(1.0, L / 16)):
                m = w < s
                if min(m.sum(), (~m).sum()) < 9:
                    continue
                a = fit(u[m], v[m], s if ax == 0 else W, s if ax else D, h[m])
                b = fit(u[~m] - (s if ax == 0 else 0), v[~m] - (s if ax else 0), W - s if ax == 0 else W, D - s if ax else D, h[~m])
                sc = (a[0] * m.sum() + b[0] * (~m).sum()) / len(m)
                if cand is None or sc < cand[0]:
                    cand = (sc, ax, s, m)
        if cand and cand[0] < best[0] * .72 and best[0] - cand[0] > .13:
            _, ax, s, m = cand
            A = parts(u[m], v[m], s if ax == 0 else W, s if ax else D, h[m], depth + 1)
            C = parts(u[~m] - (s if ax == 0 else 0), v[~m] - (s if ax else 0), W - s if ax == 0 else W, D - s if ax else D, h[~m], depth + 1)
            return A + [(p[0] + s, p[1] + s, p[2], p[3], p[4]) if ax == 0 else (p[0], p[1], p[2] + s, p[3] + s, p[4]) for p in C]
    return [(0, W, 0, D, best)]


def sample(q, dx, dz, m=.7):
    q = np.array(q).reshape(4, 2)
    W, D = (np.hypot(*(q[1] - q[0])) + np.hypot(*(q[2] - q[3]))) / 2, (np.hypot(*(q[2] - q[1])) + np.hypot(*(q[3] - q[0]))) / 2
    mu, mv = min(m, W * .2), min(m, D * .2)
    nu, nv = max(3, int((W - 2 * mu) / .8) + 1), max(3, int((D - 2 * mv) / .8) + 1)
    u, v = (a.ravel() for a in np.meshgrid(np.linspace(mu, W - mu, nu), np.linspace(mv, D - mv, nv)))
    a, b = (u / W)[:, None], (v / D)[:, None]
    p = (q[0] * (1 - a) + q[1] * a) * (1 - b) + (q[3] * (1 - a) + q[2] * a) * b
    return u, v, W, D, height(p[:, 0] + dx, p[:, 1] + dz)


SH = [(a, b) for a in (-1.5, -.75, 0, .75, 1.5) for b in (-1.5, -.75, 0, .75, 1.5)]


def work(i):
    """Roof parts of one building: list, None (scan there but no sensible roof), or 0 (no scan)."""
    b, Q = ALL[i], QU[i]
    if not Q or not np.isfinite(height(np.array([Q[0][0]]), np.array([Q[0][1]])))[0]:
        return 0
    S = [sample(q, 0, 0) for q in Q]
    if not all(np.isfinite(s[4]).all() for s in S):
        return 0
    if len(Q) < 12:                                           # the outline can sit a metre off the scan: slide to where the roof is
        def score(d):
            t = np.concatenate([np.minimum(sample(q, *d, .3)[4], 5) for q in Q[:3]])
            return np.percentile(t, 12) + t.mean() - .2 * math.hypot(*d)
        d = max(SH, key=score)
        S = [sample(q, *d) for q in Q]
    row = []
    for qi, (u, v, W, D, h) in enumerate(S):
        if W * D >= 5:
            for u0, u1, v0, v1, (s, e, r_, kind, ax) in parts(u, v, W, D, h):
                row.append([qi, round(100 * u0 / W), round(100 * u1 / W), round(100 * v0 / D), round(100 * v1 / D), float(e), float(r_), kind, ax, float(s), float((u1 - u0) * (v1 - v0))])
    if not row:
        return 0
    big = max(p[10] for p in row)
    top = min(row, key=lambda p: p[9] + (3 if p[10] < .3 * big else 0) + (2 if p[5] < 1.7 else 0))      # the clearest big part speaks for the building
    for p in row:                                             # messy bits (trees over them, yards inside the outline) follow it
        if p is not top and (p[9] > .9 or p[5] < 1.2 or p[6] > top[6] + 5):
            p[5:9] = [min(top[5], 2.6) if p[10] < .4 * top[10] else top[5], min(top[5], 2.6) + 1.2 if p[10] < .4 * top[10] else top[6], 9, 0]
    lim = 16 if b['k'] in ('church', 'civic', 'school', 'shed', 'barn') else 13.5
    return None if top[5] < 1.7 or top[9] > .85 or top[5] > lim or top[6] > lim + 6 or top[10] < .15 * sum(p[10] for p in row) else row


print(f'{time.time() - T0:.0f} s: fitting', len(ALL), flush=True)
with multiprocessing.get_context('fork').Pool(4) as pool:
    good = {i: r for i, r in enumerate(pool.imap(work, range(len(ALL)), 40)) if r != 0 and i not in drop}
bad = [i for i, r in good.items() if r is None]
cen = [((b['p'][0] + b['p'][len(b['p']) // 4 * 2]) / 20, (b['p'][1] + b['p'][len(b['p']) // 4 * 2 + 1]) / 20) for b in ALL]
ctree = STRtree([Point(c) for c in cen])
out = {}
for i, row in good.items():
    if row:
        out[i] = [v for p in row for v in (*p[:5], round(max(1.7, p[5]) * 10), round(p[6] * 10), p[7], p[8])]
    else:                                                     # under trees, demolished or rebuilt since: ask the neighbours
        n = [max(good[j], key=lambda p: p[10]) for j in ctree.query(Point(cen[i]).buffer(70)) if good.get(j) and ALL[j]['st'] == ALL[i]['st'] and (ALL[j]['k'] == 'garage') == (ALL[i]['k'] == 'garage') and math.dist(cen[i], cen[j]) < 70]
        if len(n) > 1:
            out[i] = [v for q in range(len(QU[i])) for v in (q, 0, 100, 0, 100, round(10 * float(np.median([p[5] for p in n]))), round(10 * float(np.median([p[6] for p in n]))), 9, 0)]
json.dump(dict(drop=drop, extra=extra, b=out), open(DATA + 'bldlidar.json', 'w'), separators=(',', ':'), ensure_ascii=False)
print(f'{time.time() - T0:.0f} s')
K = collections.Counter(v[k + 7] for v in out.values() for k in range(0, len(v), 9))
print('measured', sum(1 for g in good.values() if g), 'of', len(ALL), '| from neighbours', len(bad), '| roofs', dict(K), '|', os.path.getsize(DATA + 'bldlidar.json') // 1024, 'KB')
for i in REPORT:
    print(i, ALL[i]['st'], 'outline', [v / 10 for v in ALL[i]['p']])
    for q in QU[i]:
        print('    rect', q)
    v = out.get(i, [])
    for k in range(0, len(v), 9):
        print('    part', v[k:k + 9])
