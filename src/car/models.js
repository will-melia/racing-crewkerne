// Rally and traffic cars, generated in code. Bodies are lofted shells (plan outline x height profile) that get cut along
// 2D shapes for arches, windows, lamps and intakes, so every opening has real depth. Metres, nose at -z, ground at y = 0.
import * as THREE from 'three';
const { sin, cos, abs, min, max, PI, hypot, round } = Math;
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, ss = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mad = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const l = hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const rand = s => { s = sin(s * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

/* ---------- mesh kit: a mesh is a list of triangles [v,v,v]; v = {p position, n normal, q surface coords in metres} ---------- */
const V = (p, n = [0, 1, 0], q = null) => ({ p, n, q, c: null });
const vmix = (a, b, t) => V(mix3(a.p, b.p, t), unit(mix3(a.n, b.n, t)), a.q && [lerp(a.q[0], b.q[0], t), lerp(a.q[1], b.q[1], t)]);
const gnorm = t => cross(sub(t[1].p, t[0].p), sub(t[2].p, t[0].p));
const flip = tris => { const done = new Map(), f = v => { let w = done.get(v); if (!w) done.set(v, w = V(v.p, [-v.n[0], -v.n[1], -v.n[2]], v.q)); return w; }; return tris.map(([a, b, c]) => [f(a), f(c), f(b)]); };
/** Turn a whole patch over if it faces away from dir(p). */
const facing = (tris, dir) => { let s = 0; for (const t of tris) s += dot(gnorm(t), dir(t[0].p)); return s < 0 ? flip(tris) : tris; };
const map = (tris, f) => { const m = new Map(), g = v => { let w = m.get(v); if (!w) m.set(v, w = f(v)); return w; }; return tris.map(t => t.map(g)); };
const xf = (tris, M) => { const N = new THREE.Matrix3().getNormalMatrix(M), a = new THREE.Vector3(); return map(tris, v => V(a.set(...v.p).applyMatrix4(M).toArray(), a.set(...v.n).applyMatrix3(N).normalize().toArray(), v.q)); };
const at = (x, y, z, rx = 0, ry = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(s, s, s));
const push = (tris, off) => map(tris, v => V(mad(v.p, v.n, off), v.n, v.q));

function normals(G) {
  const nu = G.length - 1, nv = G[0].length - 1, bad = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const du = sub(G[min(i + 1, nu)][j].p, G[max(i - 1, 0)][j].p), dv = sub(G[i][min(j + 1, nv)].p, G[i][max(j - 1, 0)].p), n = cross(dv, du), l = hypot(...n);
    if (l < 1e-8) bad.push([i, j]); else G[i][j].n = [n[0] / l, n[1] / l, n[2] / l];
  }
  for (const [i, j] of bad) G[i][j].n = (i < nu / 2 ? G[i + 1] : G[i - 1])[j < nv / 2 ? j + (i > 0 && i < nu ? 1 : 0) : j - (i > 0 && i < nu ? 1 : 0)].n;
}
const quads = G => { const T = []; for (let i = 0; i < G.length - 1; i++) for (let j = 0; j < G[0].length - 1; j++) { const a = G[i][j], v = G[i][j + 1], u = G[i + 1][j], w = G[i + 1][j + 1]; for (const t of [[a, v, u], [v, w, u]]) if (hypot(...gnorm(t)) > 1e-9) T.push(t); } return T; };
const grid = (f, nu, nv) => { const G = []; for (let i = 0; i <= nu; i++) { G[i] = []; for (let j = 0; j <= nv; j++) G[i][j] = V(f(i / nu, j / nv)); } normals(G); return quads(G); };
/** Triangle soup of bare positions -> smooth normals, kept crisp across edges sharper than deg. */
function crease(soup, deg = 35) {
  const C = cos(deg * PI / 180), at = new Map(), F = soup.map(t => { const n = cross(sub(t[1], t[0]), sub(t[2], t[0])); return { n, u: unit(n) }; }), key = p => round(p[0] * 4e3) + ',' + round(p[1] * 4e3) + ',' + round(p[2] * 4e3);
  const keys = soup.map((t, i) => t.map(p => { const k = key(p); (at.get(k) || at.set(k, []).get(k)).push(F[i]); return k; })), out = [];
  soup.forEach((t, i) => { if (hypot(...F[i].n) < 1e-10) return; out.push(t.map((p, j) => { let n = [0, 0, 0]; for (const f of at.get(keys[i][j])) if (dot(f.u, F[i].u) > C) n = mad(n, f.n, 1); return V(p, unit(n)); })); }); return out;
}
const closed = (soup, deg) => { let v = 0; for (const [a, b, c] of soup) v += dot(a, cross(b, c)); return crease(v < 0 ? soup.map(([a, b, c]) => [a, c, b]) : soup, deg); };
const Q = (a, b, c, d) => [[a, b, c], [a, c, d]];
/** Skin a row of equal-length loops; caps are fans. */
function loft(secs, { deg = 35, cap = 3 } = {}) {
  const S = [], n = secs[0].length; for (let i = 0; i < secs.length - 1; i++) for (let j = 0; j < n; j++) S.push(...Q(secs[i][j], secs[i][(j + 1) % n], secs[i + 1][(j + 1) % n], secs[i + 1][j]));
  const fan = (s, r) => { const c = s.reduce((a, p) => mad(a, p, 1 / n), [0, 0, 0]); for (let j = 0; j < n; j++) S.push(r ? [c, s[j], s[(j + 1) % n]] : [c, s[(j + 1) % n], s[j]]); };
  if (cap & 1) fan(secs[0], false); if (cap & 2) fan(secs[secs.length - 1], true); return closed(S, deg);
}
/** Flat shape [[a,b]..] given thickness t; place(a,b,t) puts it in space. */
function plate(poly, t, place) {
  const S = [], P = poly.map(p => new THREE.Vector2(...p)), F = THREE.ShapeUtils.triangulateShape(P, []), A = poly.map(([a, b]) => place(a, b, t / 2)), B = poly.map(([a, b]) => place(a, b, -t / 2)), n = poly.length, w = THREE.ShapeUtils.area(P) > 0;
  for (const [i, j, k] of F) { S.push(w ? [A[i], A[j], A[k]] : [A[i], A[k], A[j]], w ? [B[i], B[k], B[j]] : [B[i], B[j], B[k]]); } for (let i = 0; i < n; i++) { const j = (i + 1) % n; S.push(...(w ? Q(B[i], B[j], A[j], A[i]) : Q(A[i], A[j], B[j], B[i]))); }
  return closed(S, 30);
}
/** Box with rounded-looking bevels. */
function rbox(c, s, b = .012) {
  const H = s.map(v => v / 2), vs = {}, T = [], g = (S, a) => vs[S + '|' + a] ||= V(H.map((h, i) => c[i] + S[i] * (i === a ? h : h - b)), [0, 1, 2].map(i => i === a ? S[i] : 0));
  const tri = (A, B, C) => { const t = [A, B, C]; T.push(dot(gnorm(t), mad(mad(A.n, B.n, 1), C.n, 1)) < 0 ? [A, C, B] : t); }, qd = (A, B, C, D) => { tri(A, B, C); tri(A, C, D); }, sg = (a, x, b, y, c, z) => { const r = [0, 0, 0]; r[a] = x; r[b] = y; r[c] = z; return r; };
  for (let a = 0; a < 3; a++) { const o = (a + 1) % 3, e = (a + 2) % 3; for (const x of [-1, 1]) { qd(...[[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([y, z]) => g(sg(a, x, o, y, e, z), a))); for (const y of [-1, 1]) { const p = sg(o, x, e, y, a, 1), m = sg(o, x, e, y, a, -1); qd(g(p, o), g(p, e), g(m, e), g(m, o)); } } }
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) tri(g([x, y, z], 0), g([x, y, z], 1), g([x, y, z], 2)); return T;
}
const pw = (v, e) => Math.sign(v) * abs(v) ** e;
const blob = (c, r, e = 1, nu = 16, nv = 10) => facing(grid((u, v) => { const t = u * 2 * PI, f = (v - .5) * PI, k = pw(cos(f), e); return [c[0] + r[0] * k * pw(cos(t), e), c[1] + r[1] * pw(sin(f), e), c[2] + r[2] * k * pw(sin(t), e)]; }, nu, nv), p => sub(p, c));
function geo(g, M) { if (M) g.applyMatrix4(M); const p = g.attributes.position, n = g.attributes.normal, vs = []; for (let i = 0; i < p.count; i++) vs.push(V([p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)])); const T = []; for (let i = 0; i < g.index.count; i += 3) T.push([0, 1, 2].map(k => vs[g.index.getX(i + k)])); g.dispose(); return T; }
const tube = (pts, r, seg = 8, bend = .06) => { const P = pts.map(p => new THREE.Vector3(...p)), path = new THREE.CurvePath(); let a = P[0]; for (let i = 1; i < P.length; i++) { if (i === P.length - 1) { path.add(new THREE.LineCurve3(a, P[i])); break; } const d0 = P[i].clone().sub(P[i - 1]), d1 = P[i + 1].clone().sub(P[i]), k = min(bend, d0.length() * .45, d1.length() * .45), s = P[i].clone().addScaledVector(d0.normalize(), -k), e = P[i].clone().addScaledVector(d1.normalize(), k); path.add(new THREE.LineCurve3(a, s)); path.add(new THREE.QuadraticBezierCurve3(s, P[i], e)); a = e; } return geo(new THREE.TubeGeometry(path, P.length > 2 ? 10 * (P.length - 1) : 1, r, seg)); };
/** Spin a profile [[x,r]..] about the x axis. Profiles running towards +x face outwards. */
const revolve = (pr, seg, deg = 35) => { const S = []; for (let i = 0; i < pr.length - 1; i++) for (let j = 0; j < seg; j++) { const [a, b] = [j, j + 1].map(k => k / seg * 2 * PI), P = (k, t) => [pr[k][0], pr[k][1] * cos(t), pr[k][1] * sin(t)]; S.push(...Q(P(i, a), P(i, b), P(i + 1, b), P(i + 1, a))); } return crease(S, deg); };
const aim = (p, d, roll = 0) => { const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), new THREE.Vector3(...unit(d))); return new THREE.Matrix4().compose(new THREE.Vector3(...p), q, new THREE.Vector3(1, 1, 1)).multiply(new THREE.Matrix4().makeRotationX(roll)); };

/** Signed distance to polygon (negative inside), rounded by r. */
const poly = (P, r = 0) => ([x, y]) => { let d = 1e9, s = 1; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const ex = P[j][0] - P[i][0], ey = P[j][1] - P[i][1], wx = x - P[i][0], wy = y - P[i][1], t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey)), bx = wx - ex * t, by = wy - ey * t; d = min(d, bx * bx + by * by); const a = y >= P[i][1], b = y < P[j][1], c = ex * wy > ey * wx; if ((a && b && c) || (!a && !b && !c)) s = -s; } return s * Math.sqrt(d) - r; };
const circ = (x, y, r) => [...Array(20)].map((_, i) => [x + r * cos(i / 10 * PI), y + r * sin(i / 10 * PI)]);
/** Split triangles by the distance field f(v): {ins, out, rim: boundary segments [p, q, a point inside]}. */
function cut(tris, f, fine = 1) {
  const ins = [], out = [], rim = [], D = new Map(), F = v => { let d = D.get(v); if (d === undefined) D.set(v, d = f(v)); return d; };
  const go = (t, lv) => {
    const d = t.map(F), lo = min(...d), hi = max(...d), sz = max(hypot(...sub(t[0].p, t[1].p)), hypot(...sub(t[1].p, t[2].p)), hypot(...sub(t[0].p, t[2].p)));
    if (lo > sz) return out.push(t); if (hi < -sz) return ins.push(t);
    if (lv > 0) { const [a, b, c] = t, x = vmix(a, b, .5), y = vmix(b, c, .5), z = vmix(c, a, .5); const ni = ins.length, no = out.length; for (const k of [[a, x, z], [x, b, y], [z, y, c], [x, y, z]]) go(k, lv - 1); if (ins.length === ni) { out.length = no; out.push(t); } else if (out.length === no) { ins.length = ni; ins.push(t); } return; }
    if (lo >= 0) return out.push(t); if (hi <= 0) return ins.push(t);
    const neg = d.map(v => v < 0), one = neg.filter(Boolean).length === 1, k = neg.indexOf(one), A = t[k], B = t[(k + 1) % 3], C = t[(k + 2) % 3], [da, db, dc] = [d[k], d[(k + 1) % 3], d[(k + 2) % 3]], P = vmix(A, B, da / (da - db)), R = vmix(A, C, da / (da - dc));
    (one ? ins : out).push([A, P, R]); (one ? out : ins).push([P, B, C], [P, C, R]); rim.push([P, R, one ? A.p : mix3(B.p, C.p, .5)]);
  };
  for (const t of tris) go(t, fine); return { ins, out, rim };
}
/** Side walls of an opening: rim swept along shift(v). */
const reveal = (rim, shift) => rim.map(([a, b, c]) => { const p = a.p, q = b.p, n = unit(cross(sub(q, p), shift(a))), s = dot(n, sub(c, p)) < 0 ? -1 : 1, N = n.map(v => v * s), A = V(p, N), B = V(q, N), A2 = V(mad(p, shift(a), 1), N), B2 = V(mad(q, shift(b), 1), N); return [[A, B, B2], [A, B2, A2]].map(t => dot(gnorm(t), N) < 0 ? [t[0], t[2], t[1]] : t); }).flat();

/* ---------- output: indexed buffers per material kind ---------- */
let ID = 0; const lin = h => new THREE.Color(h).toArray();
/** Everything that isn't paint or glass shares one material: colour, rough, metal, x = pattern (1 carbon, .5 mesh), l = lamp or livery colour slot. */
const U = (c, r = .6, m = 0, x = 0, l = 0) => ({ id: ID++, k: 'uber', c: lin(c), r, m, x, l }), PT = uv => ({ id: ID++, k: 'paint', uv }), GLASS = { id: ID++, k: 'glass' }, LENS = { id: ID++, k: 'lens' };
const BLK = U('#17181a', .62), DARK = U('#08080a', .9), GLOSS = U('#070809', .1), RUB = U('#1b1b1c', .88), CARB = U('#ffffff', .3, 0, 1), CHR = U('#e6e8ea', .1, 1), STEEL = U('#9a9ea3', .36, 1), DCHR = U('#55595e', .22, 1), MESH = U('#ffffff', .55, .3, .5), CAGE = U('#c4c8cb', .45), SEAT = U('#1c1d20', .95), RIM = U('#fff', .32, .65, 0, 5), ACC = U('#fff', .45, 0, 0, 6);
const HEAD = U('#eef4ff', .2, 0, 0, 1), TAIL = U('#ff1a0c', .25, 0, 0, 2), REV = U('#f4f2ea', .25, 0, 0, 3), POD = U('#fff4dc', .2, 0, 0, 4), RED = U('#8e0a08', .22), ORANGE = U('#d8620a', .3), BODY = U('#fff', .32, .15, 0, 7), TINT = U('#0b0f12', .06, .1), EXH = U('#6d6760', .4, 1), GOLD = U('#b3892e', .35, 1), HELM = U('#e9eaec', .2), FLAP = U('#fff', .85, 0, 0, 6), SUIT = U('#23355e', .9), STRAP = U('#b3150f', .8);
class Build {
  constructor(flat) { this.t = {}; this.flat = flat; }
  add(m, tris, sym = 1) {
    if (this.flat) { if (m.k === 'lens') return; m = m.k === 'paint' ? BODY : m.k === 'glass' ? TINT : m; }
    const o = this.t[m.k] ||= { p: [], n: [], u: [], c: [], r: [], i: [], nv: 0 }, ix = (v, mir) => {
      const K = m.id * 2 + mir, c = v.c ||= {}; if (c[K] !== undefined) return c[K]; const s = mir ? -1 : 1; o.p.push(v.p[0] * s, v.p[1], v.p[2]); o.n.push(v.n[0] * s, v.n[1], v.n[2]);
      if (m.uv) { const [a, b] = m.uv(v, mir); o.u.push(a / 2048, 1 - b / 2048); } if (m.k === 'uber') { o.c.push(...m.c); o.r.push(m.r, m.m, m.x, m.l); } return c[K] = o.nv++; };
    for (const [a, b, c] of tris) { o.i.push(ix(a, 0), ix(b, 0), ix(c, 0)); if (sym) o.i.push(ix(a, 1), ix(c, 1), ix(b, 1)); }
  }
  geos() { const R = {}; for (const [k, o] of Object.entries(this.t)) { const g = R[k] = new THREE.BufferGeometry(), A = (n, a, s) => a.length && g.setAttribute(n, new THREE.Float32BufferAttribute(a, s)); A('position', o.p, 3); A('normal', o.n, 3); A('uv', o.u, 2); A('color', o.c, 3); A('aR', o.r, 4); g.setIndex(o.i); g.computeBoundingSphere(); g.computeBoundingBox(); g.userData.shared = true; } return R; }
}

