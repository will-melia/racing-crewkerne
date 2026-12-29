# Crewkerne Rally

A rally racing game on the real streets of Crewkerne, Somerset, and the lanes five miles around it, up to Chiselborough. Runs in the browser (three.js).

    npm install
    npm run dev        # then open http://localhost:5199
    npm run build      # finished game in dist/

**Drive:** arrows or WASD · Space = handbrake · Shift = nitro · C = camera · R = back to the road · P or Esc = pause · M = mute. Gamepad and touch are supported.

If it feels slow, choose Settings > Quality > Low. The game also lowers its render resolution by itself to hold the frame rate.

## Where the world comes from
- Roads, names, land use: OpenStreetMap (ODbL). Checked against Ordnance Survey: every Crewkerne street name in OS OpenMap Local is in the game.
- Building outlines, woods, water: OS OpenMap Local (Open Government Licence), plus OpenStreetMap.
- Building shapes and heights, trees, hedges, garden fences and field gates on the whole map: Environment Agency LiDAR (Open Government Licence), through `tools/lidar_buildings.py`, `tools/scan_outlines.py`, `tools/scan_hedges.py` and `tools/lidar_nature.py`, run in that order. Shop names and places: OpenStreetMap, checked by eye.
- Hills: AWS/Mapzen terrain tiles. Materials and skies: Poly Haven (CC0).
- Colours and materials per street (`public/data/style.json`): notes made by looking at Google Street View. No Google imagery or map data is included.

## Code
`src/world` terrain, roads, buildings, nature, props, streaming · `src/car` models, physics, camera, effects, sound · `src/race` routes, rules, rivals · `src/ui` HUD and menus · `src/main.js` ties it together. `CONTRACT.md` describes the interfaces.

`tools/build_map.py RAW_DIR public/data` rebuilds the world (raw inputs are listed at its top; `tools/overpass/*.q` and `tools/fetch_elevation.py` fetch two of them).
Checks: `node tools/test_physics.mjs`, `node tools/test_routes.mjs`, and with the dev server running `node tools/audit_roads.mjs` (nothing solid in the road), `node tools/test_steer.mjs` (drives every route on arrow keys alone), `node tools/keys.mjs out.jpg` (real key presses), `node tools/gpu.mjs --at x,z,yaw` (graphics time per frame).
