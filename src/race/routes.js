// Routes over the real road network. No DOM and no three.js in here, so tools/test_routes.mjs can run it in node.
//
//   const finder = new RouteFinder(world);
//   const route = finder.path(['Barn Street', 'Barn Close', [-560, 755]], { closed: true });   // -> Route
//   const route = finder.event(EVENTS[0]);                                                      // same, cached
//   route.pts[i]  {x,y,z,s,hw,surf,edge,yaw,k,lo}   k = curvature of the racing line (+ = right), lo = racing line offset (m right of pts)
//   route.length, .closed, .streets, .startS, .finishS (finish line; = length on a circuit)
//   route.at(s, out)  ·  route.locate(x, z, hintS, back, ahead) -> {s, lat, d, yaw}  ·  route.notes [{s,end,kind,dir,grade,text}]
//   route.nextNote(s, within)  ·  speedProfile(route, opts)  ·  estimate(route, laps)
//   finder.toNearest(x, z, pred) -> {dist, edge, pts} shortest drive to the first road for which pred(edge) is true
// A waypoint is a street name, [x, z], or {st:'New Road', near:[x,z]}.

const F = { residential: 1, primary: 1, secondary: 1, tertiary: 1, unclassified: 1, trunk: 1, trunk_link: 1.1, track: 1.12, service: 2.4, pedestrian: 3, construction: 5 };
const STEP = 3, UTURN = 6000, TAU = Math.PI * 2;
const wrap = a => a - TAU * Math.round(a / TAU), clamp = (v, a, b) => v < a ? a : v > b ? b : v;

class Heap { // binary min-heap of (key, value)
  constructor() { this.k = []; this.v = []; }
  push(k, v) { const K = this.k, V = this.v; let i = K.length; K.push(k); V.push(v); while (i) { const p = i - 1 >> 1; if (K[p] <= k) break; K[i] = K[p]; V[i] = V[p]; i = p; } K[i] = k; V[i] = v; }
  pop() { const K = this.k, V = this.v, top = V[0], k = K.pop(), v = V.pop(), n = K.length; this.key = n ? K[0] : k; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; V[i] = V[c]; i = c; } K[i] = k; V[i] = v; } return top; }
  get size() { return this.k.length; }
}

export class RouteFinder {
  constructor(world) { this.world = world; this.cache = new Map(); this.f = world.edges.map(e => (F[e.cls] || 1) * (e.priv ? 3 : 1)); }

  /** Closest point of the network: {e, s, x, z, d}. opts.ok(edge) filters. Service roads count as 8 m further away. */
  nearest(x, z, ok) {
    let best = null, bd = 1e12;
    for (const e of this.world.edges) { if (ok && !ok(e)) continue; const pen = e.cls === 'service' || e.priv ? 8 : 0;
      for (let i = 0; i < e.n - 1; i++) { const dx = e.x[i + 1] - e.x[i], dz = e.z[i + 1] - e.z[i], L = dx * dx + dz * dz || 1e-6, t = clamp(((x - e.x[i]) * dx + (z - e.z[i]) * dz) / L, 0, 1), px = e.x[i] + dx * t, pz = e.z[i] + dz * t, d = Math.hypot(px - x, pz - z);
        if (d + pen < bd) { bd = d + pen; best = { e, s: e.s[i] + t * Math.sqrt(L), x: px, z: pz, d }; } } }
    return best;
  }
  /** Waypoint -> point on the network. Names repeat between villages, so the one closest to `prev` wins; the point is the middle of that street. */
  resolve(wp, prev = [0, 0]) {
    if (Array.isArray(wp)) return this.nearest(wp[0], wp[1]);
    const name = wp.st || wp, near = wp.near || prev, all = this.world.edges.filter(e => e.name === name); if (!all.length) throw new Error('No street called ' + name);
    const seed = this.nearest(near[0], near[1], e => e.name === name).e, set = new Set([seed]), q = [seed];
    while (q.length) { const e = q.pop(); for (const n of [e.a, e.b]) for (const id of this.world.nodes[n].edges) { const o = this.world.edges[id]; if (o.name === name && !set.has(o)) { set.add(o); q.push(o); } } }
    if (wp.near) return this.nearest(near[0], near[1], e => set.has(e));
    let sx = 0, sz = 0, L = 0; for (const e of set) { sx += (e.x[0] + e.x[e.n - 1]) / 2 * e.len; sz += (e.z[0] + e.z[e.n - 1]) / 2 * e.len; L += e.len; }
    return this.nearest(sx / L, sz / L, e => set.has(e));
  }

