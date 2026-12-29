// Every hedge, garden fence, wall and field gate the laser scan can see: public/data/hedges.json, made by tools/scan_hedges.py.
const CELL = 64, cellOf = v => Math.floor(v / CELL), id = (i, j) => (i + 512) * 1024 + j + 512;
export const HEDGE = 0, FENCE = 1, WALL = 2, GATE = 3;

class Hedgerows {
  constructor(j, raw) {
    const n = this.n = j.n, N = j.pts, s = N - n, dv = new DataView(raw.buffer, raw.byteOffset); this.kind = raw.subarray(0, n); const cnt = raw.subarray(n, 2 * n), F = 2 * n, D = F + 8 * n, E = D + 2 * s; this.h = raw.subarray(D + 4 * s, D + 4 * s + N); this.w = raw.subarray(D + 4 * s + N, D + 4 * s + 2 * N);
    this.at = new Int32Array(n + 1); const x = this.x = new Float32Array(N), z = this.z = new Float32Array(N); this.of = new Int32Array(N); this.cells = new Map();
    for (let l = 0, p = 0, q = 0; l < n; l++) { let X = dv.getInt32(F + 8 * l, true), Z = dv.getInt32(F + 8 * l + 4, true); this.at[l] = p; for (let k = 0; k < cnt[l]; k++, p++) { if (k) { X += dv.getInt16(D + 2 * q, true); Z += dv.getInt16(E + 2 * q, true); q++; } x[p] = X / 10; z[p] = Z / 10; this.of[p] = l;
      if (k) { const a = cellOf(Math.min(x[p - 1], x[p])), b = cellOf(Math.max(x[p - 1], x[p])), c = cellOf(Math.min(z[p - 1], z[p])), d = cellOf(Math.max(z[p - 1], z[p])); for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) { const K = id(i, j), L = this.cells.get(K); L ? L.push(p) : this.cells.set(K, [p]); } } } } // p: the piece from point p-1 to p
    this.at[n] = N;
  }
  /** Numbers of the lines that touch a box. */
  lines(x0, z0, x1, z1) { const s = new Set(); for (let i = cellOf(x0); i <= cellOf(x1); i++) for (let j = cellOf(z0); j <= cellOf(z1); j++) for (const p of this.cells.get(id(i, j)) || []) s.add(this.of[p]); return s; }
  /** Is there a line within m metres of a point? skip: a kind that doesn't count. */
  near(x, z, m, skip = -1) { for (let i = cellOf(x - m); i <= cellOf(x + m); i++) for (let j = cellOf(z - m); j <= cellOf(z + m); j++) for (const p of this.cells.get(id(i, j)) || []) { if (this.kind[this.of[p]] === skip) continue; const ax = this.x[p - 1], az = this.z[p - 1], dx = this.x[p] - ax, dz = this.z[p] - az, t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), u = x - ax - dx * t, v = z - az - dz * t; if (u * u + v * v < m * m) return true; } return false; }
  /** Height of the nearest hedge or fence within m metres, 0 if there is none. */
  height(x, z, m) { let h = 0; for (let i = cellOf(x - m); i <= cellOf(x + m); i++) for (let j = cellOf(z - m); j <= cellOf(z + m); j++) for (const p of this.cells.get(id(i, j)) || []) { const ax = this.x[p - 1], az = this.z[p - 1], dx = this.x[p] - ax, dz = this.z[p] - az, t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(x - ax - dx * t, z - az - dz * t); if (d < m) { m = d; h = this.h[p] / 10; } } return h; }
  /** A line cut into even steps: {n, q: [x, z...], h, w}. */
  run(l, step) { const a = this.at[l], b = this.at[l + 1], { x, z } = this, s = [0]; for (let i = a + 1; i < b; i++) s.push(s.at(-1) + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1])); const len = s.at(-1), n = Math.max(1, Math.round(len / step)), q = new Float32Array(2 * n + 2), h = new Float32Array(n + 1), w = new Float32Array(n + 1);
    for (let k = 0, i = 0; k <= n; k++) { const d = len * k / n; while (i < s.length - 2 && s[i + 1] < d) i++; const t = Math.min(1, (d - s[i]) / (s[i + 1] - s[i] || 1)), p = a + i, m = (u, v) => u + (v - u) * t; q[2 * k] = m(x[p], x[p + 1]); q[2 * k + 1] = m(z[p], z[p + 1]); h[k] = m(this.h[p], this.h[p + 1]) / 10; w[k] = m(this.w[p], this.w[p + 1]) / 10; } return { id: l, kind: this.kind[l], n, q, h, w, len }; }
}
async function load() {
  if (typeof document === 'undefined') return null;
  try { const j = await (await fetch('./data/hedges.json')).json(), z = Uint8Array.from(atob(j.data), c => c.charCodeAt(0)); return new Hedgerows(j, new Uint8Array(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer())); } catch { return null; }
}
/** null where the file is missing (and in the node tools): the game then guesses its hedges as before. */
export const HR = await load();
