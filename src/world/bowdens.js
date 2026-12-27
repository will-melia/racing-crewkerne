// Bowdens Riding School, off the A356: buildings, yard, sand arena, round pen, paddocks, jumps and the bungalow drive opposite, laid out from
// the satellite view and the laser scan. All gates on the way lane -> yard -> arena stand open; every fence, gate and jump smashes.
import * as THREE from 'three';
import { rnd, inside } from './world.js';
import { pbr } from './materials.js';
import { panel } from './breakables.js';
import { Solid } from './nature.js';

/** Building ids that buildings.js must leave to this file (the house, the garages and the bungalow stay with it). */
export const SKIP = new Set([6644, 6645, 6646, 6648, 6731]);
/** Places nature.js keeps clear of hedges, trees and fences: [x, z, radius]. The last one is the player's own front garden (buildings.js). */
export const OPENINGS = [[2206, -4890, 6], [2214, -4886, 5], [2221, -4882, 5], [2228, -4878, 5], [2236, -4871.5, 6.5], [2244, -4868, 3], [2206.5, -4828.5, 3.8], [2223, -4889, 5], [2186.5, -4903.5, 3.2], [2155, -4858, 5.5], [2252, -4803.5, 3.2], [2322, -4869.5, 7], [2329, -4875, 6], [-356, 623, 14]];
/** Hedges the map lacks (metres; h = height from the scan). */
export const HEDGES = [[1.5, 2111, -4882, 2130, -4872, 2151, -4860.5], [1.5, 2159, -4855.5, 2185, -4841.5, 2203, -4831], [1.7, 2209.5, -4826.5, 2228, -4816, 2246, -4806], [1.5, 2254.5, -4802.5, 2290, -4780, 2334, -4752], [2, 2090, -4807, 2110, -4797, 2148, -4776, 2167, -4767, 2196, -4750.5, 2211, -4737],
  [1.5, 2249, -4865.5, 2272, -4854, 2296, -4842, 2330, -4818, 2370, -4784], [1.3, 2198.5, -4820.5, 2182, -4797, 2165, -4771.5], [1.3, 2230.5, -4799, 2214, -4774, 2199, -4751.5]].map(([h, ...p]) => ({ kind: 'hedge', h, p }));
/** Horses out in the paddocks: [x, z, heading]. */
export const HORSES = [[2143, -4826, .6], [2158, -4812, 2.2], [2131, -4808, 4], [2178, -4883, 1.2], [2240, -4775, 3.3], [2262, -4782, 5.2], [2284, -4811, .3], [2246, -4939, 2.6]];

const poly = (k, ...p) => ({ k, p, x0: Math.min(...p.filter((_, i) => !(i & 1))), x1: Math.max(...p.filter((_, i) => !(i & 1))), z0: Math.min(...p.filter((_, i) => i & 1)), z1: Math.max(...p.filter((_, i) => i & 1)) });
const PEN = [2239.6, -4820.5, 6.6], ring = (n, r) => Array.from({ length: n }, (_, i) => [PEN[0] + Math.cos(i / n * 2 * Math.PI) * r, PEN[1] + Math.sin(i / n * 2 * Math.PI) * r]).flat(), ARENA = [2201.5, -4817, 2227, -4799, 2195.5, -4752, 2170, -4769.5];
const GROUND = [
  poly('concrete', 2199, -4896.5, 2212.5, -4889, 2209.8, -4883.9, 2206.6, -4878.4, 2226.3, -4867.3, 2229.4, -4872.9, 2243.5, -4865, 2213, -4836.5, 2208.5, -4834.5, 2189, -4845.5, 2190.5, -4868), // the yard, with the barn floor
  poly('concrete', 2212.5, -4889, 2247.5, -4868.7, 2243.5, -4865, 2229.4, -4872.9, 2209.8, -4883.9), // in front of the office, up to the lane
  poly('dirt', 2208.5, -4834.5, 2213, -4836.5, 2215.5, -4826, 2212, -4809.6, 2201.5, -4817, 2202.5, -4831), // down to the arena
  poly('sand', ...ARENA), poly('sand', ...ring(18, PEN[2])),
  poly('gravel', 2217.3, -4890.3, 2225.6, -4885.6, 2225.8, -4892, 2230, -4898.5, 2224, -4904.5, 2217, -4899),
  poly('concrete', 2316, -4866.8, 2327, -4874.8, 2351.6, -4877.5, 2365.6, -4859.7, 2325, -4826.7, 2311, -4839.4)];
const COL = { concrete: '#a29c90', sand: '#cbb588', gravel: '#9d917d', dirt: '#7c6649' };
/** What the ground is made of on the school's land: 'concrete' | 'sand' | 'gravel' | 'dirt', or null anywhere else. */
export function groundAt(x, z) { if (x < 2160 || x > 2370 || z < -4910 || z > -4745) return null; for (const g of GROUND) if (x > g.x0 && x < g.x1 && z > g.z0 && z < g.z1 && inside(g.p, x, z)) return g.k; return null; }

