// Chase / far / bonnet / bumper / trackside cameras: springy, lags into slides, kept out of the ground, walls and hedges.
import { Vector3, Matrix4, Quaternion } from 'three';
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, sat = v => clamp(v, 0, 1), wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), ease = (k, dt) => 1 - Math.exp(-k * dt);
const UP = new Vector3(0, 1, 0), M = new Matrix4(), Q = new Quaternion(), E = new Vector3(), T = new Vector3();
const MODES = [ // d back, h up, look: metres ahead, lh: look height, fov, follow stiffness, slide: how far it swings to the direction of travel
  { name: 'chase', d: 5.8, h: 2.6, look: 8, lh: 1.05, fov: 62, k: 9, slide: .45 }, { name: 'far', d: 6.9, h: 3.2, look: 8.5, lh: 1, fov: 62, k: 8, slide: .5 },
  { name: 'bonnet', fixed: true, f: .5, h: 1.2, fov: 68, pitch: -.045 }, { name: 'bumper', fixed: true, f: 1.98, h: .6, fov: 72, pitch: -.005 }, { name: 'trackside', trackside: true }];

export class ChaseCam {
  constructor(camera, world, chunks) { Object.assign(this, { camera, world, chunks, i: 0, modes: MODES, t: 0, pos: new Vector3(), look: new Vector3(), yaw: 0, y: 0, room: 1, fov: 60, kick: 0, g: {}, tilt: 0, lead: 0, push: 0, spot: null, acc: 0, slope: 0 }); }
  get mode() { return MODES[this.i].name; }
  setMode(n) { const i = MODES.findIndex(m => m.name === n); if (i >= 0) { this.i = i; this._cut = true; } }
  next() { this.i = (this.i + 1) % MODES.length; this._cut = true; return this.mode; }
  snap(v) { this._cut = true; this.update(0, v, {}); }

  update(dt, v, { lookBack = false } = {}) {
    const m = MODES[this.i], p = v.pos, cut = this._cut; this._cut = false; dt = Math.min(dt, .1); this.t += dt; if (cut) this.spot = null;
    const sp = Math.hypot(v.vel.x, v.vel.z), k = sat(sp / 60), nit = v.nitroOn ? 1 : 0; if (v.impactId !== this._imp) { if (this._imp !== undefined) this.kick = Math.max(this.kick, v.impact); this._imp = v.impactId; } this.kick = Math.max(this.kick * Math.exp(-6 * dt), v.landing * .4);
    this.lead = cut ? 0 : lerp(this.lead, v.speed < 0 ? 0 : clamp(clamp(v.yawRate, -1.8, 1.8) * lerp(.15, .09, k), -.26, .26), ease(5, dt)); this.push = cut ? 0 : lerp(this.push, nit, ease(3.5, dt)); // looks into the turn, but stays calm for small corrections
    if (m.trackside) return this._trackside(dt, v, cut);
    if (m.fixed) {
      const sy = Math.sin(v.yaw), cy = Math.cos(v.yaw); this.y = cut || Math.abs(this.y - p.y) > 1 ? p.y : this.y + v.vel.y * dt + (p.y - this.y - v.vel.y * dt) * ease(22, dt); const eye = m.name === 'bonnet' && v.T?.d.eye, F = eye ? eye[0] : m.f + (m.name === 'bumper' ? Math.max(0, (v.T?.len || 4.2) - 4.2) * .525 : 0), f = lookBack ? -(F + .6) : F, h = (eye ? eye[1] : m.h) + (lookBack ? .25 : 0), pt = v.pitch; // big cars bring their own bonnet view
      this.pos.set(p.x + sy * f, this.y + h + f * Math.sin(pt), p.z - cy * f); this.slope = cut ? pt : lerp(this.slope, pt, ease(14, dt)); const yw = lookBack ? v.yaw + Math.PI : v.yaw + v.slipAngle * .12 * sat(sp / 8) + this.lead * .5, pp = (lookBack ? -1 : 1) * this.slope + m.pitch; this.tilt = lerp(this.tilt, v.roll * .7 * (lookBack ? -1 : 1), cut ? 1 : ease(12, dt));
      this.look.set(this.pos.x + Math.sin(yw) * Math.cos(pp) * 10, this.pos.y + Math.sin(pp) * 10, this.pos.z - Math.cos(yw) * Math.cos(pp) * 10); return this._place(dt, v, m.fov + 13 * k * k + nit * 8, .6, cut, -this.tilt);
    }
    // direction the car travels, blended with where it points: the tail hangs out on screen while sliding
    const want = v.yaw + clamp(v.slipAngle, -1, 1) * m.slide * sat((sp - 3) / 6); if (cut) this.yaw = want; this.yaw += v.yawRate * .7 * dt; const dy = wrap(want - this.yaw); this.yaw += dy * ease(m.k * (Math.abs(dy) > 1 ? 1.4 : 1), dt); // turns with the car, then settles: no lag at a junction
    const jump = Math.abs(this.y - p.y) > 3; const climb = this.slope * v.speed * dt; this.y = cut || jump ? p.y : this.y + climb + (p.y - this.y - climb) * ease(5, dt); const gp = Math.tan(clamp(v.airborne ? 0 : v.groundPitch, -.4, .4)); this.slope = cut ? gp : lerp(this.slope, gp, ease(5, dt)); this.acc = cut ? 0 : lerp(this.acc, clamp(v.ax, -11, 9), ease(3.5, dt));
    const yw = this.yaw + (lookBack ? Math.PI : 0), sl = this.slope * (lookBack ? -1 : 1), sx = Math.sin(yw), cz = -Math.cos(yw), D = m.d + Math.max(0, (v.T?.len || 4.2) - 4.2) * .85 + .3 * k + this.acc * .04 + this.push * .7, H = m.h - .12 * k;
    const ox = p.x, oz = p.z, oy = this.y + 1.05, clear = this._clear(ox, oz, oy, ox - sx * D, oz - cz * D, this.y + H - sl * D * .75); this.room = cut ? clear : clear < this.room ? lerp(this.room, clear, ease(18, dt)) : lerp(this.room, clear, ease(2.5, dt)); const d = Math.max(D * this.room, 1.6), up = (1 - this.room) * 1.1;
    this.pos.set(ox - sx * d, this.y + H + up - sl * d * .75, oz - cz * d); const yl = yw + (lookBack ? 0 : this.lead); this.look.set(ox + Math.sin(yl) * m.look, this.y + m.lh + sl * m.look * .8 - up * .4, oz - Math.cos(yl) * m.look);
    this.tilt = cut ? 0 : lerp(this.tilt, clamp(v.ay * .0022 + v.slipAngle * .02, -.035, .035), ease(4, dt)); this._place(dt, v, m.fov + 13 * k ** 1.5 + nit * 12, 1, cut, -this.tilt);
  }