  _turn(de, e2, dir2) { // metres-equivalent cost of the corner between two directed edges
    const E = this.world.edges, a = E[de >> 1], n = a.n, [x0, z0] = de & 1 ? [a.x[1] - a.x[0], a.z[1] - a.z[0]] : [a.x[n - 2] - a.x[n - 1], a.z[n - 2] - a.z[n - 1]];
    const m = e2.n, [x1, z1] = dir2 ? [e2.x[m - 2] - e2.x[m - 1], e2.z[m - 2] - e2.z[m - 1]] : [e2.x[1] - e2.x[0], e2.z[1] - e2.z[0]];
    const c = (x0 * x1 + z0 * z1) / (Math.hypot(x0, z0) * Math.hypot(x1, z1) || 1); // 1 = doubling back, -1 = straight on
    return c > .9 ? 400 : (c + 1) * 9;
  }
  /** A* from (edge, s, dir) to a point on an edge. Returns [cost, path] for arriving in direction 0 and 1. */
  _astar(from, dir, to, oneway) {
    const { edges: E, nodes: N } = this.world, g = new Map(), prev = new Map(), done = new Set(), h = new Heap(), out = [null, null], tx = to.x, tz = to.z, f = this.f;
    const hx = n => Math.hypot(N[n].x - tx, N[n].z - tz), start = from.e.id * 2 + dir;
    if (from.e === to.e && (dir ? to.s <= from.s : to.s >= from.s)) out[dir] = [Math.abs(to.s - from.s) * f[from.e.id], [start]];
    const g0 = (dir ? from.s : from.e.len - from.s) * f[from.e.id], S = -1 - start; g.set(S, g0); h.push(g0 + hx(dir ? from.e.a : from.e.b), S); let limit = out[dir] ? out[dir][0] + 2500 : 1e12;
    while (h.size) {
      const v = h.pop(); if (done.has(v)) continue; done.add(v); const de = v < 0 ? -1 - v : v, gv = g.get(v); if (gv > limit) break;
      const e = E[de >> 1], node = de & 1 ? e.a : e.b;
      for (const id of N[node].edges) { const o = E[id];
        for (let d2 = 0; d2 < 2; d2++) { if ((d2 ? o.b : o.a) !== node || (d2 && oneway && o.oneway)) continue;
          const k = id * 2 + d2, turn = id === de >> 1 && d2 !== (de & 1) ? UTURN : this._turn(de, o, d2);
          if (o === to.e) { const c = gv + turn + (d2 ? o.len - to.s : to.s) * f[id]; if (!out[d2] || c < out[d2][0]) { const p = [k]; for (let q = v; q !== undefined; q = prev.get(q)) p.push(q < 0 ? -1 - q : q); out[d2] = [c, p.reverse()]; limit = Math.min(limit, c + 2500); } }
          const c = gv + turn + o.len * f[id]; if (c < (g.get(k) ?? 1e12)) { g.set(k, c); prev.set(k, v); done.delete(k); h.push(c + hx(d2 ? o.a : o.b), k); } } }
    }
    return out;
  }

  /** Shortest legal drive through all waypoints. Picks the travel direction at every waypoint so the car never has to turn round. */
  path(waypoints, { closed = false, oneway = true } = {}) {
    let prev; const W = waypoints.map(w => { const p = this.resolve(w, prev); prev = [p.x, p.z]; return p; }); if (closed) W.push(W[0]);
    let best = null; const memo = new Map(), leg = (i, d) => memo.get(i * 2 + d) || memo.set(i * 2 + d, this._astar(W[i], d, W[i + 1], oneway)).get(i * 2 + d);
    for (const d0 of closed ? [0, 1] : [2]) { // circuits must arrive back in the direction they left
      let cur = [0, 1].map(d => (d0 === 2 || d === d0) && !(d && oneway && W[0].e.oneway) ? { c: 0, legs: [] } : null);
      for (let i = 0; i < W.length - 1; i++) { const nx = [null, null]; for (let d = 0; d < 2; d++) if (cur[d]) leg(i, d).forEach((r, t) => { if (r && (!nx[t] || cur[d].c + r[0] < nx[t].c)) nx[t] = { c: cur[d].c + r[0], legs: [...cur[d].legs, r[1]] }; }); cur = nx; }
      for (let d = 0; d < 2; d++) if (cur[d] && (d0 === 2 || d === d0) && (!best || cur[d].c < best.c)) best = cur[d];
    }
    if (!best) return null;
    const parts = []; best.legs.forEach((p, i) => p.forEach((de, j) => { // directed edges -> pieces of road
      const e = this.world.edges[de >> 1], rev = de & 1, a = j ? (rev ? e.len : 0) : W[i].s, b = j < p.length - 1 ? (rev ? 0 : e.len) : W[i + 1].s, l = parts[parts.length - 1];
      if (l && !j && l.e === e && l.rev === rev) l.b = b; else parts.push({ e, rev, a, b }); }));
    return new Route(this.world, parts, closed);
  }
  event(ev) { let r = this.cache.get(ev.id); if (!r && ev.waypoints) { r = this.path(ev.waypoints, { closed: ev.type === 'circuit' || !!ev.closed, oneway: ev.oneway !== false }); if (r) r.name = ev.name; this.cache.set(ev.id, r); } return r; }