// fences: style, then a line of points. timber 3 rails, dark = arena with kick boards, white rails, board = close boards
const FENCES = [['timber', 2145, -4852, 2112, -4801], ['timber', 2250, -4800.5, 2220, -4732], ['timber', 2264, -4857, 2244.5, -4814.5], ['timber', 2202, -4876, 2190, -4867, 2176, -4857], ['timber', 2204, -4886.4, 2202, -4876], ['timber', 2131, -4872, 2110, -4884], ['timber', 2270, -4852, 2281, -4789], ['timber', 2307, -4830, 2283, -4787],
  ['dark', 2214.3, -4808, 2227, -4799, 2195.5, -4752, 2170, -4769.5, 2201.5, -4817, 2205.2, -4814.4], ['white', 2208, -4930, 2233, -4909], ['white', 2275, -4947.5, 2239.6, -4905.5], ['board', 2216.6, -4891, 2216.2, -4898], ['board', 2226, -4886.5, 2229.6, -4890.4], ['timber', 2248, -4867.5, 2262, -4859.5]];
// field gates: hinge, latch, how far they stand open (radians)
const GATES = [[2204.4, -4886, 2209.3, -4883.8, 1.9], [2230, -4873, 2235.4, -4869.9, 1.75], [2243, -4865.7, 2237.6, -4868.8, -1.75], [2205.2, -4814.4, 2209.8, -4811.2, 1.7], [2214.3, -4808, 2209.8, -4811.2, -1.7], [2183.6, -4903.4, 2187.9, -4900.8, 0], [2151.5, -4860.2, 2155.6, -4857.8, 0], [2159.4, -4855.2, 2155.6, -4857.8, 0], [2250, -4805, 2254, -4802.8, 0], [2203.8, -4830.4, 2203, -4825.8, .5], [2246.5, -4813, 2243, -4809, 0]];
const JUMPS = [[2198, -4803, .9, 0], [2208, -4796, 2.5, 1], [2193, -4790, 2.1, 2], [2204, -4781, .6, 3], [2187, -4776, 1.5, 0], [2197, -4768, 2.6, 1], [2184, -4766, .3, 2]], STRIPE = [['#c8322b', '#eeece4'], ['#2f5fa8', '#eeece4'], ['#e2b52c', '#2d2b28'], ['#3f8a4a', '#eeece4']];

const lin = (h, k = 1) => { const c = new THREE.Color(h); return [c.r * k, c.g * k, c.b * k]; }, lerp = (a, b, t) => a + (b - a) * t;
let M = null; const RIBS = 1.65; // evens out the stripes' own darkness
function materials() {
  if (M) return M; const cv = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; }, RIB = 6;
  // ribs: corrugated sheet and close boards alike, .15 m apart; the vertex colour says which it is
  const shade = cv(256, 256, (g, w, h) => { for (let x = 0; x < w; x++) { const u = x / w * RIB % 1, l = 205 + 40 * Math.sin(u * 6.283) - (u > .94 ? 70 : 0); g.fillStyle = `rgb(${l},${l},${l})`; g.fillRect(x, 0, 1, h); } for (let i = 0; i < 420; i++) { const d = rnd(i, 3) < .6; g.fillStyle = d ? `rgba(60,52,40,${.05 + rnd(i, 4) * .1})` : `rgba(255,250,235,${.04 + rnd(i, 4) * .08})`; g.fillRect(rnd(i, 1) * w, rnd(i, 2) * h, 2 + rnd(i, 5) * 9, 12 + rnd(i, 6) * 70); } }); shade.colorSpace = THREE.SRGBColorSpace;
  const bump = cv(256, 4, (g, w) => { for (let x = 0; x < w; x++) { g.fillStyle = `rgb(${128 - 70 * Math.cos(x / w * RIB * 6.283)},128,215)`; g.fillRect(x, 0, 1, 4); } });
  const sign = cv(1024, 300, (g, w, h) => { g.fillStyle = '#f4f3ec'; g.fillRect(0, 0, w, h); g.strokeStyle = '#1f6b3c'; g.lineWidth = 12; g.strokeRect(14, 14, w - 28, h - 28); g.fillStyle = '#1f6b3c';
    g.beginPath(); g.moveTo(70, 262); g.bezierCurveTo(78, 190, 100, 120, 150, 78); g.lineTo(156, 44); g.lineTo(176, 70); g.bezierCurveTo(206, 84, 222, 124, 250, 160); g.bezierCurveTo(258, 176, 244, 196, 226, 190); g.bezierCurveTo(204, 178, 190, 176, 176, 172); g.bezierCurveTo(170, 206, 196, 232, 200, 262); g.closePath(); g.fill(); // a horse's head
    g.textAlign = 'center'; g.font = '800 128px Georgia, serif'; g.fillText('BOWDENS', 632, 140, 700); g.font = '700 84px Georgia, serif'; g.fillText('RIDING SCHOOL', 632, 240, 700); }); sign.colorSpace = THREE.SRGBColorSpace;
  const ground = pbr('render', { color: COL.concrete, vertexColors: true, roughness: .96 }); Object.assign(ground, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 }); const std = o => new THREE.MeshStandardMaterial(o);
  return M = { ground, block: pbr('ashlar', { color: '#b3a68d', vertexColors: true, roughness: .95, side: THREE.DoubleSide }), ribs: std({ map: shade, normalMap: bump, vertexColors: true, roughness: .82, side: THREE.DoubleSide }), paint: std({ vertexColors: true, roughness: .7, metalness: .05 }), sign: std({ map: sign, roughness: .6, emissive: '#ffffff', emissiveMap: sign, emissiveIntensity: .08 }) };
}

