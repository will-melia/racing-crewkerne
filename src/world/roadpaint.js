// Words, arrows, yellow boxes and hatching painted on the road. Town spots come from street pictures; "SLOW" and speed roundels go where a road drops to a lower limit.
import * as THREE from 'three';
import { CHUNK, key, rnd } from './world.js';

const W = '#eceae0', Y = '#dba51c', A = 1024, S = 256; // atlas: 4 x 4 cells of 256 px
const CELLS = {}; let next = 0;
function atlas() {
  const cv = document.createElement('canvas'); cv.width = cv.height = A; const g = cv.getContext('2d');
  const cell = (name, f) => { const i = next++, x = i % 4 * S, y = (i >> 2) * S; CELLS[name] = [x / A, y / A]; g.save(); g.beginPath(); g.rect(x + 2, y + 2, S - 4, S - 4); g.clip(); g.translate(x, y); f(); g.restore(); };
  const word = t => cell(t, () => { g.fillStyle = W; g.font = '700 200px "Arial Narrow","Helvetica Neue",Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.save(); g.translate(S / 2, S / 2 + 8); g.scale(Math.min(1.1, 236 / g.measureText(t).width), 1.36); g.fillText(t, 0, 0); g.restore(); });
  const arrow = (name, turn) => cell(name, () => { g.strokeStyle = g.fillStyle = W; g.lineWidth = 26; g.beginPath(); if (!turn) { g.moveTo(128, 250); g.lineTo(128, 90); g.stroke(); g.beginPath(); g.moveTo(128, 8); g.lineTo(72, 104); g.lineTo(184, 104); } else { g.moveTo(128 - turn * 40, 250); g.lineTo(128 - turn * 40, 150); g.quadraticCurveTo(128 - turn * 40, 96, 128 + turn * 24, 96); g.stroke(); g.beginPath(); g.moveTo(128 + turn * 108, 96); g.lineTo(128 + turn * 16, 34); g.lineTo(128 + turn * 16, 158); } g.fill(); });
  for (const t of ['SLOW', 'NO', 'ENTRY', 'A30', 'KEEP', 'CLEAR']) word(t); arrow('up', 0); arrow('left', -1); arrow('right', 1);
  for (const n of ['20', '30', '40']) cell(n, () => { g.strokeStyle = W; g.lineWidth = 16; g.beginPath(); g.ellipse(128, 128, 110, 114, 0, 0, 7); g.stroke(); g.fillStyle = W; g.font = '700 132px Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, 128, 136); });
  cell('box', () => { g.strokeStyle = Y; g.lineWidth = 9; g.strokeRect(7, 7, S - 14, S - 14); g.lineWidth = 6; for (let k = -S; k < S; k += 51) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + S, S); g.moveTo(k + S, 0); g.lineTo(k, S); g.stroke(); } });
  cell('hatch', () => { g.strokeStyle = W; g.lineWidth = 8; g.setLineDash([40, 24]); g.strokeRect(8, 8, S - 16, S - 16); g.setLineDash([]); g.lineWidth = 16; for (let k = 20; k < 2 * S; k += 62) { g.beginPath(); g.moveTo(10, k); g.lineTo(k - 10, 10); g.stroke(); } });
  g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 5200; i++) { g.fillStyle = `rgba(0,0,0,${rnd(i, 1) * .6})`; g.fillRect(rnd(i, 2) * A, rnd(i, 3) * A, 1 + rnd(i, 4) * 5, 1 + rnd(i, 5) * 3); } // worn by traffic
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// what, x, z, heading of the driver who reads it (0 = north, 90 = east), width, length along the road
const TOWN = [
  ['NO', 33.5, -98.5, 262, 2.1, 1.7], ['ENTRY', 31, -98.9, 262, 2.6, 1.7], ['A30', 53.5, -99, 200, 1.9, 2.6], ['left', 80, -143, 340, 1.6, 4],
  ['box', 97, 95, 128, 6, 9], ['box', 50, -214, 0, 5.2, 7], ['hatch', 87, -145, 62, 2, 5], ['hatch', 116, -148.5, 95, 2, 6], ['up', 46.8, -28, 180, 1.2, 4], ['up', 43.2, 8, 0, 1.2, 4],
];

export class RoadPaint {
  constructor(world) {
    this.name = 'roadpaint'; this.maxLod = 0; this.by = new Map(); this.mat = new THREE.MeshLambertMaterial({ map: atlas(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
    const put = (what, x, z, h, w, l) => { const k = key(Math.floor(x / CHUNK), Math.floor(z / CHUNK)); (this.by.get(k) || this.by.set(k, []).get(k)).push({ what, x, z, h: h / 57.2958, w, l }); };
    for (const t of TOWN) put(...t);
    // where two stretches of the same road meet and the limit changes: a roundel for whoever enters the slower one, SLOW a little before it
    world.nodes.forEach((n, i) => { if (n.edges.length !== 2) return; const [p, q] = n.edges.map(id => world.edges[id]); if (p === q || !p.mph || !q.mph || p.mph === q.mph || p.surf !== 'asphalt' || q.surf !== 'asphalt') return; const [slow, fast] = p.mph < q.mph ? [p, q] : [q, p];
      const at = (e, s) => { const from = e.a === i, d = from ? s : e.len - s; let j = 0; while (j < e.n - 2 && e.s[j + 1] < d) j++; const t = (d - e.s[j]) / (e.s[j + 1] - e.s[j] || 1), dx = e.x[j + 1] - e.x[j], dz = e.z[j + 1] - e.z[j], L = Math.hypot(dx, dz) || 1, o = from ? 1 : -1; return { x: e.x[j] + dx * t, z: e.z[j] + dz * t, dx: dx / L * o, dz: dz / L * o, hw: e.hw }; };
      const lay = (what, e, s, into, w, l) => { if (e.len < s + 2 || e.hw < 2.2) return; const a = at(e, s), dx = a.dx * into, dz = a.dz * into, off = a.hw * .5; put(what, a.x + dz * off, a.z - dx * off, Math.atan2(dx, -dz) * 57.2958, w, l); };
      if (slow.mph <= 40 && CELLS[slow.mph]) lay(String(slow.mph), slow, 6, 1, 1.5, 3.6); lay('SLOW', fast, 32, -1, 1.9, 2.8); });
  }
  build(c, world) {
    const L = this.by.get(c.key); if (!L) return; const v = [], uv = [], ix = [], g = {}; let n = 0;
    for (const d of L) { const s = Math.sin(d.h), k = Math.cos(d.h), [u0, v0] = CELLS[d.what], N = 4, M = 2; // laid over the camber in small steps
      for (let j = 0; j <= N; j++) for (let i = 0; i <= M; i++) { const a = (i / M - .5) * d.w, b = (.5 - j / N) * d.l, x = d.x + k * a + s * b, z = d.z + s * a - k * b; v.push(x, world.ground(x, z, undefined, g).y + .025, z); uv.push(u0 + (i / M * .98 + .01) / 4, 1 - v0 - (j / N * .98 + .01) / 4); }
      for (let j = 0; j < N; j++) for (let i = 0; i < M; i++) { const o = n + j * (M + 1) + i; ix.push(o, o + M + 1, o + 1, o + 1, o + M + 1, o + M + 2); } n += (N + 1) * (M + 1); }
    const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); G.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); G.setIndex(ix); G.computeVertexNormals(); const m = new THREE.Mesh(G, this.mat); m.receiveShadow = true; c.group.add(m);
  }
}