  /** Dijkstra outwards from a point until pred(edge) holds. */
  toNearest(x, z, pred, max = 40000) {
    const s = this.nearest(x, z), { edges: E, nodes: N } = this.world, g = new Map([[s.e.a, s.s], [s.e.b, s.e.len - s.s]]), prev = new Map(), h = new Heap(), done = new Set(); if (pred(s.e)) return { dist: s.d, edge: s.e, pts: [[x, z], [s.x, s.z]] };
    for (const [n, d] of g) h.push(d, n);
    while (h.size) { const n = h.pop(); if (done.has(n)) continue; done.add(n); const d = g.get(n); if (d > max) break;
      for (const id of N[n].edges) { const o = E[id], m = o.a === n ? o.b : o.a;
        if (pred(o)) { const chain = [id]; for (let q = n; prev.has(q); q = prev.get(q)[1]) chain.push(prev.get(q)[0]); const pts = [[x, z]]; let at = prev.size ? null : n, node = n; // rebuild from the start
          const nodes = [n]; for (let q = n; prev.has(q); q = prev.get(q)[1]) nodes.push(prev.get(q)[1]); nodes.reverse(); const f0 = nodes[0], up = f0 === s.e.a; for (let i = up ? s.e.n - 1 : 0; up ? i >= 0 : i < s.e.n; up ? i-- : i++) if (up ? s.e.s[i] < s.s : s.e.s[i] > s.s) pts.push([s.e.x[i], s.e.z[i]]);
          chain.reverse().forEach((eid, i) => { const q = E[eid], fw = q.a === nodes[i]; for (let j = 0; j < q.n; j++) { const v = fw ? j : q.n - 1 - j; pts.push([q.x[v], q.z[v]]); } }); return { dist: d + s.d, edge: o, pts }; }
        const c = d + o.len * (o.priv ? 2 : 1); if (c < (g.get(m) ?? 1e12)) { g.set(m, c); prev.set(m, [id, n]); h.push(c, m); } } }
    return null;
  }
  /** Set of edge ids that can be driven to from a point (one-way streets ignored). */
  reachable(x, z) { const { edges: E, nodes: N } = this.world, s = this.nearest(x, z).e, seen = new Set([s.a]), q = [s.a], out = new Set(); while (q.length) for (const id of N[q.pop()].edges) { out.add(id); for (const m of [E[id].a, E[id].b]) if (!seen.has(m)) { seen.add(m); q.push(m); } } return out; }
}

