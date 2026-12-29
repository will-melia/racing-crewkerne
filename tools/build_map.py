#!/usr/bin/env python3
"""Turn raw OpenStreetMap / Ordnance Survey / elevation data into the game's world files.

usage: python tools/build_map.py RAW_DIR OUT_DIR

RAW_DIR holds:  osm/{roads,bld,land,bound}.json   (Overpass "out body geom")
                os_dl/opmplc_essh_st.zip           (OS OpenMap Local, ST)
                elev_dl/{x}_{y}.png                (terrarium tiles, zoom 14)

Game space is metres on the British National Grid: x = east, z = south, y = up,
origin at Crewkerne town centre. Vector files store integers: x/z in decimetres,
heights in centimetres.
"""
import collections, io, json, math, os, sys, zipfile
import numpy as np
from PIL import Image
from pyproj import Transformer
from scipy.ndimage import gaussian_filter, map_coordinates
from shapely import STRtree
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import polygonize, unary_union
import shapefile

RAW, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
E0, N0 = 344065.0, 109670.0
HALF, GRID, R = 8320, 8, 8047 + 200        # 5 miles plus a margin
T = Transformer.from_crs(4326, 27700, always_xy=True)
Tinv = Transformer.from_crs(27700, 4326, always_xy=True)


def load(n):
    return json.load(open(f'{RAW}/osm/{n}.json'))['elements']


def game(lonlat):
    a = np.asarray(lonlat, float)
    e, n = T.transform(a[:, 0], a[:, 1])
    return np.column_stack([e - E0, -(n - N0)])


def geom(e):
    return game([(p['lon'], p['lat']) for p in e['geometry']])


def dm(pts):
    return [int(round(v * 10)) for p in pts for v in p]