function cut(p, a, b, d) { const o = [], n = p.length; for (let i = 0, j = n - 2; i < n; j = i, i += 2) { const u = p[j] * a + p[j + 1] * b - d, v = p[i] * a + p[i + 1] * b - d; if (u >= 0 !== v >= 0) { const t = u / (u - v); o.push(lerp(p[j], p[i], t), lerp(p[j + 1], p[i + 1], t)); } if (v >= 0) o.push(p[i], p[i + 1]); } return o; }

export class Bowdens {
  constructor(scene, world, gfx) { this.name = 'bowdens'; this.maxLod = 1; this.w = world; }
  * build(c, world) {
    if (c.x1 < 2090 || c.x0 > 2380 || c.z1 < -4960 || c.z0 > -4720) return;
    const mt = materials(), S = {}, out = k => S[k] ||= new Solid(), refs = [], far = c.lod > 0, inC = (x, z) => x >= c.x0 && x < c.x1 && z >= c.z0 && z < c.z1, Y = (x, z) => world.terrainY(x, z), X = { c, out, Y, far, refs };
    /** Remembers what `draw` adds to a mesh as one breakable thing with a collider from a to b. */
    X.smash = (mat, a, b, h, kind, color, draw, how = 'fence') => { const s = out(mat), v0 = s.nv; draw(s); const y = Math.min(Y(...a), Y(...b)), ref = panel(v0, s.nv - v0, { ax: a[0], az: a[1], bx: b[0], bz: b[1], y, h, color, kind }); ref.mat = mat; refs.push(ref); how === 'prop' ? c.addCircle(a[0], a[1], .14, 'prop', y + h, ref) : c.addSegment(...a, ...b, 'fence', y + h, ref); };
    for (const g of GROUND) if (g.x1 > c.x0 && g.x0 < c.x1 && g.z1 > c.z0 && g.z0 < c.z1) { this._ground(X, g); yield; }
    for (const s of SHEDS) { const [a, , b] = s.p; if (inC((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) { shed(X, s); yield; } }
    if (!far) {
      for (const [style, ...p] of FENCES) { for (let i = 2; i < p.length; i += 2) { const l = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]), n = Math.max(1, Math.round(l / 2.5)); for (let k = 0; k < n; k++) { const q = t => [lerp(p[i - 2], p[i], t), lerp(p[i - 1], p[i + 1], t)], a = q(k / n), b = q((k + 1) / n), m = q((k + .5) / n); if (inC(...m) && !world.roadsNear(...m).some(r => r.d < r.e.hw + .4)) fence(X, style, a, b, k === n - 1); } } yield; }
      for (const [ax, az, bx, bz, o] of GATES) if (inC(ax, az)) gate(X, ax, az, bx, bz, o); yield;
      for (const [x, z, yaw, k] of JUMPS) if (inC(x, z)) jump(X, x, z, yaw, STRIPE[k]);
      for (let i = 0; i < 16; i++) { if (i === 12) continue; const q = k => [PEN[0] + Math.cos(k / 16 * 6.2832) * PEN[2], PEN[1] + Math.sin(k / 16 * 6.2832) * PEN[2]], a = q(i), b = q(i + 1); if (inC((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) fence(X, 'pen', a, b); } yield;
      for (const [u, e] of [[.1, 0], [.5, 0], [.9, 0], [.1, 1], [.5, 1], [.9, 1]]) { const [p, q] = e ? [[2203, -4818.5], [2168.4, -4768.8]] : [[2228.4, -4800], [2197, -4751.4]], x = lerp(p[0], q[0], u), z = lerp(p[1], q[1], u); if (inC(x, z)) light(X, x, z, 2198.5 - x, -4784.5 - z); }
      this._bits(X, inC); yield;
    }
    for (const k in S) { const m = S[k].mesh(mt[k]); if (k === 'ground') m.castShadow = false; if (!far && k !== 'ground') m.castShadow = true; for (const r of refs) if (r.mat === k) r.geo = m.geometry; c.group.add(m); }
  }

  /** Floor polygon cut along the terrain's own 4 m triangles, so it lies exactly on it. */
  _ground({ c, out, Y }, g) {
    const s = out('ground'), base = new THREE.Color(COL.concrete), k = new THREE.Color(COL[g.k]), col = [k.r / base.r, k.g / base.g, k.b / base.b], up = g.k === 'concrete' ? .03 : .045;
    for (let j = Math.max(c.z0, Math.floor(g.z0 / 4) * 4); j < Math.min(c.z1, g.z1); j += 4) { let row = cut(cut(g.p, 0, 1, j), 0, -1, -j - 4); if (row.length < 6) continue;
      for (let i = Math.max(c.x0, Math.floor(g.x0 / 4) * 4); i < Math.min(c.x1, g.x1); i += 4) { const cell = cut(cut(row, 1, 0, i), -1, 0, -i - 4); if (cell.length < 6) continue;
        for (const e of [1, -1]) { const t = cut(cell, -e, -e, -e * (i + j + 4)); if (t.length < 6) continue; const o = s.nv; for (let q = 0; q < t.length; q += 2) { const x = t[q], z = t[q + 1], v = 1 + (rnd(Math.round(x), Math.round(z), 5) - .5) * .16; s.p.push(x, Y(Math.min(x, i + 3.999), Math.min(z, j + 3.999)) + up, z); s.n.push(0, 1, 0); s.u.push(x / 4, z / 4); s.c.push(col[0] * v, col[1] * v, col[2] * v); }
          for (let q = 1; q < t.length / 2 - 1; q++) { const A = [t[0], t[1]], B = [t[q * 2], t[q * 2 + 1]], C = [t[q * 2 + 2], t[q * 2 + 3]], cr = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]); cr > 0 ? s.i.push(o, o + q + 1, o + q) : s.i.push(o, o + q, o + q + 1); } } } }
  }

