// Crash damage on any car mesh. Works in the geometry's own frame (metres, x right, y up, z back, middle of the car at the origin).
//   dentGeometry(geometry, x, y, z, nx, nz, hit)   pushes the skin in around a point; (nx, nz) points INTO the car, hit = 0..1. -> true if anything moved
//   sagGeometry(geometry, end, side)               a torn bumper: hangs down at the nose (end -1) or tail (1), on the left (-1) or right (1)
//   open(geometry)                                 optional: get ready before the first hit
//   repairGeometry(geometry)                       good as new
// The geometry must not be shared with a car that should stay straight: clone() it first. How battered each vertex is goes into attribute aD (0..1);
// the car materials in models.js read it for scratches, cracked glass and dead lamps.
import { BufferAttribute, DynamicDrawUsage } from 'three';
const { min, max, abs, sin, exp, hypot, floor } = Math, CLEAN = new WeakMap(), DEEP = .28;
// smooth value noise from a small table (-1..1): a hit touches thousands of vertices, so no sines here
const TAB = Float32Array.from({ length: 4096 }, (_, i) => { const s = sin(i * 127.1 + 3.7) * 43758.5453; return (s - floor(s)) * 2 - 1; });
const noise = (x, y, z) => { const i = floor(x), j = floor(y), k = floor(z); let u = x - i, v = y - j, w = z - k; u *= u * (3 - 2 * u); v *= v * (3 - 2 * v); w *= w * (3 - 2 * w); const a = i & 15, b = (i + 1) & 15, c = (j & 15) << 4, d = ((j + 1) & 15) << 4, e = (k & 15) << 8, f = ((k + 1) & 15) << 8;
  const p = TAB[a | c | e], q = TAB[a | d | e], r = TAB[a | c | f], t = TAB[a | d | f], g = p + (TAB[b | c | e] - p) * u, h = q + (TAB[b | d | e] - q) * u, m = r + (TAB[b | c | f] - r) * u, n = t + (TAB[b | d | f] - t) * u, o = g + (h - g) * v; return o + (m + (n - m) * v - o) * w; };

/** Copies what repair needs; done by itself on the first dent, or earlier to spare that frame. */
export function open(g) {
  let c = CLEAN.get(g); if (c) return c; const P = g.attributes.position, N = g.attributes.normal; CLEAN.set(g, c = { p: P.array.slice(), n: N?.array.slice(), sag: 0 });
  if (!g.attributes.aD) g.setAttribute('aD', new BufferAttribute(new Float32Array(P.count), 1)); for (const a of [P, N, g.attributes.aD]) a?.setUsage(DynamicDrawUsage); return c;
}
const touch = (g, lo, hi) => { for (const k of ['position', 'normal', 'aD']) { const a = g.attributes[k]; if (!a) continue; let s = lo * a.itemSize, e = (hi + 1) * a.itemSize; for (const r of a.updateRanges) { s = min(s, r.start); e = max(e, r.start + r.count); } a.clearUpdateRanges(); a.addUpdateRange(s, e - s); a.needsUpdate = true; } };

export function dentGeometry(g, x, y, z, nx, nz, hit) {
  const l = hypot(nx, nz); if (!(hit > 0) || !(l > 0)) return false; nx /= l; nz /= l; hit = min(1, hit);
  const c = open(g), p = g.attributes.position.array, n = g.attributes.normal?.array, D = g.attributes.aD.array, p0 = c.p, R = .35 + .55 * hit, deep = .025 + .26 * hit, iR = 1 / R, seed = x * 3.1 + z * 1.7, E = .012; let lo = 1e9, hi = -1;
  // a soft-edged ram: full strength where it touches, fading sideways and with the depth behind the skin
  const near = (a, b, d) => { const dx = a - x, dy = b - y, dz = d - z, t = dx * nx + dz * nz, s = (dz * nx - dx * nz) * iR, u = dy * iR * 1.15, v = t > 0 ? t * iR * .85 : t * iR * .35; return 1 - s * s - u * u - v * v; };
  const push = (a, b, d) => { const q = near(a, b, d); return q <= 0 ? 0 : deep * q * q * (1 + .5 * noise(a * 4.3 + seed, b * 5.1, d * 4.3) + .22 * noise(a * 10 + seed, b * 11, d * 10)); };
  for (let i = 0, k = 0; i < D.length; i++, k += 3) {
    const a = p[k], b = p[k + 1], d = p[k + 2], q = near(a, b, d); if (q <= 0) continue; const f = push(a, b, d), w = q * q;
    const cap = min(DEEP, -(p0[k] * nx + p0[k + 2] * nz) * .45), room = cap - ((a - p0[k]) * nx + (d - p0[k + 2]) * nz); lo = min(lo, i); hi = i; D[i] = min(1, D[i] + w * hit * 1.5);
    if (room < .002 || f <= 0) continue; const m = room * (1 - exp(-f / room)), r = m / f; p[k] += nx * m; p[k + 2] += nz * m; if (!n) continue;
    const gx = (push(a + E, b, d) - f) / E * r, gy = (push(a, b + E, d) - f) / E * r, gz = (push(a, b, d + E) - f) / E * r, j = 1 + nx * gx + nz * gz, o = nx * n[k] + nz * n[k + 2], cr = w * hit * .3; // exact normal of the pushed surface, plus a little crease
    const X = n[k] * j - gx * o + cr * noise(a * 17, b * 17, d * 17 + 9), Y = n[k + 1] * j - gy * o + cr * noise(a * 17 + 5, b * 17, d * 17), Z = n[k + 2] * j - gz * o + cr * noise(a * 17, b * 17 + 7, d * 17), L = hypot(X, Y, Z) || 1; n[k] = X / L; n[k + 1] = Y / L; n[k + 2] = Z / L;
  }
  if (hi < 0) return false; touch(g, lo, hi); return true;
}

export function sagGeometry(g, end, side) {
  const c = open(g), bit = end < 0 ? 1 : 2; if (c.sag & bit) return; c.sag |= bit; const p = g.attributes.position.array, p0 = c.p; let E = 0, lo = 1e9, hi = -1; for (let k = 2; k < p0.length; k += 3) E = max(E, p0[k] * end);
  for (let i = 0, k = 0; k < p.length; i++, k += 3) { const e = p0[k + 2] * end - E + .5, h = .62 - p0[k + 1]; if (e <= 0 || h <= 0) continue; const m = min(1, e / .22) * min(1, h / .16) * max(0, .35 + p0[k] * side * .85); p[k + 1] = max(.05, p[k + 1] - .11 * m); p[k + 2] += end * .035 * m; lo = min(lo, i); hi = i; }
  if (hi >= 0) touch(g, lo, hi);
}

export function repairGeometry(g) {
  const c = CLEAN.get(g); if (!c) return; const { position: P, normal: N, aD } = g.attributes; P.array.set(c.p); if (N && c.n) N.array.set(c.n); aD?.array.fill(0); c.sag = 0;
  for (const a of [P, N, aD]) if (a) { a.clearUpdateRanges(); a.needsUpdate = true; }
}
