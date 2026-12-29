// Arcade handling in the manner of the big street-chase games. Steering asks for a bend in the road ahead: the nose turns at that rate at once and the course follows the nose.
// A slide is one signed angle (`phi`, how far the nose points inside the course). Only the handbrake opens it, it stays small, and when it is let go the tyres bite:
// the course swings to where the nose points, not the nose back to the course. The body rides on three springs (heave, pitch, roll) over a
// smoothed ground and only lets go of it over a real crest at speed. Auto gearbox, nitro, walls, fences, other cars. Fixed 120 Hz, drawn interpolated.
// Body frame: +lx forward, +ly right. yaw 0 = north (-z), clockwise. pitch > 0 nose up, roll > 0 right side down. steer > 0 right.
import { Vector3 } from 'three';

const G = 9.81, H = 1 / 120, DROOP = .13, HARD = .12, RMIN = 3.9, LAT = 1.95, RIDE = 16, TILT = 13; // RMIN: turning circle (m), LAT: cornering grip (g), RIDE/TILT: spring rates (1/s)
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, sat = v => v < 0 ? 0 : v > 1 ? 1 : v;
const sm = (a, b, v) => { v = sat((v - a) / (b - a)); return v * v * (3 - 2 * v); }, wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/** mu grip, roll rolling drag, drag speed drag (1/s), rough bumpiness, loose 0..1 throws dirt and slides more */
export const SURF = {
  asphalt: { mu: 1, roll: .012, drag: 0, rough: .05, loose: 0 }, paving: { mu: .96, roll: .014, drag: 0, rough: .25, loose: 0 }, pavement: { mu: .98, roll: .014, drag: 0, rough: .12, loose: 0 },
  gravel: { mu: .84, roll: .03, drag: .008, rough: .6, loose: .9 }, dirt: { mu: .82, roll: .032, drag: .008, rough: .55, loose: 1 }, grass: { mu: .76, roll: .06, drag: .03, rough: .7, loose: .45 },
  soil: { mu: .7, roll: .1, drag: .05, rough: 1, loose: .85 }, water: { mu: .5, roll: .16, drag: .35, rough: .5, loose: .2 },
};
const GEARS = [.21, .34, .49, .65, .82, 1.03], BACK = 11.2; // BACK: top speed in reverse, 25 mph
const torque = r => 1.32 * (r < .4 ? lerp(.72, 1, r / .4) : r < .72 ? 1 : lerp(1, .74, (r - .72) / .28)); // scaled so peak power = P
/** Tightest bend (1/m) the car can follow at speed v: its turning circle when slow, its grip when fast. */
export const bend = (T, v, mu = 1) => 1 / Math.hypot(RMIN, v * v / (LAT * mu * T.grip * G));

/** Friendly spec -> engineering numbers. Ratings (grip, accel, handling) are 0..100; grip may also be a multiplier (0.8..1.3), accel may be 0-60 seconds (< 15); power is bhp and weight kg, or ratings when <= 100. */
export function tune(spec = {}) {
  const d = { wheelbase: 2.55, track: 1.6, wheelR: .33, cgH: .5, ...(spec.dims || {}) }, num = (v, k) => Number.isFinite(v) ? v : k, wt = num(spec.weight, 1230), m = wt <= 100 ? 800 + wt * 11 : wt;
  const pw = num(spec.power, 300), hp = pw <= 100 ? 60 + pw * 3.3 : pw, gr = num(spec.grip, 75), ac = num(spec.accel, 75), hd = sat(num(spec.handling, 75) / 100);
  const accel = ac < 15 ? sat((7 - ac) / 3.8) : sat(ac / 100), grip = gr <= 3 ? gr : lerp(.94, 1.14, sat(gr / 100)), vmax = num(spec.topSpeed, 130) * .44704, split = { FWD: 1, RWD: 0 }[spec.drive] ?? .42;
  let P = hp * 745.7 * .9; const el = !!spec.electric; if (el) { P *= 2.7; const F = .86 * P / vmax; return { d, m, P, c2: (F - m * G * .012) / vmax ** 2, vmax, split, hd, grip, electric: true, launch: 17.5 * m, a: d.wheelbase / 2, t: d.track / 2, Iz: m * 1.6, len: d.length || d.wheelbase + 1.55, wid: d.width || d.track + .22 }; } // all its pull from standstill, no gears
  const F6 = P * torque(1 / 1.03) / (GEARS[5] * vmax), rollF = m * G * .012; let c2 = (.86 * F6 - rollF) / vmax ** 2, boostP = 1;
  if (c2 < .4) { boostP = (.4 * vmax ** 2 + rollF) / .86 / F6; c2 = .4; } P *= boostP;
  return { d, m, P, c2, vmax, split, hd, grip, launch: lerp(5, 9.6, accel) * m, a: d.wheelbase / 2, t: d.track / 2, Iz: m * 1.6, len: d.length || d.wheelbase + 1.55, wid: d.width || d.track + .22 };
}