  _place(dt, v, fov, shake, cut, roll = 0) {
    const c = this.camera, t = this.t, sp = Math.hypot(v.vel.x, v.vel.z), rough = v.airborne ? 0 : { asphalt: .12, pavement: .3, paving: .5 }[v.surf] ?? 1, a = shake * (.0022 * sat(sp / 55) ** 2 + .0034 * rough * sat(sp / 22) + (v.nitroOn ? .002 : 0) + this.kick * .035), n = (f, o) => Math.sin(t * f + o) * .6 + Math.sin(t * f * 1.83 + o * 2.3) * .4;
    const g = this.world.ground(this.pos.x, this.pos.z, this.pos.y, this.g).y + .42; if (this.pos.y < g) this.pos.y = g; c.position.copy(this.pos); M.lookAt(this.pos, this.look, UP); c.quaternion.setFromRotationMatrix(M);
    c.quaternion.multiply(Q.setFromAxisAngle(E.set(1, 0, 0), a * n(47, 0))).multiply(Q.setFromAxisAngle(E.set(0, 1, 0), a * .7 * n(39, 2))).multiply(Q.setFromAxisAngle(E.set(0, 0, 1), roll + a * n(31, 4)));
    this.fov = cut ? fov : lerp(this.fov, fov, ease(3.2, dt)); if (Math.abs(c.fov - this.fov) > .01) { c.fov = this.fov; c.updateProjectionMatrix(); } c.updateMatrixWorld();
  }