export class Route {
  constructor(world, parts, closed) {
    this.closed = closed; this.parts = parts; const raw = [], streets = []; let uturns = 0;
    parts.forEach((p, i) => { const { e, rev, a, b } = p, q = parts[i - 1]; if (q && q.e === e && q.rev !== rev) uturns++;
      const put = s => { let k = 0; while (k < e.n - 2 && e.s[k + 1] < s) k++; const t = (s - e.s[k]) / (e.s[k + 1] - e.s[k] || 1), L = raw[raw.length - 1], x = e.x[k] + (e.x[k + 1] - e.x[k]) * t, z = e.z[k] + (e.z[k + 1] - e.z[k]) * t; if (L && Math.hypot(L.x - x, L.z - z) < .05) { L.e2 = e; return; } raw.push({ x, z, y: e.y[k] + (e.y[k + 1] - e.y[k]) * t, e }); };
      put(a); if (rev) { for (let k = e.n - 1; k >= 0; k--) if (e.s[k] < a && e.s[k] > b) put(e.s[k]); } else for (let k = 0; k < e.n; k++) if (e.s[k] > a && e.s[k] < b) put(e.s[k]); put(b);
      const l = streets[streets.length - 1]; if (e.name && Math.abs(a - b) > 3) { if (l && l[0] === e.name) l[1] += Math.abs(a - b); else streets.push([e.name, Math.abs(a - b)]); } });
    this.uturns = uturns; this.streets = []; for (const [n, l] of streets) if (l > 14 && this.streets[this.streets.length - 1] !== n) this.streets.push(n);
    // even spacing
    let L = 0; const S = raw.map((p, i) => L += i ? Math.hypot(p.x - raw[i - 1].x, p.z - raw[i - 1].z) : 0), n = Math.max(4, Math.round(L / STEP)), m = closed ? n : n + 1, C = [];
    for (let i = 0, k = 0; i < m; i++) { const s = L * i / n; while (k < raw.length - 2 && S[k + 1] < s) k++; const a = raw[k], b = raw[k + 1], t = (s - S[k]) / (S[k + 1] - S[k] || 1), e = a.e2 || a.e; C.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: a.y + (b.y - a.y) * t, e }); }
    const hw = C.map(c => c.e.hw), gentle = relax(C, hw.map(h => Math.min(1.1, h * .4)), closed, [2, 1], 12), racing = relax(C, hw.map(h => Math.max(.25, h - 1.3)), closed, [8, 4, 2, 1], 30);
    let s = 0; const P = this.pts = gentle.map((p, i) => { if (i) s += Math.hypot(p.x - gentle[i - 1].x, p.z - gentle[i - 1].z); return { x: p.x, y: C[i].y, z: p.z, s, hw: hw[i], surf: C[i].e.surf, edge: C[i].e, yaw: 0, k: 0, lo: 0 }; });
    this.length = closed ? s + Math.hypot(P[0].x - P[m - 1].x, P[0].z - P[m - 1].z) : s;
    const at = i => closed ? (i + m) % m : clamp(i, 0, m - 1);
    P.forEach((p, i) => { const a = P[at(i - 1)], b = P[at(i + 1)]; p.yaw = Math.atan2(b.x - a.x, a.z - b.z); p.lo = (racing[i].x - p.x) * Math.cos(p.yaw) + (racing[i].z - p.z) * Math.sin(p.yaw); });
    const curv = (Q, i) => { const a = Q[at(i - 2)], b = Q[i], c = Q[at(i + 2)], ux = b.x - a.x, uz = b.z - a.z, vx = c.x - b.x, vz = c.z - b.z, d = Math.hypot(ux, uz) * Math.hypot(vx, vz) * Math.hypot(c.x - a.x, c.z - a.z); return d > .01 ? 2 * (ux * vz - uz * vx) / d : 0; };
    P.forEach((p, i) => { p.k = curv(racing, i); p.kc = curv(P, i); });
    for (const f of ['k', 'kc']) { const v = P.map((p, i) => (P[at(i - 1)][f] + 2 * p[f] + P[at(i + 1)][f]) / 4); P.forEach((p, i) => { p[f] = v[i]; }); }
    this.startS = closed ? 0 : Math.min(55, this.length * .1); this.finishS = closed ? this.length : this.length - Math.min(60, this.length * .06); this.raceLen = this.finishS - this.startS;
  }
  norm(s) { return this.closed ? ((s % this.length) + this.length) % this.length : clamp(s, 0, this.length); }
  index(s) { const P = this.pts, n = P.length; s = this.norm(s); let i = Math.min(n - 1, Math.floor(s / this.length * n)); while (i > 0 && P[i].s > s) i--; while (i < n - 1 && P[i + 1].s <= s) i++; return i; }
  /** Interpolated point at distance s (wraps on circuits; runs straight on past the ends of a stage). */
  at(s, o = {}) {
    const P = this.pts, n = P.length, i = this.index(s), a = P[i], b = P[i + 1 < n ? i + 1 : this.closed ? 0 : i], q = this.norm(s), l = (i + 1 < n ? b.s : this.length) - a.s, t = l > .001 ? (q - a.s) / l : 0;
    o.i = i; o.x = a.x + (b.x - a.x) * t; o.y = a.y + (b.y - a.y) * t; o.z = a.z + (b.z - a.z) * t; o.yaw = a.yaw + wrap(b.yaw - a.yaw) * t; o.k = a.k + (b.k - a.k) * t; o.lo = a.lo + (b.lo - a.lo) * t; o.hw = a.hw + (b.hw - a.hw) * t; o.surf = a.surf; o.edge = a.edge; o.s = q;
    if (!this.closed && s !== q) { o.x += Math.sin(o.yaw) * (s - q); o.z -= Math.cos(o.yaw) * (s - q); } return o;
  }
  /** Progress of a point. With hintS only [hint-back, hint+ahead] is searched, so routes may cross or double back on themselves. */
  locate(x, z, hintS, back = 60, ahead = 120, o = {}) {
    const P = this.pts, n = P.length, h = this.length / n; let i0 = 0, cnt = n; if (hintS !== undefined) { i0 = this.index(hintS) - Math.ceil(back / h); cnt = Math.min(n, Math.ceil((back + ahead) / h)); }
    let bd = 1e18; o.d = 1e9;
    for (let c = 0; c < cnt; c++) { let i = i0 + c; if (this.closed) i = (i + n) % n; else if (i < 0 || i >= n - 1) continue; const a = P[i], b = P[(i + 1) % n], dx = b.x - a.x, dz = b.z - a.z, L = dx * dx + dz * dz || 1e-6, t = clamp(((x - a.x) * dx + (z - a.z) * dz) / L, 0, 1), ex = x - a.x - dx * t, ez = z - a.z - dz * t, d = ex * ex + ez * ez;
      if (d < bd) { bd = d; o.i = i; o.s = a.s + t * Math.sqrt(L); o.d = Math.sqrt(d); o.lat = (dx * ez - dz * ex > 0 ? 1 : -1) * o.d; o.yaw = a.yaw; o.hw = a.hw; o.px = a.x + dx * t; o.pz = a.z + dz * t; } }
    return o;
  }

  /** Pace notes: corners, crests, junctions onto another surface. */
  get notes() {
    if (this._notes) return this._notes; const P = this.pts, n = P.length, out = [], T = 1 / 170, h = this.length / n;
    for (let i = 0; i < n; i++) { if (Math.abs(P[i].kc) < T) continue; const sg = Math.sign(P[i].kc); let j = i, gap = 0, ang = 0, mk = 0, end = i; // one corner = a run of same-sign curvature
      for (; j < n; j++) { const k = P[j].kc * sg; if (k > T) { ang += k * h; mk = Math.max(mk, k); end = j; gap = 0; } else if (k < -T || ++gap * h > 9) break; }
      const deg = ang * 57.3, R = 1 / mk; if (deg > 13) { const dir = sg > 0 ? 'right' : 'left', len = (end - i) * h, hair = deg > 135 && R < 20, sq = !hair && deg > 62 && deg < 125 && R < 13;
        const grade = R < 11 ? 1 : R < 19 ? 2 : R < 34 ? 3 : R < 58 ? 4 : R < 95 ? 5 : 6; out.push({ s: P[i].s, end: P[end].s, kind: hair ? 'hairpin' : sq ? 'square' : 'turn', dir, grade, deg: Math.round(deg), r: R, text: hair ? `hairpin ${dir}` : sq ? `square ${dir}` : `${dir} ${grade}${len > 75 ? ' long' : ''}` }); }
      i = Math.max(i, end); }
    const on = { gravel: 'onto gravel', dirt: 'onto dirt', asphalt: 'onto tarmac', paving: 'onto cobbles' };
    for (let i = 1; i < n; i++) if (P[i].surf !== P[i - 1].surf && on[P[i].surf]) out.push({ s: P[i].s, end: P[i].s + 20, kind: 'surface', dir: '', grade: 0, surf: P[i].surf, text: on[P[i].surf] });
    const w = Math.round(15 / h); let last = -1e9; for (let i = w; i < n - w; i++) { const c = (P[i + w].y - 2 * P[i].y + P[i - w].y); if (c < -1.15 && P[i].s - last > 120 && c <= P[i + 1].y - 2 * P[i].y + P[i - 1].y) { last = P[i].s; out.push({ s: P[i].s, end: P[i].s + 15, kind: 'crest', dir: '', grade: 0, text: 'crest' }); } }
    for (let i = 1; i < n; i++) if (P[i].edge.bridge && !P[i - 1].edge.bridge) out.push({ s: P[i].s, end: P[i].s + 10, kind: 'bridge', dir: '', grade: 0, text: 'over bridge' });
    return this._notes = out.sort((a, b) => a.s - b.s);
  }
  /** Next note ahead of s within `within` metres, plus the one it runs into: {note, dist, next} */
  nextNote(s, within = 140) { const N = this.notes; if (!N.length) return null; const q = this.norm(s); for (let k = 0; k < 2; k++) for (let i = 0; i < N.length; i++) { const d = N[i].s + k * this.length - q; if (d > -4) { if (d > within || (k && !this.closed)) return null; const x = N[i + 1]; return { note: N[i], dist: Math.max(0, d), next: x && x.s - N[i].end < 40 ? x : null }; } } return null; }
  /** Good places for gantries: straight, wide enough, evenly spread. */
  checkpoints(gap = 620) { const a = this.startS, L = this.raceLen, n = Math.max(L > 500 ? 1 : 0, Math.round(L / gap) - 1), out = []; for (let c = 1; c <= n; c++) { const want = a + L * c / (n + 1), r = L / (n + 1) * .35; let best = want, bs = 1e9; for (let s = want - r; s <= want + r; s += 6) { let k = 0; for (let j = -4; j <= 4; j++) k += Math.abs(this.pts[this.index(s + j * 6)].kc); const p = this.pts[this.index(s)], q = k * 40 + Math.abs(s - want) / r + (p.hw < 2.2 ? 1.5 : 0) + (p.edge.bridge ? 4 : 0); if (q < bs) { bs = q; best = s; } } out.push(this.norm(best)); } return out; }
}