/* ---------- lofted shells ---------- */
function spline(t, y, free) {
  const n = t.length, m = y.map((_, i) => { if (!i || i === n - 1) return free ? (i ? (y[i] - y[i - 1]) / (t[i] - t[i - 1]) : (y[1] - y[0]) / (t[1] - t[0])) : 0; const a = t[i] - t[i - 1], b = t[i + 1] - t[i]; return ((y[i] - y[i - 1]) / a * b + (y[i + 1] - y[i]) / b * a) / (a + b); });
  return (x, crisp = 0) => { let k = 0; while (k < n - 2 && x > t[k + 1]) k++; const h = t[k + 1] - t[k], u = (x - t[k]) / h, L = lerp(y[k], y[k + 1], u); if (crisp >= 1) return L; const u2 = u * u, u3 = u2 * u; return lerp((2 * u3 - 3 * u2 + 1) * y[k] + (u3 - 2 * u2 + u) * h * m[k] + (3 * u2 - 2 * u3) * y[k + 1] + (u3 - u2) * h * m[k + 1], L, crisp); };
}
/** rows[r][c] control points sharing knots t (nose centre -> tail centre), tv = row knots. Returns the vertex grid with q = [t, y or v]. */
function shell(rows, t, tv, nu, sub_, crisp, q, disp) {
  const S = rows.map(r => [spline(t, r.map(p => p[0]), true), spline(t, r.map(p => p[1])), spline(t, r.map(p => p[2]))]), T = t[t.length - 1], vs = [], G = [];
  for (let r = 0; r < tv.length - 1; r++) for (let k = 0; k < sub_; k++) vs.push(lerp(tv[r], tv[r + 1], k / sub_)); vs.push(tv[tv.length - 1]);
  for (let i = 0; i <= nu; i++) { const a = T * i / nu, C = S.map(s => s.map(f => f(a, crisp * .5))), P = [0, 1, 2].map(k => spline(tv, C.map(c => c[k]), true)); G[i] = vs.map(v => { const p = P.map(f => f(v, crisp)); if (!i || i === nu) p[0] = 0; return V(p, undefined, [a, q(p, v)]); }); }
  if (disp) { normals(G); for (const c of G) for (const v of c) v.p = disp(v); } normals(G); for (const i of [0, nu]) for (const v of G[i]) { v.n[0] = 0; v.n = unit(v.n); } return G;
}
/** Bonnet, boot or roof: closes a shell from its top edge E to the centreline with a crown. */
function deck(E, crown, nw, disp) {
  const G = E.map(e => { const c = crown(e.p[2]), r = []; for (let j = 0; j <= nw; j++) { const w = j / nw, x = e.p[0] * (1 - w), y = e.p[1] + c * (1 - (1 - w) ** 2.4); r.push(V([x, y + (j && disp ? disp(x, e.p[2]) : 0), e.p[2]], undefined, [x, e.p[2]])); } return r; });
  normals(G); for (const c of G) { const v = c[nw]; v.n[0] = 0; v.n = unit(v.n); } for (const i of [0, G.length - 1]) for (let j = 0; j <= nw; j++) G[i][j].n = G[i ? i - 1 : 1][j].n; return G;
}
const keyed = K => z => { let k = 0; while (k < K.length - 2 && z > K[k + 1][0]) k++; return lerp(K[k][1], K[k + 1][1], ss(0, 1, (z - K[k][0]) / (K[k + 1][0] - K[k][0]))); };

/* ---------- the cars ---------- */
// ax axle z; hw half-widths [front, middle, rear]; cF/cR corner depth; bot/top wall heights at 13 columns nose->tail; F/S/R inset of each height row at front, side, rear
// gh greenhouse: b/h half-widths at base/roof; ws,rs screen base z; rf,rr roof ends; win polygons in [column, height fraction]; cuts in metres along the bumper from the nose ('f') or tail ('r') centre, or z ('s')
const TY = [0, .1, .28, .48, .68, .84, .94, 1];
const BODY_SPEC = {
  curriott: { ax: [-1.29, 1.27], zF: -2.12, zR: 1.96, hw: [.855, .86, .87], cF: .21, cR: .13, crisp: .45, haunch: .012,
    bot: [.17, .17, .17, .17, .175, .175, .175, .18, .20, .24, .27, .28, .28], top: [.69, .70, .73, .785, .86, .91, .925, .94, .96, .965, .955, .945, .94],
    F: [.03, 0, .005, .01, .035, .07, .12, .21], S: [.05, .002, .016, .03, .014, .0, .012, .05], R: [.08, .02, 0, .004, .07, .085, .1, .15], crown: [[-2.12, 0], [-1.93, .035], [-1.5, .06], [-1, .055], [0, .05], [1.2, .03], [1.96, 0]],
    gh: { ws: -.98, wsc: .24, rs: 1.73, rsc: .13, b: [.71, .755, .71], rf: -.2, rfc: .1, rr: 1.34, rrc: .08, h: [.54, .59, .56], y: [1.315, 1.34, 1.305], crown: .035, bulge: .022 },
    win: { ws: [[-2, .06], [1.9, .06], [1.86, .9], [-2, .93]], side: [[[3.2, .08], [5.7, .08], [5.7, .84], [3.3, .84]], [[6.1, .08], [8.1, .17], [7.95, .76], [6.1, .84]]], post: [[5.72, .06], [6.08, .06], [6.08, .86], [5.72, .86]], rear: [[10.15, .14], [14, .11], [14, .84], [10.25, .82]] },
    wheel: { R: .335, w: .235, x: .83, arch: .385, rr: .24, style: 'multi' }, flare: { a: .085, w: [.11, .07, .13], box: 1 },
    cuts: [['f', 'mesh', [[-1, .575], [-1, .635], [.36, .635], [.33, .575]], .008], ['f', 'mesh', [[-1, .26], [-1, .49], [.38, .49], [.47, .28]], .012], ['f', 'mesh', [[.58, .29], [.57, .48], [.80, .52], [.84, .33]], .012], ['f', 'head', [[.45, .575], [.48, .635], [.75, .67], [1.0, .72], [.99, .69], [.85, .615]], .008, [[.58, .612, .03], [.70, .627, .032], [.82, .65, .026]]],
      ['s', 'mesh', [[-.79, .45], [-.79, .69], [-.69, .70], [-.73, .45]], .008], ['r', 'void', [[-1, 0], [-1, .37], [.42, .37], [.5, .2], [.5, 0]], .01], ['r', 'mesh', [[.57, .36], [.55, .555], [.79, .575], [.82, .42]], .012], ['r', 'tail', [[.46, .765], [.48, .865], [.74, .88], [1.05, .885], [1.0, .81], [.82, .765]], .01, [[.50, .775], [.50, .805], [.66, .81], [.66, .775]]]],
    vents: [[[.16, -1.52], [.4, -1.46], [.42, -1.3], [.19, -1.34]]], hood: [.30, .014], doors: [[-.56, .46]], roofScoop: [-.02, .17, .075, .42], splitter: .06, diffuser: 1, canards: 1, skirt: 1, plate: [.52, .47], exhaust: [[.0, .235, .05, 1]],
    wing: { planes: [[.76, 1.355, 1.37, .38, 7, 0], [.775, 1.14, 1.66, .27, 17, 0]], plates: [[.782, [[1.42, 1.35], [1.46, 1.43], [1.80, 1.475], [1.98, 1.42], [2.0, 1.09], [1.87, 1.045], [1.68, 1.075], [1.58, 1.26]]]], struts: [[.34, [[1.63, .94], [1.77, .93], [1.87, 1.165], [1.71, 1.155]]]] }, cg: .44 },
  hamstone: { ax: [-1.28, 1.26], zF: -2.14, zR: 2.18, hw: [.825, .835, .84], cF: .2, cR: .13, crisp: .2, haunch: .028,
    bot: [.18, .18, .18, .18, .19, .19, .19, .2, .21, .24, .27, .28, .28], top: [.69, .70, .735, .80, .885, .935, .95, .965, .985, 1.0, 1.0, .995, .99],
    F: [.03, 0, .0, .01, .03, .055, .09, .17], S: [.05, .0, .015, .024, .008, .0, .014, .055], R: [.08, .02, 0, .005, .05, .055, .065, .11], crown: [[-2.14, 0], [-1.95, .03], [-1.5, .06], [-1, .06], [0, .05], [1.3, .03], [2.18, .0]],
    gh: { ws: -.95, wsc: .22, rs: 1.45, rsc: .15, b: [.685, .725, .67], rf: -.14, rfc: .1, rr: .82, rrc: .09, h: [.515, .555, .52], y: [1.355, 1.38, 1.345], crown: .035, bulge: .022 },
    win: { ws: [[-2, .06], [1.9, .06], [1.86, .9], [-2, .93]], side: [[[3.2, .08], [5.6, .08], [5.6, .86], [3.3, .86]], [[5.95, .08], [8.35, .12], [7.75, .80], [5.95, .86]]], post: [[5.62, .06], [5.93, .06], [5.93, .88], [5.62, .88]], rear: [[10.1, .12], [14, .10], [14, .88], [10.2, .86]] },
    wheel: { R: .325, w: .22, x: .79, arch: .38, rr: .232, style: 'multi' }, flare: { a: .055, w: [.10, .085, .11], box: .6 },
    cuts: [['f', 'mesh', [[-1, .53], [-1, .63], [.30, .63], [.25, .53]], .012], ['f', 'mesh', [[-1, .25], [-1, .44], [.44, .44], [.50, .27]], .015], ['f', 'head', [[.41, .555], [.41, .625], [.60, .66], [.86, .70], [.92, .665], [.84, .585], [.62, .545]], .018, [[.52, .598, .043], [.68, .612, .047]]], ['f', 'lamp', circ(.66, .37, .07), 0, [[.66, .37, .062]]],
      ['r', 'void', [[-1, 0], [-1, .34], [.36, .34], [.44, .2], [.44, 0]], .01], ['r', 'tail', [[.44, .72], [.43, .905], [.74, .92], [1.0, .925], [.99, .82], [.80, .725]], .012, [[.48, .735], [.48, .785], [.64, .79], [.64, .735]]], ['r', 'mesh', [[.58, .37], [.57, .50], [.76, .52], [.80, .39]], .012]],
    vents: [[[.26, -1.62], [.46, -1.56], [.46, -1.46], [.27, -1.5]]], hood: [.28, .02], doors: [[-.55, .28], [.28, 1.02]], logoZ: -1.75, bonnetScoop: [-1.42, .5, .29, .085], roofScoop: [.02, .16, .065, .36], splitter: .04, diffuser: 1, skirt: 1, plate: [.62, .52], exhaust: [[-.42, .27, .055, 0]],
    wing: { planes: [[.72, 1.31, 1.86, .30, 11, 0], [.70, 1.17, 1.96, .16, 20, 0]], plates: [[.725, [[1.80, 1.22], [1.82, 1.37], [2.10, 1.43], [2.22, 1.42], [2.24, 1.14], [2.12, 1.05], [1.95, 1.04]]]], struts: [[.44, [[1.84, .97], [2.02, .97], [2.06, 1.32], [1.92, 1.31]]]] }, cg: .46 },
  parrett: { ax: [-1.18, 1.22], zF: -1.98, zR: 1.86, hw: [.82, .83, .85], cF: .14, cR: .1, crisp: .72, haunch: .0,
    bot: [.2, .2, .2, .2, .2, .2, .2, .2, .22, .25, .27, .28, .28], top: [.62, .625, .65, .70, .80, .875, .895, .905, .915, .92, .92, .915, .91],
    F: [.03, 0, 0, .01, .04, .07, .10, .15], S: [.03, .0, .0, .022, .006, 0, .008, .035], R: [.06, 0, 0, 0, .03, .03, .035, .06], crown: [[-1.98, 0], [-1.85, .015], [-1.2, .03], [0, .03], [1.86, 0]],
    gh: { ws: -.92, wsc: .15, rs: 1.62, rsc: .1, b: [.70, .73, .70], rf: -.12, rfc: .05, rr: .98, rrc: .05, h: [.555, .58, .56], y: [1.29, 1.31, 1.28], crown: .025, bulge: .008 },
    win: { ws: [[-2, .06], [1.92, .06], [1.92, .91], [-2, .92]], side: [[[3.15, .08], [5.9, .08], [5.9, .86], [3.2, .86]], [[6.2, .08], [8.2, .08], [7.6, .84], [6.2, .86]]], post: [[5.92, .06], [6.18, .06], [6.18, .88], [5.92, .88]], rear: [[10.15, .12], [14, .12], [14, .86], [10.15, .86]] },
    wheel: { R: .315, w: .25, x: .81, arch: .37, rr: .205, style: 'mini' }, flare: { a: .10, w: [.12, .12, .14], box: 1 },
    cuts: [['f', 'mesh', [[-1, .27], [-1, .41], [.55, .41], [.58, .28]], .008], ['f', 'head', [[.40, .465], [.40, .575], [.70, .585], [.70, .475]], .006, [[.475, .522, .046], [.62, .526, .046]]], ['f', 'amber', [[.73, .48], [.73, .585], [.86, .60], [.86, .49]], .004], ['s', 'mesh', [[.52, .52], [.55, .80], [.74, .82], [.70, .52]], .008],
      ['r', 'tail', [[.40, .66], [.40, .80], [.80, .80], [.80, .66]], .006, [[.42, .675], [.42, .785], [.50, .785], [.50, .675]]], ['r', 'mesh', [[-1, .64], [-1, .82], [.36, .82], [.36, .64]], .006], ['r', 'void', [[-1, 0], [-1, .36], [.5, .36], [.5, 0]], .01]],
    vents: [[[.12, -1.62], [.5, -1.62], [.5, -1.38], [.12, -1.38]]], doors: [[-.58, .48]], splitter: .05, diffuser: 1, skirt: 1, plate: [.5, .48], exhaust: [[.17, .28, .04, 0], [.28, .28, .04, 0]], pod: [[.15, .43], [.70, -1.86], .085], louvres: 1, logoZ: 0,
    wing: { planes: [[.80, 1.23, 1.58, .36, 10, 0]], plates: [[.80, [[1.40, .90], [1.50, 1.24], [1.62, 1.33], [1.98, 1.38], [2.0, 1.16], [1.80, 1.1], [1.76, .90]]]], struts: [] }, cg: .42 },
  bincombe: { ax: [-1.2, 1.2], zF: -1.98, zR: 2.04, hw: [.755, .765, .755], cF: .1, cR: .1, crisp: .15, haunch: .018,
    bot: [.24, .24, .24, .24, .23, .22, .22, .22, .23, .26, .3, .3, .3], top: [.74, .745, .77, .815, .87, .895, .905, .915, .925, .925, .915, .905, .90],
    F: [.05, .02, .0, .0, .005, .015, .035, .08], S: [.05, .01, .0, .004, .0, .014, .03, .06], R: [.06, .02, 0, 0, .015, .03, .045, .08], crown: [[-1.98, 0], [-1.85, .02], [-1.2, .045], [0, .045], [1.4, .035], [2.04, .0]],
    gh: { ws: -.78, wsc: .13, rs: 1.36, rsc: .1, b: [.655, .675, .63], rf: -.2, rfc: .06, rr: .84, rrc: .07, h: [.525, .55, .52], y: [1.325, 1.345, 1.31], crown: .04, bulge: .024 },
    win: { ws: [[-2, .08], [1.95, .08], [1.93, .9], [-2, .92]], side: [[[3.05, .10], [5.85, .10], [5.85, .86], [3.1, .86]], [[6.1, .10], [8.5, .12], [8.0, .80], [6.1, .86]]], rear: [[10.0, .14], [14, .12], [14, .88], [10.1, .86]] },
    wheel: { R: .305, w: .205, x: .735, arch: .345, rr: .175, style: 'mini' }, flare: { a: .07, w: [.115, .115, .125], box: 0 },
    cuts: [['f', 'mesh', [[-1, .535], [-1, .68], [.62, .69], [.62, .535]], .02], ['f', 'mesh', [[-1, .30], [-1, .39], [.4, .39], [.4, .30]], .02], ['f', 'amber', [[.44, .41], [.44, .46], [.6, .46], [.6, .41]], .006], ['r', 'tail', [[.52, .58], [.52, .72], [.80, .73], [.80, .59]], .012, [[.53, .59], [.53, .64], [.64, .64], [.64, .59]]]],
    lamps: [[.515, .612, .082]], doors: [[-.60, .56]], chromeBumper: 1, plate: [.5, .50], exhaust: [[.4, .24, .03, 0]], pod: [[.13, .38], [.70, -2.05], .088], wing: { planes: [[.60, .895, 1.88, .13, 26, 0]], plates: [], struts: [] }, cg: .47 },
  severalls: { ax: [-1.22, 1.22], zF: -1.92, zR: 1.78, hw: [.80, .81, .80], cF: .22, cR: .14, crisp: .12, haunch: .03,
    bot: [.19, .19, .19, .19, .19, .19, .19, .2, .21, .24, .27, .28, .28], top: [.70, .71, .75, .82, .90, .935, .95, .96, .975, .98, .975, .97, .965],
    F: [.03, 0, .0, .015, .04, .075, .12, .2], S: [.05, .0, .012, .02, .008, .0, .015, .055], R: [.08, .02, 0, .004, .045, .055, .07, .12], crown: [[-1.92, 0], [-1.75, .04], [-1.3, .06], [-.9, .055], [0, .05], [1.78, 0]],
    gh: { ws: -.93, wsc: .22, rs: 1.6, rsc: .12, b: [.675, .715, .67], rf: -.2, rfc: .1, rr: 1.28, rrc: .07, h: [.52, .56, .535], y: [1.36, 1.385, 1.35], crown: .035, bulge: .024 },
    win: { ws: [[-2, .06], [1.9, .06], [1.86, .9], [-2, .93]], side: [[[3.2, .08], [5.9, .08], [5.9, .85], [3.3, .85]], [[6.2, .08], [8.2, .14], [8.0, .80], [6.2, .85]]], rear: [[10.2, .14], [14, .12], [14, .85], [10.3, .83]] },
    wheel: { R: .315, w: .215, x: .785, arch: .365, rr: .222, style: 'five' }, flare: { a: .075, w: [.12, .10, .12], box: .35 },
    cuts: [['f', 'mesh', [[-1, .59], [-1, .635], [.3, .635], [.26, .59]], .01], ['f', 'mesh', [[-1, .25], [-1, .48], [.4, .48], [.5, .27]], .02], ['f', 'head', [[.43, .565], [.42, .63], [.60, .67], [.84, .725], [.94, .735], [.86, .63], [.62, .56]], .02, [[.52, .605, .04], [.68, .625, .045]]], ['f', 'lamp', circ(.66, .37, .06), 0, [[.66, .37, .054]]],
      ['r', 'tail', [[.52, .66], [.50, .88], [.60, .91], [.86, .91], [.90, .80], [.78, .67]], .015, [[.53, .68], [.53, .74], [.66, .74], [.66, .68]]], ['r', 'mesh', [[-1, .30], [-1, .385], [.3, .385], [.38, .30]], .01]],
    vents: [[[.14, -1.42], [.36, -1.38], [.36, -1.27], [.14, -1.3]]], doors: [[-.56, .52]], roofScoop: [0, .13, .055, .32], splitter: .035, skirt: 1, plate: [.6, .52], exhaust: [[.46, .25, .045, 0]], wing: { planes: [[.53, 1.352, 1.25, .23, 9, 0]], plates: [[.535, [[1.16, 1.325], [1.24, 1.365], [1.49, 1.45], [1.50, 1.36], [1.36, 1.30]]]], struts: [] }, cg: .46 },
  windwhistle: { ax: [-1.5, 1.45], zF: -2.32, zR: 2.38, hw: [.86, .86, .86], cF: .16, cR: .07, crisp: .35, haunch: .0,
    bot: [.42, .42, .42, .41, .40, .39, .39, .39, .40, .44, .50, .50, .50], top: [1.04, 1.045, 1.07, 1.10, 1.14, 1.15, 1.155, 1.16, 1.16, 1.16, 1.16, 1.16, 1.16],
    F: [.05, 0, 0, .02, .04, .045, .06, .12], S: [.04, 0, .01, .03, .01, .0, .01, .04], R: [.05, 0, 0, .03, .03, .03, .03, .05], crown: [[-2.32, 0], [-2.15, .03], [-1.5, .06], [-.9, .05], [2.38, .0]],
    gh: { ws: -1.02, wsc: .17, rs: .58, rsc: .06, b: [.70, .735, .70], rf: -.42, rfc: .08, rr: .42, rrc: .06, h: [.58, .60, .585], y: [1.70, 1.72, 1.69], crown: .04, bulge: .02 },
    win: { ws: [[-2, .06], [1.92, .06], [1.9, .9], [-2, .92]], side: [[[3.2, .06], [8.2, .06], [8.1, .87], [3.3, .87]]], rear: [[10.2, .14], [14, .14], [14, .84], [10.2, .84]] },
    wheel: { R: .4, w: .27, x: .80, arch: .485, rr: .215, style: 'steel' }, flare: { a: .10, w: [.12, .12, .12], box: .8 },
    cuts: [['f', 'mesh', [[-1, .80], [-1, .95], [.44, .95], [.42, .80]], .02], ['f', 'head', [[.50, .80], [.49, .955], [.74, .98], [.90, .985], [.88, .85], [.74, .80]], .015, [[.60, .88, .055], [.74, .895, .045]]], ['f', 'mesh', [[-1, .52], [-1, .66], [.5, .66], [.56, .54]], .015], ['r', 'tail', [[.72, .78], [.72, 1.06], [.84, 1.06], [.84, .78]], .008, [[.735, .80], [.735, .88], [.825, .88], [.825, .80]]]],
    bed: 1, doors: [[-.66, .48]], bullbar: 1, plate: [.62, .62], exhaust: [[.62, .46, .035, 0]], roofPod: [[.13, .38], .075], cg: .68 },
};
const car = (id, name, drive, stats, price, blurb) => ({ id, name, blurb, drive, ...Object.fromEntries(['power', 'grip', 'weight', 'topSpeed', 'accel', 'handling'].map((k, i) => [k, stats[i]])), price, body: BODY_SPEC[id] });
export const CARS = [
  car('curriott', 'Curriott WRC', 'AWD', [92, 95, 38, 128, 96, 94], 48000, 'Wide-body top-class hatch with a twin-deck wing. Sticks to Hewish Lane like glue.'),
  car('hamstone', 'Hamstone RS', 'AWD', [84, 88, 48, 134, 88, 84], 32000, 'Turbo four-door from the golden years: bonnet scoop, gold wheels and a boot-mounted wing.'),
  car('parrett', 'Parrett Turbo', 'AWD', [100, 78, 30, 140, 98, 66], 60000, 'Mid-engined eighties monster. All boost and no manners.'),
  car('bincombe', 'Bincombe 1600', 'RWD', [52, 62, 28, 112, 58, 72], 9000, 'Two doors, bubble arches and a live rear axle. Steer it with the throttle.'),
  car('severalls', 'Severalls Kit', 'FWD', [60, 74, 26, 118, 66, 80], 0, 'Screaming front-drive hatch in a wide kit body. Everybody starts here.'),
  car('windwhistle', 'Windwhistle Raider', 'AWD', [72, 82, 82, 108, 62, 58], 24000, 'Farm pick-up built for desert raids. Ruts, fords and hedge roots are all road to it.'),
];

