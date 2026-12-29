// Is the edge of every race course closed? Outlines only, no scenery: node tools/test_course.mjs
import fs from 'fs'; import { World } from '../src/world/world.js'; import { RouteFinder, EVENTS } from '../src/race/routes.js'; import { outline } from '../src/race/course.js';
const js = n => JSON.parse(fs.readFileSync(new URL(`../public/data/${n}.json`, import.meta.url))), w = new World(); w.meta = js('meta'); w.style = {}; w._roads(js('roads')); const f = new RouteFinder(w); let bad = 0;
const inside = (o, x, z) => { let c = false; for (let i = 0, j = o.n - 1; i < o.n; j = i++) if (o.z[i] > z !== o.z[j] > z && x < (o.x[j] - o.x[i]) * (z - o.z[i]) / (o.z[j] - o.z[i]) + o.x[i]) c = !c; return c; };
for (const ev of EVENTS) { if (!ev.waypoints) continue; const r = f.event(ev), t0 = performance.now(), L = outline(w, r), ms = performance.now() - t0; let gap = 0, tight = 99, off = 0;
  for (const o of L) for (let i = 0; i < o.n; i++) { const j = (i + 1) % o.n; gap = Math.max(gap, Math.hypot(o.x[i] - o.x[j], o.z[i] - o.z[j])); for (const q of w.roadsNear(o.x[i], o.z[i])) if (L.own.has(q.e) && !q.e.bridge) { const [a, b] = L.own.get(q.e), s = q.e.s[q.i] + (q.e.s[q.i + 1] - q.e.s[q.i]) * q.t; if (s > a && s < b) tight = Math.min(tight, q.d - q.e.hw); } }
  for (const p of r.pts) { let c = 0; for (const o of L) if (inside(o, p.x, p.z)) c++; if (c % 2 === 0) off++; }
  const ok = gap < 4 && off === 0 && tight > .8; if (!ok) bad++; console.log(ok ? 'ok  ' : 'BAD ', ev.id, L.length, 'outlines,', L.reduce((a, o) => a + o.n, 0), 'pieces, widest joint', gap.toFixed(1), 'm, closest to the tarmac', tight.toFixed(2), 'm, route points outside', off, '·', ms.toFixed(0), 'ms'); }
process.exit(bad ? 1 : 0);