/** new Vehicle(world, chunks, { ...CARS[i], dims: car.dims }) */
export class Vehicle {
  constructor(world, chunks, spec = {}) {
    Object.assign(this, { world, chunks, spec, T: tune(spec), pos: new Vector3(), vel: new Vector3(), yaw: 0, yawRate: 0, pitch: 0, roll: 0, groundPitch: 0, groundRoll: 0, speed: 0, kmh: 0, mph: 0, gear: 1, rpm: .12, rpmReal: 1000, steer: 0, steerAngle: 0, throttle: 0, brake: 0, handbrake: false, electric: !!spec.electric, endlessNitro: false, course: null,
      slipAngle: 0, drifting: false, driftScore: 0, driftTime: 0, driftMult: 1, driftTotal: 0, lastDrift: 0, nitro: 1, nitroOn: false, airborne: false, airTime: 0, impact: 0, impactId: 0, landing: 0, shift: 0, boost: 0, popId: 0, wheelspin: 0, surf: 'asphalt', offroad: false, stuck: 0, odo: 0, ax: 0, ay: 0, damage: 0 });
    /** last thing touched: kind wall|hedge|prop|fence|car, t seconds ago, speed along it, point and normal */
    this.contact = { kind: '', t: 9, x: 0, y: 0, z: 0, nx: 0, nz: 0, speed: 0, hit: 0 };
    const { a, t } = this.T; this.wheels = [[a, -t], [a, t], [-a, -t], [-a, t]].map(([lx, ly], i) => ({ i, lx, ly, x: 0, y: 0, z: 0, spin: 0, omega: 0, steer: 0, comp: 0, slip: 0, surf: 'asphalt', contact: true, g: 0, gv: 0 }));
    this.s = { x: 0, y: 0, z: 0, yaw: 0, p: 0, r: 0, vx: 0, vy: 0, vz: 0, w: 0, vp: 0, vr: 0 }; this.o = { ...this.s }; this.ok = { ...this.s }; this.acc = 0; this._g = {}; this._cc = []; this._trail = []; this._seed = 1; this.reset(0, 0, 0);
  }

  reset(x, z, yaw = 0, yHint) {
    const s = this.s, w = this.world; const y = w.ground(x, z, yHint, this._g).y; Object.assign(s, { x, y, z, yaw, p: 0, r: 0, vx: 0, vy: 0, vz: 0, w: 0, vp: 0, vr: 0 });
    const sy = Math.sin(yaw), cy = Math.cos(yaw); let f = 0, b = 0, l = 0, r = 0; for (const q of this.wheels) { q.g = w.ground(x + sy * q.lx + cy * q.ly, z - cy * q.lx + sy * q.ly, y + .5, this._g).y; q.gv = q.omega = q.slip = 0; if (q.lx > 0) f += q.g / 2; else b += q.g / 2; if (q.ly > 0) r += q.g / 2; else l += q.g / 2; }
    s.y = (f + b) / 2; s.p = (f - b) / (2 * this.T.a); s.r = (l - r) / (2 * this.T.t); this.o = { ...s }; this.ok = { ...s }; this.acc = 0;
    Object.assign(this, { gear: 1, shift: 0, boost: 0, rpm: .12, steer: 0, steerAngle: 0, impact: 0, landing: 0, airTime: 0, airborne: false, drifting: false, driftScore: 0, driftTime: 0, stuck: 0, throttle: 0, brake: 0, _di: 0, ax: 0, ay: 0, _phi: 0, _dphi: 0, _dr: 0, _dt: 9, _use: 0, _al: 0, _jam: 0, _loose: 0, _cool: 0, _gm: s.y, _gv: 0 }); this._trail.length = 0; this.contact.t = 9; this._out(1, 1e-3); return this;
  }
  repair() { this.damage = 0; }
  /** Puts the car on the nearest road, on the left, facing along it (keeps rough heading). */
  resetToRoad(x = this.s.x, z = this.s.z, yaw = this.s.yaw) {
    let b = null, bd = 1e9; for (const e of this.world.edges || []) { if (e.cls === 'service' && e.len < 40) continue; for (let i = 0; i < e.n - 1; i++) { const dx = e.x[i + 1] - e.x[i], dz = e.z[i + 1] - e.z[i], L = dx * dx + dz * dz || 1e-6, t = sat(((x - e.x[i]) * dx + (z - e.z[i]) * dz) / L), qx = e.x[i] + dx * t, qz = e.z[i] + dz * t, d = (x - qx) ** 2 + (z - qz) ** 2; if (d < bd) { bd = d; b = { x: qx, z: qz, y: e.y[i] + (e.y[i + 1] - e.y[i]) * t, h: Math.atan2(dx, -dz), hw: e.hw }; } } }
    if (!b) return this.reset(x, z, yaw); let h = b.h; if (Math.cos(h - yaw) < 0) h += Math.PI; const o = b.hw > 2.6 ? b.hw * .45 : 0; return this.reset(b.x - Math.cos(h) * o, b.z - Math.sin(h) * o, wrap(h), b.y + .5);
  }

  update(dt, input) {
    dt = clamp(+dt || 0, 0, .1); this.acc += dt; const I = input || {}; let n = 0;
    while (this.acc >= H - 1e-9 && n++ < 13) { this.acc -= H; Object.assign(this.o, this.s); this._step(H, I); const s = this.s;
      if (Number.isFinite(s.x + s.y + s.z + s.yaw + s.p + s.r + s.vx + s.vy + s.vz + s.w + s.vp + s.vr)) Object.assign(this.ok, s); else { const k = this.ok; for (const q of this.wheels) { q.gv = q.omega = 0; q.g = k.y; } Object.assign(s, k, { vx: 0, vy: 0, vz: 0, w: 0, vp: 0, vr: 0 }); Object.assign(this.o, s); this.boost = this.shift = this.steerAngle = this.ax = this.ay = this._phi = this._dphi = this._gv = 0; this._gm = k.y; } }
    this._out(sat(this.acc / H), dt);
  }