/* Texture atlas (in 2048 units): left side, right side (each nose->tail centreline), top view, then small decals. */
const SIDE_H = 594, TOP_Y = 1188, TOP_W = 1800, TOP_H = 800, SW = i => [1660 + i * 48, 1992, 44, 52];
const DECAL = { banner: [4, 1992, 700, 52], wing: [712, 1992, 900, 52], plateR: [1804, 1192, 240, 56], plateF: [1804, 1252, 240, 56], ends: [1804, 1314, 240, 200], names: [1804, 1520, 240, 60] };
const slot = (r, f, flipX) => PT((v, m) => { const [a, b] = f(v.p[0] * (m ? -1 : 1), v.p[1], v.p[2], v); return [r[0] + r[2] * clamp(flipX ? 1 - a : a), r[1] + r[3] * clamp(1 - b)]; });
const swatch = [0, 1, 2, 3].map(i => { const r = SW(i); return PT(() => [r[0] + 22, r[1] + 26]); });

function planOf(S) {
  const { zF, zR, ax: [a, b], hw: [f, m, r], cF, cR } = S, L = b - a;
  return [[0, zF], [.5 * f, zF + .2 * cF], [.83 * f, zF + cF], [.965 * f, zF + cF * 2.25], [f, a], [lerp(f, m, .7), a + .3 * L], [m, a + .5 * L], [lerp(r, m, .7), a + .7 * L], [r, b], [.97 * r, zR - cR * 2.25], [.85 * r, zR - cR], [.5 * r, zR - .2 * cR], [0, zR]];
}
const ring = (z0, c0, z1, c1, [a, m, b]) => { const s = z0 + c0 * 1.6, e = z1 - c1 * 1.6, w = k => k < .5 ? lerp(a, m, sin(k * PI)) : lerp(b, m, sin(k * PI)); return [[0, z0], [.55 * a, z0 + .2 * c0], [.9 * a, z0 + .8 * c0], ...[0, 1, 2, 3, 4, 5, 6].map(i => [w(i / 6), lerp(s, e, i / 6)]), [.9 * b, z1 - .8 * c1], [.55 * b, z1 - .2 * c1], [0, z1]]; };

