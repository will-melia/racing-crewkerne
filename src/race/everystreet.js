// "Every Street": which bits of which street have been driven. Pure data, no DOM.
//   const every = new EveryStreet(world, finder, savedObject);
//   every.update(x, z) -> [streets just completed]        call every frame with the car's position
//   every.count(part) -> {done, total}  part 1 = Crewkerne, 2 = Chiselborough (opens when part 1 is finished), omitted = both
//   every.nearest(x, z) -> {name, x, z, d} closest point of an unfinished street of the current part (straight line)
//   every.guide(x, z) -> {dist, edge, pts} drive to it by road ·  every.save() -> small JSON object  ·  every.cells(edge) -> Uint8Array(1 = driven) or null
const CELL = 10, NEED = .6;

export class EveryStreet {
  constructor(world, finder, saved = null) {
    this.world = world; this.finder = finder; this.bits = new Map(); this.byEdge = new Map(); const C = world.meta.places.find(p => p.n === 'Chiselborough');
    const list = (names, part, ok) => names.map(name => { const edges = world.edges.filter(e => e.name === name && ok(e)), s = { name, part, edges, len: edges.reduce((a, e) => a + e.len, 0), driven: 0, done: false }; for (const e of edges) { this.byEdge.set(e.id, s); this.bits.set(e.id, new Uint8Array(Math.max(1, Math.ceil(e.len / CELL)))); } return s; });
    this.streets = [...list(world.meta.streets, 1, e => e.parish), ...list(world.meta.chiselborough, 2, e => Math.hypot(e.x[0] - C.x, e.z[0] - C.z) < 1000 && Math.hypot(e.x[e.n - 1] - C.x, e.z[e.n - 1] - C.z) < 1100)];
    this.dirty = false; if (saved) this.load(saved);
  }
  get part() { return this.streets.some(s => s.part === 1 && !s.done) ? 1 : 2; }
  count(part) { let done = 0, total = 0; for (const s of this.streets) if (!part || s.part === part) { total++; if (s.done) done++; } return { done, total }; }
  street(name, part = 1) { return this.streets.find(s => s.name === name && s.part === part); }
  cells(e) { return this.bits.get(e.id) || null; }
  _sum(s) { let d = 0; for (const e of s.edges) { const b = this.bits.get(e.id), l = e.len / b.length; for (const v of b) if (v) d += l; } s.driven = d; }
  update(x, z) {
    let out = null;
    for (const r of this.world.roadsNear(x, z)) { if (r.d > r.e.hw + .8) continue; const s = this.byEdge.get(r.e.id); if (!s) continue; const b = this.bits.get(r.e.id), l = r.e.len / b.length, i = Math.min(b.length - 1, Math.floor((r.e.s[r.i] + r.t * (r.e.s[r.i + 1] - r.e.s[r.i])) / l));
      if (!b[i]) { b[i] = 1; s.driven += l; this.dirty = true; if (!s.done && s.driven >= NEED * s.len) { s.done = true; (out ||= []).push(s); } } }
    return out || NONE;
  }
  _open(s, part) { return s && !s.done && s.part === part; }
  nearest(x, z) { const p = this.part; let best = null, bd = 1e12; for (const s of this.streets) if (this._open(s, p)) for (const e of s.edges) { const b = this.bits.get(e.id), l = e.len / b.length; for (let k = 0, i = 0; k < b.length; k++) { if (b[k]) continue; const m = (k + .5) * l; while (i < e.n - 2 && e.s[i + 1] < m) i++; const t = (m - e.s[i]) / (e.s[i + 1] - e.s[i] || 1), X = e.x[i] + (e.x[i + 1] - e.x[i]) * t, Z = e.z[i] + (e.z[i + 1] - e.z[i]) * t, d = (X - x) ** 2 + (Z - z) ** 2; if (d < bd) { bd = d; best = { name: s.name, x: X, z: Z }; } } } if (best) best.d = Math.sqrt(bd); return best; }
  guide(x, z) { const p = this.part; return this.finder?.toNearest(x, z, e => this._open(this.byEdge.get(e.id), p) && this.bits.get(e.id).includes(0)) || null; }
  save() { const o = {}; for (const [id, b] of this.bits) { if (!b.includes(1)) continue; let h = ''; for (let i = 0; i < b.length; i += 4) h += (b[i] | b[i + 1] << 1 | b[i + 2] << 2 | b[i + 3] << 3).toString(16); o[id] = h; } this.dirty = false; return { v: 1, n: this.world.edges.length, o }; }
  load(d) { if (d?.n !== this.world.edges.length) return; for (const id in d.o) { const b = this.bits.get(+id); if (b) for (let i = 0; i < b.length; i++) b[i] = parseInt(d.o[id][i >> 2] || '0', 16) >> (i & 3) & 1; } for (const s of this.streets) { this._sum(s); s.done = s.len > 0 && s.driven >= NEED * s.len; } }
  reset() { for (const b of this.bits.values()) b.fill(0); for (const s of this.streets) { s.driven = 0; s.done = false; } this.dirty = true; }
}
const NONE = [];