  _step(h, I) {
    const T = this.T, s = this.s, W = this.wheels, { a, t, m } = T, sy = Math.sin(s.yaw), cy = Math.cos(s.yaw), u = s.vx * sy - s.vz * cy, w = s.vx * cy + s.vz * sy, v = Math.hypot(u, w);
    // ---- pedals: brake doubles as reverse once (nearly) stopped, and swapping direction brakes and drives at once -----------------
    const thrI = sat(I.throttle || 0), brkI = sat(I.brake || 0), hb = !!I.handbrake, st = clamp(I.steer || 0, -1, 1), k = Math.abs(st); let thr = thrI, brk = brkI; this._rev = brkI > .3;
    if (this.gear < 0 && thrI > .05) this.gear = 1; else if (this.gear > 0 && brkI > .05 && thrI < .05 && u < 1.5 && v < 2.5) this.gear = -1;
    if (this.gear < 0) { thr = brkI; brk = u > .5 ? 1 : 0; } else if (thrI > .05 && u < -.3) brk = 1;
    this.throttle = thr; this.brake = brk; this.handbrake = hb; if (thr < .02 && brk < .02 && v < .7) brk = .6; // holds itself on hills
    // ---- the ground under each wheel, and what it is made of ------------------------------------------
    let gm = 0, nC = 0, mu = 0, loose = 0, rollF = 0, dragF = 0; for (const q of W) { const x = s.x + sy * q.lx + cy * q.ly, z = s.z - cy * q.lx + sy * q.ly, g = this.world.ground(x, z, s.y + .4, this._g), S = SURF[g.surf] || SURF.grass; q.surf = SURF[g.surf] ? g.surf : 'grass';
      let gy = g.y; if (S.rough > .2 && v > 1) gy += (Math.sin(x * 2.1 + z * 1.3) + Math.sin(z * 2.9 - x * .8)) * .007 * S.rough; // washboard
      const pr = q.g + q.gv * h, e = gy - pr; if (Math.abs(e) > .6) { q.g = gy; q.gv = 0; } else { q.g = pr + e * .4; q.gv += e * .07 / h; } // tracks slopes without lag, rounds off kerbs
      q.x = x; q.z = z; q.contact = q.g - (s.y + q.lx * s.p - q.ly * s.r) > -DROOP; if (q.contact) nC++; gm += q.g / 4; mu += S.mu / 4; loose += S.loose / 4; rollF += S.roll / 4; dragF += S.drag / 4; }
    const c = sat(nC / 2), sF = clamp((W[0].g + W[1].g - W[2].g - W[3].g) / (4 * a), -.9, .9), sR = clamp((W[1].g + W[3].g - W[0].g - W[2].g) / (4 * t), -.9, .9);
    // ---- slide. Starts: the handbrake. Holds, smaller: wheel well into it and throttle. Lets go: anything else.
    const yank = hb && k > .2; this._dt += h;
    if (u > 6 && c && yank && (!this._dr || st * this._dr < 0)) { this._dr = Math.sign(st); this._dt = 0; }
    const keep = this._dr && st * this._dr > .07 && u > 6 && c && (hb || thr > .5 && k > .6 && brk < .1), tail = T.split === 1 ? .8 : T.split === 0 ? 1.15 : 1, deep = keep ? this._dr * (hb ? lerp(.34, .44, loose) : lerp(.2, .27, loose)) * tail * (.4 + .6 * k) : 0;
    const phi = this._phi, bite = LAT * mu * T.grip * G, shut = Math.abs(deep) < Math.abs(phi), swing = shut ? Math.min(3, bite / Math.max(v, 1)) : 1.7, dphi = clamp((deep - phi) * (shut ? 12 : 7), -swing, swing); this._phi = phi + dphi * h; if (!keep && Math.abs(phi) < .05) this._dr = 0;
    // ---- steering: yaw rate for the bend asked for, plus whatever opens or closes the drift. In a drift the wheel tightens or widens the bend.
    const side = Math.sign(phi), inn = st * side, ask = lerp(st, side * (inn > 0 ? .3 + .7 * inn : .3 + .3 * inn), sat(Math.abs(phi) * 4)), path = ask * bend(T, v, mu) * (hb && u > 1 ? 1.35 : 1) * (u < 0 ? -v : v) + this._along(h, k, v, u, hb, c), dazed = 1 - .8 * sat(this.impact * 2 - .8);
    const kr = lerp(20, 11, sat(v / 55)) * lerp(.92, 1.08, T.hd) * (u > 2 ? Math.max(c, .5) : c) * dazed; this._dphi += (dphi - this._dphi) * kr * h; s.w += (path + dphi * (shut ? .12 : 1) - s.w) * kr * h; this.steer += (st - this.steer) * 14 * h;
    this.steerAngle += (clamp(Math.atan(ask * bend(T, v, mu) * 2 * a) + st * .07 - phi * .9, -.6, .6) - this.steerAngle) * 18 * h;
    // ---- engine and gearbox ---------------------------------------------------------------------------
    const vt = T.vmax, nit = I.nitro && this.nitro > .01 && thr > .2 && this.gear > 0 && !(this._nLock && this.nitro < .12); this._nLock = !nit && this.nitro < .12 || this.nitro <= .01; this.nitroOn = nit; if (this.endlessNitro) this.nitro = 1; else if (nit) this.nitro = Math.max(0, this.nitro - h / (3.6 * (this.spec?.nitro || 1)));
    const el = T.electric; let gi = el ? 5 : Math.max(0, this.gear - 1), top = this.gear < 0 ? BACK * 1.2 : GEARS[gi] * vt; const rn = Math.abs(u) / top; this.shift = Math.max(0, this.shift - h);
    if (!el && this.gear > 0 && this.shift === 0 && c) { if (rn > .965 && gi < 5 && thr > .1) { this.gear++; this.shift = .17; if (thr > .8 && this._rnd() < .5) this.popId++; } else if (gi > 0 && v < GEARS[gi - 1] * vt * lerp(.62, .84, thr)) { this.gear--; this.shift = .12; } gi = this.gear - 1; top = GEARS[gi] * vt; }
    this.boost += (thr * sat(this.rpm * 2.2) - this.boost) * (thr > this.boost ? 3.2 : 9) * h; if (!el && this._lt > .6 && thr < .15 && this.rpm > .5) this._crackle = .55; this._lt = thr; if (this._crackle > 0) { this._crackle -= h; if (this._rnd() < h * 13) this.popId++; }
    const lim = vt * (nit ? 1.15 : 1), r = Math.max(rn, .2), Fe = this.gear < 0 ? -thr * m * 7 * sat((BACK + u) / 1.5) : (thr * Math.min(T.launch, el ? T.P / Math.max(u, 1) : T.P * torque(Math.min(1, r)) / top) * (el ? 1 : .8 + .2 * this.boost) * (this.shift > 0 ? .25 : 1) * (nit ? 1.4 : 1) + (nit ? m * 4.5 : 0)) * sat((lim - u) / (.025 * lim));
    const eb = thr < .05 ? -Math.sign(u) * m * .9 * sat(rn * 1.3) * sat(Math.abs(u) / 3) * (this.gear > 0 && gi < 3 ? 1.5 : 1) : 0;
    // ---- grip: along the car it is shared with cornering, across it bends the course towards the nose without costing speed ----------
    const grip = mu * T.grip * G * m * c, use = this._use, hold = grip * (el ? 1.8 : 1.3) * (T.split === 1 ? .56 : T.split === 0 ? .64 : 1) * Math.sqrt(1 - .6 * use * use), over = grip ? Math.max(0, Math.abs(Fe) / hold - 1) : 0; let X = clamp(Fe, -hold, hold) + eb * c - (nC ? m * G * sF / (1 + sF * sF) : 0), Y = 0;
    const rc = s.w - this._dphi, wT = rc * a * (1 - sm(5, 15, v)) - (u > 0 ? v * Math.sin(this._phi + st * lerp(.03, .07, loose) * sm(8, 20, v)) : 0), aMax = LAT * (this._phi ? 1.8 : 1.2) * grip / m, A = clamp(u * rc + 10 * (wT - w), -aMax, aMax), q0 = sat((v - 1) / 3), off = Math.abs(w - wT) / (v + 2);
    this._use += ((aMax ? Math.min(1, Math.abs(A) * 1.2 / aMax) : 0) - use) * 20 * h; X -= m * A * w * (u < 0 ? -1 : 1) / (v + .01) * q0; Y += m * A * lerp(1, Math.abs(u) / (v + .01), q0);
    const slow = grip * (brk * 1.24 * Math.sqrt(1 - .35 * use * use) + (hb ? lerp(.75, .4, thr) : 0) + sat((off - .25) * 2)) + c * m * (G * rollF + dragF * v + .07 * Math.abs(A) * q0) + T.c2 * v * v; X -= slow * u / (v + .2); Y -= slow * w / (v + .2);
    const nx = s.vx + (X * sy + Y * cy) / m * h, nz = s.vz + (Y * sy - X * cy) / m * h, vv = Math.hypot(nx, nz), cap = vt * 1.5, f = vv > cap ? cap / vv : brk > .3 && Math.abs(Fe) < 1 && nC && vv < .35 ? .6 : 1; s.vx = nx * f; s.vz = nz * f; this.ax += (X / m - this.ax) * 14 * h; this.ay += (Y / m - this.ay) * 14 * h; if (!nC) s.w *= 1 - .8 * h;
    // ---- ride: springs over the smoothed ground. Downforce keeps the car on it; past 45 mph a crest may win for a short, heavy hop ------
    this._gv += (clamp((gm - this._gm) / h, -14, 14) - this._gv) * 14 * h; this._gm = gm; const gap = s.y - gm, fly = sm(20, 30, u), rise = s.vy - this._gv, air = gap > DROOP;
    s.vy += (air ? -1.6 * G - Math.min(22, 70 * Math.max(0, gap - .3)) - 12 * Math.max(0, rise - 3.2) : clamp(RIDE * RIDE * (gm - s.y) + 2 * RIDE * (this._gv - s.vy), -lerp(70, 2 * G, fly), 90)) * h;
    const sq = 2 * .8 * TILT, pg = Math.atan(sF), rg = -Math.atan(sR), vh = Math.hypot(s.vx, s.vz); if (nC) { s.vp += ((pg + clamp(this.ax, -12, 10) * .0055 - s.p) * TILT * TILT - s.vp * sq) * h; s.vr += ((rg - this.ay * .0032 - s.r) * TILT * TILT - s.vr * sq) * h; } else { s.vp += ((clamp(Math.atan2(s.vy, vh + 2) * .6, -.3, .3) - s.p) * 20 - s.vp * 6) * h; s.vr += (-s.r * 8 - s.vr * 4) * h; }
    if (nC) { if (this.airTime > .12) { const hit = Math.max(0, -rise); this.landing = Math.max(this.landing, sat(hit / 7)); if (hit > 3) this.impact = Math.max(this.impact, sat(hit / 14)); } this.airTime = 0; } else this.airTime += h; this.airborne = nC === 0 && this.airTime > .08;
    const ox = s.x, oz = s.z; s.x += s.vx * h; s.z += s.vz * h; s.y += s.vy * h; s.yaw += s.w * h; s.p += s.vp * h; s.r += s.vr * h; if (!fly && gap > .1 && gap < .3) { s.y -= (gap - .1) * .3; s.vy = Math.min(s.vy, this._gv); } if (s.y < gm - HARD) { s.y = gm - HARD; s.vy = Math.max(s.vy, this._gv); }
    if (nC) { s.p = clamp(s.p, pg - .16, pg + .16); s.r = clamp(s.r, rg - .15, rg + .15); } else { s.p = clamp(s.p, -.6, .6); s.r = clamp(s.r, -.45, .45); } // never rolls over
    this._cool = Math.max(0, this._cool - h); this.contact.t += h; if (this.chunks) { this._solids(ox, oz, h); this._unstick(h, thrI, brkI); }
    const half = this.world.meta?.half; if (half) { const L = half - 80; if (Math.abs(s.x) > L) { s.x = clamp(s.x, -L, L); s.vx *= .5; } if (Math.abs(s.z) > L) { s.z = clamp(s.z, -L, L); s.vz *= .5; } }
    // ---- what the wheels show: turning, spinning, sliding ----------------------------------------------
    const sx = nC ? sat(over * 1.6 + loose * thr * .4 * (1 - sat(v / 22))) : 0, scrub = Math.max(sat((off - .12) * 3), use * use * .34 * sm(6, 14, v), brk > .85 ? .42 * sm(8, 20, v) : 0), tailS = sat((Math.abs(phi) - .08) * 2.4); this.wheelspin += (sx - this.wheelspin) * 9 * h;
    for (const q of W) { const f = q.lx > 0, drv = f ? T.split > 0 : T.split < 1, lock = hb && !f; q.steer = f ? this.steerAngle : 0; const om = lock ? 0 : (u - s.w * q.ly + (drv ? (nC ? sx * (4 + 6 * thr) : thr * 8) * (this.gear < 0 ? -1 : 1) : 0)) / T.d.wheelR; q.omega += (om - q.omega) * Math.min(1, (q.contact ? 28 : 3) * h); q.spin += q.omega * h;
      q.slip += ((q.contact ? Math.max(scrub, tailS * (f ? .5 : 1), drv ? sx : 0, lock ? sm(1, 5, v) : 0) : 0) - q.slip) * 14 * h; }
    // ---- dials and score -----------------------------------------------------------------------------------
    const idle = .115, rv = sat(Math.abs(rn) * .95), tr = Math.max(idle, !el && this.gear === 1 || this.gear < 0 ? Math.max(rv, thr * lerp(.5, .3, sat(v / 8))) : rv) + this.wheelspin * .16 * thr + (nC ? 0 : thr * .25); this.rpm += (Math.min(tr, 1) - this.rpm) * (this.shift > 0 ? 16 : 11) * h; if (this.rpm > .97) this.rpm -= .035 * this._rnd();
    this.impact = Math.max(0, this.impact - 1.8 * h); this.landing = Math.max(0, this.landing - 2.5 * h); this.odo += vv * h;
    const dn = nC && Math.abs(phi) > .15 && u > 6; this._di = dn ? .35 : Math.max(0, (this._di || 0) - h); this.drifting = this._di > 0 && u > 5;
    if (this.drifting) { this.driftTime += h; this.driftMult = Math.min(5, 1 + Math.floor(this.driftTime / 1.5) * .5); if (dn) this.driftScore += Math.min(1, Math.abs(phi) / .36) * v * h * 6 * this.driftMult; } else if (this.driftTime > 0) { this.lastDrift = this.driftTime > .5 ? Math.round(this.driftScore) : 0; this.driftTotal += this.lastDrift; this.driftScore = this.driftTime = 0; this.driftMult = 1; }
    if (!nit) this.nitro = Math.min(1, this.nitro + h * (dn ? .16 : !nC ? .15 : .012 * sat(v / 20) + .05 * sm(.75, .92, v / vt))); this.stuck = thr > .4 && v < .8 ? this.stuck + h : 0;
  }
  /** Hands off the wheel: the car settles in line with the road it is on, and follows a gentle curve. Any steering, handbrake or a real angle to the road switches it off. Returns a yaw rate. */
  _along(h, k, v, u, hb, c) {
    let want = 0; if (k < .04 && u > 7 && !hb && c && this.world.roadsNear) { const s = this.s; let b = null; for (const q of this.world.roadsNear(s.x + s.vx * .25, s.z + s.vz * .25)) if (!b || q.d - q.e.hw < b.d - b.e.hw) b = q;
      if (b && b.d < b.e.hw + .5) { const e = b.e, i = b.i; let a = Math.atan2(e.x[i + 1] - e.x[i], e.z[i] - e.z[i + 1]) - s.yaw; a = wrap(a); if (Math.abs(a) > 1.57) a = wrap(a + Math.PI); if (Math.abs(a) < .24) want = clamp(a * 1.7, -.2, .2) * sm(7, 13, v); } }
    return this._al = (this._al || 0) + (want - (this._al || 0)) * (want ? 5 : 25) * h;
  }
  _rnd() { this._seed = (this._seed * 16807) % 2147483647; return this._seed / 2147483647; }