/** Builds the body into B. Returns measurements the livery painter and buildCar need. */
function bodywork(B, S, q) {
  const hi = q === 'high', mid = q !== 'flat', { ax, wheel: W, gh: H } = S, P = planOf(S), t = [0]; for (let i = 1; i < 13; i++) t.push(t[i - 1] + hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); const T = t[12];
  const px = spline(t, P.map(p => p[0]), true), pz = spline(t, P.map(p => p[1])), nrm = t.map((a, i) => { if (!i) return [0, -1]; if (i === 12) return [0, 1]; const dx = px(a + .01) - px(a - .01), dz = pz(a + .01) - pz(a - .01), l = hypot(dx, dz); return [dz / l, -dx / l]; });
  const rows = TY.map((ty, r) => P.map((p, c) => { const [nx, nz] = nrm[c], f = ss(.25, .92, -nz), b = ss(.25, .92, nz), k = S.F[r] * f + S.R[r] * b + S.S[r] * (1 - f - b); return [p[0] - nx * k, lerp(S.bot[c], S.top[c], ty), p[1] - nz * k]; }));
  const yc = W.R, Ra = W.arch, wd = (z, y, a) => hypot(z - ax[a], y - yc), nu = hi ? 112 : 30;
  const G = shell(rows, t, TY, nu, hi ? 2 : 1, S.crisp, p => p[1], S.haunch && (v => { const d = min(wd(v.p[2], v.p[1], 0), wd(v.p[2], v.p[1], 1)); return mad(v.p, [v.n[0], 0, 0], S.haunch * (1 - ss(Ra + .04, Ra + .36, d)) * abs(v.n[0])); }));
  const D0 = (() => { let a = 0, b = T; for (let i = 0; i < 30; i++) { const m = (a + b) / 2; pz(m) < 0 ? a = m : b = m; } return a; })();
  // --- measuring the finished wall
  const inCol = (c, y) => { let j = 0; while (j < c.length - 2 && c[j + 1].p[1] < y) j++; const a = c[j].p, b = c[j + 1].p, k = clamp((y - a[1]) / (b[1] - a[1])); return mix3(a, b, k); };
  const sideX = (z, y) => { let a = null; for (const c of G) { if (abs(c[3].n[0]) < .25) { if (a) break; continue; } const p = inCol(c, y); if (a && p[2] >= z) return lerp(a[0], p[0], clamp((z - a[2]) / (p[2] - a[2]))); if (!a && p[2] >= z) return p[0]; a = p; } return a[0]; };
  const botY = z => { for (const c of G) if (c[0].p[2] >= z) return c[0].p[1]; return S.bot[12]; }, surf = (d, y) => { const i = clamp(d / T * nu, 0, nu - .001), k = i | 0, a = inCol(G[k], y), b = inCol(G[k + 1], y), j = min(G[0].length - 2, max(1, G[k].findIndex(v => v.p[1] > y))); return { p: mix3(a, b, i - k), n: unit(mix3(G[k][j].n, G[k + 1][j].n, i - k)) }; };
  const E = G.map(c => c[c.length - 1]), crown = keyed(S.crown), deckY = (x, z) => { for (let i = 1; i < E.length; i++) if (E[i].p[2] >= z) { const e = mix3(E[i - 1].p, E[i].p, clamp((z - E[i - 1].p[2]) / (E[i].p[2] - E[i - 1].p[2] || 1))); return e[1] + crown(z) * (1 - min(1, abs(x) / max(e[0], .05)) ** 2.4) + (S.hood ? hood(x, z) : 0); } return E[E.length - 1].p[1]; };
  const hood = (x, z) => S.hood[1] * (1 - ss(S.hood[0] - .05, S.hood[0] + .03, abs(x) + (z + 1.4) * .1)) * ss(S.zF + .16, S.zF + .5, z) * (1 - ss(H.ws - .1, H.ws + .15, z));
  // --- paint charts
  const HT = max(...H.y) + H.crown + .06, W2 = max(...S.hw) + S.flare.a + .05, L = S.zR - S.zF, sx = 2048 / T, sy = SIDE_H / (HT - .1), tx = TOP_W / (L + .04), ty = TOP_H / (2 * W2);
  const strip = (d, y, m) => [m ? d * sx : 2048 - d * sx, (m ? 0 : SIDE_H) + clamp((HT - y) * sy, 2, SIDE_H - 2)], WALL = PT((v, m) => strip(v.q[0], v.p[1], m)), SIDEZ = PT((v, m) => strip(v.p[2] + D0, v.p[1], m)), TOP = PT((v, m) => [(v.p[2] - S.zF + .02) * tx, TOP_Y + (W2 - v.p[0] * (m ? -1 : 1)) * ty]);
  const M = { T, D0, zF: S.zF, zR: S.zR, HT, W2, sx, sy, tx, ty, L, yB: S.top[6], xB: S.hw[1] - .05, ax, Ra, yc, S, hood: H.ws, aF: -D0, aR: T - D0 };

  // --- greenhouse
  const gb = ring(H.ws, H.wsc, H.rs, H.rsc, H.b), gr = ring(H.rf, H.rfc, H.rr, H.rrc, H.h), gY = c => c < 3 ? H.y[0] - (c === 2 ? .012 : 0) : c > 9 ? H.y[2] - (c === 10 ? .012 : 0) : lerp(c < 6 ? H.y[0] : H.y[2], H.y[1], 1 - abs(c - 6) / 3), GF = [0, .3, .62, .9, 1], GH = [0, .27, .56, .83, 1], BU = [0, .9, 1, .55, 0];
  const base = gb.map(([x, z]) => [x, deckY(x, z) - .018, z]), gt = [0]; for (let i = 1; i < 13; i++) gt.push(gt[i - 1] + hypot(gb[i][0] - gb[i - 1][0], gb[i][1] - gb[i - 1][1]) * .5 + hypot(gr[i][0] - gr[i - 1][0], gr[i][1] - gr[i - 1][1]) * .5);
  const gn = gb.map((p, i) => { const a = gb[max(0, i - 1)], b = gb[min(12, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = hypot(dx, dz); return !i ? [0, -1] : i === 12 ? [0, 1] : [dz / l, -dx / l]; }), gH = H.y[1] - base[6][1];
  const gRows = GF.map((f, r) => base.map((b, c) => [lerp(b[0], gr[c][0], GH[r]) + gn[c][0] * H.bulge * BU[r], lerp(b[1], gY(c), f), lerp(b[2], gr[c][1], GH[r]) + gn[c][1] * H.bulge * BU[r]]));
  const K = shell(gRows, gt, GF, hi ? 76 : 22, hi ? 3 : 1, S.crisp * .5, (p, v) => v * gH), tc = c => c <= 0 ? c * .3 : c >= 12 ? gt[12] + (c - 12) * .3 : lerp(gt[c | 0], gt[(c | 0) + 1], c % 1), wp = (p, r = .02) => { const f = poly(p.map(([c, h]) => [tc(c), h * gH]), 0), g = p.map(([c, h]) => [tc(c), h * gH]), m = g.reduce((a, b) => [a[0] + b[0] / g.length, a[1] + b[1] / g.length], [0, 0]), s = poly(g.map(([a, b]) => [a - Math.sign(a - m[0]) * r, b - Math.sign(b - m[1]) * r]), r); return v => v.q[0] < 0 ? f(v.q) : s(v.q); };
  let gw = quads(K); const fine = 1, IN = v => v.n.map(n => -n * .014);
  const glaze = (pts, name) => {
    const c = cut(gw, wp(pts), fine); gw = c.out; if (!mid) return B.add(GLASS, c.ins); if (hi) B.add(GLOSS, reveal(c.rim, IN)); let g = c.ins;
    if (name === 'ws') { const y1 = pts[2][1] * gH, k = cut(g, v => y1 - .125 - v.q[1], fine), w = tc(pts[1][0]); B.add(slot(DECAL.banner, (x, y, z, v) => [x / (w * 1.72) + .5, (v.q[1] - y1 + .125) / .15], true), push(k.ins, -.003)); g = k.out; }
    if (hi) { const f = cut(g, v => -.016 - wp(pts)(v), 0); B.add(GLOSS, push(f.ins, -.006)); g = push(f.out, -.006); } B.add(GLASS, g);
  };
  if (S.win.post) { const c = cut(gw, wp(S.win.post, .004), fine); gw = c.out; B.add(GLOSS, c.ins); } glaze(S.win.ws, 'ws'); for (const w of S.win.side) glaze(w); glaze(S.win.rear, 'rear'); B.add(SIDEZ, gw);
  const rE = K.map(c => c[c.length - 1]), rcrown = z => H.crown * ss(H.rf, H.rf + .25, z) * (1 - ss(H.rr - .3, H.rr, z)), roof = deck(rE, rcrown, hi ? 9 : 3); B.add(TOP, quads(roof));
  const roofY = z => { for (let i = 1; i < roof.length; i++) if (roof[i][0].p[2] >= z) return roof[i][roof[i].length - 1].p[1]; return H.y[2]; };
  M.roof = [H.rf, H.rr]; M.gt = gt;

  // --- bonnet and boot
  let dk = quads(deck(E, crown, hi ? 10 : 5, S.hood && hood)); const out = gb.map(([x, z]) => [max(0, x - .03), z + (z < 0 ? .03 : -.03)]), cab = [...out, ...out.slice(1, -1).reverse().map(([x, z]) => [-x, z])]; dk = cut(dk, v => poly(cab)(v.q), 0).out;
  if (mid) for (const v of hi ? S.vents || [] : (S.vents || []).slice(0, 1)) { const c = cut(dk, w => poly(v, .008)(w.q), fine); dk = c.out; if (mid) B.add(GLOSS, reveal(c.rim, () => [0, -.045, 0])); B.add(MESH, map(c.ins, w => V(mad(w.p, [0, 1, 0], mid ? -.03 : 0), w.n))); }
  if (S.bed) { const z0 = H.rs + .06, z1 = S.zR - .09, c = cut(dk, poly2(v => v.q, [[-2, z0], [.77, z0], [.77, z1], [-2, z1]]), 0); dk = c.out; B.add(BLK, reveal(c.rim, () => [0, -.4, 0])); B.add(BLK, map(c.ins, v => V([v.p[0], .76, v.p[2]]))); }
  B.add(TOP, dk);

  // --- body sides: arches, lamps, intakes
  let wall = quads(G); for (const a of [0, 1]) wall = cut(wall, v => abs(v.n[0]) < .1 ? 1 : (v.p[1] > yc ? wd(v.p[2], v.p[1], a) : abs(v.p[2] - ax[a])) - Ra - .012, fine).out;
  const lampAt = (d, y, r, kind, back = .02) => { const s = surf(d, y), dir = unit([s.n[0] * .35, s.n[1] * .2, s.n[2]]), X = aim(mad(s.p, dir, -back), dir), n = hi ? 20 : 10; B.add(CHR, xf(flip(revolve([[-.03, r * .35], [-.022, r * .7], [-.002, r]], n, 60)), X)); B.add(kind, xf(revolve([[-.026, r * .5], [-.006, r * .42], [.004, r * .22], [.006, .001]], n, 60), X)); if (hi) B.add(DCHR, xf(revolve([[-.004, r * 1.12], [.004, r * 1.1], [.004, r], [-.01, r * .98]], n), X)); };
  for (const [where, kind, pts, r = .01, extra] of S.cuts) {
    const f = poly(pts, r), at = where === 'f' ? v => v.p[2] > 0 ? 9 : f(v.q) : where === 'r' ? v => v.p[2] < 0 ? 9 : f([T - v.q[0], v.q[1]]) : v => f([v.p[2], v.p[1]]), c = cut(wall, at, hi && (kind === 'head' || kind === 'tail') ? 2 : 1); wall = c.out;
    const z = where === 'f' ? 1 : where === 'r' ? -1 : 0, deep = !mid || (!hi && kind !== 'void' && kind !== 'mesh') ? 0 : kind === 'void' ? .12 : kind === 'tail' ? .022 : kind === 'amber' ? .006 : .045, sh = z ? () => [0, 0, z * deep] : () => [-deep, 0, 0], sink = (T, k = 1) => map(T, v => V(mad(v.p, sh(v), k), v.n, v.q));
    if (deep) B.add(kind === 'tail' ? GLOSS : BLK, reveal(c.rim, sh)); if (kind === 'void') continue; const fl = sink(c.ins);
    if (kind === 'mesh') { B.add(MESH, fl); continue; } if (kind === 'amber') { B.add(ORANGE, fl); continue; }
    if (hi) B.add(LENS, c.ins);
    if (kind === 'tail') { const rv = cut(fl, v => poly(extra, .003)([T - v.q[0], v.q[1]]), fine); B.add(REV, rv.ins); if (!hi) { B.add(TAIL, rv.out); continue; } const a = cut(rv.out, v => at(v) + .012, 0), b = cut(a.ins, v => at(v) + .026, 0); B.add(GLOSS, a.out); B.add(TAIL, b.out); const bar = cut(b.ins, v => abs(((v.q[1] * 40) % 1 + 1) % 1 - .5) / 40 - .0045, 1); B.add(TAIL, bar.ins); B.add(RED, bar.out); continue; }
    if (hi && kind === 'head') { const a = cut(fl, v => at(v) + .006, 0), b = cut(a.ins, v => at(v) + .013, 0); B.add(GLOSS, [...a.out, ...b.ins]); B.add(HEAD, b.out); } else B.add(kind === 'head' ? DCHR : GLOSS, fl);
    if (mid) for (const [d, y, rr] of extra) lampAt(d, y, rr, HEAD, hi ? .022 : -.012); else B.add(HEAD, map(c.ins, v => V(mad(v.p, v.n, .002), v.n)));
  }
  B.add(WALL, wall);
  if (S.lamps) for (const [d, y, r] of S.lamps) { const s = surf(d, y), X = aim(mad(s.p, [0, 0, -1], .012), [0, 0, -1]); B.add(CHR, xf(revolve([[-.05, r * 1.06], [.0, r * 1.06], [.006, r], [-.006, r * .94]], 24), X)); lampAt(d, y, r * .92, HEAD, -.006); if (hi) B.add(LENS, xf(revolve([[-.004, r * .94], [.012, r * .6], [.018, .001]], 24, 60), X)); }

  // --- flares, arch liners, wheel wells
  const n = hi ? 40 : 10, F = S.flare, prof = hi && F.box > .5 ? [[1, -.01], [.94, .5], [.86, .86], [.74, 1], [.2, 1.05], [.05, 1.02], [0, .95]] : hi ? [[1, -.01], [.85, .22], [.68, .48], [.48, .74], [.28, .92], [.1, 1], [.02, .99], [0, .93]] : F.box > .5 ? [[1, -.01], [.82, .9], [0, 1]] : [[1, -.01], [.6, .7], [0, 1]];
  for (const a of [0, 1]) {
    const zc = ax[a], legs = hi ? [1, .66, .33] : [1, .5], path = [...legs.map(k => [-1, 0, k]), ...[...Array(n + 1)].map((_, i) => [-cos(i / n * PI), sin(i / n * PI), 0]), ...legs.slice().reverse().map(k => [1, 0, k])].map(([dz, dy, leg]) => { const z = zc + dz * Ra; return { dz, dy, z, y: yc + dy * Ra - leg * (yc - min(yc - .02, botY(z))) }; });
    const edge = path.map(p => { const w = lerp(p.dz < 0 ? F.w[0] : F.w[2], F.w[1], ss(.5, 1, p.dy)) * (F.box > .5 ? 1 + .42 * (2 * abs(p.dz * p.dy)) ** 3 : 1), pts = prof.map(([r, o]) => { const z = p.z + p.dz * w * r, y = p.y + p.dy * w * r; return [sideX(z, y) + F.a * o, y, z]; }); const e = pts[pts.length - 1]; pts.push([e[0] - .028, e[1], e[2]]); return pts; }), sk = [], ln = [], cap = [];
    for (let i = 0; i < edge.length - 1; i++) { for (let j = 0; j < edge[0].length - 1; j++) sk.push(...Q(edge[i][j], edge[i][j + 1], edge[i + 1][j + 1], edge[i + 1][j])); const e = edge[i].at(-1), g = edge[i + 1].at(-1), x = .47; ln.push(...Q(e, [x, e[1], e[2]], [x, g[1], g[2]], g)); }
    for (const e of [edge[0], edge.at(-1)]) for (let j = 1; j < e.length - 1; j++) cap.push([e[0], e[j], e[j + 1]]);
    B.add(SIDEZ, facing(crease(sk, hi ? 28 : 50), p => [.6, (p[1] - yc) * .8, (p[2] - zc) * .8])); B.add(DARK, facing(crease(ln, 60), p => [0, yc - p[1], zc - p[2]])); B.add(BLK, facing(crease(cap), () => [0, -1, 0]));
    B.add(DARK, facing(crease(path.slice(0, -1).map((p, i) => [[.47, yc - .1, zc], [.47, p.y, p.z], [.47, path[i + 1].y, path[i + 1].z]])), () => [1, 0, 0]));
  }
  // --- floor
  const fl = (x, z0, z1) => B.add(DARK, facing(crease(Q([0, 0, z0], [x, 0, z0], [x, 0, z1], [0, 0, z1]).map(t => t.map(p => [p[0], botY(p[2]) + .015, p[2]]))), () => [0, -1, 0])); fl(.47, ax[0] - Ra, ax[0] + Ra); fl(.47, ax[1] - Ra, ax[1] + Ra); fl(S.hw[0] - .09, ax[0] + Ra, ax[1] - Ra); fl(.62, S.zF + .1, ax[0] - Ra); if (!S.diffuser) fl(.62, ax[1] + Ra, S.zR - .08);
  Object.assign(M, { surf, sideX, botY, deckY, roofY, hw: S.hw });
  if (mid) trim(B, S, M, hi, { gb, gr, base, WALL, SIDEZ, TOP, E }); else { B.add(BLK, rbox([S.hw[1] - .02, S.gh.ws ? M.yB + .07 : 1, H.ws + .42], [.2, .13, .09], .03)); }
  return M;
}
const poly2 = (get, P) => { const f = poly(P); return v => f(get(v)); };

/** Everything bolted on: aero, mirrors, wing, lamps, interior. */
function trim(B, S, M, hi, { gb, gr, base, TOP }) {
  const H = S.gh, { ax, Ra } = M, hoop = (d0, d1, n, f) => { const s = []; for (let i = 0; i <= n; i++) s.push(f(lerp(d0, d1, i / n), i / n)); return s; }, seg = hi ? 8 : 5;
  if (S.splitter) B.add(CARB, loft(hoop(0, 1.0, hi ? 22 : 6, (d, k) => { const { p, n } = M.surf(d, .2), o = S.splitter * (1 - k * .55), a = unit([n[0], 0, n[2]]), e = mad(p, a, o), i = mad(p, a, -.12), y = S.bot[0] - .012; return [[e[0], y, e[2]], [e[0], y - .014, e[2]], [i[0], y - .014, i[2]], [i[0], y + .004, i[2]]]; }), { deg: 40 }));
  if (S.canards && hi) for (const [y, l] of [[.34, .24], [.455, .2]]) B.add(CARB, loft(hoop(.80, .80 + l, 5, (d, k) => { const { p, n } = M.surf(d, y), a = unit([n[0], 0, n[2]]), Y = y + k * .05, e = mad(p, a, .055 * sin(PI * (.25 + k * .7)) + .004), i = mad(p, a, -.02); return [[e[0], Y + .012, e[2]], [e[0], Y - .002, e[2]], [i[0], Y - .008, i[2]], [i[0], Y, i[2]]]; })));
  if (S.skirt) B.add(CARB, loft(hoop(ax[0] + Ra + .06, ax[1] - Ra - .06, 8, z => { const y = M.botY(z), x = M.sideX(z, y + .06); return [[x - .05, y + .05, z], [x + .012, y + .045, z], [x + .055, y + .008, z], [x + .055, y - .012, z], [x - .05, y - .012, z]]; })));
  if (S.diffuser) { const z1 = S.zR - .02, z0 = z1 - .62, y0 = .17, y1 = .345, w = .47; B.add(CARB, loft([[z0, y0], [lerp(z0, z1, .5), lerp(y0, y1, .36)], [z1, y1]].map(([z, y]) => [[0, y, z], [w, y, z], [w, y + .012, z], [0, y + .012, z]]), { cap: 2 })); for (const x of hi ? [.115, .235, .355, .47] : [.235, .47]) B.add(CARB, plate([[z0 + .12, y0 - .01], [z1 + .015, y0 + .0], [z1 + .015, y1], [z0 + .12, y0 + .06]], .008, (z, y, t) => [x + t, y, z])); B.add(DARK, facing(crease(Q([0, .16, z0 + .1], [.6, .16, z0 + .1], [.6, .5, z0 + .1], [0, .5, z0 + .1])), () => [0, 0, 1])); if (hi) { B.add(TAIL, rbox([0, y1 + .035, S.zR - .012], [.05, .055, .02], .004), 0); } }
  const exhausts = []; for (const [x, y, r, oval] of S.exhaust) { const z = S.zR + .015, X = at(x, y, z, 0, -PI / 2), sh = T => xf(xf(T, X), new THREE.Matrix4().makeTranslation(x, y, 0).multiply(new THREE.Matrix4().makeScale(oval ? 1.5 : 1, 1, 1)).multiply(new THREE.Matrix4().makeTranslation(-x, -y, 0))); B.add(EXH, sh(revolve([[-.3, r], [0, r], [.004, r * .97], [0, r * .9], [-.05, r * .88]], hi ? 24 : 10)), 0); B.add(DARK, sh(revolve([[-.05, r * .9], [-.05, .001]], 12)), 0); exhausts.push(new THREE.Vector3(x, y, z + .02)); }
  M.exhausts = exhausts;
  // mirrors, handles, pins, tow loops, mud flaps, plates
  const mz = lerp(gb[3][1], gb[4][1], .25), my = M.deckY(H.b[0], mz) + .105, mx = S.hw[1] + .055; B.add(swatch[1], blob([mx, my, mz], [.088, .052, .058], .6, hi ? 18 : 8, hi ? 10 : 4)); B.add(CHR, facing(crease(Q([mx - .066, my - .034, mz + .057], [mx + .066, my - .034, mz + .057], [mx + .068, my + .034, mz + .057], [mx - .064, my + .034, mz + .057])), () => [0, 0, 1])); B.add(BLK, loft([[.68, my - .09, mz + .03], [mx - .04, my - .035, mz]].map(([x, y, z]) => [[x, y, z - .03], [x, y + .022, z], [x, y, z + .03], [x, y - .014, z]])));
  for (const [z0, z1] of S.doors) if (hi) { const z = z1 - .13, y = M.yB - .115, x = M.sideX(z, y); B.add(BLK, rbox([x + .004, y, z], [.022, .026, .16], .006)); B.add(DARK, rbox([x - .006, y - .012, z], [.02, .05, .12], .008)); }
  if (hi) { for (const [x, z] of [[.42, S.zF + .3], [.5, H.ws - .02]]) B.add(STEEL, geo(new THREE.CylinderGeometry(.014, .016, .012, 12), at(x, M.deckY(x, z) + .004, z))); const s = M.surf(.24, .36).p, e = M.surf(M.T - .4, .41).p; for (const [p, k] of [[s, -1], [e, 1]]) B.add(STRAP, tube([[p[0], p[1] + .03, p[2] - k * .03], [p[0], p[1] + .03, p[2] + k * .05], [p[0], p[1] - .06, p[2] + k * .06], [p[0], p[1] - .06, p[2] - k * .03]], .009, 6, .03), 0); }
  const flap = (a, y0, y1, w) => { const z = ax[a] + Ra + (a ? .05 : .035), x = S.wheel.x; for (const [m, k0, k1] of [[BLK, 0, .74], [FLAP, .74, 1]]) B.add(m, loft([k0, lerp(k0, k1, .5), k1].map(k => [lerp(y1, y0, k), .035 * k * k]).map(([y, d]) => [[x - w / 2, y, z + d], [x + w / 2, y, z + d], [x + w / 2, y, z + d + .008], [x - w / 2, y, z + d + .008]]))) ; }; flap(0, .10, M.botY(ax[0] + Ra) + .06, S.wheel.w * .98); flap(1, .10, M.botY(ax[1] + Ra) + .08, S.wheel.w * 1.02);
  const [pw_, py] = S.plate, np = (d, y, z, slotR, flipX) => { const { p } = M.surf(d, y), s = Math.sign(z), Z = p[2] + s * .008, box = rbox([0, y, Z], [pw_, .112, .01], .003); B.add(slot(slotR, (x, Y) => [x / pw_ + .5, (Y - y) / .112 + .5], flipX), box, 0); }; np(M.T, py, 1, DECAL.plateR, false); if (!S.pod) np(0, .52, -1, DECAL.plateF, true);
  // roof vent, aerials, bonnet scoop
  const scoop = (yAt, z0, w, h, l, mat) => { const f = (u, v) => { const s = v * 2 - 1, x = s * w * (1 - u * .25), H_ = h * (1 - u ** 1.6) + .004; return [x, yAt(x, z0 + u * l) + H_ * (1 - abs(s) ** 5) - .006, z0 + u * l]; }; B.add(mat, facing(grid(f, hi ? 14 : 6, hi ? 20 : 10), () => [0, 1, 0]), 0); const n = hi ? 20 : 10, S_ = []; for (let j = 0; j < n; j++) { const a = f(0, j / n), b = f(0, (j + 1) / n), c = [a[0], yAt(a[0], z0) - .01, z0 + .02], d = [b[0], yAt(b[0], z0) - .01, z0 + .02]; S_.push(...Q([a[0], a[1], z0 + .02], [b[0], b[1], z0 + .02], d, c)); } B.add(MESH, facing(crease(S_), () => [0, 0, -1]), 0); B.add(mat, facing(grid((u, v) => { const p = f(0, v), q = f(.02, v); return u < .5 ? [p[0], p[1], p[2] - .004] : [p[0] * .95, p[1] - .012, p[2] + .02]; }, 1, n), () => [0, -1, -.4]), 0); };
  if (S.roofScoop) { const [z, w, h, l] = S.roofScoop; scoop((x, Z) => M.roofY(Z) - .01 - (x * x) * .1, z, w, h, l, TOP); } if (S.bonnetScoop) { const [z, l, w, h] = S.bonnetScoop; scoop(M.deckY, z, w, h, l, TOP); }
  if (hi) { const z = H.rr - .22, y = M.roofY(z); B.add(BLK, geo(new THREE.CylinderGeometry(.003, .005, .3, 6), at(.16, y + .14, z, .35)), 0); B.add(BLK, blob([-.16, y + .01, z], [.035, .022, .05], .7, 10, 6), 0); for (const z of [.0]) for (const x of [.2]) { const w = H.ws; B.add(BLK, tube([[x + .28, M.deckY(x, w) + .03, w + .02], [x - .22, M.deckY(0, w) + .085, w + .015]], .006, 5), 0); B.add(BLK, tube([[x - .22, M.deckY(0, w) + .03, w - .01], [x - .55, M.deckY(0, w) + .08, w + .03]], .006, 5), 0); } }
  if (S.louvres && hi) for (let i = 0; i < 6; i++) { const k = .14 + i * .13, y = lerp(base[12][1], H.y[2], k), z = lerp(H.rs, H.rr, k); B.add(GLOSS, loft([0, .5].map(x => [[x, y + .03, z - .05], [x, y + .038, z - .05], [x, y + .03, z + .05], [x, y + .022, z + .05]]), { cap: 2 })); }
  // wing
  const w = S.wing; if (w) {
    const foil = (x, y, z, ch, ang) => { const n = hi ? 9 : 3, A = ang * PI / 180, L = []; for (let i = 0; i <= 2 * n - 1; i++) { const up = i <= n, c = up ? (1 - cos(i / n * PI)) / 2 : (1 - cos((2 * n - i) / n * PI)) / 2, th = .1 * ch * 2.6 * (Math.sqrt(c) * .55 - c * .55 + c * (1 - c) * .35) + .0025, cb = -.07 * ch * 4 * c * (1 - c), h = cb + (up ? th : -th) * .6; L.push([x, y + c * ch * sin(A) + h * cos(A), z + c * ch * cos(A) - h * sin(A)]); } return L; };
    w.planes.forEach(([X, y, z, ch, ang], i) => { const T = loft(hoop(0, X, hi ? 8 : 1, x => foil(x, y, z, ch, ang)), { cap: 2, deg: 50 }), up = T.filter(t => t[0].n[1] + t[1].n[1] + t[2].n[1] > 0), dn = T.filter(t => !up.includes(t)); const zt = z + ch * cos(ang * PI / 180), yt = y + ch * sin(ang * PI / 180), fh = i ? .03 : .072; B.add(swatch[1], up); B.add(CARB, dn); if (ch > .2) { const T = plate([[zt - .012, yt - .012], [zt, yt - .012], [zt + .022, yt + fh - .012], [zt + .012, yt + fh - .012]], X * 2, (a, b, t) => [t, b, a]), rear = T.filter(t => t[0].n[2] > .3); B.add(i ? CARB : slot(DECAL.wing, (x, Y) => [x / (2 * X) + .5, (Y - yt + .012) / fh]), rear, 0); B.add(i ? CARB : swatch[1], T.filter(t => !rear.includes(t)), 0); } });
    for (const [x, P] of w.plates) { const r = !hi ? P : P.flatMap((p, i) => { const a = P[(i + P.length - 1) % P.length], b = P[(i + 1) % P.length], c = (q, k = .022) => { const l = hypot(q[0] - p[0], q[1] - p[1]); return [p[0] + (q[0] - p[0]) / l * k, p[1] + (q[1] - p[1]) / l * k]; }; return [c(a), c(a, .008).map((v, j) => (v * .5 + c(b, .008)[j] * .5)), c(b)]; }), zs = P.map(p => p[0]), ys = P.map(p => p[1]), z0 = min(...zs), z1 = max(...zs), y0 = min(...ys), y1 = max(...ys); B.add(slot(DECAL.ends, (X, y, z) => [(z - z0) / (z1 - z0), (y - y0) / (y1 - y0)]), plate(r, .014, (z, y, t) => [x + t, y, z])); }
    for (const [x, P] of w.struts) B.add(CARB, plate(P, .012, (z, y, t) => [x + t, y, z]));
  }
  // lamp pods
  const spot = (x, y, z, r) => { const X = aim([x, y, z], [0, 0, -1]), n = hi ? 24 : 10; B.add(BLK, xf(revolve([[-.09, .001], [-.085, r * .45], [-.05, r * .85], [-.01, r * 1.04], [.012, r * 1.04], [.014, r * .96], [0, r * .94]], n), X)); B.add(CHR, xf(flip(revolve([[-.05, r * .25], [-.03, r * .62], [0, r * .94]], n, 60)), X)); B.add(POD, xf(revolve([[-.045, r * .3], [-.02, r * .26], [-.012, .001]], n, 60), X)); if (hi) B.add(LENS, xf(revolve([[0, r * .94], [.012, r * .6], [.016, .001]], n, 60), X)); B.add(BLK, rbox([x, y - r - .02, z + .03], [.03, .06, .03], .004)); };
  if (S.pod) { const [xs, [y, z], r] = S.pod; for (const x of xs) spot(x, y, z, r); B.add(BLK, rbox([0, y - r - .045, z + .05], [xs.at(-1) * 2 + .2, .025, .03], .006), 0); if (z > S.zF) B.add(swatch[0], facing(grid((u, v) => { const s = v * 2 - 1, X = s * (xs.at(-1) + r + .035); return [X, max(M.deckY(X, z + .06 + u * .3) - .01, y - r * .4 + r * 1.55 * (1 - u * u) * (1 - abs(s) ** 8) - u * .02), z + .03 + u * .32]; }, 10, 24), () => [0, 1, 0]), 0); }
  if (S.roofPod) { const [xs, r] = S.roofPod, z = H.rf + .12, y = H.y[1] + H.crown + r + .05; for (const x of xs) spot(x, y, z, r); B.add(BLK, tube([[-.54, H.y[0] - .02, z + .06], [-.52, y - r - .02, z + .05], [.52, y - r - .02, z + .05], [.54, H.y[0] - .02, z + .06]], .02, seg), 0); }
  if (S.chromeBumper) for (const [d0, d1, y] of [[.33, .95, .475], [M.T - .92, M.T - .36, .50]]) B.add(BLK, loft(hoop(d0, d1, 10, d => { const { p, n } = M.surf(d, y), a = unit([n[0], 0, n[2]]), e = mad(p, a, .05), i = mad(p, a, -.01); return [[i[0], y + .035, i[2]], [e[0], y + .028, e[2]], [e[0], y - .028, e[2]], [i[0], y - .035, i[2]]]; }), { deg: 30 }));
  if (S.bullbar) { const z = S.zF - .1; for (const y of [.62, .98]) B.add(BLK, tube([[-.62, y, z + .12], [-.5, y, z], [.5, y, z], [.62, y, z + .12]], .026, seg), 0); B.add(BLK, tube([[.3, .5, z + .1], [.3, .62, z], [.3, .98, z], [.3, 1.03, z + .14]], .022, seg)); B.add(STEEL, loft([[S.zF - .02, .5], [S.zF + .35, .37]].map(([z, y]) => [[0, y, z], [.5, y, z], [.5, y + .008, z], [0, y + .008, z]]), { cap: 2 })); }
  if (S.bed) { const y = 1.16, z = .74; B.add(BLK, tube([[-.68, y - .05, z], [-.6, 1.72, z], [.6, 1.72, z], [.68, y - .05, z]], .028, seg), 0); B.add(BLK, tube([[.58, 1.70, z], [.66, y, 1.75]], .024, seg)); const wb = new Build(); wheel(wb, S.wheel, hi ? 'low' : 'tiny'); for (const zz of hi ? [1.12, 1.92] : [1.12]) for (const [k, T] of wb.tris) B.add(k, xf(T, at(0, .95, zz, 0, 0, PI / 2)), 0); B.add(swatch[2], blob([.62, 1.0, 1.1], [.1, .17, .06], .4, 10, 8), 0); }
  // cabin
  const zi = H.ws + .1, zo = S.bed ? H.rs - .02 : H.rs - .08, y0 = M.botY(0) + .1, yt = M.yB - .03, w0 = H.b[1] - .035, inw = (T, d) => B.add(DARK, facing(crease(T), d)); inw(Q([w0, y0, zi], [w0, y0, zo], [w0, yt, zo], [w0, yt, zi]), () => [-1, 0, 0]); inw(Q([0, y0, zi], [w0, y0, zi], [w0, y0, zo], [0, y0, zo]), () => [0, 1, 0]); inw(Q([0, y0, zo], [w0, y0, zo], [w0 - .04, yt, zo], [0, yt, zo]), () => [0, 0, -1]); inw(Q([0, y0, zi], [w0, y0, zi], [w0, yt, zi], [0, yt, zi]), () => [0, 0, 1]);
  B.add(DARK, loft([[-.02, -.0], [.3, .035], [.42, -.01], [.4, -.2]].map(([z, y]) => { const Y = M.yB + y - .02, Z = zi + z, x = lerp(H.b[0] - .13, w0, clamp(z / .3)); return [[0, Y, Z], [x, Y - .02, Z], [x, Y - .22, Z], [0, Y - .22, Z]]; }), { cap: 3 }));
  const sz = S.bed ? .12 : .16, hy = lerp(M.yB, H.y[1], .52); for (const [x, dr] of [[.33, 1], [-.33, 0]]) {
    const m = T => xf(T, at(x, 0, sz)), a = hi ? 14 : 7, b = hi ? 9 : 5; B.add(SEAT, m([...blob([0, hy - .02, .19], [.17, .19, .055], .55, a, b), ...blob([0, hy - .34, .17], [.21, .3, .07], .5, a, b), ...(hi ? blob([0, y0 + .2, -.1], [.21, .09, .26], .5, a, b) : [])]), 0); if (hi) for (const s of [-1, 1]) { B.add(SEAT, m(blob([s * .165, hy + .0, .1], [.03, .12, .1], .6, 10, 8)), 0); B.add(ACC, m(rbox([s * .07, hy - .27, .02], [.045, .24, .012], .004)), 0); }
    B.add(dr ? HELM : ACC, m(blob([0, hy + .015, .03], [.122, .142, .148], .92, a, b)), 0); B.add(GLOSS, m(blob([0, hy + .025, -.035], [.112, .05, .1], .8, a, b)), 0); B.add(SUIT, m([...blob([0, hy - .32, .06], [.19, .2, .11], .8, a, b), ...(hi ? [-1, 1].flatMap(s => tube([[s * .19, hy - .2, .05], [s * .24, hy - .42, -.08], [s * .13, hy - .3, -.36]], .045, 7, .1)) : [])]), 0); }
  if (hi) {
    B.add(BLK, geo(new THREE.TorusGeometry(.165, .015, 8, 28), at(.33, hy - .27, sz - .4, .35)), 0); B.add(BLK, tube([[.33, hy - .27, sz - .4], [.33, hy - .38, sz - .75]], .022, 6), 0);
    const yr = H.y[1] - .035, r = .019, bar = (P, s) => B.add(CAGE, tube(P, r, 7, .08), s ?? 1), xh = H.h[1] - .06, zb = S.bed ? .36 : .5, ab = [H.b[0] - .07, M.yB, gb[3][1] + .04], at_ = [H.h[0] - .05, H.y[0] - .045, gr[2][1] + .05];
    bar([[-w0 + .04, y0, zb], [-w0 + .05, M.yB, zb], [-xh, yr, zb], [xh, yr, zb], [w0 - .05, M.yB, zb], [w0 - .04, y0, zb]], 0); bar([[ab[0], y0 + .2, ab[2]], ab, at_, [xh, yr, zb]]); bar([at_, [0, at_[1] + .01, at_[2] - .02]]); bar([[w0 - .05, y0 + .1, ab[2] + .15], [w0 - .06, M.yB - .12, zb]]);
    if (!S.bed) { const e = [.5, y0 + .3, min(ax[1] + .1, zo - .1)]; bar([[xh - .02, yr, zb], e]); bar([[xh - .02, yr, zb], [-e[0], e[1], e[2]]], 0); bar([[-xh + .02, yr, zb], e], 0); bar([[-w0 + .06, y0 + .1, zb], [xh - .02, yr, zb]], 0); }
  }
}

/* ---------- wheels: axle along x, outer face at +x ---------- */
function wheel(B, W, q) {
  const { R, w, rr, style } = W, hi = q === 'high', n = hi ? 56 : q === 'low' ? 20 : 12, h = w / 2, add = (m, T) => { (B.tris ||= []).push([m, T]); if (!B.dry) B.add(m, T, 0); }, st = rr * .985;
  const tr = R - .009, side = [[h * .80, rr - .002], [h * .92, rr + .012], [h * 1.02, lerp(rr, R, .35)], [h * 1.04, lerp(rr, R, .55)], [h * .99, R - .028], [h * .9, R - .01], [h * .72, tr - .0015]].filter((_, i) => hi || (q === 'low' ? i !== 1 && i !== 2 : i % 3 === 0)), rib = hi ? [[h * .92, rr + .012], [h * .985, lerp(rr, R, .2)], [h * 1.0, lerp(rr, R, .24)]] : [];
  const half = hi ? [side[0], ...rib, ...side.slice(2)] : side, full = [...half.map(([x, r]) => [-x, r]), [0, tr], ...half.slice().reverse()]; add(RUB, revolve(full, n, 60));
  if (hi) { const N = 34, S = []; for (let k = 0; k < N; k++) for (const [x0, x1, off, sk, len] of [[-.98, -.60, 0, .35, .72], [-.54, -.06, .5, .5, .8], [.06, .54, 0, -.5, .8], [.60, .98, .5, -.35, .72]]) { const da = 2 * PI / N, P = (x, a, r) => { const X = x * h, A = (k + off + a) * da + sk * x * da; const e = abs(x) > .9 ? .008 : 0; return [X, (r - e) * cos(A), (r - e) * sin(A)]; }, a0 = -len / 2, a1 = len / 2, t = [P(x0, a0, R), P(x0, a1, R), P(x1, a1, R), P(x1, a0, R)], b = [P(x0, a0, tr - .006), P(x0, a1, tr - .006), P(x1, a1, tr - .006), P(x1, a0, tr - .006)]; S.push(...Q(...t)); for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; S.push(...Q(t[j], t[i], b[i], b[j])); } } add(RUB, facing(crease(S, 25), p => [0, p[1], p[2]])); }
  const dish = style === 'steel' ? .15 : style === 'mini' ? .3 : .62; // how far out the wheel centre sits
  add(DCHR, flip(revolve(hi ? [[-h * .82, st], [-h * .7, st - .018], [h * .45, st - .024], [h * .66, st - .018]] : [[-h * .82, st], [h * .66, st - .018]], n))); add(RIM, flip(revolve([[h * .66, st - .018], [h * .84, st - .008], [h * .90, st - .002]], n))); if (q !== 'tiny') add(RIM, revolve([[h * .78, st + .006], [h * .9, st + .008], [h * .92, st - .002], [h * .9, st - .004]], n));
  const N = { multi: 8, five: 5, mini: 8, steel: 8 }[style], xh = h * dish, xr = h * .72, wide = { multi: [.021, .015], five: [.034, .036], mini: [.026, .03], steel: [.03, .04] }[style], steps = hi ? 5 : q === 'low' ? 2 : 1;
  for (let k = 0; k < N; k++) for (const s of style === 'multi' && hi ? [-1, 1] : [0]) { const sec = []; for (let i = 0; i <= steps; i++) { const u = i / steps, r = lerp(.045, st - .012, u), a = k / N * 2 * PI + s * u * .17, x = lerp(xh, xr, u ** 1.7) + sin(u * PI) * .006, b = lerp(wide[0], wide[1], u) * (style === 'multi' && !s ? 1.5 : 1), d = lerp(.036, .02, u); sec.push([[x - d, -b * .8], [x - .006, -b], [x, -b * .6], [x, b * .6], [x - .006, b], [x - d, b * .8]].map(([X, t]) => [X, r * cos(a) - t * sin(a), r * sin(a) + t * cos(a)])); } add(RIM, loft(sec, { deg: 28, cap: 0 })); }
  add(RIM, revolve([[xh - .05, .07], [xh - .004, .066], [xh + .002, .06], [xh + .002, .03], [xh + .012, .028], [xh + .014, .001]], hi ? 24 : 8));
  if (q === 'tiny') return; const M6 = (x, r, a, s, m = DCHR) => add(m, geo(new THREE.CylinderGeometry(s, s, .014, 6), new THREE.Matrix4().makeRotationX(a).multiply(at(x, r, 0, 0, 0, PI / 2)))); if (hi) { for (let k = 0; k < 5; k++) M6(xh + .006, .045, k / 5 * 2 * PI, .008); if (style === 'steel') for (let k = 0; k < 16; k++) M6(h * .9, st - .012, k / 8 * PI, .006); }
  const dr = rr * .80; add(STEEL, revolve([[-.034, .06], [-.034, dr - .004], [-.03, dr], [-.012, dr], [-.008, dr - .004], [-.008, .06]].map(([x, r]) => [x - h * .12, r]), hi ? 40 : 12)); if (hi) add(DCHR, revolve([[-.05, .085], [.012, .08], [.016, .05], [xh - .03, .05]], 16)); if (hi) for (let k = 0; k < 12; k++) add(DARK, xf(rbox([-h * .12 - .0075, dr * .74, 0], [.003, dr * .36, .006], .001), at(0, 0, 0, k / 6 * PI + .001).multiply(at(0, 0, 0, 0, 0, 0))));
}
function caliper(B, W, front) {
  const h = W.w / 2, r = W.rr * .80, a0 = front ? -.45 : PI - .4, sec = []; for (let i = 0; i <= 8; i++) { const a = a0 + i / 8 * .95, e = i % 8 ? 1 : .82, x0 = -h * .12 - .075 * e, x1 = -h * .12 + .032 * e; sec.push([[x0, r * .60], [x1, r * .60], [x1 + .004, r * .74], [x1, r * 1.0], [x1 - .012, r * 1.06], [x0 + .012, r * 1.06], [x0, r]].map(([x, q]) => [x, q * sin(a), q * cos(a)])); }
  B.add(GOLD, loft(sec, { deg: 30 }), 0); B.add(BLK, revolve([[-.17, .03], [-.12, .062], [-.05, .066]], 12), 0); B.add(BLK, tube([[-.08, -.08, 0], [-.42, -.05, front ? .06 : -.06]], .018, 6), 0); B.add(BLK, tube([[-.08, -.08, 0], [-.42, -.05, front ? -.14 : .14]], .016, 6), 0); B.add(ACC, tube([[-.12, .02, .03], [-.19, .24, .03]], .032, 10), 0);
}

/* ---------- materials ---------- */
const NOISE = `uniform float uDirt; varying vec3 vO, vN0; float h13(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
  float vn(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.-2.*f); return mix(mix(mix(h13(i),h13(i+vec3(1,0,0)),f.x),mix(h13(i+vec3(0,1,0)),h13(i+vec3(1,1,0)),f.x),f.y),mix(mix(h13(i+vec3(0,0,1)),h13(i+vec3(1,0,1)),f.x),mix(h13(i+vec3(0,1,1)),h13(i+vec3(1,1,1)),f.x),f.y),f.z); }
  uniform vec4 uCar; float mudN; float mud(){ if(uDirt<.004) return 0.; vec3 p=vO; mudN=vn(p*7.)*.45+vn(p*19.)*.3+vn(p*vec3(70.,60.,45.))*.25; if(uCar.w>.5) return smoothstep(0.,.3,uDirt*1.25-mudN)*.95;
    float h=p.y/uCar.y, d=1.25*(1.-smoothstep(.1,.72,h)); d+=.75*smoothstep(.72,1.,p.z/uCar.x)*(1.-.55*h); for(int i=0;i<2;i++){ float q=(p.z-(i==0?-uCar.z:uCar.z)-.55)/.42; d+=.55*exp(-q*q)*(1.-smoothstep(.3,.75,h)); } d-=.35*max(0.,vN0.y)*h; return smoothstep(0.,.3,uDirt*(.26+.62*d)-mudN*(1.-.2*uDirt))*.94; }
  vec3 mudC(){ return mix(vec3(.05,.029,.015),vec3(.135,.086,.047),smoothstep(.25,.75,mudN)); }`;
const hook = (m, U_, key, { v = '', vb = '', f = '', color = '', surf = '', phys = '', emit = '', nor = '', end = '' }) => { m.onBeforeCompile = s => { Object.assign(s.uniforms, U_); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vO, vN0; ${v}`).replace('#include <begin_vertex>', `#include <begin_vertex>\nvO=position; vN0=normal; ${vb}`);
  s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${NOISE}\n${f}`).replace('#include <color_fragment>', `#include <color_fragment>\nfloat dirt=mud(); ${color}\ndiffuseColor.rgb=mix(diffuseColor.rgb,mudC(),dirt);`).replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${surf}\nroughnessFactor=mix(roughnessFactor,.93,dirt); metalnessFactor*=1.-dirt;`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${nor}`).replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${phys}`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${emit}`).replace('#include <premultiplied_alpha_fragment>', end || '#include <premultiplied_alpha_fragment>');
  if (key === 'traffic') s.vertexShader = s.vertexShader.replace('#include <color_vertex>', `vColor=vec4(1.); vColor.rgb=color;\n#ifdef USE_INSTANCING_COLOR\nif(aR.w>6.5) vColor.rgb*=instanceColor.rgb;\n#endif`); }; m.customProgramCacheKey = () => 'car-' + key; return m; };
const UBER = { v: 'attribute vec4 aR; varying vec4 vR;', vb: 'vR=aR;', f: 'varying vec4 vR; uniform vec4 uLamp; uniform vec3 uRim,uAcc;',
  color: `int id=int(vR.w+.5); if(id==5) diffuseColor.rgb=uRim; if(id==6) diffuseColor.rgb=uAcc; float gloss=1.;
    if(vR.z>.25){ vec3 an=abs(vN0); vec2 c=an.x>an.y&&an.x>an.z?vO.zy:an.y>an.z?vO.xz:vO.xy; if(vR.z>.75){ vec2 g=c*150.; float w=clamp(1.6-length(fwidth(g))*1.3,0.,1.), t=mod(floor(g.x)+floor(g.y)*1.,4.)<2.?1.:0.; vec2 b=fract(g)-.5; float tw=t>.5?1.-b.x*b.x*2.:1.-b.y*b.y*2.; diffuseColor.rgb=vec3(mix(.017,mix(.008,.04,t)*tw,w)); }
      else { vec2 g=c*vec2(62.,54.); g.x+=.5*mod(floor(g.y),2.); vec2 b=abs(fract(g)-.5); float e=length(fwidth(g)), l=smoothstep(.36-e,.36+e,max(b.x,b.y)); l=mix(l,.45,clamp(e-.35,0.,1.)); diffuseColor.rgb=mix(vec3(.0015),vec3(.028),l); gloss=l; } }`,
  surf: 'roughnessFactor=vR.x; metalnessFactor=vR.y; if(vR.z>.25&&vR.z<.75) metalnessFactor*=gloss;', emit: 'if(id>0&&id<5) totalEmissiveRadiance+=vColor.rgb*(id==1?uLamp.x:id==2?uLamp.y:id==3?uLamp.z:uLamp.w)*(1.-dirt*.6);' };
const PAINT = { nor: `vec3 fc=floor(vO*900.); float fv=clamp(1.-length(fwidth(vO))*700.,0.,1.); vec3 fn=vec3(h13(fc),h13(fc+7.),h13(fc+13.))-.5; normal=normalize(normal+fn*.16*fv);`, phys: 'material.clearcoat*=1.-dirt; material.clearcoatRoughness=mix(material.clearcoatRoughness,.6,dirt);' };
// Glass keeps full-strength reflections while the tint only darkens what is behind it.
const PANE = { surf: '', color: '', end: 'gl_FragColor.a=mix(diffuseColor.a,1.,dirt*.8); { float fr=pow(1.-clamp(dot(normalize(vViewPosition),normal),0.,1.),4.); gl_FragColor.a=max(gl_FragColor.a,fr*.8); }' };
const noLamp = { value: new THREE.Vector4() };

/* ---------- liveries ---------- */
const line = (g, P, w, c) => { g.strokeStyle = c; g.lineWidth = w; g.lineJoin = 'round'; g.lineCap = 'butt'; g.beginPath(); g.moveTo(...P[0]); if (P.length === 2) g.lineTo(...P[1]); else { for (let i = 1; i < P.length - 1; i++) { const m = i === P.length - 2 ? P[i + 1] : [(P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2]; g.quadraticCurveTo(...P[i], ...m); } } g.stroke(); };
const area = (g, P, c) => { g.fillStyle = c; g.beginPath(); P.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.closePath(); g.fill(); };
/** Swoosh from a to b, thickening from h0 to h1, torn into spikes at the far end. */
function splash(g, [x0, y0], [x1, y1], h0, h1, c, seed = 1, teeth = 7, sag = 0) {
  const L = hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / L, uy = (y1 - y0) / L, P = (s, t) => { const b = sag * 4 * clamp(s) * (1 - clamp(s)); return [x0 + ux * s * L - uy * (t + b), y0 + uy * s * L + ux * (t + b)]; }, up = [], dn = [], end = [], h = s => lerp(h0, h1, s ** .8);
  for (let i = 0; i <= 14; i++) { const s = i / 14 * .8; up.push(P(s, h(s) / 2)); dn.unshift(P(s, -h(s) / 2)); } for (let i = 0; i <= teeth * 2; i++) { const t = .5 - i / (teeth * 2), tip = i % 2; end.push(P(tip ? .86 + rand(seed + i) * .3 : .62 + rand(seed + i * 3) * .16, h1 * t * (tip ? 1.04 : 1))); } area(g, [...up, ...end, ...dn], c);
  for (let i = 0; i < teeth; i++) { const s = .92 + rand(seed + i * 9) * .2, t = (rand(seed + i * 5) - .5) * h1 * 1.1, l = .03 + rand(seed + i * 4) * .09, w = .006 + rand(seed + i) * .013; area(g, [P(s - l / L, t), P(s, t + w), P(s + l / L * 1.6, t), P(s, t - w)], c); }
}
const LV = (name, base, second, accent, rim, draw, o = {}) => ({ name, base, second, accent, rim, draw, ink: '#fff', metal: .12, ...o });
export const LIVERIES = [
  LV('Curriott Blue', '#0a3a9c', '#f4f6f8', '#e0241b', '#f2f3f5', (p, l) => { p.pat((g, m) => { area(g, [[m.aF, 0], [m.aF, .46], [-1.0, .40], [.2, .30], [.2, 0]], l.second); splash(g, [-1.55, .52], [1.55, 1.02], .06, .56, l.second, 3, 9, -.05); splash(g, [-1.75, .40], [1.0, .56], .03, .12, '#38a0ee', 5, 6, -.04); line(g, [[-1.2, .27], [.1, .33], [1.9, .56]], .022, l.accent); splash(g, [m.aR + .1, .74], [1.55, .60], .10, .12, l.second, 8, 5); }); p.top((g, m) => { area(g, [[m.roof[0] - .4, -1], [m.roof[1] + 1, -1], [m.roof[1] + 1, 1], [m.roof[0] - .4, 1]], l.second); for (const s of [-1, 1]) { splash(g, [m.roof[1] + .2, s * .42], [m.roof[0] - .1, s * .44], .10, .26, l.base, 2 + s, 6); splash(g, [m.hood + .1, s * .4], [m.zF + .1, s * .16], .12, .3, l.second, 6 + s, 6); } }); }),
  LV('Hamstone Gold', '#101c44', '#d8a63a', '#f3efe2', '#c08f2c', (p, l) => { p.pat((g, m) => { splash(g, [-1.9, .42], [1.15, .76], .05, .42, l.second, 11, 9, -.08); line(g, [[-1.75, .37], [-.6, .27], [.6, .36], [1.7, .62], [m.aR, .66]], .035, l.accent); area(g, [[1.5, 0], [1.75, .56], [m.aR, .60], [m.aR, 0]], l.second); }); p.top((g, m) => { for (const s of [-1, 1]) { splash(g, [m.zF, s * .12], [m.hood, s * .42], .05, .26, l.second, 4 + s, 6); splash(g, [m.roof[0], s * .2], [m.roof[1], s * .32], .04, .24, l.second, 8 + s, 6); } }); }),
  LV('Orchard Cider', '#0c5a34', '#f2ead2', '#d5261c', '#f2ead2', (p, l) => { p.pat((g, m) => { area(g, [[m.aF, 0], [m.aF, .38], [-.7, .42], [.1, 1.1], [.62, 1.1], [0, .42], [m.aR, .5], [m.aR, 0]], l.second); line(g, [[m.aF, .41], [-.72, .45], [-.03, 1.1]], .03, l.accent); line(g, [[.67, 1.1], [.05, .455], [m.aR, .535]], .03, l.accent); }); p.top((g, m) => { area(g, [[m.zF, -.22], [m.zR, -.22], [m.zR, .22], [m.zF, .22]], l.second); for (const s of [-1, 1]) line(g, [[m.zF, s * .26], [m.zR, s * .26]], .03, l.accent); }); }),
  LV('Parrett Red', '#c4120f', '#f6f6f4', '#14161a', '#f0f0f0', (p, l) => { p.pat((g, m) => { area(g, [[m.aF, 0], [m.aF, .5], [-.95, .5], [-.35, .27], [.8, .27], [1.5, .9], [1.75, 1.3], [m.aR, 1.3], [m.aR, .78], [2, .7], [1.5, 0]], l.second); line(g, [[m.aF, .53], [-.95, .53], [-.33, .30], [.8, .30], [1.45, .9], [1.66, 1.3]], .035, l.accent); }); p.top((g, m) => { area(g, [[m.roof[0], -.6], [m.roof[0] + .35, 0], [m.roof[0], .6], [m.roof[1] + .4, .6], [m.roof[1] + .4, -.6]], l.second); area(g, [[m.zF, -.3], [m.hood, -.48], [m.hood, .48], [m.zF, .3]], l.accent); }); }),
  LV('Works White', '#f1f2ef', '#e8541a', '#123a7a', '#d9dcdf', (p, l) => { const C = ['#123a7a', '#e8541a', '#f5b21c']; p.pat((g, m) => C.forEach((c, i) => line(g, [[m.aF, .50 + i * .07], [-1.1, .50 + i * .07], [-.2, .44 + i * .07], [.9, .50 + i * .07], [m.aR, .60 + i * .07]], .07, c))); p.top((g, m) => C.forEach((c, i) => line(g, [[m.zF, .34 - i * .085], [m.zR, .34 - i * .085]], .085, c))); }, { ink: '#123a7a' }),
  LV('Severalls Stealth', '#24272b', '#a6e022', '#e9ecee', '#17191b', (p, l) => { p.pat((g, m) => { splash(g, [m.aR, .72], [-1.35, .52], .22, .34, l.second, 21, 10, .06); splash(g, [1.9, .5], [-1.8, .34], .04, .08, l.accent, 25, 5, .05); }); p.top((g, m) => { splash(g, [m.roof[1] + .5, .26], [m.roof[0], .24], .2, .32, l.second, 23, 7); splash(g, [m.hood, .3], [m.zF, .1], .16, .26, l.second, 24, 7); }); }, { metal: .5 }),
  LV('Level Crossing', '#f3bd10', '#15171a', '#d81e1a', '#15171a', (p, l) => { p.pat((g, m) => { for (let i = 0; i < 6; i++) { const a = .55 + i * .27; area(g, [[a, 0], [a + .14, 0], [a + .50, 1.4], [a + .36, 1.4]], l.second); } area(g, [[m.aF, 0], [m.aF, .40], [-1.0, .40], [-.5, .27], [.7, .27], [.6, 0]], l.second); }); p.top((g, m) => { area(g, [[m.zF, -.5], [m.hood, -.62], [m.hood, .62], [m.zF, .5]], l.second); for (const s of [-1, 1]) for (let i = 0; i < 3; i++) area(g, [[m.roof[0] + .2 + i * .28, 0], [m.roof[0] + .34 + i * .28, 0], [m.roof[0] + .54 + i * .28, s * .7], [m.roof[0] + .4 + i * .28, s * .7]], l.second); }); }, { ink: '#15171a' }),
  LV('Windwhistle Teal', '#0e9aa0', '#f5f4ee', '#ef4f7a', '#f5f4ee', (p, l) => { p.pat((g, m) => { splash(g, [1.95, 1.02], [-1.45, .40], .5, .24, l.second, 31, 9, .06); splash(g, [2.0, .66], [-1.0, .32], .16, .08, l.accent, 34, 6, .05); area(g, [[1.8, 1.4], [1.95, .4], [m.aR, .4], [m.aR, 1.4]], l.second); }); p.top((g, m) => { area(g, [[m.roof[1] - .5, -1], [m.zR, -1], [m.zR, 1], [m.roof[1] - .5, 1]], l.second); for (const s of [-1, 1]) splash(g, [m.roof[1] - .4, s * .3], [m.roof[0], s * .3], .5, .42, l.second, 36 + s, 7); splash(g, [m.hood, 0], [m.zF, 0], .5, .3, l.accent, 39, 8); }); }),
];
const lum = h => { const c = new THREE.Color(h); return c.r * .3 + c.g * .6 + c.b * .1; };

/** Paints the whole atlas for one car. */
function paintAtlas(M, L, num, kx, ky) {
  const cv = document.createElement('canvas'), g = cv.getContext('2d'); cv.width = 2048 * kx; cv.height = 2048 * ky; const S = M.S, set = (a, b, c, d, e, f) => g.setTransform(a * kx, b * ky, c * kx, d * ky, e * kx, f * ky), flat = () => set(1, 0, 0, 1, 0, 0);
  const box = (x, y, w, h, fn) => { g.save(); flat(); g.beginPath(); g.rect(x, y, w, h); g.clip(); fn(); g.restore(); };
  let dir = 1; const side = fn => { for (const s of [0, 1]) box(0, s * SIDE_H, 2048, SIDE_H, () => { dir = s ? -1 : 1; set(dir * M.sx, 0, 0, -M.sy, s ? 2048 - M.D0 * M.sx : M.D0 * M.sx, s * SIDE_H + M.HT * M.sy); fn(g, M); }); }; // x = metres along the car (z), y = height
  const top = fn => box(0, TOP_Y, TOP_W, TOP_H, () => { dir = 1; set(M.tx, 0, 0, -M.ty, (.02 - M.zF) * M.tx, TOP_Y + M.W2 * M.ty); fn(g, M); }); // x = z, y = +x of the car
  const wrap = fn => { side(fn); const k = M.xB + M.yB; for (const s of [1, -1]) box(0, TOP_Y + (s < 0 ? TOP_H / 2 : 0), TOP_W, TOP_H / 2, () => { set(M.tx, 0, 0, s * M.ty, (.02 - M.zF) * M.tx, TOP_Y + (M.W2 - s * k) * M.ty); fn(g, M); }); };
  const F = '"Arial Black","Helvetica Neue",Arial,sans-serif', text = (str, x, y, h, c, { w = 9, rot = 0, it = 0, al = 'center', st, weight = 900, d = dir } = {}) => { g.save(); g.translate(x, y); g.rotate(rot); g.scale(d * h / 72, -h / 72); if (it) g.transform(1, 0, -.22, 1, 0, 0); g.font = `${weight} 100px ${F}`; const m = g.measureText(str).width * h / 72; if (m > w) g.scale(w / m, 1); g.textAlign = al; g.textBaseline = 'alphabetic'; if (st) { g.lineWidth = 16; g.lineJoin = 'round'; g.strokeStyle = st; g.strokeText(str, 0, 36); } g.fillStyle = c; g.fillText(str, 0, 36); g.restore(); };
  flat(); g.fillStyle = L.base; g.fillRect(0, 0, 2048, 2048); L.draw({ pat: wrap, top, side }, L);
  const on = lum(L.base) > .25 ? '#111417' : '#fff', stk = lum(L.base) > .25 ? '#fff' : L.base, [z0, z1] = S.doors[0], dz = (z0 + z1) / 2, yB = M.yB, sill = M.botY(0), pick = S.bed, dh = min(.40, yB - sill - .30), dy = yB - .075 - dh / 2 - (S.crisp > .6 ? .02 : 0), dw = min(.52, z1 - z0 - .3);
  const plate = (x, y, w, h, d) => { g.fillStyle = '#fff'; g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, .025); g.fill(); g.save(); g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, .025); g.clip(); area(g, [[x - w, y + h / 2 - .065], [x + w, y + h / 2 - .065], [x + w, y + h], [x - w, y + h]], '#12305e'); area(g, [[x - w, y - h], [x + w, y - h], [x + w, y - h / 2 + .04], [x - w, y - h / 2 + .04]], '#d9201a'); g.restore(); text('CREWKERNE RALLY', x, y + h / 2 - .034, .03, '#fff', { w: w * .9, d }); text('SOMERSET', x, y - h / 2 + .019, .019, '#fff', { d }); text(String(num), x, y - .012, h - .165, '#0b0c0e', { w: w * .8, d }); };
  side((g, m) => {
    plate(dz, dy, dw, dh); const e = m.ax[1] - m.Ra - .06, f = m.ax[0] + m.Ra + .08; text('PARRETT OILS', (f + e) / 2, sill + .115, .062, on, { w: (e - f) * .55, it: 1, st: stk });
    text('BREWERY', m.ax[1] + .02, yB - .035, .035, on, { w: .5, st: stk }); text('HAMSTONE', m.ax[1] + .02, yB + .012, .04, on, { w: .5, st: stk }); text('ROUNDHAM TYRES', m.ax[0] + .02, min(m.yc + m.Ra + .115, yB - .06), .036, on, { w: .46, it: 1, st: stk });
    if (S.crisp < .6) text('CHISEL CIDER', m.aR, m.S.top[12] - .10 - (S.bed ? .1 : 0), .055, on, { w: .62, it: 1, st: stk }); text('CURRIOTT', m.aF, S.top[0] - .025, .032, on, { w: .5, st: stk });
    // number on the rear side glass surround
    if (S.gh.rs > 1.65) text(String(num), S.gh.rs - .24, lerp(yB, S.gh.y[2], .3), .10, on, { st: stk, w: .14 });
  });
  top((g, m) => { const zr = (m.roof[0] + m.roof[1]) / 2 + (S.roofScoop ? .22 : 0), zb = S.logoZ ?? lerp(m.zF, m.hood, .5); g.save(); g.fillStyle = '#fff'; g.beginPath(); g.roundRect(zr - .22, -.24, .44, .48, .03); g.fill(); g.restore(); const r = (s, z, x, h, c, o) => text(s, z, x, h, c, { rot: -PI / 2 + PI, ...o }); r(String(num), zr + .02, 0, .27, '#0b0c0e', { w: .4, rot: PI / 2  }); r('CREWKERNE', zr + .185, 0, .035, '#12305e', { rot: PI / 2 , w: .4 }); if (zb) r('HAMSTONE', zb, 0, .11, on, { w: .8, st: stk, rot: -PI / 2 }); if (zb) r('BREWERY', zb - .13, 0, .05, on, { w: .5, st: stk, rot: -PI / 2 }); if (S.gh.rs < m.zR - .5 && !pick) r('PARRETT OILS', (S.gh.rs + m.zR) / 2, 0, .08, on, { w: .9, st: stk, rot: PI / 2, it: 1 }); });
  // panel gaps: dark line with a lit lower edge
  const gap = (g, P, w = .0055) => { const o = w * .9; line(g, P.map(([x, y]) => [x + o * .5, y - o]), w * .7, 'rgba(255,255,255,.28)'); g.strokeStyle = 'rgba(6,7,9,.95)'; g.lineWidth = w; g.beginPath(); P.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.stroke(); };
  side((g, m) => { for (const [a, b] of S.doors) { const y = m.botY((a + b) / 2) + .07; gap(g, [[a - .03, yB + .1], [a, yB - .1], [a + .015, y + .06], [a + .05, y], [b - .07, y], [b - .02, y + .06], [b, yB - .12], [b + .02, yB + .1]]); } const ya = m.yc + m.Ra; gap(g, [[m.ax[0] - m.Ra * .93, m.yc + .24], [m.ax[0] - m.Ra - .22, m.yc + .3], [m.zF + .12, S.top[1] - .06]]); if (!pick) { gap(g, [[m.ax[1] + m.Ra * .93, m.yc + .22], [m.zR - .16, m.yc + .3], [m.aR - .56, m.yc + .31], [m.aR, m.yc + .31]]); gap(g, [[m.aR - .46, m.yc + .31], [m.aR - .44, S.top[11]]]); } else gap(g, [[m.aR - .68, .56], [m.aR - .68, 1.12], [m.aR, 1.12]]); gap(g, [[.5 * (m.ax[1] + m.zR) - .28, yB - .08], [.5 * (m.ax[1] + m.zR) - .28, yB - .2], [.5 * (m.ax[1] + m.zR) - .14, yB - .2], [.5 * (m.ax[1] + m.zR) - .14, yB - .08], [.5 * (m.ax[1] + m.zR) - .28, yB - .08]], .004);
    if (pick) gap(g, [[S.gh.rs + .04, .45], [S.gh.rs + .04, 1.3]], .012); });
  top((g, m) => { for (const s of [-1, 1]) { gap(g, [[m.zF + .13, s * .02], [m.zF + .14, s * (S.hw[0] * .72)], [m.zF + .3, s * (S.hw[0] * .84)], [m.hood - .02, s * (S.hw[0] - .115)]]); if (!pick && S.gh.rs < m.zR - .5) gap(g, [[S.gh.rs - .06, s * .64], [m.zR - .13, s * .62], [m.zR - .1, 0]]); line(g, [[m.roof[0] + .05, s * (S.gh.h[1] - .05)], [m.roof[1] - .03, s * (S.gh.h[2] - .045)]], .008, 'rgba(8,9,11,.8)'); } });
  const dec = (r, w, h, fn) => box(...r, () => { dir = 1; set(r[2] / w, 0, 0, -r[3] / h, r[0], r[1] + r[3]); fn(); });
  dec(DECAL.banner, 1.4, .15, () => { area(g, [[0, 0], [1.4, 0], [1.4, .15], [0, .15]], '#0d0f13'); area(g, [[0, 0], [1.4, 0], [1.4, .02], [0, .02]], L.accent); text('CREWKERNE RALLY', .7, .078, .072, '#fff', { w: 1.06 }); });
  dec(DECAL.wing, 1.45, .27, () => { area(g, [[0, 0], [2, 0], [2, 1], [0, 1]], L.second); const c = lum(L.second) > .25 ? (lum(L.base) < .4 ? L.base : '#14161a') : '#fff'; text('CREWKERNE RALLY  •  PARRETT OILS', .725, .13, .17, c, { w: 1.3, it: 1 }); });
  dec(DECAL.ends, .6, .4, () => { area(g, [[0, 0], [1, 0], [1, 1], [0, 1]], L.base); area(g, [[0, 0], [.18, 0], [.6, .3], [.6, .4], [.42, .4], [0, .1]], L.second); area(g, [[.24, 0], [.3, 0], [.6, .215], [.6, .26]], L.accent); });
  for (const [r, bg] of [[DECAL.plateR, '#f4c81a'], [DECAL.plateF, '#f3f4f2']]) dec(r, .52, .112, () => { area(g, [[0, 0], [1, 0], [1, 1], [0, 1]], bg); text('CRK ' + String(num).padStart(2, '0') + 'R', .26, .054, .07, '#0b0c0e', { w: .46, weight: 700 }); });
  flat();[L.base, L.second, L.accent, '#101214'].forEach((c, i) => { const r = SW(i); g.fillStyle = c; g.fillRect(...r); }); return cv;
}

