// World data + ground queries. Metres; x east, z SOUTH, y up; origin = Crewkerne Market Square area.
export const CHUNK = 256, LAT = 4, LN = CHUNK / LAT + 1;
const CELL = 32, PAD = 14;
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class World {
  static async load(base = './data/', progress = () => {}) {
    const names = ['meta', 'roads', 'buildings', 'land']; let done = 0;
    const tick = v => { progress(++done / 6); return v; };
    const js = await Promise.all(names.map(n => fetch(base + n + '.json').then(r => r.json()).then(tick)));
    const style = await fetch(base + 'style.json').then(r => r.ok ? r.json() : {}).catch(() => ({}));
    const blob = await fetch(base + 'height.png').then(r => r.blob());
    const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(bmp, 0, 0); const px = g.getImageData(0, 0, bmp.width, bmp.height).data; tick();
    const w = new World(); w.meta = js[0]; w.style = style; w.buildings = js[2]; w.land = js[3];
    const n = w.n = js[0].n; w.H = new Float32Array(n * n);
    for (let i = 0; i < n * n; i++) w.H[i] = (px[i * 4] * 256 + px[i * 4 + 1]) * js[0].hscale + js[0].hbase;
    w._roads(js[1]); w._areas(); tick(); return w;
  }

  // ---- terrain -------------------------------------------------------------------------------
  baseHeight(x, z) { // bicubic, so hills are smooth
    const n = this.n, g = this.meta.grid, h = this.meta.half, fx = (x + h) / g, fz = (z + h) / g;
    const ix = Math.min(n - 3, Math.max(1, Math.floor(fx))), iz = Math.min(n - 3, Math.max(1, Math.floor(fz)));
    const tx = Math.min(1, Math.max(0, fx - ix)), tz = Math.min(1, Math.max(0, fz - iz)), H = this.H;
    const cr = (a, b, c, d, t) => b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    const row = k => { const o = (iz + k) * n + ix; return cr(H[o - 1], H[o], H[o + 1], H[o + 2], tx); };
    return cr(row(-1), row(0), row(1), row(2), tz);
  }

  _roads(d) {
    this.nodes = d.nodes.map(([x, z, y]) => ({ x: x / 10, z: z / 10, y: y / 100, edges: [] }));
    this.edges = d.edges.map((e, id) => {
      const n = e.p.length / 2, x = new Float32Array(n), z = new Float32Array(n), y = Float32Array.from(e.y, v => v / 100), s = new Float32Array(n);
      for (let i = 0; i < n; i++) { x[i] = e.p[2 * i] / 10; z[i] = e.p[2 * i + 1] / 10; if (i) s[i] = s[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]); }
      const E = { id, name: e.n || '', ref: e.r || '', cls: e.c, surf: e.s || 'asphalt', a: e.a, b: e.b, oneway: e.ow || 0, bridge: !!e.br, town: !!e.t, mph: e.sp || 0, parish: !!e.par, priv: !!e.ac, w: e.w, hw: e.w / 2, n, x, z, y, s, len: s[n - 1] };
      this.nodes[e.a].edges.push(id); this.nodes[e.b].edges.push(id); return E;
    });
    let N = 0; for (const e of this.edges) N += e.n - 1;
    const S = this.seg = { e: new Int32Array(N), i: new Int32Array(N) }; let k = 0;
    const gw = this.gw = Math.ceil(2 * this.meta.half / CELL) + 1, cnt = new Int32Array(gw * gw + 1), half = this.meta.half;
    const cells = (q, f) => { const e = this.edges[S.e[q]], i = S.i[q], p = PAD + e.hw, c = v => Math.min(gw - 1, Math.max(0, Math.floor((v + half) / CELL)));
      const x0 = c(Math.min(e.x[i], e.x[i + 1]) - p), x1 = c(Math.max(e.x[i], e.x[i + 1]) + p), z0 = c(Math.min(e.z[i], e.z[i + 1]) - p), z1 = c(Math.max(e.z[i], e.z[i + 1]) + p);
      for (let a = z0; a <= z1; a++) for (let b = x0; b <= x1; b++) f(a * gw + b); };
    for (const e of this.edges) for (let i = 0; i < e.n - 1; i++) { S.e[k] = e.id; S.i[k++] = i; }
    for (let q = 0; q < N; q++) cells(q, c => cnt[c + 1]++);
    for (let c = 0; c < gw * gw; c++) cnt[c + 1] += cnt[c];
    const list = this.cellList = new Int32Array(cnt[gw * gw]), pos = cnt.slice(); this.cellStart = cnt;
    for (let q = 0; q < N; q++) cells(q, c => { list[pos[c]++] = q; });
    this._q = []; this._q2 = []; this._lat = new Map();
  }

  /** All roads near a point: array of {e, i, t, d (m from centre line), side (-1 left/+1 right of a->b), y}, nearest segment per edge.
   *  Reused between calls: copy what you keep. Only roads within ~14 m of their kerb are found. */
  roadsNear(x, z) {
    const gw = this.gw, half = this.meta.half, cx = Math.floor((x + half) / CELL), cz = Math.floor((z + half) / CELL), out = this._q; let n = 0;
    if (cx < 0 || cz < 0 || cx >= gw || cz >= gw) { out.length = 0; return out; }
    const c = cz * gw + cx;
    for (let k = this.cellStart[c]; k < this.cellStart[c + 1]; k++) {
      const q = this.cellList[k], id = this.seg.e[q], i = this.seg.i[q], e = this.edges[id];
      const ax = e.x[i], az = e.z[i], dx = e.x[i + 1] - ax, dz = e.z[i + 1] - az, L = dx * dx + dz * dz || 1e-6;
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / L)), ex = x - ax - dx * t, ez = z - az - dz * t, d = Math.sqrt(ex * ex + ez * ez);
      if (d > e.hw + PAD) continue;
      let r = null; for (let j = 0; j < n; j++) if (out[j].e === e) { r = out[j]; break; }
      if (r) { if (d >= r.d) continue; } else { r = out[n] || (out[n] = {}); n++; }
      r.e = e; r.i = i; r.t = t; r.d = d; r.side = dx * ez - dz * ex > 0 ? 1 : -1; r.y = e.y[i] + (e.y[i + 1] - e.y[i]) * t;
    }
    if (out.length > n) out.length = n; return out;
  }

  /** Terrain height with road cuttings/embankments applied (sits just under the tarmac on roads).
   *  Has its own list for roadsNear: it can run in the middle of someone else's roadsNear loop. */
  carved(x, z) {
    const b = this.baseHeight(x, z), q0 = this._q; this._q = this._q2; const rs = this.roadsNear(x, z); this._q = q0; let wm = 0, sw = 0, sy = 0, low = 0;
    for (const r of rs) { if (r.e.bridge) continue; const k = r.d - r.e.hw, w = 1 - sm(2.6, 11, k); if (w <= 0) continue;
      const q = w * w / ((Math.max(0, k) + .4) ** 2); sw += q; sy += q * r.y; if (w > wm) wm = w; low = Math.max(low, 1 - sm(1.4, 2.6, k)); }
    return wm ? b + (sy / sw - b) * wm - .15 * low : b;
  }

  lattice(cx, cz) { // 65x65 heights every 4 m: the exact near-terrain mesh
    const key = cx * 1000 + cz; let a = this._lat.get(key); if (a) return a;
    a = new Float32Array(LN * LN); const x0 = cx * CHUNK, z0 = cz * CHUNK;
    for (let j = 0; j < LN; j++) for (let i = 0; i < LN; i++) a[j * LN + i] = this.carved(x0 + i * LAT, z0 + j * LAT);
    this._lat.set(key, a); if (this._lat.size > 160) this._lat.delete(this._lat.keys().next().value); return a;
  }
  /** Height of the drawn terrain mesh (no tarmac/pavement on top). */
  terrainY(x, z) {
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK), a = this.lattice(cx, cz), fx = (x - cx * CHUNK) / LAT, fz = (z - cz * CHUNK) / LAT;
    const i = Math.min(LN - 2, fx | 0), j = Math.min(LN - 2, fz | 0), u = fx - i, v = fz - j, o = j * LN + i;
    const h00 = a[o], h10 = a[o + 1], h01 = a[o + LN], h11 = a[o + LN + 1];
    return u + v <= 1 ? h00 + (h10 - h00) * u + (h01 - h00) * v : h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
  }

  /** Full ground query for driving. yHint (current height) picks between a bridge deck and the road below it.
   *  out: {y, surf, road (edge|null), d, side, kerb} surf: asphalt|gravel|dirt|grass|paving|pavement|soil|water */
  ground(x, z, yHint, out = {}) {
    const rs = this.roadsNear(x, z); let best = null, bk = 1e9, sw = 0, sy = 0;
    for (const r of rs) { const k = r.d - r.e.hw;
      if (r.e.bridge) { if (k > .3 || (yHint !== undefined && yHint < r.y - 2)) continue; }
      if (k < .2) { const q = 1 / (r.d + .3) ** 2; sw += q; sy += q * r.y; }
      if (k < bk) { bk = k; best = r; } }
    out.road = null; out.kerb = false; out.d = best ? best.d : 99; out.side = best ? best.side : 0;
    if (best && bk < .2) { out.y = sy / sw + .02; out.surf = best.e.surf; out.road = best.e; return out; }
    const ty = this.terrainY(x, z);
    if (best && bk < 1.8 && hasPavement(best.e)) { out.y = Math.max(ty, best.y + .11); out.surf = 'pavement'; out.kerb = true; out.near = best.e; return out; }
    out.y = best && bk < 1.6 ? best.y + (ty - best.y) * (bk / 1.6) : ty; if (this.special && (out.surf = this.special(x, z))) return out; const a = this.areaAt(x, z);
    out.surf = a === 'crop' || a === 'wood' || a === 'allot' ? 'soil' : a === 'yard' ? 'dirt' : a === 'carpark' || a === 'paved' ? 'asphalt' : a === 'water' ? 'water' : 'grass'; return out;
  }
  heightAt(x, z) { return this.ground(x, z, undefined, this._g || (this._g = {})).y; }
  normalAt(x, z, out) { const e = 1.2, h = (a, b) => this.heightAt(a, b); return out.set(h(x - e, z) - h(x + e, z), 2 * e, h(x, z - e) - h(x, z + e)).normalize(); }

  // ---- land cover ------------------------------------------------------------------------------
  _areas() {
    const G = 128, w = this.aw = Math.ceil(2 * this.meta.half / G) + 1, half = this.meta.half; this.areaCells = new Map();
    this.areas = this.land.areas.map((a, id) => { const p = Float32Array.from(a.p, v => v / 10); let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
      for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
      const A = { id, kind: a.k, p, x0, z0, x1, z1 };
      for (let j = Math.floor((z0 + half) / G); j <= Math.floor((z1 + half) / G); j++) for (let i = Math.floor((x0 + half) / G); i <= Math.floor((x1 + half) / G); i++) { const k = j * w + i; (this.areaCells.get(k) || this.areaCells.set(k, []).get(k)).push(A); }
      return A; }); // file order = paint order: later wins
    this.lines = this.land.lines.map(l => ({ kind: l.k, p: Float32Array.from(l.p, v => v / 10) }));
    this.bld = this.buildings.map((b, id) => { const p = Float32Array.from(b.p, v => v / 10); let cx = 0, cz = 0; for (let i = 0; i < p.length; i += 2) { cx += p[i]; cz += p[i + 1]; } const n = p.length / 2;
      return { id, p, cx: cx / n, cz: cz / n, y: b.y / 100, kind: b.k, street: b.st, name: b.n || '', levels: b.lv || 0, shop: b.sh || '', amenity: b.am || '' }; });
    const by = (list, xz) => { const m = new Map(); for (const o of list) { const [x, z] = xz(o), k = key(Math.floor(x / CHUNK), Math.floor(z / CHUNK)); (m.get(k) || m.set(k, []).get(k)).push(o); } return m; };
    this.bldByChunk = by(this.bld, b => [b.cx, b.cz]);
    this.treesByChunk = by(this.land.trees.map(t => ({ x: t[0] / 10, z: t[1] / 10, conifer: !!t[2] })), t => [t.x, t.z]);
    this.pointsByChunk = by(this.land.points.map(p => ({ ...p, x: p.x / 10, z: p.z / 10 })), p => [p.x, p.z]);
  }
  /** Is there a building wall within m metres (up to 8) of a point? */
  nearWall(x, z, m) { if (!this.wallCells) { this.wallCells = new Map(); for (const b of this.bld) { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < b.p.length; i += 2) { x0 = Math.min(x0, b.p[i]); x1 = Math.max(x1, b.p[i]); z0 = Math.min(z0, b.p[i + 1]); z1 = Math.max(z1, b.p[i + 1]); } for (let j = Math.floor((z0 - 8) / 32); j <= Math.floor((z1 + 8) / 32); j++) for (let i = Math.floor((x0 - 8) / 32); i <= Math.floor((x1 + 8) / 32); i++) { const k = key(i, j); (this.wallCells.get(k) || this.wallCells.set(k, []).get(k)).push(b.p); } } }
    for (const p of this.wallCells.get(key(Math.floor(x / 32), Math.floor(z / 32))) || []) for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const dx = p[i] - p[j], dz = p[i + 1] - p[j + 1], t = Math.min(1, Math.max(0, ((x - p[j]) * dx + (z - p[j + 1]) * dz) / (dx * dx + dz * dz || 1))); if (Math.hypot(x - p[j] - dx * t, z - p[j + 1] - dz * t) < m) return true; } return false; }
  /** Is this a narrow town street with paving, not grass, along it? */
  paved(e) { if (e.pvd !== undefined) return e.pvd; if (!e.town || e.surf !== 'asphalt' && e.surf !== 'paving') return e.pvd = false; let n = 0, y = 0; for (let i = 0; i < e.n - 1; i++) { const dx = e.x[i + 1] - e.x[i], dz = e.z[i + 1] - e.z[i], l = Math.hypot(dx, dz) || 1, o = (e.hw + 1.5) / l; for (const s of [-o, o]) { const k = this.areaAt((e.x[i] + e.x[i + 1]) / 2 - dz * s, (e.z[i] + e.z[i + 1]) / 2 + dx * s); n += l; if (k === 'paved' || k === 'yard' || k === 'carpark') y += l; } } return e.pvd = y > n * .45; }
  areasIn(x0, z0, x1, z1) { const G = 128, h = this.meta.half, s = new Set(); for (let j = Math.floor((z0 + h) / G); j <= Math.floor((z1 + h) / G); j++) for (let i = Math.floor((x0 + h) / G); i <= Math.floor((x1 + h) / G); i++) for (const a of this.areaCells.get(j * this.aw + i) || []) if (a.x0 < x1 && a.x1 > x0 && a.z0 < z1 && a.z1 > z0) s.add(a); return [...s].sort((a, b) => a.id - b.id); }
  /** Kind of land at a point ('' = open field): garden crop meadow orchard allot yard paved lawn scrub wood pitch carpark water */
  areaAt(x, z) { const h = this.meta.half, l = this.areaCells.get(Math.floor((z + h) / 128) * this.aw + Math.floor((x + h) / 128)); if (!l) return ''; for (let i = l.length - 1; i >= 0; i--) { const a = l[i]; if (x > a.x0 && x < a.x1 && z > a.z0 && z < a.z1 && inside(a.p, x, z)) return a.kind; } return ''; }
}
export const key = (cx, cz) => cx * 1000 + cz;
export function inside(p, x, z) { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1] > z !== p[j + 1] > z && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; }
export const hasPavement = e => e.town && !e.bridge && (e.cls === 'residential' || e.cls === 'primary' || e.cls === 'secondary' || e.cls === 'tertiary' || e.cls === 'trunk') && e.surf === 'asphalt' && e.w >= 5;
/** Deterministic 0..1 hash, so scenery is identical on every load. */
export function rnd(a, b = 0, c = 0) { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647 ^ 0x5bd1e995); h = Math.imul(h ^ h >>> 13, 1274126177); h = Math.imul(h ^ h >>> 15, 2246822519); return ((h ^ h >>> 16) >>> 0) / 4294967296; }
