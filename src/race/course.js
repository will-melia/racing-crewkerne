// The edge of the course. A watertight line runs round the whole race route, so there is no way through a field, a gateway or a side road.
//   const c = new Course({ scene, world, chunks, route, posts })   posts = gantry legs [{x,z}], left free
//   c.near16(x, z, cb)                  colliders, same as Chunks.near16; Vehicle asks for them through vehicle.course
//   c.update(focus, speed, s, all)      s = race distance of the player. Settles stretches as the scenery around them streams in (all = no hurry), and lays the line on the road
//   c.showLine(bool)  ·  c.dispose()
// The line is the outline of "within so many metres of a road on the route". Where a hedge, wall, fence or house already stands there, it hides just behind it
// (all of those are solid in a race); anywhere else a row of red and white barriers closes the gap. Side roads and sharp corners get chevron boards.
import * as THREE from 'three';
import { hasPavement } from '../world/world.js';

const CELL = 2, STEP = 2, SEC = 24, REACH = 3.4, SEE = 430, CAP = 1100, ROWS = 46;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, kerb = e => e.hw + (hasPavement(e) ? 2.35 : 1.5), NK = (i, j) => (i + 8192) * 32768 + j + 8192;
const UP = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), P = new THREE.Vector3(), M = new THREE.Matrix4(), HIDE = new THREE.Matrix4().makeScale(0, 0, 0);

