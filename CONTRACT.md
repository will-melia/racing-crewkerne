# Crewkerne Rally: how the pieces fit

Goal: a **super realistic** rally game in the style of Rally Racer Dirt (low chase camera, wide WRC-type car, drifting on tarmac and dirt,
checkpoint gantries, nitro, round rev counter), on the real streets of Crewkerne, Somerset and the lanes 5 miles around, up to Chiselborough.
Stack: three.js 0.188 (WebGL2), plain ES modules, Vite. No other runtime libraries. No external assets beyond `public/`.

## Space
Metres. x = east, **z = south** (north is -z), y = up. Origin = Crewkerne town centre. Heading/yaw 0 = north (-z), 90° = east; forward = (sin yaw, 0, -cos yaw).
three.js rotation for an object whose nose points to -z: `rotation.y = -yaw`. Traffic drives on the LEFT.

## World (`src/world/world.js`)
- `world.heightAt(x,z)` ground incl. road/pavement; `world.terrainY(x,z)` bare terrain; `world.normalAt(x,z,vec3)`
- `world.ground(x,z,yHint,out)` -> `{y, surf, road, d, side, kerb}`; surf: asphalt gravel dirt grass paving pavement soil water
- `world.edges[]` roads: `{id,name,ref,cls,surf,a,b,oneway,bridge,town,mph,parish,priv,w,hw,n,x[],z[],y[],s[],len}`; `world.nodes[]` `{x,z,y,edges[]}`
- `world.roadsNear(x,z)` -> `[{e,i,t,d,side,y}]` within ~14 m of the kerb. **Array is reused: copy what you keep.** (`d - e.hw` = metres outside the road edge)
- `world.areaAt(x,z)` '' (open field) garden crop meadow orchard allot yard paved lawn scrub wood pitch carpark water; `world.areas[] {kind,p[x,z,..],x0,z0,x1,z1}`, `world.areasIn(x0,z0,x1,z1)`
- `HR` in `src/world/hedges.js`: every hedge, garden fence, wall and field gate the laser scan saw (`near(x,z,m)`, `height(x,z,m)`, `lines(box)`, `run(line,step)`); null in the node tools. nature.js draws them, so nothing else should invent hedges.
- `world.lines[] {kind: hedge|treerow|wall|fence|stream|river|rail, p[x,z,...]}` (whole map: index by chunk once, in your constructor)
- `world.bldByChunk.get(key) -> [{id,p[x,z,..],cx,cz,y,kind,street,name,levels,shop,amenity}]` kind: house garage barn shed shop church school civic
- `world.treesByChunk`, `world.pointsByChunk` (`k`: post_box telephone telephone_box bench gate pub memorial crossing level_crossing shop fuel mast tower ...)
- `world.meta.streets` (137 Crewkerne streets), `.chiselborough` (11), `.places`; `world.style` (Street View findings, `public/data/style.json`, may be `{}`)
- `key(cx,cz)`, `CHUNK`=256, `rnd(a,b,c)` deterministic 0..1 hash (never Math.random for scenery), `inside(p,x,z)`, `hasPavement(edge)` (pavement 1.75 m each side)

## Scenery providers (`src/world/chunks.js`)
```js
export class Nature { constructor(scene, world, gfx) {} name='nature'; maxLod=1;
  *build(c, world) { /* c: {cx,cz,x0,z0,x1,z1,size,lod(0 near <330m, 1 far <900m),key,group} */ c.group.add(mesh); yield; } // yield every ~2 ms of work
  animate(t, dt, camera) {} drop(c) {} }
```
Add world-space geometry to `c.group`. Merge or instance hard: **at most ~4 draw calls per provider per chunk**, whole scene < 500 draws, < 2.5 M triangles.
Geometry is disposed for you unless `geometry.userData.shared = true`; materials are shared, create them once.
Solids (lod 0 only): `c.addSegment(ax,az,bx,bz,kind,topY)`, `c.addCircle(x,z,r,kind,topY,ref)`; kind `'wall'` hard, `'hedge'` scrapes and slows, `'prop'` gets knocked over (`ref.hit(vx,vz)`).
Kinds: `'fence'` smashes when hit at more than about 2.5 m/s (`ref.hit(vx,vz)` once, collider dead, car keeps ~94 % of its speed), is solid below that. Register fences and gates in stretches of 2-3 m so only the piece you hit goes, with `panel()` from `src/world/breakables.js` as the ref. Garden fences, gates, post and rail, low garden walls, thin hedges between gardens: all `'fence'`. Only buildings, big trees, stone field walls and bridge parapets are `'wall'`.
`'car'` = parked car: on touch the collider dies and `ref.hit(vx,vz)` turns it into a loose body in `props.loose` (`{s:{x,y,z,yaw,vx,vz,w}, T:{wid,len,m,Iz}, _hit(kind,x,y,z,nx,nz,speed,hit)}`), so `player.collideWith(loose)` works on it.
Never place anything solid on a road or pavement: check `roadsNear` (`d - e.hw`, plus 1.75 m when `hasPavement`).

