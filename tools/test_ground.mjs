// Drives a long way fast on real roads and checks that no ground is ever drawn over the ground near the car (the town once vanished under the coarse map-wide mesh).
// PORT=5199 node tools/test_ground.mjs [OUT.jpg]   (needs the dev server)
import puppeteer from 'puppeteer-core'; const out = process.argv[2];
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] }), p = await b.newPage(); await p.setViewport({ width: 1280, height: 720 });
p.on('pageerror', e => console.log('PAGEERROR', String(e.stack || e).slice(0, 900))); p.on('console', m => { if (['error', 'warn'].includes(m.type()) && !/404/.test(m.text())) console.log(m.type() + ':', m.text().slice(0, 900)); });
await p.goto(`http://localhost:${process.env.PORT || 5199}/index.html?q=medium`, { waitUntil: 'domcontentloaded' }); await p.waitForFunction('window.READY===true', { timeout: 180000 });
await p.evaluate(async () => { window.MANUAL = true; await game.startRoam('free', { x: 1000, z: 1440 }); window.S = { frames: 0, unbuilt: 0, coarse: 0, buried: 0, worst: 0 }; });
const via = [[1000, 1440], [352, 1417], [-436, 1077], [-658, 807], [-1067, 415], [-1425, 82], [45, 44], [60, -120], [352, 1417], [-1067, 415], [42, 0]]; // along Cathole Bridge Road, into town, back out, round again
for (let k = 0; k < via.length - 1; k++) {
  const r = await p.evaluate(async ([ax, az], [bx, bz], v) => {
    const g = game, w = g.world, T = g.chunks.providers[0], pos = T.farMesh.geometry.attributes.position, N = pos.count ** .5, L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / (v / 60)), yaw = Math.atan2(bx - ax, az - bz), live = (x, z) => T.live.image.data[(Math.floor(z / 256) + 36) * 72 + Math.floor(x / 256) + 36] ? 1 : 0;
    // height of the coarse mesh as the shader leaves it
    const vy = (i, j) => { const x = i * 64 - 8320, z = j * 64 - 8320; return pos.getY(j * N + i) - (live(x + 1, z + 1) && live(x - 1, z - 1) && live(x + 1, z - 1) && live(x - 1, z + 1) ? 40 : 0); }, far = (x, z) => { const u = (x + 8320) / 64, t = (z + 8320) / 64, i = Math.floor(u), j = Math.floor(t), a = u - i, c = t - j; return a + c < 1 ? vy(i, j) * (1 - a - c) + vy(i + 1, j) * a + vy(i, j + 1) * c : vy(i + 1, j + 1) * (a + c - 1) + vy(i, j + 1) * (1 - a) + vy(i + 1, j) * (1 - c); };
    const render = g.gfx.render; g.gfx.render = () => {}; for (let i = 0; i <= n; i++) {
      if (i === n) g.gfx.render = render; g.car.reset(ax + (bx - ax) * i / n, az + (bz - az) * i / n, yaw); g.car.vel.x = Math.sin(yaw) * v; g.car.vel.z = -Math.cos(yaw) * v; g.frame(1 / 60, { steer: 0, throttle: 1, brake: 0 });
      const { x, z } = g.car.pos, c = g.chunks.live.get(Math.floor(x / 256) * 1000 + Math.floor(z / 256)); S.frames++; if (!c) S.unbuilt++; else if (c.lod) S.coarse++;
      let hid = 0; for (let q = 0; q < 8; q++) for (const R of [0, 60, 150]) { const X = x + Math.sin(q * .785) * R, Z = z + Math.cos(q * .785) * R, h = far(X, Z) - w.terrainY(X, Z); if (h > 0) hid = Math.max(hid, h); } if (hid) S.buried++; S.worst = Math.max(S.worst, hid);
      if (i % 6 === 0) await new Promise(r => setTimeout(r)); } return { ...S, pending: g.chunks.pending }; }, via[k], via[k + 1], 90);
  console.log(via[k + 1].join(), JSON.stringify(r)); if (out && k === 6) await p.screenshot({ path: out, type: 'jpeg', quality: 86 }); }
const s = await p.evaluate(() => S); await b.close(); if (s.buried || s.unbuilt) { console.log('FAIL: ground near the car was covered or missing'); process.exit(1); } console.log('ok');
