// Is every lane clear overhead? Lays out the scenery beside all country roads and counts trees with leaves or branches low over the tarmac.
// node tools/audit_overhang.mjs [--every 1]   (needs the dev server; every = check every Nth chunk)
import puppeteer from 'puppeteer-core';
const a = process.argv.slice(2), o = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : a[i + 1]; };
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'], protocolTimeout: 1800000 }), p = await b.newPage();
p.on('pageerror', e => console.log('PAGEERROR', String(e.stack || e).slice(0, 600)));
await p.goto(`http://localhost:${process.env.PORT || 5199}/dev.html?x=0&z=0&q=low&only=nature`); await p.waitForFunction('window.READY===true', { timeout: 120000 });
console.log(await p.evaluate(async every => {
  const N = dev.prov.find(q => q.name === 'nature'), W = dev.world, CHUNK = 256, CLEAR = 5; while (!N.ready) await new Promise(r => setTimeout(r, 50));
  const chunks = new Map(); for (const e of W.edges) for (let i = 0; i < e.n; i++) { const cx = Math.floor(e.x[i] / CHUNK), cz = Math.floor(e.z[i] / CHUNK); chunks.set(cx + ',' + cz, [cx, cz]); }
  const models = N.models.map(m => m.attr.position.array); let trees = 0, bad = 0, done = 0, i = 0, lifted = 0; const worst = [];
  for (const [cx, cz] of chunks.values()) { if (i++ % every) continue; const g = N._place(cx, cz); let r; while (!(r = g.next()).done); const P = r.value, T = P.T; let low = 0;
    for (let k = 0; k < T.length; k += 8) { const x = T[k], y = T[k + 1], z = T[k + 2], s = T[k + 3], st = Math.floor(T[k + 4] / 10), ro = T[k + 4] - 10 * st, v = models[T[k + 5]]; trees++; if (T[k + 5] >= 6) lifted++; if (N._clear(x, z) > 14 * s * st / 100) continue;
      const c = Math.cos(ro), q = Math.sin(ro); let hit = 0;
      for (let j = 0; j < v.length && !hit; j += 3) { const h = v[j + 1] * s; if (h < 0) continue; const px = v[j] * s * st / 100, pz = v[j + 2] * s * st / 100, X = x + px * c + pz * q, Z = z - px * q + pz * c; for (const n of W.roadsNear(X, Z)) if (!n.e.bridge && n.d < n.e.hw && y + h - n.y < CLEAR && y + h - n.y > .3) { hit = 1; break; } }
      if (hit) { bad++; low++; } }
    if (low) worst.push([low, cx, cz]); done++; N.cache.clear(); if (done % 20 === 0) await new Promise(r => setTimeout(r)); }
  worst.sort((u, v) => v[0] - u[0]); return { chunks: done, trees, lifted, lowOverRoad: bad, worst: worst.slice(0, 5).map(([n, cx, cz]) => ({ n, x: cx * CHUNK + 128, z: cz * CHUNK + 128 })) };
}, +o('every', 1)));
await b.close();
