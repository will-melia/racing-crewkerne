import math,concurrent.futures as cf,urllib.request,os,sys
Z=14;la0,lo0,R=50.8838,-2.7965,8900
out=sys.argv[1]
def t(la,lo):
    n=2**Z;return ((lo+180)/360*n,(1-math.asinh(math.tan(math.radians(la)))/math.pi)/2*n)
dla=R/111250;dlo=R/(111320*math.cos(math.radians(la0)))
x0,y0=t(la0+dla,lo0-dlo);x1,y1=t(la0-dla,lo0+dlo)
jobs=[(x,y) for x in range(int(x0),int(x1)+1) for y in range(int(y0),int(y1)+1)]
def g(j):
    x,y=j;p=f'{out}/{x}_{y}.png'
    if not os.path.exists(p):
        r=urllib.request.Request(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{x}/{y}.png',headers={'User-Agent':'osm-racing-game-builder/0.1'})
        open(p,'wb').write(urllib.request.urlopen(r,timeout=60).read())
    return os.path.getsize(p)
with cf.ThreadPoolExecutor(12) as ex: s=list(ex.map(g,jobs))
print(len(jobs),'tiles',sum(s)/1e6,'MB',int(x0),int(x1),int(y0),int(y1))
