# Crewkerne Rally

**A 3D rally racing game on the real streets of Crewkerne, Somerset, and the lanes five miles around it. It runs in your browser.**

## [▶ Play it now](https://claude.ai/artifact/W1oH9fxbnF9Sj3DTiZbRvE)

![Racing down West Street in Crewkerne](docs/town.jpg)

The roads, street names, hills, building shapes, trees and hedges come from open map data and laser scans, so you can drive past the places you know, from Market Square out to Chiselborough.

## What you can do

- **Race** 14 events on real roads: town circuits, point-to-point stages, drift zones and a chase down Hewish Lane.
- **Every Street:** tick off all 137 streets in Crewkerne, then Chiselborough.
- **Free Drive:** go anywhere, with endless nitro. Fences and parked cars smash, and cars dent.
- **Garage:** nine cars, all free, in a choice of colours.

| | |
|---|---|
| ![A country lane towards Hinton St George](docs/lane.jpg) | ![North Street](docs/street.jpg) |
| ![The main menu in Market Square](docs/menu.jpg) | ![The garage](docs/garage.jpg) |

![Map of Crewkerne with every street still to drive](docs/map.jpg)

## Controls

| | Keyboard | Gamepad |
|---|---|---|
| Accelerate | W / Up | RT |
| Brake, reverse | S / Down | LT |
| Steer | A D / Left Right | Left stick |
| Handbrake | Space / Q | A / RB |
| Nitro | Shift | B / X |
| Change camera | C | Y |
| Look back | B | LB |
| Back to the road | R | View |
| Pause | Esc / P | Menu |
| Sound off | M | |

Touch screens work too. If it feels slow, choose Settings > Graphics > Low.

## Run it yourself

You need [Node.js](https://nodejs.org) and a browser with WebGL 2.

```sh
npm install
npm run dev      # then open http://localhost:5199
npm run build    # finished game in dist/
```

## How the town was built

| What | Where it comes from |
|---|---|
| Roads, names, land use | OpenStreetMap, with street names checked against OS OpenMap Local |
| Building outlines, woods, water | OS OpenMap Local and OpenStreetMap |
| Building shapes and heights, trees, hedges, fences, gates | Environment Agency laser scans (LiDAR) |
| Listed buildings | Historic England |
| Hills | AWS / Mapzen terrain tiles |
| Materials and skies | Poly Haven |
| Colours and materials per street | Hand-written notes made by looking at Google Street View. No Google imagery or map data is included |

Wall colours, windows and doors on ordinary houses are mostly educated guesses.

Built with [three.js](https://threejs.org) and [Vite](https://vite.dev).

## Code

| Folder | What is in it |
|---|---|
| `src/world` | Terrain, roads, buildings, nature, props, streaming |
| `src/car` | Models, physics, camera, effects, sound |
| `src/race` | Routes, rules, rivals |
| `src/ui` | HUD and menus |
| `tools` | Scripts that build the map from raw data, and automated checks |
| `docs` | [How the pieces fit](docs/CONTRACT.md) and [accuracy notes](docs/PLAN.md) |

`tools/build_map.py RAW_DIR public/data` rebuilds the world (raw inputs are listed at its top). The laser scan steps are `tools/lidar_buildings.py`, `tools/scan_outlines.py`, `tools/scan_hedges.py` and `tools/lidar_nature.py`, run in that order.

Checks: `node tools/test_physics.mjs` and `node tools/test_routes.mjs`. With the dev server running: `node tools/audit_roads.mjs` (nothing solid in the road) and `node tools/test_steer.mjs` (drives every route on arrow keys alone). The browser-based checks expect Google Chrome on a Mac.

## Credits

Map data © OpenStreetMap contributors ([ODbL](https://opendatacommons.org/licenses/odbl/)). Contains OS data © Crown copyright and database right 2026. Building and tree heights: © Environment Agency copyright and/or database right, [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). Listed buildings: © Historic England 2026, OGL v3.0. Elevation: Mapzen / AWS Terrain Tiles. Materials: Poly Haven (CC0).

This is an unofficial hobby project. Car, shop and business names belong to their owners, who have not endorsed it.
