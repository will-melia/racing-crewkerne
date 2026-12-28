// Streams scenery around the camera. Every kind of scenery is a "provider"; see CONTRACT.md.
import * as THREE from 'three';
import { CHUNK, key } from './world.js';

class Chunk {
  constructor(cx, cz, lod) { Object.assign(this, { cx, cz, lod, x0: cx * CHUNK, z0: cz * CHUNK, x1: (cx + 1) * CHUNK, z1: (cz + 1) * CHUNK, size: CHUNK, key: key(cx, cz) }); this.group = new THREE.Group(); this.group.matrixAutoUpdate = false; this.cells = new Map(); }
  _put(o, x0, z0, x1, z1) { for (let j = Math.floor(z0 / 16); j <= Math.floor(z1 / 16); j++) for (let i = Math.floor(x0 / 16); i <= Math.floor(x1 / 16); i++) { const k = i * 4096 + j; (this.cells.get(k) || this.cells.set(k, []).get(k)).push(o); } }
  /** Solid line (wall of a house, hedge...). kind: 'wall' | 'hedge' | 'fence' (smashes, see breakables.js) | 'car' (knocked loose). top = world y of its top edge. ref: {hit(vx,vz)} */
  addSegment(ax, az, bx, bz, kind = 'wall', top = 1e9, ref = null) { if (this.lod || (this.who === 'buildings' && this._inRoad(ax, az, bx, bz))) return; this._put({ t: 0, who: this.who, ax, az, bx, bz, kind, top, ref, dead: false }, Math.min(ax, bx) - 2, Math.min(az, bz) - 2, Math.max(ax, bx) + 2, Math.max(az, bz) + 2); }
  /** Archways: a road that runs through a building stays drivable. */
  _inRoad(ax, az, bx, bz) { for (const t of [.1, .3, .5, .7, .9]) for (const r of this.world.roadsNear(ax + (bx - ax) * t, az + (bz - az) * t)) if (r.d < r.e.hw - .4) return true; return false; }
  /** Solid post (tree trunk, lamp...). ref: {hit(vx,vz)} is called once when a 'prop' is knocked over. */
  addCircle(x, z, r, kind = 'wall', top = 1e9, ref = null) { if (this.lod) return; this._put({ t: 1, who: this.who, x, z, r, kind, top, ref, dead: false }, x - r - 2, z - r - 2, x + r + 2, z + r + 2); }
}

export class Chunks {
  constructor(scene, world, providers, { near = 330, far = 900 } = {}) { Object.assign(this, { scene, world, providers, near, far }); this.live = new Map(); this.jobs = []; this.busy = 0; }
  _want(px, pz) {
    const R = Math.ceil(this.far / CHUNK) + 1, ccx = Math.floor(px / CHUNK), ccz = Math.floor(pz / CHUNK), out = [];
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const cx = ccx + i, cz = ccz + j, dx = Math.max(0, cx * CHUNK - px, px - (cx + 1) * CHUNK), dz = Math.max(0, cz * CHUNK - pz, pz - (cz + 1) * CHUNK), d = Math.hypot(dx, dz);
      if (d < this.far && Math.abs(cx * CHUNK) < 8300 && Math.abs(cz * CHUNK) < 8300) out.push({ cx, cz, d, k: key(cx, cz) }); }
    return out.sort((a, b) => a.d - b.d);
  }
  update(px, pz, budgetMs = 5) {
    const want = this._want(px, pz), ks = new Set(); this.jobs.length = 0;
    for (const w of want) { ks.add(w.k); const c = this.live.get(w.k), lod = w.d < this.near ? 0 : c && c.lod === 0 && w.d < this.near + 90 ? 0 : 1; if (!c || c.lod !== lod) this.jobs.push({ ...w, lod }); }
    for (const [k, c] of this.live) if (!ks.has(k)) { this._drop(c); this.live.delete(k); }
    this.pending = this.jobs.length; const t0 = performance.now();
    while (performance.now() - t0 < budgetMs) {
      if (!this.cur) { const j = this.jobs.shift(); if (!j) break; if (this.live.get(j.k)?.lod === j.lod) continue; this.cur = this._run(new Chunk(j.cx, j.cz, j.lod)); this.curKey = j.k; }
      if (this.cur.next().done) this.cur = undefined;
    }
    for (const p of this.providers) p.update?.(px, pz, this.live);
  }
  * _run(c) {
    c.world = this.world;
    for (const p of this.providers) { if (p.maxLod !== undefined && c.lod > p.maxLod) continue; c.who = p.name; const r = p.build(c, this.world); if (r && r.next) yield* r; yield; }
    const old = this.live.get(c.key); this.live.set(c.key, c); c.group.updateMatrixWorld(true); this.scene.add(c.group); if (old) this._drop(old);
  }
  _drop(c) { this.scene.remove(c.group); c.group.traverse(o => { if (o.isInstancedMesh) o.dispose(); if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); if (o.material?.userData?.perChunk) { o.material.map?.dispose(); o.material.dispose(); } }); for (const p of this.providers) p.drop?.(c); }
  /** Build everything around a point now (loading screen / teleport). Yields to the browser and reports 0..1. */
  async warm(px, pz, cb = () => {}) { let total = 0, last = performance.now(); for (;;) { this.update(px, pz, 30); total = Math.max(total, this.pending); cb(total ? 1 - this.pending / total : 1); if (!this.pending && !this.cur) return; if (performance.now() - last > 30) { await new Promise(r => setTimeout(r)); last = performance.now(); } } }
  /** Calls cb(collider) for solid things near a point (only in the detailed ring around the camera). */
  near16(x, z, cb) { const c = this.live.get(key(Math.floor(x / CHUNK), Math.floor(z / CHUNK))); const k = Math.floor(x / 16) * 4096 + Math.floor(z / 16); const l = c?.cells.get(k); if (l) for (const o of l) if (!o.dead) cb(o);
    // things registered by a neighbouring chunk that overlap this cell
    const fx = (x / CHUNK) % 1, fz = (z / CHUNK) % 1, e = 16 / CHUNK, u = fx < 0 ? fx + 1 : fx, v = fz < 0 ? fz + 1 : fz;
    if (u < e || u > 1 - e || v < e || v > 1 - e) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (i || j) { const q = this.live.get(key(Math.floor(x / CHUNK) + i, Math.floor(z / CHUNK) + j))?.cells.get(k); if (q) for (const o of q) if (!o.dead) cb(o); } }
}