/** Bend-minimising relaxation: each point may move at most lim[i] from where the road centre is. */
function relax(C, lim, closed, strides, iters) {
  const n = C.length, X = Float64Array.from(C, c => c.x), Z = Float64Array.from(C, c => c.z), ix = i => closed ? (i + n * 8) % n : i < 0 ? 0 : i >= n ? n - 1 : i;
  for (const k of strides) for (let it = 0; it < iters; it++) for (let q = 0; q < n; q++) { const i = it & 1 ? n - 1 - q : q; if (!closed && (i < 1 || i > n - 2)) continue; const a = ix(i - k), b = ix(i + k), c = ix(i - 2 * k), d = ix(i + 2 * k);
    let x = (4 * (X[a] + X[b]) - X[c] - X[d]) / 6 - C[i].x, z = (4 * (Z[a] + Z[b]) - Z[c] - Z[d]) / 6 - C[i].z; const l = Math.hypot(x, z), m = lim[i]; if (l > m) { x *= m / l; z *= m / l; } X[i] = C[i].x + x; Z[i] = C[i].z + z; }
  return C.map((c, i) => ({ x: X[i], z: Z[i] }));
}

// ---- how fast can a rally car take it ----------------------------------------------------------------
export const GRIP = { asphalt: 1, paving: .85, pavement: .85, gravel: .64, dirt: .6, grass: .5, soil: .42, water: .3 };
/** Speed (m/s) at every route point, limited by grip in corners, braking and power. */
export function speedProfile(route, { grip = .98, top = 47, power = 260, brake = .8 } = {}) {
  const P = route.pts, n = P.length, h = route.length / n, v = new Float32Array(n), mu = i => (GRIP[P[i].surf] || .6) * grip * 9.81;
  for (let i = 0; i < n; i++) v[i] = Math.min(top, P[i].hw < 1.8 ? 25 : P[i].hw < 2.3 ? 34 : P[i].hw < 2.8 ? 40 : 99, Math.sqrt(mu(i) / Math.max(1e-4, Math.abs(P[i].k))));
  const laps = route.closed ? 2 : 1;
  for (let q = laps * n - 2; q >= 0; q--) { const i = q % n, j = (i + 1) % n; v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * mu(i) * brake * h)); }
  for (let q = 1; q < laps * n; q++) { const i = q % n, j = (i + n - 1) % n; v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * h * Math.min(mu(j) * .62, power / Math.max(8, v[j])))); }
  return v;
}
/** Seconds for a clean, quick run from a standing start. */
export function estimate(route, laps = 1, opts) { const v = speedProfile(route, opts), P = route.pts, n = P.length, h = route.length / n; let t = 2.2; for (let l = 0; l < laps; l++) for (let i = 0; i < n; i++) if (P[i].s >= route.startS && P[i].s <= route.finishS) t += h / Math.max(4, v[i]); return t; }