  /** Lorry, signs, bales, troughs and other things standing about. */
  _bits(X, inC) {
    const { c, out, Y } = X, P = out('paint');
    if (inC(2196.5, -4874)) { // the horse lorry, just inside the gate
      const x = 2196.5, z = -4874, yaw = .52, y = Y(x, z), sil = lin('#b9bec2'), blue = lin('#27477e'), blk = lin('#17181a'), gl = lin('#1b262c'), B = (u, v, w, hx, hy, hz, col) => box(P, x, y, z, yaw, u, v, w, hx, hy, hz, col);
      B(0, 2.05, .9, 1.2, 1.35, 2.5, sil); B(0, 1.5, .9, 1.215, .16, 2.51, blue); B(0, 1.55, -2.45, 1.12, .95, .85, sil); B(0, 2.7, -2.2, 1.12, .45, .95, sil); B(0, 1.95, -3.24, 1, .42, .09, gl); B(0, .85, -2.5, 1.13, .3, .9, blue); B(0, .62, 0, .9, .12, 3.2, blk); for (const u of [-1.02, 1.02]) for (const w of [-2.4, 1.6, 2.5]) if (w !== 2.5) B(u, .46, w, .16, .46, .46, blk); for (const u of [-.8, .8]) B(u, .8, -3.37, .18, .1, .03, lin('#f0efe6')); B(1.21, 2.6, .5, .01, .22, .5, gl); B(-1.21, 2.6, .5, .01, .22, .5, gl);
      const co = Math.cos(yaw), si = Math.sin(yaw), q = (u, w) => [x + co * u - si * w, z + si * u + co * w], k = [q(-1.2, -3.35), q(1.2, -3.35), q(1.2, 3.4), q(-1.2, 3.4)]; for (let i = 0; i < 4; i++) c.addSegment(...k[i], ...k[(i + 1) % 4], 'wall', y + 3.4); }
    const board = (x, z, nx, nz, y, w, h) => { const s = out('sign'), rx = nz * w / 2, rz = -nx * w / 2; s.quad([x - rx, y - h / 2, z - rz], [x + rx, y - h / 2, z + rz], [x + rx, y + h / 2, z + rz], [x - rx, y + h / 2, z - rz], [nx, 0, nz], [[0, 0], [1, 0], [1, 1], [0, 1]], 0, [1, 1, 1]); };
    if (inC(2212, -4886.9)) { board(2215.55, -4880.95, .489, -.872, Y(2215, -4881) + 2.15, 2.5, .73); // on the office wall, and one on posts beside the gate facing the lane
      const x = 2212.2, z = -4886.6, y = Y(x, z), n = [-.5, -.866]; X.smash('paint', [x + .8, z - .45], [x - .8, z + .45], 1.9, 'panel', '#f4f3ec', s => { for (const e of [-.85, .85]) s.beam([x - n[1] * e, y - .3, z + n[0] * e], [x - n[1] * e, y + 1.75, z + n[0] * e], [.05, 0, 0], [0, 0, .05], lin('#6b5a42')); s.beam([x - n[1] * -1, y + 1.35, z + n[0] * -1], [x - n[1], y + 1.35, z + n[0]], [n[0] * .02, 0, n[1] * .02], [0, .31, 0], lin('#f4f3ec')); }); board(x + n[0] * .035, z + n[1] * .035, ...n, y + 1.35, 1.95, .58); }
    const bale = (x, z, yaw, lift = 0) => { if (!inC(x, z)) return; const y = Y(x, z) + lift, a = [x, z], b = [x + Math.sin(yaw) * 1.2, z - Math.cos(yaw) * 1.2]; const draw = s => { const n = 8; for (let i = 0; i < n / 2; i++) { const t = i / n * 2 * Math.PI; s.beam([a[0], y + .62, a[1]], [b[0], y + .62, b[1]], [Math.cos(yaw) * Math.cos(t) * .6, Math.sin(t) * .6, Math.sin(yaw) * Math.cos(t) * .6], [-Math.cos(yaw) * Math.sin(t) * .25, Math.cos(t) * .25, -Math.sin(yaw) * Math.sin(t) * .25], lin(i % 2 ? '#b89c58' : '#a98d4c')); } }; lift ? draw(P) : X.smash('paint', a, b, 1.2, 'hedge', '#b89c58', draw); };
    for (let i = 0; i < 5; i++) bale(2193 + i * 1.75, -4847.2 - i * -1, 2.65); for (let i = 0; i < 4; i++) bale(2193.9 + i * 1.75, -4846.6 + i, 2.65, 1.12);
    const trough = (x, z, yaw) => { if (inC(x, z)) { const y = Y(x, z), g = lin('#8d9396'), k = Math.cos(yaw), q = Math.sin(yaw); X.smash('paint', [x - k, z - q], [x + k, z + q], .6, 'metal', '#8d9396', s => { box(s, x, y, z, yaw, 0, .3, 0, .9, .26, .28, g); box(s, x, y, z, yaw, 0, .565, 0, .82, .01, .22, lin('#2f4348')); }); } }; trough(2139, -4835, .9); trough(2170, -4868, 1); trough(2256, -4790, .4); trough(2247, -4930, 0);
    if (inC(2222, -4865)) for (const [x, z, u] of [[2221.5, -4866.2, .5], [2214, -4870.4, .5]]) { const y = Y(x, z); X.smash('paint', [x - .5, z], [x + .5, z], .6, 'panel', '#7d6748', s => { box(s, x, y, z, u, 0, .2, .3, .45, .2, .3, lin('#8a8478')); box(s, x, y, z, u, 0, .4, -.2, .45, .4, .25, lin('#8a8478')); }); } // mounting blocks
  }
}