  /** How much (0..1) of the line car -> camera is free of walls and hedges. */
  _clear(ax, az, ay, bx, bz, by) {
    if (!this.chunks) return 1; const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1, seen = this._seen ||= new Set(); seen.clear(); let best = 1;
    const test = o => { if (seen.has(o) || o.kind === 'prop' || o.kind === 'car') return; seen.add(o); let t; const rx = dx / L, rz = dz / L;
      if (o.t) { if (o.r < .2) return; const u = clamp((o.x - ax) * rx + (o.z - az) * rz, 0, L), q = Math.hypot(ax + rx * u - o.x, az + rz * u - o.z), R = o.r + .25; if (q > R || u < .5) return; t = u - Math.sqrt(R * R - q * q); }
      else { const ex = o.bx - o.ax, ez = o.bz - o.az, len = Math.hypot(ex, ez) || 1; const pad = o.kind === 'hedge' ? .75 : .35; // slab test: line against a wall of thickness 2 pad
        const nx = -ez / len, nz = ex / len, sa = (ax - o.ax) * nx + (az - o.az) * nz, sb = (bx - o.ax) * nx + (bz - o.az) * nz; if (Math.abs(sa) <= pad ? Math.abs(sb) <= Math.abs(sa) : sa * sb > 0 && Math.abs(sb) >= pad) return; const s = Math.sign(sa) || 1; if (s * (sa - sb) <= 1e-4) return;
        const f = Math.max(0, (Math.abs(sa) - pad) / (s * (sa - sb))), hx = ax + dx * f - o.ax, hz = az + dz * f - o.az, w = (hx * ex + hz * ez) / len; if (w < -pad || w > len + pad) return; t = f * L; }
      const f = clamp(t / L, 0, 1); if (f < best && (o.top ?? 1e9) > lerp(ay, by, f) - .1) best = f; };
    for (let s = 0; s <= L + 1.5; s += 1.5) this.chunks.near16(ax + dx / L * s, az + dz / L * s, test); return best;
  }

  // ---- filmed from the verge: pick a spot ahead, pan and zoom, cut when the car has gone ----
  _trackside(dt, v, cut) {
    const p = v.pos, s = this.spot; let d = s ? Math.hypot(s.x - p.x, s.z - p.z) : 1e9; if (s) { s.age += dt; const away = (p.x - s.x) * v.vel.x + (p.z - s.z) * v.vel.z > 0; if (away && d > 38 || d > 110 || s.age > 9 && d > 25 || s.age > .6 && d > 6 && this._clear(p.x, p.z, p.y + 1, s.x, s.z, s.y) < .97 && (s.blind = (s.blind || 0) + dt) > .5) this.spot = null; }
    if (!this.spot) { this._pick(v); cut = true; } const q = this.spot; d = Math.hypot(q.x - p.x, q.z - p.z); this.pos.set(q.x, q.y, q.z); T.set(p.x + v.vel.x * .06, p.y + .75, p.z + v.vel.z * .06); if (cut) this.look.copy(T); else this.look.lerp(T, ease(11, dt));
    this._place(dt, v, clamp(2 * Math.atan(3.6 / Math.max(d, 3)) * 57.3, 12, 62), .25, cut);
  }
  _pick(v) {
    const p = v.pos, sp = Math.hypot(v.vel.x, v.vel.z), h = sp > 2 ? Math.atan2(v.vel.x, -v.vel.z) : v.yaw, w = this.world, g = {}; let best = null, bs = -1e9; this._n = (this._n || 0) + 1;
    for (let i = 0; i < 14; i++) { const a = 14 + (i % 7) * 5 + sp * .7, side = (i + this._n) % 2 ? 1 : -1; let x = p.x + Math.sin(h) * a, z = p.z - Math.cos(h) * a, off = 5, nx = Math.cos(h) * side, nz = Math.sin(h) * side; const r = (w.roadsNear?.(x, z) || []).reduce((b, q) => !b || q.d < b.d ? q : b, null);
      if (r) { const e = r.e, j = r.i, dx = e.x[j + 1] - e.x[j], dz = e.z[j + 1] - e.z[j], l = Math.hypot(dx, dz) || 1, sg = dx * Math.sin(h) - dz * Math.cos(h) > 0 ? 1 : -1; x = e.x[j] + dx * r.t; z = e.z[j] + dz * r.t; nx = -dz / l * side * sg; nz = dx / l * side * sg; off = e.hw + .9; } x += nx * off; z += nz * off;
      const y = w.ground(x, z, p.y + 1, g).y + .75 + ((this._n * 7 + i * 3) % 5) * .35, see = this._clear(p.x, p.z, p.y + 1, x, z, y), sc = see * 10 - Math.abs(a - 24 - sp * .6) * .05 - Math.max(0, p.y - 3 - y) - (g.road ? 3 : 0); if (sc > bs) { bs = sc; best = { x, y, z, age: 0 }; } }
    this.spot = best;
  }
}
