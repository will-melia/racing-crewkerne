# Plan: make Crewkerne accurate, building by building

Status (28 Dec 2026): the user cannot film or take pictures, so step 2 (footage), the photo parts of step 4 and the filming guide are off. Step 1 is done for the town buildings; the rest of the work goes on without photos.

Done, on branch `real-buildings`:
- `tools/scan_outlines.py` -> `public/data/scan25.json`: 1,781 of 2,162 town buildings redrawn from the 25 cm scan (outline, angle, eaves, ridge, terrace steps) plus 2,232 chimneys. 87% of measured roof area is within 30 cm of the scan. The other 381 keep the old shape: mostly not standing in 2008, or changed since.
- `tools/listed.py` -> `public/data/listed.json`: 112 listed buildings, always period stone and windows. Listing descriptions are NOT used: the sites that hold them refuse automated reading.
- `buildings.js`: weathered stone, brick and tile; windows that mirror rooftops and sky; lit shops.
- Checks: nothing solid in any of 963 road pieces, all routes and steering tests fine, Medium speed unchanged.

- Whole map (29 Dec 2026), from the 1 m scan: 9,806 more buildings redrawn (same tool, `--metre`), 271,000 trees where they really stand, and 2,300 km of hedges, garden fences, walls and field gates (`tools/scan_hedges.py` -> `public/data/hedges.json`, drawn by `nature.js`). No hedge is guessed any more, except Barn Close itself, which follows the user's pictures. Costs about 1.5-2.7 ms a frame on Medium at 2560x1440.

Still open: wall materials, colours, windows and doors of ordinary houses are guesses; ground still from the 8 m grid; stored light; outside the town the scan is 1 m, so chimneys there and hedges under about 1 m wide are missing or guessed; the town's hedges are from Nov 2008, checked against the later 1 m scan.
 Reference: the Manhattan bike demo (bikearoundnyc.com, post by @anmoltukrel).

## What the reference really is
- Streets, footprints and heights are real open data. The buildings are generated in the browser from a small record each (17 facade styles). According to an outside teardown of its files, about 31% of wall materials and 27% of wall colours are recorded; the rest are picked by a seeded random number, and shop names are invented. The launch film also includes items that are not in the playable version.
- Its look comes from: lit shop interiors behind glass, slab joints and worn road paint, detailed cars, many people, street clutter, soft shading in corners, time of day.
- Its author's lessons: tiny jobs, a robot tester that rides around looking for faults, a small team told only "make it faster".
- Crewkerne has about 2,250 mapped buildings (plus those `bldlidar.json` adds), against about 60,000 in the demo. Recording every one is realistic here. That is how we beat it on accuracy.

## Where the game is now
- Roads, names, footprints, roof shapes and heights: real (1 m laser scan).
- Real fronts: 92 rows in `src/world/landmarks.js`. Every other building gets its walls, windows and doors from a random rule in `buildings.js` (`style`, `wallOf`, `mix`). Only 14 of 78 street styles in `style.json` were looked at; 64 are marked `inferred`.
- Look: one stone scan everywhere, dark flat windows, no people, plain paving, simple parked cars, no corner shading on Medium.

## Sources
| Source | Gives | State |
|---|---|---|
| Environment Agency 25 cm laser scan, Nov 2008 (`lidar_tiles_dsm/2008/0.25`, tiles ST4005 ST4010 ST4505 ST4510) | roof edges, ridges, chimneys, dormers, parapets, party walls, garden walls | Downloaded and checked: 97% of the town box, 100% at Market Square, Barn Close, Severalls, Curriott Hill. None at Bowdens or Chiselborough |
| 2017 national scan: 1 m heights, point cloud, intensity | anything built after 2008, Bowdens, Chiselborough | Available |
| Historic England listings: 167 entries within 1.1 km of the centre | material, storeys, window panes, doors, roof, written by surveyors | Available. The official site blocks automated reading; the text is on British Listed Buildings. Use the facts, not the prose |
| The user's own phone video of every street | everything above ground: colours, windows, doors, signs, paving, hedges, clutter | Needs filming. Best source, and theirs to use |
| Energy certificates (EPC) | build period, wall and roof type per address | Optional. Needs a free sign-up; check the licence first |
| Google Street View | nothing new | Google's developer terms bar building content or 3D models from it. Retire it as the source as footage replaces it |

No open aerial colour photos are listed for the town, so roof colours come from the footage.

## Steps

### 0. Set the ruler (before any building work)
- Pick 40 fixed viewpoints: 15 centre, 15 other streets, 5 estates, Barn Close, Curriott Hill Farm, Bowdens, 2 in Chiselborough.
- Save today's picture and frame time for each. Every later step re-renders the same 40.
- Score per building: storeys, window count and positions, door position, wall material, wall colour, roof type, roof colour, chimneys, front boundary. 9 points.

### 1. Re-measure from the 25 cm scan
- Extend `tools/lidar_buildings.py` to read 25 cm tiles; fall back to 2017 where buildings changed (compare the two scans, flag differences).
- New output per building: party-wall splits, eaves and ridge to about 10 cm, chimney positions and sizes, dormers, parapets, rear wings, walls and hedges by height.
- Ground: use the bare-earth scan in town in place of the 8 m grid, so slopes, steps and raised pavements are right.
- Done when: outlines from the model overlaid on the scan differ by less than 30 cm on 95% of the main roofs.

### 2. Footage and matching
- User films every street (guide below).
- `tools/frames.py`: pull sharp frames, attach GPS, find which building each frame faces, straighten each front to a flat picture. Blur faces and number plates on import. Raw footage stays on the Mac, outside git, never published.
- Output: one contact sheet per street side, buildings labelled by id.