// ---- events --------------------------------------------------------------------------------------------
// type: circuit (rivals, laps, medal = finishing place) · stage (A to B, medal = time) · drift (medal = points) · chase (catch the hare; medal = seconds until caught) · everystreet
// cars = number of rivals. targets: seconds, or points for drift, or streets for everystreet. reward = credits for gold (silver 60%, bronze 35%).
export const EVENTS = [
  { id: 'barn', name: 'Barn Close & Curriott Hill', blurb: 'Down Barn Street, through Barn Close, past Curriott Hill Farm and flat out up the green lane. Home by Hewish Lane.', type: 'circuit', laps: 2, cars: 5, weather: 'sunny', reward: 3000, oneway: false,
    waypoints: [[-240, 185], [-336, 480], [-341, 590], [-520, 745], [-840, 640], [-800, 340], [-250, 54]], must: ['Barn Street', 'Barn Close', 'Curriott Hill', 'Hewish Lane'], targets: { gold: 190, silver: 210, bronze: 250 } },
  { id: 'greenlane', name: 'Curriott Hill Green Lane', blurb: 'The short one: mud, hedges and Lyme Road, with Curriott Hill Road to finish. Three laps, no mercy.', type: 'circuit', laps: 3, cars: 4, weather: 'overcast', reward: 2500,
    waypoints: [[-341, 590], [-520, 745], [-560, 955], [-290, 815], 'Curriott Hill Road'], must: ['Curriott Hill', 'Lyme Road', 'Curriott Hill Road'], targets: { gold: 200, silver: 222, bronze: 265 } },
  { id: 'market', name: 'Market Square Circuit', blurb: 'Round the houses: Market Street, West Street, Gouldsbrook Terrace and back past St Bartholomew\'s church.', type: 'circuit', laps: 5, cars: 5, weather: 'golden', reward: 2500,
    waypoints: [[40, -40], [-20, 79], [-140, 2], [-78, -48], [-20, -93]], must: ['Market Street', 'West Street', 'Church Street'], targets: { gold: 175, silver: 193, bronze: 230 } },
  { id: 'chiselborough', name: 'Crewkerne to Chiselborough', blurb: 'From Market Square through Merriott, past Bowden\'s Riding School, to a lap of the village.', type: 'stage', laps: 1, cars: 4, weather: 'sunny', reward: 5000,
    waypoints: [[57, -150], [70, -640], [240, -1600], 'Shiremoor Hill', [2050, -4870], [2300, -4850], [2600, -5005], [2860, -5290], [2940, -5210], [2985, -5035], [2800, -4900], [2630, -4880]], must: ['North Street', 'Merriott Road', 'Cat Street', 'Church Lane', 'New Road', 'East Street', 'Skillgate Lane'], targets: { gold: 300, silver: 330, bronze: 390 } },
  { id: 'chislanes', name: 'Chiselborough Lanes', blurb: 'Cat Street, North Street, New Road and Skillgate Lane. Stone walls, no run-off, hardly wide enough for two.', type: 'circuit', laps: 3, cars: 4, weather: 'golden', reward: 3000,
    waypoints: [[2600, -5005], [2800, -5130], [2860, -5290], [2940, -5210], [2985, -5035], [2800, -4900], [2630, -4880]], must: ['Cat Street', 'Church Lane', 'North Street', 'New Road', 'East Street', 'Skillgate Lane', 'Behind Butts'], targets: { gold: 295, silver: 325, bronze: 385 } },
  { id: 'hinton', name: 'Hinton St George Loop', blurb: 'Fast lanes between Merriott and the thatch of Hinton St George, with the long climb by Poples Well.', type: 'circuit', laps: 1, cars: 5, weather: 'sunny', reward: 4000,
    waypoints: [[-1300, -2965], [-500, -2900], 'Moorlands Road', [-1500, -2060], [-1770, -2650]], must: ['Merriott Road', 'South Street', 'Poples Well'], targets: { gold: 202, silver: 224, bronze: 266 } },
  { id: 'severalls', name: 'Severalls Estate Drift', blurb: 'Lang Road, Langmead Road, Severalls Park Avenue. Every junction is a scoring zone. Mind the wheelie bins.', type: 'drift', laps: 2, cars: 0, weather: 'golden', reward: 2500, closed: true,
    waypoints: [[0, 533], [200, 640], [140, 752], [20, 815], [-55, 700]], must: ['Severalls Park Avenue', 'Langmead Road', 'Lang Road'], targets: { gold: 9000, silver: 6000, bronze: 3000 } },
  { id: 'station', name: 'Station Road to Misterton', blurb: 'South Street, down past the station and into Misterton on the main road. Quick, open and over in a flash.', type: 'stage', laps: 1, cars: 5, weather: 'overcast', reward: 2500,
    waypoints: [[60, 58], [600, 350], [1160, 720], [1450, 1440], [2100, 1410]], must: ['South Street', 'Station Road', 'Middle Street', 'Silver Street'], targets: { gold: 95, silver: 106, bronze: 126 } },
  { id: 'winyards', name: 'Winyard\'s Gap Hill Climb', blurb: 'From South Perrott to the gap in the ridge, then left up the narrow lane over Penney\'s Hill to Chedington.', type: 'stage', laps: 1, cars: 3, weather: 'sunny', reward: 3500,
    waypoints: [[3060, 2912], [4500, 3050], [5040, 3600], [4882, 4150]], must: [], targets: { gold: 92, silver: 102, bronze: 122 } },
  { id: 'hare', name: 'The Hewish Hare', blurb: 'He has a head start down Hewish Lane and knows every bend to Woolminstone. Get on his bumper and stay there.', type: 'chase', laps: 1, cars: 1, weather: 'golden', reward: 3750,
    waypoints: [[-540, 90], [-1500, 700], [-2100, 1050], [-2990, 1560], [-1700, 1700], [-560, 1115], [-240, 755]], must: ['Hewish Lane', 'Lyme Road'], targets: { gold: 90, silver: 150, bronze: 240 } },
  { id: 'windwhistle', name: 'Windwhistle Dash', blurb: 'The old A30 along the ridge to Windwhistle. Long sight lines, big speed, crosswind.', type: 'stage', laps: 1, cars: 5, weather: 'golden', reward: 3750,
    waypoints: [[-380, 30], [-3000, -330], [-5300, 40]], must: ['Chard Road'], targets: { gold: 128, silver: 142, bronze: 170 } },
  { id: 'quarry', name: 'Butts Quarry Slide', blurb: 'Yeovil Road, then loose stone all the way round the quarry and back past Easthams. Points for sideways.', type: 'drift', laps: 2, cars: 0, weather: 'overcast', reward: 3000, closed: true,
    waypoints: [[1091, -383], [1300, -278], [1480, -600], [1300, -755]], must: ['Butts Quarry Lane'], targets: { gold: 14000, silver: 9000, bronze: 5000 } },
  { id: 'tuncombe', name: 'Tuncombe Lane Rally', blurb: 'Gravel on one side of the hill, dirt on the other and Hinton Road in between. Bring the wide tyres.', type: 'circuit', laps: 2, cars: 4, weather: 'overcast', reward: 3500,
    waypoints: [[-700, -350], [-600, -860], [-800, -830], [-950, -600], [-1050, -380]], must: ['Tuncombe Lane'], targets: { gold: 272, silver: 300, bronze: 360 } },
  { id: 'tour', name: 'Five Mile Grand Tour', blurb: 'All the way round: Hinton, Chiselborough, Haselbury, the Perrotts, Mosterton, Drimpton and home up Lyme Road.', type: 'stage', laps: 1, cars: 5, weather: 'sunny', reward: 12500,
    waypoints: [[57, -150], [-600, -860], [-1770, -2650], [-1300, -2965], [1100, -2900], [2050, -4870], [2600, -5005], [2985, -5035], [2800, -4900], [2850, -4200], [3126, -1094], [3416, 128], [3218, 2911], [1652, 4257], [-2177, 4613], [-2482, 3073], [-560, 1115], [-30, 420], [22, 200]], must: ['Cat Street', 'Lyme Road'], targets: { gold: 1230, silver: 1360, bronze: 1620 } },
  { id: 'every', name: 'Every Street in Crewkerne', blurb: 'All 137 of them, in any order, in your own time. Then Chiselborough.', type: 'everystreet', laps: 0, cars: 0, weather: 'sunny', reward: 40000, targets: { gold: 137, silver: 90, bronze: 40 } },
];