# ------------------------------------------------------------------ terrain
print('terrain')
Z = 14
tiles = [tuple(map(int, f[:-4].split('_'))) for f in os.listdir(f'{RAW}/elev_dl') if f.endswith('.png')]
tx0, ty0 = min(t[0] for t in tiles), min(t[1] for t in tiles)
tx1, ty1 = max(t[0] for t in tiles), max(t[1] for t in tiles)
mos = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256))
for x, y in tiles:
    a = np.asarray(Image.open(f'{RAW}/elev_dl/{x}_{y}.png').convert('RGB'), float)
    mos[(y - ty0) * 256:(y - ty0 + 1) * 256, (x - tx0) * 256:(x - tx0 + 1) * 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
mos = gaussian_filter(mos, 1.0)
NG = 2 * HALF // GRID + 1
ax = np.arange(NG) * GRID - HALF
gx, gz = np.meshgrid(ax, ax)
lon, lat = Tinv.transform(gx + E0, N0 - gz)
n2 = 2 ** Z
px = ((lon + 180) / 360 * n2 - tx0) * 256 - .5
py = ((1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n2 - ty0) * 256 - .5
H = map_coordinates(mos, [py, px], order=1, mode='nearest')
print('  height range', H.min().round(1), H.max().round(1), 'town centre', H[NG // 2, NG // 2].round(1))


def height(x, z):
    return map_coordinates(H, [(np.asarray(z) + HALF) / GRID, (np.asarray(x) + HALF) / GRID], order=1, mode='nearest')


v = np.clip(np.round((H + 50) * 50), 0, 65535).astype(np.uint16)   # 2 cm steps, -50 m base
Image.fromarray(np.dstack([v >> 8, v & 255, np.zeros_like(v)]).astype(np.uint8)).save(f'{OUT}/height.png', optimize=True)

# ------------------------------------------------------------------ parish + built-up area
bd = load('bound')[0]
segs = [[(p['lon'], p['lat']) for p in m['geometry']] for m in bd['members'] if m['type'] == 'way' and m['role'] == 'outer']
parish = max(polygonize(unary_union([LineString(s) for s in segs])), key=lambda p: p.area)
parish = Polygon(game(list(parish.exterior.coords)))

land = load('land')
resid = []
for e in land:
    if e['type'] == 'way' and e.get('tags', {}).get('landuse') in ('residential', 'retail', 'commercial', 'industrial') and len(e['geometry']) > 3:
        p = Polygon(geom(e)).buffer(0)
        if not p.is_empty:
            resid.append(p)
builtup = unary_union(resid).buffer(12)
shapely_prep = __import__('shapely').prepared.prep
bu = shapely_prep(builtup)

# ------------------------------------------------------------------ roads
print('roads')
W = dict(trunk=7.6, trunk_link=6, primary=7, secondary=6.6, tertiary=5.6, unclassified=4.2, residential=5.4,
         living_street=5, service=3.6, pedestrian=4.5, track=3, construction=5.4)
FIX = {'Chesnut Avenue': 'Chestnut Avenue', "Bird's Close": 'Birds Close'}   # source spelling slips
raw = []
for e in load('roads'):
    if e['type'] != 'way':
        continue
    t = e['tags']
    c = t['highway']
    if c == 'service' and t.get('service') == 'parking_aisle' and not t.get('name'):
        pass
    if c not in W or (c == 'pedestrian' and t.get('area') == 'yes'):
        continue
    if t.get('tunnel') == 'yes' or c == 'construction' and not t.get('name'):
        continue
    raw.append(e)
use = collections.Counter()
for e in raw:
    for i, n in enumerate(e['nodes']):
        use[n] += 2 if i in (0, len(e['nodes']) - 1) else 1
nid, nodes = {}, []


def node(osm, p):
    if osm not in nid:
        nid[osm] = len(nodes)
        nodes.append([p[0], p[1]])
    return nid[osm]


def smooth(p, it=2):
    """Chaikin corner cutting (ends fixed), then even spacing: OSM corners become drivable curves."""
    for _ in range(it):
        if len(p) < 3:
            break
        a, b = p[:-1], p[1:]
        seg = np.linalg.norm(b - a, axis=1, keepdims=True)
        k = np.minimum(.25, 7 / np.maximum(seg, .1))     # long straights keep their line
        q = np.empty((2 * len(a), 2))
        q[0::2], q[1::2] = a + (b - a) * k, b - (b - a) * k
        q[0], q[-1] = p[0], p[-1]
        p = q
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    n = max(1, int(math.ceil(d[-1] / 6)))
    s = np.linspace(0, d[-1], n + 1)
    return np.column_stack([np.interp(s, d, p[:, 0]), np.interp(s, d, p[:, 1])]), d[-1]


edges = []
for e in raw:
    t, g = e['tags'], geom(e)
    c = t['highway']
    cuts = [0] + [i for i in range(1, len(g) - 1) if use[e['nodes'][i]] > 1] + [len(g) - 1]
    for a, b in zip(cuts, cuts[1:]):
        p = g[a:b + 1]
        if np.hypot(p[:, 0], p[:, 1]).min() > R:
            continue
        p, L = smooth(p)
        if L < .5:
            continue
        mid = p[len(p) // 2]
        town = bu.contains(Point(mid))
        w = W[c]
        s = t.get('surface', '')
        if t.get('lanes') == '1':
            w = min(w, 3.6)
        elif t.get('lanes') == '3':
            w = 10
        if c == 'unclassified' and town:
            w = 5
        try:
            w = max(2.4, float(t['width']))
        except (KeyError, ValueError):
            pass
        if t.get('oneway') == 'yes' and c in ('primary', 'secondary', 'residential'):
            w = min(w, 5)
        if s in ('gravel', 'fine_gravel', 'compacted', 'unpaved', 'pebblestone'):
            surf = 'gravel'
        elif s in ('dirt', 'ground', 'earth', 'mud'):
            surf = 'dirt'
        elif s == 'grass':
            surf = 'grass'
        elif c == 'track' and s not in ('asphalt', 'concrete', 'paved'):
            surf = {'grade1': 'asphalt', 'grade2': 'gravel', 'grade5': 'grass'}.get(t.get('tracktype'), 'dirt')
        elif t.get('motor_vehicle') == 'no' and c != 'pedestrian':
            surf = 'dirt'                                 # green lanes, e.g. the top of Curriott Hill
        elif s in ('paving_stones', 'sett', 'cobblestone') or c == 'pedestrian':
            surf = 'paving'
        else:
            surf = 'asphalt'
        edges.append(dict(n=FIX.get(t.get('name', ''), t.get('name', '')), r=t.get('ref', ''), c=c, s=surf, w=w, L=L, p=p, a=node(e['nodes'][a], g[a]), b=node(e['nodes'][b], g[b]),
                          ow=1 if t.get('oneway') == 'yes' or t.get('junction') == 'roundabout' else -1 if t.get('oneway') == '-1' else 0,
                          br=int('bridge' in t), t=int(town), sp=int(t['maxspeed'].split()[0]) if t.get('maxspeed', '').endswith('mph') else 0,
                          par=int(parish.contains(Point(mid))), ac=int(t.get('access') in ('private', 'no'))))
print('  edges', len(edges), 'nodes', len(nodes), 'km', round(sum(e['L'] for e in edges) / 1000, 1))

# road heights: follow the ground, smoothed along the road; junction heights are shared
nodes = np.array(nodes)
ny = height(nodes[:, 0], nodes[:, 1])
for e in edges:
    e['y'] = height(e['p'][:, 0], e['p'][:, 1])
for _ in range(14):
    acc, cnt = np.zeros(len(nodes)), np.zeros(len(nodes))
    for e in edges:
        y = e['y']
        y[0], y[-1] = ny[e['a']], ny[e['b']]
        if e['br'] and len(y) > 2:
            y[:] = np.linspace(y[0], y[-1], len(y))
        if len(y) > 2:
            y[1:-1] = .25 * y[:-2] + .5 * y[1:-1] + .25 * y[2:]
        acc[e['a']] += y[1]; cnt[e['a']] += 1
        acc[e['b']] += y[-2]; cnt[e['b']] += 1
    ny = np.where(cnt > 0, .5 * ny + .5 * acc / np.maximum(cnt, 1), ny)
for e in edges:
    e['y'][0], e['y'][-1] = ny[e['a']], ny[e['b']]

json.dump(dict(
    nodes=[[int(round(x * 10)), int(round(z * 10)), int(round(y * 100))] for (x, z), y in zip(nodes, ny)],
    edges=[dict({k: e[k] for k in ('n', 'r', 'c', 's', 'a', 'b', 'ow', 'br', 't', 'sp', 'par', 'ac') if e[k] not in ('', 0) or k in ('a', 'b', 'c')},
                w=round(e['w'], 1), p=dm(e['p']), y=[int(round(v * 100)) for v in e['y']]) for e in edges]),
    open(f'{OUT}/roads.json', 'w'), separators=(',', ':'))
road_tree = STRtree([LineString(e['p']) for e in edges])
main = [i for i, e in enumerate(edges) if e['c'] not in ('track',)]
main_ls = [LineString(edges[i]['p']) for i in main]
main_tree = STRtree(main_ls)

# ------------------------------------------------------------------ buildings
print('buildings')
z = zipfile.ZipFile(f'{RAW}/os_dl/opmplc_essh_st.zip')
P = 'OS OpenMap Local (ESRI Shape File) ST/data/ST_'


def rd(n):
    return shapefile.Reader(shp=io.BytesIO(z.read(P + n + '.shp')), shx=io.BytesIO(z.read(P + n + '.shx')), dbf=io.BytesIO(z.read(P + n + '.dbf')), encoding='latin1')


BB = (E0 - R, N0 - R, E0 + R, N0 + R)


def polys(name):
    for sr in rd(name).iterShapeRecords(bbox=BB):
        s = sr.shape
        parts = list(s.parts) + [len(s.points)]
        rings = [Polygon([(x - E0, -(y - N0)) for x, y in s.points[a:b]]) for a, b in zip(parts, parts[1:]) if b - a > 3]
        if rings:
            yield max(rings, key=lambda r: r.area).buffer(0), sr.record.as_dict()


bl = []
osm = []
for e in load('bld'):
    if e['type'] == 'way' and len(e.get('geometry', [])) > 3:
        p = Polygon(geom(e)).buffer(0)
        if p.geom_type == 'Polygon' and p.area > 6:
            osm.append((p, e['tags']))
osm_tree = STRtree([o[0] for o in osm])
os_b = [p for p, _ in polys('Building') if p.geom_type == 'Polygon' and p.area > 12 and math.hypot(p.centroid.x, p.centroid.y) < R]
os_tree = STRtree(os_b)
imp = [(p, r) for p, r in polys('ImportantBuilding')]
imp_tree = STRtree([p for p, _ in imp])


def kind(p, tags, theme=None):
    b, a = tags.get('building', 'yes'), p.area
    if theme:
        if theme['BUILDGTHEM'].startswith('Relig'):
            return 'church'
        if theme['BUILDGTHEM'].startswith('Educ'):
            return 'school'
        return 'civic'
    if b in ('church', 'chapel') or tags.get('amenity') == 'place_of_worship':
        return 'church'
    if b in ('school', 'hospital', 'public', 'civic', 'sports_centre'):
        return 'school' if b == 'school' else 'civic'
    if b in ('barn', 'farm_auxiliary', 'stable', 'silo', 'greenhouse', 'cowshed', 'sty'):
        return 'barn'
    if b in ('warehouse', 'industrial', 'supermarket') or tags.get('shop') == 'supermarket':
        return 'shed'
    if b in ('garage', 'garages', 'shed', 'conservatory', 'roof', 'static_caravan'):
        return 'garage'
    if b in ('retail', 'commercial'):
        return 'shop'
    return 'house'


def add(p, tags, theme=None):
    p = p.simplify(.25)
    if p.geom_type != 'Polygon' or p.area < 8:
        return
    p = Polygon(p.exterior)
    c = p.centroid
    k = kind(p, tags, theme)
    town = bu.contains(c)
    if k == 'house':
        if p.area > 700 or (not town and p.area > 260):
            k = 'barn' if not town else 'shed'
        elif p.area < 28:
            k = 'garage'
    hit = main_tree.query_nearest(c, return_distance=True)
    e = edges[main[hit[0][0]]] if len(hit[0]) else None
    named = e
    if e is None or not e['n']:                       # nearest *named* street gives the address
        near = [(main_ls[i].distance(c), main[i]) for i in main_tree.query(c.buffer(70)) if edges[main[i]]['n']]
        if near:
            named = edges[min(near)[1]]
    # keep roads clear: trim whatever pokes into the carriageway, drop buildings a road runs straight through
    a0 = p.area
    for i in main_tree.query(p):
        r = edges[main[i]]
        q = p.difference(main_ls[i].buffer(r['w'] / 2 + (.5 if r['c'] == 'service' or r['s'] == 'paving' else .9), cap_style='flat'))
        if q.is_empty:
            return
        p = max(getattr(q, 'geoms', [q]), key=lambda g: g.area)
    if p.area < .45 * a0 or p.area < 8:
        return
    if p.area < a0 - .05:
        p = Polygon(p.simplify(.35).exterior)
    d = dict(p=dm(list(p.exterior.coords)[:-1]), k=k, st=named['n'] if named else '', y=int(round(float(height([c.x], [c.y])[0]) * 100)))
    if tags.get('name') or (theme and theme['DISTNAME'] != 'Unknown'):
        d['n'] = tags.get('name') or theme['DISTNAME']
    if tags.get('building:levels', '').isdigit():
        d['lv'] = int(tags['building:levels'])
    for a, b in (('shop', 'sh'), ('amenity', 'am')):
        if tags.get(a):
            d[b] = tags[a]
    bl.append(d)


for p, r in imp:
    if p.geom_type == 'Polygon' and math.hypot(p.centroid.x, p.centroid.y) < R:
        add(p, {}, r)
used = set()
# OSM outlines are drawn house by house, so where they exist they win over OS's merged blocks
for p, t in osm:
    if math.hypot(p.centroid.x, p.centroid.y) > R or any(imp[i][0].intersection(p).area > .4 * p.area for i in imp_tree.query(p)):
        continue
    add(p, t)
nosm = len(bl)
for p in os_b:
    if any(osm[i][0].intersection(p).area > .15 * p.area for i in osm_tree.query(p)) or any(imp[i][0].intersection(p).area > .3 * p.area for i in imp_tree.query(p)):
        continue
    add(p, {})
print('  from OSM/landmarks', nosm, 'from OS', len(bl) - nosm, collections.Counter(b['k'] for b in bl))
json.dump(bl, open(f'{OUT}/buildings.json', 'w'), separators=(',', ':'), ensure_ascii=False)

# ------------------------------------------------------------------ land cover, hedges, water, trees, points
print('land')
KEEP = {('landuse', 'farmland'): 'crop', ('landuse', 'meadow'): 'meadow', ('landuse', 'grass'): 'lawn', ('landuse', 'residential'): 'garden',
        ('landuse', 'farmyard'): 'yard', ('natural', 'wood'): 'wood', ('landuse', 'forest'): 'wood', ('natural', 'scrub'): 'scrub', ('natural', 'water'): 'water',
        ('landuse', 'orchard'): 'orchard', ('landuse', 'vineyard'): 'orchard', ('leisure', 'pitch'): 'pitch', ('leisure', 'park'): 'lawn', ('leisure', 'garden'): 'lawn',
        ('landuse', 'recreation_ground'): 'lawn', ('leisure', 'playground'): 'lawn', ('landuse', 'allotments'): 'allot', ('landuse', 'industrial'): 'paved',
        ('landuse', 'commercial'): 'paved', ('landuse', 'retail'): 'paved', ('amenity', 'parking'): 'carpark', ('landuse', 'cemetery'): 'lawn', ('amenity', 'grave_yard'): 'lawn',
        ('amenity', 'school'): 'lawn', ('natural', 'heath'): 'scrub', ('natural', 'grassland'): 'meadow', ('natural', 'wetland'): 'meadow', ('landuse', 'construction'): 'yard',
        ('landuse', 'railway'): 'yard', ('landuse', 'plant_nursery'): 'crop'}
areas, lines, trees, pts, places = [], [], [], [], []


def tagged(t):
    for (k, v), kd in KEEP.items():
        if t.get(k) == v:
            return kd


for e in land:
    t = e.get('tags', {})
    if e['type'] == 'node':
        q = game([(e['lon'], e['lat'])])[0]
        if np.hypot(*q) > R:
            continue
        if t.get('natural') == 'tree':
            trees.append(dm([q]) + [1 if t.get('leaf_type') == 'needleleaved' else 0])
        elif t.get('place') in ('town', 'village', 'hamlet', 'suburb'):
            places.append(dict(n=t['name'], k=t['place'], x=int(q[0]), z=int(q[1])))
        else:
            k = t.get('amenity') or t.get('shop') and 'shop' or t.get('man_made') or t.get('historic') or t.get('barrier') or t.get('railway')
            if k in ('post_box', 'telephone', 'telephone_box', 'bench', 'gate', 'pub', 'memorial', 'level_crossing', 'crossing', 'milestone', 'shop', 'cafe', 'restaurant', 'fuel', 'mast', 'tower'):
                pts.append(dict(k=k, x=int(q[0] * 10), z=int(q[1] * 10), **({'n': t['name']} if 'name' in t else {})))
        continue
    if e['type'] == 'relation':
        kd = tagged(t)
        if not kd:
            continue
        ls = [LineString(geom(m)) for m in e['members'] if m['type'] == 'way' and m.get('role') != 'inner' and len(m.get('geometry', [])) > 1]
        for p in polygonize(unary_union(ls)) if ls else []:
            areas.append((kd, p, t))
        continue
    g = geom(e)
    if np.hypot(g[:, 0], g[:, 1]).min() > R:
        continue
    if t.get('natural') == 'tree_row' or t.get('barrier') in ('hedge', 'wall', 'fence', 'retaining_wall') or t.get('waterway') in ('stream', 'river', 'drain') or t.get('railway') == 'rail':
        k = 'treerow' if t.get('natural') == 'tree_row' else t.get('barrier') or t.get('waterway') or 'rail'
        k = {'retaining_wall': 'wall', 'drain': 'stream'}.get(k, k)
        if t.get('tunnel'):
            continue
        l = LineString(g).simplify(.4)
        lines.append((k, l))
        if len(g) < 4 or not np.allclose(g[0], g[-1]):
            continue
    kd = tagged(t)
    if kd and len(g) > 3:
        p = Polygon(g).buffer(0)
        for q in getattr(p, 'geoms', [p]):
            if q.geom_type == 'Polygon':
                areas.append((kd, q, t))
for p, r in polys('Woodland'):
    for q in getattr(p, 'geoms', [p]):
        if q.geom_type == 'Polygon' and q.area > 150:
            areas.append(('wood', q, {}))
for p, r in polys('SurfaceWater_Area'):
    for q in getattr(p, 'geoms', [p]):
        if q.geom_type == 'Polygon' and q.area > 20:
            areas.append(('water', q, {}))
# the old town centre has no lawns between its buildings: pave around and between them
CORE = {'Market Square', 'Market Street', 'Falkland Square', 'East Street', 'South Street', 'Church Street', 'West Street', 'North Street', 'Abbey Street', 'George Shopping Centre', 'Victoria Mews', 'Bowditch Row', 'RedLion Court'}
core = []
for b in bl:
    q = Polygon([(b['p'][i] / 10, b['p'][i + 1] / 10) for i in range(0, len(b['p']), 2)])
    if b['st'] in CORE and b['k'] != 'church' and math.hypot(q.centroid.x - 45, q.centroid.y + 40) < 260:
        core.append(q.buffer(20))
u = unary_union(core).buffer(-12)
for q in getattr(u, 'geoms', [u]):
    areas.append(('paved', Polygon(q.exterior), {}))
order = 'garden crop meadow orchard allot yard paved lawn scrub wood pitch carpark water'.split()
areas = [a for a in areas if a[1].area > 25]
areas.sort(key=lambda a: (order.index(a[0]), -a[1].area))
json.dump(dict(
    areas=[dict(k=k, p=dm(list(p.simplify(.6).exterior.coords)[:-1])) for k, p, t in areas if not p.simplify(.6).is_empty],
    lines=[dict(k=k, p=dm(l.coords)) for k, l in lines], trees=trees, points=pts), open(f'{OUT}/land.json', 'w'), separators=(',', ':'), ensure_ascii=False)
print('  areas', collections.Counter(a[0] for a in areas), '\n  lines', collections.Counter(k for k, _ in lines), 'trees', len(trees), 'points', len(pts))

# ------------------------------------------------------------------ OS road names: independent check that no street is missing
osn = set()
for sr in rd('Road').iterShapeRecords(bbox=BB):
    s = LineString([(x - E0, -(y - N0)) for x, y in sr.shape.points[:2]])
    if sr.record['DISTNAME'] and parish.contains(s.centroid):
        osn.add(sr.record['DISTNAME'].strip())
norm = lambda s: s.upper().replace("'", '').replace('.', '').replace(' ', '')
streets = sorted({e['n'] for e in edges if e['n'] and e['par']})
have = {norm(s) for s in streets}
missing = sorted(n for n in osn if norm(n) not in have)
print('streets in parish', len(streets), '| OS names', len(osn), '| in OS but not in game:', missing)
chis = sorted({e['n'] for e in edges if e['n'] and np.hypot(e['p'][:, 0] - 2853, e['p'][:, 1] + 5108).min() < 750})
print('Chiselborough streets', chis)
json.dump(dict(chiselborough=chis, origin=[E0, N0], half=HALF, grid=GRID, n=NG, chunk=256, hbase=-50, hscale=.02, streets=streets, places=places,
               parish=dm(list(parish.simplify(5).exterior.coords)),
               credit='Map data © OpenStreetMap contributors (ODbL). Contains OS data © Crown copyright and database right 2026. Building and tree heights: Environment Agency LiDAR, © Environment Agency copyright and/or database right, Open Government Licence v3.0. Listed buildings: © Historic England 2026, OGL v3.0. Elevation: Mapzen/AWS Terrain Tiles. Materials: Poly Haven (CC0).'),
          open(f'{OUT}/meta.json', 'w'), separators=(',', ':'), ensure_ascii=False)
for f in sorted(os.listdir(OUT)):
    print('  ', f, round(os.path.getsize(f'{OUT}/{f}') / 1e6, 2), 'MB')