/** Box centred at (u,v,w) in the space of something at x,y,z turned by yaw (nose towards -w). */
function box(s, x, y, z, yaw, u, v, w, hx, hy, hz, col, uv) { const c = Math.cos(yaw), n = Math.sin(yaw), q = (a, b) => [x + c * a - n * b, y + v, z + n * a + c * b]; s.beam(q(u, w - hz), q(u, w + hz), [c * hx, 0, n * hx], [0, hy, 0], col, uv); }

function fence(X, style, a, b, last) {
  const { Y } = X, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dx = (b[0] - a[0]) / l, dz = (b[1] - a[1]) / l, nx = -dz, nz = dx, ya = Y(...a), yb = Y(...b), r = rnd(a[0] * 10, a[1] * 10), k = .85 + r * .3;
  if (style === 'board') return X.smash('ribs', a, b, 1.8, 'panel', '#7a6a54', s => { const C = lin('#8d7a60', k * RIBS); s.quad([a[0], ya - .1, a[1]], [b[0], yb - .1, b[1]], [b[0], yb + 1.8, b[1]], [a[0], ya + 1.8, a[1]], [nx, 0, nz], [[0, 0], [l / .9, 0], [l / .9, .6], [0, .6]], 0, C); s.beam([a[0], ya - .1, a[1]], [a[0], ya + 1.85, a[1]], [dx * .05, 0, dz * .05], [nx * .05, 0, nz * .05], lin('#6d5c46')); });
  const hex = { timber: '#8c7a5f', dark: '#4e443a', white: '#e5e3da', pen: '#8f969a' }[style], C = lin(hex, k), hs = style === 'pen' ? [.45, .85, 1.25, 1.6] : style === 'dark' ? [.5, .85, 1.2] : style === 'white' ? [.55, 1.05] : [.42, .78, 1.12], H = hs.at(-1) + .08;
  X.smash('paint', a, b, H, 'rail', hex, s => { const post = (p, y) => s.beam([p[0], y - .3, p[1]], [p[0], y + H, p[1]], [dx * .055, 0, dz * .055], [nx * .055, 0, nz * .055], C); post(a, ya); if (last) post(b, yb); for (const h of hs) s.beam([a[0] + nx * .06, ya + h, a[1] + nz * .06], [b[0] + nx * .06, yb + h, b[1] + nz * .06], [nx * .02, 0, nz * .02], [0, style === 'pen' ? .025 : .055, 0], C, 1, 0, false); if (style === 'dark') s.beam([a[0] + nx * .06, ya + .13, a[1] + nz * .06], [b[0] + nx * .06, yb + .13, b[1] + nz * .06], [nx * .02, 0, nz * .02], [0, .13, 0], C, 1, 0, false); });
}