/** Closed outlines [{x:[], z:[]}] of the area the route may use. No drawing in here, so tools can run it in node. */
export function outline(world, route) {
  const own = new Map(); route.parts.forEach((p, i) => { let a = Math.min(p.a, p.b), b = Math.max(p.a, p.b); if (!route.closed) { if (!i) p.rev ? b += 8 : a -= 8; if (i === route.parts.length - 1) p.rev ? a -= 25 : b += 25; } const o = own.get(p.e); if (o) { o[0] = Math.min(o[0], a); o[1] = Math.max(o[1], b); } else own.set(p.e, [a, b]); });
  const f = (x, z) => { let m = 9; for (const r of world.roadsNear(x, z)) { const o = own.get(r.e); if (!o) continue; const e = r.e, s = e.s[r.i] + (e.s[r.i + 1] - e.s[r.i]) * r.t; let d = r.d; if (s < o[0] || s > o[1]) { const q = clamp(s, o[0], o[1]); let k = 0; while (k < e.n - 2 && e.s[k + 1] < q) k++; const t = (q - e.s[k]) / (e.s[k + 1] - e.s[k] || 1); d = Math.hypot(e.x[k] + (e.x[k + 1] - e.x[k]) * t - x, e.z[k] + (e.z[k + 1] - e.z[k]) * t - z); } m = Math.min(m, d - kerb(e)); } return m; };
  // marching squares over the cells along the route
  const nodes = new Map(), at = (i, j) => { const k = NK(i, j); let v = nodes.get(k); if (v === undefined) nodes.set(k, v = f(i * CELL, j * CELL) || 1e-6); return v; }, cells = new Set(), link = new Map(), pos = new Map();
  const mark = (x, z, R) => { for (let j = Math.floor((z - R) / CELL); j <= (z + R) / CELL; j++) for (let i = Math.floor((x - R) / CELL); i <= (x + R) / CELL; i++) cells.add(NK(i, j)); };
  for (const [e, [a, b]] of own) for (let s = Math.max(0, a - 6), k = 0; s <= Math.min(e.len, b + 6) + 3; s += 3) { const q = Math.min(s, e.len); while (k < e.n - 2 && e.s[k + 1] < q) k++; const t = (q - e.s[k]) / (e.s[k + 1] - e.s[k] || 1); mark(e.x[k] + (e.x[k + 1] - e.x[k]) * t, e.z[k] + (e.z[k + 1] - e.z[k]) * t, kerb(e) + 3.5); }
  const cut = (i, j, v, a, b) => { const k = NK(i, j) * 2 + v; if (!pos.has(k)) { const t = a / (a - b); pos.set(k, [(i + (v ? 0 : t)) * CELL, (j + (v ? t : 0)) * CELL]); } return k; }, join = (a, b) => { (link.get(a) || link.set(a, []).get(a)).push(b); (link.get(b) || link.set(b, []).get(b)).push(a); };
  for (const c of cells) { const i = Math.floor(c / 32768) - 8192, j = c % 32768 - 8192, A = at(i, j), B = at(i + 1, j), C = at(i + 1, j + 1), D = at(i, j + 1), n = (A < 0) + (B < 0) + (C < 0) + (D < 0); if (!n || n === 4) continue;
    const E = []; if (A < 0 !== B < 0) E.push(cut(i, j, 0, A, B)); if (B < 0 !== C < 0) E.push(cut(i + 1, j, 1, B, C)); if (C < 0 !== D < 0) E.push(cut(i, j + 1, 0, D, C)); if (D < 0 !== A < 0) E.push(cut(i, j, 1, A, D));
    if (E.length === 2) join(E[0], E[1]); else if (A < 0 === A + B + C + D < 0) { join(E[0], E[1]); join(E[2], E[3]); } else { join(E[3], E[0]); join(E[1], E[2]); } }
  const out = [], seen = new Set(); for (const k0 of link.keys()) { if (seen.has(k0)) continue; const x = [], z = []; let k = k0; while (k !== undefined) { seen.add(k); const p = pos.get(k); x.push(p[0]); z.push(p[1]); k = link.get(k).find(q => !seen.has(q)); }
    const m = x.length, S = [0]; for (let i = 1; i <= m; i++) S.push(S[i - 1] + Math.hypot(x[i % m] - x[i - 1], z[i % m] - z[i - 1])); const L = S[m]; if (L < 12) continue;
    const n = Math.max(6, Math.round(L / STEP)), o = { x: new Float32Array(n), z: new Float32Array(n), nx: new Float32Array(n), nz: new Float32Array(n), n }; for (let i = 0, q = 0; i < n; i++) { const s = L * i / n; while (S[q + 1] < s) q++; const t = (s - S[q]) / (S[q + 1] - S[q] || 1), b = (q + 1) % m; o.x[i] = x[q] + (x[b] - x[q]) * t; o.z[i] = z[q] + (z[b] - z[q]) * t; }
    let vote = 0; for (let i = 0; i < n; i++) { const a = (i + n - 1) % n, b = (i + 1) % n, dx = o.x[b] - o.x[a], dz = o.z[b] - o.z[a], l = Math.hypot(dx, dz) || 1; o.nx[i] = -dz / l; o.nz[i] = dx / l; if (i % Math.ceil(n / 9) === 0) vote += f(o.x[i] + o.nx[i], o.z[i] + o.nz[i]) > f(o.x[i] - o.nx[i], o.z[i] - o.nz[i]) ? 1 : -1; }
    if (vote < 0) for (let i = 0; i < n; i++) { o.nx[i] *= -1; o.nz[i] *= -1; } out.push(o); } // normals point off the course
  out.own = own; return out;
}

