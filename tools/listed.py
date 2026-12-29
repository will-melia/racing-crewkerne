#!/usr/bin/env python3
"""Which buildings are listed (old, never plastic windows). Source: National Heritage List for England, open data (Historic England, Open Government Licence): positions, names, grades.

usage: python tools/listed.py NHLE.json      -> public/data/listed.json  {building id: grade 1, 2 (= II*) or 3 (= II)}      (needs shapely)
NHLE.json: a query of layer 0 of the public National_Heritage_List_for_England_NHLE_v02_VIEW feature service, outSR 27700, f=json
"""
import json, os, re, sys
import numpy as np
from shapely import STRtree
from shapely.geometry import Point, Polygon
D = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + '/public/data/'
L = json.load(open(D + 'bldlidar.json')); B = json.load(open(D + 'buildings.json')) + L['extra']; gone = set(L['drop']); ids = [i for i in range(len(B)) if i not in gone and B[i]['k'] not in ('church', 'garage')]
tree = STRtree([Polygon(np.array(B[i]['p'], float).reshape(-1, 2) / 10).buffer(0) for i in ids]); out = {}; far = []
for f in json.load(open(sys.argv[1]))['features']:
    a = f['attributes']; n = a['Name'].upper()
    if re.match(r"(WALL|ATTACHED|TWO|GROUP|STEPS|RAILINGS|ARCHWAY|ENTRANCE|GAZEBO|STONE|MILESTONE|WAR|SECOND|CHURCHYARD|POPLE|HASELBURY|CHURCH OF)", n): continue
    p = Point(a['Easting'] - 344065, 109670 - a['Northing']); k, d = tree.query_nearest(p, return_distance=True)
    if d[0] < 7: i = ids[k[0]]; out[i] = min(out.get(i, 9), {'I': 1, 'II*': 2, 'II': 3}[a['Grade']])
    else: far.append(a['Name'])
json.dump(out, open(D + 'listed.json', 'w'), separators=(',', ':')); print(len(out), 'listed buildings; no building near:', far)