/** Galvanised seven-bar gate; `open` turns the leaf about its hinge post. */
function gate(X, ax, az, bx, bz, open) {
  const { Y, out } = X, l = Math.hypot(bx - ax, bz - az), an = Math.atan2(bz - az, bx - ax) + open, dx = Math.cos(an), dz = Math.sin(an), P = out('paint'), wood = lin('#6f5d45'), G = lin('#a3abae'), e = [ax + dx * (l - .25), az + dz * (l - .25)];
  for (const [x, z] of [[ax, az], [bx, bz]]) P.beam([x, Y(x, z) - .3, z], [x, Y(x, z) + 1.45, z], [.09, 0, 0], [0, 0, .09], wood);
  const h0 = [ax + dx * .2, az + dz * .2], y0 = Y(...h0) + .12, y1 = Y(...e) + .12; X.smash('paint', h0, e, 1.25, 'metal', '#a3abae', s => { const n = [-dz * .018, 0, dx * .018], L = (u, v, h, g, t = .022) => s.beam([lerp(h0[0], e[0], u), lerp(y0, y1, u) + h, lerp(h0[1], e[1], u)], [lerp(h0[0], e[0], v), lerp(y0, y1, v) + g, lerp(h0[1], e[1], v)], n, [0, t, 0], G, 1, 0, false); for (let i = 0; i < 7; i++) L(0, 1, .06 + i * .175, .06 + i * .175); for (const u of [0, .5, .99]) L(u, u + .01, .58, .58, .56); L(0, .5, .1, 1.05); L(.5, 1, 1.05, .1); });
}

function jump(X, x, z, yaw, [a, b]) { const c = Math.cos(yaw), n = Math.sin(yaw), y = X.Y(x, z) + .04, A = [x - c * 1.9, z - n * 1.9], B = [x + c * 1.9, z + n * 1.9], h = .55 + rnd(x, z) * .4; X.smash('paint', A, B, 1.2, 'rail', a, s => { for (const [p, e] of [[A, -1], [B, 1]]) { for (const o of [0, .5]) s.beam([p[0] + c * o * e, y, p[1] + n * o * e], [p[0] + c * o * e, y + 1.25 - o * .8, p[1] + n * o * e], [c * .04, 0, n * .04], [-n * .04, 0, c * .04], lin(b)); for (const v of [.2, .5, .8]) s.beam([p[0], y + v, p[1]], [p[0] + c * .5 * e, y + v * .8, p[1] + n * .5 * e], [-n * .02, 0, c * .02], [0, .04, 0], lin(a)); }
  for (const v of [h, h * .55, .12]) for (let i = 0; i < 7; i++) s.beam([lerp(A[0], B[0], i / 7), y + v, lerp(A[1], B[1], i / 7)], [lerp(A[0], B[0], (i + 1) / 7), y + v, lerp(A[1], B[1], (i + 1) / 7)], [-n * .05, 0, c * .05], [0, .05, 0], lin(i % 2 ? b : a), 1, 0, false); }); }

function light(X, x, z, dx, dz) { const y = X.Y(x, z), l = Math.hypot(dx, dz), u = [dx / l, dz / l]; X.smash('paint', [x, z], [x + .3, z], 6, 'metal', '#8f969a', s => { const G = lin('#868d91'); s.beam([x, y - .3, z], [x, y + 8, z], [.055, 0, 0], [0, 0, .055], G); s.beam([x - u[1] * .5, y + 7.9, z + u[0] * .5], [x + u[1] * .5, y + 7.9, z - u[0] * .5], [u[0] * .03, 0, u[1] * .03], [0, .03, 0], G); for (const e of [-.4, .4]) s.beam([x - u[1] * e, y + 8, z + u[0] * e], [x - u[1] * e + u[0] * .3, y + 7.88, z + u[0] * e + u[1] * .3], [-u[1] * .2, 0, u[0] * .2], [0, .14, 0], lin('#e9ebe4')); }, 'prop'); }