export class Course {
  constructor({ scene, world, chunks, route, posts = [] }) {
    Object.assign(this, { scene, world, chunks, route, posts, cells: new Map(), secs: [], mats: [], tex: [], tick: 0, at0: { x: 1e9, z: 1e9 }, dirty: true, rows: [], rowAt: -1 }); this.group = new THREE.Group(); this.group.name = 'course';
    this.loops = outline(world, route); const own = this.loops.own; this._route();
    for (const o of this.loops) { const n = o.n; Object.assign(o, { road: new Uint8Array(n), sign: new Int8Array(n), hit: new Float32Array(n).fill(NaN), off: new Float32Array(n).fill(1.6), y: new Float32Array(n), show: new Uint8Array(n), col: [] });
      for (let i = 0; i < n; i++) for (const r of world.roadsNear(o.x[i], o.z[i])) if (!own.has(r.e) && !r.e.bridge && r.d < r.e.hw + .2) o.road[i] = Math.max(o.road[i], r.e.cls === 'service' ? 1 : 2); // a side road runs out here
      for (let i = 0; i < n; i++) { const j = (i + 1) % n, c = { t: 0, who: 'race', kind: 'wall', top: 1e9, ref: null, dead: false }; o.col.push(c); this._set(o, i); const x0 = Math.min(o.x[i], o.x[j]) - 6, x1 = Math.max(o.x[i], o.x[j]) + 6, z0 = Math.min(o.z[i], o.z[j]) - 6, z1 = Math.max(o.z[i], o.z[j]) + 6; for (let b = Math.floor(z0 / 16); b <= Math.floor(z1 / 16); b++) for (let a = Math.floor(x0 / 16); a <= Math.floor(x1 / 16); a++) { const k = a * 4096 + b; (this.cells.get(k) || this.cells.set(k, []).get(k)).push(c); } }
      for (let a = 0; a < n; a += SEC) { const b = Math.min(n, a + SEC), m = (a + b) >> 1; this.secs.push({ o, a, b, x: o.x[m], z: o.z[m], done: false }); }
      for (let i = 0; i < n; i++) if (o.road[i] === 2) o.sign[i] = this._way(o, i); }
    for (const n of route.notes) if (n.kind === 'hairpin' || n.kind === 'square' || n.kind === 'turn' && n.grade <= 3) this._corner(n);
    this._meshes(); scene.add(this.group);
  }
  near16(x, z, cb) { const l = this.cells.get(Math.floor(x / 16) * 4096 + Math.floor(z / 16)); if (l) for (const c of l) cb(c); }
  _set(o, i) { const j = (i + 1) % o.n, c = o.col[i]; c.ax = o.x[i] + o.nx[i] * o.off[i]; c.az = o.z[i] + o.nz[i] * o.off[i]; c.bx = o.x[j] + o.nx[j] * o.off[j]; c.bz = o.z[j] + o.nz[j] * o.off[j]; }

