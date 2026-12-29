// Tries to leave the course: every so many metres of every race, drives flat out at the hedge, gate, side road or barrier on both sides, then reverses and has another go.
// node tools/test_escape.mjs [event id] [metres between tries]      PORT as for the other tools
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, protocolTimeout: 3000000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] }), p = await b.newPage(); p.on('pageerror', e => console.log('PAGEERROR', String(e.stack || e).slice(0, 600)));
await p.goto(`http://localhost:${process.env.PORT || 5199}/index.html?q=low`); await p.waitForFunction('window.READY===true', { timeout: 180000 }); const ids = process.argv[2] && process.argv[2] !== 'all' ? [process.argv[2]] : await p.evaluate(() => game.EVENTS.filter(e => e.waypoints).map(e => e.id)); let bad = 0;
for (const id of ids) { const r = await p.evaluate(async (id, gap) => {
  window.MANUAL = true; const g = game; await g.startRace(g.EVENTS.find(e => e.id === id)); const R = g.race, C = R.course, rt = R.route, car = g.car, W = g.world, out = []; let n = 0, open = 0; const step = Math.max(gap, rt.length / 260); g.gfx.render = () => {};
  const inside = (x, z) => { let c = false; for (const o of C.loops) for (let i = 0, m = o.n; i < m; i++) { const s = o.col[i]; if (s.az > z !== s.bz > z && x < (s.bx - s.ax) * (z - s.az) / (s.bz - s.az) + s.ax) c = !c; } return c; };
  for (let s = 4; s < rt.length - 4; s += step) { const q = rt.at(s, {}); await g.chunks.warm(q.x, q.z); C.update({ x: q.x, z: q.z }, 0, s, true);
    for (const o of C.loops) for (let i = 0; i < o.n; i++) if (Math.hypot(o.x[i] - q.x, o.z[i] - q.z) < 30 && !o.y[i] && !o.y[(i + 1) % o.n]) open++;
    for (const side of [-1, 1]) for (const [an, v] of [[90, 14], [40, 38]]) { n++; const yaw = q.yaw + side * an * Math.PI / 180; car.reset(q.x, q.z, yaw, q.y + .5); car.s.vx = Math.sin(yaw) * v; car.s.vz = -Math.cos(yaw) * v; let far = 0;
      for (let k = 0; k < 330; k++) { const back = k > 150 && k < 210; car.update(1 / 60, { steer: k > 210 ? side * .5 : 0, throttle: back ? 0 : 1, brake: back ? 1 : 0, nitro: v > 20 }); if (!inside(car.s.x, car.s.z)) { far = k; break; } }
      if (far) out.push([Math.round(q.x), Math.round(q.z), side, an, far, Math.round(car.s.x), Math.round(car.s.z)]); } }
  return { n, out, open }; }, id, +(process.argv[3] || 12)); if (r.out.length || r.open) bad++; console.log(r.out.length || r.open ? 'BAD ' : 'ok  ', id, r.n, 'tries,', r.out.length, 'got out,', r.open, 'pieces never settled', r.out.slice(0, 6).map(q => q.join(',')).join(' | ')); }
await b.close(); process.exit(bad ? 1 : 0);