// ---- buildings: p = corners, eaves on sides 0-1 and 2-3, gables on 1-2 and 3-0; n = roof spans across; hole [side, from, to, height] is open to drive through
const SHEDS = [
  { p: [[2229.4, -4872.9], [2209.8, -4883.9], [2206.6, -4878.4], [2226.3, -4867.3]], eave: 2.35, ridge: 3.7, low: 9, wall: '#ffffff', roof: '#8d8b84', fit: office },
  { p: [[2199.7, -4865.9], [2188.7, -4845.9], [2207, -4836.1], [2217.8, -4855.8]], eave: 4.6, ridge: 5.9, n: 2, low: 1.6, wall: '#8d938f', roof: '#7e8483', hole: [[3, 1.2, 7.4, 3.9], [3, 12.6, 18.2, 3.9]] },
  { p: [[2242.3, -4865.8], [2212.8, -4836.9], [2216.3, -4833.4], [2245.8, -4862.4]], eave: 2.6, ridge: 3.5, low: 1.2, wall: '#6d5238', roof: '#82807a', fit: stables },
  { p: [[2215.9, -4833.8], [2222.8, -4826.3], [2232.1, -4835.2], [2225.6, -4842]], eave: 2.6, ridge: 3.9, low: 1.2, wall: '#6d5238', roof: '#82807a' },
  { p: [[2353.3, -4859.7], [2328.1, -4839.8], [2318.7, -4851.8], [2343.9, -4871.7]], eave: 4.8, ridge: 6.6, low: 1.5, wall: '#5f6f62', roof: '#8b8f8d', hole: [[2, 3, 9.5, 4.1], [2, 13, 19.5, 4.1], [2, 23, 29.5, 4.1]] },
  { p: [[2122, -4880.8], [2129.1, -4888.9], [2131.8, -4886.5], [2124.8, -4878.4]], eave: 2.2, ridge: 2.8, low: 0, wall: '#6b533a', roof: '#6f716c', hole: [[2, .6, 4.9, 2.1], [2, 5.8, 10.1, 2.1]] },
  { p: [[2258.2, -4923], [2261.8, -4927.4], [2264, -4925.4], [2260.4, -4921]], eave: 2.1, ridge: 2.6, low: 0, wall: '#6b533a', roof: '#6f716c', hole: [[0, .7, 5, 2]] }];