## Materials (`src/world/materials.js`)
`tex(name,'diff'|'nor'|'arm')`, `pbr(name,{color:'#hex',normal,...})` (scan tinted so its *average* is exactly that real colour), `tint(name,hex)`, `avg(name)`.
Scans: hamstone (golden rubble), ashlar, stone (brown rubble), brick, render, slate, claytile, thatch, asphalt, gravel, dirt, grass, grass2, leaves (forest floor), soil, bark.

## Checking your work (dev server is ALREADY running on :5210, do not start or kill it)
`node tools/views.mjs .shots/NAME.jpg "x,z,h,yaw,pitch; ..." --q "only=buildings,nature"` renders camera spots (h = m above ground) to one contact sheet; then Read the jpg.
`only=` picks from buildings,nature,props (terrain + roads always on). Use your own file name in `.shots/`. Several agents share this Mac (4 cores): ALWAYS render through the lock so only one Chrome runs: `export PORT=5210; lockf -t 900 /tmp/ck.lock perl -e 'alarm 200; exec @ARGV' node tools/views.mjs ...`. If a render shows somebody else's half-finished edit, wait a minute and retry.
Handy spots: Barn Close `-326,430,1.5,180,-3` · Market Square `57,-90,1.7,340,0` · Market Street `42,40,1.7,0,0` · Curriott Hill Farm / green lane `-480,745,1.6,75,-6` · Severalls estate `900,250` ·
Bowdens Riding School `2170,-4780` · Chiselborough `2853,-5108`. For others, read coordinates from `public/data/roads.json` (dm) by street name.
Look at 3 to 5 sheets in total, not more: plan first, write the file, check, fix, finish. Budget matters.

## Rules
Edit only the files you own. Nobody else's bugs: report them. No git commands. Compact, readable code; comments only for what isn't obvious. Real names of places, shops and pubs in plain lettering are fine; no copied logos, and no Google imagery in the game (look, then build your own).
Final reply: under 150 words: what works, exports, known gaps.

## Damage and loose things (main.js already wires these up)
- `vehicle.onDamage(x, y, z, nx, nz, hit, kind)`: physics calls it for every knock with hit > .08 (world point, normal pointing into the car). `src/car/damage.js` turns it into `model.dent(lx, ly, lz, lnx, lnz, hit)`; `model.repair()` undoes all.
- `src/car/dents.js`: `dentGeometry(geometry, x, y, z, nx, nz, hit)` pushes vertices in (works for player, rivals and parked cars).
- `props.loose`: parked cars that have been knocked. `Debris.main.add(...)`: flying bits. `src/world/bowdens.js`: everything at the riding school; its `SKIP` set lists building ids that buildings.js must not draw.

## The edge of a race course (`src/race/course.js`)
Only during races (`vehicle.course` is null when roaming). A closed outline runs round everything within 1.5 m of the route's roads (past the pavement in town). Where a hedge, wall, fence or house stands there it hides behind it; elsewhere red and white barriers show, with chevron boards at side roads and sharp corners. While `vehicle.course` is set, fences, gates and low hedges do not smash.
Arrows on the road (setting `line`): green, then amber and red where it is time to brake. Checks: `node tools/test_course.mjs` (outlines closed, clear of the tarmac), `node tools/test_escape.mjs [event|all] [metres]` (tries to drive out), `node tools/race_cost.mjs` (frame cost).
Player and rival cars are scaled in `buildCar` to at most 1.76 m wide and 4.75 m long, so two fit side by side in a 4.2 m lane.