  /** Pinned against something for a while (brake counts most, that is somebody trying to back out): put the car back where it last drove freely. */
  _unstick(h, thr, brk) {
    const s = this.s, v = Math.hypot(s.vx, s.vz), l = this._trail.at(-1); if (this.contact.t > .4 && (!l || Math.hypot(l.x - s.x, l.z - s.z) > 3)) { this._trail.push({ x: s.x, z: s.z, yaw: s.yaw, y: s.y }); if (this._trail.length > 6) this._trail.shift(); }
    this._pin = v < .7 && this.contact.t < .3 ? (this._pin || 0) + h * (brk > .4 ? 2.5 : thr > .4 ? 1 : 0) : 0; if (this._pin < 3 || !l) return; this._pin = 0; this._trail.pop(); const g = this.world.ground(l.x, l.z, l.y + .5, this._g).y; for (const q of this.wheels) { q.g = g; q.gv = 0; } Object.assign(s, { x: l.x, z: l.z, y: g, yaw: l.yaw, vx: 0, vy: 0, vz: 0, w: 0 }); Object.assign(this.o, s); this._gm = g; this._gv = 0;
  }

  // ---- solid things: three circles along the car ----------------------------------------------------------
  _solids(ox, oz, h) {
    const s = this.s, T = this.T, R = T.wid / 2, e = T.len / 2 - R, y = s.y + .15, cc = this._cc, add = this._add || (this._add = c => { if (!c.dead && !(c.top < this._y) && !cc.includes(c)) cc.push(c); });
    this._y = y; cc.length = 0; const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw); this.chunks.near16(s.x + sy * e, s.z - cy * e, add); this.chunks.near16(s.x - sy * e, s.z + cy * e, add); const race = this.course; if (race) { race.near16(s.x + sy * e, s.z - cy * e, add); race.near16(s.x - sy * e, s.z + cy * e, add); } if (!cc.length) return; // in a race the edge of the course is solid, and so are fences and low hedges
    // wedged (say between a hedge and a parked car): reverse is held but nothing moves. Let go of everything except buildings and the edge of a race course for a moment.
    this._jam = this._rev && Math.hypot(s.vx, s.vz) < 1 ? (this._jam || 0) + h : 0; if (this._jam > .45) { this._jam = 0; this._loose = 1.3; }
    if (this._loose > 0) { this._loose -= h; for (let i = cc.length - 1; i >= 0; i--) if (cc[i].who !== 'buildings' && cc[i].who !== 'race') cc.splice(i, 1); if (!cc.length) return; }
    const oy = s.yaw - s.w * h, so = Math.sin(oy), co = Math.cos(oy);
    for (let it = 0; it < 3; it++) { let any = false; for (const c of cc) { if (c.dead) continue; for (let k = 1; k >= -1; k--) { const px = sy * e * k, pz = -cy * e * k, x = s.x + px, z = s.z + pz, soft = c.kind === 'hedge' || race && c.ref?.soft, r = soft ? R * 1.05 : R; let qx, qz, side = 1;
      if (c.t) { qx = c.x; qz = c.z; if ((x - qx) ** 2 + (z - qz) ** 2 > (r + c.r) ** 2) continue; }
      else { const dx = c.bx - c.ax, dz = c.bz - c.az, L = dx * dx + dz * dz || 1e-9, u = sat(((x - c.ax) * dx + (z - c.az) * dz) / L); qx = c.ax + dx * u; qz = c.az + dz * u;
        // was the circle's centre on the other side a moment ago? then it went through: push back out that way
        const ax = ox + so * e * k, az = oz - co * e * k, s0 = dx * (az - c.az) - dz * (ax - c.ax), s1 = dx * (z - c.az) - dz * (x - c.ax); if (s0 * s1 < 0) { const f = s0 / (s0 - s1), hx = ax + (x - ax) * f, hz = az + (z - az) * f, g = ((hx - c.ax) * dx + (hz - c.az) * dz) / L; if (g > -.001 && g < 1.001) side = -1; }
        if (side > 0 && (x - qx) ** 2 + (z - qz) ** 2 > r * r) continue; }
      let nx = x - qx, nz = z - qz, d = Math.hypot(nx, nz); if (d < 1e-6) { nx = -s.vx; nz = -s.vz; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; if (l === 1 && !nx) nx = 1; } else { nx /= d; nz /= d; } nx *= side; nz *= side; d *= side; const pen = r + (c.t ? c.r : 0) - d; if (pen <= 0) continue; any = true;
      const v = Math.hypot(s.vx, s.vz), into = -(sy * nx - cy * nz); // 1 = nose straight at it
      if (c.kind === 'prop' || c.kind === 'car' || c.kind === 'fence' && !race && (v > 6 || s.vx * nx + s.vz * nz < -2.5)) { // gives way. A parked car becomes a loose body and is then met in collideWith
        c.dead = true; try { c.ref?.hit?.(s.vx, s.vz); } catch (err) { console.warn(err); } if (c.kind === 'car') break; const again = this.contact.kind === c.kind && this.contact.t < .15, f = again ? 1 : c.kind === 'fence' ? .94 : .95; s.vx *= f; s.vz *= f; this._hit(c.kind, qx, y + .4, qz, nx, nz, v, c.kind === 'fence' ? .1 + .14 * sat(v / 35) : sat(v / 60)); break; }
      if (!soft && it === 0 && into > 0 && into < .8 && k > 0 && v > 2) { const g = cy * nx + sy * nz; s.w += (Math.sign(g) * into * 7 - s.w) * .3; } // a glancing nose swings along the wall
      const deep = soft ? pen - r * (race ? .22 : .55) : pen, cx = qx + nx * (c.t ? c.r : 0), cz = qz + nz * (c.t ? c.r : 0);
      if (soft && it === 0) { const vn = s.vx * nx + s.vz * nz, vt = Math.sqrt(Math.max(0, v * v - vn * vn)), g = sat(pen / (r * .55)); const push = (g * 26 - vn * 5) * h; if (push > 0) { s.vx += nx * push; s.vz += nz * push; } const dr = Math.min(.5, (3 + g * 11) * h / Math.max(v, 1) * sat(v / 4)); s.vx -= s.vx * dr; s.vz -= s.vz * dr; if (sy * nx - cy * nz < 0) s.w += (cy * nx + sy * nz) * 3 * h * sat(v / 8); this._hit('hedge', cx, y + .4, cz, nx, nz, vt, sat(-vn / 22) * .5); }
      if (deep <= 0) continue; s.x += nx * deep; s.z += nz * deep;
      const rx = px - nx * R, rz = pz - nz * R, vx = s.vx - s.w * rz, vz = s.vz + s.w * rx, vn = vx * nx + vz * nz; if (vn >= 0) { if (!soft) this._hit('wall', cx, y + .35, cz, nx, nz, v, 0); continue; }
      const rn = (rx * nz - rz * nx) * .75, tx = -nz, tz = nx, rt = (rx * tz - rz * tx) * .75, vt = vx * tx + vz * tz, bounce = soft ? 0 : vn < -3 ? .16 : 0, j = -(1 + bounce) * vn / (1 / T.m + rn * rn / T.Iz), jt = clamp(-vt / (1 / T.m + rt * rt / T.Iz), -j * (soft ? .3 : .1), j * (soft ? .3 : .1)); // slides along
      s.vx += (nx * j + tx * jt) / T.m; s.vz += (nz * j + tz * jt) / T.m; s.w = clamp(s.w + (rn * j + rt * jt) / T.Iz, -2, 2); this._hit(soft ? 'hedge' : 'wall', cx, y + .35, cz, nx, nz, Math.abs(vt), sat(-vn / (soft ? 30 : 16)));
    } } if (!any) break; }
  }
  /** Notes a knock. onDamage hears of each impact once, twice if it gets clearly worse. */
  _hit(kind, x, y, z, nx, nz, speed, hit) {
    const c = this.contact; if (c.t < .02 && c.kind === 'wall' && kind === 'hedge') return; Object.assign(c, { kind, x, y, z, nx, nz, speed, hit, t: 0 }); if (hit > .04) { if (hit > this.impact + .05) this.impactId++; this.impact = Math.max(this.impact, hit); }
    if (hit > .08 && !(this._cool > 0 && hit < this._worst * 1.5)) { this._cool = .25; this._worst = hit; this.damage = Math.min(1, this.damage + hit ** 1.3 * (kind === 'wall' || kind === 'car' ? this.frail || .22 : .04)); this.onDamage?.(x, y, z, nx, nz, hit, kind); }
  }

  /** Car against car. Returns strength 0..1 (0 = no touch). Call once per pair per frame. */
  collideWith(o) {
    const A = this.s, B = o.s, dx = A.x - B.x, dz = A.z - B.z; if (o === this || dx * dx + dz * dz > 40 || Math.abs(A.y - B.y) > 1.5) return 0; let bp = 0, b = null;
    const C = (T, s) => { const R = T.wid / 2, e = T.len / 2 - R; return [1, 0, -1].map(k => ({ x: s.x + Math.sin(s.yaw) * e * k, z: s.z - Math.cos(s.yaw) * e * k, R })); };
    for (const p of C(this.T, A)) for (const q of C(o.T, B)) { const ex = p.x - q.x, ez = p.z - q.z, d = Math.hypot(ex, ez), pen = p.R + q.R - d; if (pen > bp) { bp = pen; b = d > 1e-4 ? { nx: ex / d, nz: ez / d, x: q.x + ex / d * q.R, z: q.z + ez / d * q.R } : { nx: Math.cos(B.yaw), nz: Math.sin(B.yaw), x: q.x, z: q.z }; } }
    if (!b) return 0; const { nx, nz } = b, ma = this.T.m, mb = o.T.m, ka = mb / (ma + mb), kb = 1 - ka; A.x += nx * bp * ka; A.z += nz * bp * ka; B.x -= nx * bp * kb; B.z -= nz * bp * kb;
    const ax = b.x - A.x, az = b.z - A.z, bx = b.x - B.x, bz = b.z - B.z, vx = A.vx - A.w * az - B.vx + B.w * bz, vz = A.vz + A.w * ax - B.vz - B.w * bx, vn = vx * nx + vz * nz; if (vn >= 0) return .01;
    const ra = (ax * nz - az * nx) * .6, rb = (bx * nz - bz * nx) * .6, j = -1.2 * vn / (1 / ma + 1 / mb + ra * ra / this.T.Iz + rb * rb / o.T.Iz), jt = clamp(-(-vx * nz + vz * nx) / (1 / ma + 1 / mb), -j * .15, j * .15), fx = nx * j - nz * jt, fz = nz * j + nx * jt, hit = sat(-vn / 12);
    A.vx += fx / ma * .6; A.vz += fz / ma * .6; A.w = clamp(A.w + ra * j / this.T.Iz * .6, -1.6, 1.6); B.vx -= fx / mb * 1.3; B.vz -= fz / mb * 1.3; B.w = clamp(B.w - rb * j / o.T.Iz * 1.3, -3, 3); // the one who rams keeps more of its speed than physics would allow
    this._hit('car', b.x, A.y + .5, b.z, nx, nz, Math.hypot(vx, vz), hit); o._hit('car', b.x, B.y + .5, b.z, -nx, -nz, Math.hypot(vx, vz), hit); return Math.max(.01, hit);
  }

  _out(f, dt) { // public, interpolated state
    const s = this.s, o = this.o, T = this.T, W = this.wheels, L = k => o[k] + (s[k] - o[k]) * f; this.pos.set(L('x'), L('y'), L('z')); this.vel.set(s.vx, s.vy, s.vz); this.yaw = L('yaw'); this.yawRate = s.w; this.pitch = L('p'); this.roll = L('r');
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), u = s.vx * sy - s.vz * cy, w = s.vx * cy + s.vz * sy, v = Math.hypot(u, w), lag = (f - 1) * H; this.speed = u; this.kmh = Math.abs(u) * 3.6; this.mph = Math.abs(u) * 2.23694; this.rpmReal = 800 + this.rpm * 7000; this.slipAngle = v > 2 && u > 0 ? Math.atan2(w, u) : 0;
    let sF = 0, sR = 0, m = 0, worst = W[2]; for (const q of W) { const hang = this.pos.y + q.lx * this.pitch - q.ly * this.roll - DROOP * .8; q.x = this.pos.x + sy * q.lx + cy * q.ly; q.z = this.pos.z - cy * q.lx + sy * q.ly; q.y = Math.max(q.g + q.gv * lag, hang); m += q.y / 4; sF += Math.sign(q.lx) * q.y / (4 * T.a); sR -= Math.sign(q.ly) * q.y / (4 * T.t); q.spinV = q.spin + q.omega * lag; if (q.surf !== 'asphalt') worst = q; }
    this.groundY = m; this.groundPitch = Math.atan(sF); this.groundRoll = Math.atan(sR); this.surf = W[2].surf === W[3].surf ? W[2].surf : worst.surf; this.offroad = SURF[this.surf].loose > .3 && this.surf !== 'dirt' && this.surf !== 'gravel';
  }

  /** Poses a model from models.js. group = wheel contact plane, body = leans and heaves on its springs, wheels = hub height, steer, spin. */
  apply(car) {
    const { group, body, wheels } = car, T = this.T; if (car.exhausts && this._car !== car) { this._car = car; this.exhausts = car.exhausts.map(e => [-e.z, e.x, e.y]); } group.rotation.order = 'YXZ'; group.position.set(this.pos.x, this.groundY, this.pos.z); group.rotation.set(this.groundPitch, -this.yaw, -this.groundRoll);
    if (body) { const b = body.userData.rest || (body.userData.rest = body.position.clone()); body.rotation.order = 'YXZ'; const p = clamp((this.pitch - this.groundPitch) * 1.15, -.13, .13), r = clamp((this.roll - this.groundRoll) * 1.15, -.12, .12); body.rotation.set(p, 0, -r); body.position.set(b.x, b.y + clamp(this.pos.y - this.groundY, -.11, .1), b.z); }
    const sp = Math.sin(this.groundPitch), sr = Math.sin(this.groundRoll); for (let i = 0; i < 4 && wheels; i++) { const w = wheels[i], q = this.wheels[i]; if (!w) continue; const b = w.userData.rest || (w.userData.rest = w.position.clone()); w.rotation.order = 'YXZ'; w.position.y = b.y + clamp(q.y - (this.groundY + q.lx * sp - q.ly * sr), -.12, .12); const turn = -(q.spinV % (Math.PI * 2)), hub = w.userData.spin; if (hub) hub.rotation.x = turn; w.rotation.set(hub ? 0 : turn, -q.steer, 0); }
    car.setLights?.({ brake: this.brake > .05 && this.gear > 0 || this.handbrake, reverse: this.gear < 0 });
  }
}