function shed(X, o) {
  const { c, out, Y } = X, p = o.p, ys = p.map(q => Y(...q)), y0 = Math.min(...ys) - .4, top = Math.max(...ys), ye = top + o.eave, yr = top + o.ridge, n = o.n || 1, wc = lin(o.wall, RIBS), rc = lin(o.roof, RIBS), ar = p.reduce((s, q, i) => { const r = p[(i + 1) % 4]; return s + q[0] * r[1] - r[0] * q[1]; }, 0), low = Math.min(o.low, o.eave), F = X.sides = [];
  for (let i = 0; i < 4; i++) { const a = p[i], b = p[(i + 1) % 4], l = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / l, dz = (b[1] - a[1]) / l, sg = ar > 0 ? 1 : -1, nx = dz * sg, nz = -dx * sg, at = (t, y, k = 0) => [a[0] + dx * t + nx * k, y, a[1] + dz * t + nz * k], holes = (o.hole || []).filter(h => h[0] === i).sort((u, v) => u[1] - v[1]); F.push({ at, l, n: [nx, 0, nz], dx, dz });
    const rect = (t0, t1, v0, v1) => { if (t1 - t0 < .02 || v1 - v0 < .02) return; const split = top + low, put = (m, col, lo, hi, U, V) => hi > lo && out(m).quad(at(t0, lo), at(t1, lo), at(t1, hi), at(t0, hi), [nx, 0, nz], [[t0 / U, lo / V], [t1 / U, lo / V], [t1 / U, hi / V], [t0 / U, hi / V]], 0, col); put('block', [1, 1, 1], v0, Math.min(v1, split), 1.8, 1.8); put('ribs', wc, Math.max(v0, split), v1, .9, 3); };
    let t = 0; const solid = (u, v) => { if (v - u > .05) { const A = at(u, 0), B = at(v, 0); c.addSegment(A[0], A[2], B[0], B[2], 'wall', ye); } }; for (const h of holes) { rect(t, h[1], y0, ye); solid(t, h[1]); rect(h[1], h[2], top + h[3], ye); t = h[2]; } rect(t, l, y0, ye); solid(t, l);
    if (i & 1) for (let k = 0; k < n; k++) { const s = out(low >= o.eave ? 'block' : 'ribs'), u0 = l * k / n, u1 = l * (k + 1) / n, um = (u0 + u1) / 2, A = at(u0, ye), B = at(u1, ye), C = at(um, yr); s.quad(A, B, C, C, [nx, 0, nz], [[u0 / .9, 0], [u1 / .9, 0], [um / .9, .5], [um / .9, .5]], 0, low >= o.eave ? [1, 1, 1] : wc); } }
  const s = out('ribs'), g = F[1], h = F[0], L = h.l, W = g.l, run = W / n / 2, sl = Math.hypot(run, yr - ye), P = (u, v, y) => [p[0][0] + h.dx * u - g.dx * -v, y, p[0][1] + h.dz * u - g.dz * -v], ov = .3, drop = ov * (yr - ye) / run;
  for (let k = 0; k < n; k++) for (const e of [0, 1]) { const v0 = (2 * k + e * 2) * run + (e ? ov : -ov), vm = (2 * k + 1) * run, nn = [g.dx * (e ? 1 : -1) * (yr - ye) / sl, run / sl, g.dz * (e ? 1 : -1) * (yr - ye) / sl]; s.quad(P(-ov, v0, ye - drop + .06), P(L + ov, v0, ye - drop + .06), P(L + ov, vm, yr + .06), P(-ov, vm, yr + .06), nn, [[0, 0], [(L + 2 * ov) / .9, 0], [(L + 2 * ov) / .9, sl / 3], [0, sl / 3]], 0, rc); }
  if (!X.far) { const P1 = out('paint'); for (const e of [0, 2]) { const f = F[e]; if (n === 1 || e === 0 || e === 2) P1.beam(f.at(-ov, ye - drop - .02, ov + .06), f.at(f.l + ov, ye - drop - .02, ov + .06), [f.n[0] * .06, 0, f.n[2] * .06], [0, .05, 0], lin('#3a3d3c')); } o.fit?.(X, F, top, o); }
}
/** Flat panel on a wall: t, y centre, w, h in metres. */
const flat = (X, f, t, y, w, h, col, k = .03) => X.out('paint').beam(f.at(t - w / 2, y, k / 2), f.at(t + w / 2, y, k / 2), [f.n[0] * k / 2, 0, f.n[2] * k / 2], [0, h / 2, 0], lin(col));
function office(X, F, top) { // the front faces the lane: white half-glazed door on a timber deck, white windows
  const f = F[0], s = X.out('paint'), door = 12.2, wood = lin('#8a7354'); for (const t of [2.2, 5.6, 9, 18.6]) { flat(X, f, t, top + 1.45, 1.35, 1, '#eceae2'); flat(X, f, t - .32, top + 1.45, .56, .84, '#26323a', .05); flat(X, f, t + .32, top + 1.45, .56, .84, '#26323a', .05); flat(X, f, t, top + .9, 1.5, .08, '#b9b2a2', .1); }
  flat(X, f, door, top + 1.25, 1.02, 2.1, '#eceae2'); flat(X, f, door, top + 1.7, .74, .9, '#2a363d', .05); flat(X, f, door + 1.5, top + 1.5, .5, .7, '#1f6b3c'); const D = (t0, t1, y, k0, k1, h, col) => { const m = (k0 + k1) / 2; s.beam(f.at(t0, y, m), f.at(t1, y, m), [f.n[0] * (k1 - k0) / 2, 0, f.n[2] * (k1 - k0) / 2], [0, h / 2, 0], col); };
  for (let i = 0; i < 9; i++) D(door - 2.2, door + 2.6, top + .2, .05 + i * .18, .21 + i * .18, .06, lin('#8a7354', .9 + rnd(i, 5) * .2)); for (const i of [0, 1]) D(door - 2.7 - i * .3, door - 2.4 - i * .3, top + .1 - i * .08, .1, 1.5, .06, wood); // deck and steps
  const A = f.at(door - 2.2, 0, 1.66), B = f.at(door + 2.6, 0, 1.66); X.smash('paint', [A[0], A[2]], [B[0], B[2]], 1.2, 'rail', '#8a7354', () => { for (const t of [-2.2, -.6, 1, 2.6]) s.beam(f.at(door + t, top, 1.62), f.at(door + t, top + 1.15, 1.62), [f.dx * .04, 0, f.dz * .04], [f.n[0] * .04, 0, f.n[2] * .04], wood); for (const y of [.6, 1.1]) D(door - 2.2, door + 2.6, top + y, 1.6, 1.65, .08, wood); });
  flat(X, F[2], 5, top + 1.05, 1, 2.1, '#5d4a34', .06); for (const t of [9, 13, 17]) flat(X, F[2], t, top + 1.5, 1, .8, '#26323a', .05); const q = f.at(door + 3.2, 0, .9); s.beam([q[0], top - .1, q[2]], [q[0], top + .45, q[2]], [.2, 0, 0], [0, 0, .2], lin('#8a5a40')); // terracotta pot
}
function stables(X, F, top) { // half doors along the yard side, some tops open on the dark box behind
  const f = F[0]; for (let t = 2.4, i = 0; t < f.l - 1.5; t += 3.6, i++) { flat(X, f, t, top + 1.1, 1.34, 2.24, '#d8d4c8', .03); flat(X, f, t, top + 1.7, 1.18, .96, '#15130f', .05); flat(X, f, t, top + .62, 1.18, 1.18, '#3d5a45', .07); flat(X, f, t, top + .62, 1.18, .07, '#2c4333', .09); if (i % 3) { const P = X.out('paint'); P.beam(f.at(t + .64, top + 1.7, .08), f.at(t + 1.78, top + 1.7, .08), [f.n[0] * .02, 0, f.n[2] * .02], [0, .46, 0], lin('#3d5a45')); } else flat(X, f, t, top + 1.7, 1.18, .96, '#3d5a45', .08); }
}