/* ---------- public API ---------- */
const bodies = new Map();
function shape(id, q) {
  const k = id + q; if (bodies.has(k)) return bodies.get(k); const S = BODY_SPEC[id], B = new Build(), M = bodywork(B, S, q), wb = new Build(), cf = new Build(), cr = new Build(); wheel(wb, S.wheel, q); if (q === 'high') { caliper(cf, S.wheel, true); caliper(cr, S.wheel, false); }
  const g = B.geos(), bb = new THREE.Box3(); for (const x of Object.values(g)) bb.union(x.boundingBox); const r = { S, M, g, wheel: wb.geos().uber, cal: q === 'high' ? [cf.geos().uber, cr.geos().uber] : null, bb }; bodies.set(k, r); return r;
}
/** Wheels steer with wheels[i].rotation.y and roll with wheels[i].userData.spin.rotation.x (also wheels[i].children[0]); rolling forwards is negative. */
export function buildCar(id, { livery = 0, number = 7, quality = 'high' } = {}) {
  if (typeof id === 'number') id = CARS[id].id; const hi = quality === 'high', { S, M, g, wheel: wg, cal, bb } = shape(id, hi ? 'high' : 'low'), L = typeof livery === 'object' ? livery : LIVERIES[livery % LIVERIES.length], W = S.wheel;
  const tex = new THREE.CanvasTexture(paintAtlas(M, L, number, hi ? 2 : .5, hi ? 1 : .5)); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = hi ? 12 : 4;
  const uDirt = { value: 0 }, uLamp = { value: new THREE.Vector4(0, .12, 0, 0) }, car4 = w => ({ value: new THREE.Vector4(S.zR, S.gh.y[1] + S.gh.crown, (S.ax[1] - S.ax[0]) / 2, w) }), un = w => ({ uDirt, uLamp, uRim: { value: new THREE.Color(L.rim) }, uAcc: { value: new THREE.Color(L.accent) }, uCar: car4(w) });
  const paint = hook(new THREE.MeshPhysicalMaterial({ map: tex, shadowSide: THREE.DoubleSide, roughness: L.metal > .3 ? .38 : .42, metalness: L.metal, clearcoat: 1, clearcoatRoughness: .035 }), un(0), 'paint', PAINT), uber = hook(new THREE.MeshStandardMaterial({ vertexColors: true, shadowSide: THREE.DoubleSide }), un(0), 'uber', UBER), rubber = hook(new THREE.MeshStandardMaterial({ vertexColors: true, shadowSide: THREE.DoubleSide }), un(1), 'uber', UBER);
  const pane = (o, a, k) => hook(new THREE.MeshPhysicalMaterial({ color: o, roughness: .03, metalness: 0, ior: 1.6, transparent: true, opacity: a, premultipliedAlpha: true }), un(0), k, PANE), glass = pane('#05080a', .62, 'pane'), lens = pane('#0a0c0e', .1, 'pane'), mats = { paint, uber, glass, lens };
  const group = new THREE.Group(), body = new THREE.Group(); group.name = id; group.add(body); for (const [k, x] of Object.entries(g)) { const m = new THREE.Mesh(x, mats[k]); m.castShadow = k !== 'lens' && k !== 'glass'; m.receiveShadow = true; if (k === 'lens') m.renderOrder = 1; if (k === 'glass') m.renderOrder = 2; body.add(m); }
  const wheels = [[-1, 0], [1, 0], [-1, 1], [1, 1]].map(([s, a]) => { const h = new THREE.Object3D(), spin = new THREE.Object3D(), m = new THREE.Mesh(wg, rubber); h.position.set(s * W.x, W.R, S.ax[a]); if (s < 0) m.rotation.y = PI; m.castShadow = m.receiveShadow = true; spin.add(m); h.add(spin); h.userData.spin = spin; if (cal) { const c = new THREE.Mesh(cal[s < 0 ? 1 - a : a], rubber); if (s < 0) c.rotation.y = PI; c.receiveShadow = true; h.add(c); } group.add(h); return h; });
  return { group, body, wheels, exhausts: M.exhausts, livery: L, dims: { length: bb.max.z - bb.min.z, width: 2 * (max(...S.hw) + S.flare.a), height: S.gh.y[1] + S.gh.crown, wheelbase: S.ax[1] - S.ax[0], track: 2 * W.x, wheelR: W.R, cgH: S.cg },
    setLights({ brake, reverse, head } = {}) { const l = uLamp.value; if (head !== undefined) this._h = head; if (brake !== undefined) this._b = brake; if (reverse !== undefined) this._r = reverse; l.set(this._h ? 9 : .25, this._b ? 7 : this._h ? 1.6 : .12, this._r ? 5 : 0, this._h ? 11 : 0); }, setDirt(v) { uDirt.value = clamp(v); },
    dispose() { tex.dispose(); for (const m of [paint, uber, rubber, glass, lens]) m.dispose(); group.removeFromParent(); } };
}