### 3. The building register
- `public/data/fronts/<street>.json`: one record for every building, in the format `FRONTS` already uses, plus `src` (footage / listing / scan / guess) and `score`.
- Fill from footage first, then listings, then scan. The random rule stays only for sides nobody can see, and is marked `guess`.
- A map page shows progress: green recorded, amber partial, red guessed.

### 4. Realism, proven on one corner first
Accuracy says what is there; this step makes it look photographed. Work on one 60 m stretch (Market Street into Market Square) until it holds up beside a real frame, then finish the trial area: Market Square, Market Street, Barn Close.

Measured 28 Dec at Market Street, 2560x1440, on this Mac: Medium 28 ms (36 fps), High 87 ms (11 fps). Halving the render size takes Medium to 14 ms, so the cost is the work done per pixel, not the number of shapes. So: **work the light out beforehand and store it, instead of computing it every frame.**

In order of visible gain:
1. **Light.** `tools/bake_light.py`: for each building, wall, road and pavement, compute how much sky it sees and what light bounces onto it from the stone opposite. The sun is fixed in each weather, so this can be stored (per vertex, plus a small light map for the ground). Gives dark under eaves, awnings and cars, warm bounce between terraces, softer shade. Then set exposure and colour against real frames: today's stone is too yellow and shadows are too even.
2. **Stone, render, slate, paving from real photos.** Straight-on close-ups of about 25 local surfaces, turned into tiling materials. Large-scale variation so no two houses match; stains under sills, damp at the foot, moss on north roofs, patched pointing, all placed by rule.
3. **Windows.** Glass that reflects the street opposite, set back in the wall, with curtains, blinds and rooms behind. Shops stocked by trade and lit. Cheap: one shader, no extra shapes.
4. **Ground.** Slab joints, worn kerbs, drains, trench patches, tyre polish, faded paint, leaves in gutters. The road fills half the screen in a driving game.
5. **Landmark fronts from photos.** For the fronts passed most often, the user's own straightened photo is the texture, over real depth for sills, doors and signs. Remove people, cars and baked-in sunlight.
6. **Cars and people.** Replace the simple parked cars with detailed open-licence models (badges removed), three detail levels. About 40 walking people near the player on Medium, flat stand-ins far off. Check each licence and add credits.
7. **Trees and hedges.** Real branch and leaf shapes near, pictures of the same tree far off, light through leaves. Replace the ball-on-a-stick trees in Market Street.
8. **Clutter.** Wires, aerials, downpipes, alarm boxes, bins, planters, A-boards, hanging baskets, from the footage.
9. **Camera.** Contrast like a real lens, gentle glow on lit windows, evening as a fourth weather. No motion blur, no softening.

Cost control: far walls drop to a one-texture material; bump detail only within about 40 m; stored light replaces the live shading done today on High. Item 1 comes first because it pays for the rest.

Test, not opinion: put a real frame and a game frame from the same spot side by side, list the five biggest differences, fix, repeat. The corner is done when the list holds only small things and Medium runs at 16.7 ms or less. Then the user judges.

Faults seen on 28 Dec to fix here: loose fence panel on a lawn in Barn Close; flat blue-grey windows; parked van sticking into the driving line at Market Street.

### 5. Roll out street by street
Order: town centre and the listed streets; main roads in; Severalls and the estates; Curriott Hill Farm, Bowdens, Chiselborough; lanes between.
Each street is one small job: read contact sheet, write records, render the same views, compare, fix, commit. Estates go fast because house types repeat: model each type once, then record per house what differs (door, porch, extension, drive).

### 6. Robot checks, run after every street
- Robot photographer: renders from the exact GPS spot of footage frames, puts real and game side by side, lists the worst matches.
- Robot driver: `audit_roads`, `test_steer`, `test_routes` (exist already), plus a check for floating, buried or overlapping pieces.
- Speed: `tools/gpu.mjs` at the heaviest spots.

### 7. Speed and size
- Target: Medium at 60 fps on the Iris Plus 645. Today it measures 28 ms at Market Street (18 ms was noted earlier; recheck with nothing else running), so there is no slack. Savings: far streets as simple blocks, small detail only within about 60 m, people and clutter instanced, walls between houses never drawn.
- New "Ultra" setting for stronger computers: more people, longer detail distance, live reflections.
- Load only the streets near the car. First load no slower than now.
- Stay on three.js with WebGL2. WebGPU is a risk on this Mac with no accuracy gain.

## Targets
- Town centre: 95% of points. All other Crewkerne streets: 85%. Every building has a record; no guessed street-facing fronts where footage exists.
- Driving feel, sharpness and race routes unchanged.

## Risks
- Without footage: the centre can still get roofs, chimneys and listed fronts right, but estate houses stay guesses.
- The fine scan is from 2008: extensions and new estates need the 2017 scan and footage.
- Raised ground detail can move the road surface: rerun the driving tests straight after step 1.

## Filming guide
- Phone sideways, 4K at 60 frames, location on, bright overcast day, before 9 am on a Sunday for clear streets.
- Centre and listed streets: walk both sides, phone pointed at the opposite buildings, whole front in shot including the roof line.
- Everywhere else: passenger films out of the side window at 10 to 15 mph, once in each direction. The driver does not film.
- Surface close-ups, square on, in shade, filling the frame, about 1 m of wall each: every kind of stone, render, brick, slate, tile, paving and tarmac you see. Put a sheet of white paper in the first shot of each place so colours can be matched.
- The same view of Market Square in sun, in cloud and at dusk, to set the light.
- Extra stills, square on: 49 Barn Close, Curriott Hill Farm, Bowdens, Crooked Swan, each shop front.
- Stay on public roads, or on land you have permission for.