  // ---- which way does the course go past here? -----------------------------------------------------------------
  _route() { this.grid = new Map(); for (const p of this.route.pts) { const k = NK(Math.floor(p.x / 16), Math.floor(p.z / 16)); (this.grid.get(k) || this.grid.set(k, []).get(k)).push(p); } }
  /** 1 = the course goes to the right for somebody facing the barrier, -1 left, 0 = both ways on different laps or passes. */
  _way(o, i) {
    const x = o.x[i], z = o.z[i], rx = -o.nz[i], rz = o.nx[i], a = Math.floor(x / 16), b = Math.floor(z / 16), near = []; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) for (const p of this.grid.get(NK(a + u, b + v)) || []) { const d = Math.hypot(p.x - x, p.z - z); if (d < 13) near.push({ p, d }); }
    near.sort((p, q) => p.d - q.d); let r = 0; const used = []; for (const { p } of near) { if (used.some(s => Math.abs(s - p.s) < 45 || this.route.closed && this.route.length - Math.abs(s - p.s) < 45)) continue; used.push(p.s); const q = this.route.at(p.s + 13, this._q ||= {}), w = Math.sign((q.x - x) * rx + (q.z - z) * rz); if (r && w !== r) return 0; r = w; } return r;
  }
  _corner(n) { // boards straight ahead of somebody driving into the bend
    const a = this.route.at(n.s - 5, {}), dx = Math.sin(a.yaw), dz = -Math.cos(a.yaw); let best = null, bd = 40; for (const o of this.loops) for (let i = 0; i < o.n; i++) { const x = o.x[i] - a.x, z = o.z[i] - a.z; if (x * x + z * z > 1600) continue; const f = x * dx + z * dz, s = Math.abs(x * dz - z * dx); if (f > 4 && s < 1.6 && f < bd && o.nx[i] * dx + o.nz[i] * dz > .3) { bd = f; best = [o, i]; } }
    if (best) for (let k = -2; k <= 2; k++) { const [o, i] = best, j = (i + k + o.n) % o.n, w = this._way(o, j); if (w) o.sign[j] = n.dir === 'right' ? 1 : -1; }
  }

  // ---- what stands along the line already? ---------------------------------------------------------------------
  _loaded(x, z) { return this.chunks.live.get(Math.floor(x / 256) * 1000 + Math.floor(z / 256))?.lod === 0; }
  /** Metres from the line to the first solid thing (-1.4 .. REACH), or 99. */
  _probe(o, i) {
    if (!Number.isNaN(o.hit[i])) return o.hit[i]; if (o.road[i]) return o.hit[i] = 99; const x = o.x[i], z = o.z[i], nx = o.nx[i], nz = o.nz[i], ax = x - nx * 1.4, az = z - nz * 1.4, L = 1.4 + REACH, y = this.world.heightAt(x, z) + .45; let best = 99;
    const test = c => { if (c.t || c.dead || c.top < y || c.kind !== 'wall' && c.kind !== 'hedge' && c.kind !== 'fence') return; const ex = c.bx - c.ax, ez = c.bz - c.az, d = nx * ez - nz * ex; if (Math.abs(d) < 1e-6) return; const t = ((c.ax - ax) * ez - (c.az - az) * ex) / d, u = ((c.ax - ax) * nz - (c.az - az) * nx) / d; if (t >= 0 && t <= L && u >= -.12 && u <= 1.12) best = Math.min(best, t - 1.4); };
    this.chunks.near16(x, z, test); this.chunks.near16(x + nx * 2.6, z + nz * 2.6, test); return o.hit[i] = best;
  }
  _settle(s) {
    const { o, a, b } = s, n = o.n; for (const i of [a - 6, a, (a + b) >> 1, b, b + 6]) { const q = (i + n) % n; for (const [u, v] of [[-5, -5], [5, -5], [-5, 5], [5, 5]]) if (!this._loaded(o.x[q] + u, o.z[q] + v)) return false; }
    const off = i => { i = (i + n) % n; const h = this._probe(o, i); if (h < 99) return Math.max(0, h + .25); let l = 99, r = 99; for (let k = 1; k <= 5 && l === 99; k++) l = this._probe(o, (i - k + n) % n); for (let k = 1; k <= 5 && r === 99; k++) r = this._probe(o, (i + k) % n); return l < 99 && r < 99 ? Math.max(0, Math.min(l, r)) : 0; }; // a short gap is closed in line with the hedge on both sides
    for (let i = a; i <= b; i++) { const q = i % n; o.off[q] = off(q); o.y[q] = this.world.heightAt(o.x[q] + o.nx[q] * o.off[q], o.z[q] + o.nz[q] * o.off[q]); }
    for (let i = a - 1; i <= b; i++) { const q = (i + n) % n, r = (q + 1) % n; this._set(o, q); if (i < b && i >= a) o.show[q] = this._probe(o, q) === 99 || this._probe(o, r) === 99 ? 1 : 0; }
    return s.done = true;
  }

  // ---- drawing ----------------------------------------------------------------------------------------------------
  _meshes() {
    const mat = o => { const m = new THREE.MeshStandardMaterial(o); this.mats.push(m); return m; }, inst = (g, m, shadow = true) => { const q = new THREE.InstancedMesh(g, m, CAP); q.count = 0; q.frustumCulled = false; q.castShadow = shadow; q.receiveShadow = true; q.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(q); return q; };
    // a plastic road barrier, 1 long (stretched to fit): wide foot, slim top
    const pr = [[-.25, 0], [-.25, .16], [-.13, .34], [-.1, .84], [.1, .84], [.13, .34], [.25, .16], [.25, 0]], p = [], tri = (a, b, c) => p.push(...a, ...b, ...c); for (let i = 0; i < pr.length - 1; i++) { const [a, b] = pr[i], [c, d] = pr[i + 1], A = [-.5, b, a], B = [.5, b, a], C = [.5, d, c], D = [-.5, d, c]; tri(A, C, B); tri(A, D, C); } for (const e of [-.5, .5]) for (let i = 1; i < pr.length - 1; i++) { const q = [pr[0], pr[i], pr[i + 1]].map(([a, b]) => [e, b, a]); e < 0 ? tri(q[0], q[2], q[1]) : tri(...q); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); this.block = inst(g, mat({ roughness: .55, side: THREE.DoubleSide })); this.block.setColorAt(0, new THREE.Color());
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 224; const c = cv.getContext('2d'); c.fillStyle = '#c4161c'; c.fillRect(0, 0, 512, 224); c.strokeStyle = '#fff'; c.lineWidth = 12; c.strokeRect(6, 6, 500, 212); c.fillStyle = '#fff'; for (let i = 0; i < 3; i++) { const x = 52 + i * 142; c.beginPath(); c.moveTo(x, 30); c.lineTo(x + 58, 30); c.lineTo(x + 124, 112); c.lineTo(x + 58, 194); c.lineTo(x, 194); c.lineTo(x + 66, 112); c.fill(); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; this.tex.push(t); const face = mat({ map: t, roughness: .5, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: .22 }), R = new THREE.PlaneGeometry(1.84, .8).translate(0, 1.42, -.03), L = R.clone(), uv = L.attributes.uv; for (let i = 0; i < 4; i++) uv.setX(i, 1 - uv.getX(i));
    this.right = inst(R, face, false); this.left = inst(L, face, false); const bar = (x, w, h, y) => new THREE.BoxGeometry(w, h, .04).translate(x, y, -.07), parts = [bar(0, 1.88, .84, 1.42), bar(-.6, .07, 1.2, .6), bar(.6, .07, 1.2, .6)], bp = [], bn = []; for (const q of parts) { const f = q.toNonIndexed(); bp.push(...f.attributes.position.array); bn.push(...f.attributes.normal.array); f.dispose(); q.dispose(); }
    const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); bg.setAttribute('normal', new THREE.Float32BufferAttribute(bn, 3)); this.back = inst(bg, mat({ color: '#2a2d31', roughness: .7 }));
    this._line();
  }
  _fill(fx, fz) {
    const red = new THREE.Color('#c81a1c'), white = new THREE.Color('#eceae4'), n = [0, 0, 0]; let k = 0, l = 0, r = 0, b = 0;
    for (const s of this.secs) { if ((s.x - fx) ** 2 + (s.z - fz) ** 2 > SEE * SEE) continue; const { o } = s; for (let i = s.a; i < s.b; i++) { const j = (i + 1) % o.n, c = o.col[i]; let sg = o.sign[i]; const show = s.done ? o.show[i] : o.road[i]; if (!show && !sg) continue;
      const ya = s.done ? o.y[i] : this.world.heightAt(c.ax, c.az), yb = s.done ? o.y[j] || ya : this.world.heightAt(c.bx, c.bz), mx = (c.ax + c.bx) / 2, mz = (c.az + c.bz) / 2, dx = c.bx - c.ax, dz = c.bz - c.az, len = Math.hypot(dx, dz) || 1;
      if (this.posts.some(p => Math.abs(p.x - mx) < 1.1 && Math.abs(p.z - mz) < 1.1)) continue;
      Z.set(o.nx[i] + o.nx[j], 0, o.nz[i] + o.nz[j]).normalize(); X.set(-Z.z, 0, Z.x); // facing the board, X is to the right
      if (show && k < CAP) { const w = Math.sign(dx * X.x + dz * X.z) || 1; X.set(dx * w, clamp(yb - ya, -1.5, 1.5) * w, dz * w).normalize(); Y.crossVectors(Z, X); Y.multiplyScalar(Math.sign(Y.y) || 1).normalize(); Z.crossVectors(X, Y); M.makeBasis(P.copy(X).multiplyScalar(Math.hypot(len, yb - ya) + .06), Y, Z).setPosition(mx, (ya + yb) / 2 - .03, mz); this.block.setMatrixAt(k, M); this.block.setColorAt(k++, i & 1 ? white : red); }
      if (sg && b < CAP) { Z.set(-(o.nx[i] + o.nx[j]), 0, -(o.nz[i] + o.nz[j])).normalize(); X.crossVectors(UP, Z); const back = show ? -.16 : .55; M.makeBasis(X, UP, Z).setPosition(mx + Z.x * back, (ya + yb) / 2, mz + Z.z * back); this.back.setMatrixAt(b++, M); sg > 0 ? this.right.setMatrixAt(r++, M) : this.left.setMatrixAt(l++, M); } } }
    for (const [m, c] of [[this.block, k], [this.left, l], [this.right, r], [this.back, b]]) { m.count = c; m.visible = c > 0; m.instanceMatrix.needsUpdate = true; } if (this.block.instanceColor) this.block.instanceColor.needsUpdate = true; this.at0.x = fx; this.at0.z = fz; this.dirty = false;
  }

  // ---- arrows on the road ahead: green, then amber and red where it is time to brake --------------------------------------
  _line() {
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 256; const c = cv.getContext('2d'); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(64, 40); c.lineTo(124, 112); c.lineTo(124, 200); c.lineTo(64, 128); c.lineTo(4, 200); c.lineTo(4, 112); c.fill();
    const t = new THREE.CanvasTexture(cv); t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; this.tex.push(t); const g = this.lineG = new THREE.BufferGeometry(), ix = []; for (let i = 0; i < ROWS - 1; i++) for (let k = 0; k < 2; k++) { const o = i * 3 + k; ix.push(o, o + 1, o + 3, o + 1, o + 4, o + 3); }
    for (const [k, n] of [['position', 3], ['uv', 2], ['color', 4]]) { const a = new THREE.BufferAttribute(new Float32Array(ROWS * 3 * n), n); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); } g.setIndex(ix);
    const m = new THREE.MeshBasicMaterial({ map: t, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }); this.mats.push(m); this.line = new THREE.Mesh(g, m); this.line.frustumCulled = false; this.line.renderOrder = 3; this.group.add(this.line);
  }
  _row(i) { const n = this.route.pts.length, q = ((i % n) + n) % n; if (this.rows[q]) return this.rows[q]; const p = this.route.pts[q], c = Math.cos(p.yaw), s = Math.sin(p.yaw), W = Math.min(1, p.hw * .42), lo = clamp(p.lo * .7, -p.hw + W + .3, p.hw - W - .3), g = {}, v = []; for (const u of [-W, 0, W]) { const x = p.x + c * (lo + u), z = p.z + s * (lo + u); v.push(x, this.world.ground(x, z, p.y + .5, g).y + .035, z); } return this.rows[q] = v; }
  _lay(s, speed) {
    const R = this.route, n = R.pts.length, h = R.length / n, base = Math.floor(R.norm(s) / h), A = this.lineG.attributes, pos = A.position.array, uv = A.uv.array, col = A.color.array, moved = base !== this.rowAt, q0 = R.norm(s) / h - base; let last = 0;
    for (let k = 0; k < ROWS; k++) { let i = base + 1 + k; if (!R.closed && i > n - 1) i = n - 1; if (moved) { const v = this._row(i); for (let j = 0; j < 9; j++) pos[k * 9 + j] = v[j]; for (let j = 0; j < 3; j++) { uv[k * 6 + j * 2] = j / 2; uv[k * 6 + j * 2 + 1] = i * h / 6; } }
      const d = (1 + k - q0) * h, v = this.profile ? this.profile[(i % n + n) % n] * 1.12 : 99, need = speed - Math.sqrt(v * v + 2 * 7 * Math.max(0, d - 4)), hot = clamp(need / 5 + .5, 0, 1); last = Math.max(hot, last * .8); const r = .08 + 1.9 * Math.min(1, last * 2), g = last < .5 ? 1.5 - last : 1 - (last - .5) * 1.9, a = .92 * clamp((d - 5) / 7, 0, 1) * clamp((ROWS * h - d) / 35, 0, 1) * (!R.closed && base + 1 + k > n - 1 ? 0 : 1);
      for (let j = 0; j < 3; j++) { const o = (k * 3 + j) * 4; col[o] = r; col[o + 1] = Math.max(.03, g); col[o + 2] = .12; col[o + 3] = a; } }
    A.color.needsUpdate = true; if (moved) { A.position.needsUpdate = A.uv.needsUpdate = true; this.rowAt = base; }
  }
  showLine(on) { this.line.visible = on; }

  update(focus, speed = 0, s = 0, all = false) {
    if (this.line.visible) this._lay(s, speed); if (!all && this.tick++ % 6) return; let n = 0; for (const q of this.secs) if (!q.done && (q.x - focus.x) ** 2 + (q.z - focus.z) ** 2 < 330 * 330 && this._settle(q)) { this.dirty = true; if (++n > 2 && !all) break; }
    if (this.dirty || Math.hypot(focus.x - this.at0.x, focus.z - this.at0.z) > 60) this._fill(focus.x, focus.z);
  }
  dispose() { this.scene.remove(this.group); this.group.traverse(o => { if (o.isInstancedMesh) o.dispose(); o.geometry?.dispose(); }); this.mats.forEach(m => m.dispose()); this.tex.forEach(t => t.dispose()); }
}