/* ---------- parked everyday cars ---------- */
const lift = (a, d) => a.map(v => v + d), mild = (o, g) => ({ ...BODY_SPEC.severalls, cuts: [['f', 'mesh', [[-1, .30], [-1, .42], [.45, .42], [.45, .30]], .01], ['f', 'mesh', [[-1, .56], [-1, .62], [.28, .62], [.28, .56]], .01], ['f', 'head', [[.45, .57], [.45, .66], [.85, .72], [.80, .60]], .01, []], ['r', 'tail', [[.52, .68], [.52, .86], [.85, .86], [.82, .70]], .01, [[.54, .7], [.54, .74], [.62, .74], [.62, .7]]]], flare: { a: .012, w: [.04, .04, .04], box: 0 }, haunch: .01, top: lift(BODY_SPEC.severalls.top, -.035), vents: null, hood: null, crisp: .1, ...o, gh: { ...BODY_SPEC.severalls.gh, ...g } });
const TRAFFIC = {
  hatch: mild({ zR: 1.88, wheel: { R: .3, w: .19, x: .72, arch: .34, rr: .2, style: 'five' }, hw: [.79, .81, .79], win: { ...BODY_SPEC.severalls.win, post: [[5.92, .06], [6.18, .06], [6.18, .87], [5.92, .87]] } }, { rs: 1.68, rr: 1.2, y: [1.42, 1.46, 1.41] }),
  estate: mild({ zF: -2.1, zR: 2.45, ax: [-1.3, 1.35], hw: [.82, .84, .82], wheel: { R: .315, w: .2, x: .75, arch: .355, rr: .21, style: 'five' }, crown: [[-2.1, 0], [-1.9, .04], [-1, .05], [2.45, 0]], win: { ...BODY_SPEC.severalls.win, side: [[[3.2, .08], [5.2, .08], [5.2, .85], [3.3, .85]], [[5.4, .08], [6.9, .08], [6.9, .85], [5.4, .85]], [[7.1, .08], [8.6, .10], [8.5, .82], [7.1, .84]]] } }, { ws: -1.0, rf: -.25, rs: 2.3, rr: 2.0, y: [1.40, 1.45, 1.42] }),
  van: mild({ zF: -2.35, zR: 2.5, ax: [-1.5, 1.45], hw: [.9, .92, .92], cR: .05, wheel: { R: .335, w: .21, x: .82, arch: .375, rr: .2, style: 'steel' }, bot: lift(BODY_SPEC.severalls.bot, .06), top: [.85, .86, .9, .98, 1.08, 1.12, 1.12, 1.12, 1.12, 1.12, 1.12, 1.12, 1.12], S: [.04, 0, .01, .015, .01, .005, .01, .02], R: [.06, 0, 0, .01, .01, .01, .01, .02], crown: [[-2.35, 0], [-2.1, .06], [-1.2, .05], [2.5, 0]], win: { ws: [[-2, .04], [1.9, .04], [1.86, .72], [-2, .74]], side: [[[3.1, .02], [4.6, .02], [4.6, .60], [3.25, .60]]], rear: [[10.4, .15], [11.75, .15], [11.75, .62], [10.4, .62]] },
    cuts: [['f', 'mesh', [[-1, .36], [-1, .56], [.5, .56], [.5, .38]], .01], ['f', 'head', [[.50, .66], [.50, .80], [.92, .90], [.86, .70]], .01, []], ['r', 'tail', [[.76, .62], [.76, 1.02], [.88, 1.02], [.88, .62]], .005, [[.78, .64], [.78, .70], [.85, .70], [.85, .64]]]] }, { ws: -1.55, wsc: .3, b: [.80, .88, .88], rf: -.85, rfc: .16, rs: 2.46, rsc: .03, rr: 2.40, rrc: .03, h: [.74, .83, .83], y: [1.92, 1.98, 1.97], bulge: .02 }),
  '4x4': mild({ zF: -2.15, zR: 2.15, ax: [-1.3, 1.25], hw: [.86, .87, .87], cF: .12, cR: .07, crisp: .35, wheel: { R: .38, w: .235, x: .77, arch: .43, rr: .22, style: 'five' }, flare: { a: .035, w: [.07, .07, .07], box: 1 }, bot: lift(BODY_SPEC.severalls.bot, .14), top: [.98, .99, 1.01, 1.05, 1.09, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1], R: [.05, 0, 0, .02, .03, .03, .03, .05], crown: [[-2.15, 0], [-2, .02], [-1, .04], [2.15, 0]],
    cuts: [['f', 'mesh', [[-1, .74], [-1, .90], [.40, .90], [.40, .74]], .01], ['f', 'head', [[.48, .75], [.48, .90], [.78, .91], [.78, .76]], .01, []], ['f', 'mesh', [[-1, .45], [-1, .56], [.6, .56], [.6, .45]], .01], ['r', 'tail', [[.68, .72], [.68, 1.0], [.84, 1.0], [.84, .72]], .005, [[.70, .74], [.70, .79], [.82, .79], [.82, .74]]]] }, { ws: -.98, wsc: .14, b: [.75, .78, .77], rf: -.5, rfc: .08, rs: 2.02, rsc: .05, rr: 1.86, rrc: .05, h: [.64, .67, .66], y: [1.78, 1.82, 1.80], bulge: .015 }),
};
let shared; const parked = new Map();
/** One merged geometry + one material shared by every kind. Body colour is baked; leave `colour` out to tint per instance with instanceColor (only the paintwork takes it). */
export function buildTrafficCar(kind = 'hatch', colour = '#ffffff') {
  shared ||= hook(new THREE.MeshStandardMaterial({ vertexColors: true, shadowSide: THREE.DoubleSide }), { uDirt: { value: .16 }, uLamp: noLamp, uRim: { value: new THREE.Color('#9a9ea3') }, uAcc: { value: new THREE.Color('#222') }, uCar: { value: new THREE.Vector4(2.2, 1.6, 1.3, 0) } }, 'traffic', UBER);
  const k = kind + colour; if (parked.has(k)) return parked.get(k); const B = new Build(true); let len, wid, W;
  if (kind === 'tractor') {
    const GR = U('#3a3d40', .7), big = { R: .82, w: .46, rr: .46, style: 'steel' }, sm = { R: .52, w: .32, rr: .3, style: 'steel' }, body = T => B.add(swatch[0], T, 0); W = big;
    body(loft([[-1.95, .80, 1.12, .24], [-1.80, .74, 1.22, .28], [-.9, .74, 1.36, .30], [-.35, .74, 1.42, .32]].map(([z, a, b, w]) => [[-w, a, z], [-w, b - .08, z], [-w * .7, b, z], [w * .7, b, z], [w, b - .08, z], [w, a, z]]))); B.add(GR, rbox([0, .68, -.7], [.42, .36, 2.3], .04), 0); B.add(GR, rbox([0, .72, .75], [.6, .5, 1.0], .06), 0); B.add(MESH, rbox([0, .96, -1.96], [.4, .26, .03], .01), 0); B.add(HEAD, rbox([.15, 1.09, -1.965], [.09, .06, .03], .01));
    for (const x of [.62]) for (const z of [-.38, 1.12]) B.add(swatch[0], tube([[x, 1.05, z], [x - .06, 2.42, z * .85 + .05]], .035, 5)); body(rbox([0, 2.46, .38], [1.34, .1, 1.5], .04)); B.add(TINT, rbox([0, 1.86, .38], [1.12, 1.08, 1.30], .03), 0); body(rbox([0, 1.16, .4], [1.16, .34, 1.4], .05)); B.add(swatch[0], loft([...Array(8)].map((_, i) => { const a = -.5 + i / 7 * 2.4, c = [sin(a) * .9, cos(a) * .9]; return [[.60, .82 + c[1], .95 + c[0]], [1.10, .82 + c[1], .95 + c[0]], [1.10, .85 + c[1] * 1.03, .95 + c[0] * 1.03], [.60, .85 + c[1] * 1.03, .95 + c[0] * 1.03]]; }))); B.add(BLK, tube([[.34, 1.3, -.75], [.34, 2.2, -.75]], .04, 6), 0); B.add(TAIL, rbox([.9, 1.52, 1.62], [.16, .08, .03], .01));
    for (const [w, x, z] of [[big, .86, .95], [sm, .74, -1.35]]) { const b = new Build(); b.dry = 1; wheel(b, w, 'tiny'); for (const [m, T] of b.tris) B.add(m === RIM ? U('#d8a51c', .6) : m, xf(T, at(x, w.R, z))); for (let i = 0; i < 18; i++) for (const s of [0, 1]) B.add(RUB, geo(new THREE.BoxGeometry(w.w * .54, .06, .05), at(x, w.R, z).multiply(new THREE.Matrix4().makeRotationX((i + s * .5) / 9 * PI)).multiply(at((s ? .23 : -.23) * w.w, w.R - .005, 0, 0, s ? .5 : -.5)))); }
    len = 3.8; wid = 2.2;
  } else { const S = TRAFFIC[kind], M = bodywork(B, S, 'flat'); W = S.wheel; for (const a of S.ax) { const b = new Build(); b.dry = 1; wheel(b, W, 'tiny'); for (const [m, T] of b.tris) B.add(m, xf(T, at(W.x, W.R, a))); } B.add(U('#f3f4f2', .5), rbox([0, .47, S.zF - .004], [.5, .11, .012], .003), 0); B.add(U('#f4c81a', .5), rbox([0, .52, S.zR + .004], [.5, .11, .012], .003), 0); len = S.zR - S.zF; wid = 2 * max(...S.hw); }
  const c = lin(colour), o = B.t.uber; for (let i = 0; i < o.nv; i++) if (o.r[i * 4 + 3] === 7) for (let j = 0; j < 3; j++) o.c[i * 3 + j] = c[j]; const geometry = B.geos().uber, bb = geometry.boundingBox, r = { geometry, material: shared, dims: { length: len, width: wid, height: bb.max.y, wheelR: W.R } }; parked.set(k, r); return r;
}
export const TRAFFIC_KINDS = ['hatch', 'estate', 'van', '4x4', 'tractor'];
